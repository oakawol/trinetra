// Sampled ground-truth event detector for a fictional simulation only.
// A count requires verified axle metadata, actual movement across a painted
// stop line, two consecutive red observations, and no committed reservation.
const finite=Number.isFinite;
const validId=a=>a?.id!=null&&String(a.id).length>0;
const vehicle=a=>a&&(a.managedTraffic||a.type==='ego'||['car','auto','bike','truck','bus','van','scooter','rickshaw'].includes(a.type));
function axle(a){
 if(a.frontAxle&&finite(a.frontAxle.x)&&finite(a.frontAxle.z))return {x:a.frontAxle.x,z:a.frontAxle.z};
 if(finite(a.frontAxleOffset)&&a.frontAxleOffset>=0&&finite(a.x)&&finite(a.z)&&finite(a.h))return{x:a.x+Math.sin(a.h)*a.frontAxleOffset,z:a.z+Math.cos(a.h)*a.frontAxleOffset};
 return null;
}
function approachProjection(p,ax){const dx=ax.x-p.stopLine.x,dz=ax.z-p.stopLine.z;return {along:dx*p.ux+dz*p.uz,lateral:dx*p.uz-dz*p.ux};}
function eligible(a){return vehicle(a)&&validId(a)&&finite(a.h)&&!a.parked&&a.category!=='parkedVehicle'&&!a.brokenDown;}
export function createRedLightDetector({maxEvents=120,maxTrack=4000,maxSampleGap=.35}={}){
 maxEvents=Math.max(1,Math.min(500,Math.floor(maxEvents)||120));maxTrack=Math.max(1,Math.min(8000,Math.floor(maxTrack)||4000));
 const events=[],previous=new Map(),byNode=Object.create(null);let latestTime=null,observedSamples=0,unmeasuredSamples=0,total=0;
 function reset(){events.length=0;previous.clear();for(const k of Object.keys(byNode))delete byNode[k];latestTime=null;observedSamples=unmeasuredSamples=total=0;}
 function update({actors=[],registry=[],simTime,getPhase,isCommitted,signalsOn=true}={}){
  if(!finite(simTime)||simTime<0||typeof getPhase!=='function'||typeof isCommitted!=='function')return;
  if(latestTime!==null&&simTime<latestTime){reset();}
  if(simTime===latestTime)return;
  latestTime=simTime;
  if(!signalsOn){previous.clear();return;}
  const next=new Map(),seen=new Set();
  for(const a of actors){
   if(!eligible(a)||seen.has(String(a.id)))continue;
   seen.add(String(a.id));const ax=axle(a);if(!ax){unmeasuredSamples++;continue;}
   observedSamples++;
   const heading={x:Math.sin(a.h),z:Math.cos(a.h)},id=String(a.id);
   for(const j of registry){
    if(!j.signal||Math.hypot(ax.x-j.x,ax.z-j.z)>95)continue;
    for(const p of j.approaches){
     if(!p.stopLine||![p.ux,p.uz,p.halfWidth].every(finite)||!(p.halfWidth>0))continue;
     const {along,lateral}=approachProjection(p,ax),key=id+'|'+j.id+'|'+p.edge,prev=previous.get(key);
     // Inbound lane only. Continue tracking a previously armed vehicle
     // through a short negative interval even if its route phase becomes turn.
     if(lateral>=-.03||lateral< -p.halfWidth-.03||along>Math.min(70,p.detectorLength||70)||along<-12)continue;
     if(-heading.x*p.ux-heading.z*p.uz<.65&&!prev)continue;
     if(a.managedTraffic&&a.phase==='road'&&a.edge!==p.edge&&!prev)continue;
     const outEdge=a.next?.edge??a.outEdge;
     let code,committed;
     try{const ph=getPhase(j.id,p.edge,outEdge,a);code=typeof ph==='string'?ph:ph?.phase;if(outEdge===undefined&&ph?.state==='protected-green'&&String(ph.protectedMovement||'').startsWith(p.edge+':'))continue;committed=isCommitted(j.id,p.edge,a);}catch{continue;}
     // An unknown commitment result is not treated as safe evidence.
     if(!['red','green','amber'].includes(code)||typeof committed!=='boolean')continue;
     let counted=prev?.counted??false,armed=along>0&&(prev?prev.armed||along>.04:along>.04),commitSeen=committed||!!prev?.commitSeen;
     if(prev){
      const dt=simTime-prev.time,travel=Math.hypot(ax.x-prev.x,ax.z-prev.z),v=Math.max(Math.abs(a.speed??a.v??Math.hypot(a.vx||0,a.vz||0)),prev.speed);
      const continuous=dt>0&&dt<=maxSampleGap&&finite(v)&&travel<=Math.min(12,Math.max(.5,v*dt+1.25));
      // Two sampled red phases avoid counting green/amber transitions
      // or first observations already beyond a line.
      if(continuous&&prev.armed&&!counted&&prev.phase==='red'&&code==='red'&&!commitSeen&&prev.along>0&&along<=0&&prev.along-along>.001){
       const ratio=prev.along/(prev.along-along),crossTime=prev.time+dt*ratio;
       const event={actorId:id,nodeId:j.id,inEdge:p.edge,outEdge:outEdge??null,simTime:crossTime,frontAxle:{x:prev.x+(ax.x-prev.x)*ratio,z:prev.z+(ax.z-prev.z)*ratio},phase:'red',source:'sampled verified front axle',simulated:true};
       events.push(event);if(events.length>maxEvents)events.shift();total++;byNode[j.id]=(byNode[j.id]||0)+1;counted=true;armed=false;
      }
      if(!continuous){armed=along>.04;counted=false;commitSeen=committed;}
     }
     // Do not rearm while the front axle is beyond the line.
     if(along<=0)armed=false;
     if(along>4&&prev?.counted&&along>prev.along+.01){counted=false;armed=true;commitSeen=committed;}
     if(next.size<maxTrack)next.set(key,{along,phase:code,committed,commitSeen,counted,armed,time:simTime,x:ax.x,z:ax.z,speed:Math.abs(a.speed??a.v??Math.hypot(a.vx||0,a.vz||0))});
    }
   }
  }
  previous.clear();for(const [k,v] of next)previous.set(k,v);
 }
 return {update,reset,snapshot(){return{total,events:events.map(e=>({...e,frontAxle:{...e.frontAxle}})),byNode:{...byNode},observedSamples,unmeasuredSamples,tracked:previous.size,simulated:true,method:'Consecutive red samples + verified front axle + stop-line intersection; already committed excluded.'};}};
}
