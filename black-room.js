import {buildRescue} from './rescue-unit.js';
import {descriptor,identify} from './shape-scan.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { buildVehicleHardware } from './vehicle-hardware.js';
import { buildHeroExterior } from './hero-exterior.js';
import { mountSOSDemo } from './sos-demo.js?v=rescue1';
import { OBSTACLE_TYPES, FRONT_BUMPER, LIMIT, addObstacle, distanceFor, classification, scenario, randomSeed } from './black-room-state.js?v=scan1';
const $=id=>document.getElementById(id), viewport=$('viewport'), canvas=$('lab-canvas');
const say=(text,key='lab-event')=>window.TrinetraNarrator?.say(text,{key});
let items=[],selected='cone',nextId=2,placing=false,graphics=null,lastInjured='';
let seed=42; const fallbackNote='3D assets unavailable; obstacle list remains usable.';
const sos=mountSOSDemo($('sos-region'),{narrate:text=>window.TrinetraNarrator?.say(text,{priority:'high',scope:'sos',repeat:true}),onState:state=>graphics?.setAmbulance(state.stage)});
const icons={
dog:'M6 9 3 5v10l4-3M18 9l3-4v10l-4-3M6 9q6-7 12 0v7q-6 8-12 0ZM9 12h.1M15 12h.1M11 16h2',
car:'M3 17V9l3-5h12l3 5v8H3ZM3 9h18M6 13h2M16 13h2M6 17v3M18 17v3',
cone:'M4 21h16M6 21 11 3h2l5 18M9 10h6M8 15h8',
auto:'M3 16V8q0-4 4-4h8q3 0 4 4l2 6v3h-2M15 17H9M3 10h16M12 4v12M4 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M15 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
person:'M10 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0M5 13l3-5h5l3 4h4M12 8l-2 7-5 6M10 15l5 1 2 6',
injured:'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
cow:'M5 10Q0 7 3 3l4 3h10l4-3q3 4-2 7M6 7l1 10q5 7 10 0l1-10M7 16q5-4 10 0M10 10v1m4-1v1M10 17v1m4-1v1',
truck:'M2 17V5h12v12H8M14 9h5l3 5v3h-2M14 17h2M4 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0M16 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0'};
function tab(id){
 for(const b of document.querySelectorAll('[data-tab]')){
  $(b.dataset.tab).hidden=b.dataset.tab!==id;
  b.setAttribute('aria-pressed',String(b.dataset.tab===id));
 }
 document.querySelector('aside').scrollTop=0;
 if(id!=='setup'&&placing)setPlacement(false);
}
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>tab(b.dataset.tab);
let moving=!matchMedia('(prefers-reduced-motion: reduce)').matches;
function syncMotion(){$('motion').textContent=moving?'Pause':'Resume';}
syncMotion();$('motion').onclick=()=>{moving=!moving;syncMotion();graphics?.schedule()};
$('overhead').onclick=()=>graphics?.topView();
function message(text){$('message').textContent=text;}
function choose(type){selected=type;for(const b of $('types').children)b.setAttribute('aria-pressed',String(b.dataset.type===type));}
for(const [type,spec] of Object.entries(OBSTACLE_TYPES)){
 const b=document.createElement('button');b.dataset.type=type;b.type='button';b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[type]+'"/></svg>';b.append(type==='injured'?'Injured person':spec.label);b.addEventListener('click',()=>choose(type));$('types').append(b);
}choose(selected);
function updateRange(){ $('x-value').textContent=`${Number($('x-range').value).toFixed(1)} m`; $('z-value').textContent=`${Number($('z-range').value).toFixed(1)} m`; }
$('x-range').addEventListener('input',updateRange);$('z-range').addEventListener('input',updateRange);
function setPlacement(on){placing=on && !!graphics;viewport.classList.toggle('placing',placing);$('place').setAttribute('aria-pressed',String(placing));$('place').textContent=placing?'Cancel placement':'Pick floor spot';$('placement-hint').textContent=placing?'Click the floor in front of the car':'Drag to orbit · Scroll to zoom';graphics?.setPlacement(placing);}
function add(type,x,z){const newItems=addObstacle(items,type,x,z,nextId);if(newItems===items){message(items.length>=LIMIT?'Object limit reached. Remove one first.':'Choose a clear spot in the test area.');return false;}
 nextId++;items=newItems;if(placing)setPlacement(false);beginScan();return true;
}
const results=new WeakMap();
const labels={cow:'Cow',dog:'Dog',car:'Car',injured:'Person lying down',unknown:'Unrecognised object'};
const speech={cow:'Cow detected',dog:'Dog detected',car:'Car detected',injured:'Person down',unknown:'Unknown shape'};
const nameFor=o=>labels[results.get(o)]||OBSTACLE_TYPES[results.get(o)]?.label||'Analysing…';
let revision=0;
function cancelScan(){
 revision++;
 window.TrinetraNarrator?.cancelScope('scan');
 viewport.classList.remove('scanning');$('scanStatus').hidden=true;
}
async function beginScan(){
 cancelScan();const version=revision;
 const pending=items.filter(o=>!results.has(o));
 renderState();
 if(!pending.length){message('');return;}
 const pill=$('scanStatus');pill.hidden=false;pill.textContent='Analysing…';
 viewport.classList.add('scanning');message('Comparing 3D shapes…');
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const analysis=Promise.all(pending.map(o=>graphics?.classify(o).catch(()=>'unknown')||'unknown'));
 const [found]=await Promise.all([analysis,wait(1050),window.TrinetraNarrator?.scan()]);
 if(version!==revision)return;
 pending.forEach((o,i)=>results.set(o,found[i]));
 viewport.classList.remove('scanning');
 const focus=pending.find(o=>results.get(o)==='injured')||pending.at(-1);
 const category=results.get(focus);
 pill.textContent=pending.length>1?pending.map(nameFor).join(' · '):nameFor(focus);
 message(category==='unknown'?'No matching 3D template':pending.map(nameFor).join(' · '));
 const phrase=pending.length>1&&category!=='injured'?'Scene scanned':speech[category]||nameFor(focus)+' placed in simulated scene';
 window.TrinetraNarrator?.say(phrase,{priority:'high',scope:'scan',repeat:true});
 renderState();
 setTimeout(()=>{if(version===revision)pill.hidden=true},2700);
}
function renderState(){
 const latest=items.at(-1);
 $('scene-reading').replaceChildren(latest?nameFor(latest):'Ready to scan');
 if(latest&&results.has(latest)){
   const d=document.createElement('strong');d.textContent=distanceFor(latest).toFixed(1)+' m';$('scene-reading').append(d);
 }
 $('qty').textContent=items.length;$('count').textContent=items.length===1?'1 object':items.length+' objects';$('empty').hidden=!!items.length;$('add').disabled=items.length>=LIMIT;$('place').disabled=!graphics||items.length>=LIMIT;
 const list=$('objects');list.replaceChildren();for(const o of items){const row=document.createElement('div');row.className='object';row.setAttribute('role','listitem');const info=document.createElement('div'),title=document.createElement('b'),small=document.createElement('small');title.textContent=nameFor(o);small.textContent=results.has(o)?classification(o):"Scanning"+' · simulated';info.append(title,small);const d=document.createElement('strong');d.hidden=!results.has(o);d.textContent=`${distanceFor(o).toFixed(1)} m`;const remove=document.createElement('button');remove.textContent='Remove';remove.setAttribute('aria-label',`Remove ${title.textContent}`);remove.onclick=()=>{items=items.filter(i=>i.id!==o.id);beginScan();};row.append(info,d,remove);list.append(row);}
 graphics?.setItems(items);const injured=items.filter(o=>results.get(o)==='injured').sort((a,b)=>distanceFor(a)-distanceFor(b))[0];const sig=injured?`${injured.id}:${distanceFor(injured).toFixed(3)}`:'';if(sig!==lastInjured){if(lastInjured){window.TrinetraNarrator?.cancelScope('sos');sos.reset();}lastInjured=sig;if(injured)tab('emergency');sos.detect(injured?{distance:distanceFor(injured)}:null);}
}
function clearIncident(){window.TrinetraNarrator?.cancelScope('sos');sos.reset();lastInjured='';}
function setScenario(value){seed=Number(value)>>>0;$('seed').value=seed;items=scenario(seed);nextId=items.length+1;clearIncident();beginScan();}
$('add').onclick=()=>add(selected,Number($('x-range').value),Number($('z-range').value));$('place').onclick=()=>setPlacement(!placing);$('reset').onclick=()=>{items=[];nextId=1;cancelScan();clearIncident();setPlacement(false);renderState();message('Scene cleared.');};$('surprise').onclick=()=>{setPlacement(false);setScenario(randomSeed())};$('replay').onclick=()=>{setPlacement(false);setScenario($('seed').value)};$('orbit-reset').onclick=()=>graphics?.resetView();
for(const id of ['lidar','radar','camera'])$(id).onchange=()=>graphics?.setOverlay(id,$(id).checked);
function initGraphics(){
 const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'low-power'});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.7));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0x050506);scene.fog=new THREE.Fog(0x050506,27,55);
 const camera=new THREE.PerspectiveCamera(45,1,.1,240);const controls=new OrbitControls(camera,canvas);controls.enableDamping=false;controls.maxPolarAngle=Math.PI*.47;controls.minDistance=4;controls.maxDistance=32;controls.target.set(0,0,5);controls.enablePan=false;
 const tag=$('tag'),projected=new THREE.Vector3();
 let focused=null,preview=false,top=false;
 function render(){
  renderer.render(scene,camera);
  const o=preview?{x:+$('x-range').value,z:+$('z-range').value,type:selected}:focused;
  if(!o){tag.hidden=true;return;}
  projected.set(o.x,preview?.4:OBSTACLE_TYPES[o.type].height+.28,o.z).project(camera);
  const x=(projected.x+1)*viewport.clientWidth/2,y=(1-projected.y)*viewport.clientHeight/2;
  if(projected.z<1&&projected.z>0&&x>60&&x<viewport.clientWidth-60&&y>50&&y<viewport.clientHeight-80){
    tag.hidden=false;tag.style.left=x+'px';tag.style.top=y+'px';
    const label=preview?(addObstacle(items,selected,o.x,o.z,nextId)===items?'Spot unavailable':'Preview'):nameFor(o);
    if(tag.textContent!==label)tag.textContent=label;
  }else tag.hidden=true;
 }
 function frameView(){
  const extent=Math.max(6,...items.map(o=>o.z+(o.type==='truck'?3:0)),preview?+$('z-range').value:0,placing?15:0,ambulance.visible?Math.max(8,goal+2):0);
  const scale=Math.max(1,1.23/camera.aspect);
  controls.target.set(0,.48,(extent-2)/2);
  const dist=(extent+4)*1.32*scale;
  controls.maxDistance=Math.max(42,dist*1.3);
  camera.position.copy(controls.target).addScaledVector(top?new THREE.Vector3(0,1,.001):new THREE.Vector3(-.81,.46,.54).normalize(),top?dist*1.32:dist);
  controls.update();render();
 }
 function resetView(){top=false;frameView()}
 function topView(){top=true;frameView()}
 controls.addEventListener('change',render);
 const pmrem=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment();const env=pmrem.fromScene(room,.04);scene.environment=env.texture;room.dispose();pmrem.dispose();
 scene.add(new THREE.HemisphereLight(0xf1f3ff,0x202020,1.7));const directional=new THREE.DirectionalLight(0xffffff,3);directional.position.set(-5,10,-2);scene.add(directional);const edge=new THREE.DirectionalLight(0xa2baff,2);edge.position.set(5,4,6);scene.add(edge);
 const rim=new THREE.DirectionalLight(0xffffff,3.2);rim.position.set(4,4,-6);scene.add(rim);
 const time={value:0},enabled={value:1};
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(150,150),new THREE.ShaderMaterial({
 uniforms:{clock:time,enabled},
 vertexShader:`varying vec2 p; void main(){p=vec2(position.x,-position.y); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec2 p;uniform float clock,enabled;
 void main(){
 vec2 uv=p-vec2(0.,2.3);
 float d=length(uv);
 float fall=exp(-dot(uv,uv)*.012);
 float dots=1.-smoothstep(.012,.033+fwidth(p.x),length(fract(p*2.+.5)-.5));
 float light=.025+.19*fall+.11*exp(-.21*dot(p,p))+.21*dots*fall;
 vec2 under=p/vec2(.97,2.14);
 light*=1.-.94*exp(-pow(length(under),4.));
 float wave=mod(clock*2.5,12.);
 float front=smoothstep(0.,.15,uv.y);
 float pulse=exp(-abs(d-wave)*12.)*.46+exp(-abs(d-wave)*1.6)*.095;
 light+=enabled*front*(1.-smoothstep(8.,12.,d))*pulse*smoothstep(0.,1.,wave);
 gl_FragColor=vec4(vec3(light),1.);
 }`}));
 floor.rotation.x=-Math.PI/2;floor.position.y=-.035;scene.add(floor);
 const cursor=new THREE.Mesh(new THREE.RingGeometry(.37,.405,56),new THREE.MeshBasicMaterial({color:0xffffff,side:THREE.DoubleSide}));
 cursor.rotation.x=-Math.PI/2;cursor.visible=false;scene.add(cursor);
 function showPreview(on){
   const old=preview;preview=cursor.visible=on;cursor.position.set(+$('x-range').value,.085,+$('z-range').value);
   if(on)frameView();else render();
 }
 let raf=0,last=0;
 function schedule(){if(!raf&&moving&&!document.hidden&&enabled.value)raf=requestAnimationFrame(tick)}
 function tick(now){raf=0;if(!moving||document.hidden||!enabled.value)return;
  if(now-last>=32){time.value+=Math.min(.08,(now-last)/1000);last=now;renderer.render(scene,camera)}schedule()}
 document.addEventListener('visibilitychange',schedule);
 schedule();
 // Show conceptual, illustrative spatial coverage; not actual sensor output.
 const sensor=new Map();function sector(radius,angle,color,opacity,inner=.0){const a=-angle/2,steps=40;const points=[];for(let i=0;i<=steps;i++){const theta=a+angle*i/steps;points.push(Math.sin(theta)*radius,0,Math.cos(theta)*radius)}const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));const line=new THREE.Line(g,new THREE.LineBasicMaterial({color,transparent:true,opacity}));return line;}
 function wedge(radius,angle,color,opacity,y){const pts=[0,0,0];for(let i=0;i<=32;i++){const t=-angle/2+angle*i/32;pts.push(Math.sin(t)*radius,0,Math.cos(t)*radius)}const indices=[];for(let i=1;i<33;i++)indices.push(0,i,i+1);const geom=new THREE.BufferGeometry();geom.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));geom.setIndex(indices);const mesh=new THREE.Mesh(geom,new THREE.MeshBasicMaterial({color,opacity,transparent:true,side:THREE.DoubleSide,depthWrite:false}));mesh.position.y=y;return mesh;}
 for(const [id,color,angle,radius,opacity] of [['lidar',0xffffff,Math.PI,12,.015],['radar',0xffffff,1.25,13,.025],['camera',0xffffff,.75,9,.05]]){const group=new THREE.Group();group.position.set(0,.025,FRONT_BUMPER);group.add(wedge(radius,angle,color,opacity,.006));for(let j=3;j<=radius;j+=3){const l=sector(j,angle,color,.14);l.position.y=.015;group.add(l);}scene.add(group);sensor.set(id,group);}
 const zone=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(8,11)),new THREE.LineBasicMaterial({color:0x606477,transparent:true,opacity:.45}));zone.rotation.x=-Math.PI/2;zone.position.set(0,.03,9.5);scene.add(zone);zone.visible=false;
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),cache=new Map(),group=new THREE.Group();scene.add(group);function loadModel(file){if(!cache.has(file))cache.set(file,loader.loadAsync(`./models/${file}`).then(g=>g.scene).catch(e=>{console.warn('Model unavailable',file,e);return null}));return cache.get(file);}
 function fit(model,height=null){model.updateMatrixWorld(true);let b=new THREE.Box3().setFromObject(model),s=b.getSize(new THREE.Vector3());const k=height?height/(s.y||1):4.6/(Math.max(s.x,s.y,s.z)||1);model.scale.multiplyScalar(k);model.updateMatrixWorld(true);b=new THREE.Box3().setFromObject(model);const c=b.getCenter(new THREE.Vector3());model.position.set(-c.x,-b.min.y,-c.z);return model;}
 loadModel('trinetra_car_model.glb').then(base=>{if(!base){$('load-state').textContent=fallbackNote;render();return;}const root=new THREE.Group();const model=fit(base.clone(true));root.add(model);scene.add(root);model.traverse(o=>{if(!o.isMesh)return;for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m?.name==='Material.018'){m.color.setHex(0x989898);m.metalness=.3;m.roughness=.3;}});try{buildVehicleHardware(THREE,{parent:root,model,envMap:env.texture,mode:'simulation',centerZ:0,groundY:0});buildHeroExterior(THREE,{parent:root,model,envMap:env.texture,mode:'simulation'});}catch(e){console.warn('Hardware visual detail unavailable',e)}$('load-state').textContent='Stationary   ·   0 km/h';window.__blackRoomReady=true;render()});

 function poseFor(base,type){
   const model=fit(cloneSkinned(base),OBSTACLE_TYPES[type].height);
   if(type!=='injured')return model;
   const pose=new THREE.Group();pose.add(model);pose.rotation.x=Math.PI/2;
   pose.updateMatrixWorld(true);pose.position.y=-new THREE.Box3().setFromObject(pose).min.y+.025;
   return pose;
 }
 let templates;
 async function classify(o){
   templates??=Promise.all(Object.entries(OBSTACLE_TYPES).map(async ([key,spec])=>{
     const model=await loadModel(spec.file);
     return [key,model?descriptor(poseFor(model,key)):null];
   }));
   const refs=await templates;
   const object=visuals.get(o);
   return object?identify(descriptor(object),refs):'unknown';
 }
 const visuals=new WeakMap();
 let epoch=0;function clearGroup(){while(group.children.length){const o=group.children[0];group.remove(o);for(const line of o.userData.owned||[]){line.geometry?.dispose();line.material?.dispose();}}}
 function placeholder(o){const m=new THREE.Mesh(new THREE.CylinderGeometry(.24,.42,.8,8),new THREE.MeshBasicMaterial({color:0x9aa9c6,wireframe:true}));m.position.y=.4;return m;}
 function setItems(list){
  preview=cursor.visible=false;
  focused=list.at(-1);
  frameView();const token=++epoch;clearGroup();for(const o of list){const holder=new THREE.Group();holder.position.set(o.x,0,o.z);group.add(holder);const mark=placeholder(o);holder.add(mark);const ring=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({length:32},(_,i)=>new THREE.Vector3(Math.cos(i/32*Math.PI*2)*.7,.03,Math.sin(i/32*Math.PI*2)*.7))),new THREE.LineBasicMaterial({color:o.type==='injured'?0xf4ab96:0x9ebaf4}));holder.add(ring);const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-o.x,.07,FRONT_BUMPER-o.z),new THREE.Vector3(0,.07,0)]),new THREE.LineDashedMaterial({color:0x8193b7,dashSize:.18,gapSize:.16,transparent:true,opacity:.45}));line.computeLineDistances();holder.add(line);holder.userData.owned=[mark,ring,line];loadModel(OBSTACLE_TYPES[o.type].file).then(base=>{if(epoch!==token||!base)return;const model=poseFor(base,o.type);holder.add(model);visuals.set(o,model);holder.remove(mark);render();});}render();}

 const {unit:ambulance,roll}=buildRescue();
 scene.add(ambulance);
 let goal=0,drive=0;
 function setAmbulance(stage){
   cancelAnimationFrame(drive);
   const target=items.find(o=>results.get(o)==='injured'&&String(o.id)===lastInjured.split(':')[0]);
   const visible=!!target&&['dispatching','arrived'].includes(stage);
   if(!visible){if(ambulance.visible){ambulance.visible=false;frameView()}return}
   goal=target.z;
   ambulance.visible=true;
   // Approach along the far edge outside the obstacle placement area.
   ambulance.position.set(6.4,0,goal);
   if(stage==='arrived'){roll(0,0);render();return}
   const start=performance.now(),length=goal+6;
   function advance(){
     const t=Math.min(1,(performance.now()-start)/6500);
     const remaining=length*(1-t)**2;
     ambulance.position.z=goal-remaining;
     roll(-remaining,t);
     render();
     if(t<1)drive=requestAnimationFrame(advance);
   }
   ambulance.position.z=-6;
   frameView();advance();
 }
 const resize=()=>{const w=viewport.clientWidth,h=viewport.clientHeight;if(!w||!h)return;const firstAspect=camera.aspect;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();if(Math.abs(firstAspect-camera.aspect)>.22)frameView();else render();};new ResizeObserver(resize).observe(viewport);resize();resetView();return{classify,setItems,resetView,topView,schedule,showPreview,setOverlay(id,on){
 if(id==='lidar'){enabled.value=+on;schedule();$('motion').disabled=!on;}sensor.get(id).visible=on;render();},setPlacement(on){controls.enabled=!on;zone.visible=on;preview=cursor.visible=false;frameView();},setAmbulance};
}
for(const id of ['x-range','z-range'])$(id).addEventListener('input',()=>graphics?.showPreview(true));
document.addEventListener('keydown',e=>{if(e.key==='Escape'){setPlacement(false);graphics?.showPreview(false)}});
try{graphics=initGraphics()}catch(e){console.warn('Graphics unavailable',e);$('load-state').textContent='WEBGL unavailable';message(fallbackNote);$('orbit-reset').disabled=true;}renderState();
