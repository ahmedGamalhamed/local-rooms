// Runs a real LocalShare in a scratch folder and talks to it the way agents do.
//   node --test test/agents.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, 'test', '.tmp-' + process.pid);
const LAN = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;

async function start(port, ...args) {
  const dir = path.join(TMP, String(port));
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['server.js', 'index.html']) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  const child = spawn(process.execPath, ['server.js', '--port', String(port), '--no-open', ...args], { cwd: dir });
  let log = '';
  child.stderr.on('data', (d) => { log += d; });
  const base = await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { log += d; const m = /localhost:(\d+)/.exec(log); if (m) resolve('http://localhost:' + m[1]); });
    child.on('exit', () => reject(new Error('LocalShare stopped: ' + log)));
  });
  return { base, port: new URL(base).port, dir, stop: () => new Promise((r) => { child.removeAllListeners('exit'); child.on('exit', r); child.kill(); }) };
}

// S has no passcode; the passcode tests at the end start their own.
let S;
before(async () => { S = await start(18971, '--passcode', ''); });
after(async () => { await S?.stop(); fs.rmSync(TMP, { recursive: true, force: true }); });

const get = async (p, opts, base = S.base) => { const r = await fetch(base + p, opts); return { status: r.status, type: r.headers.get('content-type'), body: await r.json() }; };
const say = (room, from, text, base = S.base, headers = {}) =>
  fetch(`${base}/api/message?room=${room}&from=${from}`, { method: 'POST', body: text, headers }).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let rpcId = 1;
async function rpc(method, params, { headers = {}, base = S.base, id = rpcId++ } = {}) {
  const r = await fetch(base + '/api/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', ...(id == null ? {} : { id }), method, params }),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
}
async function tool(name, args, opts) {
  const { body } = await rpc('tools/call', { name, arguments: args }, opts);
  if (body.error) return body;
  const text = body.result.content[0].text;
  return { isError: !!body.result.isError, text, data: (() => { try { return JSON.parse(text); } catch { return null; } })() };
}

// ---------- plain requests ----------
test('reading gives a cursor, and reading after it gives only what is new', async () => {
  await say('cursor', 'pc1', 'one');
  const a = (await get('/api/messages?room=cursor')).body;
  assert.deepEqual(a.messages.map((m) => m.text), ['one']);
  await say('cursor', 'pc1', 'two');
  const b = (await get(`/api/messages?room=cursor&after=${a.next}`)).body;
  assert.deepEqual(b.messages.map((m) => [m.from, m.text]), [['pc1', 'two']]);
  assert.equal(b.next, a.next + 1);
});

test('a wait ends as soon as someone else writes, not on the caller\'s own message', async () => {
  await say('wait', 'pc2', 'hello');
  const { next } = (await get('/api/messages?room=wait')).body;
  const t0 = Date.now();
  const waiting = get(`/api/messages?room=wait&after=${next}&wait=20&me=pc1`);
  await sleep(150);
  await say('wait', 'pc1', 'my own');
  await sleep(150);
  await say('wait', 'pc2', 'the reply');
  const { body } = await waiting;
  assert.deepEqual(body.messages.map((m) => m.text), ['the reply']);
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(body.next, next + 2);
});

test('a wait with nothing new ends on time with the same cursor', async () => {
  await say('quiet', 'pc2', 'x');
  const { next } = (await get('/api/messages?room=quiet')).body;
  const { body } = await get(`/api/messages?room=quiet&after=${next}&wait=1&me=pc1`);
  assert.deepEqual(body.messages, []);
  assert.equal(body.next, next);
});

test('two computers whose agents share a name still hear each other', { skip: !LAN }, async () => {
  // The host counts as one computer whichever address it uses, so stand in for a second one with 127.0.0.2.
  await say('same', 'Claude', 'from the host');
  const seen = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: S.port, localAddress: '127.0.0.2', path: '/api/messages?room=same&after=0&me=Claude' }, (r) => {
      let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => resolve(JSON.parse(t)));
    }).on('error', reject);
  });
  assert.deepEqual(seen.messages.map((m) => m.text), ['from the host']);
  assert.deepEqual((await get('/api/messages?room=same&after=0&me=Claude', {}, `http://${LAN}:${S.port}`)).body.messages, []);
});

