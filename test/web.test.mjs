// Handing work over with only a browser, git and a terminal: nothing of LocalShare on that computer.
// The same tests run in every kind of terminal this computer has: PowerShell, and bash, zsh and sh.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { LAN, SHELLS, TMP, shLine, shText, start } from './start.mjs';

const only = { skip: !LAN };
let P, at;
before(async () => { if (!only.skip) { P = await start(19311, '--passcode', 'open sesame'); at = `http://${LAN}:${P.port}`; } });
after(async () => { await P?.stop(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.quotePath=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const get = async (p) => (await fetch(P.base + p, { headers: { Connection: 'close' } })).json();
const upload = (room, name, body) => fetch(`${P.base}/api/upload?room=${room}&from=x&filename=${encodeURIComponent(name)}`, { method: 'POST', body, headers: { Connection: 'close' } });

function projects(name) {
  const dir = path.join(TMP, 'web', name), hub = path.join(dir, 'hub.git'), pc1 = path.join(dir, 'pc1'), pc2 = path.join(dir, 'pc2');
  fs.mkdirSync(pc1, { recursive: true });
  git(dir, 'init', '-q', '--bare', '-b', 'main', hub); git(pc1, 'init', '-q', '-b', 'main');
  for (const [f, t] of [['a.txt', 'one\ntwo\n'], ['old.txt', 'bye\n'], ['.gitignore', 'ignored/\n']]) fs.writeFileSync(path.join(pc1, f), t);
  git(pc1, 'add', '-A'); git(pc1, 'commit', '-qm', 'first'); git(pc1, 'remote', 'add', 'origin', hub); git(pc1, 'push', '-q', '-u', 'origin', 'main');
  git(dir, 'clone', '-q', hub, pc2);
  return { pc1, pc2 };
}

let runs = 0;
for (const [shell, exe] of SHELLS) describe('pasted into ' + shell, { concurrency: 4 }, () => { // each has its own room and projects
const ps = shell === 'PowerShell';
const clones = (name) => projects(shell + '-' + name), room = (name) => (shell + '-' + name).toLowerCase();
// What a person does: paste the line from the page into the terminal, in the project's folder.
async function paste(cwd, command, answer = 'y') {
  const d = await get('/api/terminal-link?base=' + encodeURIComponent(at));
  if (!ps) return new Promise((resolve) => execFile(exe, ['-c', shLine(d, shText) + ' && { ' + command + '\n}\necho "hooks:$GIT_INDEX_FILE."'], { cwd, encoding: 'utf8' }, (e, out, err) => resolve(out + err)).stdin.end(answer + '\n'));
  const file = path.join(TMP, 'web', `run${++runs}.ps1`);
  fs.writeFileSync(file, '\ufeff' + `function Read-Host { '${answer}' }
irm '${d.url}' | iex
${command}
"hooks:$($env:GIT_INDEX_FILE)."`);
  return new Promise((resolve) => execFile(exe, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file], { cwd, encoding: 'utf8' }, (e, out, err) => resolve(out + err)));
}
const text = (s) => (ps ? "'" + s.replace(/'/g, "''") + "'" : shText(s));
const handoff = (r, brief, more = '') => 'lhandoff ' + room(r) + ' ' + text(brief) + (ps ? more.replace('--skip', '-Skip').replace('--delete-after', '-DeleteAfter') : more);
const take = (r) => 'ltake ' + room(r);

test('the line from the page works for an hour, and only for its own address', only, async () => {
  assert.equal((await fetch(at + '/api/terminal-link')).status, 401);
  const file = ps ? '/api/terminal.txt' : '/api/terminal.sh', d = await get('/api/terminal-link?base=' + encodeURIComponent(at)), url = ps ? d.url : d.sh;
  assert.equal((await fetch(at + file)).status, 401);
  assert.ok(url.startsWith(at + file + '?') && !url.includes('ls_'), 'the line holds no lasting key');
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await fetch(url.replace(/t=\d+/, 't=1'))).status, 401);
  assert.equal((await fetch(url.replace('base=', 'base=x'))).status, 401);
  assert.equal((await fetch(url.replace(file, '/api/info'))).status, 401);
});

test('work goes over and back with pasted lines only', only, async () => {
  const { pc1, pc2 } = clones('move');
  fs.writeFileSync(path.join(pc1, 'b.txt'), 'not pushed\n'); git(pc1, 'add', '-A'); git(pc1, 'commit', '-qm', 'local only');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'one\nTWO\n'); git(pc1, 'add', 'a.txt');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'one\nTWO عربي\n');
  fs.rmSync(path.join(pc1, 'old.txt'));
  fs.mkdirSync(path.join(pc1, 'مجلد')); fs.writeFileSync(path.join(pc1, 'مجلد', 'new file [1].bin'), Buffer.from([0, 255, 1, 13, 10, 2]));
  fs.writeFileSync(path.join(pc1, '.env'), 'KEY=1'); fs.writeFileSync(path.join(pc1, '.env.example'), 'KEY=\n');
  const before = git(pc1, 'status', '--porcelain');
  let out = await paste(path.join(pc1, 'مجلد'), handoff('move', `Half done. It's ${ps ? '' : '"!x" \\'}\`$5, تمام`));
  assert.match(out, /Handed over 5 files/, out);
  assert.match(out, /Left out: \.env\s/);
  assert.match(out, /hooks:\.\s*$/, 'the window is left as it was');
  assert.equal(git(pc1, 'status', '--porcelain'), before, 'the sender\'s staging is untouched');
  const { messages } = await get('/api/messages?room=' + room('move'));
  assert.match(messages[1].text, /It's .*`\$5, تمام[\s\S]*Take over/);

  out = await paste(pc2, take('move'), '');
  assert.match(out, /Nothing was changed/, out);
  assert.equal(git(pc2, 'status', '--porcelain'), '');
  out = await paste(pc2, take('move'));
  assert.match(out, /Applied 5 files\. Nothing is committed/, out);
  assert.equal(fs.readFileSync(path.join(pc2, 'a.txt'), 'utf8').replace(/\r/g, ''), 'one\nTWO عربي\n');
  assert.equal(fs.readFileSync(path.join(pc2, 'b.txt'), 'utf8').replace(/\r/g, ''), 'not pushed\n');
  assert.deepEqual([...fs.readFileSync(path.join(pc2, 'مجلد', 'new file [1].bin'))], [0, 255, 1, 13, 10, 2]);
  assert.ok(!fs.existsSync(path.join(pc2, 'old.txt')) && !fs.existsSync(path.join(pc2, '.env')));
  assert.match(await paste(pc2, take('move')), /Commit or stash/);
  assert.deepEqual(fs.readdirSync(path.join(pc2, '.git', 'localshare')), [], 'nothing left behind');
});

test('pasted handoffs keep secrets back, and take the same work as the program', only, async () => {
  const { pc1, pc2 } = clones('mix');
  const key = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
  fs.writeFileSync(path.join(pc1, 'conf.js'), `x = "${key}"\n`);
  let out = await paste(pc1, handoff('mix', 'x'));
  assert.match(out, /looks secret[\s\S]*conf\.js/, out);
  assert.ok(!out.includes(key));
  fs.writeFileSync(path.join(pc1, 'conf.js'), Buffer.from('\ufeff' + key, 'utf16le'));
  assert.match(await paste(pc1, handoff('mix', 'x')), /looks secret/, 'also in UTF-16');
  assert.equal((await get('/api/messages?room=' + room('mix'))).messages.length, 0);
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'changed\n');
  out = await paste(pc1, handoff('mix', 'x', ' --skip conf.js --delete-after 60'));
  assert.match(out, /Handed over 1 file\b/, out);
  assert.ok((await get('/api/messages?room=' + room('mix'))).messages.every((m) => m.deletes_at));
  // The program on the host takes what was pasted, and the other way round.
  const cli = (cwd, ...a) => new Promise((r) => execFile(process.execPath, [path.join(P.dir, 'server.js'), ...a], { cwd, encoding: 'utf8' }, (e, o, x) => r(o + x)));
  out = await cli(pc2, 'take', P.base + '/' + room('mix'));
  const [, name, code] = /(handoff-\S+\.patch) --apply (\w+)/.exec(out) || assert.fail(out);
  await cli(pc2, 'take', P.base + '/' + room('mix'), name, '--apply', code);
  assert.match(fs.readFileSync(path.join(pc2, 'a.txt'), 'utf8'), /changed/);
  git(pc1, 'checkout', '-q', '.');
  out = await cli(pc2, 'handoff', P.base + '/' + room('mix2'), 'back');
  assert.match(await paste(path.join(pc1), 'rm conf.js; ' + take('mix2')), /Applied 1 file/, out);
});

test('a pasted take refuses what the program refuses', only, async () => {
  const { pc1, pc2 } = clones('bad'), base = git(pc1, 'rev-parse', 'HEAD');
  const patch = (f, more = '') => `# LocalShare handoff 1\n# base: ${base}\n\ndiff --git a/${f} b/${f}\nnew file mode 100644\n--- /dev/null\n+++ b/${f}\n@@ -0,0 +1 @@\n+evil\n${more}`;
  await upload(room('inject'), 'handoff-a; mkdir owned; .patch', patch('x.txt'));
  assert.match(await paste(pc2, take('inject')), /No work has been handed over/);
  for (const [r, f] of [['up', '../evil.txt'], ['dotgit', '.git/hooks/post-checkout']]) {
    await upload(room(r), 'handoff-x.patch', patch(f));
    assert.match(await paste(pc2, take(r)), /Not applied/);
  }
  assert.ok(!fs.existsSync(path.join(pc2, '..', 'evil.txt')) && !fs.existsSync(path.join(pc2, '.git', 'hooks', 'post-checkout')));
  const outside = path.join(pc2, '..', 'outside'); fs.mkdirSync(outside); fs.mkdirSync(path.join(pc2, 'node_modules'));
  fs.symlinkSync(outside, path.join(pc2, 'node_modules', 'pkg'), 'junction');
  fs.appendFileSync(path.join(pc2, '.git', 'info', 'exclude'), 'node_modules\nkept.txt\n');
  await upload(room('links'), 'handoff-x.patch', patch('node_modules/pkg/evil.js'));
  assert.match(await paste(pc2, take('links')), /through the link/);
  assert.deepEqual(fs.readdirSync(outside), []);
  fs.writeFileSync(path.join(pc2, 'kept.txt'), 'mine');
  await upload(room('kept'), 'handoff-x.patch', patch('kept.txt'));
  assert.match(await paste(pc2, take('kept')), /already here/);
  assert.equal(fs.readFileSync(path.join(pc2, 'kept.txt'), 'utf8'), 'mine');
});

test('a pasted take shows every change on request, and puts everything back when it can not be applied', only, async () => {
  const { pc1, pc2 } = clones('back');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'one\ntwo\n\x1b[31mred\n'); fs.mkdirSync(path.join(pc1, 'sub')); fs.writeFileSync(path.join(pc1, 'sub', 'b.txt'), 'new\n');
  assert.match(await paste(pc1, handoff('back', 'x')), /Handed over 2 files/);
  if (!ps) {
    const out = await paste(pc2, take('back'), 'd\nn');
    assert.match(out, /\+\[31mred[\s\S]*Nothing was changed/, out); assert.ok(!out.includes('\x1b'));
  }
  // A clean filter that fails only when git writes the file here.
  git(pc2, 'config', 'filter.bad.smudge', 'false'); git(pc2, 'config', 'filter.bad.required', 'true');
  fs.writeFileSync(path.join(pc2, '.git', 'info', 'attributes'), 'b.txt filter=bad\n');
  const out = await paste(pc2, take('back'));
  assert.match(out, /Everything is as it was/, out);
  assert.equal(git(pc2, 'status', '--porcelain'), '');
  assert.equal(fs.readFileSync(path.join(pc2, 'a.txt'), 'utf8').replace(/\r/g, ''), 'one\ntwo\n');
  assert.ok(!fs.existsSync(path.join(pc2, 'sub', 'b.txt')));
});

test('an edit of the same length, right after a commit, is not missed', only, async () => {
  const { pc1 } = clones('racy'), file = path.join(pc1, 'a.txt'), when = new Date(1.7e12);
  git(pc1, 'config', 'core.trustctime', 'false');
  fs.utimesSync(file, when, when); git(pc1, 'add', '--renormalize', 'a.txt'); git(pc1, 'update-index', '--refresh');
  const old = fs.statSync(file).size; fs.writeFileSync(file, 'x'.repeat(old)); fs.utimesSync(file, when, when);
  fs.utimesSync(path.join(pc1, '.git', 'index'), when, when);
  assert.match(await paste(pc1, handoff('racy', 'x')), /Handed over 1 file/);
});

test('a take that stops while it goes to the other commit puts everything back', only, async () => {
  const { pc1, pc2 } = clones('half');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'theirs\n');
  assert.match(await paste(pc1, handoff('half', 'x')), /Handed over/);
  fs.writeFileSync(path.join(pc2, 'a.txt'), 'mine\n'); fs.rmSync(path.join(pc2, 'old.txt')); git(pc2, 'add', '-A'); git(pc2, 'commit', '-qm', 'mine');
  // Going back to the other commit writes a.txt, and then can not write old.txt.
  git(pc2, 'config', 'filter.bad.smudge', 'false'); git(pc2, 'config', 'filter.bad.required', 'true');
  fs.writeFileSync(path.join(pc2, '.git', 'info', 'attributes'), 'old.txt filter=bad\n');
  const cli = () => new Promise((r) => execFile(process.execPath, [path.join(P.dir, 'server.js'), 'take', P.base + '/' + room('half'), ...(cli.more || [])], { cwd: pc2, encoding: 'utf8' }, (e, o, x) => r(o + x)));
  const same = (out) => {
    assert.match(out, /everything is as it was/i, out);
    assert.equal(git(pc2, 'status', '--porcelain'), ''); assert.equal(git(pc2, 'branch', '--show-current'), 'main'); assert.equal(git(pc2, 'branch', '--list', 'handoff-*'), '');
    assert.equal(fs.readFileSync(path.join(pc2, 'a.txt'), 'utf8').trim(), 'mine'); assert.ok(!fs.existsSync(path.join(pc2, 'old.txt')));
  };
  same(await paste(pc2, take('half')));
  if (ps) { cli.more = /(handoff-\S+\.patch) --apply (\w+)/.exec(await cli()).slice(1).flatMap((v, i) => (i ? ['--apply', v] : [v])); same(await cli()); }
});

test('a file to leave out that is not there stops the handoff', { skip: only.skip || ps }, async () => {
  const { pc1 } = clones('skip');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'changed\n');
  assert.match(await paste(pc1, handoff('skip', 'x', ' --skip a.tx')), /a\.tx: that file has no changes/);
  assert.match(await paste(pc1, handoff('skip', '--not an option', ' --skip=a.txt')), /There is no --not|There are no changes since/);
  assert.equal((await get('/api/messages?room=' + room('skip'))).messages.length, 0);
});

test('a pasted take onto another commit uses a new branch and runs no hooks', only, async () => {
  const { pc1, pc2 } = clones('branch');
  fs.writeFileSync(path.join(pc1, 'a.txt'), 'theirs\n');
  assert.match(await paste(pc1, handoff('branch', 'x')), /Handed over/);
  fs.writeFileSync(path.join(pc2, 'c.txt'), 'mine\n'); git(pc2, 'add', '-A'); git(pc2, 'commit', '-qm', 'mine');
  fs.writeFileSync(path.join(pc2, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\ntouch ran\n');
  const out = await paste(pc2, take('branch'));
  assert.match(out, /on the new branch handoff-/, out);
  assert.match(git(pc2, 'branch', '--show-current'), /^handoff-/);
  assert.ok(!fs.existsSync(path.join(pc2, 'ran')));
});
});
