import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAaModels } from '../src/engine/leaderboard/parseAaModels';
import { parseArenaAgents } from '../src/engine/leaderboard/parseArenaAgents';
import type { AaModelRow, ArenaAgentRow, LeaderboardSnapshot } from '../src/types/leaderboard';
import { fetchLeaderboards } from './leaderboard-sources';

const directory = 'src/content/leaderboards';
const aaPath = join(directory, 'aa-models.json');
const arenaPath = join(directory, 'arena-agents.json');

async function sync() {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--check')) throw new Error('Usage: npm run sync:leaderboards -- [--check]');
  const { models, capabilities, measurements } = await fetchLeaderboards();
  const aaRows = parseAaModels(models);
  const { rows: arenaRows, asOf } = parseArenaAgents(capabilities, measurements);
  const ranked = aaRows.filter(row => row.intelligenceIndex !== null).length;
  console.log(`AA: ${aaRows.length} distinct models (${ranked} with Intelligence Index). Arena: ${arenaRows.length} overall.`);

  // Validate BOTH snapshots before staging either file. Only scored, distinct models count.
  if (aaRows.length < 100) {
    throw new Error(`AA snapshot aborted: only ${aaRows.length} rows parsed (expected >= 100)`);
  }
  if (arenaRows.length < 20) {
    throw new Error(`Arena snapshot aborted: only ${arenaRows.length} rows parsed (expected >= 20)`);
  }
  if (!ranked) throw new Error('AA snapshot aborted: missing Intelligence Index');
  if (arenaRows[0].rank !== 1 || arenaRows.some((row, i) => i > 0 && row.indexScore > arenaRows[i - 1].indexScore)) {
    throw new Error('Arena snapshot aborted: inconsistent overall ranking');
  }
  for (const key of ['codingIndex', 'workIndex', 'chatIndex', 'costPerTaskP50Usd', 'outputTokensP50'] as const) {
    if (arenaRows.every(row => row[key] === null)) throw new Error(`Arena snapshot aborted: missing ${key}`);
  }
  for (const key of ['codingAgentIndex', 'opennessIndex', 'multilingualIndex', 'contextWindow', 'inputPerMillionUsd', 'outputPerMillionUsd'] as const) {
    if (aaRows.every(row => row[key] === null)) throw new Error(`AA snapshot aborted: missing ${key}`);
  }

  const fetchedAt = new Date().toISOString();
  const today = fetchedAt.slice(0, 10);
  const previousAa = readFileSync(aaPath, 'utf8');
  const previousArena = readFileSync(arenaPath, 'utf8');
  if (asOf > today || asOf < JSON.parse(previousArena).asOf) {
    throw new Error('Arena snapshot aborted: future or regressing publication date');
  }

  const aa: LeaderboardSnapshot<AaModelRow> = {
    source: 'aa-models',
    sourceUrl: 'https://openrouter.ai/api/v1/models',
    sourceName: 'Artificial Analysis via OpenRouter',
    attribution: 'Source: Artificial Analysis (artificialanalysis.ai) via OpenRouter (openrouter.ai/rankings). Best scores per index, deduplicated by checkpoint. Context and token prices from OpenRouter.',
    fetchedAt,
    asOf: today,
    rowCount: aaRows.length,
    rows: aaRows,
  };
  const arena: LeaderboardSnapshot<ArenaAgentRow> = {
    source: 'arena-agent',
    sourceUrl: 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset',
    sourceName: 'Arena Agent Leaderboard',
    attribution: 'Arena, lmarena-ai/leaderboard-dataset (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/). Joined agent_capability indices and agent P50 measurements by model and organization.',
    fetchedAt,
    asOf,
    rowCount: arenaRows.length,
    rows: arenaRows,
  };
  console.log(`Validated AA as of ${today} and Arena as of ${asOf}.`);
  if (args.includes('--check')) return;

  const stage = mkdtempSync(join(directory, '.sync-'));
  try {
    writeFileSync(join(stage, 'aa.json'), JSON.stringify(aa, null, 2) + '\n');
    writeFileSync(join(stage, 'arena.json'), JSON.stringify(arena, null, 2) + '\n');
    renameSync(join(stage, 'aa.json'), aaPath);
    try {
      renameSync(join(stage, 'arena.json'), arenaPath);
    } catch (error) {
      writeFileSync(aaPath, previousAa);
      throw error;
    }
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  console.log('Updated both leaderboard snapshots.');
}

sync().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
