// Fictional city simulator only. No real vehicle-control use.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const pedestrianTarget=v=>Number.isFinite(Number(v))?clamp(Math.round(Number(v)),0,250):40;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const point=(c,t)=>({x:c.x+c.ux*t,z:c.z+c.uz*t});
const vehicleTypes=new Set(['auto','car','bike','truck','bus','scooter','van','rickshaw']);
export function buildPedestrianCrossings(graph,signals=[]){
 const crossings=[];
 graph.edges.forEach((edge,edgeId)=>{
  const a=graph.nodes[edge.a],b=graph.nodes[edge.b]; if(!a||!b||edge.length<45)return;
  const dx=b.x-a.x,dz=b.z-a.z,axis=Math.abs(dx)>Math.abs(dz)?'ew':'ns';
  if(Math.abs(dx)>1e-5&&Math.abs(dz)>1e-5)return; // roundabout arcs not pedestrian crossings
  for(const [n,m] of [[a,b],[b,a]]){
   if(Math.hypot(n.x,n.z)<42)continue;
   const ux=(m.x-n.x)/edge.length,uz=(m.z-n.z)/edge.length;
   const x=n.x+ux*11,z=n.z+uz*11;
   const cross={id:crossings.length,edgeId,node:n.id,axis,x,z,ux:uz,uz:-ux,roadUx:ux,roadUz:uz,
       halfWidth:edge.halfWidth,walkHalf:edge.halfWidth+1.15,signal:signals.find(s=>s.x===n.x&&s.z===n.z)||null};
   crossings.push(cross);
  }
 });
 return crossings;
}
export function buildCrossingMarkings(THREE,crossings,{signalStopLines=true}={}){
 const marks=new THREE.Group();marks.name='Urban zebra crossings and stop bars';
 let n=0;for(const c of crossings)n+=Math.max(1,Math.floor((2*c.halfWidth-.5)/1.8));
 const mat=new THREE.MeshStandardMaterial({color:0xf1f0e5,roughness:.88,transparent:true,opacity:.94});
 const zebra=new THREE.InstancedMesh(new THREE.BoxGeometry(.95,.025,3.2),mat,n);
 const stop=new THREE.InstancedMesh(new THREE.BoxGeometry(1,.033,.45),mat,crossings.length);
 const o=new THREE.Object3D();let i=0;
 crossings.forEach((c,j)=>{
  const count=Math.max(1,Math.floor((2*c.halfWidth-.5)/1.8));
  for(let k=0;k<count;k++){const p=point(c,(k-(count-1)/2)*1.8);
   o.position.set(p.x,.057,p.z);o.rotation.set(0,Math.atan2(c.roadUx,c.roadUz),0);o.scale.set(1,1,1);o.updateMatrix();zebra.setMatrixAt(i++,o.matrix);}
  o.position.set(c.x+c.roadUx*2.4,.06,c.z+c.roadUz*2.4);o.rotation.set(0,Math.atan2(c.roadUx,c.roadUz),0);
  o.scale.set(c.signal&&!signalStopLines?0:c.halfWidth*2,1,c.signal&&!signalStopLines?0:1);o.updateMatrix();stop.setMatrixAt(j,o.matrix);
 });
 marks.add(zebra,stop);return marks;
}
function rng(seed){let x=seed>>>0;return()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296}}
function centerLaneProjection(c,o){const dx=o.x-c.x,dz=o.z-c.z;return{along:dx*c.roadUx+dz*c.roadUz,across:dx*c.ux+dz*c.uz}}
export function activeCrossings(actors){const list=new Set();for(const o of actors)if(o.pedestrian?.stage==='crossing')list.add(o.pedestrian.crossingId);return list}
export function crossingConflict(actor,crossings,active){
 if(!active?.size)return false;
 return crossings.some(c=>{if(!active.has(c.id))return false;const a=centerLaneProjection(c,actor);return Math.abs(a.along)<13&&Math.abs(a.across)<c.halfWidth+2});
}
export function crossingGapClear(c,actors,ego,actor){
 // Reserve the whole painted path whenever a nearby virtual vehicle may enter it.
 const candidates=actors.filter(o=>vehicleTypes.has(o.type));if(ego)candidates.push({...ego,type:'ego',vx:Math.sin(ego.h||0)*(ego.v||0),vz:Math.cos(ego.h||0)*(ego.v||0),r:1.3,len:1.6});
 for(const o of candidates){const a=centerLaneProjection(c,o),margin=(o.r||.5)+(o.len||0)+1.2;
  if(Math.abs(a.across)>c.halfWidth+margin+2)continue;
  const speed=(o.vx||0)*c.roadUx+(o.vz||0)*c.roadUz;
  const movingToward=a.along*speed<0;
  if(Math.abs(a.along)<margin+1.8 || (movingToward&&Math.abs(a.along)-margin<Math.abs(speed)*3+4))return false;
 }
 return !actors.some(o=>o!==actor&&o.pedestrian?.stage==='crossing'&&o.pedestrian.crossingId===c.id&&o.pedestrian.side!==actor?.pedestrian.side);
}
function legacyPedestrianNetwork({graph,signals=[],seed=42,target=40}){
 const crossings=buildPedestrianCrossings(graph,signals),random=rng(seed);let desired=pedestrianTarget(target),group=0;
 function spawnCandidates(ego,actors=[],{initial=false,minDistance=90,maxDistance=205}={}){
  const existing=actors.filter(o=>o.pedestrian).length,needed=Math.min(6,desired-existing);
  if(needed<=0)return [];
  const choices=crossings.filter(c=>initial?dist(c,ego)>28:(dist(c,ego)>minDistance&&dist(c,ego)<maxDistance));
  if(!choices.length)return [];
  const result=[];
  // Groups share destination/side while staggered safely down the sidewalk.
  for(let retry=0;retry<12&&result.length<needed;retry++){
   const c=choices[Math.floor(random()*choices.length)],side=random()<.5?-1:1,g=++group,size=Math.min(needed-result.length,1+Math.floor(random()*3));
   for(let j=0;j<size;j++){
    const base=point(c,side*c.walkHalf),offset=6+j*1.5;
    const p={x:base.x+c.roadUx*offset,z:base.z+c.roadUz*offset};
    if(actors.concat(result).some(o=>dist(o,p)<1.15))continue;
    result.push({...p,type:'person',r:.35,len:0,h:Math.atan2(-c.roadUx,-c.roadUz),vx:0,vz:0,x0:p.x,z0:p.z,pedestrian:{stage:'walking',crossingId:c.id,side,group:g,speed:1.05+random()*.45,wait:0}});
   }
  }
  return result;
 }
 function updateActor(o,dt,{ego,actors=[],simTime=0,signalsOn=true,getSignalPhase,pedestrianPermission,canAdvance}={}){
  const p=o.pedestrian,c=crossings[p?.crossingId];if(!p||!c||!(dt>0)){o.vx=o.vz=0;return;}
  const stop=()=>{o.vx=o.vz=0}; const atSide=point(c,p.side*c.walkHalf);
  const move=(dest)=>{
   const d=dist(o,dest); if(d<.03){stop();return true}
   const n=Math.min(d,p.speed*dt),x=o.x+(dest.x-o.x)*n/d,z=o.z+(dest.z-o.z)*n/d;
   const h=Math.atan2(x-o.x,z-o.z);
   if(canAdvance&&ego&&!canAdvance(ego,o,x,z,h)){stop();return false;}
   // Do not enter another actor's occupied disk, including stationary pedestrians.
   if(actors.some(a=>a!==o&&dist(a,{x,z})<(a.r||.35)+(o.r||.35)+.08)){stop();return false;}
   o.vx=(x-o.x)/dt;o.vz=(z-o.z)/dt;o.x=x;o.z=z;o.h=h;
   return n>=d-.00001;
  };
  if(p.stage==='walking'){
   if(move(atSide)){p.stage='waiting';p.wait=0;stop();}
  }else if(p.stage==='waiting'){
   stop();p.wait+=dt;if(p.wait<.65)return;
   if(c.signal&&signalsOn){if(pedestrianPermission){if(!pedestrianPermission(c.id)?.allowed)return;}else if(getSignalPhase&&getSignalPhase(c.signal,simTime,c.axis).phase!=='red')return;}
   if(crossingGapClear(c,actors,ego,o)){p.stage='crossing';}
  }else if(p.stage==='crossing'){
   if(move(point(c,-p.side*c.walkHalf))){p.side*=-1;p.stage='leaving';stop();}
  }else if(p.stage==='leaving'){
   const dest={x:atSide.x+c.roadUx*9,z:atSide.z+c.roadUz*9};if(move(dest)){const other=crossings.find(v=>v.id!==c.id&&v.edgeId===c.edgeId);if(other){p.crossingId=other.id;p.side*=-1;p.stage='walking';}else{p.stage='waiting';p.wait=0;}stop();}
  }else stop();
 }
 return {crossings,spawnCandidates,updateActor,setTarget(v){desired=pedestrianTarget(v)},get target(){return desired}};
}

