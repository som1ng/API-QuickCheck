import type { ArenaAgentRow } from '../../types/leaderboard';
import { metric, positiveInteger, record, requiredText } from './fields';

function key(row: Record<string, unknown>): string {
  return JSON.stringify([requiredText(row.organization, 'organization'), requiredText(row.model_name, 'model_name')]);
}

function publicationDate(row: Record<string, unknown>): string {
  const date = requiredText(row.leaderboard_publish_date, 'leaderboard_publish_date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) {
    throw new Error('Invalid Arena publication date');
  }
  return date;
}

// The latest split contains both the overall leaderboard and per-category ranks.
// The separate agent split carries P50 measurements, not the new index scores.
export function parseArenaAgents(capabilities: unknown[], measurements: unknown[]) {
  const overall = new Map<string, Record<string, unknown>>();
  const categories = new Map<string, Map<string, number>>();
  const costs = new Map<string, Record<string, unknown>>();
  const dates = new Set<string>();
  for (const item of capabilities) {
    const row = record(item);
    const category = requiredText(row.category, 'category');
    if (!['overall', 'code', 'work', 'chat'].includes(category)) continue;
    const model = key(row);
    dates.add(publicationDate(row));
    const scores = categories.get(model) ?? new Map<string, number>();
    if (scores.has(category)) throw new Error('Duplicate Arena model in one category');
    const score = metric(row.index_score, 'index_score');
    if (score === null) throw new Error('Missing Arena index_score');
    scores.set(category, score);
    categories.set(model, scores);
    if (category === 'overall') overall.set(model, row);
  }
  for (const item of measurements) {
    const row = record(item);
    if (row.category !== 'overall') continue;
    dates.add(publicationDate(row));
    const model = key(row);
    if (costs.has(model)) throw new Error('Duplicate Arena measurement');
    costs.set(model, row);
  }
  if (dates.size > 1) throw new Error('Mixed Arena publication dates');
  const rows: ArenaAgentRow[] = [];
  for (const [model, row] of overall) {
    const scores = categories.get(model)!;
    const cost = costs.get(model);
    if (!cost) throw new Error('Unmatched Arena measurement');
    rows.push({
      rank: positiveInteger(row.rank, 'rank'),
      name: requiredText(row.model_name, 'model_name'),
      lab: requiredText(row.organization, 'organization'),
      license: row.license == null ? undefined : requiredText(row.license, 'license'),
      indexScore: scores.get('overall')!,
      codingIndex: scores.get('code') ?? null,
      chatIndex: scores.get('chat') ?? null,
      workIndex: scores.get('work') ?? null,
      sessions: positiveInteger(row.session_count, 'session_count'),
      costPerTaskP50Usd: metric(cost.cost_per_task_p50, 'cost_per_task_p50'),
      outputTokensP50: metric(cost.output_tokens_per_task_p50, 'output_tokens_per_task_p50'),
    });
  }
  rows.sort((a, b) => a.rank - b.rank);
  return { rows, asOf: [...dates][0] };
}
