// Conservative, fictional NPC-only filtering evaluator. No physical control.
// Coordinate convention: track's +offset is left of its forward direction.
const finite=Number.isFinite;
const reject=reason=>({allowed:false,reason});
const eligible=a=>a?.managedTraffic===true&&a.type==='bike'&&['motorcycle','scooter'].includes(a.variant);
const validCapsule=a=>a&&[a.x,a.z,a.h,a.r,a.len].every(finite)&&a.r>0&&a.len>=0;
const PAD=.65,EDGE=.45,MAX_SPEED=2.5,MIN_AHEAD=22,QUERY=26;
export const FILTER_LIMITS=Object.freeze({padding:PAD,edgeMargin:EDGE,maxSpeed:MAX_SPEED,queryRadius:QUERY,cooldown:10});
function context({actor:a,neighbors,edge,now,stopDistance=Infinity,crossingDistance,queryRadius=0,lastFilterAt=-Infinity},starting){
 if(!eligible(a))return reject('not eligible');
 if(!validCapsule(a)||!a.track||![a.track.offset,a.track.ux,a.track.uz,a.progress,a.track.start,a.track.end,a.speed,now].every(finite)||!validCapsule({...a.track.a,h:0,r:1,len:0}))return reject('bad geometry');
 if(a.phase!=='road'||a.change||a.reservedNode!==null)return reject('junction or lane change');
 if(!edge||!finite(edge.halfWidth)||!Number.isInteger(edge.lanes)||edge.lanes<2||edge.lanes%2!==0||edge.district==='Central Chowk')return reject('unsupported road');
 if(!Array.isArray(neighbors)||queryRadius<QUERY||!finite(crossingDistance)||crossingDistance<MIN_AHEAD)return reject('unknown or nearby crossing');
 if((!finite(stopDistance)&&stopDistance!==Infinity)||stopDistance<MIN_AHEAD||a.progress-a.track.start<MIN_AHEAD||a.track.end-a.progress<MIN_AHEAD)return reject('near junction');
 if(starting&&(now-lastFilterAt<FILTER_LIMITS.cooldown||a.speed>MAX_SPEED+.1))return reject('cooldown or fast');
 const {ux,uz}=a.track;if(Math.abs(Math.hypot(ux,uz)-1)>.01)return reject('bad direction');
 const current=(a.x-a.track.a.x)*uz-(a.z-a.track.a.z)*ux;
 const width=edge.halfWidth/(edge.lanes/2),lane=a.lane;
 if(!Number.isInteger(lane)||lane<0||lane>=edge.lanes/2)return reject('bad lane');
 const lo=lane*width+EDGE,hi=(lane+1)*width-EDGE,extent=a.r+a.len;
 if(current-a.r<lo-1e-6||current+a.r>hi+1e-6)return reject('outside lane');
 const observations=[];
 for(const b of neighbors){
  if(b===a||b.id===a.id)continue;
  if(!validCapsule(b))return reject('unknown nearby footprint');
  const dx=b.x-a.x,dz=b.z-a.z,f=dx*ux+dz*uz,l=current+dx*uz-dz*ux;
  const bh=b.h-Math.atan2(ux,uz),front=b.r+Math.abs(Math.cos(bh))*b.len,side=b.r+Math.abs(Math.sin(bh))*b.len;
  const speed=finite(b.vx)&&finite(b.vz)?b.vx*ux+b.vz*uz:finite(b.speed)?b.speed*Math.cos(bh):0;
  const same=b.phase==='road'&&b.edge===a.edge&&b.dir===a.dir;
  observations.push({b,f,l,front,side,speed,same});
 }
 return {allowed:true,a,current,lo,hi,extent,observations};
}
const intersects=(lo,hi,l,w)=>hi>l-w&&lo<l+w;
// Conservative rectangular sweep of the complete capsule plus margin. Longitudinal
// envelope includes close approaching traffic; no side corridor through oncoming or
// crossing traffic, pedestrian, or unknown object. Stationary lead is allowed only
// when separated from lateral shifting by sufficient longitudinal distance.
function clear(c,target,travel,shift,ignoreLead=null){
 const lo=Math.min(c.current,target)-c.a.r-PAD,hi=Math.max(c.current,target)+c.a.r+PAD;
 for(const o of c.observations){
  if(!intersects(lo,hi,o.l,o.side))continue;
  const rear=o.f-o.front,front=o.f+o.front;
  const predictive=Math.max(0,-o.speed)*shift;
  if(o===ignoreLead&&rear>c.extent+travel+PAD)continue;
  if(rear-predictive<=c.extent+travel+PAD&&front+Math.max(0,o.speed)*shift>=-c.extent-PAD)return false;
 }
 return true;
}
function corridor(c,target,duration,ignoreLead=null){
 const lo=target-c.a.r-PAD,hi=target+c.a.r+PAD;
 if(target-c.a.r<c.lo||target+c.a.r>c.hi)return false;
 for(const o of c.observations){
  if(!intersects(lo,hi,o.l,o.side))continue;
  if(o===ignoreLead)return false;
  const frontGap=o.f-o.front-c.extent,rearGap=-o.f-o.front-c.extent;
  if(o.f>=0&&frontGap<Math.max(4,(MAX_SPEED-Math.min(0,o.speed))*duration+2))return false;
  if(o.f<0&&rearGap<Math.max(4,Math.max(0,o.speed)*duration+2))return false;
 }
 return true;
}
export function assessMotorcycleFilter(input){
 const c=context(input,true);if(!c.allowed)return c;
 const {a,current,lo,hi,extent,observations}=c;
 const lead=observations.filter(o=>o.same&&o.f>0&&o.speed<=1.2&&o.speed>=-.1&&Math.abs(o.l-current)<=o.side+a.r+.3).sort((x,y)=>x.f-y.f)[0];
 if(!lead||lead.f-extent-lead.front>13)return reject('no slow nearby queue');
 // Prefer left, but never leave the current lane, road, or enter another direction.
 for(const targetOffset of [lead.l+lead.side+a.r+PAD,lead.l-lead.side-a.r-PAD]){
  const shift=Math.abs(current-targetOffset),duration=Math.max(2,shift/.65);
  if(shift<.35||shift>2.6||targetOffset-a.r<lo||targetOffset+a.r>hi)continue;
  const passSpeed=Math.min(MAX_SPEED,Math.max(.8,2.5-shift*.35)),travel=passSpeed*duration;
  if(lead.f-lead.front-extent<travel+PAD)continue;
  // Bound total travel until fully ahead + return; no starting a pass that
  // cannot finish before a known crossing/junction even at this slow speed.
  const relative=passSpeed-Math.max(0,lead.speed);
  if(relative<.5)continue;
  const totalTravel=(lead.f+lead.front+extent+PAD+2)*passSpeed/relative+travel;
  const runway=Math.min(a.track.end-a.progress,input.crossingDistance,input.stopDistance??Infinity);
  if(totalTravel+MIN_AHEAD>runway)continue;
  if(!clear(c,targetOffset,travel,duration,lead)||!corridor(c,targetOffset,duration,lead))continue;
  return{allowed:true,reason:'clear bounded same-lane corridor',targetOffset,duration,passSpeed,leadId:lead.b.id};
 }
 return reject('no safe lateral corridor');
}
// Reassess each step before maintaining the corridor. Do not force movement if a
// hazard appears; retain safe stopped pose and wait until a return corridor clears.
export function assessFilterContinuation(input,targetOffset){
 const c=context(input,false);if(!c.allowed)return c;
 if(!finite(targetOffset)||Math.abs(c.current-targetOffset)>2.6)return reject('invalid offset');
 if(!corridor(c,targetOffset,1))return reject('corridor no longer clear');
 return {allowed:true,targetOffset,passSpeed:MAX_SPEED};
}
export function assessFilterReturn(input){
 const c=context(input,false);if(!c.allowed)return c;
 const targetOffset=(c.a.lane+.5)*input.edge.halfWidth/(input.edge.lanes/2),shift=Math.abs(c.current-targetOffset),duration=Math.max(2,shift/.65);
 if(!clear(c,targetOffset,MAX_SPEED*duration,duration)||!corridor(c,targetOffset,duration))return reject('unsafe return');
 return{allowed:true,targetOffset,duration,passSpeed:MAX_SPEED};
}
