import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAaModels } from '../src/engine/leaderboard/parseAaModels';
import { parseArenaAgents } from '../src/engine/leaderboard/parseArenaAgents';
import { filterAndSortAaModels, filterAndSortArenaAgents } from '../src/engine/leaderboard/leaderboardService';

const model = {
  id: 'lab/model', canonical_slug: 'lab/model-20260101', name: 'Example Lab: Model',
  context_length: 128000, pricing: { prompt: '0', completion: '0.0000025' },
  benchmarks: { artificial_analysis: { intelligence_index: 61, coding_agent_index: 54, openness_index: 0 } },
};
const agent = {
  model_name: 'Agent', organization: 'lab', category: 'overall', rank: 1,
  license: 'MIT', session_count: 315, index_score: 1245.5, leaderboard_publish_date: '2026-06-01',
};
const measurement = { ...agent, score: -0.12, cost_per_task_p50: 0, output_tokens_per_task_p50: 109200 };

describe('Leaderboard parsers', () => {
  test('AA deduplicates routes in either order, keeps zeroes and uses per-million prices', () => {
    const batch = { ...model, id: 'lab/model:batch', name: 'Example Lab: Model (batch)' };
    const rows = parseAaModels([batch, model, { name: 'Unscored' }, { benchmarks: { design_arena: [] } }]);
    assert.deepEqual(rows, parseAaModels([model, batch]));
    assert.deepEqual(rows, [{
      rank: 1, creator: 'Example Lab', name: 'Model', slug: model.canonical_slug,
      intelligenceIndex: 61, codingAgentIndex: 54, opennessIndex: 0, multilingualIndex: null,
      contextWindow: 128000, inputPerMillionUsd: 0, outputPerMillionUsd: 2.5,
      modelUrl: 'https://openrouter.ai/lab/model',
    }]);
  });

  test('missing intelligence gets no rank, equal scores tie and nulls sort last', () => {
    const item = (id: string, score: number | null) => ({
      ...model, id: `lab/${id}`, canonical_slug: `lab/${id}`, name: id,
      benchmarks: { artificial_analysis: { intelligence_index: score, multilingual_index: 88 } },
    });
    const rows = parseAaModels([item('c', 0), item('a', 64), item('b', 64), item('d', null)]);
    assert.deepEqual(rows.map(r => r.rank), [1, 1, 3, null]);
    assert.deepEqual(filterAndSortAaModels(rows, '', 'all', 'intelligenceIndex', 'asc').map(r => r.name), ['c', 'a', 'b', 'd']);
    assert.equal(parseAaModels([{ ...model, benchmarks: { artificial_analysis: { coding_index: 50 } } }]).length, 0);
  });

  test('invalid scores, prices and unexpected model links cannot silently become valid rows', () => {
    for (const value of ['42', -1, 101, Infinity, NaN]) {
      assert.throws(() => parseAaModels([{ ...model, benchmarks: { artificial_analysis: { intelligence_index: value } } }]), /intelligence_index/);
    }
    assert.throws(() => parseAaModels([{ ...model, pricing: { prompt: '16.3 min' } }]), /price/);
    assert.throws(() => parseAaModels([{ ...model, id: 'https://example.org' }]), /model id/);
  });

  test('Arena joins categories and costs by organization and model, never by rank or offset', () => {
    const other = { ...agent, organization: 'other', rank: 2, index_score: 1190 };
    const { rows, asOf } = parseArenaAgents([
      other, { ...agent, category: 'code', rank: 3, index_score: 1250 }, agent,
    ], [{ ...measurement, organization: 'other', cost_per_task_p50: 5 }, measurement]);
    assert.equal(asOf, '2026-06-01');
    assert.deepEqual(rows[0], {
      rank: 1, name: 'Agent', lab: 'lab', license: 'MIT', indexScore: 1245.5, codingIndex: 1250,
      workIndex: null, chatIndex: null, sessions: 315, costPerTaskP50Usd: 0, outputTokensP50: 109200,
    });
    assert.equal(rows[1].codingIndex, null);
    assert.equal(filterAndSortArenaAgents(rows, '', 'all', 'costPerTaskP50Usd')[0].lab, 'other');
  });

  test('Arena rejects duplicate rows, missing measurements, mixed dates and malformed units', () => {
    assert.throws(() => parseArenaAgents([agent, agent], [measurement]), /Duplicate/);
    assert.throws(() => parseArenaAgents([agent], []), /Unmatched/);
    assert.throws(() => parseArenaAgents([agent], [{ ...measurement, leaderboard_publish_date: '2026-05-31' }]), /Mixed/);
    assert.throws(() => parseArenaAgents([{ ...agent, leaderboard_publish_date: '2026-02-30' }], [measurement]), /date/);
    assert.throws(() => parseArenaAgents([agent], [{ ...measurement, output_tokens_per_task_p50: '16.3 min' }]), /output_tokens/);
    assert.throws(() => parseArenaAgents([{ ...agent, index_score: null }], [measurement]), /index_score/);
  });
});

