const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function compile(file, requireMock, globals = {}) {
  const out = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  vm.runInNewContext(js, { module: out, exports: out.exports, require: requireMock, console, Date, setTimeout, clearTimeout, setInterval, clearInterval, ...globals });
  return out.exports;
}

function guidedSession({ failSave = false, failPlan = false } = {}) {
  let cursor = 0, dirty = false, effects = [], saveCalls = 0, planCalls = 0;
  const hooks = [], batches = [];
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
  const react = {
    __esModule: true,
    useState(initial) { const i = cursor++; if (!hooks[i]) { const h = hooks[i] = { value: typeof initial === 'function' ? initial() : initial }; h.set = v => { const n = typeof v === 'function' ? v(h.value) : v; if (!Object.is(n, h.value)) { h.value = n; dirty = true; } }; } return [hooks[i].value, hooks[i].set]; },
    useRef(initial) { const i = cursor++; return hooks[i] ?? (hooks[i] = { current: initial }); },
    useMemo(fn, deps) { const i = cursor++; if (!hooks[i] || changed(hooks[i].deps, deps)) hooks[i] = { deps, value: fn() }; return hooks[i].value; },
    useEffect(fn, deps) { const i = cursor++; if (!hooks[i] || changed(hooks[i].deps, deps)) { const prev = hooks[i]; hooks[i] = { deps }; effects.push(() => { prev?.cleanup?.(); hooks[i].cleanup = fn(); }); } },
  }; react.default = react;
  const jsx = (type, props) => ({ type, props });
  const moves = [{ exerciseId: 'squats', name: 'Squats', amount: 10 }];
  const session = { id: 'upper', title: 'Test session', rounds: 2, minutes: 10, moves, muscles: [] };
  const results = compile('constants/coach/workoutResults.ts', () => { throw Error('Unexpected dependency'); });
  const ui = Object.fromEntries(['Button', 'Choice', 'IconButton', 'Press', 'Ring', 'Segmented', 'T'].map(k => [k, k]));
  Object.assign(ui, { haptic: { success() {}, tap() {}, select() {} }, useCoachColors: () => ({}) });
  const Screen = compile('app/workout.tsx', name => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name === 'react-native') return { ScrollView: 'ScrollView', TextInput: 'TextInput', View: 'View', DeviceEventEmitter: { emit() {} } };
    if (name === 'expo-router') return { router: { back() {}, canGoBack: () => true }, useLocalSearchParams: () => ({ session: 'upper', task: 'strength' }) };
    if (name === '@expo/vector-icons') return { Ionicons: 'Icon' };
    if (name.endsWith('/ExerciseDemo')) return { ExerciseDemo: 'ExerciseDemo', useExerciseLook: () => ['figure', () => {}] };
    if (name.endsWith('/MuscleSorenessStickman')) return { MuscleSorenessStickman: 'Muscles' };
    if (name.endsWith('/ladders')) return { swapsFor: () => ({}) };
    if (name.endsWith('/swaps')) return { applySwaps: moves => moves, loadSwaps: async () => ({ picks: {}, log: [] }), pickedDir: () => null, recordSwap: async () => ({ picks: {}, log: [] }) };
    if (name.endsWith('/muscleRecoveryEngine')) return { getExerciseMuscles: () => ['quads'] };
    if (name.endsWith('/AuthContext')) return { useAuth: () => ({ user: { id: 'test-user' }, profile: { unitSystem: 'metric' } }) };
    if (name.endsWith('/CoachContext')) return { useCoach: () => ({ settings: {}, completeSession: async () => { planCalls++; if (failPlan) { failPlan = false; throw Error('Storage unavailable'); } }, setFeel() {} }) };
    if (name.endsWith('/customWorkouts')) return { CUSTOM_WORKOUTS_CHANGED: 'changed' };
    if (name.endsWith('/sessions')) return { buildSession: () => session };
    if (name.endsWith('/workoutResults')) return results;
    if (name.endsWith('/workoutRest')) return { DEFAULT_REST_SECONDS: 60, REST_PRESETS: [0, 30, 60], loadRestInterval: async () => 0, saveRestInterval: async () => {}, formatRestInterval: String };
    if (name.endsWith('/workoutStorage')) return { saveWorkoutLogBatch: async (_uid, entries) => { saveCalls++; if (failSave) { failSave = false; throw Error('Storage unavailable'); } batches.push(JSON.parse(JSON.stringify(entries))); } };
    if (name.endsWith('/useScreenInsets')) return { useScreenInsets: () => ({ top: 0, bottom: 0 }) };
    if (name.endsWith('/ui')) return ui;
    throw Error('Unexpected import: ' + name);
  }).default;
  let tree;
  function render() { let loops = 0; do { if (++loops > 50) throw Error('Render loop'); dirty = false; cursor = 0; effects = []; tree = Screen(); const queued = effects; effects = []; queued.forEach(f => f()); } while (dirty); return tree; }
  function nodes(n, out = []) { if (Array.isArray(n)) n.forEach(x => nodes(x, out)); else if (n && typeof n === 'object') { out.push(n); nodes(n.props?.children, out); } return out; }
  function button(label) { const node = nodes(tree).find(n => n.props?.label === label); assert.ok(node, `Missing button: ${label}`); return node; }
  async function flush() { for (let i = 0; i < 12; i++) { await Promise.resolve(); render(); } }
  const click = label => { button(label).props.onPress(); render(); };
  const weight = value => { const input = nodes(tree).find(n => n.props?.accessibilityLabel === 'Weight for this set'); assert.ok(input); input.props.onChangeText(value); render(); };
  return { render, flush, click, weight, batches, counts: () => ({ saveCalls, planCalls }) };
}

