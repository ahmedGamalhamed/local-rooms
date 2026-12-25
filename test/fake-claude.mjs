// Stands in for Claude Code in the tests: same input and output, but it does what the message says.
// What follows "The person writes:" is JSON: { calls: [[tool, args], ...] }. It answers with the results.
import fs from 'node:fs';
import readline from 'node:readline';

if (!process.argv.includes('--mcp-config')) process.exit(0); // "node --test" runs every file in this folder
const arg = (n) => process.argv[process.argv.indexOf(n) + 1];
const { url, headers } = JSON.parse(fs.readFileSync(arg('--mcp-config'), 'utf8')).mcpServers.computer;
const out = (m) => console.log(JSON.stringify(m));
const session = process.argv.includes('--resume') ? arg('--resume') : '11111111-1111-4111-8111-' + String(Date.now()).slice(-12);
let abort = null;

async function call(name, args) {
  const r = await fetch(url, { method: 'POST', signal: abort.signal, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const t = await r.text(), m = JSON.parse(t.includes('data: ') ? t.slice(t.indexOf('data: ') + 6) : t);
  return m.error ? 'RPC ' + m.error.message : (m.result.isError ? 'ERROR ' : '') + m.result.content.map((c) => c.text ?? c.type + ' ' + c.mimeType).join('');
}
async function turn(m) {
  const all = m.message.content.filter((c) => c.type === 'text').at(-1).text, mark = 'The person writes:\n\n', i = all.lastIndexOf(mark);
  const before = i < 0 ? '' : all.slice(0, i), wrote = i < 0 ? all : all.slice(i + mark.length);
  out({ type: 'system', subtype: 'init', session_id: session, tools: ['mcp__computer__read_file', ...(process.env.FAKE_EXTRA ? ['Bash'] : [])], mcp_servers: [{ name: 'computer', status: 'connected' }] });
  abort = new AbortController();
  let say;
  try {
    if (all.startsWith('/')) throw new Error('read as a command'); // as the real one does
    const ask = wrote.startsWith('{') ? JSON.parse(wrote) : {};
    const results = [];
    for (const [tool, args] of ask.calls || []) results.push(await call(tool, args));
    say = JSON.stringify({ results, before, args: ask.args ? process.argv.slice(2) : undefined, cwd: process.cwd(), images: m.message.content.filter((c) => c.type === 'image').length });
  } catch { out({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: session }); return; }
  out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: say.slice(0, 5) } } });
  out({ type: 'assistant', message: { content: [{ type: 'text', text: say }] } });
  out({ type: 'result', subtype: 'success', is_error: false, session_id: session, usage: {} });
}
let last = Promise.resolve();
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l);
  if (m.type === 'control_request') { out({ type: 'control_response' }); abort?.abort(); } else last = last.then(() => turn(m));
}).on('close', () => process.exit(0));
