// Visual-only streaming for the fictional city. No graph, actors, collisions,
// physics, LiDAR, canvas, renderer or network dependencies.
const finite=Number.isFinite,clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
export const URBAN_STREAM_PRESETS=Object.freeze({
 low:Object.freeze({high:65,medium:110,far:190,nearKeep:75,decorativeChunks:18,hysteresis:14}),
 balanced:Object.freeze({high:95,medium:165,far:260,nearKeep:90,decorativeChunks:32,hysteresis:18}),
 high:Object.freeze({high:140,medium:230,far:340,nearKeep:105,decorativeChunks:48,hysteresis:22}),
 ultra:Object.freeze({high:180,medium:300,far:480,nearKeep:120,decorativeChunks:72,hysteresis:26}),
});
const qualityName=p=>typeof p==='number'&&finite(p)?['ultra','high','balanced','low'][clamp(Math.trunc(p),0,3)]:p==='medium'||p==='auto'?'balanced':Object.hasOwn(URBAN_STREAM_PRESETS,p)?p:'balanced';
const isPoint=p=>p&&finite(p.x)&&finite(p.z);
function distance(p,b){return Math.hypot(Math.max(b.minX-p.x,0,p.x-b.maxX),Math.max(b.minZ-p.z,0,p.z-b.maxZ));}
function effectivelyVisible(root){for(let x=root;x;x=x.parent)if(!x.visible)return false;return true;}
function actualLocalStats(root){
 const totals={meshes:0,instances:0,triangles:0,drawCalls:0};
 if(!effectivelyVisible(root))return totals;
 function walk(o){
  if(!o.visible)return;
  if((o.isMesh||o.isPoints||o.isLine)&&o.geometry&&o.material){
   const geom=o.geometry,available=geom.index?.count??geom.attributes?.position?.count??0,start=Math.max(0,geom.drawRange?.start??0),end=Math.min(available,start+(geom.drawRange?.count??Infinity));
   const inst=o.isInstancedMesh?Math.max(0,Math.floor(o.count)):1;
   let elements=0,calls=0;
   if(Array.isArray(o.material)){
    for(const g of geom.groups||[]){if(!o.material[g.materialIndex]||o.material[g.materialIndex].visible===false)continue;const count=Math.max(0,Math.min(end,g.start+g.count)-Math.max(start,g.start));if(count){elements+=o.isMesh?Math.floor(count/3)*3:count;calls++;}}
   }else if(o.material.visible!==false&&end>start){elements=end-start;calls=1;}
   if(inst>0&&calls){totals.meshes++;totals.instances+=inst;totals.drawCalls+=calls;totals.triangles+=o.isMesh?Math.floor(elements/3)*inst:0;}
  }
  for(const child of o.children||[])walk(child);
 }
 walk(root);return totals;
}
function addTotals(a,b){for(const k of ['meshes','instances','triangles','drawCalls'])a[k]+=b[k];}
export function createUrbanWorldStreaming(THREE,{cellSize=80,preset='balanced',maxRecords=2048}={}){
 if(!THREE?.Box3||!THREE?.Vector3||!finite(cellSize)||cellSize<16||!finite(maxRecords)||maxRecords<1)throw TypeError('Streaming requires Three geometry and valid cell size');
 const records=new Map(),groups=new Set(),box=new THREE.Box3(),temp=new THREE.Vector3();
 let quality=qualityName(preset),disposed=false,lastStats={registeredGroups:0,visibleGroups:0,visibleChunks:0,totalChunks:0,activeViews:0,meshes:0,instances:0,triangles:0,drawCalls:0,byLod:{high:0,medium:0,low:0},budgetExceeded:false};
 function resolveBounds(r){
  const raw=r.explicitBounds,b=raw?.isBox3?{minX:raw.min.x,minZ:raw.min.z,maxX:raw.max.x,maxZ:raw.max.z}:raw;
  if(b&&[b.minX,b.minZ,b.maxX,b.maxZ].every(finite)&&b.minX<=b.maxX&&b.minZ<=b.maxZ)return {...b};
  // World bounds from actual mesh hierarchy. Union all supplied LODs; do not
  // hide a long facade just because its arbitrary transform origin is far.
  let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;
  for(const group of Object.values(r.lods)){group.updateWorldMatrix(true,true);box.setFromObject(group);if(!box.isEmpty()){minX=Math.min(minX,box.min.x);minZ=Math.min(minZ,box.min.z);maxX=Math.max(maxX,box.max.x);maxZ=Math.max(maxZ,box.max.z);}}
  if([minX,minZ,maxX,maxZ].every(finite))return {minX,minZ,maxX,maxZ};
  const a=r.anchor;if(isPoint(a))return {minX:a.x,maxX:a.x,minZ:a.z,maxZ:a.z};
  for(const g of Object.values(r.lods)){g.getWorldPosition(temp);if(isPoint(temp))return {minX:temp.x,maxX:temp.x,minZ:temp.z,maxZ:temp.z};}
  throw Error('Streaming group has no valid spatial anchor');
 }
 function setBounds(r){r.bounds=resolveBounds(r);const b=r.bounds;r.chunk=Math.floor((b.minX+b.maxX)*.5/cellSize)+','+Math.floor((b.minZ+b.maxZ)*.5/cellSize);}
 function register({id,group,lods,bounds,anchor,essential=false,dispose:ownerDispose=null}={}){
  if(disposed||id==null||records.has(String(id))||records.size>=maxRecords)throw Error('Invalid, duplicate or full streaming registration');
  const variants=lods?Object.fromEntries(['high','medium','low'].filter(k=>lods[k]).map(k=>[k,lods[k]])):group?{high:group}:{};
  const list=Object.values(variants);
  if(!list.length||list.some(g=>!g?.isObject3D||groups.has(g))||new Set(list).size!==list.length)throw Error('Streaming needs unique visual Object3D groups');
  const nested=(a,b)=>{for(let p=a.parent;p;p=p.parent)if(p===b)return true;return false;};
  if(list.some(g=>[...groups,...list].some(other=>other!==g&&(nested(g,other)||nested(other,g)))))throw Error('Streaming groups must not overlap hierarchies');
  if(ownerDispose!==null&&typeof ownerDispose!=='function')throw TypeError('dispose must be a caller-owned cleanup function');
  const r={id:String(id),lods:variants,explicitBounds:bounds,anchor,essential:!!essential,ownerDispose,priorVisible:new Map(list.map(g=>[g,g.visible])),current:null,enabled:list.length>1||list[0].visible,dist:Infinity};
  setBounds(r);for(const g of list)groups.add(g);records.set(r.id,r);return r.id;
 }
 function refresh(id,{bounds,anchor}={}){const r=records.get(String(id));if(!r||disposed)return false;if(bounds!==undefined)r.explicitBounds=bounds;if(anchor!==undefined)r.anchor=anchor;setBounds(r);return true;}
 function setEnabled(id,enabled){const r=records.get(String(id));if(!r||disposed)return false;r.enabled=!!enabled;if(!r.enabled)show(r,null);return true;}
 function unregister(id,{disposeOwned=false}={}){const r=records.get(String(id));if(!r)return false;records.delete(r.id);for(const g of Object.values(r.lods)){groups.delete(g);g.visible=r.priorVisible.get(g);}if(disposeOwned)r.ownerDispose?.();return true;}
 function show(r,level){r.current=level;for(const [key,g] of Object.entries(r.lods))g.visible=level===key;}
 function pickVariant(r,want){
  const order=want==='high'?['high','medium','low']:want==='medium'?['medium','low','high']:['low','medium','high'];
  return order.find(k=>r.lods[k])??null;
 }
 function viewPoints(views,ego){
  const points=[];
  for(const v of Array.isArray(views)?views:[]){if(!v||v.active===false||(v.kind==='cctv'&&v.active!==true))continue;
   let p=isPoint(v.anchor)?v.anchor:null;
   if(!p&&v.camera?.isCamera){v.camera.getWorldPosition(temp);p={x:temp.x,z:temp.z};}
   if(!isPoint(p))continue;
   // Drone overhead can see farther; optional explicit anchor is the actual
   // orbit/ground target, never a separate simulation position.
   points.push({x:p.x,z:p.z,multiplier:v.kind==='drone'?1.45:1,name:v.kind||'main'});
  }
  if(!points.length&&isPoint(ego))points.push({x:ego.x,z:ego.z,multiplier:1,name:'ego'});
  return points;
 }
 function statsFor(activeViews,budgetExceeded=false){
  const chunks=new Set(),total=new Set(),byLod={high:0,medium:0,low:0},out={registeredGroups:records.size,visibleGroups:0,visibleChunks:0,totalChunks:0,activeViews,meshes:0,instances:0,triangles:0,drawCalls:0,byLod,budgetExceeded,preset:quality};
  for(const r of records.values()){total.add(r.chunk);if(!r.current||!r.lods[r.current]||!effectivelyVisible(r.lods[r.current]))continue;chunks.add(r.chunk);out.visibleGroups++;byLod[r.current]++;addTotals(out,actualLocalStats(r.lods[r.current]));}
  out.visibleChunks=chunks.size;out.totalChunks=total.size;return out;
 }
 function update({views=[],ego=null,preset:requested}={}){
  if(disposed)return stats();
  if(requested!==undefined)quality=qualityName(requested);
  const q=URBAN_STREAM_PRESETS[quality],points=viewPoints(views,ego);
  // No valid view input: fail open rather than unexpectedly hide the city.
  if(!points.length){for(const r of records.values())show(r,r.enabled?pickVariant(r,'high'):null);lastStats=statsFor(0);return stats();}
  const candidate=[],decorativeChunks=new Map();
  for(const r of records.values()){
   const d=Math.min(...points.map(p=>distance(p,r.bounds)/p.multiplier)),near=isPoint(ego)?distance(ego,r.bounds):d;
   r.dist=d;
   if(!r.enabled){show(r,null);continue;}
   const keep=Math.min(near,d)<=q.nearKeep;
   const h=r.current?q.hysteresis:0;
   if(!keep&&d>q.far+h){show(r,null);continue;}
   let want='high';
   if(d>q.high+(r.current==='high'?q.hysteresis:0))want='medium';
   if(d>q.medium+(r.current==='medium'?q.hysteresis:0))want='low';
   // Preserve a visible essential world object within ego's local safety
   // envelope, independently of render camera; far decorative budget is soft.
   if(r.essential&&keep)want=near<=q.high?'high':want;
   const level=pickVariant(r,want),mandatory=r.essential||keep;
   candidate.push({r,level,mandatory,d});
   if(!mandatory)decorativeChunks.set(r.chunk,Math.min(decorativeChunks.get(r.chunk)??Infinity,d));
  }
  const allowed=new Set([...decorativeChunks].sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0])).slice(0,q.decorativeChunks).map(a=>a[0]));
  for(const c of candidate)show(c.r,c.mandatory||allowed.has(c.r.chunk)?c.level:null);
  lastStats=statsFor(points.length,decorativeChunks.size>allowed.size);return stats();
 }
 function stats(){return {...lastStats,byLod:{...lastStats.byLod}};}
 function dispose(){if(disposed)return [];disposed=true;const errors=[];for(const id of [...records.keys()])try{unregister(id,{disposeOwned:true});}catch(error){errors.push({id,error});}lastStats={...lastStats,registeredGroups:0,visibleGroups:0,visibleChunks:0,totalChunks:0,activeViews:0,meshes:0,instances:0,triangles:0,drawCalls:0,byLod:{high:0,medium:0,low:0},budgetExceeded:false};return errors;}
 return{register,refresh,setEnabled,unregister,update,stats,dispose,get size(){return records.size;}};
}
