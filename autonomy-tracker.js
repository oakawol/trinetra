// Fictional simulator LiDAR tracking. IDs and velocities supplied by scanWorld
// are instrumented virtual sensor metadata, NOT real-world recognition/Doppler.
const finite=Number.isFinite,clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const angleDelta=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const PRIORS=Object.freeze({person:[.35,0],cow:[.45,.7],dog:[.25,.35],cone:[.4,0],bike:[.4,.75],auto:[.75,.85],car:[1.05,1.5],truck:[1.4,4.4],obstacle:[.6,0]});
const STATIC=new Set(['cone','building','obstacle']),VRU=new Set(['person','dog','cow']);
const ALLOWED=new Set(Object.keys(PRIORS).concat('building'));
export const TRACKER_LIMITS=Object.freeze({retention:5,usableAge:1.25,maxTracks:220,maxReturns:360,maxSurfacePoints:16,horizon:3,maxHypotheses:3});
function local(ego,wx,wz){const dx=wx-ego.x,dz=wz-ego.z,c=Math.cos(ego.h),s=Math.sin(ego.h);return {x:dx*c-dz*s,z:dx*s+dz*c};}
function world(ego,x,z){const c=Math.cos(ego.h),s=Math.sin(ego.h);return{x:ego.x+x*c+z*s,z:ego.z-x*s+z*c};}
function returnLocal(p,mount){if(finite(p.x)&&finite(p.z))return{x:p.x,z:p.z};if(finite(p.a)&&finite(p.d)&&p.d>=0)return{x:Math.sin(p.a)*p.d,z:Math.cos(p.a)*p.d+mount};return null;}
function groups(ego,returns,mount){
 const out=new Map();
 for(const p of (Array.isArray(returns)?returns:[]).slice(0,TRACKER_LIMITS.maxReturns)){
  if(!p||p.ghost||p.id==null)continue;const l=returnLocal(p,mount);if(!l||Math.hypot(l.x,l.z-mount)>40)continue;
  let g=out.get(p.id);if(!g){g={id:p.id,type:ALLOWED.has(p.type)?p.type:'obstacle',points:[],nearest:null,vels:[]};out.set(p.id,g);}
  const w=world(ego,l.x,l.z),d=Math.hypot(l.x,l.z-mount);
  g.points.push(w);if(!g.nearest||d<g.nearest.d)g.nearest={...w,d};
  if(finite(p.vx)&&finite(p.vz)&&Math.hypot(p.vx,p.vz)<=35)g.vels.push({x:p.vx,z:p.vz});
 }
 return out;
}
const mean=(a,k)=>a.reduce((sum,p)=>sum+p[k],0)/Math.max(1,a.length);
function estimateShape(g,ego,heading,mount=1.49){
 const cx=mean(g.points,'x'),cz=mean(g.points,'z'),sx=Math.sin(heading),sz=Math.cos(heading);
 let minF=Infinity,maxF=-Infinity,minL=Infinity,maxL=-Infinity;
 for(const p of g.points){const dx=p.x-cx,dz=p.z-cz,f=dx*sx+dz*sz,l=dx*sz-dz*sx;minF=Math.min(minF,f);maxF=Math.max(maxF,f);minL=Math.min(minL,l);maxL=Math.max(maxL,l);}
 const surfaceOnly=g.type==='building';const [r0,len0]=PRIORS[g.type]||[.6,0],observedWidth=maxL-minL,observedLength=maxF-minF;
 const r=surfaceOnly?.05:Math.max(r0,observedWidth*.5+.08),len=surfaceOnly?0:Math.max(len0,observedLength*.5-r+.08);
 // Approximate hidden centre behind the observed visible surface. Not a ground
 // truth centre: one-sided scans may never see the far boundary. Inflate
 // uncertainty instead of claiming exact dimensions.
 const origin=world(ego,0,mount),dx=cx-origin.x,dz=cz-origin.z,d=Math.hypot(dx,dz)||1,depth=r+Math.abs((dx*sx+dz*sz)/d)*len;
 const shift=surfaceOnly?0:Math.min(depth*.7,Math.max(.15,depth-observedLength*.25));
 const center={x:cx+dx/d*shift,z:cz+dz/d*shift};
 const surface=g.points.length<=TRACKER_LIMITS.maxSurfacePoints?g.points:g.points.filter((_,i)=>i%Math.ceil(g.points.length/TRACKER_LIMITS.maxSurfacePoints)===0);
 return{center,r,len,observedWidth,observedLength,surfaceOnly,surface,uncertainty:surfaceOnly?.18:clamp(.18+shift*.28+1/Math.sqrt(g.points.length)*.2,.2,1.8)};
}
function headingOf(g,old,vx,vz){
 if(Math.hypot(vx,vz)>.3)return Math.atan2(vx,vz);
 if(old&&finite(old.heading))return old.heading;
 if(g.points.length<3)return 0;
 const cx=mean(g.points,'x'),cz=mean(g.points,'z');let xx=0,zz=0,xz=0;
 for(const p of g.points){const x=p.x-cx,z=p.z-cz;xx+=x*x;zz+=z*z;xz+=x*z;}
 // PCA surface principal axis (orientation is ambiguous when stationary).
 return Math.atan2(2*xz,zz-xx)*.5;
}
export function updateObservedTracks(map,ego,returns,now,dt,{mount=1.49,egoFront=3.8,corridor=1.53,hornRange=10,stillRadius=.5}={}){
 if(!(map instanceof Map)||![ego?.x,ego?.z,ego?.h,now].every(finite))throw Error('Tracker requires finite ego pose, time and Map');
 dt=finite(dt)?clamp(dt,0,.5):.05;
 const grouped=groups(ego,returns,mount);
 for(const e of map.values())e.visible=false;
 for(const [id,g] of grouped){
  let e=map.get(id),old=e;
  if(!e){if(map.size>=TRACKER_LIMITS.maxTracks){const stale=[...map.values()].filter(t=>!grouped.has(t.id)).sort((a,b)=>a.lastSeen-b.lastSeen)[0];if(stale)map.delete(stale.id);else continue;}
   e={id,type:g.type,blockedTime:0,still:0,anchor:null,lastHorn:-99,hornCount:0,clearSince:0,lastSeen:now,svx:0,svz:0,ax:0,az:0};map.set(id,e);}
  const elapsed=old?Math.max(.025,now-old.lastSeen):Math.max(.025,dt),hasDoppler=g.vels.length>0;
  const prevCenter=old?.lastCenterWorld,priorShape=!hasDoppler&&prevCenter?estimateShape(g,ego,old?.heading||0,mount):null;
  let vx=hasDoppler?mean(g.vels,'x'):prevCenter?(priorShape.center.x-prevCenter.x)/elapsed:0,
      vz=hasDoppler?mean(g.vels,'z'):prevCenter?(priorShape.center.z-prevCenter.z)/elapsed:0;
  if(STATIC.has(g.type)){vx=0;vz=0;}
  const scale=Math.max(1,Math.hypot(vx,vz)/(hasDoppler?35:12));vx/=scale;vz/=scale;
  const ovx=e.svx||0,ovz=e.svz||0,alpha=old?1-Math.exp(-elapsed/(hasDoppler?.18:.4)):1;
  e.svx=ovx+(vx-ovx)*alpha;e.svz=ovz+(vz-ovz)*alpha;
  e.ax=old?clamp((e.ax||0)*.65+((e.svx-ovx)/elapsed)*.35,-5,5):0;e.az=old?clamp((e.az||0)*.65+((e.svz-ovz)/elapsed)*.35,-5,5):0;
  const h=headingOf(g,old,e.svx,e.svz);e.heading=old&&finite(old.heading)?old.heading+angleDelta(h,old.heading)*alpha:h;
  const shape=estimateShape(g,ego,e.heading,mount);
  e.lastCenterWorld={...shape.center};e.centerWorld={...shape.center};e.lastNearestWorld={x:g.nearest.x,z:g.nearest.z};
  e.envelope={r:shape.r,len:shape.len,observedWidth:shape.observedWidth,observedLength:shape.observedLength,surfaceOnly:shape.surfaceOnly};
  e.observedSurface=shape.surface;e.baseUncertainty=shape.uncertainty;e.uncertainty=shape.uncertainty;
  e.lastSeen=now;e.age=0;e.visible=true;e.usable=true;e.type=g.type;e.source='virtual-sensor-ID';e.velocitySource=hasDoppler?'instrumented-world-velocity':'temporal-surface-estimate';
  e.headingSource=Math.hypot(e.svx,e.svz)>.3?'observed-velocity':'ambiguous-surface-axis';e.confidence=clamp(g.points.length/6,.2,1);e.returnCount=g.points.length;
  e.speed=Math.hypot(e.svx,e.svz);if(e.speed>.35)e.lastMoving=now;
  e.motionClass=STATIC.has(e.type)?'static':e.type==='person'?'pedestrian':VRU.has(e.type)?'animal':e.speed>.35?'moving':now-(e.lastMoving??-Infinity)<8?'temporarily-stopped':'stationary';
  const l=local(ego,g.nearest.x,g.nearest.z),c=Math.cos(ego.h),s=Math.sin(ego.h);
  e.x=l.x;e.z=l.z;e.wx=g.nearest.x;e.wz=g.nearest.z;e.vl=e.svx*c-e.svz*s;e.vf=e.svx*s+e.svz*c;e.gap=l.z-egoFront;
  e.inCorridor=Math.abs(l.x)<corridor&&l.z>egoFront&&l.z<egoFront+16;
  e.clearing=Math.abs(e.vl)>.3&&l.x*e.vl>0&&Math.abs(l.x)>.4;
  e.encroaching=Math.abs(e.vl)>.35&&l.x*e.vl<0&&Math.abs(l.x)<3.2&&l.z>egoFront&&l.z<egoFront+16;
  if(e.anchor&&Math.hypot(e.wx-e.anchor.x,e.wz-e.anchor.z)<stillRadius)e.still=(e.still||0)+dt;else{e.anchor={x:e.wx,z:e.wz};e.still=0;}
  if(e.inCorridor&&Math.abs(ego.v||0)<.56&&e.gap<hornRange&&e.speed<.2&&!e.clearing){e.blockedTime=(e.blockedTime||0)+dt;e.clearSince=0;}
  else{e.blockedTime=0;e.clearSince=(e.clearSince||0)+dt;if(e.clearSince>10)e.hornCount=0;}
 }
 for(const [id,e] of map){
  e.age=Math.max(0,now-e.lastSeen);if(e.age>TRACKER_LIMITS.retention){map.delete(id);continue;}
  if(e.visible)continue;e.usable=e.age<=TRACKER_LIMITS.usableAge;e.confidence=Math.max(0,(e.confidence||0)*Math.exp(-dt*1.5));e.uncertainty=Math.min(4,(e.baseUncertainty||.5)+e.age*(VRU.has(e.type)?.85:.5));
  e.blockedTime=0;e.still=0;e.clearSince=(e.clearSince||0)+dt;e.clearing=false;e.encroaching=false;
  const p=e.lastNearestWorld||{x:e.wx,z:e.wz},center=e.lastCenterWorld||p,age=Math.min(e.age,TRACKER_LIMITS.usableAge);
  e.centerWorld={x:center.x+(e.svx||0)*age,z:center.z+(e.svz||0)*age};
  const l=local(ego,p.x+(e.svx||0)*Math.min(.8,age),p.z+(e.svz||0)*Math.min(.8,age));
  e.x=l.x;e.z=l.z;e.gap=l.z-egoFront;
  const c=Math.cos(ego.h),s=Math.sin(ego.h);e.vl=e.svx*c-e.svz*s;e.vf=e.svx*s+e.svz*c;
  e.inCorridor=Math.abs(e.x)<corridor&&e.z>egoFront&&e.z<egoFront+16;
 }
 return map;
}
export function observedFocus(map,{egoFront=3.8}={}){
 let focus=null;for(const e of map.values()){
  if(!e.visible||e.z<egoFront-1||e.z>egoFront+20||(Math.abs(e.x)>4&&!e.encroaching))continue;
  const score=e.gap+Math.abs(e.x)*1.5-(STATIC.has(e.type)&&e.gap<5?10:!STATIC.has(e.type)&&e.gap<6?6:0)-(e.inCorridor?4:0);
  if(!focus||score<focus.score)focus={...e,score,ref:e};
 }return focus;
}
function hypotheses(e){
 const out=[{kind:'constant-velocity',ax:0,az:0,vx:e.svx||0,vz:e.svz||0}];
 if(STATIC.has(e.type))return out;
 const speed=e.speed||0,h=e.heading||0;
 if(speed>.35)out.push({kind:'observed-acceleration',ax:clamp(e.ax||0,-2.5,2.5),az:clamp(e.az||0,-2.5,2.5),vx:e.svx,vz:e.svz,brakeCap:true});
 if(VRU.has(e.type))out.push({kind:'lateral-uncertainty',ax:0,az:0,vx:e.svx||0,vz:e.svz||0,extra:.6});
 else if(speed>.35)out.push({kind:'slow-or-stop',ax:-Math.sin(h)*Math.min(3,speed),az:-Math.cos(h)*Math.min(3,speed),vx:e.svx,vz:e.svz,brakeCap:true});
 return out.slice(0,TRACKER_LIMITS.maxHypotheses);
}
function position(e,h,t){
 const speed=Math.hypot(h.vx,h.vz),along=speed>.01?(h.ax*h.vx+h.az*h.vz)/speed:0;
 const tt=h.brakeCap&&along<-.01?Math.min(t,speed/-along):t;
 return{x:e.centerWorld.x+h.vx*tt+h.ax*tt*tt*.5,z:e.centerWorld.z+h.vz*tt+h.az*tt*tt*.5,heading:e.heading||0,
 uncertainty:Math.min(5,(e.uncertainty||.5)+t*(VRU.has(e.type)?.65:.32)+(h.extra||0)*t)};
}
export function predictObservedTracks(map,{horizon=2,step=.25,dynamicOnly=false,maxTracks=32,includeSurfaces=true}={}){
 horizon=clamp(finite(horizon)?horizon:2,.25,TRACKER_LIMITS.horizon);step=clamp(finite(step)?step:.25,.1,.5);
 const selected=[...map.values()].filter(e=>e.usable&&e.centerWorld&&e.envelope&&(!dynamicOnly||!STATIC.has(e.type))).sort((a,b)=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z)||String(a.id).localeCompare(String(b.id))).slice(0,clamp(maxTracks,1,64));
 return selected.map(e=>({id:e.id,type:e.type,age:e.age,source:e.source,hypotheses:hypotheses(e).map(h=>({kind:h.kind,samples:Array.from({length:Math.floor(horizon/step)+1},(_,i)=>{
  const t=i*step,p=position(e,h,t),out={t,...p};
  if(includeSurfaces){const src=e.observedSurface||[],origin=e.lastCenterWorld||e.centerWorld;out.surface=src.filter((_,i)=>i%Math.max(1,Math.ceil(src.length/4))===0).map(q=>({x:q.x+p.x-origin.x,z:q.z+p.z-origin.z}));}return out;
 })}))}));
}
// Exact minimum separation from oriented actor capsule to ego rectangle, in
// actor hypothesis world pose. No hidden actor positions or world collision feed.
function clearance(p,actor,r,len,dimensions){
 const l=local(p,actor.x,actor.z),dx=Math.sin(actor.heading-p.h)*len,dz=Math.cos(actor.heading-p.h)*len;
 const ax=l.x-dx,az=l.z-dz,bx=l.x+dx,bz=l.z+dz,minX=-dimensions.halfWidth,maxX=dimensions.halfWidth,minZ=-dimensions.rear,maxZ=dimensions.front;
 const pd=(x,z)=>Math.hypot(Math.max(minX-x,0,x-maxX),Math.max(minZ-z,0,z-maxZ));
 let result=Math.min(pd(ax,az),pd(bx,bz));if(!len||result===0)return result-r;
 const vx=bx-ax,vz=bz-az,den=vx*vx+vz*vz;let lo=0,hi=1;
 for(const [a,v,min,max] of [[ax,vx,minX,maxX],[az,vz,minZ,maxZ]]){if(Math.abs(v)<1e-9){if(a<min||a>max)hi=-1;}else{const t1=(min-a)/v,t2=(max-a)/v;lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));}}
 if(lo<=hi)return-r;
 for(const x of [minX,maxX])for(const z of [minZ,maxZ]){const t=clamp(((x-ax)*vx+(z-az)*vz)/den,0,1);result=Math.min(result,Math.hypot(x-ax-vx*t,z-az-vz*t));}
 return result-r;
}
export function evaluateTrajectoryRisk(trajectory,map,{egoDimensions={halfWidth:1.13,front:3.8,rear:.8},riskMargin=.4,dynamicOnly=false}={}){
 if(!Array.isArray(trajectory)||trajectory.length===0||trajectory.some(p=>![p.x,p.z,p.h,p.t].every(finite)||p.t<0||p.t>TRACKER_LIMITS.horizon))return{valid:false,ttc:null,minClearance:null,tracks:[]};
 if(![egoDimensions.halfWidth,egoDimensions.front,egoDimensions.rear,riskMargin].every(finite)||egoDimensions.halfWidth<=0||egoDimensions.front<=0||egoDimensions.rear<0||riskMargin<0)return{valid:false,ttc:null,minClearance:null,tracks:[]};
 const ordered=[...trajectory].sort((a,b)=>a.t-b.t),samples=[ordered[0]],records=[];
 for(let i=1;i<ordered.length;i++){const a=ordered[i-1],b=ordered[i],n=Math.max(1,Math.ceil((b.t-a.t)/.2));for(let k=1;k<=n;k++){const f=k/n;samples.push({t:a.t+(b.t-a.t)*f,x:a.x+(b.x-a.x)*f,z:a.z+(b.z-a.z)*f,h:a.h+angleDelta(b.h,a.h)*f});}}
 if(samples.length>100)return{valid:false,ttc:null,minClearance:null,tracks:[]};
 for(const e of map.values()){
  if(!e.usable||!e.centerWorld||!e.envelope||(dynamicOnly&&STATIC.has(e.type)))continue;
  let min=Infinity,ttc=null,at=null,mode=null;
  for(const p of samples)for(const h of hypotheses(e)){
   const actor=position(e,h,p.t);
   let gap=e.envelope.surfaceOnly?Math.min(...(e.observedSurface||[]).map(q=>clearance(p,{...q,heading:0},e.uncertainty||.2,0,egoDimensions))):clearance(p,actor,e.envelope.r+actor.uncertainty,e.envelope.len,egoDimensions);
   if(gap<min){min=gap;at=p.t;mode=h.kind;}if(gap<=riskMargin&&(ttc===null||p.t<ttc))ttc=p.t;
  }
  const first=samples[0],loc=local(first,e.centerWorld.x,e.centerWorld.z),vf=(e.svx||0)*Math.sin(first.h)+(e.svz||0)*Math.cos(first.h);
  records.push({id:e.id,type:e.type,age:e.age,ttc,minClearance:min,at,hypothesis:mode,nearby:Math.hypot(loc.x,loc.z)<12,oncoming:vf<-.5&&loc.z>0,visible:e.visible,uncertainty:e.uncertainty});
 }
 records.sort((a,b)=>(a.ttc??Infinity)-(b.ttc??Infinity)||a.minClearance-b.minClearance||String(a.id).localeCompare(String(b.id)));
 const first=records[0]||null;return{valid:true,ttc:first?.ttc??null,minClearance:records.length?Math.min(...records.map(r=>r.minClearance)):null,mostRisk:first,tracks:records};
}