// Route graph for this fictional city only. Sidewalks are explicit,
// bidirectional links; road interiors may be crossed only via marked links.
export function buildSidewalkGraph(roadGraph,crossings=buildPedestrianCrossings(roadGraph)){
 const nodes=[],adj=[],byCrossing=new Map(),byEdge=new Map(),byCorner=new Map(),links=[];
 const node=(p,meta={})=>{const n={id:nodes.length,...p,...meta};nodes.push(n);adj.push([]);return n.id};
 const add=(a,b,kind,crossingId=null)=>{if(a===b||adj[a].some(e=>e.to===b))return;const length=dist(nodes[a],nodes[b]);if(length<.02)return;
  const link={id:links.length,a,b,kind,crossingId,length};links.push(link);adj[a].push({...link,to:b});adj[b].push({...link,to:a});
 };
 for(const c of crossings){
  const ends={};
  for(const side of [-1,1]){
   const p=point(c,side*c.walkHalf),roadNode=roadGraph.nodes[c.node],district=roadGraph.edges[c.edgeId].district||roadNode.district||'Neighbourhood';
   const id=node(p,{edgeId:c.edgeId,crossingId:c.id,side,roadNode:c.node,district,role:'curb'});
   ends[side]=id;
   const cx=Math.sign(p.x-roadNode.x),cz=Math.sign(p.z-roadNode.z),key=[c.node,cx,cz].join(':');
   if(!byCorner.has(key))byCorner.set(key,[]);byCorner.get(key).push({id,c,side});
  }
  byCrossing.set(c.id,ends);if(!byEdge.has(c.edgeId))byEdge.set(c.edgeId,[]);byEdge.get(c.edgeId).push(c);
  add(ends[-1],ends[1],'crossing',c.id);
 }
 // Same physical side from end to end: signed side flips because the
 // opposite crossing's approach direction reverses.
 for(const [edgeId,cs] of byEdge){
  if(cs.length!==2)continue;const [a,b]=cs;
  for(const side of [-1,1]){
   const start=byCrossing.get(a.id)[side],finish=byCrossing.get(b.id)[-side],A=nodes[start],B=nodes[finish];
   const d=dist(A,B);let last=start;
   // Stable intermediate anchors provide believable storefront/office goals
   // and spawn locations instead of spawning exclusively at crosswalks.
   for(const t of [.22,.48,.74]){const f={x:A.x+(B.x-A.x)*t,z:A.z+(B.z-A.z)*t};const id=node(f,{edgeId,district:A.district,role:'sidewalk',side});
    add(last,id,'sidewalk');last=id;}
   if(d>0)add(last,finish,'sidewalk');
  }
 }
 // Adjacent approaches in the same quadrant share a curb-corner connector.
 // The connector uses the outside corner (max x/z offset), never the junction centre.
 for(const entries of byCorner.values()){
  for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
   const A=entries[i],B=entries[j];if(A.c.axis===B.c.axis)continue;
   const a=nodes[A.id],b=nodes[B.id],origin=roadGraph.nodes[A.c.node];
   const x=Math.abs(a.x-origin.x)>=Math.abs(b.x-origin.x)?a.x:b.x,
         z=Math.abs(a.z-origin.z)>=Math.abs(b.z-origin.z)?a.z:b.z;
   // Ensure the corner stays outside both approach roadways.
   const marginX=A.c.axis==='ns'?A.c.halfWidth:B.c.halfWidth;
   const marginZ=A.c.axis==='ew'?A.c.halfWidth:B.c.halfWidth;
   const q={x:origin.x+Math.sign(x-origin.x)*Math.max(Math.abs(x-origin.x),marginX+1.05),
            z:origin.z+Math.sign(z-origin.z)*Math.max(Math.abs(z-origin.z),marginZ+1.05)};
   if(dist(a,q)<.02)add(A.id,B.id,'corner');
   else if(dist(b,q)<.02)add(A.id,B.id,'corner');
   else {const k=node(q,{role:'corner',roadNode:A.c.node,district:a.district});add(A.id,k,'corner');add(k,B.id,'corner');}
  }
 }
 // Connected components let route selection avoid unreachable areas.
 const component=new Int32Array(nodes.length).fill(-1),components=[];
 for(const n of nodes){if(component[n.id]>=0)continue;
  const list=[n.id],id=components.length;component[n.id]=id;
  for(let i=0;i<list.length;i++)for(const e of adj[list[i]])if(component[e.to]<0){component[e.to]=id;list.push(e.to);}
  components.push(list);
 }
 return {nodes,adj,links,byCrossing,component,components};
}
export function planPedestrianRoute(network,from,to){
 const N=network.nodes.length;
 if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=N||to>=N||network.component[from]!==network.component[to])return null;
 if(from===to)return [];
 const cost=new Float64Array(N).fill(Infinity),prev=Array(N).fill(null),todo=new Set([from]);cost[from]=0;
 // Dijkstra on the small generated map; crossing surcharge prefers
 // nearby connected sidewalks rather than gratuitous road crossings.
 while(todo.size){
  let at=-1,best=Infinity;for(const id of todo)if(cost[id]<best){at=id;best=cost[id];}
  if(at<0)break;todo.delete(at);if(at===to)break;
  for(const e of network.adj[at]){
   const n=best+e.length+(e.kind==='crossing'?10:0);if(n>=cost[e.to])continue;
   cost[e.to]=n;prev[e.to]={from:at,to:e.to,kind:e.kind,crossingId:e.crossingId,length:e.length};todo.add(e.to);
  }
 }
 if(!prev[to])return null;
 const route=[];for(let n=to;n!==from;){const p=prev[n];if(!p)return null;route.push(p);n=p.from}return route.reverse();
}
const roles=[
 {kind:'commuter',speed:[1.2,1.65],goals:['office','bus stop','market entrance'],weight:4,dwell:[3,8]},
 {kind:'shopper',speed:[.85,1.35],goals:['market entrance','shopfront','neighbourhood'],weight:4,dwell:[5,13]},
 {kind:'student',speed:[1.15,1.7],goals:['bus stop','neighbourhood','shopfront'],weight:2,dwell:[3,8]},
 {kind:'older walker',speed:[.65,1.05],goals:['park entrance','neighbourhood','shopfront'],weight:2,dwell:[8,16]},
 {kind:'road worker',speed:[.85,1.35],goals:['service sidewalk','neighbourhood'],weight:1,dwell:[6,12]},
];
export const PEDESTRIAN_ROLES=Object.freeze(roles.map(p=>p.kind));
const choose=(random,arr)=>arr[Math.floor(random()*arr.length)];
function mixSeed(seed,a,b=0){return (Math.imul(seed^a,0x9e3779b1)^Math.imul(b+1,0x85ebca6b))>>>0}
function pickRole(random){let t=random()*roles.reduce((n,r)=>n+r.weight,0);for(const role of roles)if((t-=role.weight)<=0)return role;return roles[0]}
function segmentDistance(p,a,b){const dx=b.x-a.x,dz=b.z-a.z,t=clamp(((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz||1),0,1);return Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t);}
function clearanceAt(p,other){const len=Math.max(0,other.len||0),dx=Math.sin(other.h||0)*len,dz=Math.cos(other.h||0)*len;
 return segmentDistance(p,{x:other.x-dx,z:other.z-dz},{x:other.x+dx,z:other.z+dz})-(other.r||.35);}
