/** Visual-only runtime for the fictional simulator. Skeletons are per actor;
 * model buffers/materials/textures belong to the source cache, not actor pools.
 * No inference of identity, nationality, age, occupation, or intentions. */
const CIVILIANS=Object.freeze(['casual-walker','hiker']);
const MODELS=Object.freeze([...CIVILIANS,'road-worker']);
const CLIPS=Object.freeze(['idle','walk','look_around','wave']);
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const valid=n=>Number.isFinite(n);
function stringHash(value){
  let h=2166136261;
  for(const c of String(value)){h^=c.codePointAt(0);h=Math.imul(h,16777619);}
  return h>>>0;
}
function actorKey(actor={}){
  return String(actor.id??actor.pedestrian?.profileId??actor.profileId??[actor.x0??actor.x??0,actor.z0??actor.z??0].join(':'));
}
export function pedestrianDescriptor(actor={},lod='near'){
  const id=actorKey(actor),role=String(actor.pedestrian?.role??actor.role??'').toLowerCase();
  // Workwear only for an explicitly assigned work-role, never randomly
  // imply ordinary pedestrians are construction workers.
  const variant=role==='road worker'||role==='road-worker'||role==='construction worker'
    ?'road-worker':CIVILIANS[stringHash('pedestrian:'+id)%CIVILIANS.length];
  const tier=lod==='near'||lod==='high'?'near':'far';
  const rawHeight=actor.pedestrian?.height??actor.height;
  const height=valid(rawHeight)?clamp(rawHeight,1.2,2.1):1.75;
  return Object.freeze({id,variant,tier,lod:tier==='near'?'lod1':'lod2',height,key:variant+':'+tier});
}
function speedFor(actor={}){
  return Math.hypot(valid(actor.vx)?actor.vx:0,valid(actor.vz)?actor.vz:0);
}
function requestedGesture(actor={}){
  const v=actor.pedestrian?.gesture??actor.animationIntent;
  return v==='look_around'||v==='wave'?v:null;
}
function stationSafe(actor={}){
  const st=actor.pedestrian?.stage;
  return st!=='crossing' && st!=='walking' && st!=='leaving';
}
function rateFor(distance,tier,quality){
  if(quality==='low'||quality>=4)return distance<30&&tier==='near'?12:5;
  if(tier==='near'&&distance<35)return 30;
  if(distance<70)return 15;
  return 5;
}
function cleanupMaterial(material,disposeOnce){
  if(!material)return;
  for(const key of Object.keys(material)){
    const value=material[key];if(value?.isTexture)disposeOnce(value);
  }
  disposeOnce(material);
}
/**
 * loader: local GLTFLoader configured by owner with KTX2 + meshopt;
 * cloneSkeleton: injected SkeletonUtils.clone (never ordinary Object3D.clone).
 *
 * request/load errors resolve null (cache failure until explicit retry).
 * preload() returns a settled summary, not an exception for unavailable assets.
 * create() is synchronous: returns null while source is pending; caller may
 * mount an existing procedural/legacy fallback. It never starts a network
 * request itself. This is deliberate for synchronous spawn/visual pools.
 */
