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
