// Starts a real LocalShare in a scratch folder, for the tests.
import { execFileSync, spawn } from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TMP = path.join(ROOT, 'test', '.tmp-' + process.pid);
export const LAN = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;

// The line the page makes for a terminal on Linux or a Mac, from the page's own code.
// LocalShare is not at ::1, so don't let a busy computer end up there: see "direct" in server.js.
dns.setDefaultResultOrder('ipv4first'); net.setDefaultAutoSelectFamily(false);
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
export const shText = new Function('s', /function shText\(s\) \{(.*)\}/.exec(html)[1]);
export const shLine = new Function('d', 'shText', 'return ' + /pasteLineSh = ('eval.*);/.exec(html)[1]);
// The kinds of terminal this computer has, as [name, program]. On Windows, bash is the one that comes with git: the one in System32 is for WSL.
function gitBash() { try { return path.join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '..', '..', '..', 'bin', 'bash.exe'); } catch { return ''; } }
const found = (name) => String(process.env.PATH).split(path.delimiter).map((d) => path.join(d, name)).find((f) => fs.existsSync(f));
export const SHELLS = (process.platform === 'win32' ? [['PowerShell', 'powershell.exe'], ['bash', gitBash()]] : [['bash', found('bash')], ['zsh', found('zsh')], ['sh', found('dash') || '/bin/sh']]).filter(([, f]) => f && (f === 'powershell.exe' || fs.existsSync(f)));

// The built program, as build.ps1 and build.sh name it.
const BUILT = process.platform === 'win32' ? 'LocalShare.exe' : `LocalShare-${process.platform}-${process.arch}`;

export async function start(port, ...args) {
  const env = typeof args.at(-1) === 'object' ? args.pop() : {};
  port += Number(process.env.TEST_PORT_SHIFT || 0); // so parts of one file can run side by side
  const dir = path.join(TMP, String(port));
  fs.mkdirSync(dir, { recursive: true });
  // LOCALSHARE_EXE=1 tests the built program instead of the source.
  const built = process.env.LOCALSHARE_EXE ? path.join(dir, BUILT) : '';
  if (built && !fs.existsSync(built)) fs.copyFileSync(path.join(ROOT, 'dist', BUILT), built);
  for (const f of ['server.js', 'index.html']) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  const run = (...more) => spawn(built || process.execPath, [...(built ? [] : ['server.js']), '--port', String(port), '--no-open', ...more], { cwd: dir, env: { ...process.env, ...env } });
  const child = run(...args);
  let log = '';
  child.stderr.on('data', (d) => { log += d; });
  const base = await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { log += d; const m = /localhost:(\d+)/.exec(log); if (m) resolve('http://localhost:' + m[1]); });
    child.on('exit', () => reject(new Error('LocalShare stopped: ' + log)));
  });
  return { base, child, port: new URL(base).port, dir, run, stop: () => new Promise((r) => { child.removeAllListeners('exit'); child.on('exit', r); child.kill(); }) };
}
