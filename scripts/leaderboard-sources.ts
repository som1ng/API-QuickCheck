import { setTimeout as delay } from 'node:timers/promises';
import { positiveInteger, record } from '../src/engine/leaderboard/fields';

const MODELS_URL = 'https://openrouter.ai/api/v1/models';
const ARENA_URL = 'https://datasets-server.huggingface.co/rows';
const DATASET = 'lmarena-ai/leaderboard-dataset';
const PAGE_SIZE = 100;

// Only log fixed names, counts and HTTP status, never URLs, response text or headers.
async function getJson(request: typeof fetch, url: URL, label: string) {
  for (let attempt = 1; ; attempt++) {
    const response = await request(url, {
      redirect: 'manual',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null);
    const status = response?.status ?? 'network error';
    const transient = !response || response.status === 429 || response.status >= 500;
    if (transient && attempt < 3) {
      await response?.body?.cancel();
      console.warn(`${label}: ${status}, retrying`);
      await delay(1000 * attempt);
      continue;
    }
    if (!response?.ok) throw new Error(`${label}: request failed (${status})`);
    if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      throw new Error(`${label}: expected a JSON response`);
    }
    const body: unknown = await response.json().catch(() => {
      throw new Error(`${label}: malformed JSON`);
    });
    return { body: record(body), revision: response.headers.get('x-revision') };
  }
}

async function loadModels(request: typeof fetch) {
  const url = new URL(MODELS_URL);
  const { body } = await getJson(request, url, 'AA (OpenRouter)');
  // Without limit the API returns the full catalog. Don't accept a silently truncated page.
  if (!Array.isArray(body.data) || body.total_count !== body.data.length || record(body.links).next != null) {
    throw new Error('Incomplete OpenRouter catalog');
  }
  console.log(`OpenRouter: ${body.data.length} catalog entries`);
  return body.data as unknown[];
}

async function loadArena(request: typeof fetch, config: 'agent_capability' | 'agent') {
  const rows: unknown[] = [];
  let total: number | undefined;
  let revision: string | null = null;
  do {
    const url = new URL(ARENA_URL);
    url.search = new URLSearchParams({
      dataset: DATASET, config, split: 'latest', offset: String(rows.length), length: String(PAGE_SIZE),
    }).toString();
    const page = await getJson(request, url, `Arena ${config} offset ${rows.length}`);
    const { body } = page;
    total ??= positiveInteger(body.num_rows_total, 'num_rows_total');
    if (rows.length === 0) revision = page.revision;
    if (body.partial !== false || body.num_rows_total !== total || revision !== page.revision ||
        !Array.isArray(body.rows) || body.rows.length !== Math.min(PAGE_SIZE, total - rows.length)) {
      throw new Error(`Incomplete or inconsistent Arena ${config} page at offset ${rows.length}`);
    }
    for (const entry of body.rows) {
      const cell = record(entry);
      if (cell.row_idx !== rows.length || !Array.isArray(cell.truncated_cells) || cell.truncated_cells.length) {
        throw new Error(`Incomplete Arena ${config} row at offset ${rows.length}`);
      }
      rows.push(cell.row);
    }
  } while (rows.length < total);
  console.log(`Arena ${config}: ${rows.length} records in ${Math.ceil(total / PAGE_SIZE)} page(s)`);
  return { rows, revision };
}

export async function fetchLeaderboards(request: typeof fetch = fetch) {
  const [models, capabilities, measurements] = await Promise.all([
    loadModels(request), loadArena(request, 'agent_capability'), loadArena(request, 'agent'),
  ]);
  if (capabilities.revision !== measurements.revision) throw new Error('Mixed Arena dataset revisions');
  return { models, capabilities: capabilities.rows, measurements: measurements.rows };
}
