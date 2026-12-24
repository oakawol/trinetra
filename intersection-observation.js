// Educational virtual traffic signals. This bridge is not computer vision or real-world driving software.
const finite=Number.isFinite;
export function egoSignalCapsule(s,car){const offset=(car.front-car.rear)/2;return {id:'ego',type:'ego',h:s.h,v:s.v,x:s.x+Math.sin(s.h)*offset,z:s.z+Math.cos(s.h)*offset,r:car.halfWidth,len:(car.front+car.rear)/2-car.halfWidth,speed:Math.abs(s.v||0),frontAxleOffset:car.wheelbase-offset};}
function outgoingFor(j,inEdge,route){
 for(const p of route||[]){if(!finite(p?.x)||!finite(p?.z))continue;const dx=p.x-j.x,dz=p.z-j.z;
  for(const a of j.approaches){if(a.edge===inEdge)continue;const along=dx*a.ux+dz*a.uz,lat=Math.abs(dx*a.uz-dz*a.ux);if(along>=a.stopDistance*.65&&lat<=a.halfWidth)return a.edge;}
 }
 // Relaxed fallback: lane offset / turn waypoint must not leave exit undefined,
 // an undefined exit used to hold admission forever on a left turn.
 let best=undefined,bestScore=Infinity;
 for(const p of route||[]){if(!finite(p?.x)||!finite(p?.z))continue;const dx=p.x-j.x,dz=p.z-j.z;
  if(Math.hypot(dx,dz)<3)continue;
  for(const a of j.approaches){if(a.edge===inEdge)continue;const along=dx*a.ux+dz*a.uz,lat=Math.abs(dx*a.uz-dz*a.ux);
   if(along>=2&&lat<=a.halfWidth+4){const score=lat+Math.max(0,10-along);if(score<bestScore){bestScore=score;best=a.edge;}}}
 }
 return best;
}
// Ultimate failsafe clock: ego stopped at red >8s real time may proceed.
const egoRedSince=new Map();
function egoFailsafeOpen(o,phase,speed){
 const k=o.nodeId+':'+o.inEdge;
 if(phase==='green'||o.frontDistance<-0.2||o.frontDistance>12||(finite(speed)&&speed>1.2)){egoRedSince.delete(k);return false;}
 if(!egoRedSince.has(k))egoRedSince.set(k,Date.now());
 return Date.now()-egoRedSince.get(k)>=8000;
}
export function approachObservation(registry,pose,{front=0,route=pose.route,maxDistance=60}={}){
 if(!pose||![pose.x,pose.z,pose.h].every(finite))return null;
 const sx=Math.sin(pose.h),sz=Math.cos(pose.h);let best=null;
 for(const j of registry||[]){if(!j.signal)continue;
  if(Math.hypot(pose.x-j.x,pose.z-j.z)>maxDistance+25)continue;
  for(const a of j.approaches){const dx=pose.x-j.x,dz=pose.z-j.z;
   const along=dx*a.ux+dz*a.uz,lat=dx*a.uz-dz*a.ux,alignment=-sx*a.ux-sz*a.uz;
   if(alignment<.45||Math.abs(lat)>a.halfWidth+2.5||along<a.stopDistance-7||along>a.stopDistance+maxDistance)continue;
   const stopDist=along-a.stopDistance,frontDistance=stopDist-front*alignment;
   if(!best||stopDist<best.stopDist)best={nodeId:j.id,inEdge:a.edge,outEdge:outgoingFor(j,a.edge,route),sig:j.signal,axis:a.axis,stopDist,frontDistance,approach:a,junction:j};
  }
 }
 return best;
}
function downstreamClear(controller,observation){if(!Number.isInteger(observation.outEdge))return true;const snap=controller.snapshot(observation.nodeId);return !!snap&&snap.demand.some(x=>x.edge===observation.outEdge&&!x.downstreamBlocked);}
// Committed latch: once ego crosses the stop line it stays committed until
// it is well clear of that junction, even while turning (heading no longer
// matches the entry approach) or when the phase turns red mid-junction.
let egoCommittedLatch=null;
export function observeEgoSignal(controller,pose,car,{reserve=true}={}){
 if(!controller)return null;
 if(egoCommittedLatch){
  const j=controller.registry.find(x=>x.id===egoCommittedLatch.nodeId);
  const clearDist=j?Math.max(...j.approaches.map(a=>a.stopDistance))+12:0;
  if(!j||Math.hypot(pose.x-j.x,pose.z-j.z)>clearDist)egoCommittedLatch=null;
  else{
   const head=controller.phaseForApproach(j.id,egoCommittedLatch.inEdge,egoCommittedLatch.outEdge);
   const a=j.approaches.find(p=>p.edge===egoCommittedLatch.inEdge);
   return {nodeId:j.id,inEdge:egoCommittedLatch.inEdge,outEdge:egoCommittedLatch.outEdge,sig:j.signal,axis:a?.axis,stopDist:-6,frontDistance:-6,approach:a,junction:j,...head,committed:true,admissionHold:false,admissionReason:'committed clearing'};
  }
 }
 const o=approachObservation(controller.registry,pose,{front:car.front});if(!o)return null;
 const head=controller.phaseForApproach(o.nodeId,o.inEdge,o.outEdge);if(!head)return null;
 const snap=controller.snapshot(o.nodeId),movement=o.inEdge+':'+o.outEdge;let own=snap?.reservation?.actorId==='ego'&&snap.reservation.movement===movement,entered=own&&snap.reservation.entered;
 if(own&&!entered&&head.phase!=='green'){controller.cancelReservation?.(o.nodeId,'ego');own=false;}
 // A committed ego can finish its movement; no new amber entries are admitted. The
 // displayed indication remains truthful, and the admission gate is labeled separately.
 let admissionHold=false,reason=null;
 if(!entered&&o.frontDistance<=8&&o.frontDistance>=-.4){
  if(head.phase==='green'){
   const args={nodeId:o.nodeId,inEdge:o.inEdge,outEdge:o.outEdge,actorId:'ego',downstreamClear:downstreamClear(controller,o)};
   const result=reserve?controller.reserve(args):controller.permission(args);
   admissionHold=!result.allowed;reason=result.reason;
  }else if(head.phase==='amber'){admissionHold=true;reason='uncommitted amber';}
 }
 const crossed=o.frontDistance<-0.2;
 // Too close to stop safely on amber (or just turned red at speed): commit
 // and clear instead of braking to a stop on the zebra / mid-junction.
 const speed=Math.abs(pose.v||0);
 const tooCloseToStop=o.frontDistance>=0&&((head.phase==='amber'&&o.frontDistance<Math.max(4,speed*1.4))||(head.phase==='red'&&speed>3&&o.frontDistance<1.8));
 const held=snap?.heldEdge===o.inEdge;if(held)egoRedSince.delete(o.nodeId+':'+o.inEdge);
 const failsafe=!held&&!crossed&&head.phase!=='green'&&egoFailsafeOpen(o,head.phase,pose.v);
 if(head.phase==='green')egoFailsafeOpen(o,'green',pose.v);
 const committed=!!entered||crossed||failsafe||tooCloseToStop;
 if(committed&&(crossed||entered))egoCommittedLatch={nodeId:o.nodeId,inEdge:o.inEdge,outEdge:o.outEdge};
 return {...o,...head,held,committed,admissionHold:committed?false:admissionHold,admissionReason:failsafe?'failsafe 8s':tooCloseToStop?'committed clearing':reason};
}
export function egoMayCrossStopLine(controller,pose,next,car){
 if(!controller)return true;
 const o=approachObservation(controller.registry,pose,{front:car.front});if(!o||o.frontDistance<-.12||o.frontDistance>1.5)return true; // already inside, or far from bar
 const a=o.approach,j=o.junction,ns=Math.sin(next.h),nz=Math.cos(next.h);
 const nextFront=(next.x-j.x)*a.ux+(next.z-j.z)*a.uz-a.stopDistance+car.front*(ns*a.ux+nz*a.uz);
 if(nextFront>.1)return true;
 const snap=controller.snapshot(o.nodeId),movement=o.inEdge+':'+o.outEdge;
 if(snap?.reservation?.actorId==='ego'&&snap.reservation.movement===movement&&snap.reservation.entered)return true;
 // A conservative simulation-only last-step veto; no invisible phase is presented as an observed lamp.
 const phase=controller.phaseForApproach(o.nodeId,o.inEdge,o.outEdge);
 if(phase?.phase==='green'){egoFailsafeOpen(o,'green',pose.v);controller.reserve({nodeId:o.nodeId,inEdge:o.inEdge,outEdge:o.outEdge,actorId:'ego',downstreamClear:downstreamClear(controller,o)});return true;}
 if(snap?.heldEdge===o.inEdge){egoRedSince.delete(o.nodeId+':'+o.inEdge);return false;}
 return egoFailsafeOpen(o,phase?.phase,pose.v);
}
export function signalForHeading(controller,sig,pose){
 const j=controller?.registry.find(j=>j.signal?.id===sig.id);if(!j)return null;
 const sx=Math.sin(pose.h),sz=Math.cos(pose.h);
 const a=j.approaches.slice().sort((a,b)=>(-b.ux*sx-b.uz*sz)-(-a.ux*sx-a.uz*sz))[0];
 return a?controller.phaseForApproach(j.id,a.edge,outgoingFor(j,a.edge,pose.route)):null;
}
// Scripted scenario vehicles with route intent share the same virtual gate.
// Non-navigation obstacle scripts intentionally remain external hazards.
export function observeScriptedSignal(controller,actor,heading,route){
 if(!controller||actor?.id==null)return null;
 const o=approachObservation(controller.registry,{...actor,h:heading,route},{front:(actor.r||0)+(actor.len||0),route});
 if(!o)return null;
 const ph=controller.phaseForApproach(o.nodeId,o.inEdge,o.outEdge),r=controller.reservationFor(o.nodeId);
 const same=r?.actorId===String(actor.id)&&r.movement===o.inEdge+':'+o.outEdge;
 if(same&&r.entered)return {...o,phase:ph?.phase,allowed:true};
 if(same&&ph?.phase!=='green')controller.cancelReservation(o.nodeId,actor.id);
 const allowed=ph?.phase==='green'&&(o.frontDistance>6||controller.reserve({nodeId:o.nodeId,inEdge:o.inEdge,outEdge:o.outEdge,actorId:actor.id,downstreamClear:downstreamClear(controller,o)}).allowed===true);
 return {...o,phase:ph?.phase??'red',allowed};
}
