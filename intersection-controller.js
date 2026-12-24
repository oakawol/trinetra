// Fictional TRINETRA traffic simulation only. Not certified or connected to real infrastructure.
const finite=Number.isFinite,clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),EPS=1e-6;
const key=(i,o)=>i+':'+o;
export const DEFAULT_INTERSECTION_TIMING=Object.freeze({minGreen:10,maxGreen:30,amber:3,allRed:2,walk:7,maxWait:120,requestTTL:50});
function roadUnit(node,other){const x=other.x-node.x,z=other.z-node.z,d=Math.hypot(x,z);if(!d)throw Error('Zero-length approach');return{x:x/d,z:z/d};}
export function buildIntersectionRegistry(graph,signals,crossings=[]){
 if(!Array.isArray(graph?.nodes)||!Array.isArray(graph?.edges)||!graph.adj)throw Error('Intersection registry requires road graph');
 return graph.nodes.filter(n=>graph.adj[n.id]?.length>=2).map(node=>{
  const signal=signals.find(s=>Math.hypot(s.x-node.x,s.z-node.z)<.2)||null;
  const cs=crossings.filter(c=>c.node===node.id);
  const approaches=graph.adj[node.id].map(({edge,to})=>{
   const e=graph.edges[edge],u=roadUnit(node,graph.nodes[to]),lanes=Math.max(1,Math.floor(e.lanes/2)),width=e.halfWidth/lanes;
   const crossing=cs.find(c=>c.edgeId===edge);
   const stop=crossing?Math.hypot(crossing.x-node.x,crossing.z-node.z)+2.4:Math.max(4,e.halfWidth);
   return {edge,to,axis:Math.abs(u.x)>Math.abs(u.z)?'ew':'ns',ux:u.x,uz:u.z,lanes,width,halfWidth:e.halfWidth,stopDistance:stop,
    stopLine:{x:node.x+u.x*stop,z:node.z+u.z*stop},speed:e.speed,detectorLength:Math.min(70,e.length-stop),crossingId:crossing?.id??null};
  }).sort((a,b)=>a.edge-b.edge);
  const movements=[];
  for(const incoming of approaches)for(const outgoing of approaches){
   if(incoming.edge===outgoing.edge)continue; // U-turn not fabricated without a verified facility
   const dot=incoming.ux*outgoing.ux+incoming.uz*outgoing.uz,cross=(-incoming.ux)*outgoing.uz-(-incoming.uz)*outgoing.ux;
   const turn=dot<-.9?'straight':cross>0?'right':'left';
   const paths=[];
   for(let lane=0;lane<incoming.lanes;lane++){
    const outLane=Math.min(lane,outgoing.lanes-1),a=(lane+.5)*incoming.width,b=(outLane+.5)*outgoing.width;
    const p={x:incoming.stopLine.x-incoming.uz*a,z:incoming.stopLine.z+incoming.ux*a};
    const q={x:node.x+outgoing.ux*outgoing.stopDistance+outgoing.uz*b,z:node.z+outgoing.uz*outgoing.stopDistance-outgoing.ux*b};
    const c={x:p.x-incoming.ux*incoming.stopDistance*.8,z:p.z-incoming.uz*incoming.stopDistance*.8};
    const d={x:q.x-outgoing.ux*outgoing.stopDistance*.8,z:q.z-outgoing.uz*outgoing.stopDistance*.8};
    paths.push({incomingLane:lane,outgoingLane:outLane,points:Array.from({length:17},(_,i)=>{const t=i/16,k=1-t;return{x:k**3*p.x+3*k*k*t*c.x+3*k*t*t*d.x+t**3*q.x,z:k**3*p.z+3*k*k*t*c.z+3*k*t*t*d.z+t**3*q.z};})});
   }
   movements.push({id:key(incoming.edge,outgoing.edge),inEdge:incoming.edge,outEdge:outgoing.edge,turn,paths});
  }
  // Reserve the entire intersection for each admitted movement. Conservative
  // superset of swept-trajectory conflicts, not a proof of compatible paths.
  const conflicts=Object.fromEntries(movements.map(m=>[m.id,movements.filter(o=>o.id!==m.id).map(o=>o.id)]));
  const radius=Math.max(...approaches.map(a=>a.stopDistance))-.5;
  return {id:node.id,x:node.x,z:node.z,signal,kind:signal?'signalized':node.district==='Central Chowk'?'roundabout':'unsignalized',
    approaches,movements,conflicts,crossings:cs,zoneHalfWidth:radius,detectorRadius:Math.max(...approaches.map(a=>a.stopDistance+a.detectorLength+a.halfWidth))};
 });
}
const actorId=a=>a?.id==null?null:String(a.id);
const isVehicle=a=>a&&(a.managedTraffic||a.type==='ego'||['car','auto','bike','truck','bus','van','scooter','rickshaw'].includes(a.type));
function envelope(a){if(![a.x,a.z,a.h,a.r,a.len].every(finite)||a.r<=0||a.len<0)return null;return{x:a.r+Math.abs(Math.sin(a.h))*a.len,z:a.r+Math.abs(Math.cos(a.h))*a.len};}
function zoneInside(j,a){
 const e=envelope(a);if(!e)return false;
 const dx=a.x-j.x,dz=a.z-j.z,apron=Math.max(...j.approaches.map(p=>p.halfWidth));
 if(Math.abs(dx)<apron+e.x&&Math.abs(dz)<apron+e.z)return true;
 // Each arm's physical conflict region extends to the marked bar, but only
 // within its road envelope. Do not trap all-red for a legal parked actor
 // entirely outside the asphalt/pedestrian crossing.
 return j.approaches.some(p=>{
  const along=dx*p.ux+dz*p.uz,lat=dx*p.uz-dz*p.ux;
  const hs=Math.sin(a.h),hc=Math.cos(a.h),f=a.r+Math.abs(hs*p.ux+hc*p.uz)*a.len,side=a.r+Math.abs(hs*p.uz-hc*p.ux)*a.len;
  return along+f>0&&along-f<Math.min(p.stopDistance,p.halfWidth+3)-EPS&&Math.abs(lat)<p.halfWidth+side;
 });
}
function crossingInside(c,a){const e=envelope(a);if(!e)return false;const dx=a.x-c.x,dz=a.z-c.z;
 const longitudinal=Math.abs(dx*c.roadUx+dz*c.roadUz),lateral=Math.abs(dx*c.ux+dz*c.uz),sh=Math.sin(a.h),ch=Math.cos(a.h);
 const along=a.r+Math.abs(sh*c.roadUx+ch*c.roadUz)*a.len,across=a.r+Math.abs(sh*c.ux+ch*c.uz)*a.len;
 return longitudinal<1.6+along&&lateral<c.halfWidth+across;
}
function approachFor(j,a){
 if(a.phase==='road'&&a.track?.to===j.id){const p=j.approaches.find(p=>p.edge===a.edge);if(p)return p;}
 // Ego and externally created vehicles: use actual heading and road envelope.
 return j.approaches.find(p=>{const dx=a.x-j.x,dz=a.z-j.z,along=dx*p.ux+dz*p.uz,lateral=dx*p.uz-dz*p.ux;
  const ego=a.type==='ego'||a.id==='ego';
  const latOk=ego?Math.abs(lateral)<=p.halfWidth+2.5:(lateral<0&&lateral>=-p.halfWidth);
  return along>=(ego?p.stopDistance-7:p.stopDistance-.1)&&along<=p.stopDistance+p.detectorLength&&latOk&&(-Math.sin(a.h)*p.ux-Math.cos(a.h)*p.uz)>(ego?.45:.78);});
}
export function createIntersectionController({graph,signals=[],crossings=[],mode='fixed',timing={}}={}){
 if(!['fixed','actuated','adaptive','manual','failure'].includes(mode))throw Error('Invalid mode');
 const registry=buildIntersectionRegistry(graph,signals,crossings),T={...DEFAULT_INTERSECTION_TIMING,...timing};
 for(const k in T)if(!finite(T[k])||T[k]<=0)throw Error('Invalid timing: '+k);
 if(T.minGreen>T.maxGreen)throw Error('Invalid green limits');
 const states=new Map(registry.filter(j=>j.signal).map(j=>[j.id,{j,mode,requestedMode:null,state:'initialization',edge:null,protectedMovement:null,until:0,next:null,
  cursor:-1,entered:0,heldEdge:null,reservation:null,reservations:new Map(),requests:[],demand:new Map(),occupants:new Set(),pedOccupants:new Set(),waitingPed:new Set(),wait:new Map(),served:new Map(),last:0,seenApproaches:new Map(),walkLast:-Infinity,vehicleServedSinceWalk:true,blockedSince:null,egoQueuedEdge:null,egoQueuedSince:null,metrics:{transitions:0,reservations:0,expired:0,clearanceExtended:0,rejected:0,departures:0,abandoned:0}}]));
 let now=0;
 const get=(id)=>states.get(id),crossingState=new Map(registry.filter(j=>j.signal).flatMap(j=>j.crossings.map(c=>[c.id,j.id])));
 function transition(s,state,duration,edge=null){s.state=state;s.edge=edge;s.entered=now;s.until=now+duration;s.blockedSince=null;s.metrics.transitions++;}
 function observe(s,actors,active){
  const j=s.j,old=s.demand,m=new Map(j.approaches.map(p=>[p.edge,{edge:p.edge,approaching:0,queued:0,queueLength:0,totalWait:0,maxWait:0,averageSpeed:0,downstreamBlocked:false,downstreamVehicles:0,queueCandidates:[],laneQueues:Array(p.lanes).fill(0),laneExitClear:Array(p.lanes).fill(p.detectorLength),arrivalCount:old.get(p.edge)?.arrivalCount||0,arrivalRate:old.get(p.edge)?.arrivalRate||0,discharges:old.get(p.edge)?.discharges||0}]));
  const fronts=new Map(),lanes=new Map(),occupied=new Set(),peds=new Set(),waiting=new Set(),seen=new Set(),nextWait=new Map(),nextApproaches=new Map();const prevEgoEdge=s.egoQueuedEdge,prevEgoSince=s.egoQueuedSince;s.egoQueuedEdge=null;s.egoQueuedSince=null;
  for(const a of actors){
   if(!a)continue;
   if(finite(a.x)&&finite(a.z)&&Math.max(Math.abs(a.x-j.x),Math.abs(a.z-j.z))>j.detectorRadius+(finite(a.r)?Math.max(0,a.r):4)+(finite(a.len)?Math.max(0,a.len):4))continue;
   if(!envelope(a)){if(isVehicle(a)&&finite(a.x)&&finite(a.z)&&Math.max(Math.abs(a.x-j.x),Math.abs(a.z-j.z))<j.zoneHalfWidth+4)occupied.add('unknown:'+String(a.id));continue;}
   const id=actorId(a);if(id===null){
    if(isVehicle(a)&&(zoneInside(j,a)||j.crossings.some(c=>crossingInside(c,a))))occupied.add('unknown-no-id');
    else if((a.pedestrian||a.type==='person')&&j.crossings.some(c=>crossingInside(c,a)))peds.add('unknown-no-id');
    continue;
   }if(seen.has(id))continue;seen.add(id);
   if(isVehicle(a)){
    if(zoneInside(j,a)||j.crossings.some(c=>crossingInside(c,a)))occupied.add(id);
    const p=approachFor(j,a);
    const speed=finite(a.speed)?Math.abs(a.speed):finite(a.v)?Math.abs(a.v):Math.hypot(a.vx||0,a.vz||0);
    if(p&&!a.parked&&a.category!=='parkedVehicle'&&a.state!=='parked'&&!a.brokenDown){
     const dx=a.x-j.x,dz=a.z-j.z,along=dx*p.ux+dz*p.uz,front=a.r+a.len;
     if(along>=((id==='ego'||a.type==='ego')?p.stopDistance-7:p.stopDistance-.1)&&along<=p.stopDistance+p.detectorLength){
      const laneKey=p.edge+":"+clamp(Math.floor((dz*p.ux-dx*p.uz)/p.width),0,p.lanes-1);
      lanes.set(id,laneKey);
      if(!fronts.has(laneKey)||fronts.get(laneKey).dist>along-front)fronts.set(laneKey,{id,dist:along-front});
      const d=m.get(p.edge);d.approaching++;d.averageSpeed+=speed;if((id==='ego'||a.type==='ego')&&speed<2){if(s.egoQueuedEdge!==p.edge){s.egoQueuedEdge=p.edge;s.egoQueuedSince=now;}}
      nextApproaches.set(id,p.edge);if(s.seenApproaches.get(id)!==p.edge)d.arrivalCount++;
      if(speed<1.2){const lat=dx*p.uz-dz*p.ux,lane=clamp(Math.floor(-lat/p.width),0,p.lanes-1);
        d.queueCandidates.push({id,lane,front:along-front-p.stopDistance,rear:along+front-p.stopDistance});}
     }
    }
    for(const p of j.approaches){const dx=a.x-j.x,dz=a.z-j.z,along=dx*p.ux+dz*p.uz,lat=dx*p.uz-dz*p.ux;if(along>p.stopDistance&&along<p.stopDistance+p.detectorLength&&lat>=0&&lat<p.halfWidth){const d=m.get(p.edge),lane=clamp(Math.floor(lat/p.width),0,p.lanes-1);d.downstreamVehicles++;if(speed<1.2)d.laneExitClear[lane]=Math.min(d.laneExitClear[lane],Math.max(0,along-(a.r+a.len)-p.stopDistance));}}
   }else if(a.pedestrian||a.type==='person'){
    const c=j.crossings.find(c=>c.id===a.pedestrian?.crossingId);
    if(c&&a.pedestrian?.stage==='waiting')waiting.add(id);
    if((c&&a.pedestrian?.stage==='crossing')||j.crossings.some(c=>crossingInside(c,a))||(!a.pedestrian&&zoneInside(j,a)))peds.add(id);
   }
  }
  for(const c of j.crossings)if(active?.has(c.id))peds.add('crossing:'+c.id);
  for(const d of m.values()){
   // Contiguous stopped queue per lane, measured from the actual stop bar.
   // Side-by-side small bikes may overlap longitudinally but retain actor IDs.
   d.queueCandidates.sort((a,b)=>a.front-b.front||a.id.localeCompare(b.id));
   for(const q of d.queueCandidates){const tail=d.laneQueues[q.lane];
    if(q.front>tail+4.5)continue;
    const prior=s.wait.get(q.id)??now;nextWait.set(q.id,prior);const wait=now-prior;d.queued++;d.totalWait+=wait;d.maxWait=Math.max(d.maxWait,wait);d.laneQueues[q.lane]=Math.max(tail,q.rear);
   }
   delete d.queueCandidates;d.queueLength=Math.max(0,...d.laneQueues);d.averageSpeed=d.approaching?d.averageSpeed/d.approaching:0;
   d.averageWait=d.queued?d.totalWait/d.queued:0;d.queueSpillback=d.queueLength>=j.approaches.find(p=>p.edge===d.edge).detectorLength-2;
   d.downstreamAvailable=Math.max(...d.laneExitClear);d.downstreamBlocked=d.downstreamAvailable<7;
   d.arrivalRate=d.arrivalCount/Math.max(1,now); // session mean vehicles / simulation second
  }
  if(s.egoQueuedEdge!==null&&s.egoQueuedEdge===prevEgoEdge)s.egoQueuedSince=prevEgoSince;s.fronts=fronts;s.lanes=lanes;s.demand=m;s.wait=nextWait;s.seenApproaches=nextApproaches;s.occupants=occupied;s.pedOccupants=peds;s.waitingPed=waiting;
  for(const r of [...s.reservations.values()]){if(occupied.has(r.actorId))r.entered=true;else if(r.entered){s.reservations.delete(r.actorId);if(actors.some(a=>actorId(a)===r.actorId)){s.metrics.departures++;const d=m.get(r.entryEdge);if(d)d.discharges++;}else s.metrics.abandoned++;}else if(now>=r.expires||s.edge!==r.entryEdge||!s.state.endsWith('-green')||!lanes.has(r.actorId)||fronts.get(lanes.get(r.actorId))?.id!==r.actorId){s.reservations.delete(r.actorId);s.metrics.expired++;}}
  s.reservation=s.reservations.values().next().value||null;
 }
 function choose(s){
  s.requests=s.requests.filter(r=>r.expires>now&&r.inEdge!==s.heldEdge);
  const req=s.requests.shift();if(req)return {edge:req.inEdge,protectedMovement:req.movement};
  const list=s.j.approaches;
  if(s.mode==='fixed'||s.mode==='manual'){const sinceWalk=Number.isFinite(s.walkLast)?now-s.walkLast:now;
   if(s.waitingPed.size&&s.vehicleServedSinceWalk&&sinceWalk>=Math.max(20,T.minGreen+T.amber+T.allRed))return {edge:'walk'};
   for(let i=0;i<list.length;i++){s.cursor=(s.cursor+1)%list.length;if(list[s.cursor].edge!==s.heldEdge)break;}return {edge:list[s.cursor].edge};}
  const demand=[...s.demand.values()],hasExit=d=>s.j.movements.some(m=>m.inEdge===d.edge&&!s.demand.get(m.outEdge)?.downstreamBlocked);
  const starved=demand.filter(d=>d.edge!==s.heldEdge&&hasExit(d)&&d.maxWait>=T.maxWait&&now-(s.served.get(d.edge)??-Infinity)>=T.minGreen+T.amber+T.allRed).sort((a,b)=>(s.served.get(a.edge)??-Infinity)-(s.served.get(b.edge)??-Infinity)||b.maxWait-a.maxWait||a.edge-b.edge);
  const sinceWalk=Number.isFinite(s.walkLast)?now-s.walkLast:now;
  if(s.egoQueuedEdge!==null&&s.egoQueuedEdge!==s.heldEdge&&s.lastGreen!==s.egoQueuedEdge&&now-(s.egoQueuedSince??now)>=1)return{edge:s.egoQueuedEdge};
  if(s.waitingPed.size&&s.vehicleServedSinceWalk&&sinceWalk>=Math.max(20,T.minGreen+T.amber+T.allRed)&&(!starved.length||sinceWalk>=90))return {edge:'walk'};
  if(starved.length)return{edge:starved[0].edge};
  const eligible=demand.filter(d=>d.edge!==s.heldEdge&&d.approaching&&hasExit(d));
  const alternate=eligible.filter(d=>d.edge!==s.lastGreen);
  const ranked=(alternate.length?alternate:eligible).sort((a,b)=>{
   const score=d=>s.mode==='actuated'?d.queued*4+d.approaching+d.maxWait*.2:d.queueLength+d.totalWait*.17+d.approaching*2+Math.min(d.maxWait,120)*.4;
   return score(b)-score(a)||((s.served.get(a.edge)??-Infinity)-(s.served.get(b.edge)??-Infinity))||a.edge-b.edge;
  });
  if(ranked.length)return {edge:ranked[0].edge};
  const anyDemand=demand.filter(d=>d.edge!==s.heldEdge&&d.approaching).sort((a,b)=>b.queued-a.queued||b.maxWait-a.maxWait||b.approaching-a.approaching||a.edge-b.edge);
  if(anyDemand.length)return{edge:anyDemand[0].edge}; // exits look blocked: still cycle green, never hold red forever
  for(let i=0;i<list.length;i++){s.cursor=(s.cursor+1)%list.length;if(list[s.cursor].edge!==s.heldEdge)break;}return {edge:list[s.cursor].edge};
 }
 function update({simTime,actors=[],ego=null,activeCrossings=null}={}){
  if(!finite(simTime)||simTime<now-EPS)throw Error('Simulation clock must be monotonic; recreate on reset');
  now=simTime;const list=ego?[...actors,{...ego,id:ego.id??'ego',type:'ego'}]:actors;
  for(const s of states.values()){
   observe(s,list,activeCrossings);
   // FAILSAFE: ego waiting at a red signal gets green after 4s, no exceptions
   // (stuck occupant, walk phase, blocked exit, failure mode). Car must move.
   if(s.egoQueuedEdge!==null&&s.egoQueuedEdge!==s.heldEdge&&!(s.edge===s.egoQueuedEdge&&s.state.endsWith('-green'))&&now-(s.egoQueuedSince??now)>=4){
    for(const r of [...s.reservations.values()])if(!r.entered)s.reservations.delete(r.actorId);s.reservation=s.reservations.values().next().value||null;
    s.protectedMovement=null;s.lastGreen=s.egoQueuedEdge;s.served.set(s.egoQueuedEdge,now);s.vehicleServedSinceWalk=true;
    transition(s,'vehicle-green',Math.max(T.minGreen,6),s.egoQueuedEdge);continue;
   }
   if(s.heldEdge!==null&&s.edge===s.heldEdge&&s.state.endsWith('-green')){
    const clearing=[...s.reservations.values()].some(r=>r.entered&&r.entryEdge===s.edge&&s.occupants.has(r.actorId))||s.occupants.has('ego');
    if(!clearing){for(const r of [...s.reservations.values()])if(!r.entered)s.reservations.delete(r.actorId);s.reservation=s.reservations.values().next().value||null;transition(s,'amber',T.amber,s.edge);continue;}
   }
   if(s.state==='initialization'){transition(s,'all-red',T.allRed);continue;}
   if(now+EPS<s.until)continue;
   if(s.state==='vehicle-green'||s.state==='protected-green'){
    // Never cut green while a vehicle that entered on this green is still
    // inside the junction: that stranded cars mid-junction on red with
    // cross traffic released into them. Hold green until it clears.
    const clearing=[...s.reservations.values()].some(r=>r.entered&&r.entryEdge===s.edge&&s.occupants.has(r.actorId))||(s.occupants.has('ego')&&s.lastGreen===s.edge);
    if(clearing&&now-s.entered<T.maxGreen+12){s.until=now+1;continue;}
    const d=s.demand.get(s.edge),others=[...s.demand.values()].filter(d=>d.edge!==s.edge);
    if(s.state==='vehicle-green'&&s.edge!==s.heldEdge&&['actuated','adaptive'].includes(s.mode)&&!s.requests.length&&!s.requestedMode&&!s.waitingPed.size&&now-s.entered<T.maxGreen&&d?.approaching&&s.j.movements.some(m=>m.inEdge===s.edge&&!s.demand.get(m.outEdge)?.downstreamBlocked)&&!others.some(x=>x.maxWait>=T.maxWait))
     {s.until=Math.min(s.entered+T.maxGreen,now+2);continue;}
    for(const r of [...s.reservations.values()])if(!r.entered)s.reservations.delete(r.actorId);s.reservation=s.reservations.values().next().value||null;transition(s,'amber',T.amber,s.edge);continue;
   }
   if(s.state==='amber'){transition(s,'all-red',T.allRed);continue;}
   if(s.state==='walk'){const duration=T.allRed;transition(s,'ped-clearance',duration);continue;}
   // New conflicting permissions are blocked by actual occupants or a still-valid
   // reservation; no timing override can force release from an occupied zone.
   if(s.occupants.size||s.pedOccupants.size||s.reservations.size){if(s.blockedSince===null)s.blockedSince=now;
    // A committed vehicle still clearing gets real time; forcing cross
    // green after 4s drove cross traffic into a car stuck mid-junction.
    const committedInside=s.occupants.has('ego')||[...s.reservations.values()].some(r=>r.entered&&s.occupants.has(r.actorId));
    const cap=committedInside?14:4;
    if(now-s.blockedSince<cap){s.until=now+.25;s.metrics.clearanceExtended++;continue;}s.reservations.clear();s.reservation=null;s.blockedSince=null;}
   if(s.requestedMode){s.mode=s.requestedMode;s.requestedMode=null;}
   if(s.mode==='failure'){transition(s,'failure',T.allRed);continue;}
   const n=choose(s);if(!n){s.state='all-red';s.edge=null;s.until=now+.5;continue;}s.protectedMovement=n.protectedMovement??null;
   if(n.edge==='walk'){s.walkLast=now;s.vehicleServedSinceWalk=false;transition(s,'walk',T.walk);}
   else{s.vehicleServedSinceWalk=true;s.lastGreen=n.edge;s.served.set(n.edge,now);transition(s,s.protectedMovement?'protected-green':'vehicle-green',T.minGreen,n.edge);}
  }
 }
 function phaseForApproach(nodeId,inEdge,outEdge){
  const s=get(nodeId);if(!s)return null;
  const supported=s.j.approaches.some(a=>a.edge===inEdge);if(!supported)return null;
  const match=s.edge===inEdge&&(!s.protectedMovement||(outEdge!==undefined&&s.protectedMovement===key(inEdge,outEdge)));
  const phase=match&&['vehicle-green','protected-green'].includes(s.state)?'green':match&&s.state==='amber'?'amber':'red';
  const remaining=phase==='red'?null:Math.max(0,s.until-now);
  return{phase,remaining,estimate:phase==='green'&&['adaptive','actuated'].includes(s.mode),state:s.state,protectedMovement:s.protectedMovement};
 }
 function permission({nodeId,inEdge,outEdge,actorId:id,downstreamClear=false}){
  const s=get(nodeId);if(!s)return{allowed:false,reason:'not signalized'};
  const move=key(inEdge,outEdge);if(id===undefined||id===null)return{allowed:false,reason:'missing actor identity'};id=String(id);
  if(id==='ego'&&phaseForApproach(nodeId,inEdge,outEdge)?.phase==='green')return{allowed:true,reason:'ego green failsafe'};
  if(!s.j.movements.some(m=>m.id===move))return{allowed:false,reason:'invalid movement'};
  if(s.lanes?.has(id)&&s.fronts.get(s.lanes.get(id))?.id!==id&&!s.occupants.has(id))return{allowed:false,reason:'queued behind leader'};
  const own=s.reservations.get(id);
  if(own&&own.movement===move){
   if(own.entered)return{allowed:true,reason:'committed'};
   if(phaseForApproach(nodeId,inEdge,outEdge)?.phase!=='green')return{allowed:false,reason:'reservation not entered before signal change'};
   return{allowed:downstreamClear,reason:downstreamClear?'reserved':'blocked exit'};
  }
  if(phaseForApproach(nodeId,inEdge,outEdge)?.phase!=='green')return{allowed:false,reason:'signal'};
  // Platoon discharge: followers on the SAME green approach may enter behind
  // the leader instead of waiting for the whole junction to empty. Cross
  // traffic, pedestrians and unreserved occupants still block.
  const conflict=[...s.reservations.values()].some(r=>r.entryEdge!==inEdge)||[...s.occupants].some(a=>a!==id&&!s.reservations.has(a));
  if((!downstreamClear||s.pedOccupants.size||conflict)&&now-s.entered<3)return{allowed:false,reason:'occupied or blocked exit'};
  return{allowed:true,reason:'clear'};
 }
 function reserve(args){const p=permission(args),s=get(args.nodeId);if(!p.allowed){if(s)s.metrics.rejected++;return p;}
  if(!s.reservations.has(String(args.actorId))){const r={actorId:String(args.actorId),movement:key(args.inEdge,args.outEdge),entryEdge:args.inEdge,exitEdge:args.outEdge,created:now,expires:now+12,entered:false};s.reservations.set(r.actorId,r);s.reservation=s.reservations.values().next().value;s.metrics.reservations++;}return p;
 }
 function reservationFor(nodeId,id){const s=get(nodeId);if(!s)return null;const r=id!=null?s.reservations.get(String(id)):s.reservations.values().next().value;return r?{...r}:null;}
 function cancelReservation(nodeId,id){const s=get(nodeId),r=s?.reservations.get(String(id));if(!r||r.entered||s.occupants.has(r.actorId))return false;s.reservations.delete(r.actorId);s.reservation=s.reservations.values().next().value||null;return true;}
 function pedestrianPermission(id){const s=get(crossingState.get(id));if(!s)return null;return {allowed:s.state==='walk'&&!s.occupants.size&&!s.reservations.size,phase:s.state==='walk'?'walk':s.state==='ped-clearance'?'clearance':'dont-walk',remaining:['walk','ped-clearance'].includes(s.state)?Math.max(0,s.until-now):null};}
 function requestMode(nodeId,newMode){const s=get(nodeId);if(!s||!['fixed','actuated','adaptive','manual','failure'].includes(newMode))return false;s.requestedMode=newMode;return true;}
 function requestMovement(nodeId,inEdge,outEdge){const s=get(nodeId),movement=key(inEdge,outEdge);if(!s||!s.j.movements.some(m=>m.id===movement)||s.requests.length>=8)return false;if(s.requests.some(r=>r.movement===movement))return true;s.requests.push({inEdge,movement,expires:now+T.requestTTL});return true;}
 function holdApproach(nodeId,edge,hold=true){const s=get(nodeId);if(!s||!s.j.approaches.some(a=>a.edge===edge))return false;if(hold)s.heldEdge=edge;else if(s.heldEdge===edge)s.heldEdge=null;return true;}
 function snapshot(nodeId){const s=get(nodeId);if(!s)return null;return {nodeId,heldEdge:s.heldEdge,mode:s.mode,requestedMode:s.requestedMode,state:s.state,edge:s.edge,protectedMovement:s.protectedMovement,remaining:Math.max(0,s.until-now),demand:[...s.demand.values()].map(d=>({...d,laneQueues:[...d.laneQueues],laneExitClear:[...d.laneExitClear]})),waitingPedestrians:s.waitingPed.size,occupants:[...s.occupants],pedOccupants:[...s.pedOccupants],reservation:s.reservations.size?{...s.reservations.values().next().value}:null,reservations:[...s.reservations.values()].map(r=>({...r})),metrics:{...s.metrics}};}
 return{registry,update,phaseForApproach,permission,reserve,reservationFor,cancelReservation,pedestrianPermission,requestMode,requestMovement,holdApproach,snapshot};
}
