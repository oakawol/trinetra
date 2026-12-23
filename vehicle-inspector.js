import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {clone as skeletonClone} from 'three/addons/utils/SkeletonUtils.js';
import {createSeatedOccupant} from './occupant-pose.js';
import {ENTITY_DIMS} from './brain.js';
import {VEHICLE_REGISTRY,registryById,PAINT_OPTIONS,vehicleDimensionsFor} from './vehicle-registry.js';
import {createAutomotiveAssetManager} from './vehicle-asset-loader.js';
import {createIndianTrafficFactory} from './indian-traffic-models.js';
import {createVehicleEffects,animateRegisteredVehicle} from './vehicle-lighting.js';
import {inspectGeometry,collisionDimensions,capsuleOutline} from './vehicle-inspector-metrics.js';

const $=id=>document.getElementById(id),fmt=n=>Number.isFinite(n)?Math.round(n).toLocaleString('en-IN'):'—';
const mfmt=(...values)=>values.every(Number.isFinite)?values.map(x=>x.toFixed(2)).join(' × ')+' m':'—';
const pretty=str=>String(str||'').replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
const fields=['triangles','meshes','vertices','geometries','materials','textures'];
const toggles=['wheelSpin','steer','headlights','brake','left','right','hazards','reverse','wireframe','occupants','footprint'];
let scene,camera,renderer,controls,manager,factory,effects,ktx,environment,ground,grid,instance=null,fx=null,overlay=null,modelStats=null,loading=false,disposed=false,rigGroup=null,rigAsset=null,rigPromise=null,localLoader=null;
let requestId=0,wireCopies=[],occupantNodes=[],viewMode='orbit',size=new THREE.Vector3(2,1.4,4.6),frame=0,last=performance.now(),time=0,statsAt=0,raf=0,dirty=true;
const flags=Object.fromEntries(toggles.map(k=>[k,k==='occupants'||k==='footprint']));
function sayStatus(text,show=true){$('loadStatus').textContent=text;$('loadStatus').hidden=!show;}
function selectOption(select,value,text){const o=document.createElement('option');o.value=value;o.textContent=text;select.append(o);}
for(const d of VEHICLE_REGISTRY)selectOption($('vehicleSelect'),d.id,pretty(d.id)+' · '+pretty(d.category));
for(const p of PAINT_OPTIONS)selectOption($('paintSelect'),String(p.hex),p.name);
function setPressed(key,on){dirty=true;flags[key]=!!on;$(key).setAttribute('aria-pressed',String(!!on));}
function resetVisualFlags(){for(const key of toggles)if(key!=='footprint')setPressed(key,key==='occupants');}
function sourceText(def,actual){
 $('sourceKind').textContent=actual==='imported'?'Downloaded local model':'Original procedural geometry';
 $('sourceLabel').replaceChildren();
 if(actual==='imported'&&typeof def.source==='string'&&/^https?:\/\//.test(def.source)){const a=document.createElement('a');a.href=def.source;a.target='_blank';a.rel='noopener noreferrer';a.textContent=def.source;$('sourceLabel').append(a);}
 else $('sourceLabel').textContent='TRINETRA project-authored stylized model';
 $('licenseLabel').textContent=actual==='imported'?def.license:'Project-authored illustrative geometry; original fallback';
}
function setView(mode){
 if(!camera||!controls||!instance)return;
 viewMode=mode;dirty=true;
 const radius=Math.max(size.length()*.53,.6),aspect=camera.aspect||1;
 const distance=Math.max(radius*2.5,radius*2.25/Math.min(aspect,1)),target=new THREE.Vector3(0,size.y*.45,0);
 const positions={orbit:[1,.62,1.2],front:[0,.20,1.5],rear:[0,.20,-1.5],side:[1.6,.16,0],top:[0,1.7,.0001],interior:[.46,.35,.85]};
 const p=new THREE.Vector3(...(positions[mode]||positions.orbit)).normalize().multiplyScalar(mode==='interior'?distance*.57:distance);
 if(mode==='interior')target.y=size.y*.68;
 camera.position.copy(p.add(target));controls.target.copy(target);controls.minDistance=Math.max(.15,radius*.25);controls.maxDistance=distance*4;camera.near=.015;camera.far=Math.max(60,distance*10);camera.updateProjectionMatrix();controls.update();
 for(const b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===mode));
}
function resetView(){if(!camera)return;$('zoom').value=1;$('zoomValue').textContent='100%';camera.zoom=1;camera.updateProjectionMatrix();setView('orbit');}
function updatePaintNote(){const d=registryById($('vehicleSelect').value);if(!d)return;
 $('paintNote').textContent=d.paintCapability|| (d.geometryKind==='original-stylized'?'Applies to original procedural geometry.':'Imported baked textures preserved; paint applies to procedural fallback only.');}
