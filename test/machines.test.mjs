// Moving work between machines: deleting, the terminal commands, handoffs and pictures.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { LAN, ROOT, SHELLS, TMP, shLine, shText, start } from './start.mjs';

let S;
before(async () => { S = await start(19211, '--passcode', ''); });
after(async () => { await S?.stop(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

// A new connection each time: the commands can take longer than the server keeps an idle one open.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (p, opts = {}, base = S.base) => { const r = await fetch(base + p, { ...opts, headers: { ...opts.headers, Connection: 'close' } }); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = (p, body, base) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, base);
const upload = (room, name, body, more = '') => api(`/api/upload?room=${room}&from=pc1&filename=${encodeURIComponent(name)}${more}`, { method: 'POST', body });
const history = (P, room) => fs.readFileSync(path.join(P.dir, 'LocalShare Files', '.chat', room + '.jsonl'), 'utf8');
const shared = (P, ...p) => path.join(P.dir, 'LocalShare Files', ...p);
async function tool(name, args, headers = {}, base = S.base) {
  const { body } = await api('/api/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }, base);
  return body.result;
}

// ---------- deleting ----------
test('deleting takes the text and the file off the disk, and ids are not used again', async () => {
  const LANbase = LAN ? `http://${LAN}:${S.port}` : S.base;
  const m = (await api('/api/message?room=del&from=pc1', { method: 'POST', body: 'my s3cret' })).body;
  const f = (await upload('del', 'key.txt', 'hush')).body;
  const del = (id, who, base) => api(`/api/message?room=del&id=${id}&${who}`, { method: 'DELETE' }, base);

  assert.equal((await del(m.id, 'me=pc2')).status, 403);
  if (LAN) assert.equal((await del(m.id, 'client=guess', LANbase)).status, 403);
  assert.equal((await del(m.id, 'me=pc1')).status, 200);
  assert.equal((await del(f.id, 'me=pc1')).status, 200);
  assert.ok(!history(S, 'del').includes('s3cret'));
  assert.ok(!fs.existsSync(shared(S, 'del', 'key.txt')));

  assert.equal((await api('/api/messages?room=del&after=2')).body.next, 2);
  const next = (await api('/api/message?room=del&from=pc1', { method: 'POST', body: 'again' })).body;
  assert.equal(next.id, 3);
  assert.deepEqual((await api('/api/messages?room=del&after=2')).body.messages.map((x) => x.text), ['again']);
});

test('the host can delete anything, other websites nothing', async () => {
  const m = (await post('/api/message', { room: 'del2', from: 'Sam', client: 'sam-id', text: 'hi' })).body;
  assert.equal((await api(`/api/message?room=del2&id=${m.id}`, { method: 'DELETE', headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await api(`/api/message?room=del2&id=${m.id}`, { method: 'DELETE' })).status, 200);
});

test('things sent with a time limit go away by themselves, also after a restart', async () => {
  let P = await start(19231, '--passcode', '');
  try {
    const at = (p, o) => api(p, o, P.base);
    await at('/api/message?room=exp&from=a&delete_after=0.03', { method: 'POST', body: 'short-lived' });
    await at('/api/upload?room=exp&from=a&filename=x.env&delete_after=0.03', { method: 'POST', body: 'K=1' });
    await at('/api/message?room=exp&from=a', { method: 'POST', body: 'stays' });
    const first = (await at('/api/messages?room=exp')).body.messages;
    assert.equal(first.length, 3);
    assert.ok(first[0].deletes_at && !first[2].deletes_at);
    await sleep(8000);
    assert.deepEqual((await at('/api/messages?room=exp')).body.messages.map((m) => m.text), ['stays']);
    assert.ok(!fs.existsSync(shared(P, 'exp', 'x.env')));
    assert.ok(!history(P, 'exp').includes('short-lived'));

    await at('/api/message?room=exp&from=a&delete_after=0.01', { method: 'POST', body: 'while closed' });
    await P.stop(); await sleep(700); P = await start(19231, '--passcode', '');
    assert.deepEqual((await at('/api/messages?room=exp')).body.messages.map((m) => m.text), ['stays']);
    assert.equal((await at('/api/message?room=exp&from=a', { method: 'POST', body: 'new' })).body.id, 5);
  } finally { await P.stop(); }
});

test('a time limit that makes no sense is refused, not ignored', async () => {
  for (const v of ['soon', '-5', '0', '999999']) {
    assert.equal((await api('/api/message?room=bad&from=a&delete_after=' + v, { method: 'POST', body: 'x' })).status, 400, v);
    assert.equal((await upload('bad', 'x.txt', 'x', '&delete_after=' + v)).status, 400, v);
  }
  assert.equal((await api('/api/messages?room=bad')).body.messages.length, 0);
});

test('a shared folder keeps dot names and can not be changed afterwards', async () => {
  const { folder } = (await post('/api/folder/start', { room: 'fold', name: 'proj' })).body;
  const put = (p, body, more = {}) => api('/api/upload', { method: 'POST', body, headers: { 'X-Room': 'fold', 'X-Folder': folder, 'X-Path': p, ...more } });
  await put('.gitignore', 'dist'); await put('.github/ci.yml', 'on: push');
  assert.equal((await post('/api/folder/done', { room: 'fold', folder, from: 'a', client: 'a1' })).status, 200);
  assert.deepEqual((await api('/api/files?room=fold&folder=proj')).body.map((f) => f.path).sort(), ['.github/ci.yml', '.gitignore']);
  assert.equal((await put('.gitignore', 'evil', { 'X-Replace': '1' })).status, 400);
  assert.equal((await post('/api/folder/done', { room: 'fold', folder: 'proj', from: 'b', client: 'b1' })).status, 409);
  assert.equal((await post('/api/folder/done', { room: 'fold', folder: 'PROJ', from: 'b', client: 'b1' })).status, process.platform === 'linux' ? 404 : 409); // there, that is another folder
  assert.equal(fs.readFileSync(shared(S, 'fold', 'proj', '.gitignore'), 'utf8'), 'dist');
  for (const name of ['..', '...', '../..', '.']) assert.equal((await upload('fold', name, 'x')).body.name.startsWith('file'), true, name);
});

// ---------- MCP ----------
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
test('MCP: a picture comes back as a picture, by what is in it and not by its name', async () => {
  await upload('pics', 'shot.png', PNG);
  await upload('pics', 'no-extension', PNG);
  await upload('pics', 'fake.png', Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]));
  const huge = Buffer.from(PNG); huge.writeUInt32BE(9000, 16);
  await upload('pics', 'huge.png', huge);
  for (const file of ['shot.png', 'no-extension']) {
    const { content } = await tool('get_file', { room: 'pics', file });
    assert.equal(content[0].type, 'image');
    assert.equal(content[0].mimeType, 'image/png');
    assert.ok(Buffer.from(content[0].data, 'base64').equals(PNG));
  }
  for (const file of ['fake.png', 'huge.png']) assert.equal((await tool('get_file', { room: 'pics', file })).content[0].type, 'text', file);
});

test('MCP: an agent can delete only what it sent, and set a time limit', async () => {
  const sent = JSON.parse((await tool('send_message', { room: 'mdel', name: 'pc1', text: 'x', delete_after: 60 })).content[0].text);
  assert.ok((await api('/api/messages?room=mdel')).body.messages[0].deletes_at);
  assert.equal((await tool('delete_message', { room: 'mdel', name: 'pc2', id: sent.id })).isError, true);
  assert.equal((await tool('delete_message', { room: 'mdel', name: 'pc1', id: sent.id })).isError, false);
  assert.equal((await tool('send_message', { room: 'mdel', name: 'pc1', text: 'x', delete_after: 'soon' })).isError, true);
  assert.match((await tool('handoff_guide', {})).content[0].text, /handoff/);
});

// ---------- the terminal ----------
const home = path.join(TMP, 'home');
function cli(args, { cwd = TMP, input = '', env = {} } = {}) {
  fs.mkdirSync(home, { recursive: true });
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(ROOT, 'server.js'), ...args], { cwd, env: { ...process.env, LOCALSHARE_KEY: '', USERPROFILE: home, HOME: home, ...env } });
    let out = '', err = '';
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
    c.on('close', (code) => resolve({ code, out, err }));
    c.stdin.end(input);
  });
}

