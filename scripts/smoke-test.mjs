#!/usr/bin/env node
// Local read-only smoke test for jvlang-relay-status extension endpoints (zero API keys)
const ALIVE_URL = 'https://jvlangai.com/assets/v2/data/alive.json';
const MCP_URL = 'https://jvlangai.com/mcp';

async function main() {
  const aliveRes = await fetch(ALIVE_URL);
  if (!aliveRes.ok) throw new Error(`alive.json HTTP ${aliveRes.status}`);
  const alive = await aliveRes.json();
  const s = (alive.s || []).length;
  const r = (alive.r || []).length;
  const w = (alive.w || []).length;
  const total = s + r + w;
  if (total < 100 || s < 50) throw new Error(`Unexpected alive counts: ${s}/${total}`);

  const mcpRes = await fetch(MCP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_cheapest_model', arguments: { model: 'claude-opus-5', limit: 3 } }
    })
  });
  if (!mcpRes.ok) throw new Error(`MCP HTTP ${mcpRes.status}`);
  const mcp = await mcpRes.json();
  const text = mcp?.result?.content?.[0]?.text || '';
  if (!text) throw new Error('Empty MCP response');

  console.log(JSON.stringify({
    ok: true,
    day: alive.day,
    total,
    online: s,
    onlineRate: `${((s / total) * 100).toFixed(1)}%`,
    recentDown: r,
    warningDown: w,
    mcpSampleLen: text.length
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
