const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('.env is untracked from git and ignored in .gitignore', () => {
  const tracked = execFileSync('git', ['ls-files', '.env'], { cwd: root, encoding: 'utf8' }).trim();
  assert.equal(tracked, '');
  const gitignore = read('.gitignore');
  assert.match(gitignore, /^\.env$/m);
  assert.match(gitignore, /^!\.env\.example$/m);
});

test('no public backend tokens or hardcoded passwords in source or .env.example', () => {
  const example = read('.env.example');
  assert.ok(!/EXPO_PUBLIC_REP_TOKEN\s*=/m.test(example));
  assert.ok(!/stridetrack_production_token/i.test(example));
  const demoPreload = read('constants/demoPreload.ts');
  assert.ok(!/password\s*:/i.test(demoPreload));
  const signIn = read('app/sign-in.tsx');
  assert.ok(!/signInWithGoogleDemo/.test(signIn));
  const renderYaml = read('render.yaml');
  assert.ok(!/REP_SERVER_TOKEN/.test(renderYaml));
  assert.match(renderYaml, /SUPABASE_JWT_SECRET/);
});

test('AuthContext does not perform client-side password hashing or local credential storage', () => {
  const auth = read('constants/AuthContext.tsx');
  assert.ok(!/EMAIL_ACCOUNTS_KEY|footprint_email_accounts|hashPassword|signInWithGoogleDemo/.test(auth));
  assert.match(auth, /supabase\.auth\.signInWithPassword/);
  assert.match(auth, /supabase\.auth\.signUp/);
  assert.match(auth, /supabase\.auth\.signInWithIdToken/);
});

test('supabase_schema.sql has zero permissive policies and isolates location data', () => {
  const sql = read('supabase_schema.sql');
  assert.ok(!/using\s*\(\s*true\s*\)/i.test(sql));
  assert.ok(!/with\s+check\s*\(\s*true\s*\)/i.test(sql));
  assert.match(sql, /drop column if exists current_location/i);
  assert.match(sql, /drop column if exists recent_trail/i);
  assert.match(sql, /create table if not exists public\.user_locations/i);
  assert.match(sql, /auth\.uid\(\)::text = id/);
  assert.match(sql, /create or replace function public\.accept_friend_request/i);
  assert.match(sql, /create or replace function public\.remove_friendship/i);
});

test('socialEngine never writes location to profiles and clears coordinates when private', () => {
  const social = read('constants/socialEngine.ts');
  assert.ok(!/\.from\('profiles'\)[\s\S]{0,400}current_location/.test(social));
  assert.match(social, /from\('user_locations'\)/);
  assert.match(social, /isPrivate \? null : data\.currentLocation/);
  assert.match(social, /accept_friend_request/);
});

test('friend requests cannot be forged into friendships (2026-11-29 fix)', () => {
  const sql = read('supabase_schema.sql');
  // recipients must not be able to UPDATE requests (they could rewrite from_user_id, then accept)
  assert.ok(!/create policy "[^"]*"\s+on public\.friend_requests for update/i.test(sql));
  const fn = sql.slice(sql.search(/create or replace function public\.accept_friend_request/i));
  assert.match(fn.slice(0, 3000), /status <> 'pending'/);
  assert.match(fn.slice(0, 3000), /p\.id = v_req\.from_user_id/);
  assert.match(sql, /to_user_id <> auth\.uid\(\)::text/);
  const fix = read('supabase/2026-11-29-fix-friend-requests.sql');
  assert.match(fix, /drop policy if exists "Recipient Friend Requests Update"/);
});

test('a friend link asks before sending a friend request', () => {
  const community = read('app/(tabs)/community.tsx');
  const handler = community.slice(community.indexOf('const handleIncomingUrl'), community.indexOf("Linking.addEventListener('url'"));
  assert.match(handler, /if \(path !== 'friend'\) return;/);
  assert.match(handler, /Send friend request\?/);
  // sendFriendRequest only inside the confirm button's onPress
  assert.ok(handler.indexOf('sendFriendRequest') > handler.indexOf("text: 'Send'"));
});

test('age gate is neutral: any age can be picked, under-age answers block setup on the device', () => {
  const onboarding = read('app/onboarding.tsx');
  assert.ok(!/13 or older/i.test(onboarding), 'no checkbox that reveals the cut-off');
  assert.match(onboarding, /min=\{AGE_PICKER_MIN\}/);
  assert.match(onboarding, /if \(!isOldEnough\(age\)\) \{\s*saveAgeBlock\(\)/);
  assert.match(onboarding, /if \(ageBlocked\) \{/);
  const age = read('constants/ageConfirmation.ts');
  assert.match(age, /export const MIN_AGE = 13;/);
  const pickerMin = Number(/export const AGE_PICKER_MIN = (\d+);/.exec(age)[1]);
  assert.ok(pickerMin <= 8, 'picker starts well below the cut-off');
  assert.match(age, /BLOCK_KEY/);
});