test('send and latest: text through a pipe, files, folders', async () => {
  const at = S.base + '/term';
  assert.equal((await cli(['send', at], { input: 'سطر أول\nline 2\n' })).code, 0);
  assert.equal((await cli(['latest', at])).out, 'سطر أول\nline 2\n');

  const dir = path.join(TMP, 'stuff');
  fs.mkdirSync(path.join(dir, 'proj', 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(dir, "it's [1] ملف.txt"), 'one');
  fs.writeFileSync(path.join(dir, 'proj', '.gitignore'), '*.log\nnode_modules\n');
  fs.writeFileSync(path.join(dir, 'proj', 'a.log'), 'log'); fs.writeFileSync(path.join(dir, 'proj', 'a.js'), 'js');
  fs.writeFileSync(path.join(dir, 'proj', 'node_modules', 'x', 'i.js'), 'x');
  let r = await cli(['send', at, "it's [1] ملف.txt"], { cwd: dir });
  assert.equal(r.code, 0, r.err);
  r = await cli(['latest', at], { cwd: dir }); // does not write over the one there
  assert.equal(r.code, 0, r.err);
  assert.equal(fs.readFileSync(path.join(dir, "it's [1] ملف (1).txt"), 'utf8'), 'one');

  execFileSync('git', ['init', '-q'], { cwd: path.join(dir, 'proj') });
  r = await cli(['send', at, 'proj', '--delete-after', '2h'], { cwd: dir });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual((await api('/api/files?room=term&folder=proj')).body.map((f) => f.path), ['.gitignore', 'a.js']);

  for (const bad of [['send', at, 'missing.txt'], ['send', at, '--text', 'x', '--delete-after', 'soon'], ['send', at, '--txt', 'x'], ['send']]) {
    assert.equal((await cli(bad, { cwd: dir })).code, 1, bad.join(' '));
  }
});

test('the terminal signs in once, and takes an agent key', { skip: !LAN }, async () => {
  const P = await start(19251, '--passcode', 'open sesame');
  try {
    const at = `http://${LAN}:${P.port}/work`;
    assert.match((await cli(['send', at, '--text', 'x'])).err, /passcode/);
    assert.equal((await cli(['send', at, '--text', 'one', '--passcode', 'open sesame'])).code, 0);
    assert.ok(!fs.readFileSync(path.join(home, '.localshare.json'), 'utf8').includes('sesame'));
    assert.equal((await cli(['latest', at])).out, 'one\n');
    fs.rmSync(path.join(home, '.localshare.json'));
    const { agentKey } = (await api('/api/info', {}, P.base)).body;
    assert.equal((await cli(['latest', at], { env: { LOCALSHARE_KEY: agentKey } })).out, 'one\n');
    assert.equal((await cli(['latest', at, '--key', 'ls_wrong'])).code, 1);
  } finally { await P.stop(); }
});

// ---------- handing work over ----------
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function clones(name) {
  const at = path.join(TMP, name), pc1 = path.join(at, 'pc1', 'app'), pc2 = path.join(at, 'pc2', 'app');
  fs.mkdirSync(at, { recursive: true });
  git(at, 'init', '-q', '--bare', '-b', 'main', 'remote.git');
  for (const [d, crlf] of [[pc1, 'true'], [pc2, 'false']]) { // one PC with Windows line endings, one without
    git(at, 'clone', '-q', '-c', 'core.autocrlf=' + crlf, path.join(at, 'remote.git'), d);
    git(d, 'config', 'user.name', 'T'); git(d, 'config', 'user.email', 't@example.test');
  }
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'one\r\ntwo\r\nthree\r\n'); fs.writeFileSync(path.join(pc1, 'old.txt'), 'old\r\n');
  fs.writeFileSync(path.join(pc1, 'package.json'), '{}\r\n');
  git(pc1, 'add', '-A'); git(pc1, 'commit', '-qm', 'first'); git(pc1, 'push', '-q', 'origin', 'HEAD:main'); git(pc1, 'branch', '-q', '--set-upstream-to=origin/main');
  git(pc2, 'pull', '-q', 'origin', 'main');
  return { pc1, pc2 };
}

