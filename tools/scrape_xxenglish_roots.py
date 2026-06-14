from __future__ import annotations

"""抓取并结构化词根词缀数据。

脚本的输出分成两份：
1. `data/word_roots.xxenglish.json` 作为原始抓取快照，方便以后回溯。
2. `mobile/src/data/wordRoots.json` 作为移动端当前直接加载的数据。

"""

import argparse
import json
import re
import sys
import time
from collections import Counter
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup


BASE_URL = "https://www.xxenglish.com"
ARCHIVE_URL = f"{BASE_URL}/root/archives"
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/126.0.0.0 Safari/537.36"
    )
}

LEVEL_PAGES = {
    "junior": "/root-junior",
    "middle": "/root-middle",
    "senior": "/root-senior",
    "other": "/root-other",
}


@dataclass
class WordExample:
    """详情页里的一个例词。

    原网页会把部分例词折叠隐藏，isInitiallyHidden 用来保留这个信息。
    后续如果要做“先展示核心例词，再展开更多”，可以直接使用这个字段。
    """

    word: str
    partOfSpeech: str | None
    definitionZh: str | None
    decomposition: str | None
    isInitiallyHidden: bool


@dataclass
class WordRootEntry:
    """一个词根、前缀或后缀条目。

    title 是页面主标题，forms 是把 title 按中英文逗号拆开的变体列表。
    levels 记录该条目是否出现在初级、中级、高级、其它分类页中。
    """

    id: str
    slug: str
    url: str
    type: str
    title: str
    forms: list[str]
    indication: str
    meaningEn: str | None
    meaningZh: str | None
    levels: list[str]
    isInCoreRootList: bool
    examples: list[WordExample]


def clean_text(value: str | None) -> str:
    """清理 HTML 文本里的多余空白，保证 JSON 字段紧凑稳定。"""

    if not value:
        return ""
    return re.sub(r"\s+", " ", value).strip()


def fetch(session: requests.Session, url: str, retries: int = 3) -> str:
    """带重试的网页请求。

    站点页面声明 UTF-8，这里强制指定编码，避免 Windows 终端或 requests
    的自动猜测在中文页面上出现偶发乱码。
    """

    last_error: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            response = session.get(url, timeout=20)
            response.raise_for_status()
            response.encoding = "utf-8"
            return response.text
        except Exception as exc:  # noqa: BLE001 - emit URL context and retry.
            last_error = exc
            if attempt < retries:
                time.sleep(0.8 * attempt)
    raise RuntimeError(f"Failed to fetch {url}: {last_error}") from last_error


def archive_links(session: requests.Session) -> list[tuple[str, str, str]]:
    """读取完整索引页，拿到所有详情页入口。

    返回值里的 slug 用作本地稳定 id，label 是索引页可见文本，url 是详情页地址。
    """

    soup = BeautifulSoup(fetch(session, ARCHIVE_URL), "html.parser")
    links: list[tuple[str, str, str]] = []
    seen: set[str] = set()

    for anchor in soup.find_all("a"):
        href = anchor.get("href") or ""
        label = clean_text(anchor.get_text(" ", strip=True))
        if not href.startswith("/root/") or href == "/root/archives":
            continue

        slug = href.removeprefix("/root/")
        if not slug or slug in seen:
            continue

        seen.add(slug)
        links.append((slug, label, urljoin(BASE_URL, href)))

    return links


def discover_page_count(session: requests.Session, path: str) -> int:
    """从分页链接中推断某个列表页的总页数。"""

    soup = BeautifulSoup(fetch(session, urljoin(BASE_URL, path)), "html.parser")
    max_page = 1
    page_pattern = re.compile(rf"^{re.escape(path)}/(\d+)$")

    for anchor in soup.find_all("a"):
        href = anchor.get("href") or ""
        match = page_pattern.match(href)
        if match:
            max_page = max(max_page, int(match.group(1)))

    return max_page


