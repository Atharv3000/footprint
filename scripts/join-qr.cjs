// Writes design/join-qr.html with QR codes for opening the running dev server on a phone.
// Usage: node scripts/join-qr.cjs [port]   (Metro must already be running, e.g. via preview-dev.cjs)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { toQR } = require('toqr');

const port = Number(process.argv[2]) || 8081;
const lanIp = Object.values(os.networkInterfaces()).flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal)
  .map((a) => a.address)
  .sort((a, b) => (/^(192\.168|10\.)/.test(b) ? 1 : 0) - (/^(192\.168|10\.)/.test(a) ? 1 : 0))[0];
if (!lanIp) { console.error('No LAN address found. Connect to Wi-Fi first.'); process.exit(1); }

function svg(text) {
  const qr = toQR(text);
  const n = Math.sqrt(qr.length) | 0;
  const q = 4; // quiet zone
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr[y * n + x]) d += `M${x + q} ${y + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + q * 2} ${n + q * 2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#1c1917"/></svg>`;
}

const codes = [
  { title: 'Expo Go', url: `exp://${lanIp}:${port}`, how: 'Open the Camera (iPhone) or Expo Go (Android) and scan. Runs as a real app, with notifications and haptics.' },
  { title: 'Phone browser', url: `http://${lanIp}:${port}`, how: 'Scan with the Camera and open the link. Nothing to install, but reminders and haptics do not work in a browser.' },
];

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Open Footprint on your phone</title>
<style>
  body{margin:0;font-family:"Plus Jakarta Sans",system-ui,sans-serif;background:#f6f5f2;color:#1c1917}
  main{max-width:760px;margin:0 auto;padding:40px 20px}
  h1{font-size:28px;margin:0 0 6px} p.lead{color:#57534e;margin:0 0 28px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}
  .card{background:#fff;border-radius:24px;padding:22px}
  .card h2{font-size:18px;margin:0 0 4px} .card p{color:#57534e;font-size:14px;margin:0 0 14px;line-height:1.45}
  .card svg{width:100%;max-width:260px;display:block;margin:0 auto}
  code{display:block;text-align:center;margin-top:10px;font-size:13px;color:#6d28d9}
  ul{color:#57534e;font-size:14px;line-height:1.6;padding-left:18px;margin-top:26px}
</style></head><body><main>
<h1>Open Footprint on your phone</h1>
<p class="lead">Your phone needs to be on the same Wi-Fi as this computer.</p>
<div class="grid">
${codes.map((c) => `<div class="card"><h2>${c.title}</h2><p>${c.how}</p>${svg(c.url)}<code>${c.url}</code></div>`).join('\n')}
</div>
<ul>
  <li>Expo Go must support SDK 58. If it says the project is incompatible, update Expo Go from the store.</li>
  <li>If nothing loads, Windows Firewall may be blocking port ${port}. Allow Node.js on private networks when Windows asks.</li>
  <li>This address (${lanIp}) changes when you switch networks. Run <b>node scripts/join-qr.cjs</b> again to refresh it.</li>
</ul>
</main></body></html>
`;
const out = path.join(__dirname, '..', 'design', 'join-qr.html');
fs.writeFileSync(out, html);
console.log(`Wrote ${out}`);
for (const c of codes) console.log(`${c.title}: ${c.url}`);
