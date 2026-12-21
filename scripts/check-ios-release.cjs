const fs = require('node:fs');
const path = require('node:path');

function publicUrl(value, protocols = ['https:']) {
  try {
    const url = new URL(value || '');
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const privateHost = /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
      || ['::','::1'].includes(host) || /^(fc|fd|fe80:)/.test(host) && host.includes(':')
      || /\.(local|localhost|lan|internal|exp\.direct|ngrok\.io|ngrok-free\.app)$/.test(host);
    const placeholder = /(^|\.)(example\.(com|org|net)|placeholder\.supabase\.co)$/.test(host) || host.includes('your-project');
    return protocols.includes(url.protocol) && !privateHost && !placeholder && host.includes('.') && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

function checkIosRelease({ app, eas, env }) {
  const failures = [];
  if (!app.ios?.bundleIdentifier) failures.push('Set ios.bundleIdentifier to the App ID registered by your Apple organization.');
  if (!app.extra?.eas?.projectId) failures.push('Link the app to an Expo project before building.');
  if (app.ios?.usesAppleSignIn !== true) failures.push('Enable ios.usesAppleSignIn for the existing Apple login.');
  if (!(app.plugins || []).some(p => (Array.isArray(p) ? p[0] : p) === 'expo-apple-authentication')) failures.push('Add the expo-apple-authentication config plugin.');
  if (eas.build?.production?.distribution !== 'store') failures.push('Production distribution must be store.');
  if (eas.build?.production?.environment !== 'production') failures.push('Production builds must explicitly select the EAS production environment.');
  for (const name of ['EXPO_PUBLIC_SUPABASE_URL','EXPO_PUBLIC_REP_SERVER_URL']) {
    if (!publicUrl(env[name])) failures.push(`${name}: configure a real public HTTPS production URL; local servers, placeholders and development tunnels cannot ship.`);
  }
  const key = (env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  if (!key || /your-|placeholder/i.test(key)) failures.push('EXPO_PUBLIC_SUPABASE_ANON_KEY: configure the production publishable/anon key.');
  if (key.startsWith('sb_secret_')) failures.push('A Supabase secret key must never be included in the mobile app. Use the publishable key.');
  try { if (key.split('.').length === 3 && JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'service_role') failures.push('A service_role key must never be included in the mobile app.'); } catch {}
  for (const name of ['EXPO_PUBLIC_REP_TOKEN','EXPO_PUBLIC_AI_TOKEN']) if ((env[name] || '').trim()) failures.push(`${name}: remove shared/static client tokens; the production backend uses the signed-in user’s JWT.`);
  if ((env.EXPO_PUBLIC_AI_SERVER_URL || '').trim() && !publicUrl(env.EXPO_PUBLIC_AI_SERVER_URL, ['wss:'])) failures.push('EXPO_PUBLIC_AI_SERVER_URL must be a real public WSS URL without credentials or query tokens, or empty to use authenticated /rep-api/ai.');
  return failures;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--eas-hook') && (process.env.EAS_BUILD_PROFILE !== 'production' || process.env.EAS_BUILD_PLATFORM !== 'ios')) {
    console.log('iOS store guard: skipped for this non-production-iOS build.'); return;
  }
  const root = path.resolve(__dirname, '..');
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
  const eas = JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8'));
  // Build-profile values override remote EAS values, as they do during the build.
  const env = { ...process.env, ...eas.build?.production?.env };
  const failures = checkIosRelease({ app, eas, env });
  if (failures.length) {
    console.error('iOS store build is not configured:');
    failures.forEach(message => console.error(`- ${message}`));
    console.error('Configure the EAS production environment. No credentials or tokens have been printed.');
    process.exitCode = 1; return;
  }
  if (args.includes('--online')) {
    const base = env.EXPO_PUBLIC_REP_SERVER_URL.replace(/\/+$/, '').replace(/\/rep-api$/, '');
    const response = await fetch(`${base}/rep-api/health`, { signal: AbortSignal.timeout(15000) });
    const health = await response.json();
    if (!response.ok || health.ready !== true || health.mode === 'development') throw Error('Production backend health check failed or the server is in development mode.');
    console.log('Public production backend health check passed.');
  }
  console.log('iOS production configuration checks passed. Apple credentials, device testing, account deletion, privacy details and App Review readiness still require verification.');
}
module.exports = { publicUrl, checkIosRelease };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