async function finishTwoSets(h) {
  h.render(); await h.flush(); h.click('Start');
  for (let i = 0; i < 3; i++) h.click('One more'); h.weight('35'); h.click('Done');
  h.click('One fewer'); h.click('One fewer'); h.weight('45'); h.click('Finish session'); await h.flush();
}
test('guided rounds persist actual edited reps and weights, separately for each completed set', async () => {
  const h = guidedSession(); await finishTwoSets(h);
  assert.deepEqual(h.batches[0].map(x => [x.reps, x.weight, x.weightUnit]), [[13, 35, 'kg'], [8, 45, 'kg']]);
  assert.equal(h.counts().saveCalls, 1); assert.equal(h.counts().planCalls, 1);
});
test('failed set save keeps results for retry and never marks the plan complete early', async () => {
  const h = guidedSession({ failSave: true }); await finishTwoSets(h);
  assert.equal(h.batches.length, 0); assert.equal(h.counts().planCalls, 0);
  h.click('Retry saving'); await h.flush(); assert.equal(h.batches.length, 1); assert.equal(h.batches[0][0].reps, 13);
});
test('retrying a failed plan update does not save completed sets twice', async () => {
  const h = guidedSession({ failPlan: true }); await finishTwoSets(h);
  h.click('Retry saving'); await h.flush(); assert.equal(h.batches.length, 1); assert.equal(h.counts().saveCalls, 1);
});
test('legacy hydration lookup is account-scoped and rejects unrelated or malformed dates', async () => {
  const data = new Map([
    ['@stridetrack_water_logs_2026-12-20:account:alice', '750'],
    ['@stridetrack_water_logs_2026-12-20:account:bob', '9999'],
    ['@stridetrack_water_logs_BAD:account:alice', '400'],
    ['@stridetrack_water_logs_2026-12-19:account:alice', '-10'],
  ]);
  const storage = { getAllKeys: async () => [...data.keys()], multiGet: async keys => keys.map(k => [k, data.get(k)]) };
  const api = compile('constants/nutritionStorage.ts', n => {
    if (n === './accountStorage') return { accountStorageKey: k => k + ':account:alice' };
    if (n === 'react-native') return { DeviceEventEmitter: { emit() {} } };
    if (n === '@react-native-async-storage/async-storage') return { __esModule: true, default: storage };
    throw Error(n);
  });
  assert.deepEqual(JSON.parse(JSON.stringify(await api.loadWaterHistory())), { '2026-12-20': 750 });
});
test('sample-history generation is disabled and tools are grouped behind secondary navigation', () => {
  const flags = compile('constants/coach/flags.ts', () => {}).FEATURES;
  assert.equal(flags.starterHistory, false); assert.equal(flags.classicTabs, false);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'app/plan-setup.tsx'), 'utf8'), /seedStarterHistory/);
  const tools = compile('constants/coach/tools.ts', () => {});
  for (const id of ['countries', 'calories', 'goals', 'photos', 'races', 'sets', 'food', 'recipe', 'nutrition-pet', 'qr']) assert.ok(tools.toolById(id), id);
});

