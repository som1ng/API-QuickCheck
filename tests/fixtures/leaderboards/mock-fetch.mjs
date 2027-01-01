// Loaded only in the sync CLI's isolated test process. All values are synthetic.
import { readFileSync } from 'node:fs';

const scenario = process.env.SYNC_TEST;
const aa = Array.from({ length: 100 }, (_, i) => ({
  name: `Example Lab: Model ${i}`,
  id: `lab/model-${i}`,
  canonical_slug: `lab/model-${i}-20260101`,
  context_length: 128000,
  pricing: { prompt: '0.000002', completion: '0.000005' },
  benchmarks: {
    artificial_analysis: {
      intelligence_index: scenario === 'no-index' ? null : i,
      openness_index: 0, coding_agent_index: 42, multilingual_index: 38,
    },
  },
}));
const agents = Array.from({ length: scenario === 'short-arena' ? 19 : 20 }, (_, i) => ({
  organization: 'lab', model_name: `Agent ${i}`, license: 'MIT',
  rank: i + 1, category: 'overall', leaderboard_publish_date: '2026-06-01',
  index_score: 1300 - i, session_count: 101 + i,
}));
const capabilities = [
  ...agents,
  ...agents.map(row => ({ ...row, category: scenario === 'missing-axis' ? 'unknown' : 'code', index_score: row.index_score - 100 })),
  ...agents.map(row => ({ ...row, category: 'chat' })),
  ...agents.map(row => ({ ...row, category: 'work' })),
  // A new sub-board is not evidence of additional ranked agents.
  ...Array.from({ length: 23 }, () => ({ category: 'other' })),
];
const measurements = agents.toReversed().map(row => ({
  ...row, score: 0.17, cost_per_task_p50: row.rank / 100, output_tokens_per_task_p50: row.rank * 2000,
}));

globalThis.fetch = async (url, options) => {
  if (options.redirect !== 'manual' || new Headers(options.headers).has('authorization')) {
    return new Response(null, { status: 403 });
  }
  if (url.href === 'https://openrouter.ai/api/v1/models') {
    if (scenario === 'redirect') return Response.redirect('https://example.org/private-canary');
    if (scenario === 'html') return new Response('<html>private-canary</html>', { headers: { 'Content-Type': 'text/html' } });
    if (scenario === 'bad-json') return new Response('private-canary', { headers: { 'Content-Type': 'application/json' } });
    if (scenario === 'aa-md') return new Response(readFileSync(new URL('aa-seven-columns.md', import.meta.url)));
    if (scenario === 'short-aa') aa[99] = { ...aa[0], id: 'lab/model-0:batch' };
    if (scenario === 'empty') aa.length = 0;
    return Response.json({ data: aa, total_count: aa.length, links: { next: scenario === 'partial-aa' ? '/more' : null } });
  }
  const query = url.searchParams;
  if (url.origin !== 'https://datasets-server.huggingface.co' || url.pathname !== '/rows' ||
      query.get('dataset') !== 'lmarena-ai/leaderboard-dataset' || query.get('split') !== 'latest') {
    return new Response(null, { status: 404 });
  }
  const config = query.get('config');
  const offset = Number(query.get('offset'));
  const size = Number(query.get('length'));
  if (scenario === 'arena-md') return new Response(readFileSync(new URL('arena-index.md', import.meta.url)));
  const data = config === 'agent_capability' ? capabilities : measurements;
  const rows = data.slice(offset, offset + size).map((row, i) => ({
    row_idx: offset + i, row, truncated_cells: scenario === 'truncated' ? ['model_name'] : [],
  }));
  if (scenario === 'missing-page' && offset > 0) rows.pop();
  if (scenario === 'wrong-rank' && config === 'agent_capability' && !offset) rows[0].row.index_score = 100;
  if (scenario === 'out-of-order' && offset > 0) rows[0].row_idx = 0;
  const revision = scenario === 'mixed-revision' && offset > 0 ? 'other' : 'fixture';
  return Response.json({ rows, num_rows_total: data.length, partial: scenario === 'partial' }, { headers: { 'x-revision': revision } });
};
