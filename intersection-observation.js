// Educational virtual traffic signals. This bridge is not computer vision or real-world driving software.
const finite=Number.isFinite;
export function egoSignalCapsule(s,car){const offset=(car.front-car.rear)/2;return {id:'ego',type:'ego',h:s.h,v:s.v,x:s.x+Math.sin(s.h)*offset,z:s.z+Math.cos(s.h)*offset,r:car.halfWidth,len:(car.front+car.rear)/2-car.halfWidth,speed:Math.abs(s.v||0),frontAxleOffset:car.wheelbase-offset};}
function outgoingFor(j,inEdge,route){
 for(const p of route||[]){if(!finite(p?.x)||!finite(p?.z))continue;const dx=p.x-j.x,dz=p.z-j.z;
  for(const a of j.approaches){if(a.edge===inEdge)continue;const along=dx*a.ux+dz*a.uz,lat=Math.abs(dx*a.uz-dz*a.ux);if(along>=a.stopDistance*.65&&lat<=a.halfWidth)return a.edge;}
 }
 return undefined;
}
export function approachObservation(registry,pose,{front=0,route=pose.route,maxDistance=60}={}){
 if(!pose||![pose.x,pose.z,pose.h].every(finite))return null;
 const sx=Math.sin(pose.h),sz=Math.cos(pose.h);let best=null;
 for(const j of registry||[]){if(!j.signal)continue;
  if(Math.hypot(pose.x-j.x,pose.z-j.z)>maxDistance+25)continue;
  for(const a of j.approaches){const dx=pose.x-j.x,dz=pose.z-j.z;
   const along=dx*a.ux+dz*a.uz,lat=dx*a.uz-dz*a.ux,alignment=-sx*a.ux-sz*a.uz;
   if(alignment<.78||Math.abs(lat)>a.halfWidth+.6||along<a.stopDistance-1.5||along>a.stopDistance+maxDistance)continue;
   const stopDist=along-a.stopDistance,frontDistance=stopDist-front*alignment;
   if(!best||stopDist<best.stopDist)best={nodeId:j.id,inEdge:a.edge,outEdge:outgoingFor(j,a.edge,route),sig:j.signal,axis:a.axis,stopDist,frontDistance,approach:a,junction:j};
  }
 }
 return best;
}
function downstreamClear(controller,observation){const snap=controller.snapshot(observation.nodeId);return !!snap&&Number.isInteger(observation.outEdge)&&snap.demand.some(x=>x.edge===observation.outEdge&&!x.downstreamBlocked);}
export function observeEgoSignal(controller,pose,car,{reserve=true}={}){
 if(!controller)return null;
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
 return {...o,...head,committed:!!entered,admissionHold,admissionReason:reason};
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
 return phase?.phase==='green'&&controller.reserve({nodeId:o.nodeId,inEdge:o.inEdge,outEdge:o.outEdge,actorId:'ego',downstreamClear:downstreamClear(controller,o)}).allowed===true;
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
