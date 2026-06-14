import { StatusBar } from "expo-status-bar";
import { useMemo, useState } from "react";
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";

import rawDataset from "./src/data/wordRoots.json";
import type { EntryType, WordRootEntry, WordRootsDataset } from "./src/types/wordRoots";

// 目前数据直接随 App 打包，适合离线搜索原型。
// 后续如果数据继续增大，可以把这里替换成 SQLite 查询层，UI 组件不需要大改。
const dataset = rawDataset as WordRootsDataset;

// 页面里统一使用中文类型名，避免在多个组件里重复判断。
const typeLabels: Record<EntryType, string> = {
  root: "词根",
  prefix: "前缀",
  suffix: "后缀",
  unknown: "未知"
};

export default function App() {
  const [query, setQuery] = useState("");
  const [selectedType, setSelectedType] = useState<EntryType | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // 简单搜索策略：把条目标题、释义、变体、例词和拆解说明拼成一个检索文本。
  // 这样 MVP 阶段不用维护复杂索引，也能覆盖“搜词根 / 搜例词 / 搜中文含义”的常见需求。
  const filteredEntries = useMemo(() => {
    const keyword = query.trim().toLowerCase();

    return dataset.entries
      .filter((entry) => selectedType === "all" || entry.type === selectedType)
      .filter((entry) => {
        if (!keyword) {
          return true;
        }

        const haystack = [
          entry.title,
          entry.indication,
          entry.meaningEn,
          entry.meaningZh,
          ...entry.forms,
          ...entry.examples.flatMap((example) => [
            example.word,
            example.definitionZh,
            example.decomposition
          ])
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        return haystack.includes(keyword);
      })
      .slice(0, 80);
  }, [query, selectedType]);

  // 详情面板总是展示当前选中项；如果筛选条件改变导致选中项消失，则回退到第一条结果。
  const selectedEntry =
    filteredEntries.find((entry) => entry.id === selectedId) ?? filteredEntries[0] ?? dataset.entries[0];

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.header}>
          <Text style={styles.appName}>WordRoots</Text>
          <Text style={styles.subtitle}>词根、前缀、后缀数据检索。</Text>
        </View>

        <View style={styles.statsGrid}>
          <Stat label="条目" value={dataset.counts.entries} />
          <Stat label="例词" value={dataset.counts.examples} />
          <Stat label="词根" value={dataset.counts.byType.root} />
          <Stat label="前/后缀" value={dataset.counts.byType.prefix + dataset.counts.byType.suffix} />
        </View>

        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="搜索 act、bio、可...性、抵消"
          placeholderTextColor="#7d8791"
          style={styles.search}
        />

        <View style={styles.segment}>
          {(["all", "root", "prefix", "suffix"] as const).map((type) => (
            <Pressable
              key={type}
              onPress={() => {
                setSelectedType(type);
                setSelectedId(null);
              }}
              style={[styles.segmentButton, selectedType === type && styles.segmentButtonActive]}
            >
              <Text style={[styles.segmentText, selectedType === type && styles.segmentTextActive]}>
                {type === "all" ? "全部" : typeLabels[type]}
              </Text>
            </Pressable>
          ))}
        </View>

        {selectedEntry ? <DetailPanel entry={selectedEntry} /> : <EmptyState />}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>搜索结果</Text>
          <Text style={styles.sectionMeta}>{filteredEntries.length} 条</Text>
        </View>

        <View style={styles.list}>
          {filteredEntries.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              isSelected={entry.id === selectedEntry?.id}
              onPress={() => setSelectedId(entry.id)}
            />
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value.toLocaleString("zh-CN")}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

// 当前详情面板只负责“查看数据”，不承载复习、收藏、计划等学习流程。
// 这里也故意不展示来源网址，避免用户界面里出现外部站点字样。
function DetailPanel({ entry }: { entry: WordRootEntry }) {
  const firstExamples = entry.examples.slice(0, 8);

  return (
    <View style={styles.detailPanel}>
      <View style={styles.detailTopline}>
        <Text style={styles.typePill}>{typeLabels[entry.type]}</Text>
        {entry.levels.length > 0 ? <Text style={styles.levelText}>{entry.levels.join(" / ")}</Text> : null}
      </View>
      <Text style={styles.rootTitle}>{entry.title}</Text>
      <Text style={styles.meaning}>{entry.indication || entry.meaningZh || "暂无释义"}</Text>
      {firstExamples.map((example) => (
        <View key={`${entry.id}-${example.word}-${example.partOfSpeech}`} style={styles.exampleLine}>
          <Text style={styles.exampleWord}>{example.word}</Text>
          <Text style={styles.exampleDefinition}>
            {[example.partOfSpeech, example.definitionZh].filter(Boolean).join(" ")}
          </Text>
          {example.decomposition ? <Text style={styles.decomposition}>{example.decomposition}</Text> : null}
        </View>
      ))}
    </View>
  );
}

// 搜索结果行保持轻量：点击后只切换右侧/上方详情内容。
function EntryRow({
  entry,
  isSelected,
  onPress
}: {
  entry: WordRootEntry;
  isSelected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.row, isSelected && styles.rowSelected]}>
      <View style={styles.rowMain}>
        <Text style={styles.rowTitle}>{entry.title}</Text>
        <Text style={styles.rowMeaning} numberOfLines={2}>
          {entry.indication || entry.meaningZh || "暂无释义"}
        </Text>
      </View>
      <Text style={styles.rowBadge}>{typeLabels[entry.type]}</Text>
    </Pressable>
  );
}

