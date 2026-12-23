// Finite roadside service controller for the civilian TRINETRA toy city.
// The traffic manager owns movement, collisions, and the spatial hash.
// This module only offers checked graph-relative poses and speed/boundary caps.
const finite=Number.isFinite;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const INF=Infinity;
const STOP_POLICY=Object.freeze({
 auto:{dwell:[4,7],chance:.38,margin:.3,pullSpeed:2.2},
 bus:{dwell:[7,12],chance:.72,margin:.45,pullSpeed:2.0},
 delivery:{dwell:[5,9],chance:.28,margin:.35,pullSpeed:2.0}
});
const hash01=value=>{let h=2166136261;for(const c of String(value)){h=Math.imul(h^c.charCodeAt(0),16777619);}return(h>>>0)/4294967296;};
const eligible=a=>a?.variant==='bus'||a?.variant==='school-bus'?'bus':
 a?.type==='auto'||['auto','e-rickshaw'].includes(a?.variant)?'auto':
 ['van','delivery','delivery-van','mini-truck','delivery-truck'].includes(a?.variant)?'delivery':null;
const footprint=a=>a&&finite(a.r)&&a.r>0&&finite(a.len)&&a.len>=0;
const validTrack=a=>footprint(a)&&finite(a.progress)&&finite(a.x)&&finite(a.z)&&finite(a.h)&&
 a.track&&finite(a.track.start)&&finite(a.track.end)&&finite(a.track.offset)&&finite(a.track.h)&&
 finite(a.track.ux)&&finite(a.track.uz)&&typeof a.track.at==='function';

export function buildRoadsideStops(graph,{breakers=[]}={}){
 const stops=[];
 for(const [edge,e] of (graph?.edges||[]).entries()){
  const a=graph.nodes?.[e.a],b=graph.nodes?.[e.b];if(!a||!b)continue;
  const length=Math.hypot(b.x-a.x,b.z-a.z);
  if(length<80||!finite(e.halfWidth)||e.halfWidth<5.5||e.district==='Central Chowk')continue;
  // Wide arterials have bus stops; markets and cross streets have auto
  // pickup points. Deliveries use distinct bays, away from intersections.
  const kinds=e.lanes>=4?['delivery','bus','auto']:e.district==='Bazaar'?['auto','delivery']:
    e.district==='Ring Road'?['delivery']:['auto','delivery'];
  const fractions=kinds.length===3?[.28,.50,.72]:kinds.length===2?[.33,.67]:[.50];
  for(const dir of [-1,1]){
   const from=dir===1?a:b,to=dir===1?b:a,ux=(to.x-from.x)/length,uz=(to.z-from.z)/length;
   for(let i=0;i<kinds.length;i++){
    const kind=kinds[i];let progress=length*fractions[i],x=from.x+ux*progress,z=from.z+uz*progress;
    if(progress<25||length-progress<25)continue;
    // No service at a speed breaker; shift toward the closest safe midpoint.
    if(breakers.some(p=>Math.hypot(p.x-x,p.z-z)<12)){
      const alternatives=[progress-15,progress+15].filter(q=>q>=25&&length-q>=25&&
       !breakers.some(p=>Math.hypot(p.x-(from.x+ux*q),p.z-(from.z+uz*q))<12));
      if(!alternatives.length)continue;
      progress=alternatives[0];x=from.x+ux*progress;z=from.z+uz*progress;
    }
    if(stops.some(p=>p.edge===edge&&p.dir===dir&&Math.abs(p.progress-progress)<23))continue;
    const label=(kind==='bus'?'Bus stop':kind==='auto'?'Auto pickup':'Delivery bay')+' · '+(e.district||'Local Street');
    stops.push(Object.freeze({id:`${edge}:${dir}:${kind}`,edge,dir,kind,label,progress,x,z,curbX:x+uz*(e.halfWidth-.5),curbZ:z-ux*(e.halfWidth-.5),halfWidth:e.halfWidth,length}));
   }
  }
 }
 return Object.freeze(stops);
}