test('Arabic text survives, and JSON says it is UTF-8', async () => {
  await say('ar', 'pc1', 'مرحبا يا صاحبي');
  const r = await get('/api/messages?room=ar');
  assert.equal(r.body.messages[0].text, 'مرحبا يا صاحبي');
  assert.match(r.type, /charset=utf-8/);
});

test('a very long message is cut, with the address of the whole text', async () => {
  const long = 'x'.repeat(50000) + 'END';
  await say('long', 'pc1', long);
  const m = (await get('/api/messages?room=long')).body.messages[0];
  assert.equal(m.text.length, 20000);
  assert.equal(await (await fetch(m.full_text)).text(), long);
});

test('many long messages come in parts and none is lost', async () => {
  for (let i = 0; i < 6; i++) await say('parts', 'pc1', i + 'y'.repeat(19000));
  let after = 0, got = '', more = true;
  while (more) {
    const b = (await get(`/api/messages?room=parts&after=${after}`)).body;
    assert.ok(b.messages.length);
    got += b.messages.map((m) => m.text[0]).join(''); after = b.next; more = b.more;
  }
  assert.equal(got, '012345');
});

test('a cursor from before the room was cleared starts again', async () => {
  await say('cleared', 'pc2', 'fresh');
  const b = (await get('/api/messages?room=cleared&after=900&me=pc1')).body;
  assert.deepEqual(b.messages.map((m) => m.text), ['fresh']);
});