def parse_table_slugs(soup: BeautifulSoup, normalize_root_marks: bool = False) -> Iterable[str]:
    """解析列表页表格中的详情 slug。

    难度分类页的词根链接常写成 `/root/-act-`，而完整索引页使用 `/root/act`。
    normalize_root_marks=True 时会去掉包裹词根的连字符，让分类标签能匹配到详情条目。
    """

    for row in soup.find_all("tr"):
        for anchor in row.find_all("a"):
            href = anchor.get("href") or ""
            if href.startswith("/root/") and href != "/root/archives":
                slug = href.removeprefix("/root/")
                yield slug.strip("-") if normalize_root_marks else slug


def category_maps(session: requests.Session) -> tuple[set[str], dict[str, set[str]]]:
    """抓取核心词根列表和难度分类列表。

    core_slugs 表示条目是否出现在 `/root` 主列表中；
    level_slugs 表示条目对应的初级/中级/高级/其它分类。
    """

    core_slugs: set[str] = set()
    level_slugs: dict[str, set[str]] = {level: set() for level in LEVEL_PAGES}

    root_page_count = discover_page_count(session, "/root")
    for page in range(1, root_page_count + 1):
        soup = BeautifulSoup(fetch(session, f"{BASE_URL}/root/{page}"), "html.parser")
        core_slugs.update(parse_table_slugs(soup))
        time.sleep(0.05)

    for level, path in LEVEL_PAGES.items():
        page_count = discover_page_count(session, path)
        for page in range(1, page_count + 1):
            soup = BeautifulSoup(fetch(session, f"{BASE_URL}{path}/{page}"), "html.parser")
            level_slugs[level].update(parse_table_slugs(soup, normalize_root_marks=True))
            time.sleep(0.05)

    return core_slugs, level_slugs


def normalize_type(raw_type: str) -> str:
    """把页面里的中文类型标签转换成 App 更好处理的枚举值。"""

    if "词根" in raw_type:
        return "root"
    if "前缀" in raw_type:
        return "prefix"
    if "后缀" in raw_type:
        return "suffix"
    return "unknown"


def split_forms(title: str) -> list[str]:
    """把 `bio, bi` 或 `-ability, -ibility` 拆成可搜索的变体数组。"""

    return [part.strip() for part in re.split(r"[,，]", title) if part.strip()]


def split_meaning(indication: str, entry_type: str) -> tuple[str | None, str | None]:
    """把词根释义拆成英文来源义和中文义。

    词根详情通常类似 `= to do, to drive 做；驱使`，可以按第一个中文字符切开。
    前缀/后缀的释义本身更像中文说明，直接放到 meaningZh。
    """

    text = indication.removeprefix("=").strip()
    if not text:
        return None, None

    if entry_type != "root":
        return None, text

    match = re.search(r"[\u4e00-\u9fff]", text)
    if not match:
        return text, None

    return text[: match.start()].strip(" :;；，,"), text[match.start() :].strip(" :;；，,")


def parse_example(part, hidden: bool) -> WordExample | None:
    """解析一个例词块，保留词性、中文释义和构词拆解。"""

    word = clean_text(part.select_one(".ex-word").get_text(" ", strip=True) if part.select_one(".ex-word") else "")
    if not word:
        return None

    pos = clean_text(part.select_one(".ex-p").get_text(" ", strip=True) if part.select_one(".ex-p") else "") or None
    definition = clean_text(part.select_one(".ex-d").get_text(" ", strip=True) if part.select_one(".ex-d") else "") or None
    decomposition = clean_text(part.select_one(".ex-dec").get_text(" ", strip=True) if part.select_one(".ex-dec") else "") or None

    return WordExample(
        word=word,
        partOfSpeech=pos,
        definitionZh=definition,
        decomposition=decomposition,
        isInitiallyHidden=hidden,
    )


