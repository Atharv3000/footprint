const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{createRequire}=require('module');
const req=createRequire(require('path').join(__dirname,'../package.json')),ts=req('typescript');
const machine={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname+'/../constants/onboardingMachine.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:machine});
const {tutorialReducer:r,pageTutorialReducer:pr,stepsForPage,PAGE_TUTORIAL_ROUTES,INITIAL_TUTORIAL:initial,ONBOARDING_STEPS:steps,restoreTutorial,spotlightRect}=machine;
let count=0;function check(name,fn){fn();count++;console.log('PASS '+name);}
check('Read phase rejects action and navigation',()=>{assert.equal(r(initial,{type:'TARGET',id:'workouts'}),initial);assert.equal(r(initial,{type:'ROUTE_READY',route:'/log'}),initial)});
check('All dialogue, exact targets and confirmed navigation required for every step',()=>{let s=initial;for(const step of steps){for(let i=0;i<step.dialogue.length;i++){assert.equal(s.phase,'read');s=r(s,{type:'READ_NEXT'})}assert.equal(s.phase,'act');assert.equal(r(s,{type:'READ_NEXT'}),s);assert.equal(r(s,{type:'TARGET',id:'wrong'}),s);s=r(s,{type:'TARGET',id:step.id});assert.equal(s.phase,'waiting');assert.equal(r(s,{type:'TARGET',id:step.id}),s);assert.equal(r(s,{type:'ROUTE_READY',route:'/wrong-page'}),s);s=r(s,{type:'ROUTE_READY',route:step.route})}assert.equal(s.phase,'done');assert.equal(r(s,{type:'READ_NEXT'}),s)});
check('Navigation failure is retryable',()=>assert.equal(r({step:0,line:2,phase:'waiting'},{type:'ACTION_FAILED'}).phase,'act'));
check('Restore never gets stuck waiting and rejects malformed steps',()=>{assert.equal(restoreTutorial({step:1,line:100,phase:'waiting'}).phase,'act');assert.equal(restoreTutorial({step:99}).step,0)});
check('Spotlight uses local frame coordinates and clips at viewport edge',()=>{assert.equal(JSON.stringify(spotlightRect({x:200,y:700,width:70,height:60},{x:100,y:50,width:390,height:700})),JSON.stringify({x:100,y:650,width:70,height:50}));assert.equal(spotlightRect({x:NaN,y:0,width:2,height:2},{x:0,y:0,width:10,height:10}),null)});
check('Per-page tutorial steps cover every tab route and advance independently',()=>{
  for(const route of PAGE_TUTORIAL_ROUTES){
    const pageSteps=stepsForPage(route);
    assert.ok(pageSteps.length>=1,'Missing steps for '+route);
    let s={step:pageSteps[0],line:0,phase:'read'};
    for(const idx of pageSteps){
      const step=steps[idx];
      for(let i=0;i<step.dialogue.length;i++) s=pr(s,{type:'READ_NEXT'},pageSteps);
      assert.equal(s.phase,'act');
      s=pr(s,{type:'TARGET',id:step.id},pageSteps);
      assert.equal(s.phase,'waiting');
      s=pr(s,{type:'ROUTE_READY',route},pageSteps);
    }
    assert.equal(s.phase,'done');
  }
});
check('Map screen defines map-controls TutorialAnchor',()=>{
  const mapSource=fs.readFileSync(__dirname+'/../app/(tabs)/index.tsx','utf8');
  assert.match(mapSource,/tutorialId="map-controls"/);
});
function storage(seed={}){const data=new Map(Object.entries(seed));let fail=false;const out={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname+'/../constants/onboardingStorage.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,{exports:out,require:n=>n==='./onboardingMachine'?machine:{getItem:async k=>data.get(k)??null,setItem:async(k,v)=>{if(fail)throw Error('disk full');data.set(k,v)}}});return {out,data,setFail:v=>fail=v};}
(async()=>{
let s=storage();await s.out.initializeTutorialInstall();assert.equal((await s.out.loadTutorialForAccount('new')).phase,'read');count++;console.log('PASS fresh install eligible');
s=storage({'@footprint_user_profile':'{}'});await s.out.initializeTutorialInstall();assert.equal(await s.out.loadTutorialForAccount('existing'),null);count++;console.log('PASS existing installations excluded');
s=storage();await s.out.initializeTutorialInstall();s.data.set('@footprint_user_profile','{}');await s.out.initializeTutorialInstall();await s.out.enrollTutorialAccount('a');await s.out.enrollTutorialAccount('b');await s.out.saveTutorialProgress('a',{step:1,line:1,phase:'act'});assert.equal((await s.out.loadTutorialForAccount('a')).step,1);assert.equal((await s.out.loadTutorialForAccount('b')).step,0);count++;console.log('PASS initialization idempotent; account-specific resume');
await s.out.saveTutorialProgress('a',{step:steps.length-1,line:1,phase:'done'});assert.equal(await s.out.loadTutorialForAccount('a'),null);assert.notEqual(await s.out.loadTutorialForAccount('b'),null);count++;console.log('PASS completion belongs to account; another new account still gets tour');
s=storage();await s.out.initializeTutorialInstall();s.setFail(true);await assert.rejects(s.out.saveTutorialProgress('a',{step:steps.length-1,line:1,phase:'done'}));s.setFail(false);assert.notEqual(await s.out.loadTutorialForAccount('a'),null);count++;console.log('PASS failed writes do not mark tour completed');

s=storage({'@footprint_user_profile':'{}','@footprint_forced_tour_v1':JSON.stringify({version:1,eligible:false,completed:true,accountId:'old'})});
await s.out.enrollTutorialAccount('new');assert.equal((await s.out.loadTutorialForAccount('new')).phase,'read');assert.equal(await s.out.loadTutorialForAccount('old'),null);count++;console.log('PASS new sign-up on existing installation starts automatically');
await s.out.saveTutorialProgress('new',{step:3,line:0,phase:'act'});await s.out.enrollTutorialAccount('new');assert.equal((await s.out.loadTutorialForAccount('new')).step,3);count++;console.log('PASS repeat enrollment never resets progress');
await s.out.markTutorialPageCompleted('new','/log');assert.deepEqual(Array.from(await s.out.loadCompletedTutorialPages('new')),['/log']);count++;console.log('PASS per-page tutorial completion tracked independently');
console.log(count+' onboarding checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