// Execute the workflow's real CLI against isolated files, without network access or credentials.
function runSync(scenario: string, ...args: string[]) {
  const cwd = mkdtempSync(join(tmpdir(), 'leaderboards-'));
  const dir = join(cwd, 'src/content/leaderboards');
  const aa = join(dir, 'aa-models.json');
  const arena = join(dir, 'arena-agents.json');
  const originalAa = '{"source":"aa-models","asOf":"2026-04-01"}';
  const originalArena = JSON.stringify({ source: 'arena-agent', asOf: scenario === 'older' ? '2026-06-02' : '2026-04-01' });
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(aa, originalAa);
    writeFileSync(arena, originalArena);
    const result = spawnSync(process.execPath, [
      '--import', import.meta.resolve('tsx'),
      '--import', new URL('./fixtures/leaderboards/mock-fetch.mjs', import.meta.url).href,
      fileURLToPath(new URL('../scripts/sync-leaderboards.ts', import.meta.url)), ...args,
    ], { cwd, encoding: 'utf8', timeout: 15000, env: { ...process.env, SYNC_TEST: scenario } });
    assert.ifError(result.error);
    const logs = result.stdout + result.stderr;
    assert.doesNotMatch(logs, /private-canary/);
    assert.deepEqual(readdirSync(dir).sort(), ['aa-models.json', 'arena-agents.json']);
    const newAa = readFileSync(aa, 'utf8');
    const newArena = readFileSync(arena, 'utf8');
    if (scenario !== 'ok' || args.includes('--check')) {
      assert.equal(newAa, originalAa);
      assert.equal(newArena, originalArena);
    }
    return { status: result.status, logs, aa: JSON.parse(newAa), arena: JSON.parse(newArena) };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe('Leaderboard sync CLI', () => {
  test('accepts exactly 100/20, paginates, attributes both feeds and writes a matched pair', () => {
    const { status, logs, aa, arena } = runSync('ok');
    assert.equal(status, 0, logs);
    assert.match(logs, /103 records in 2 page/);
    assert.equal(aa.rowCount, 100);
    assert.equal(aa.rows[0].intelligenceIndex, 99);
    assert.match(aa.attribution, /Artificial Analysis.*OpenRouter/);
    assert.equal(arena.rowCount, 20);
    assert.equal(arena.rows[0].codingIndex, 1200);
    assert.equal(arena.rows[0].outputTokensP50, 2000);
    assert.equal(arena.asOf, '2026-06-01');
    assert.match(arena.attribution, /CC BY 4\.0/);
    assert.equal(aa.fetchedAt, arena.fetchedAt);
  });

  test('--check validates without updating files or timestamps', () => {
    const { status, logs } = runSync('ok', '--check');
    assert.equal(status, 0, logs);
    assert.match(logs, /Validated/);
  });

  for (const [scenario, failure] of Object.entries({
    empty: /AA snapshot aborted: only 0 rows parsed/,
    'short-aa': /AA snapshot aborted: only 99 rows parsed/,
    'short-arena': /Arena snapshot aborted: only 19 rows parsed/,
    'no-index': /missing Intelligence Index/,
    'missing-axis': /missing codingIndex/,
    'wrong-rank': /inconsistent overall ranking/,
    'out-of-order': /Incomplete Arena/,
    older: /regressing publication date/,
    html: /expected a JSON response/,
    'aa-md': /expected a JSON response/,
    'arena-md': /expected a JSON response/,
    'bad-json': /malformed JSON/,
    redirect: /request failed \(302\)/,
    'partial-aa': /Incomplete OpenRouter/,
    partial: /inconsistent Arena/,
    truncated: /Incomplete Arena/,
    'mixed-revision': /inconsistent Arena/,
    'missing-page': /inconsistent Arena/,
  })) {
    test(`${scenario} fails closed and leaves both snapshots byte-for-byte unchanged`, () => {
      const { status, logs } = runSync(scenario);
      assert.equal(status, 1, logs);
      assert.match(logs, failure);
    });
  }
});
