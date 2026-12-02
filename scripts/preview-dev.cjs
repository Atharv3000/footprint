/**
 * Start the web preview (rep server + AI server + Expo web), first clearing leftovers of an earlier run.
 *
 * When a preview is stopped by killing its window or process, the Python servers and Metro can survive it.
 * The next start then fails ("Rep server already runs on port 9002") and "Restart" appears to do nothing.
 * This script stops only processes that are clearly this project's own dev servers (matched by command
 * line), never anything else that happens to use those ports, and then runs scripts/rep-dev.cjs --web.
 */
const { execFileSync } = require('node:child_process');

const OURS = {
  9002: /uvicorn.*server\.app:app/i, // rep server
  9001: /footprint_ai\.server/i, // AI server
  8081: /expo.*start.*--web/i, // this preview's Metro (a phone session without --web is left alone)
};

function pidsOnPort(port) {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' });
      const pids = new Set();
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)/i);
        if (m && Number(m[1]) === port && m[2] !== '0') pids.add(m[2]);
      }
      return [...pids];
    }
    return execFileSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).split(/\s+/).filter(Boolean);
  } catch {
    return [];
  }
}

function commandLine(pid) {
  try {
    if (process.platform === 'win32') {
      return execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`], { encoding: 'utf8' }).trim();
    }
    return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function kill(pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(Number(pid), 'SIGKILL');
    return true;
  } catch {
    return false;
  }
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

let cleared = 0;
for (const [port, pattern] of Object.entries(OURS)) {
  for (const pid of pidsOnPort(Number(port))) {
    const cmd = commandLine(pid);
    if (pattern.test(cmd)) {
      if (kill(pid)) {
        cleared++;
        console.log(`Stopped a leftover dev server on port ${port} (pid ${pid}).`);
      }
    } else if (cmd) {
      console.log(`Port ${port} is used by another program (pid ${pid}); leaving it alone.`);
    }
  }
}
if (cleared) {
  // give Windows a moment to release the ports
  for (let i = 0; i < 20 && Object.keys(OURS).some((p) => pidsOnPort(Number(p)).some((pid) => OURS[p].test(commandLine(pid)))); i++) sleep(250);
}

if (!process.argv.includes('--web')) process.argv.push('--web');
require('./rep-dev.cjs');
