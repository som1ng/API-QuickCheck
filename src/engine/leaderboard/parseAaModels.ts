import type { AaModelRow } from '../../types/leaderboard';
import { metric, positiveInteger, record, requiredText } from './fields';

function pricePerMillion(value: unknown): number | null {
  // OpenRouter quotes USD per token. A dynamic router's "-1" is not a price.
  if (value == null || value === '-1') return null;
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new Error('Invalid OpenRouter price');
  }
  return metric(Number((Number(value) * 1e6).toFixed(6)), 'OpenRouter price');
}

export function parseAaModels(models: unknown[]): AaModelRow[] {
  const bySlug = new Map<string, AaModelRow>();
  for (const item of models) {
    const model = record(item);
    if (model.benchmarks == null) continue;
    const raw = record(model.benchmarks).artificial_analysis;
    if (raw == null) continue;
    const scores = record(raw);
    const indices = {
      intelligenceIndex: metric(scores.intelligence_index, 'intelligence_index', 100),
      codingAgentIndex: metric(scores.coding_agent_index, 'coding_agent_index', 100),
      multilingualIndex: metric(scores.multilingual_index, 'multilingual_index', 100),
      opennessIndex: metric(scores.openness_index, 'openness_index', 100),
    };
    if (Object.values(indices).every((score) => score === null)) continue;

    const slug = requiredText(model.canonical_slug, 'canonical_slug');
    const id = requiredText(model.id, 'id');
    if (!/^[\w-][\w.-]*\/[\w-][\w.:-]*$/.test(id)) throw new Error('Invalid OpenRouter model id');
    // Batch, free and TEE routes often share one checkpoint. Prefer its base route.
    if (bySlug.has(slug) && id.includes(':')) continue;
    const display = requiredText(model.name, 'name');
    const separator = display.indexOf(': ');
    const creator = separator > 0 ? display.slice(0, separator) : id.split('/')[0];
    const name = separator > 0 ? display.slice(separator + 2).trim() : display;
    const pricing = record(model.pricing ?? {});
    bySlug.set(slug, {
      rank: null,
      name,
      slug,
      creator,
      ...indices,
      inputPerMillionUsd: pricePerMillion(pricing.prompt),
      outputPerMillionUsd: pricePerMillion(pricing.completion),
      contextWindow: model.context_length == null ? null : positiveInteger(model.context_length, 'context_length'),
      modelUrl: `https://openrouter.ai/${id}`,
    });
  }

  const rows = [...bySlug.values()].sort((a, b) =>
    (b.intelligenceIndex ?? -1) - (a.intelligenceIndex ?? -1) || a.slug.localeCompare(b.slug)
  );
  rows.forEach((row, i) => {
    if (row.intelligenceIndex !== null) {
      const previous = rows[i - 1];
      row.rank = previous?.intelligenceIndex === row.intelligenceIndex ? previous.rank : i + 1;
    }
  });
  return rows;
}