const smooth=t=>t*t*(3-2*t);
function segment(start,end,from,to){return{start,end,from,to};}
function atSegment(a,seg,s){
 const t=clamp((s-seg.start)/(seg.end-seg.start||1),0,1),base=a.track.at(s);
 const offset=seg.from+(seg.to-seg.from)*smooth(t);
 const derivative=(seg.to-seg.from)*6*t*(1-t)/(seg.end-seg.start||1);
 // Heading follows the actual continuous route tangent rather than
 // sliding a vehicle sideways with its body still pointing straight.
 const ux=a.track.ux,uz=a.track.uz;
 const x=base.x+uz*(offset-a.track.offset),z=base.z-ux*(offset-a.track.offset);
 return{x,z,h:Math.atan2(ux+uz*derivative,uz-ux*derivative),offset};
}
function actualOffset(a){
 const p=a.track.at(a.progress);
 return a.track.offset+(a.x-p.x)*a.track.uz-(a.z-p.z)*a.track.ux;
}
function poseContained(a,pose,progress,stop){
 const yaw=pose.h-a.track.h;
 const cross=a.r+a.len*Math.abs(Math.sin(yaw)),long=a.r+a.len*Math.abs(Math.cos(yaw));
 return finite(pose.offset)&&pose.offset-cross>=.05&&pose.offset+cross<=stop.halfWidth-.18&&
    progress-long>=a.track.start-.001&&progress+long<=a.track.end+.001;
}
function shapePath(a,seg,stop){
 if(!seg||seg.end-seg.start<1)return false;
 for(let i=0;i<=Math.ceil((seg.end-seg.start)/.75);i++){
  const s=seg.start+(seg.end-seg.start)*i/Math.ceil((seg.end-seg.start)/.75);
  if(!poseContained(a,atSegment(a,seg,s),s,stop))return false;
 }
 return true;
}
function nearbyGap(a,seg,stop,query,canOccupy){
 if(typeof query!=='function'||typeof canOccupy!=='function'||!shapePath(a,seg,stop))return false;
 const mid=atSegment(a,seg,(seg.start+seg.end)/2);
 const neighbors=query(mid.x,mid.z,26+a.r+a.len);
 if(!Array.isArray(neighbors))return false;
 const sh=Math.sin(a.track.h),ch=Math.cos(a.track.h),ownLong=a.r+a.len;
 const reaction=clamp(a.driver?.reactionTime||.7,.2,2),gap=clamp(a.driver?.gapAcceptance||1.4,.4,4);
 // Reserve an actual gap in the target lane before a sideways maneuver.
 // Do not assume a currently adjacent/closing rear actor will pass exactly
 // when our projected arc says it should.
 const base=a.track.at(seg.start),target={x:base.x+a.track.uz*(seg.to-a.track.offset),z:base.z-a.track.ux*(seg.to-a.track.offset)};
 for(const b of neighbors){
   if(b===a||(a.id!=null&&b?.id===a.id))continue;
   if(!b||!finite(b.x)||!finite(b.z)||!finite(b.r)||b.r<=0||
      (b.len!=null&&(!finite(b.len)||b.len<0))||(b.h!=null&&!finite(b.h))||
      (b.vx!=null&&!finite(b.vx))||(b.vz!=null&&!finite(b.vz)))return false;
   const bh=(b.h||0)-a.track.h,bl=b.r+(b.len||0)*Math.abs(Math.sin(bh)),bf=b.r+(b.len||0)*Math.abs(Math.cos(bh));
   const dx=b.x-target.x,dz=b.z-target.z,f=dx*sh+dz*ch,l=Math.abs(dx*ch-dz*sh),speed=(b.vx||0)*sh+(b.vz||0)*ch;
   if(l<a.r+bl+.4&&Math.abs(f)<ownLong+bf+gap+Math.max(0,f<0?speed:STOP_POLICY[stop.kind].pullSpeed-speed)*reaction)return false;
 }
 // Check not just the final curb/merge position, but sampled intermediate
 // path poses using the manager's real overlap and ego collision predicate.
 const samples=Math.max(4,Math.ceil((seg.end-seg.start)/2));
 for(let i=0;i<=samples;i++){
  const progress=seg.start+(seg.end-seg.start)*i/samples,p=atSegment(a,seg,progress);
  if(!canOccupy({...a,x:p.x,z:p.z,h:p.h}))return false;
  const t=Math.min(3,(progress-seg.start)/Math.max(1,STOP_POLICY[stop.kind].pullSpeed));
  for(const b of neighbors){
   if(b===a||(a.id!=null&&b?.id===a.id))continue;
   if(!b||!finite(b.x)||!finite(b.z)||!finite(b.r)||b.r<=0||
      (b.len!=null&&(!finite(b.len)||b.len<0))||(b.h!=null&&!finite(b.h))||
      (b.vx!=null&&!finite(b.vx))||(b.vz!=null&&!finite(b.vz)))return false;
   const bh=(b.h||0)-a.track.h,bl=b.r+(b.len||0)*Math.abs(Math.sin(bh)),bf=b.r+(b.len||0)*Math.abs(Math.cos(bh));
   // Use observed velocity; no hidden passenger or actor state.
   const vx=b.vx||0,vz=b.vz||0;
   const dx=b.x+vx*t-p.x,dz=b.z+vz*t-p.z,f=dx*sh+dz*ch,l=Math.abs(dx*ch-dz*sh);
   const projectedSpeed=vx*sh+vz*ch,closing=f<0?Math.max(0,projectedSpeed):Math.max(0,STOP_POLICY[stop.kind].pullSpeed-projectedSpeed);
   const ownSide=a.r+a.len*Math.abs(Math.sin(p.h-a.track.h));
   // Only physically intersecting/adjacent swept lanes need a gap;
   // unrelated traffic on parallel or opposing lanes does not block service.
   if(l<ownSide+bl+.35&&Math.abs(f)<ownLong+bf+gap+closing*reaction)return false;
  }
 }
 return true;
}

