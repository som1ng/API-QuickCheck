export type LeaderboardSource = 'aa-models' | 'arena-agent';

export interface LeaderboardSnapshot<T> {
  source: LeaderboardSource;
  sourceUrl: string;
  sourceName: string;
  attribution: string;
  fetchedAt: string;
  asOf: string;
  rowCount: number;
  rows: T[];
}

export interface AaModelRow {
  // Rank within the catalog by Intelligence Index. Other indices never stand in for it.
  rank: number | null;
  name: string;
  slug: string;
  creator: string;
  intelligenceIndex: number | null;
  codingAgentIndex: number | null;
  multilingualIndex: number | null;
  opennessIndex: number | null;
  inputPerMillionUsd: number | null;
  outputPerMillionUsd: number | null;
  contextWindow: number | null;
  modelUrl: string;
}

export interface ArenaAgentRow {
  rank: number;
  name: string;
  lab: string;
  license?: string;
  indexScore: number;
  codingIndex: number | null;
  chatIndex: number | null;
  workIndex: number | null;
  sessions: number;
  costPerTaskP50Usd: number | null;
  outputTokensP50: number | null;
}