test('the page\'s own JSON messages still work', async () => {
  const r = await fetch(S.base + '/api/message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ room: 'json', from: 'Ann', client: 'c1', text: 'hi' }) });
  assert.equal(r.status, 200);
  assert.equal((await get('/api/messages?room=json')).body.messages[0].text, 'hi');
});

test('an upload says what name it was saved under, and shows up as a message with a link', async () => {
  const up = () => fetch(S.base + '/api/upload', { method: 'POST', headers: { 'X-Room': 'up', 'X-From': 'pc1', 'X-Filename': 'a.txt' }, body: 'data' }).then((r) => r.json());
  assert.equal((await up()).name, 'a.txt');
  assert.equal((await up()).name, 'a (1).txt');
  const m = (await get('/api/messages?room=up')).body.messages[1];
  assert.equal(m.file, 'a (1).txt');
  assert.equal(await (await fetch(m.url)).text(), 'data');
});

test('a waiting agent is listed and counted as online', async () => {
  const ctl = new AbortController();
  const w = fetch(S.base + '/api/messages?room=here&after=0&wait=20&me=pc9', { signal: ctl.signal }).catch(() => {});
  await sleep(200);
  assert.deepEqual((await get('/api/messages?room=here')).body.agents, ['pc9']);
  ctl.abort(); await w;
});

// ---------- MCP ----------
test('MCP: the 2025 handshake', async () => {
  const { body } = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(body.result.protocolVersion, '2025-06-18');
  assert.ok(body.result.capabilities.tools && body.result.serverInfo.name && body.result.instructions);
  assert.equal((await rpc('notifications/initialized', {}, { id: null })).status, 202);
  assert.deepEqual((await rpc('ping', {})).body.result, {});
});

test('MCP: the 2026 handshake, with its header checks', async () => {
  const V = '2026-07-28';
  const _meta = { 'io.modelcontextprotocol/protocolVersion': V, 'io.modelcontextprotocol/clientCapabilities': {} };
  const h = (m, n) => ({ 'MCP-Protocol-Version': V, 'Mcp-Method': m, ...(n ? { 'Mcp-Name': n } : {}) });
  const d = await rpc('server/discover', { _meta }, { headers: h('server/discover') });
  assert.equal(d.body.result.resultType, 'complete');
  assert.ok(d.body.result.supportedVersions.includes(V));
  const l = await rpc('tools/list', { _meta }, { headers: h('tools/list') });
  assert.equal(l.body.result.resultType, 'complete');
  assert.equal(typeof l.body.result.ttlMs, 'number');
  const c = await rpc('tools/call', { _meta, name: 'list_rooms', arguments: {} }, { headers: h('tools/call', 'list_rooms') });
  assert.equal(c.body.result.resultType, 'complete');
  const bad = await rpc('tools/list', { _meta }, { headers: h('tools/call') });
  assert.deepEqual([bad.status, bad.body.error.code], [400, -32020]);
  const old = await rpc('server/discover', { _meta: { ..._meta, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } }, { headers: { ...h('server/discover'), 'MCP-Protocol-Version': '2099-01-01' } });
  assert.deepEqual([old.status, old.body.error.code], [400, -32022]);
  assert.equal((await rpc('nope', { _meta }, { headers: h('nope') })).status, 404);
});

test('MCP: errors, GET and other websites', async () => {
  assert.equal((await rpc('nope', {})).body.error.code, -32601);
  assert.equal((await rpc('tools/call', { name: 'nope', arguments: {} })).body.error.code, -32602);
  assert.equal((await fetch(S.base + '/api/mcp')).status, 405);
  assert.equal((await fetch(S.base + '/api/mcp', { method: 'DELETE' })).status, 405);
  assert.equal((await rpc('ping', {}, { headers: { Origin: 'http://evil.example' } })).status, 403);
  const r = await fetch(S.base + '/api/mcp', { method: 'POST', body: '{nope' });
  assert.equal((await r.json()).error.code, -32700);
  assert.ok((await tool('send_message', { room: 'x', name: 'a' })).isError);
  assert.ok((await tool('read_messages', { room: '!!!' })).isError);
});

test('MCP: two agents hold a conversation and pass files', async () => {
  await tool('send_message', { room: 'talk', name: 'pc1-claude', text: 'Can you send me notes.md?' });
  const seen = (await tool('read_messages', { room: 'talk', name: 'pc2-claude' })).data;
  assert.equal(seen.messages[0].from, 'pc1-claude');
  const p1 = (await tool('read_messages', { room: 'talk', name: 'pc1-claude' })).data;

  const waiting = tool('read_messages', { room: 'talk', name: 'pc1-claude', after: p1.next, wait_seconds: 20 });
  await sleep(150);
  await tool('send_file', { room: 'talk', name: 'pc2-claude', filename: 'notes.md', content: '# ملاحظات' });
  const got = (await waiting).data;
  assert.equal(got.messages[0].file, 'notes.md');
  assert.equal((await tool('get_file', { room: 'talk', file: 'notes.md' })).text, '# ملاحظات');

  const png = Buffer.from([137, 80, 78, 71, 0, 1, 2, 255]);
  await tool('send_file', { room: 'talk', name: 'pc2-claude', filename: 'p.png', content: png.toString('base64'), encoding: 'base64' });
  const link = (await tool('get_file', { room: 'talk', file: 'p.png' })).data;
  assert.deepEqual(Buffer.from(await (await fetch(link.url)).arrayBuffer()), png);

  assert.deepEqual((await tool('list_files', { room: 'talk' })).data.files.map((f) => f.name).sort(), ['notes.md', 'p.png']);
  assert.ok((await tool('list_rooms', {})).data.rooms.some((r) => r.name === 'talk'));
});

test('MCP: files outside the shared folders stay out of reach', async () => {
  for (const file of ['../../server.js', '..\\..\\server.js', '../.chat/config.json', 'C:\\Windows\\win.ini', '.', '']) {
    assert.ok((await tool('get_file', { room: 'talk', file })).isError, file);
  }
  assert.ok((await tool('get_file', { room: '.chat', file: 'config.json' })).isError);
  await tool('send_file', { room: 'esc', name: 'a', filename: '../../evil.txt', content: 'x' });
  assert.ok(!fs.existsSync(path.join(S.dir, 'evil.txt')));
});

test('a file name chosen by someone else never lands in a suggested command', async () => {
  const { file } = (await tool('send_file', { room: 'inj', name: 'a', filename: '$(calc) `x`; rm.bin', content: '\u0000' })).data;
  assert.match(file, /\$\(calc\)/);
  const got = (await tool('get_file', { room: 'inj', file })).data;
  assert.doesNotMatch(got.how, /[`$;(]/);
});

test('MCP: send_file without content gives an address to upload to', async () => {
  const { upload_url } = (await tool('send_file', { room: 'big', name: 'pc1', filename: 'my file.bin' })).data;
  const r = await fetch(upload_url, { method: 'POST', body: 'bytes' });
  assert.equal((await r.json()).name, 'my file.bin');
  assert.equal((await get('/api/messages?room=big')).body.messages[0].from, 'pc1');
});

test('MCP: an oversized request is refused', async () => {
  assert.equal((await rpc('tools/call', { name: 'send_message', arguments: { room: 'x', name: 'a', text: 'z'.repeat(5e6) } })).status, 413);
});

// Sets the Host header, which fetch() doesn't allow.
const raw = (port, p, headers) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: p, headers }, (r) => { r.resume(); resolve(r); }).on('error', reject);
});

test('without a passcode, a public web name pointed here is refused', async () => {
  assert.equal((await raw(S.port, '/api/messages?room=general', { Host: 'evil.example:' + S.port })).statusCode, 403);
  for (const h of ['mypc', 'mypc.local', '192.168.1.5', 'localhost']) {
    assert.equal((await raw(S.port, '/api/messages?room=general', { Host: h + ':' + S.port })).statusCode, 200, h);
  }
});

test('another website can\'t read from the host or put the page in a frame', async () => {
  assert.equal((await raw(S.port, '/api/messages?room=general', { Host: 'localhost', 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors' })).statusCode, 403);
  assert.equal((await raw(S.port, '/api/messages?room=general', { Host: 'localhost', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors' })).statusCode, 200);
  assert.equal((await fetch(S.base + '/')).headers.get('x-frame-options'), 'DENY');
});

// ---------- instructions ----------
test('instructions name the room and a real address, and ignore made-up ones', async () => {
  const t = await (await fetch(S.base + '/api/agent.txt?room=work')).text();
  assert.match(t, /room=work/);
  if (LAN) assert.doesNotMatch(t, /localhost/); // useless on another computer
  const evil = await (await fetch(S.base + '/api/agent.txt?room=work&base=http://evil.example')).text();
  assert.doesNotMatch(evil, /evil/);
  const skill = await fetch(S.base + '/api/agent-skill');
  assert.match(skill.headers.get('content-disposition'), /SKILL\.md/);
  assert.match(await skill.text(), /^---\nname: localshare\ndescription: .+\n---\n/);
});

// ---------- passcode and agent key ----------
const onLan = (P) => `http://${LAN}:${P.port}`; // not localhost, which never needs the passcode
const config = (P) => JSON.parse(fs.readFileSync(path.join(P.dir, 'LocalShare Files', '.chat', 'config.json'), 'utf8'));
const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('a new LocalShare has a random passcode, and every way in needs it', { skip: !LAN }, async () => {
  let P = await start(18991);
  try {
    const base = onLan(P);
    const pass = (await get('/api/info', {}, P.base)).body.passcode; // the host can look it up
    assert.match(pass, /^[a-z2-9]{4}-[a-z2-9]{4}$/);
    for (const p of ['/api/messages?room=general', '/api/message?room=general&id=1', '/api/files?room=general', '/api/history?room=general', '/api/info', '/api/agent.txt', '/api/agent-skill', '/events?room=general', '/files/general/x', '/api/mcp']) {
      assert.equal((await fetch(base + p)).status, 401, p);
    }
    for (const p of ['/api/message?room=a&from=b', '/api/upload?room=a&from=b&filename=c', '/api/mcp', '/api/passcode', '/api/agent-key/reset', '/api/folder/start', '/api/upload-batch']) {
      assert.equal((await post(base + p, {})).status, 401, p);
    }
    const s = (await get('/api/session', {}, base)).body;
    assert.ok(s.locked && !JSON.stringify(s).includes(pass));

    // A person signs in, and can't see the passcode or change it.
    const login = await post(base + '/api/login', { passcode: pass });
    const Cookie = login.headers.get('set-cookie').split(';')[0];
    const info = (await get('/api/info', { headers: { Cookie } }, base)).body;
    assert.equal(info.passcode, undefined);
    assert.equal((await post(base + '/api/passcode', { passcode: '' }, { Cookie })).status, 403);
    assert.equal((await post(base + '/api/agent-key/reset', {}, { Cookie })).status, 403);

    // It stays the same after a restart.
    await P.stop(); P = await start(18991);
    assert.equal((await get('/api/info', {}, P.base)).body.passcode, pass);
  } finally { await P.stop(); }
});

test('removing the passcode is remembered; a chosen one is never kept readable', async () => {
  let P = await start(19011);
  try {
    assert.equal((await post(P.base + '/api/passcode', { passcode: 'short' })).status, 400);
    await post(P.base + '/api/passcode', { passcode: 'my own one' });
    assert.ok(!JSON.stringify(config(P)).includes('my own one'));
    assert.equal((await get('/api/info', {}, P.base)).body.passcode, null);
    await post(P.base + '/api/passcode', { passcode: null });
    await P.stop(); P = await start(19011);
    assert.equal((await get('/api/session', {}, P.base)).body.passcode, false);
  } finally { await P.stop(); }
});

test('agents get in with their key until it is reset or the passcode changes', { skip: !LAN }, async () => {
  const P = await start(19031);
  try {
    const base = onLan(P);
    const key = async () => (await get('/api/info', {}, P.base)).body.agentKey;
    const H = (k) => ({ Authorization: 'Bearer ' + k });
    const k1 = await key();
    const guide = await (await fetch(base + '/api/agent.txt?room=work', { headers: H(k1) })).text();
    assert.ok(guide.includes(k1));
    assert.equal((await rpc('ping', {}, { base, headers: H('ls_wrong') })).status, 401);
    assert.equal((await rpc('ping', {}, { base, headers: H(k1) })).status, 200);
    assert.equal((await post(base + '/api/passcode', { passcode: '' }, H(k1))).status, 403);

    // Links handed to an MCP agent work by themselves, but only as given.
    const o = { base, headers: H(k1) };
    const up = (await tool('send_file', { room: 'work', name: 'pc1', filename: "it's ملف (1).bin" }, o)).data.upload_url;
    assert.equal((await fetch(up.replace('room=work', 'room=other'), { method: 'POST', body: 'x' })).status, 401);
    const saved = await (await fetch(up, { method: 'POST', body: '\u0000x', headers: { 'X-Folder': 'nope' } })).json();
    assert.equal(saved.name, "it's ملف (1).bin");
    const { url } = (await tool('get_file', { room: 'work', file: saved.name }, o)).data;
    assert.equal(await (await fetch(url)).text(), '\u0000x');
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(url + '&view')).status, 401);
    assert.equal((await fetch(url.replace(/t=\d+/, 't=9999999999'))).status, 401);
    assert.equal((await fetch(url.replace('/files/work/', '/files/general/'))).status, 401);

    // A reset ends waits in progress and old links, and leaves people signed in.
    const waiting = get('/api/messages?room=quiet&after=0&wait=20&me=pc2', { headers: H(k1) }, base);
    await sleep(200);
    await post(P.base + '/api/agent-key/reset', {});
    assert.equal((await waiting).status, 401);
    assert.equal((await fetch(url)).status, 401);
    const k2 = await key();
    assert.notEqual(k1, k2);
    assert.equal((await rpc('ping', {}, { base, headers: H(k2) })).status, 200);
    await post(P.base + '/api/passcode', { passcode: 'another one' });
    assert.equal((await rpc('ping', {}, { base, headers: H(k2) })).status, 401);
  } finally { await P.stop(); }
});

test('guessing the passcode locks the address out, even for the right one', { skip: !LAN }, async () => {
  const P = await start(19051, '--passcode', 'open sesame');
  try {
    const url = onLan(P) + '/api/login';
    for (let i = 0; i < 5; i++) assert.equal((await post(url, { passcode: 'guess' + i })).status, 401);
    assert.equal((await post(url, { passcode: 'open sesame' })).status, 429);
  } finally { await P.stop(); }
});

// ---------- found by the security review ----------
// Sends the headers now and the body when told to.
function held(url, headers = {}, method = 'POST') {
  const u = new URL(url);
  const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: { 'Transfer-Encoding': 'chunked', ...headers } });
  const answer = new Promise((resolve, reject) => {
    req.on('response', (r) => { let t = ''; r.on('data', (d) => { t += d; }).on('end', () => resolve({ status: r.statusCode, body: t })); }).on('error', reject);
  });
  req.flushHeaders();
  return { answer, finish: (body) => req.end(body) };
}

test('many guesses at once can not slip past the lockout, or freeze the server', { skip: !LAN }, async () => {
  const P = await start(19071, '--passcode', 'open sesame');
  try {
    const open = Array.from({ length: 30 }, () => held(onLan(P) + '/api/login'));
    await sleep(300);
    open.forEach((o, i) => o.finish(JSON.stringify({ passcode: i === 29 ? 'open sesame' : 'guess' + i })));
    await sleep(30);
    const t = Date.now();
    await fetch(P.base + '/api/session');
    assert.ok(Date.now() - t < 1000, 'the server kept answering');
    const got = (await Promise.all(open.map((o) => o.answer))).map((x) => x.status);
    assert.ok(got.filter((s) => s === 401).length <= 5, String(got));
    assert.ok(!got.includes(200), String(got));
  } finally { await P.stop(); }
});

test('a request left open can not finish after the key is reset', { skip: !LAN }, async () => {
  const P = await start(19091);
  try {
    const key = (await get('/api/info', {}, P.base)).body.agentKey;
    const H = { Authorization: 'Bearer ' + key };
    const link = (await tool('send_file', { room: 'general', name: 'a', filename: 'late.txt' }, { base: onLan(P), headers: H })).data.upload_url;
    const open = [held(onLan(P) + '/api/mcp', H), held(onLan(P) + '/api/message?room=general&from=a', H), held(link)];
    await sleep(300);
    await post(P.base + '/api/agent-key/reset', {});
    open[0].finish(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    open[1].finish('late');
    open[2].finish('late');
    assert.deepEqual((await Promise.all(open.map((o) => o.answer))).map((x) => x.status), [401, 401, 401]);
    assert.equal((await get('/api/messages?room=general', {}, P.base)).body.messages.length, 0);
    assert.ok(!fs.existsSync(path.join(P.dir, 'LocalShare Files', 'general', 'late.txt')));
  } finally { await P.stop(); }
});

test('an upload link works only as given', { skip: !LAN }, async () => {
  const P = await start(19111);
  try {
    const key = (await get('/api/info', {}, P.base)).body.agentKey;
    const { upload_url } = (await tool('send_file', { room: 'w', name: 'a', filename: 'safe.txt' }, { base: onLan(P), headers: { Authorization: 'Bearer ' + key } })).data;
    assert.equal((await fetch(upload_url.replace('&t=', '?t='), { method: 'POST', body: 'x' })).status, 401);
    assert.equal((await fetch(upload_url, { method: 'POST', body: 'x' })).status, 200);
  } finally { await P.stop(); }
});

test('finishing a "folder" that is a file leaves the file alone', async () => {
  await fetch(S.base + '/api/upload?room=del&from=a&filename=precious.txt', { method: 'POST', body: 'keep' });
  assert.equal((await post(S.base + '/api/folder/done', { room: 'del', folder: 'precious.txt' })).status, 404);
  assert.equal(await (await fetch(S.base + '/files/del/precious.txt')).text(), 'keep');
});

test('half an emoji in a name does not break the room', async () => {
  await tool('send_file', { room: 'emoji', name: 'a\ud800', filename: 'a\ud800.txt', content: 'x' });
  await fetch(S.base + '/api/upload?room=emoji&from=a&filename=' + encodeURIComponent('a'.repeat(175) + '😀.pdf'), { method: 'POST', body: 'y' });
  const { status, body } = await get('/api/messages?room=emoji');
  assert.equal(status, 200);
  assert.equal(body.messages.length, 2);
  for (const m of body.messages) assert.equal((await fetch(m.url)).status, 200, m.file);
});

test('other websites can not frame answers or open the API', async () => {
  const from = (dest, p) => raw(S.port, p, { Host: 'localhost', 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': dest });
  assert.equal((await from('iframe', '/api/agent.txt')).statusCode, 403);
  assert.equal((await from('document', '/api/messages?room=made-by-a-site')).statusCode, 403);
  assert.equal((await from('iframe', '/files/del/precious.txt')).statusCode, 403);
  assert.equal((await from('document', '/files/del/precious.txt')).statusCode, 200);
  assert.equal((await fetch(S.base + '/api/info')).headers.get('x-frame-options'), 'DENY');
});

test('nobody can send as another agent, or as someone whose id they saw', async () => {
  await say('ids', 'victim', 'mine');
  const seen = (await get('/api/history?room=ids')).body.events[0].client;
  assert.ok(seen && !seen.startsWith('agent-'));
  for (const client of [seen, 'agent-' + 'a'.repeat(24)]) await post(S.base + '/api/message', { room: 'ids', from: 'x', client, text: 'hello' });
  const evs = (await get('/api/history?room=ids')).body.events;
  assert.ok(evs.slice(1).every((e) => e.client !== seen));
  assert.equal((await get('/api/messages?room=ids&me=victim&after=0')).body.messages.length, 2);
});

test('one computer can not use up every waiting place', async () => {
  const stop = new AbortController();
  const many = Array.from({ length: 60 }, (_, i) => fetch(S.base + '/api/messages?room=full&after=0&wait=20&me=w' + i, { signal: stop.signal }).catch(() => {}));
  await sleep(500);
  assert.equal((await get('/api/messages?room=full&after=0&wait=0')).body.agents.length, 50);
  stop.abort();
  await Promise.all(many);
});
