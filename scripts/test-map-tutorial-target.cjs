const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict'),{createRequire}=require('module');
const repo=path.resolve(__dirname,'..'),ts=createRequire(repo+'/package.json')('typescript');
const staged=__dirname+'/index.tsx',mapSource=fs.readFileSync(fs.existsSync(staged)?staged:repo+'/app/(tabs)/index.tsx','utf8');
const ast=ts.createSourceFile('map.tsx',mapSource,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let anchor;
function visit(n){if(ts.isJsxElement(n)&&n.openingElement.tagName.getText(ast)==='TutorialAnchor'&&n.openingElement.attributes.properties.some(p=>ts.isJsxAttribute(p)&&p.name.getText(ast)==='tutorialId'&&p.initializer?.text==='map-controls'))anchor=n;ts.forEachChild(n,visit)}visit(ast);
assert.ok(anchor,'Map controls must be registered as a tutorial target');
const machine={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(repo+'/constants/onboardingMachine.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:machine});
const registry=new Map(),effects=[],jsx=(type,props)=>({type,props});let changed=0,mapActions=0,contextCount=0;
const rect={x:210,y:165,width:164,height:48};
const context={register:(id,target)=>{registry.set(id,target);return()=>registry.delete(id)},changed:()=>changed++};
const react={createContext:()=>({kind:contextCount++}),useContext:c=>c.kind===0?context:undefined,useRef:()=>({current:{measureInWindow:f=>f(rect.x,rect.y,rect.width,rect.height)}}),useEffect:f=>effects.push(f),forwardRef:f=>f};
const tutorial={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(repo+'/components/FirstRunTutorial.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,{
exports:tutorial,require:n=>n==='react'?react:n==='react/jsx-runtime'?{jsx,jsxs:jsx}:n==='react-native'?{View:'View'}:n==='@/constants/onboardingMachine'?machine:{},console});
const out={},stubStyles=new Proxy({},{get:(_,key)=>key}),themeColors=new Proxy({},{get:()=> '#fff'});
vm.runInNewContext(ts.transpileModule('exports.tree=('+anchor.getText(ast)+');',{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{
exports:out,TutorialAnchor:tutorial.TutorialAnchor,Animated:{View:'Animated.View'},View:'View',Text:'Text',TouchableOpacity:'Button',Ionicons:'Icon',styles:stubStyles,themeColors,is3D:false,mapType:'standard',followsUser:false,
hudShadowAnim:{interpolate:()=>0},toggle3D:()=>mapActions++,centerOnUser:()=>mapActions++,setShowMapLayersModal:()=>mapActions++,require:()=>({jsx,jsxs:jsx})});
assert.equal(out.tree.props.style,'topActionsRow');
const rendered=tutorial.TutorialAnchor(out.tree.props);for(const effect of effects)effect();
const target=registry.get('map-controls');assert.ok(target);assert.equal(target.section,true);assert.equal(rendered.props.collapsable,false);
let measured;target.measure(value=>measured=value);assert.equal(JSON.stringify(measured),JSON.stringify(rect));
const spotlight=machine.spotlightRect(measured,{x:0,y:0,width:390,height:800});assert.ok(spotlight);assert.equal(spotlight.width,164);
rendered.props.onLayout({});assert.equal(changed,1);
console.log('PASS actual map HUD registers a measurable, non-collapsed tutorial anchor with unchanged layout');
let state=machine.restoreTutorial({step:14,line:1,phase:'waiting'});assert.equal(machine.ONBOARDING_STEPS[state.step].id,'map-controls');assert.equal(state.phase,'act');
state=machine.tutorialReducer(state,{type:'TARGET',id:'map-controls'});target.press({});assert.equal(mapActions,0);
state=machine.tutorialReducer(state,{type:'ROUTE_READY',route:'/'});assert.equal(state.step,15);assert.equal(machine.ONBOARDING_STEPS[state.step].id,'account');
console.log('PASS saved step 15 resumes, highlights controls and advances to Account without triggering map actions');
const buttons=[];function collect(n){if(Array.isArray(n))return n.forEach(collect);if(!n||typeof n!=='object')return;if(n.type==='Button')buttons.push(n);collect(n.props?.children)}collect(out.tree);
assert.equal(buttons.length,3);buttons.forEach(button=>button.props.onPress());assert.equal(mapActions,3);
console.log('PASS original 3D, map layers and locate controls retain their own callbacks outside the tutorial');