export function createPedestrianVisuals(THREE,{loader,cloneSkeleton,assetBase='./models/characters/',maxConcurrent=2,ownsTemplates=true}={}){
  if(!THREE?.AnimationMixer||!THREE?.Group||!THREE?.Box3||!loader?.loadAsync||typeof cloneSkeleton!=='function')
    throw new TypeError('Pedestrian visuals require local GLTF loader, THREE and SkeletonUtils.clone');
  const cache=new Map(),queue=[],handles=new Set(),disposedResources=new WeakSet();
  const concurrency=clamp(Math.floor(Number(maxConcurrent)||2),1,4);
  const base=assetBase.endsWith('/')?assetBase:assetBase+'/';
  let active=0,disposed=false,maxActive=0;
  const disposeOnce=o=>{
    if(!o||typeof o!=='object'||disposedResources.has(o))return;
    disposedResources.add(o);o.dispose?.();
  };
  function disposeTemplate(gltf){
    if(!ownsTemplates)return;
    gltf?.scene?.traverse(o=>{
      if(o.geometry)disposeOnce(o.geometry);
      for(const m of Array.isArray(o.material)?o.material:o.material?[o.material]:[])cleanupMaterial(m,disposeOnce);
      if(o.isSkinnedMesh&&o.skeleton)disposeOnce(o.skeleton);
    });
  }
  function buildTemplate(gltf){
    if(!gltf?.scene)throw Error('Pedestrian source has no scene');
    let skinned=0;
    gltf.scene.traverse(o=>{if(o.isSkinnedMesh&&o.skeleton?.bones?.length)skinned++});
    if(!skinned)throw Error('Pedestrian source has no skinned rig');
    gltf.scene.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(gltf.scene,true),size=bounds.getSize(new THREE.Vector3());
    if(!valid(size.y)||size.y<.5||size.y>4||!valid(bounds.min.y))throw Error('Invalid person envelope');
    const clips=Object.create(null);
    for(const clip of gltf.animations||[])if(CLIPS.includes(clip.name)&&valid(clip.duration)&&clip.duration>0&&clip.tracks?.length)
      clips[clip.name]??=clip;
    return {gltf,scene:gltf.scene,bounds,sourceHeight:size.y,clips:Object.freeze(clips)};
  }
  function pump(){
    while(!disposed&&active<concurrency&&queue.length){
      const entry=queue.shift();if(entry.state!=='queued')continue;
      active++;maxActive=Math.max(maxActive,active);entry.state='loading';
      Promise.resolve().then(()=>loader.loadAsync(entry.url)).then(gltf=>{
        if(disposed){disposeTemplate(gltf);entry.state='cancelled';entry.resolve(null);return;}
        try{
          entry.template=buildTemplate(gltf);entry.state='ready';entry.resolve(entry.template);
        }catch(error){disposeTemplate(gltf);entry.error=String(error);entry.state='failed';entry.resolve(null);}
      },error=>{entry.error=String(error);entry.state=disposed?'cancelled':'failed';entry.resolve(null);})
      .finally(()=>{active--;pump()});
    }
  }
  function requestDescriptor(descriptor){
    if(disposed)return Promise.resolve(null);
    const key=descriptor.key,existing=cache.get(key);
    if(existing)return existing.promise;
    let resolve;
    const promise=new Promise(r=>{resolve=r});
    const entry={key,url:base+descriptor.variant+'-'+descriptor.lod+'.glb',descriptor,state:'queued',resolve,promise,template:null,error:null};
    cache.set(key,entry);queue.push(entry);pump();
    return promise;
  }
  function request(actor,lod){return requestDescriptor(pedestrianDescriptor(actor,lod))}
  function retry(actor,lod){
    const descriptor=pedestrianDescriptor(actor,lod),entry=cache.get(descriptor.key);
    if(entry?.state==='failed')cache.delete(descriptor.key);
    return requestDescriptor(descriptor);
  }
  async function preload(){
    const jobs=[];
    for(const variant of MODELS)for(const tier of ['far','near'])
      jobs.push(requestDescriptor({variant,tier,lod:tier==='near'?'lod1':'lod2',key:variant+':'+tier}));
    await Promise.all(jobs);return stats();
  }
  function stats(){
    const states={queued:0,loading:0,ready:0,failed:0,cancelled:0};
    for(const e of cache.values())states[e.state]++;
    return {...states,active,maxActive,handles:handles.size,disposed};
  }
  function applyFit(handle,descriptor){
    // Hierarchy: group (actor-owned world transform), fit (uniform source
    // normalization), model (unmodified skeleton binding).
    const scale=descriptor.height/handle.template.sourceHeight;
    handle.fit.scale.setScalar(scale);
    handle.fit.position.set(0,-handle.template.bounds.min.y*scale,0);
    handle.group.userData.sourceHeight=handle.template.sourceHeight;
    handle.group.userData.actorHeight=descriptor.height;
    handle.group.updateMatrixWorld(true);
  }
  function clipPhase(handle,actor,kind){
    if(kind!=='walk')return 0;
    const distance=actor?.pedestrian?.walked;
    const clip=handle.clips.walk;
    if(!clip)return 0;
    // Preserve gait phase over LOD changes when the route tracks travelled
    // distance. Otherwise deterministic identity offset avoids synchrony.
    return valid(distance)&&distance>=0?(distance/1.3)%clip.duration:
      (stringHash('gait:'+handle.descriptor.id)%1000)/1000*clip.duration;
  }
  function play(handle,kind,actor,immediate=false){
    const clip=kind&&handle.clips[kind];
    if(!clip){
      // Missing walk/gesture clips must not masquerade as motion. If the
      // model has idle, we can hold the last valid pose on movement instead.
      if(handle.action){handle.action.paused=true;}
      handle.kind=null;return false;
    }
    if(handle.kind===kind&&handle.action&&!handle.action.paused)return true;
    const action=handle.mixer.clipAction(clip);
    if(handle.action&&handle.action!==action){
      if(immediate)handle.action.stop();
      else handle.action.fadeOut(.18);
    }
    action.reset();
    if(kind==='wave'||kind==='look_around'){
      action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;
    }else{
      action.setLoop(THREE.LoopRepeat,Infinity);action.clampWhenFinished=false;
    }
    action.time=clipPhase(handle,actor,kind);
    if(!immediate)action.fadeIn(.18);
    action.play();handle.action=action;handle.kind=kind;handle.gestureTime=0;
    if(immediate)handle.mixer.update(0);
    return true;
  }
  function reset(handle,actor){
    if(disposed||!handles.has(handle)||handle.released)return false;
    const d=pedestrianDescriptor(actor,handle.descriptor.tier);
    if(d.key!==handle.descriptor.key)return false; // pool key mismatch
    handle.mixer.stopAllAction();handle.mixer.setTime(0);
    handle.descriptor=d;handle.action=null;handle.kind=null;handle.elapsed=0;
    handle.stationary=0;handle.gestureTime=0;handle.consumed=null;handle.autoLook=false;
    handle.moving=speedFor(actor)>.20;handle.mixer.timeScale=1;
    applyFit(handle,d);
    const initial=handle.moving?'walk':'idle';
    if(!play(handle,initial,actor,true)&&handle.clips.idle)play(handle,'idle',actor,true);
    return true;
  }
  function create(actor,lod){
    if(disposed)return null;
    const descriptor=pedestrianDescriptor(actor,lod),entry=cache.get(descriptor.key);
    if(entry?.state!=='ready'||!entry.template)return null;
    const template=entry.template;let model;
    try{model=cloneSkeleton(template.scene);}catch{return null;}
    if(!model?.traverse)return null;
    const group=new THREE.Group(),fit=new THREE.Group();
    // Reject accidental ordinary clones before they can cross-contaminate
    // skeleton state between actor handles.
    const originalBones=new Set();
    template.scene.traverse(o=>{if(o.isSkinnedMesh)for(const b of o.skeleton.bones)originalBones.add(b)});
    let validClone=true,rigs=0;
    model.traverse(o=>{
      if(o.isSkinnedMesh){rigs++;if(o.skeleton.bones.some(b=>originalBones.has(b)))validClone=false;}
      if(o.isMesh){o.castShadow=false;o.receiveShadow=false;}
    });
    if(!validClone||!rigs)return null;
    group.name='Pedestrian visual: '+descriptor.variant+' '+descriptor.tier;
    group.userData.shared=true;group.userData.pedestrianVisual=true;fit.add(model);group.add(fit);
    const mixer=new THREE.AnimationMixer(model);
    const handle={group,fit,model,mixer,clips:template.clips,template,descriptor,action:null,kind:null,
      elapsed:0,stationary:0,gestureTime:0,consumed:null,autoLook:false,moving:false,released:false};
    handles.add(handle);reset(handle,actor);return handle;
  }
  function update(handle,actor,dt,{distance=0,paused=false,quality='auto'}={}){
    if(disposed||!handles.has(handle)||handle.released||!valid(dt)||dt<0)return false;
    if(paused||handle.group.visible===false){handle.elapsed=0;return false;}
    // Never replay several seconds of deferred animation after a hidden tab.
    const step=Math.min(dt,.20),speed=speedFor(actor);
    handle.moving=handle.moving?speed>.12:speed>.20;
    if(handle.moving){
      handle.stationary=0;handle.consumed=null;handle.autoLook=false;
    }else handle.stationary+=step;
    handle.elapsed+=step;
    const rate=rateFor(valid(distance)?Math.max(0,distance):999,handle.descriptor.tier,quality);
    if(handle.elapsed+1e-8<1/rate)return false;
    const elapsed=Math.min(handle.elapsed,.25);handle.elapsed=0;
    let want=handle.moving?'walk':'idle';
    const safe=stationSafe(actor),explicit=requestedGesture(actor);
    if(!handle.moving&&safe){
      // A gesture is a cosmetic rendering of a known state, not a fabricated
      // activity. Wave only on explicit intent, never randomly at road users.
      const activeGesture=(handle.kind==='look_around'||handle.kind==='wave')&&handle.gestureTime<handle.clips[handle.kind].duration;
      if(activeGesture)want=handle.kind;
      else if(explicit&&handle.consumed!==explicit&&handle.clips[explicit]){
        want=explicit;handle.consumed=explicit;
      }else if(!explicit&&!handle.autoLook&&handle.stationary>=2.5&&handle.clips.look_around&&
        ['waiting','dwelling'].includes(actor.pedestrian?.stage)){
        want='look_around';handle.autoLook=true;
      }
      if(!explicit)handle.consumed=null;
    }
    if(want!==handle.kind)play(handle,want,actor,false);
    // Only locomotion tracks are rate-matched; idle/gestures retain authored
    // seconds. Root translation remains independent in the world simulation.
    if(handle.action&&!handle.action.paused)
      handle.action.setEffectiveTimeScale(handle.kind==='walk'?clamp(speed/1.3,.10,2.5):1);
    handle.mixer.update(elapsed);
    if(handle.kind==='look_around'||handle.kind==='wave')handle.gestureTime+=elapsed;
    return true;
  }
  function release(handle){
    if(!handle||!handles.delete(handle))return false;
    handle.released=true;handle.mixer.stopAllAction();handle.mixer.uncacheRoot(handle.model);
    handle.group.removeFromParent();
    // Independent SkeletonUtils clone owns its bone texture, not the shared
    // mesh buffers or materials. Only dispose clone-only skeleton resources.
    const rigs=new Set();
    handle.model.traverse(o=>{if(o.isSkinnedMesh&&o.skeleton)rigs.add(o.skeleton)});
    for(const skeleton of rigs)disposeOnce(skeleton);
    return true;
  }
  function dispose(){
    if(disposed)return;disposed=true;
    for(const entry of queue.splice(0)){entry.state='cancelled';entry.resolve(null);}
    for(const h of [...handles])release(h);
    for(const e of cache.values())if(e.template){disposeTemplate(e.template.gltf);e.template=null;e.state='cancelled';}
  }
  return {preload,request,retry,key:(actor,lod)=>pedestrianDescriptor(actor,lod).key,
    descriptor:pedestrianDescriptor,ready:(actor,lod)=>!disposed&&cache.get(pedestrianDescriptor(actor,lod).key)?.state==='ready',
    create,reset,update,release,dispose,stats};
}