function restoreWireframe(){
 for(const {mesh,original,copies} of wireCopies){mesh.material=original;for(const m of copies)m.dispose?.();}
 wireCopies=[];
}
function toggleWireframe(on){
 restoreWireframe();if(!on||!instance)return;
 instance.model.traverse(o=>{
  if(!o.isMesh||!o.material)return;
  const original=o.material,copies=(Array.isArray(original)?original:[original]).map(m=>{const copy=m.clone();copy.wireframe=true;return copy;});
  o.material=Array.isArray(original)?copies:copies[0];wireCopies.push({mesh:o,original,copies});
 });
}
function releaseCurrent(){
 dirty=true;restoreWireframe();fx?.release();fx=null;
 if(rigGroup){scene.remove(rigGroup);rigGroup=null;}if(instance){scene.remove(instance.model);instance=null;}
 if(overlay){scene.remove(overlay);overlay.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});overlay=null;}
 occupantNodes=[];modelStats=null;
}
function makeFootprint(dim){
 const dims=collisionDimensions(dim);if(!dims)return null;
 const root=new THREE.Group(),outline=capsuleOutline(dim,48);
 const color=0x76d5bd,opacity=.85;
 const lineMaterial=new THREE.LineBasicMaterial({color,transparent:true,opacity});
 for(const y of [.035,dims.h]){
   const g=new THREE.BufferGeometry().setFromPoints(outline.map(p=>new THREE.Vector3(p.x,y,p.z)));
   const line=new THREE.LineLoop(g,lineMaterial.clone());root.add(line);
 }
 // Uprights show the virtual height envelope, not a manufacturer body shell.
 for(const i of [0,6,12,18,24,30,36,42]){const p=outline[i];if(!p)continue;const g=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(p.x,.035,p.z),new THREE.Vector3(p.x,dims.h,p.z)]);root.add(new THREE.Line(g,lineMaterial.clone()));}
 const dir=new THREE.ArrowHelper(new THREE.Vector3(0,0,1),new THREE.Vector3(0,.055,dims.l*.5),Math.max(.24,dims.l*.18),0xf0c98f,.16,.10);root.add(dir);lineMaterial.dispose();return root;
}
function refreshCapabilities(def){
 const actual=instance.model.userData.actualGeometry;
 $('wheelSpin').disabled=!instance.wheels?.length;
 $('steer').disabled=!instance.steers?.length&&!instance.wheels?.some(w=>w.front);
 for(const key of ['headlights','brake','left','right','hazards','reverse'])$(key).disabled=!fx;
 occupantNodes=rigGroup?[rigGroup]:[];const marked=new Set(instance.model.userData.occupantNodes||[]);
 instance.model.traverse(o=>{if(o.userData?.occupant===true||marked.has(o))occupantNodes.push(o);});
 $('occupants').disabled=!occupantNodes.length;$('occupants').title=occupantNodes.length?'Toggle independent occupant meshes':'No separate occupant mesh; merged or missing occupant cannot be toggled';
 $('interiorView').disabled=actual==='procedural'?!def.glassMaterials?.length:!def.glassMaterials?.length;
 $('capabilityNote').textContent=(instance.wheels?.length||0)+' independent wheel pivots · '+(fx?'illustrative state-driven lamp overlays':'no lamp overlay at this LOD')+' · '+(occupantNodes.length?'independent occupants':'occupant toggle unavailable');
}
function fillStats(bounds,dim,ms){
 const d=collisionDimensions(dim),s=bounds.getSize(new THREE.Vector3());size.copy(s);
 for(const key of fields)$(key).textContent=fmt(modelStats[key]);
 $('modelDimensions').textContent=mfmt(s.x,s.y,s.z);
 $('collisionDimensions').textContent=d?mfmt(d.w,d.h,d.l):'—';
 $('groundOffset').textContent=Number.isFinite(bounds.min.y)?bounds.min.y.toFixed(3)+' m':'—';
 $('loadTime').textContent=ms.toFixed(0)+' ms';
}
async function loadSelection(){
 if(disposed||!manager)return;
 const token=++requestId,def=registryById($('vehicleSelect').value),lod=$('lodSelect').value;
 if(!def)return;
 loading=true;window.__vehicleInspector.state=()=>({ready:false,loading:true,requested:def.id,lod});releaseCurrent();for(const key of fields)$(''+key).textContent='—';for(const key of ['modelDimensions','collisionDimensions','groundOffset','loadTime'])$(key).textContent='—';$('currentName').textContent=pretty(def.id);$('modelCategory').textContent=pretty(def.category)+' · '+pretty(def.variant);$('geometryBadge').textContent='LOADING';updatePaintNote();sayStatus('Loading the selected local asset…');
 const started=performance.now();
 try{
  if(def.geometryKind==='imported-vendored'&&(lod==='near'||lod==='mid'))await manager.request(def,20,lod);
  if(token!==requestId||disposed)return;
  const selectedPaint=$('paintSelect').value,logical=vehicleDimensionsFor(def.category,def.id,'inspector-'+def.id,ENTITY_DIMS)||ENTITY_DIMS[def.category];
  const next=manager.instantiate(def.category,{id:'inspector-'+def.id,variant:def.id,lod,footprint:logical,paint:selectedPaint===''?null:Number(selectedPaint),commercial:def.category==='truck'||def.category==='auto'});
  if(!next?.model)throw Error('No model or fallback was available');
  releaseCurrent();resetVisualFlags();instance=next;instance.model.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(instance.model);modelStats=inspectGeometry(instance.model);
  if(!modelStats.meshes||bounds.isEmpty())throw Error('Selected model is empty');
  scene.add(instance.model);
  if(lod==='near'&&def.driverSeat&&instance.model.userData.actualGeometry==='imported'){
   try {if(!rigPromise)rigPromise=localLoader.loadAsync('./models/person.glb');rigAsset=await rigPromise;if(token!==requestId||disposed)return;const scale=instance.model.userData.fitScale||1;const anchors={seat:def.driverSeat.map(x=>x*scale),headroom:def.headroom*scale,height:def.occupantHeight||1.55,lean:def.lean||0,gripHands:true,handTargets:def.handTargets&&Object.fromEntries(Object.entries(def.handTargets).map(([k,v])=>[k,v.map(x=>x*scale)])),footTargets:def.footTargets&&Object.fromEntries(Object.entries(def.footTargets).map(([k,v])=>[k,v.map(x=>x*scale)]))};const rig=createSeatedOccupant(THREE,skeletonClone,rigAsset,anchors);if(rig){rigGroup=rig.group;scene.add(rigGroup);}}catch(e){console.warn('Inspector occupant unavailable',e)}
  }
  if(token!==requestId||disposed)return;overlay=makeFootprint(logical);if(overlay){overlay.visible=flags.footprint;scene.add(overlay)}
  fx=effects.attach(instance.model,{definition:def,appearance:instance.appearance,lod});
  const actual=instance.model.userData.actualGeometry;
  const original=def.geometryKind==='imported-vendored',expectedImport=original&&(lod==='near'||lod==='mid');
  $('geometryBadge').textContent=actual==='imported'?'LOCAL GLB':expectedImport?'FALLBACK':'PROCEDURAL';
  $('sourcePath').textContent=actual==='imported'?(def.assetLods?.[lod]||def.asset):'indian-traffic-models.js';
  $('assetStatus').textContent=expectedImport&&actual!=='imported'?'Requested imported model could not load; showing original procedural fallback, not imported geometry.':original&&!expectedImport?'Lower LOD intentionally uses original procedural geometry.':actual==='imported'?'Actual local source mesh; uniformly fitted to registry actor envelope.':'Original stylized geometry, fitted to registry actor envelope.';
  sourceText(def,actual);$('paintSelect').disabled=!instance.appearance.paintApplied;$('paintNote').textContent=instance.appearance.paintNote||(actual==='imported'?'Named paint material only; original non-paint PBR preserved.':'Selected paint applied to original procedural mesh.');
  fillStats(bounds,logical,performance.now()-started);refreshCapabilities(def);resetView();
  sayStatus(expectedImport&&actual!=='imported'?'Imported asset unavailable; procedural fallback displayed.':'',expectedImport&&actual!=='imported');
  window.__vehicleInspector.state=()=>({id:def.id,lod,actualGeometry:instance?.model.userData.actualGeometry,modelStats:{...modelStats},bounds:{x:size.x,y:size.y,z:size.z},collision:collisionDimensions(logical),render:{calls:renderer.info.render.calls,triangles:renderer.info.render.triangles},flags:{...flags},wheels:instance?.wheels?.length||0,steers:instance?.steers?.length||0,ready:true});
 }catch(e){
  if(token===requestId){$('geometryBadge').textContent='UNAVAILABLE';sayStatus('Cannot inspect asset: '+String(e?.message||e));}
 }finally{if(token===requestId)loading=false;}
}
function resize(){
 if(!renderer||!camera)return;const canvas=$('assetCanvas'),w=Math.max(2,canvas.clientWidth),h=Math.max(2,canvas.clientHeight);
 renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();dirty=true;
}
function tick(now){
 if(disposed)return;
 const dt=Math.min(.05,Math.max(0,(now-last)/1000));last=now;time+=dt;
 const moving=flags.wheelSpin||flags.steer||flags.left||flags.right||flags.hazards;
 const cameraChanged=controls.update();
 if(dirty||moving||cameraChanged){
  if(instance){
   if(flags.wheelSpin||flags.steer){const distance=flags.wheelSpin?dt*(flags.reverse?-2.5:2.5):0;animateRegisteredVehicle(instance,{distance,steer:flags.steer?Math.sin(time*1.4)*.35:0});}
   fx?.update({simTime:time,speed:flags.wheelSpin?(flags.reverse?-2.5:2.5):0,dt,brake:flags.brake,headlights:flags.headlights,reverse:flags.reverse,indicator:flags.left?'left':flags.right?'right':null,hazards:flags.hazards});
  }
  renderer.render(scene,camera);frame++;dirty=false;
  if(now-statsAt>240||!moving){statsAt=now;$('drawCalls').textContent=fmt(renderer.info.render.calls);$('renderTriangles').textContent=fmt(renderer.info.render.triangles);$('renderGeometries').textContent=fmt(renderer.info.memory.geometries);$('renderTextures').textContent=fmt(renderer.info.memory.textures);}
 }
 raf=requestAnimationFrame(tick);
}
function initializeControls(){
 for(const id of ['vehicleSelect','lodSelect','paintSelect'])$(id).addEventListener('change',()=>{
  if(id==='vehicleSelect')$('paintSelect').value='';
  if(id!=='paintSelect')$('paintSelect').disabled=false;
  loadSelection();
 });
 for(const btn of document.querySelectorAll('[data-view]'))btn.addEventListener('click',()=>setView(btn.dataset.view));
 $('zoom').addEventListener('input',()=>{if(camera){dirty=true;camera.zoom=Number($('zoom').value);$('zoomValue').textContent=Math.round(camera.zoom*100)+'%';camera.updateProjectionMatrix();}});
 $('resetView').addEventListener('click',resetView);
 for(const key of toggles)$(key).addEventListener('click',()=>{
   if(!instance||$(key).disabled)return;setPressed(key,!flags[key]);
   if(key==='wireframe')toggleWireframe(flags[key]);
   if(key==='footprint'&&overlay)overlay.visible=flags[key];
   if(key==='occupants')for(const o of occupantNodes)o.visible=flags[key];
   if(key==='left'&&flags.left)setPressed('right',false);
   if(key==='right'&&flags.right)setPressed('left',false);
   if(key==='steer'&&!flags.steer)animateRegisteredVehicle(instance,{distance:0,steer:0});
 });
}
function dispose(){
 if(disposed)return;disposed=true;requestId++;cancelAnimationFrame(raf);window.removeEventListener('resize',resize);controls?.dispose();releaseCurrent();effects?.dispose();factory?.dispose();manager?.dispose();ktx?.dispose();if(rigAsset?.scene){const geo=new Set(),mats=new Set(),tex=new Set();rigAsset.scene.traverse(o=>{if(o.geometry)geo.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:o.material?[o.material]:[]){mats.add(m);for(const t of Object.values(m))if(t?.isTexture)tex.add(t)}});for(const g of geo)g.dispose();for(const t of tex)t.dispose();for(const m of mats)m.dispose();}
 environment?.dispose();ground?.geometry.dispose();ground?.material.dispose();grid?.geometry.dispose();grid?.material.dispose();renderer?.dispose();
}
async function start(){
 window.__vehicleInspector={state:()=>({ready:false,loading})};
 initializeControls();
 try{renderer=new THREE.WebGLRenderer({canvas:$('assetCanvas'),antialias:true,alpha:false,powerPreference:'high-performance'});}
 catch(e){sayStatus('WebGL is unavailable. Enable graphics acceleration to inspect models.');$('geometryBadge').textContent='WEBGL UNAVAILABLE';return;}
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
 scene=new THREE.Scene();scene.background=new THREE.Color(0x17191d);
 const pmrem=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment(renderer);environment=pmrem.fromScene(room,.04);room.dispose();pmrem.dispose();scene.environment=environment.texture;
 scene.add(new THREE.HemisphereLight(0xe8edff,0x80808a,1.35));const key=new THREE.DirectionalLight(0xffffff,3.15);key.position.set(-5,8,7);key.castShadow=true;key.shadow.mapSize.set(1024,1024);Object.assign(key.shadow.camera,{left:-7,right:7,top:7,bottom:-7,near:.1,far:35});scene.add(key);
 const fill=new THREE.DirectionalLight(0x9fb8e3,1);fill.position.set(6,4,-4);scene.add(fill);
 ground=new THREE.Mesh(new THREE.PlaneGeometry(120,120),new THREE.MeshStandardMaterial({color:0x22242a,roughness:.87,metalness:.0}));ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;scene.add(ground);
 grid=new THREE.GridHelper(20,20,0x67676a,0x45464a);grid.position.y=.008;grid.material.transparent=true;grid.material.opacity=.22;scene.add(grid);
 camera=new THREE.PerspectiveCamera(42,1,.02,100);controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.08;controls.enablePan=true;controls.maxPolarAngle=Math.PI*.51;
 camera.position.set(6,4,8);controls.target.set(0,.6,0);controls.update();resize();window.addEventListener('resize',resize);
 const gltf=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);localLoader=gltf;
 try{const {KTX2Loader}=await import('./phase02-assets/three-r160-support/examples/jsm/loaders/KTX2Loader.js');if(disposed)return;ktx=new KTX2Loader().setTranscoderPath('./phase02-assets/three-r160-support/examples/jsm/libs/basis/').detectSupport(renderer);gltf.setKTX2Loader(ktx);}catch{ /* older bundle: local procedural fallback if compressed import unavailable */ }
 if(disposed)return;factory=createIndianTrafficFactory(THREE,ENTITY_DIMS);manager=createAutomotiveAssetManager(THREE,{loadScene:path=>gltf.loadAsync('./'+path),dimensions:(type,id,seed)=>vehicleDimensionsFor(type,id,seed,ENTITY_DIMS),fallbackFactory:factory,concurrency:1});effects=createVehicleEffects(THREE);
 window.addEventListener('pagehide',dispose,{once:true});last=performance.now();raf=requestAnimationFrame(tick);
 await loadSelection();
}
start().catch(e=>{sayStatus('Inspector initialization failed: '+String(e?.message||e));$('geometryBadge').textContent='UNAVAILABLE';});