function EmptyState() {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>数据还没导入</Text>
      <Text style={styles.emptyText}>运行根目录的抓取脚本后，这里会显示词根卡片。</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#f5f7f8"
  },
  page: {
    padding: 20,
    paddingBottom: 36,
    gap: 18
  },
  header: {
    gap: 6,
    paddingTop: 8
  },
  appName: {
    color: "#16202a",
    fontSize: 34,
    fontWeight: "800"
  },
  subtitle: {
    color: "#53606c",
    fontSize: 16,
    lineHeight: 22
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  stat: {
    width: "48%",
    minHeight: 82,
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: "#ffffff",
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: "#e1e7ec"
  },
  statValue: {
    color: "#111820",
    fontSize: 24,
    fontWeight: "800"
  },
  statLabel: {
    color: "#65717c",
    fontSize: 13,
    marginTop: 3
  },
  search: {
    height: 48,
    borderRadius: 8,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#d8e0e7",
    paddingHorizontal: 14,
    color: "#16202a",
    fontSize: 15
  },
  segment: {
    flexDirection: "row",
    gap: 8
  },
  segmentButton: {
    flex: 1,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#d8e0e7",
    backgroundColor: "#ffffff"
  },
  segmentButtonActive: {
    borderColor: "#1f6f68",
    backgroundColor: "#1f6f68"
  },
  segmentText: {
    color: "#53606c",
    fontSize: 14,
    fontWeight: "700"
  },
  segmentTextActive: {
    color: "#ffffff"
  },
  detailPanel: {
    borderRadius: 8,
    backgroundColor: "#ffffff",
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: "#dfe7ed"
  },
  detailTopline: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  typePill: {
    overflow: "hidden",
    borderRadius: 6,
    backgroundColor: "#e3f2ef",
    color: "#1f6f68",
    paddingHorizontal: 9,
    paddingVertical: 4,
    fontSize: 12,
    fontWeight: "800"
  },
  levelText: {
    color: "#7a6b2f",
    fontSize: 12,
    fontWeight: "700"
  },
  rootTitle: {
    color: "#111820",
    fontSize: 38,
    fontWeight: "900"
  },
  meaning: {
    color: "#303b45",
    fontSize: 17,
    lineHeight: 25
  },
  exampleLine: {
    borderTopWidth: 1,
    borderTopColor: "#edf1f4",
    paddingTop: 10,
    gap: 3
  },
  exampleWord: {
    color: "#16202a",
    fontSize: 17,
    fontWeight: "800"
  },
  exampleDefinition: {
    color: "#56636f",
    fontSize: 14,
    lineHeight: 20
  },
  decomposition: {
    color: "#2f6d65",
    fontSize: 13,
    lineHeight: 19
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  sectionTitle: {
    color: "#16202a",
    fontSize: 18,
    fontWeight: "800"
  },
  sectionMeta: {
    color: "#65717c",
    fontSize: 13,
    fontWeight: "700"
  },
  list: {
    gap: 10
  },
  row: {
    minHeight: 74,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 8,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e2e8ee",
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12
  },
  rowSelected: {
    borderColor: "#1f6f68",
    backgroundColor: "#f2faf8"
  },
  rowMain: {
    flex: 1,
    gap: 4
  },
  rowTitle: {
    color: "#16202a",
    fontSize: 17,
    fontWeight: "800"
  },
  rowMeaning: {
    color: "#5d6873",
    fontSize: 13,
    lineHeight: 18
  },
  rowBadge: {
    minWidth: 42,
    overflow: "hidden",
    borderRadius: 6,
    backgroundColor: "#f0f4f6",
    color: "#56636f",
    paddingHorizontal: 8,
    paddingVertical: 5,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "800"
  },
  empty: {
    borderRadius: 8,
    backgroundColor: "#ffffff",
    padding: 20,
    borderWidth: 1,
    borderColor: "#dfe7ed",
    gap: 8
  },
  emptyTitle: {
    color: "#16202a",
    fontSize: 18,
    fontWeight: "800"
  },
  emptyText: {
    color: "#65717c",
    fontSize: 14,
    lineHeight: 20
  }
});