function canPedestrianMove(o,next,neighbors,ego,h,canAdvance,dt){
 if(canAdvance&&ego&&!canAdvance(ego,o,next.x,next.z,h))return false;
 for(const a of neighbors){if(a===o||!Number.isFinite(a.x)||!Number.isFinite(a.z))continue;
  const clearance=clearanceAt(next,a)-(o.r||.35),margin=vehicleTypes.has(a.type)?.30:.08;
  if(clearance<margin&&clearance<clearanceAt(o,a)-(o.r||.35)+1e-5)return false;
  // Conservative lookahead only for moving non-pedestrian actors; no
  // avatar slides into an approaching vehicle's projected local envelope.
  if(vehicleTypes.has(a.type)&&Math.hypot(a.vx||0,a.vz||0)>.15){
   const t=Math.min(.4,dt*2);const projected={...a,x:a.x+(a.vx||0)*t,z:a.z+(a.vz||0)*t};
   if(clearanceAt(next,projected)-(o.r||.35)<.30)return false;
  }
 }
 return true;
}
export function createPedestrianNetwork({graph,signals=[],seed=42,target=40}){
 const crossings=buildPedestrianCrossings(graph,signals),sidewalk=buildSidewalkGraph(graph,crossings),random=rng(seed),legacy=legacyPedestrianNetwork({graph,signals,seed,target});
 let desired=pedestrianTarget(target),adaptiveScale=1,serial=0,group=0,config={groupChance:.55,roleDiversity:.8,behaviorVariation:.5};
 const effectiveTarget=()=>Math.round(desired*adaptiveScale);
 const metrics={spawned:0,completed:0,crossingStarts:0,crossingCompletions:0,waitSeconds:0,blockedSeconds:0,distanceWalked:0,sidestepMoves:0,updates:0};
 const origins=sidewalk.nodes.filter(n=>n.role==='sidewalk'&&sidewalk.components[sidewalk.component[n.id]].length>=5);
 function assign(p,from,first=false){
  const src=sidewalk.nodes[from];if(!src)return false;
  const trip=p.trip||(p.trip=0),r=rng(mixSeed(seed,p.group,trip)),comp=sidewalk.component[from];
  const same=origins.filter(n=>sidewalk.component[n.id]===comp&&dist(src,n)>35&&n.id!==from);
  const local=same.filter(n=>dist(src,n)<250),pool=local.length?local:same;
  const ranked=pool.sort((a,b)=>a.id-b.id);if(!ranked.length)return false;
  const goal=choose(r,ranked),path=planPedestrianRoute(sidewalk,from,goal.id);if(!path?.length)return false;
  const role=roles[p.roleIndex];p.origin=from;p.destination=goal.id;p.originName=src.district+' sidewalk';p.destinationName=goal.district+' '+choose(r,role.goals);p.route=path;p.step=0;p.wait=0;p.stage='walking';p.crossingId=null;p.crossingDirection=null;p.side=src.side??1;
  if(first)p.firstDestination=goal.id;return true;
 }
 function spawnCandidates(ego,actors=[],{initial=false,minDistance=90,maxDistance=205}={}){
  const existing=actors.filter(o=>o.pedestrian).length,needed=Math.min(6,effectiveTarget()-existing);
  if(needed<=0)return [];
  const choices=origins.filter(n=>initial?dist(n,ego)>28:dist(n,ego)>minDistance&&dist(n,ego)<maxDistance);
  if(!choices.length)return [];
  const result=[];
  for(let retry=0;retry<14&&result.length<needed;retry++){
   const from=choose(random,choices),role=random()<config.roleDiversity?pickRole(random):roles[Math.floor(random()*2)],roleIndex=roles.indexOf(role),g=++group;
   const size=Math.min(needed-result.length,random()<config.groupChance?2+Math.floor(random()*2):1),speed=(role.speed[0]+role.speed[1])/2+(random()-.5)*(role.speed[1]-role.speed[0])*config.behaviorVariation*2;
   const leader={group:g,roleIndex,trip:0};if(!assign(leader,from.id,true))continue;
   const next=sidewalk.nodes[leader.route[0].to],firstLink=leader.route[0];
   if(firstLink.kind==='crossing')continue;
   for(let j=0;j<size;j++){
    const t=Math.min(.4,j*1.12/firstLink.length),q={x:from.x+(next.x-from.x)*t,z:from.z+(next.z-from.z)*t};
    if(actors.concat(result).some(o=>clearanceAt(q,o)<.75))continue;
    const p={...leader,route:leader.route.map(a=>({...a})),profileId:++serial,speed:speed*(.94+random()*.1),role:role.kind,group:g,member:j,trip:0,dwell:0,walked:0,crossings:0,height:1.56+random()*.28,profile:{reaction:.55+random()*.65,courtesy:.5+random()*.45,personalSpace:.75+random()*.25}};
    result.push({...q,type:'person',r:.35,len:0,h:Math.atan2(next.x-from.x,next.z-from.z),vx:0,vz:0,x0:q.x,z0:q.z,pedestrian:p});metrics.spawned++;
   }
  }
  return result;
 }
 function updateActor(o,dt,{ego,actors=[],simTime=0,signalsOn=true,getSignalPhase,pedestrianPermission,canAdvance}={}){
  const p=o.pedestrian;if(!p||!(dt>0)||!Number.isFinite(dt)){o.vx=o.vz=0;return;}
  if(!Array.isArray(p.route)){legacy.updateActor(o,dt,{ego,actors,simTime,signalsOn,getSignalPhase,pedestrianPermission,canAdvance});return;}
  const stepTime=Math.min(dt,.2);metrics.updates++;
  const stop=()=>{o.vx=o.vz=0};
  if(p.stage==='dwelling'){
   stop();p.dwell-=stepTime;if(p.dwell>0)return;
   p.trip++;if(!assign(p,p.destination))p.dwell=5;return;
  }
  let link=p.route[p.step];if(!link){stop();p.stage='dwelling';const r=rng(mixSeed(seed,p.group,p.trip+101)),role=roles[p.roleIndex];p.dwell=role.dwell[0]+r()*(role.dwell[1]-role.dwell[0]);metrics.completed++;return;}
  const A=sidewalk.nodes[link.from],B=sidewalk.nodes[link.to];
  if(!A||!B){stop();p.stage='dwelling';p.dwell=1;return;}
  const isCross=link.kind==='crossing',c=isCross?crossings[link.crossingId]:null;
  if(isCross&&p.stage!=='crossing'){
   // Don't teleport to curb or enter while the opposite way is reserved.
   p.crossingId=c.id;p.side=A.side;p.crossingDirection=A.side;p.stage='waiting';p.wait+=stepTime;stop();metrics.waitSeconds+=stepTime;
   if(p.wait<(p.profile?.reaction??.65))return;
   if(c.signal&&signalsOn){if(pedestrianPermission){if(!pedestrianPermission(c.id)?.allowed)return;}else if(getSignalPhase){const phase=getSignalPhase(c.signal,simTime,c.axis);if(!phase||phase.phase!=='red'||(Number.isFinite(phase.remaining)&&phase.remaining<2))return;}}
   if(!crossingGapClear(c,actors,ego,o))return;
   p.stage='crossing';p.wait=0;metrics.crossingStarts++;
  }else if(!isCross){p.stage='walking';p.crossingId=null;p.crossingDirection=null;}
  const d=dist(o,B);
  const finish=()=>{
   if(isCross){metrics.crossingCompletions++;p.crossings++}
   p.step++;p.wait=0;p.crossingId=null;p.crossingDirection=null;p.stage='walking';stop();
  };
  if(d<.045){finish();return;}
  const speed=Math.max(.35,p.speed||1.1),budget=Math.min(speed*stepTime,d),ux=(B.x-o.x)/d,uz=(B.z-o.z)/d;
  let next={x:o.x+ux*budget,z:o.z+uz*budget},h=Math.atan2(ux,uz);
  if(!canPedestrianMove(o,next,actors,ego,h,canAdvance,stepTime)){
   let alt=null;
   // Local passing only on straight sidewalk, within +/- .50m of the
   // authored centreline. No lateral sidestep across a road or junction.
   if(link.kind==='sidewalk'&&d>1){
    const lx=(B.x-A.x)/(link.length||1),lz=(B.z-A.z)/(link.length||1);
    for(const sign of ((p.profileId%2)?[1,-1]:[-1,1])){
     const q={x:o.x+ux*budget*.72+lz*budget*.62*sign,z:o.z+uz*budget*.72-lx*budget*.62*sign};
     if(segmentDistance(q,A,B)>.5)continue;
     const qh=Math.atan2(q.x-o.x,q.z-o.z);
     if(canPedestrianMove(o,q,actors,ego,qh,canAdvance,stepTime)){alt={q,h:qh};break;}
    }
   }
   if(!alt){stop();metrics.blockedSeconds+=stepTime;return;}
   next=alt.q;h=alt.h;metrics.sidestepMoves++;
  }
  const moved=dist(o,next);o.vx=(next.x-o.x)/stepTime;o.vz=(next.z-o.z)/stepTime;o.x=next.x;o.z=next.z;o.h=h;metrics.distanceWalked+=moved;p.walked+=moved;
  if(dist(o,B)<.045)finish();
 }
 function snapshot(actors=[]){
  const state={walking:0,waiting:0,crossing:0,dwelling:0,legacy:0},groups=new Set(),profiles={};
  const current=actors.filter(o=>o.pedestrian);
  for(const {pedestrian:p} of current){if(!Array.isArray(p.route))state.legacy++;else state[p.stage]=(state[p.stage]||0)+1;if(p.group!=null)groups.add(p.group);if(p.role)profiles[p.role]=(profiles[p.role]||0)+1;}
  return {target:effectiveTarget(),requestedTarget:desired,adaptiveScale,live:current.length,groups:groups.size,states:state,profiles,graph:{nodes:sidewalk.nodes.length,links:sidewalk.links.length,components:sidewalk.components.length},...metrics};
 }
 return {crossings,sidewalk,spawnCandidates,updateActor,snapshot,setConfig(p={}){for(const k of Object.keys(config))if(Number.isFinite(Number(p[k])))config[k]=clamp(Number(p[k]),0,1)},setTarget(v){desired=pedestrianTarget(v)},setAdaptiveScale(v){adaptiveScale=Number.isFinite(Number(v))?clamp(Number(v),.25,1):1},get target(){return effectiveTarget()},get requestedTarget(){return desired}};
}