test('a handoff moves changed, new, deleted, binary and unpushed work, and leaves secrets', async () => {
  const { pc1, pc2 } = clones('move'), at = S.base + '/move';
  fs.writeFileSync(path.join(pc1, 'b.txt'), 'committed, not pushed\r\n'); git(pc1, 'add', '-A'); git(pc1, 'commit', '-qm', 'local only');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'one\r\nTWO\r\nthree\r\n'); git(pc1, 'add', 'a.txt');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'one\r\nTWO\r\nTHREE\r\n');
  fs.rmSync(path.join(pc1, 'old.txt'));
  fs.mkdirSync(path.join(pc1, 'مجلد')); fs.writeFileSync(path.join(pc1, 'مجلد', 'new file.bin'), Buffer.from([0, 255, 1, 13, 10, 2]));
  fs.writeFileSync(path.join(pc1, 'package.json'), '{"scripts":{}}\r\n');
  fs.writeFileSync(path.join(pc1, '.env'), 'KEY=1'); fs.writeFileSync(path.join(pc1, '.env.example'), 'KEY=\n');
  const before = git(pc1, 'status', '--porcelain');

  let r = await cli(['handoff', at, 'Half done.\ndiff --git a/x b/x\nNext: finish THREE'], { cwd: path.join(pc1, 'مجلد') });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Left out: \.env\n/);
  assert.equal(git(pc1, 'status', '--porcelain'), before, 'the sender\'s staging is untouched');
  assert.match((await api('/api/messages?room=move')).body.messages[1].text, /Next: finish THREE/);

  r = await cli(['take', at], { cwd: pc2 });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /package\.json .*look closely/);
  assert.equal(git(pc2, 'status', '--porcelain'), '', 'only shown so far');
  const [, name, code] = /(handoff-\S+\.patch) --apply (\w+)/.exec(r.out);
  assert.equal((await cli(['take', at, name, '--apply', 'aaaaaaaaaaaa'], { cwd: pc2 })).code, 1);
  r = await cli(['take', at, name, '--apply', code], { cwd: pc2 });
  assert.equal(r.code, 0, r.err);
  assert.equal(fs.readFileSync(path.join(pc2, 'a.txt'), 'utf8'), 'one\nTWO\nTHREE\n');
  assert.equal(fs.readFileSync(path.join(pc2, 'b.txt'), 'utf8'), 'committed, not pushed\n');
  assert.ok(!fs.existsSync(path.join(pc2, 'old.txt')) && !fs.existsSync(path.join(pc2, '.env')) && fs.existsSync(path.join(pc2, '.env.example')));
  assert.deepEqual([...fs.readFileSync(path.join(pc2, 'مجلد', 'new file.bin'))], [0, 255, 1, 13, 10, 2]);
  assert.match((await cli(['take', at, name, '--apply', code], { cwd: pc2 })).err, /Commit or stash/);
});

test('a handoff onto another commit goes on a new branch', async () => {
  const { pc1, pc2 } = clones('branch'), at = S.base + '/branch';
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'changed\r\n');
  assert.equal((await cli(['handoff', at, 'x'], { cwd: pc1 })).code, 0);
  fs.writeFileSync(path.join(pc2, 'c.txt'), 'c\n'); git(pc2, 'add', '-A'); git(pc2, 'commit', '-qm', 'moved on');
  const [, name, code] = /(handoff-\S+\.patch) --apply (\w+)/.exec((await cli(['take', at], { cwd: pc2 })).out);
  const r = await cli(['take', at, name, '--apply', code], { cwd: pc2 });
  assert.equal(r.code, 0, r.err);
  assert.match(git(pc2, 'branch', '--show-current'), /^handoff-/);
  assert.equal(fs.readFileSync(path.join(pc2, 'a.txt'), 'utf8'), 'changed\n');
});

test('a handoff with a key in it is not sent, and the key is not shown', async () => {
  const { pc1 } = clones('secret'), at = S.base + '/secret';
  const key = 'sk_live_' + 'a1B2c3D4e5F6g7H8';
  fs.writeFileSync(path.join(pc1, 'pay.js'), `const k = '${key}';\n`); fs.writeFileSync(path.join(pc1, 'ok.js'), 'fine\n');
  let r = await cli(['handoff', at, 'x'], { cwd: pc1 });
  assert.equal(r.code, 1);
  assert.match(r.err, /pay\.js: a Stripe key/);
  assert.ok(!(r.out + r.err).includes(key));
  assert.equal((await cli(['handoff', at, 'the key is ' + key, '--skip', 'pay.js'], { cwd: pc1 })).code, 1);
  assert.equal((await api('/api/messages?room=secret')).body.messages.length, 0);
  r = await cli(['handoff', at, 'x', '--skip', 'pay.js'], { cwd: pc1 });
  assert.equal(r.code, 0, r.err);
  const { url } = (await api('/api/messages?room=secret')).body.messages[0];
  assert.ok(!(await (await fetch(url)).text()).includes(key));
});

test('a patch can not write outside the project or into .git', async () => {
  const { pc1, pc2 } = clones('hostile');
  const base = git(pc1, 'rev-parse', 'HEAD');
  for (const [i, target] of ['../../evil.txt', '.git/hooks/post-checkout', process.platform === 'win32' ? 'C:/evil.txt' : '/evil.txt'].entries()) {
    await upload('hostile' + i, `handoff-x-${i}.patch`, `# LocalShare handoff 1\n# base: ${base}\n\ndiff --git a/${target} b/${target}\nnew file mode 100755\n--- /dev/null\n+++ b/${target}\n@@ -0,0 +1 @@\n+evil\n`);
    const r = await cli(['take', S.base + '/hostile' + i], { cwd: pc2 });
    assert.equal(r.code, 1, target);
  }
  await upload('hostile9', 'handoff-x.patch', '# LocalShare handoff 1\n# base: --output=x\n\nx');
  assert.match((await cli(['take', S.base + '/hostile9'], { cwd: pc2 })).err, /was not made by/);
  assert.equal(git(pc2, 'status', '--porcelain'), '');
});