const idle=Object.freeze({active:false,speedCap:INF,boundary:INF,state:null,indicator:null});
const cap=(state,speedCap,boundary,indicator=null)=>({active:true,speedCap,boundary,state,indicator});

export function createRoadsideService({graph,breakers=[],serviceChance=null,maxStops=12}={}){
 const stops=buildRoadsideStops(graph,{breakers}),byRoute=new Map(),reservations=new Map(),active=new Map(),history=new Map();
 for(const s of stops){const k=`${s.edge}:${s.dir}`;if(!byRoute.has(k))byRoute.set(k,[]);byRoute.get(k).push(s);}
 function clear(a,now=0,cooldown=30){
  const s=active.get(a);
  if(s&&reservations.get(s.stop.id)===a)reservations.delete(s.stop.id);
  active.delete(a);if(a)a.roadside=null;
  if(a){const previous=history.get(a)||{};history.set(a,{...previous,retryAt:now+cooldown,lastKey:s?.key??previous.lastKey});}
 }
 function reset(){for(const a of active.keys())a.roadside=null;active.clear();reservations.clear();history.clear();}
 function remove(a){clear(a);history.delete(a);}
 function setPhase(a,s,phase,now){
  s.phase=phase;s.phaseAt=now;s.lastMoveAt=now;
  // The renderer/diagnostics can report real active state, not guessed
  // boarding. No passengers are created or removed here.
  a.roadside={state:phase,kind:s.stop.kind,stopId:s.stop.id,label:s.stop.label};
 }
 function beginMerge(a,s,now){
  const from=actualOffset(a),distance=Math.max(10,2*(a.r+a.len)+5);
  const end=Math.min(a.track.end-(a.r+a.len)-.8,a.progress+distance);
  s.path=segment(a.progress,end,from,a.track.offset);s.retryGapAt=now;
  setPhase(a,s,'merge_wait',now);
 }
 function available(a,{now,query,canOccupy}){
  if(active.size>=Math.max(0,maxStops)||!validTrack(a)||a.phase!=='road'||a.change||a.reservedNode!=null)return null;
  const kind=eligible(a);if(!kind)return null;
  const edge=graph.edges[a.edge],lanes=Math.max(1,Math.floor((edge?.lanes||2)/2));
  if(a.lane!==lanes-1)return null; // never cross another lane to stop
  const policy=STOP_POLICY[kind],past=history.get(a);
  if(past&&now<past.retryAt)return null;
  if(Math.abs(actualOffset(a)-a.track.offset)>.25)return null;
  for(const stop of byRoute.get(`${a.edge}:${a.dir}`)||[]){
   if(stop.kind!==kind||reservations.has(stop.id))continue;
   const key=stop.id+':'+(a.journey?.completed||0);
   if(past?.lastKey===key)continue;
   if(hash01(a.id+':'+key)>clamp(serviceChance??policy.chance,0,1))continue;
   const offset=stop.halfWidth-a.r-policy.margin,extent=a.r+a.len;
   if(offset<a.track.offset+.18)continue;
   const pullDistance=Math.max(11,2*extent+4),mergeDistance=Math.max(10,2*extent+5);
   const pullStart=stop.progress-pullDistance;
   if(stop.progress+mergeDistance+extent+.8>a.track.end||pullStart-extent<a.track.start)continue;
   const ahead=pullStart-a.progress;
   if(ahead<Math.max(0,(a.speed||0)**2/(2*Math.max(.5,a.driver?.brake||2))*.45)||ahead>32)continue;
   const path=segment(pullStart,stop.progress,a.track.offset,offset);
   if(!nearbyGap(a,path,stop,query,canOccupy))continue;
   const dwell=policy.dwell[0]+(policy.dwell[1]-policy.dwell[0])*hash01(a.id+':dwell:'+key);
   return{stop,key,offset,path,pullStart,dwell,lastProgress:a.progress};
  }
  return null;
 }
 function plan(a,{dt=.05,now=0,query,canOccupy}={}){
  if(!finite(now)||!finite(dt)||dt<0)return idle;
  let s=active.get(a);
  if(!s){
   s=available(a,{now,query,canOccupy});if(!s)return idle;
   active.set(a,s);reservations.set(s.stop.id,a);setPhase(a,s,'approach',now);
  }
  s.now=now;
  if(!validTrack(a)||a.edge!==s.stop.edge||a.dir!==s.stop.dir||a.phase!=='road'){
    // Manager must retain the active path until accepted merge completion.
    // Invalid state cannot propose an arbitrary lateral pose.
    if(s.phase==='approach'){clear(a,now);return idle;}
    return cap('merge_wait',0,0,'right');
  }
  const policy=STOP_POLICY[s.stop.kind];
  if(s.phase==='approach'){
   if(a.progress>=s.pullStart-.035){
    s.path=segment(a.progress,s.stop.progress,actualOffset(a),s.offset);
    if(!nearbyGap(a,s.path,s.stop,query,canOccupy)){clear(a,now,20);return idle;}
    setPhase(a,s,'pulling',now);
   }else{
    // Cancel an invalid bay before any sideways motion. No teleport.
    if(now-s.phaseAt>25){clear(a,now,20);return idle;}
    const dist=Math.max(0,s.pullStart-a.progress);
    return cap('approach',Math.min(4,Math.sqrt(2*Math.max(.5,a.driver?.brake||2)*dist)+.05),dist,'left');
   }
  }
  if(s.phase==='pulling'){
   if(now-s.lastMoveAt>6){beginMerge(a,s,now);}
   else return cap('pulling',Math.min(policy.pullSpeed,Math.sqrt(2*Math.max(.5,a.driver?.brake||2)*Math.max(0,s.stop.progress-a.progress))+.05),Math.max(0,s.stop.progress-a.progress),'left');
  }
  if(s.phase==='dwell'){
   if(now-s.phaseAt<s.dwell)return cap('dwell',0,0,null);
   beginMerge(a,s,now);
  }
  if(s.phase==='merge_wait'){
   if(now>=(s.retryGapAt??now)){
    if(nearbyGap(a,s.path,s.stop,query,canOccupy)){setPhase(a,s,'merging',now);}
    else{s.retryGapAt=now+.5;return cap('merge_wait',0,0,'right');}
   }else return cap('merge_wait',0,0,'right');
  }
  if(s.phase==='merging'){
   // Gap is checked again before the first accepted merge movement,
   // and the manager checks every candidate as traffic evolves.
   if(a.progress<=s.path.start+.001&&!nearbyGap(a,s.path,s.stop,query,canOccupy)){
    s.retryGapAt=now+.5;setPhase(a,s,'merge_wait',now);return cap('merge_wait',0,0,'right');
   }
   if(now-s.lastMoveAt>2){beginMerge(a,s,now);return cap('merge_wait',0,0,'right');}
   return cap('merging',policy.pullSpeed,Math.max(0,s.path.end-a.progress),'right');
  }
  return idle;
 }
 function candidate(a,nextProgress){
  const s=active.get(a);if(!s||s.phase==='approach'||!validTrack(a))return null;
  if(s.phase==='dwell'||s.phase==='merge_wait')return{x:a.x,z:a.z,h:a.h};
  if(!finite(nextProgress))return{x:a.x,z:a.z,h:a.h,valid:false};
  const progress=clamp(nextProgress,s.path.start,s.path.end),p=atSegment(a,s.path,progress);
  if(!poseContained(a,p,progress,s.stop))return{x:a.x,z:a.z,h:a.h,valid:false};
  return{x:p.x,z:p.z,h:p.h};
 }
 function onMove(a,nextProgress){
  const s=active.get(a);if(!s||!finite(nextProgress)||!validTrack(a))return;
  if(nextProgress>s.lastProgress+1e-5){s.lastProgress=nextProgress;s.lastMoveAt=s.now;}
  if(s.phase==='pulling'&&nextProgress>=s.stop.progress-.001)setPhase(a,s,'dwell',s.now);
  if(s.phase==='merging'&&nextProgress>=s.path.end-.001)clear(a,s.now,40);
 }
 return {stops,plan,candidate,onMove,reset,remove,getStats(){return{active:active.size,reservations:reservations.size,byPhase:[...active.values()].reduce((m,s)=>(m[s.phase]=(m[s.phase]||0)+1,m),{})};}};
}
