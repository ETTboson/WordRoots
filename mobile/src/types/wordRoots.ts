export type EntryType = "root" | "prefix" | "suffix" | "unknown";

export type RootLevel = "junior" | "middle" | "senior" | "other";

// 一个例词可能有词性、中文释义和构词拆解。
// isInitiallyHidden 来自原网页的隐藏示例标记，后续做“展开更多”或难度排序时可用。
export type WordExample = {
  word: string;
  partOfSpeech: string | null;
  definitionZh: string | null;
  decomposition: string | null;
  isInitiallyHidden: boolean;
};

// 词根/前缀/后缀的主数据结构。
// url 只用于开发追溯和重新校验数据来源，不应该直接展示在用户界面里。
export type WordRootEntry = {
  id: string;
  slug: string;
  url: string;
  type: EntryType;
  title: string;
  forms: string[];
  indication: string;
  meaningEn: string | null;
  meaningZh: string | null;
  levels: RootLevel[];
  isInCoreRootList: boolean;
  examples: WordExample[];
};

// App 当前直接加载整份 JSON 数据。
// 等搜索体验稳定后，可以把 entries 迁移到 SQLite，只保留同样的字段形状。
export type WordRootsDataset = {
  source: string;
  generatedAt: string | null;
  counts: {
    entries: number;
    examples: number;
    byType: Record<EntryType, number>;
    byLevel: Record<RootLevel, number>;
  };
  entries: WordRootEntry[];
};