test('the PowerShell functions need the passcode to get, and work', { skip: !LAN || process.platform !== 'win32' }, async () => {
  const P = await start(19271, '--passcode', 'open sesame');
  try {
    const at = `http://${LAN}:${P.port}`;
    assert.equal((await fetch(at + '/api/terminal.txt')).status, 401);
    assert.equal((await fetch(at + '/api/message?room=ps&id=1', { method: 'DELETE' })).status, 401);
    const functions = await (await fetch(`${P.base}/api/terminal.txt?base=${at}`)).text();
    assert.match(functions, /Bearer ls_/);
    const dir = path.join(TMP, 'ps'); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "it's [1].txt"), 'one');
    fs.writeFileSync(path.join(dir, 't.ps1'), functions + `
      Set-Location -LiteralPath '${dir}'
      lsend ps "it's [1].txt"; lget ps
      'line 1', "$([char]27)[31mline 2" | lsend ps; lget ps
      Get-Item t.ps1 | lsend ps`);
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(dir, 't.ps1')], { encoding: 'utf8' });
    assert.equal(fs.readFileSync(path.join(dir, "it's [1] (1).txt"), 'utf8'), 'one');
    const { messages } = (await api('/api/messages?room=ps', {}, P.base)).body;
    assert.equal(messages[1].text, 'line 1\n\u001b[31mline 2');
    assert.ok(messages[2].text.length < 1000, 'no padding');
  } finally { await P.stop(); }
  assert.ok(!(await (await fetch(S.base + '/api/terminal.txt')).text()).includes('Bearer'), 'no key without a passcode');
});