def parse_detail(
    session: requests.Session,
    slug: str,
    label: str,
    url: str,
    core_slugs: set[str],
    level_slugs: dict[str, set[str]],
) -> WordRootEntry:
    """解析单个详情页，并补上核心列表和难度分类信息。"""

    soup = BeautifulSoup(fetch(session, url), "html.parser")

    raw_type = clean_text(soup.select_one(".ras-type").get_text(" ", strip=True) if soup.select_one(".ras-type") else "")
    entry_type = normalize_type(raw_type)
    title = clean_text(soup.select_one(".ras-content").get_text(" ", strip=True) if soup.select_one(".ras-content") else label)
    indication = clean_text(soup.select_one(".ras-indicate").get_text(" ", strip=True) if soup.select_one(".ras-indicate") else "")
    meaning_en, meaning_zh = split_meaning(indication, entry_type)

    examples: list[WordExample] = []
    for group in soup.select(".ex-ras"):
        hidden = "ras-hide" in (group.get("class") or [])
        for part in group.select(".ex-part"):
            example = parse_example(part, hidden)
            if example:
                examples.append(example)

    levels = [level for level, slugs in level_slugs.items() if slug in slugs]

    return WordRootEntry(
        id=slug,
        slug=slug,
        url=url,
        type=entry_type,
        title=title,
        forms=split_forms(title),
        indication=indication,
        meaningEn=meaning_en,
        meaningZh=meaning_zh,
        levels=levels,
        isInCoreRootList=slug in core_slugs,
        examples=examples,
    )


def build_dataset(entries: list[WordRootEntry]) -> dict:
    """生成最终 JSON，并在 counts 中附带基础统计，方便 App 首页展示。"""

    by_type = Counter(entry.type for entry in entries)
    by_level: Counter[str] = Counter()
    for entry in entries:
        by_level.update(entry.levels)

    payload = {
        "source": ARCHIVE_URL,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "counts": {
            "entries": len(entries),
            "examples": sum(len(entry.examples) for entry in entries),
            "byType": {
                "root": by_type.get("root", 0),
                "prefix": by_type.get("prefix", 0),
                "suffix": by_type.get("suffix", 0),
                "unknown": by_type.get("unknown", 0),
            },
            "byLevel": {
                "junior": by_level.get("junior", 0),
                "middle": by_level.get("middle", 0),
                "senior": by_level.get("senior", 0),
                "other": by_level.get("other", 0),
            },
        },
        "entries": [asdict(entry) for entry in entries],
    }
    return payload


def write_json(path: Path, payload: dict) -> None:
    """统一用 UTF-8 写 JSON，避免中文在不同系统上被转义成不可读文本。"""

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> int:
    """命令行入口：先拿索引，再拿分类，最后逐个抓取详情页。"""

    parser = argparse.ArgumentParser()
    parser.add_argument("--root-output", default="data/word_roots.xxenglish.json")
    parser.add_argument("--app-output", default="mobile/src/data/wordRoots.json")
    parser.add_argument("--meta-output", default="mobile/src/data/wordRoots.meta.json")
    parser.add_argument("--limit", type=int, default=0, help="Debug limit. 0 means all entries.")
    parser.add_argument("--sleep", type=float, default=0.08)
    args = parser.parse_args()

    session = requests.Session()
    session.headers.update(HEADERS)

    print("Fetching archive index...", flush=True)
    links = archive_links(session)
    if args.limit:
        links = links[: args.limit]
    print(f"Found {len(links)} detail pages.", flush=True)

    print("Fetching category maps...", flush=True)
    core_slugs, level_slugs = category_maps(session)
    print(
        "Category maps: "
        f"core={len(core_slugs)}, "
        + ", ".join(f"{level}={len(slugs)}" for level, slugs in level_slugs.items()),
        flush=True,
    )

    entries: list[WordRootEntry] = []
    for index, (slug, label, url) in enumerate(links, start=1):
        entries.append(parse_detail(session, slug, label, url, core_slugs, level_slugs))
        if index % 50 == 0 or index == len(links):
            print(f"Fetched {index}/{len(links)}: {slug}", flush=True)
        time.sleep(args.sleep)

    dataset = build_dataset(entries)
    write_json(Path(args.root_output), dataset)
    write_json(Path(args.app_output), dataset)
    write_json(
        Path(args.meta_output),
        {
            "source": dataset["source"],
            "generatedAt": dataset["generatedAt"],
            "entries": dataset["counts"]["entries"],
            "examples": dataset["counts"]["examples"],
            "byType": dataset["counts"]["byType"],
            "byLevel": dataset["counts"]["byLevel"],
        },
    )

    print(json.dumps(dataset["counts"], ensure_ascii=False, indent=2), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