function activityHarness(failSave = false) {
  let cursor=0,dirty=false,effects=[],owner='alice',now=Date.parse('2026-12-20T12:00:00Z'),positionCallback;
  const hooks=[],records=[],shared=[],stepWrites=[];
  const changed=(a,b)=>!a||!b||a.length!==b.length||a.some((v,i)=>!Object.is(v,b[i]));
  const react={__esModule:true,
    createContext:()=>({Provider:'Provider'}),
    useState(initial){const i=cursor++;if(!hooks[i]){const h=hooks[i]={value:typeof initial==='function'?initial():initial};h.set=v=>{const next=typeof v==='function'?v(h.value):v;if(!Object.is(next,h.value)){h.value=next;dirty=true}}}return [hooks[i].value,hooks[i].set]},
    useRef(initial){const i=cursor++;return hooks[i]??(hooks[i]={current:initial})},
    useMemo(fn,deps){const i=cursor++;if(!hooks[i]||changed(hooks[i].deps,deps))hooks[i]={deps,value:fn()};return hooks[i].value},
    useCallback(fn,deps){return this.useMemo(fn,deps)},
    useEffect(fn,deps){const i=cursor++;if(!hooks[i]||changed(hooks[i].deps,deps)){const prev=hooks[i];hooks[i]={deps};effects.push(()=>{prev?.cleanup?.();hooks[i].cleanup=fn()})}},
  };react.default=react;
  // Imported functions are called without a receiver.
  react.useCallback=(fn,deps)=>react.useMemo(()=>fn,deps);
  const guidance={instruction:'',remainingMeters:0,muted:true,setMuted(){},rerouting:false};
  class Clock extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
  const Provider=compile('constants/coach/WalkSession.tsx',n=>{
    if(n==='react')return react;
    if(n==='react/jsx-runtime')return {jsx:(type,props)=>({type,props})};
    if(n==='react-native')return {Platform:{OS:'web'}};
    if(n==='expo-location')return {Accuracy:{High:1,BestForNavigation:2},requestForegroundPermissionsAsync:async()=>({status:'granted'}),getCurrentPositionAsync:async()=>({coords:{latitude:40,longitude:-73}}),watchPositionAsync:async(_opts,cb)=>{positionCallback=cb;return {remove(){}}}};
    if(n.endsWith('/AuthContext'))return {useAuth:()=>({user:owner?{id:owner}:null,profile:{weightKg:70,heightCm:175,age:25,gender:'na',unitSystem:'metric'}})};
    if(n==='./useRouteGuidance')return {useRouteGuidance:()=>guidance};
    if(n.endsWith('/userProfile'))return {calculateScientificCaloriesBurned:()=>30,metersToKm:m=>m/1000,metersToMiles:m=>m/1609.34};
    if(n.endsWith('/walkStorage'))return {saveWalk:async(uid,record)=>{if(failSave){failSave=false;throw Error('Disk unavailable')}const rec={...record,userId:uid,id:'walk-test',date:new Clock().toISOString()};records.push(rec);return rec}};
    if(n.endsWith('/stepsStorage'))return {addStepsToUserHistory:async(...args)=>stepWrites.push(args)};
    if(n.endsWith('/socialEngine'))return {syncMyProfileToSupabase:async(...args)=>shared.push(args)};
    throw Error(n);
  },{Date:Clock,setInterval:()=>1,clearInterval(){}}).WalkSessionProvider;
  let value;
  function render(){let loops=0;do{if(++loops>50)throw Error('Activity render loop');dirty=false;cursor=0;effects=[];value=Provider({children:null}).props.value;const pending=effects;effects=[];pending.forEach(f=>f())}while(dirty);return value}
  async function flush(){for(let i=0;i<12;i++){await Promise.resolve();render()}}
  return {render,flush,records,shared,stepWrites,advance:ms=>{now+=ms},switchAccount:uid=>{owner=uid;render()},fix:(lat,lng)=>{positionCallback?.({coords:{latitude:lat,longitude:lng,accuracy:5},timestamp:now});render()}};
}
test('cycling saves as cycling with no invented steps, and repeated Finish does not duplicate it',async()=>{
  const h=activityHarness();h.render().start(20,'cycle');await h.flush();h.fix(40,-73);h.advance(60000);h.fix(40.0002,-73);
  await h.render().finish();h.render();await h.render().finish();
  assert.equal(h.records.length,1);assert.equal(h.records[0].activityType,'cycle');assert.equal(h.records[0].steps,0);assert.equal(h.stepWrites.length,0);
});
test('changing accounts resets an active GPS session and ignores late fixes from the previous owner',async()=>{
  const h=activityHarness();h.render().start(20);await h.flush();h.fix(40,-73);h.switchAccount('bob');h.fix(40.0002,-73);
  assert.equal(h.render().status,'idle');assert.equal(h.render().position,null);assert.equal(h.shared.filter(x=>x[0]==='bob').length,0);
});
test('failed activity storage preserves the recording for retry',async()=>{
  const h=activityHarness(true);h.render().start(20,'run');await h.flush();h.fix(40,-73);h.advance(60000);h.fix(40.0002,-73);
  const distance=h.render().distanceMeters;assert.ok(distance>0);assert.equal(await h.render().finish(),null);assert.equal(h.render().status,'paused');
  assert.equal(h.render().distanceMeters,distance);await h.render().finish();assert.equal(h.records.length,1);assert.equal(h.records[0].activityType,'run');
});