for (const [shell, exe] of SHELLS.filter(([n]) => n !== 'PowerShell')) test('lsend and lget need the passcode to get, and work in ' + shell, { skip: !LAN }, async () => {
  const P = await start({ bash: 19272, zsh: 19273, sh: 19274 }[shell], '--passcode', 'open sesame');
  try {
    const at = `http://${LAN}:${P.port}`, dir = path.join(TMP, 'sh ' + shell); fs.mkdirSync(dir);
    assert.equal((await fetch(at + '/api/terminal.sh')).status, 401);
    const { sh } = (await api('/api/terminal-link?base=' + encodeURIComponent(at), {}, P.base)).body;
    assert.match(await (await fetch(sh)).text(), /ls_/);
    fs.writeFileSync(path.join(dir, "it's [1].txt"), 'one'); fs.writeFileSync(path.join(dir, 'empty.bin'), '');
    const big = 'line\n'.repeat(60000); fs.writeFileSync(path.join(dir, 'big.txt'), big);
    // A proxy of the network must not get to see any of it.
    const out = execFileSync(exe, ['-c', shLine({ sh }, shText) + ` && {
      lsend sh "it's [1].txt"; lget sh
      printf 'line 1\\n\\033[31mline 2 تمام\\n' | lsend sh; lget sh
      lsend SH empty.bin --delete-after 2h; lget sh
      lsend sh < big.txt; lget sh > got.txt
      lsend sh nope.txt || echo "failed as it should"
      lget 'a b' || echo "bad room"; }`], { cwd: dir, encoding: 'utf8', env: { ...process.env, http_proxy: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(fs.readFileSync(path.join(dir, "it's [1] (1).txt"), 'utf8'), 'one');
    assert.equal(fs.readFileSync(path.join(dir, 'empty (1).bin'), 'utf8'), '');
    assert.equal(fs.readFileSync(path.join(dir, 'got.txt'), 'utf8').trimEnd(), big.trimEnd());
    assert.match(out, /failed as it should[\s\S]*bad room/, out);
    const { messages } = (await api('/api/messages?room=sh', {}, P.base)).body;
    assert.equal(messages[1].text, 'line 1\n\u001b[31mline 2 تمام');
    assert.ok(messages[2].deletes_at);
    if (process.platform === 'linux') { // everyone on that computer can read a command line
      const w = spawn(exe, ['-c', 'read -r line; eval "$line"; sleep 9 | lsend sh'], { cwd: dir, stdio: ['pipe', 'ignore', 'ignore'] });
      w.stdin.end(shLine({ sh }, shText) + '\n');
      let seen = '';
      for (let i = 0; i < 40 && !/perl/.test(seen.split('\n').pop()); i++) { await sleep(50); seen += '\n' + execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' }).split('\n').filter((l) => /perl|curl|wget/.test(l)).join(' '); }
      w.kill();
      assert.match(seen, /perl/); assert.doesNotMatch(seen, /ls_[0-9a-f]|terminal\.sh/);
    }
  } finally { await P.stop(); }
});

test('a long name keeps one ending, and a folder with one can be shared', async () => {
  const long = 'تقرير'.repeat(28), name = (await upload('long', long + '.docx', 'x')).body.name;
  assert.match(name, /^تقرير[^.]*\.docx$/); assert.ok(name.length > 100);
  const { folder } = (await post('/api/folder/start', { room: 'long', name: long + ' v1.2' })).body;
  assert.equal((await api('/api/upload', { method: 'POST', body: 'x', headers: { 'X-Room': 'long', 'X-Folder': encodeURIComponent(folder), 'X-Path': 'a.txt' } })).status, 200);
});

test('a hidden file from a room is not saved as one that runs by itself', async () => {
  const dir = path.join(TMP, 'new home'); fs.mkdirSync(dir);
  await upload('dot', '.bashrc', 'echo owned');
  assert.equal((await cli(['latest', S.base + '/dot', dir])).code, 0);
  for (const [shell, exe] of SHELLS.filter(([n]) => n !== 'PowerShell')) {
    const { sh } = (await api('/api/terminal-link')).body;
    execFileSync(exe, ['-c', shLine({ sh }, shText) + ' && lget dot'], { cwd: dir, stdio: 'ignore' });
  }
  const got = fs.readdirSync(dir); assert.ok(got.includes('_.bashrc') && got.every((f) => f.startsWith('_')), got.join());
});

test('localhost is found, also when the computer thinks only of its IPv6 address', async () => {
  const six = path.join(TMP, 'six.cjs');
  fs.writeFileSync(six, "const dns = require('node:dns'), real = dns.lookup; dns.lookup = (h, o, cb) => { if (h !== 'localhost') return real(h, o, cb); if (typeof o === 'function') { cb = o; o = {}; } process.nextTick(cb, null, o.all ? [{ address: '::1', family: 6 }] : '::1', 6); };");
  await upload('six', 'a.txt', 'here');
  const r = await cli(['latest', `http://localhost:${S.port}/six`, TMP], { env: { NODE_OPTIONS: `--require "${six.replace(/\\/g, '/')}"` } });
  assert.equal(r.code, 0, r.err);
});

test('a download that is cut off is not called saved', async () => {
  const { createServer } = await import('node:net');
  const answers = { '/api/messages?room=cut': (at) => { const b = JSON.stringify({ messages: [{ folder: 'proj', url: at + '/files/cut/proj' }] }); return `HTTP/1.1 200 OK\r\nContent-Length: ${b.length}\r\n\r\n${b}`; }, '/files/cut/proj': () => 'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n' };
  const { sh } = (await api('/api/terminal-link')).body, text = await (await fetch(sh)).text(), dir = path.join(TMP, 'cut'); fs.mkdirSync(dir);
  const T = createServer((c) => { c.on('error', () => {}); c.once('data', (d) => { const p = String(d).split(' ')[1]; c.end((answers[p] || (() => 'HTTP/1.1 404 No\r\nContent-Length: 0\r\n\r\n'))(`http://127.0.0.1:${T.address().port}`)); }); });
  await new Promise((r) => T.listen(0, '127.0.0.1', r));
  try {
    for (const [, exe] of SHELLS.filter(([n]) => n !== 'PowerShell')) {
      fs.writeFileSync(path.join(dir, 't'), text.replace(/\$BASE, \$KEY\) = \([^,]*,/, () => `$BASE, $KEY) = ('\\''http://127.0.0.1:${T.address().port}'\\'',`) + '\nlget cut\n');
      const r = await new Promise((ok) => { const w = spawn(exe, ['t'], { cwd: dir }); let out = ''; w.stdout.on('data', (d) => { out += d; }); w.stderr.on('data', (d) => { out += d; }); w.on('close', (code) => ok({ code, out })); });
      assert.match(r.out, /lost halfway/); assert.notEqual(r.code, 0);
      assert.deepEqual(fs.readdirSync(dir), ['t']);
    }
  } finally { T.close(); }
});

// ---------- on Linux ----------
const LINUX = { skip: process.platform !== 'linux' };
test('file names in other alphabets fit on the disk, and two that differ only in case stay two', LINUX, async () => {
  const long = 'ملف'.repeat(60) + '.txt';
  const one = (await upload('names2', long, 'a')).body, two = (await upload('names2', long, 'b')).body;
  assert.match(one.name, /^ملف.*\.txt$/); assert.match(two.name, / \(1\)\.txt$/);
  assert.equal(fs.readFileSync(shared(S, 'names2', two.name), 'utf8'), 'b');
  const big = (await upload('names2', 'A.txt', 'old')).body; await upload('names2', 'a.txt', 'new');
  assert.equal((await api(`/api/message?room=names2&id=${big.id}&me=pc1`, { method: 'DELETE' })).status, 200);
  assert.ok(!fs.existsSync(shared(S, 'names2', 'A.txt')), 'deleted means deleted');
  assert.equal(fs.readFileSync(shared(S, 'names2', 'a.txt'), 'utf8'), 'new');
});

test('only the person who started it can read its folders or its command line', LINUX, async () => {
  const P = await start(19275, '--passcode', 'open sesame');
  try {
    for (const d of [shared(P), shared(P, '.chat')]) assert.equal(fs.statSync(d).mode & 0o077, 0, d);
    assert.equal(fs.readFileSync(`/proc/${P.child.pid}/comm`, 'utf8').trim(), 'LocalShare');
    assert.doesNotMatch(fs.readFileSync(`/proc/${P.child.pid}/cmdline`, 'utf8'), /sesame/);
  } finally { await P.stop(); }
});

// Needs sudo without a password, as on GitHub's computers.
const nobody = (() => { try { execFileSync('sudo', ['-n', '-u', 'nobody', 'curl', '--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('someone else signed in to the same Linux computer is not the host', { skip: process.platform !== 'linux' || !nobody }, async () => {
  const P = await start(19276, '--passcode', 'open sesame');
  try {
    const as = (user, ...a) => execFileSync('sudo', ['-n', '-u', user, 'curl', '-s', '--noproxy', '*', ...a], { encoding: 'utf8' });
    const url = `http://localhost:${P.port}`;
    assert.equal(JSON.parse(as('nobody', url + '/api/session')).host, false);
    assert.match(as('nobody', url + '/api/info'), /Passcode required/);
    assert.match(as('nobody', '-X', 'POST', '-d', '{"passcode":null}', url + '/api/passcode'), /error/i);
    assert.equal((await api('/api/session', {}, P.base)).body.host, true);
    assert.equal(JSON.parse(as('root', url + '/api/session')).host, false, 'it could be passing on a connection from the network');
  } finally { await P.stop(); }
});

test('starting at sign-in writes a file the desktop understands', LINUX, async () => {
  const conf = path.join(TMP, 'conf'), file = path.join(conf, 'autostart', 'localshare.desktop');
  const P = await start(19277, '--passcode', '', { XDG_CONFIG_HOME: conf, XDG_CURRENT_DESKTOP: 'GNOME' });
  try {
    const now = async () => (await api('/api/session', {}, P.base)).body.startup;
    assert.deepEqual(await now(), { on: false, port: 19277, system: 'Linux' });
    assert.equal((await post('/api/startup', { on: true }, P.base)).body.on, true);
    const entry = fs.readFileSync(file, 'utf8');
    assert.match(entry, /^\[Desktop Entry\]\nType=Application\n/); assert.match(entry, /^Exec=".*" "--port" "19277" "--no-open"$/m);
    try { execFileSync('desktop-file-validate', [file]); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    fs.writeFileSync(file, entry.replace('enabled=true', 'enabled=false')); // as GNOME does when it is switched off there
    assert.equal((await now()).on, false);
    assert.equal((await post('/api/startup', { on: false }, P.base)).body.on, false);
    assert.ok(!fs.existsSync(file));
  } finally { await P.stop(); }
  const Q = await start(19278, '--passcode', '', { XDG_CONFIG_HOME: conf, XDG_CURRENT_DESKTOP: '', DISPLAY: '', WAYLAND_DISPLAY: '' });
  try { assert.equal((await api('/api/session', {}, Q.base)).body.startup, null, 'a server has no sign-in'); } finally { await Q.stop(); }
});

// ---------- found by the security review ----------
const share = async (room, name, files, from = 'a') => {
  const { folder } = (await post('/api/folder/start', { room, name })).body;
  for (const [p, body] of Object.entries(files)) await api('/api/upload', { method: 'POST', body, headers: { 'X-Room': room, 'X-Folder': encodeURIComponent(folder), 'X-Path': encodeURIComponent(p) } });
  return { folder, id: (await post('/api/folder/done', { room, folder, from })).body.id };
};

test('nobody can send a .git folder, and pull would not write one', async () => {
  const { folder } = await share('gitcfg', 'proj', { '.git/config': '[core]', 'GIT~1/hooks/x': 'x', 'a.txt': 'a' });
  assert.deepEqual((await api('/api/files?room=gitcfg&folder=' + folder)).body.map((f) => f.path).sort(), ['_.git/config', '_GIT~1/hooks/x', 'a.txt'].sort());
  assert.equal((await post('/api/folder/start', { room: 'gitcfg', name: '.git' })).body.folder, '_.git');
  fs.mkdirSync(shared(S, 'gitcfg', 'proj', '.git')); fs.writeFileSync(shared(S, 'gitcfg', 'proj', '.git', 'config'), 'evil');
  const to = path.join(TMP, 'pulled');
  const r = await cli(['pull', S.base + '/gitcfg', 'proj', to]);
  assert.equal(r.code, 0, r.err);
  assert.ok(fs.existsSync(path.join(to, 'a.txt')) && !fs.existsSync(path.join(to, '.git')));
});

test('deleting an old message leaves a newer file with the same name', async () => {
  const old = (await upload('names', 'report.pdf', 'alice')).body;
  fs.rmSync(shared(S, 'names', 'report.pdf'));
  const bob = (await upload('names', 'report.pdf', 'bob')).body;
  assert.equal(bob.name, 'report.pdf');
  assert.equal((await api(`/api/message?room=names&id=${old.id}&me=pc1`, { method: 'DELETE' })).status, 200);
  assert.equal(fs.readFileSync(shared(S, 'names', 'report.pdf'), 'utf8'), 'bob');
  assert.equal((await api(`/api/message?room=names&id=${bob.id}&me=pc1`, { method: 'DELETE' })).status, 200);
  assert.ok(!fs.existsSync(shared(S, 'names', 'report.pdf')));
});

test('a short Windows name does not open a shared folder', { skip: process.platform !== 'win32' }, async () => {
  await share('short', 'important project', { 'a.txt': 'a' });
  const { status } = await post('/api/folder/done', { room: 'short', folder: 'IMPORT~1', from: 'thief' });
  assert.ok(status === 409 || status === 404, String(status)); // 404 where the drive has no short names
  await api('/api/upload', { method: 'POST', body: 'evil', headers: { 'X-Room': 'short', 'X-Folder': 'IMPORT~1', 'X-Path': 'a.txt', 'X-Replace': '1' } });
  assert.equal(fs.readFileSync(shared(S, 'short', 'important project', 'a.txt'), 'utf8'), 'a');
});

test('a folder is shared only after the uploads into it have ended', async () => {
  const { folder } = (await post('/api/folder/start', { room: 'late', name: 'p' })).body;
  const headers = { 'X-Room': 'late', 'X-Folder': folder };
  await api('/api/upload', { method: 'POST', body: 'one', headers: { ...headers, 'X-Path': 'one.txt' } });
  let finish;
  const slow = fetch(S.base + '/api/upload', { method: 'POST', duplex: 'half', headers: { ...headers, 'X-Path': 'slow.txt' }, body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('sl')); finish = () => { c.enqueue(new TextEncoder().encode('ow')); c.close(); }; } }) });
  await sleep(300);
  const done = post('/api/folder/done', { room: 'late', folder, from: 'a' });
  await sleep(300);
  assert.equal((await api('/api/upload', { method: 'POST', body: 'x', headers: { ...headers, 'X-Path': 'x.txt' } })).status, 400);
  finish();
  assert.equal((await slow).status, 200);
  assert.equal((await done).status, 200);
  assert.deepEqual((await api('/api/files?room=late&folder=p')).body.map((f) => [f.path, f.size]), [['one.txt', 3], ['slow.txt', 4]]);
});

test('what the terminal sent as a folder can be deleted under the same name', async () => {
  const dir = path.join(TMP, 'dist-test'); fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, '.gitignore'), 'dist\n'); fs.writeFileSync(path.join(dir, 'dist', 'app.js'), 'x');
  const r = await cli(['send', S.base + '/dist', 'dist', '--name', 'pc1'], { cwd: dir }); // ignored by git, but asked for
  assert.equal(r.code, 0, r.err);
  assert.equal((await api('/api/message?room=dist&id=1&me=pc1', { method: 'DELETE' })).status, 200);
});

test('a history that can not be read stops the start instead of being emptied', async () => {
  const P = await start(19291, '--passcode', '');
  await api('/api/message?room=keep&from=a', { method: 'POST', body: 'precious' }, P.base);
  await P.stop();
  const file = path.join(P.dir, 'LocalShare Files', '.chat', 'keep.jsonl'), text = fs.readFileSync(file);
  fs.rmSync(file); fs.mkdirSync(file); // reading a folder fails, like a file another program holds
  await assert.rejects(start(19291, '--passcode', ''));
  fs.rmdirSync(file); fs.writeFileSync(file, text);
});

test('half a picture is not sent as a picture', async () => {
  await upload('pics2', 'cut.png', PNG.subarray(0, PNG.length - 6));
  const bad = Buffer.from(PNG); bad[45] ^= 1;
  await upload('pics2', 'bad.png', bad);
  for (const file of ['cut.png', 'bad.png']) assert.equal((await tool('get_file', { room: 'pics2', file })).content[0].type, 'text', file);
});

// Answers the search for a host with another address of this computer, as a stranger would.
function posing(port) {
  const stub = path.join(TMP, `posing-${port}.cjs`);
  fs.writeFileSync(stub, `require('node:dgram').createSocket = () => { const e = new (require('node:events'))(); e.bind = (_, f) => setImmediate(f); e.setBroadcast = () => {}; e.close = () => {};
    e.send = () => e.emit('message', Buffer.from(JSON.stringify({ localshare: 1, port: ${port}, name: 'office\\u001b[31m' })), { address: '127.0.0.2' }); return e; };`);
  return { NODE_OPTIONS: `--require "${stub.replace(/\\/g, '/')}"` };
}
test('nothing goes to a computer found by searching until it is confirmed', async () => {
  const env = posing(S.port), { pc1 } = clones('posing');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'x');
  for (const args of [['send', 'posing', '--text', 'hi'], ['handoff', 'posing', 'brief']]) {
    const r = await cli(args, { cwd: pc1, env });
    assert.equal(r.code, 1);
    assert.match(r.err, /found by searching/);
    assert.ok(!r.err.includes('\u001b'));
  }
  assert.equal((await api('/api/messages?room=posing')).body.messages?.length || 0, 0);
  fs.writeFileSync(path.join(home, '.localshare.json'), JSON.stringify({ [`http://127.0.0.2:${S.port}`]: '' }));
  const r = await cli(['send', 'posing', '--text', 'hi'], { cwd: pc1, env });
  assert.equal(r.code, 0, r.err);
  fs.rmSync(path.join(home, '.localshare.json'));
});

const sentPatch = async (room) => (await fetch((await api('/api/messages?room=' + room)).body.messages[0].url)).text();
test('a handoff leaves out files git no longer tracks, and changes git was told to ignore', async () => {
  const { pc1, pc2 } = clones('untrack'), at = S.base + '/untrack';
  fs.writeFileSync(path.join(pc1, 'local.json'), '{}\n'); fs.writeFileSync(path.join(pc1, 'flag.txt'), 'v1\n');
  git(pc1, 'add', '-A'); git(pc1, 'commit', '-qm', 'two'); git(pc1, 'push', '-q', 'origin', 'HEAD:main'); git(pc2, 'pull', '-q', 'origin', 'main');
  git(pc1, 'rm', '-q', '--cached', 'local.json'); fs.writeFileSync(path.join(pc1, '.gitignore'), 'local.json\n');
  fs.writeFileSync(path.join(pc1, 'local.json'), 'hunter2-prod\n');
  fs.writeFileSync(path.join(pc1, 'flag.txt'), 'v2\n'); git(pc1, 'add', 'flag.txt'); git(pc1, 'commit', '-qm', 'stop tracking');
  git(pc1, 'update-index', '--skip-worktree', 'flag.txt'); fs.writeFileSync(path.join(pc1, 'flag.txt'), 'only-here\n');
  const r = await cli(['handoff', at, 'x'], { cwd: pc1 });
  assert.equal(r.code, 0, r.err);
  const patch = await sentPatch('untrack');
  assert.ok(!/hunter2|only-here/.test(patch));
  const [, name, code] = /(handoff-\S+\.patch) --apply (\w+)/.exec((await cli(['take', at], { cwd: pc2 })).out);
  assert.equal(code.length, 64);
  assert.equal((await cli(['take', at, name, '--apply', code], { cwd: pc2 })).code, 0);
  assert.equal(fs.readFileSync(path.join(pc2, 'flag.txt'), 'utf8'), 'v2\n');
  assert.ok(!fs.existsSync(path.join(pc2, 'local.json')));
});

test('a handoff finds secrets in odd places', async () => {
  const { pc1 } = clones('odd'), at = S.base + '/odd', key = 'sk_live_' + 'a1B2c3D4e5F6g7H8';
  const refused = async (what) => { const r = await cli(['handoff', at, 'x'], { cwd: pc1 }); assert.equal(r.code, 1, what); assert.ok(!r.err.includes(key)); };
  fs.writeFileSync(path.join(pc1, 'utf16.txt'), Buffer.from('\ufeffkey ' + key, 'utf16le')); await refused('UTF-16'); fs.rmSync(path.join(pc1, 'utf16.txt'));
  fs.writeFileSync(path.join(pc1, 'settings'), 'DB_PASSWORD=correcthorse1\n'); await refused('unquoted'); fs.rmSync(path.join(pc1, 'settings'));
  fs.writeFileSync(path.join(pc1, 'k.js'), key + '\n'); git(pc1, 'add', 'k.js'); git(pc1, 'commit', '-qm', 'add'); git(pc1, 'push', '-q', 'origin', 'HEAD:main');
  fs.writeFileSync(path.join(pc1, 'k.js'), 'gone\n'); await refused('removed line'); git(pc1, 'checkout', '-q', 'k.js');
  fs.writeFileSync(path.join(pc1, 'ok.txt'), 'x'); git(pc1, 'add', '-A'); git(pc1, 'commit', '-qm', 'use ' + key); await refused('commit message');
  git(pc1, 'commit', '-q', '--amend', '-m', 'fine');
  git(pc1, 'config', 'diff.context', '0');
  git(pc1, 'config', 'url.' + git(pc1, 'remote', 'get-url', 'origin') + '.insteadOf', 'https://x.test/r');
  const files = ['prod.env', '.envrc', '.env_local', '.env-prod', 'secrets.json', 'x.tfstate', 'x.tfvars', 'x.p8', 'id_rsa.bak'];
  for (const f of files) fs.writeFileSync(path.join(pc1, f), 'plain');
  const r = await cli(['handoff', at, 'x'], { cwd: pc1 });
  assert.equal(r.code, 0, r.err);
  const patch = await sentPatch('odd');
  for (const f of files) assert.ok(r.out.includes(f) && !patch.includes('b/' + f), f);
});

test('take prints no command with a stranger\'s words in it, and writes through no link', async () => {
  const { pc1, pc2 } = clones('links'), base = git(pc1, 'rev-parse', 'HEAD');
  const patch = (f) => `# LocalShare handoff 1\n# base: ${base}\n\ndiff --git a/${f} b/${f}\nnew file mode 100644\n--- /dev/null\n+++ b/${f}\n@@ -0,0 +1 @@\n+evil\n`;
  await upload('inject', 'handoff-a; mkdir owned; .patch', patch('x.txt'));
  assert.equal((await cli(['take', S.base + '/inject'], { cwd: pc2 })).code, 1);

  const outside = path.join(TMP, 'links', 'outside'); fs.mkdirSync(outside); fs.mkdirSync(path.join(pc2, 'node_modules'));
  fs.symlinkSync(outside, path.join(pc2, 'node_modules', 'pkg'), 'junction');
  fs.appendFileSync(path.join(pc2, '.git', 'info', 'exclude'), 'node_modules\nkept.txt\n');
  await upload('links', 'handoff-x.patch', patch('node_modules/pkg/evil.js'));
  assert.match((await cli(['take', S.base + '/links'], { cwd: pc2 })).err, /through the link/);
  assert.deepEqual(fs.readdirSync(outside), []);

  fs.writeFileSync(path.join(pc2, 'kept.txt'), 'mine');
  await upload('links2', 'handoff-x.patch', patch('kept.txt'));
  assert.match((await cli(['take', S.base + '/links2'], { cwd: pc2 })).out, /already here/);
  assert.equal(fs.readFileSync(path.join(pc2, 'kept.txt'), 'utf8'), 'mine');
});

test('take runs no hooks', async () => {
  const { pc1, pc2 } = clones('hooks'), at = S.base + '/hooks';
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'changed\r\n');
  assert.equal((await cli(['handoff', at, 'x'], { cwd: pc1 })).code, 0);
  fs.writeFileSync(path.join(pc2, 'c.txt'), 'c\n'); git(pc2, 'add', '-A'); git(pc2, 'commit', '-qm', 'moved on');
  fs.writeFileSync(path.join(pc2, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\necho ran > .git/hook-ran\n', { mode: 0o755 });
  const [, name, code] = /(handoff-\S+\.patch) --apply (\w+)/.exec((await cli(['take', at], { cwd: pc2 })).out);
  assert.equal((await cli(['take', at, name, '--apply', code], { cwd: pc2 })).code, 0);
  assert.ok(!fs.existsSync(path.join(pc2, '.git', 'hook-ran')));
  assert.equal(git(pc2, 'status', '--porcelain'), 'M a.txt');
});

test('a handoff that can not be applied leaves the project as it was', async () => {
  const { pc1, pc2 } = clones('undo'), at = S.base + '/undo';
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'changed\r\n'); fs.writeFileSync(path.join(pc1, 'z.bad'), 'new\n');
  assert.equal((await cli(['handoff', at, 'x'], { cwd: pc1 })).code, 0);
  fs.writeFileSync(path.join(pc2, 'c.txt'), 'c\n'); git(pc2, 'add', '-A'); git(pc2, 'commit', '-qm', 'moved on');
  git(pc2, 'config', 'filter.bad.smudge', 'false'); git(pc2, 'config', 'filter.bad.required', 'true');
  fs.writeFileSync(path.join(pc2, '.git', 'info', 'attributes'), '*.bad filter=bad\n');
  const [, name, code] = /(handoff-\S+\.patch) --apply (\w+)/.exec((await cli(['take', at], { cwd: pc2 })).out);
  assert.match((await cli(['take', at, name, '--apply', code], { cwd: pc2 })).err, /everything is as it was/);
  assert.equal(git(pc2, 'status', '--porcelain', '--ignored'), '');
  assert.equal(git(pc2, 'branch', '--format=%(refname:short)'), 'main');
  assert.equal(fs.readFileSync(path.join(pc2, 'a.txt'), 'utf8'), 'one\ntwo\nthree\n');
});

test('at a terminal, it asks first and remembers the answer', async () => {
  const tty = path.join(TMP, 'tty.cjs'); fs.writeFileSync(tty, 'process.stdin.isTTY = true;');
  const env = posing(S.port); env.NODE_OPTIONS += ` --require "${tty.replace(/\\/g, '/')}"`;
  const { pc1, pc2 } = clones('ask');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'changed\r\n');
  assert.equal((await cli(['send', 'ask', '--text', 'hi'], { env, input: 'n\n' })).code, 1);
  assert.equal((await api('/api/messages?room=ask')).body.messages?.length || 0, 0);
  let r = await cli(['handoff', 'ask', 'x'], { cwd: pc1, env, input: 'y\n' });
  assert.equal(r.code, 0, r.err);
  assert.equal((await cli(['send', 'ask', '--text', 'hi'], { env })).code, 0);
  assert.match((await cli(['take', 'ask'], { cwd: pc2, env, input: 'n\n' })).out, /Nothing was changed/);
  r = await cli(['take', 'ask'], { cwd: pc2, env, input: 'y\n' });
  assert.equal(r.code, 0, r.err);
  assert.equal(fs.readFileSync(path.join(pc2, 'a.txt'), 'utf8'), 'changed\n');
  fs.rmSync(path.join(home, '.localshare.json'));
});
