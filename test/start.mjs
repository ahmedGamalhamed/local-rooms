// Starts a real LocalShare in a scratch folder, for the tests.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TMP = path.join(ROOT, 'test', '.tmp-' + process.pid);
export const LAN = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;

export async function start(port, ...args) {
  const env = typeof args.at(-1) === 'object' ? args.pop() : {};
  const dir = path.join(TMP, String(port));
  fs.mkdirSync(dir, { recursive: true });
  // LOCALSHARE_EXE=1 tests the built program instead of the source.
  const built = process.env.LOCALSHARE_EXE ? path.join(dir, 'LocalShare.exe') : '';
  if (built && !fs.existsSync(built)) fs.copyFileSync(path.join(ROOT, 'dist', 'LocalShare.exe'), built);
  for (const f of ['server.js', 'index.html']) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  const run = (...more) => spawn(built || process.execPath, [...(built ? [] : ['server.js']), '--port', String(port), '--no-open', ...more], { cwd: dir, env: { ...process.env, ...env } });
  const child = run(...args);
  let log = '';
  child.stderr.on('data', (d) => { log += d; });
  const base = await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { log += d; const m = /localhost:(\d+)/.exec(log); if (m) resolve('http://localhost:' + m[1]); });
    child.on('exit', () => reject(new Error('LocalShare stopped: ' + log)));
  });
  return { base, port: new URL(base).port, dir, run, stop: () => new Promise((r) => { child.removeAllListeners('exit'); child.on('exit', r); child.kill(); }) };
}
