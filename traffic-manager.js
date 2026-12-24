// Deterministic persistent civilian traffic for TRINETRA's toy city.
// No sensor or physical vehicle integration. Render wrappers are a separate LOD concern.
import {GRAPH,SIGNALS,SPEED_BREAKERS,ENTITY_DIMS,actorMayAdvance,getSignalPhase} from './brain.js';
import {createDriverProfile,createDriverMemory,createBehaviorState,createBehaviorMetrics,summarizeBehaviorMetrics,perceiveNpc,observeDriver,reactionLead,controlNpc,assessLaneChange,noteDriverEvent} from './npc-behavior.js';
import {createRoadsideService} from './roadside-service.js';
import {createNpcHornGate} from './npc-horn.js';
import {assessMotorcycleFilter,assessFilterContinuation,assessFilterReturn,FILTER_LIMITS} from './motorcycle-filter.js';
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n)),finite=Number.isFinite;
const point=o=>o&&finite(o.x)&&finite(o.z);
export const TRAFFIC_LIMITS=Object.freeze({min:0,max:200,default:50,maxSubsteps:10,step:.05});
export const MIXED_TRAFFIC_DISTRIBUTION=Object.freeze([
 ['bike','motorcycle',25],['bike','scooter',18],['car','hatchback',15],['auto','auto',12],['car','suv',8],['car','sedan',6],['auto','e-rickshaw',4],['car','van',4],['truck','bus',3],['truck','truck',3],['bike','bicycle',2]
]);
const living=type=>['person','cow','dog'].includes(type);
export function seededRandom(seed=42){let s=Number(seed)>>>0;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}
export class TrafficSpatialHash{
 constructor(cell=20){this.cell=cell;this.cells=new Map();this.keys=new Map();this.queries=0;this.candidates=0;}
 key(x,z){return Math.floor(x/this.cell)+','+Math.floor(z/this.cell);}
 add(o){if(!point(o))return;const extent=Math.max(0,o.r||0)+Math.max(0,o.len||0),next=new Set();for(let x=Math.floor((o.x-extent)/this.cell);x<=Math.floor((o.x+extent)/this.cell);x++)for(let z=Math.floor((o.z-extent)/this.cell);z<=Math.floor((o.z+extent)/this.cell);z++)next.add(x+','+z);const old=this.keys.get(o)||new Set();
  for(const k of old)if(!next.has(k)){this.cells.get(k)?.delete(o);if(!this.cells.get(k)?.size)this.cells.delete(k);}
  for(const k of next)if(!old.has(k)){if(!this.cells.has(k))this.cells.set(k,new Set());this.cells.get(k).add(o);}this.keys.set(o,next);
 }
 query(x,z,r){const out=[],seen=new Set();this.queries++;for(let ix=Math.floor((x-r)/this.cell);ix<=Math.floor((x+r)/this.cell);ix++)for(let iz=Math.floor((z-r)/this.cell);iz<=Math.floor((z+r)/this.cell);iz++)for(const o of this.cells.get(ix+','+iz)||[]){if(seen.has(o))continue;seen.add(o);this.candidates++;const range=r+(o.r||0)+(o.len||0);if((o.x-x)**2+(o.z-z)**2<=range*range)out.push(o);}return out;}
}

function capsule(o){const len=Math.max(0,o.len||0),h=o.h||0,dx=Math.sin(h)*len,dz=Math.cos(h)*len;return [{x:o.x-dx,z:o.z-dz},{x:o.x+dx,z:o.z+dz}];}
function distPointSeg(p,a,b){const dx=b.x-a.x,dz=b.z-a.z,t=clamp(((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz||1),0,1);return Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t);}
const cross=(a,b,c)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
function segmentDist(a,b,c,d){
 const p=cross(a,b,c),q=cross(a,b,d),r=cross(c,d,a),s=cross(c,d,b);
 if(p*q<0&&r*s<0)return 0;
 return Math.min(distPointSeg(a,c,d),distPointSeg(b,c,d),distPointSeg(c,a,b),distPointSeg(d,a,b));
}
export function trafficClearance(a,b){const [p,q]=capsule(a),[r,s]=capsule(b);return segmentDist(p,q,r,s)-(a.r||.5)-(b.r||.5);}
function locus(graph,edge,dir,lane,type){
 const from=dir===1?edge.a:edge.b,to=dir===1?edge.b:edge.a,a=graph.nodes[from],b=graph.nodes[to];
 const length=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/(length||1),uz=(b.z-a.z)/(length||1),lanes=Math.max(1,Math.floor((edge.lanes||2)/2)),laneWidth=edge.halfWidth/lanes;
 const offset=living(type)?edge.halfWidth-.6:laneWidth*(clamp(lane,0,lanes-1)+.5);
 const start=Math.min(length*.25,Math.max(4,edge.halfWidth)),end=length-start;
 return{from,to,length,start,end,offset,ux,uz,h:Math.atan2(ux,uz),a,b,at(s){return{x:a.x+ux*s+uz*offset,z:a.z+uz*s-ux*offset,h:Math.atan2(ux,uz)}}};
}
function connector(old,next){
 const a=old.at(old.end),b=next.at(next.start),d=Math.hypot(b.x-a.x,b.z-a.z),bend=Math.min(d*.5,6);
 const ca={x:a.x+old.ux*bend,z:a.z+old.uz*bend},cb={x:b.x-next.ux*bend,z:b.z-next.uz*bend};
 let last=a,length=0;const points=[{...a,s:0}];
 for(let i=1;i<=12;i++){const t=i/12,k=1-t,p={x:k**3*a.x+3*k*k*t*ca.x+3*k*t*t*cb.x+t**3*b.x,z:k**3*a.z+3*k*k*t*ca.z+3*k*t*t*cb.z+t**3*b.z};const span=Math.hypot(p.x-last.x,p.z-last.z);length+=span;points.push({...p,s:length,h:span>.001?Math.atan2(p.x-last.x,p.z-last.z):next.h});last=p;}
 return{length:Math.max(.01,length),at(s){const i=points.findIndex(p=>p.s>=s);if(i<=0||i<0)return i===0?points[0]:points[points.length-1];const a=points[i-1],b=points[i],t=clamp((s-a.s)/(b.s-a.s||1),0,1);return{x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,h:b.h}}};
}
function directionOf(e,node){return e.a===node?1:-1;}
const axisFor=l=>Math.abs(l.ux)>Math.abs(l.uz)?'ew':'ns';
const external=(o)=>point(o)&&finite(o.r)&&o.r>0;
export function createTrafficManager({graph=GRAPH,seed=42,target=TRAFFIC_LIMITS.default,signals=SIGNALS,breakers=SPEED_BREAKERS,resolveVehicle=null,roadsideStops=false,motorcycleFiltering=false,intersectionController=null}={}){
 if(!Array.isArray(graph?.edges)||!graph.edges.length||!Array.isArray(graph?.nodes)||!graph.adj)throw new Error('Traffic requires city graph');
 const actors=[],reservations=new Map(),bySignal=new Map();let config={motorcyclePct:25,aggression:.45,laneDiscipline:.8,violationFrequency:0,patience:.5,compliance:.5,overtaking:.5,reactionVariability:.5,roadsideStopping:roadsideStops?1:0,hornFrequency:.45,filtering:motorcycleFiltering?1:0};let rng=seededRandom(seed),nextId=1,goal=clamp(Math.round(finite(target)?target:50),0,200),accumulator=0,ticks=0,checks=0,simClock=0,metrics={occupiedCells:0,maxCellOccupancy:0,queries:0,candidates:0,averageCandidates:0};
 let horn=createNpcHornGate({seed,frequency:config.hornFrequency});const hornEvents=[];
 const roadside=createRoadsideService({graph,breakers});
 let behaviorMetrics=createBehaviorMetrics(),externalVetoes=0,completedLaneChanges=0,filtersStarted=0,filtersCompleted=0,filtersRejected=0;
 let authority=null,controlledNodes=new Map();
 function setAuthority(controller){if(controller===authority)return;authority=controller||null;controlledNodes=new Map((authority?.registry||[]).filter(j=>j.signal).map(j=>[j.id,j]));}
 setAuthority(intersectionController);
 const controlledApproach=(node,edge)=>controlledNodes.get(node)?.approaches.find(p=>p.edge===edge);
 const reservationFor=node=>typeof authority?.reservationFor==='function'?authority.reservationFor(node):authority?.snapshot?.(node)?.reservation??null;
 function cancelControlled(a){if(a.controlledNode!=null)authority?.cancelReservation?.(a.controlledNode,a.id);a.controlledNode=null;a.reservedNode=null;}
 for(const n of graph.nodes){const sig=signals.find(s=>Math.hypot(s.x-n.x,s.z-n.z)<.2);if(sig)bySignal.set(n.id,sig);}
 function removeActor(a){const i=actors.indexOf(a);if(i<0)return;if(a.controlledNode!=null)cancelControlled(a);actors.splice(i,1);roadside.remove(a);for(const [node,id] of reservations)if(id===a.id)reservations.delete(node);}
 // With no player position (unit/headless setup), shrinking is immediate;
 // in the live city, retire only distant actors, never pop visible vehicles.
 let lastEgo=null;
 function trimPopulation(ego){if(actors.length<=goal)return;if(!point(ego)){for(let i=actors.length-1;i>=0&&actors.length>goal;i--){const a=actors[i];if(a.controlledNode!=null)continue;removeActor(a);}return;}const candidates=actors.map(a=>({a,d:point(ego)?Math.hypot(a.x-ego.x,a.z-ego.z):Infinity})).sort((a,b)=>b.d-a.d||b.a.id.localeCompare(a.a.id));for(const {a,d} of candidates){if(actors.length<=goal)break;if(d>(config.retireDistance||155)&&a.controlledNode==null)removeActor(a);}}
 function setTarget(n){if(finite(n))goal=clamp(Math.round(n),0,200);trimPopulation(lastEgo);return goal;}

 function fraction(n,fallback){return finite(n)?clamp(n>1?n/100:n,0,1):fallback;}
 function configuredProfile(base){
   const agg=config.aggression-.45,pat=config.patience-.5,comp=config.compliance-.5,ov=config.overtaking-.5;
   return Object.freeze({...base,aggression:clamp(base.aggression+agg*.45,0,1),desired:clamp(base.desired*(1+agg*.18),1,base.physical.maxSpeed),headway:clamp(base.headway*(1+pat*.28-agg*.13),.9,3),patience:base.patience*(1+pat*.8),patienceTrait:clamp(base.patienceTrait+pat*.5,0,1),overtakingPreference:clamp(base.overtakingPreference+ov*.65,0,1),ruleCompliance:clamp(base.ruleCompliance+comp*.5,0,1),indicatorUsage:clamp(base.indicatorUsage+comp*.35,0,1),laneDiscipline:clamp(base.laneDiscipline+(config.laneDiscipline-.8)*.65,0,1),reactionTime:clamp(.72+(base.reactionTime-.72)*(.5+config.reactionVariability),.35,1.4)});
 }
 function setConfig(prefs={}){if(finite(prefs.target))setTarget(prefs.target);if(finite(prefs.cellSize))config.cellSize=clamp(prefs.cellSize,12,32);for(const key of ['spawnDistance','retireDistance'])if(finite(prefs[key]))config[key]=clamp(prefs[key],80,500);if(finite(prefs.motorcyclePct))config.motorcyclePct=clamp(prefs.motorcyclePct,0,100);for(const k of ['aggression','laneDiscipline','violationFrequency','patience','compliance','overtaking','reactionVariability','roadsideStopping','hornFrequency','filtering'])config[k]=fraction(prefs[k],config[k]);horn.setFrequency(config.hornFrequency);for(const a of actors){a.driver=configuredProfile(a.baseDriver);a.memory.reactionTime=a.driver.reactionTime;}return{...config,target:goal};}
 function modelType(){
  const roll=rng()*100;if(roll<config.motorcyclePct)return MIXED_TRAFFIC_DISTRIBUTION[0];
  let other=(roll-config.motorcyclePct)/(100-config.motorcyclePct||1)*75;
  for(const v of MIXED_TRAFFIC_DISTRIBUTION.slice(1)){if(other<v[2])return v;other-=v[2];}return MIXED_TRAFFIC_DISTRIBUTION.at(-1);
 }
 // Stable Dijkstra route between actual city nodes, then a new journey when
 // the destination is reached. Drivers never teleport or replace themselves.
 function pathBetween(from,to){if(from===to)return[];const cost=Array(graph.nodes.length).fill(Infinity),previous=Array(graph.nodes.length);cost[from]=0;const visited=new Set();
  for(let i=0;i<graph.nodes.length;i++){let node=-1,best=Infinity;for(let j=0;j<cost.length;j++)if(!visited.has(j)&&cost[j]<best){node=j;best=cost[j];}if(node<0)break;if(node===to)break;visited.add(node);
   for(const a of graph.adj[node]||[]){const edge=graph.edges[a.edge],weight=(edge.length||Math.hypot(graph.nodes[node].x-graph.nodes[a.to].x,graph.nodes[node].z-graph.nodes[a.to].z))/(edge.speed||8),n=best+weight;if(n<cost[a.to]){cost[a.to]=n;previous[a.to]={node,opt:a};}}
  }
  if(!previous[to])return[];const path=[];let at=to;while(at!==from){const p=previous[at];if(!p)return[];path.unshift(p.opt);at=p.node;}return path;
 }
 function destinationName(id){const n=graph.nodes[id],edges=(graph.adj[id]||[]).map(a=>graph.edges[a.edge]?.district).filter(Boolean);return n.district||edges[0]||('Junction '+id);}
 function assignJourney(a,origin){const n=graph.nodes[origin],candidates=graph.nodes.filter(p=>p.id!==origin&&Math.hypot(p.x-n.x,p.z-n.z)>90);const pool=candidates.length?candidates:graph.nodes.filter(p=>p.id!==origin),chosen=pool[Math.floor(rng()*pool.length)];const destination=chosen?.id??origin;a.journey={origin,destination,originName:destinationName(origin),destinationName:destinationName(destination),completed:a.journey?.completed||0,path:pathBetween(origin,destination)};}
 function reset(newSeed=seed){seed=Number(newSeed)>>>0;rng=seededRandom(seed);actors.length=0;reservations.clear();roadside.reset();horn=createNpcHornGate({seed,frequency:config.hornFrequency});hornEvents.length=0;nextId=1;accumulator=0;ticks=0;checks=0;simClock=0;lastEgo=null;behaviorMetrics=createBehaviorMetrics();externalVetoes=completedLaneChanges=filtersStarted=filtersCompleted=filtersRejected=0;metrics={occupiedCells:0,maxCellOccupancy:0,queries:0,candidates:0,averageCandidates:0};}
 function pickEdge(actor,controlled=false){
  const at=actor.track.to;if(!actor.journey||actor.journey.destination===at){if(actor.journey)actor.journey.completed++;assignJourney(actor,at);}
  let opt=actor.journey.path.shift();
  if(!opt||(controlled&&opt.edge===actor.edge)||!(graph.adj[at]||[]).some(a=>a.edge===opt.edge)){const options=(graph.adj[at]||[]).filter(o=>o.edge!==actor.edge),list=options.length?options:(graph.adj[at]||[]);if(!list.length)return null;opt=list[Math.floor(rng()*list.length)];actor.journey.path=pathBetween(opt.to,actor.journey.destination);}
  const edge=graph.edges[opt.edge],dir=directionOf(edge,at),lane=clamp(actor.lane,0,Math.max(0,Math.floor((edge.lanes||2)/2)-1));
  return{edge:opt.edge,dir,lane,track:locus(graph,edge,dir,lane,actor.type)};
 }
 function occupied(candidate,hash,ego,exclude=null,padding=.4){
   if(point(ego)&&finite(ego.h)&&!actorMayAdvance(ego,exclude||candidate,candidate.x,candidate.z,candidate.h))return true;
   for(const o of hash.query(candidate.x,candidate.z,10)){if(o===exclude)continue;checks++;if(trafficClearance(candidate,o)<padding)return true;}
   return false;
 }
 function trySpawn(hash,ego,minRadius=config.spawnDistance||155,focus=null){
  for(let tries=0;tries<24;tries++){
   const edgeId=focus?.edge??Math.floor(rng()*graph.edges.length),edge=graph.edges[edgeId],dir=focus?.dir??(rng()<.5?-1:1),[type,variant]=modelType(),resolved=resolveVehicle?.(type,variant,'npc-'+nextId),dim=resolved&&Number.isFinite(resolved.r)&&resolved.r>0&&Number.isFinite(resolved.len)&&resolved.len>=0&&Number.isFinite(resolved.height)&&resolved.height>0?resolved:ENTITY_DIMS[type],laneCount=Math.max(1,Math.floor((edge.lanes||2)/2)),lane=rng()<config.laneDiscipline?laneCount-1:Math.floor(rng()*laneCount),track=locus(graph,edge,dir,lane,type);
   const margin=dim.r+dim.len+1,lo=Math.max(track.start,controlledApproach(track.from,edgeId)?.stopDistance||0)+margin,hi=Math.min(track.end,track.length-(controlledApproach(track.to,edgeId)?.stopDistance||0))-margin;if(hi<=lo)continue;
   const progress=lo+(hi-lo)*rng(),p=track.at(progress),legacyDesiredDraw=rng(),baseDriver=createDriverProfile({seed,id:'npc-'+nextId,type,variant}),driver=configuredProfile(baseDriver),desired=driver.desired,a={...p,id:'npc-'+nextId,managedTraffic:true,category:'movingVehicle',type,variant,registryId:resolved?.registryId||null,r:dim.r,len:dim.len,height:dim.height,edge:edgeId,dir,lane,track,progress,speed:Math.min(desired,edge.speed||8)*(.6+.35*rng()),baseDriver,driver,memory:createDriverMemory(driver),behavior:createBehaviorState(),phase:'road',next:null,turn:null,reservedNode:null,vx:0,vz:0,state:'cruise',change:null,followTime:0,indicator:null,braking:false};
   // Preserve Phase01 spawn/journey RNG stream; behavior has its own seeded stream.
   for(let draw=0;draw<12;draw++)rng();
   if(point(ego)&&Math.hypot(a.x-ego.x,a.z-ego.z)<minRadius)continue;
   if(focus&&((a.x-ego.x)*Math.sin(ego.h)+(a.z-ego.z)*Math.cos(ego.h)<22||Math.hypot(a.x-ego.x,a.z-ego.z)>165))continue;
   if(occupied(a,hash,null,null,focus?5:1.15))continue;
   nextId++;assignJourney(a,track.to);a.prevX=a.x;a.prevZ=a.z;a.prevH=a.h;a.vx=Math.sin(a.h)*a.speed;a.vz=Math.cos(a.h)*a.speed;actors.push(a);hash.add(a);return true;
  }
  return false;
 }
 function candidate(a,ds,dt=.1){if(a.phase==='turn')return a.turn.at(Math.min(a.turn.length,a.progress+ds));const nextS=Math.min(a.track.end,a.progress+ds),p=a.track.at(nextS);if(!a.change)return p;const f=clamp((a.change.elapsed+dt)/a.change.duration,0,1),ease=f*f*(3-2*f),q=a.change.track.at(nextS);const x=p.x+(q.x-p.x)*ease,z=p.z+(q.z-p.z)*ease;return{x,z,h:Math.hypot(x-a.x,z-a.z)>.001?Math.atan2(x-a.x,z-a.z):a.h};}
 function maybeChangeLane(a,hash,ego,reason,dt,lead,desired,now){
  if(a.change||a.phase!=='road'||a.reservedNode!==null)return;
  if(reason!=='following'){a.followTime=0;return;}
  a.followTime+=dt;
  const edge=graph.edges[a.edge],lanes=Math.floor((edge.lanes||2)/2);
  if(lanes<2||a.progress-a.track.start<10||a.track.end-a.progress<26||a.followTime<a.driver.patience*(.7+.6*config.laneDiscipline)||a.driver.overtakingPreference<.27)return;
  const lane=a.lane===0?1:0,track=locus(graph,edge,a.dir,lane,a.type),p=track.at(a.progress),s=Math.sin(p.h),c=Math.cos(p.h),ext=a.r+a.len;
  if(occupied({...a,...p},hash,ego,a,.8))return;
  for(const b of hash.query(p.x,p.z,20)){if(b===a)continue;const dx=b.x-p.x,dz=b.z-p.z,f=dx*s+dz*c,l=Math.abs(dx*c-dz*s),be=(b.r||.5)+(b.len||0);
   if(l<a.r+(b.r||.5)+.5&&Math.abs(f)<ext+be+a.driver.gapAcceptance+(f<0?Math.hypot(b.vx||0,b.vz||0)*a.driver.reactionTime:a.speed*a.driver.headway))return;
  }
  if(point(ego)&&Math.hypot(ego.x-p.x,ego.z-p.z)<8)return;
  const target=perceiveNpc({...a,...p},hash.query(p.x,p.z,26)),decision=assessLaneChange(a.driver,a.memory,{now,speed:a.speed,currentLead:lead,targetLead:target.lead,targetRear:target.rear,desiredSpeed:desired,distanceToJunction:a.track.end-a.progress,metrics:behaviorMetrics});a.debug={...a.debug,laneEvaluation:decision.reason};if(!decision.allowed)return;
  a.change={lane,track,elapsed:0,duration:decision.duration};a.indicator=decision.indicator?(lane>a.lane?'left':'right'):null;
 }

 function filterPose(a,ds){
  const f=a.filter,p=a.track.at(a.progress+ds),elapsed=f.travel+ds,ratio=clamp(elapsed/f.length,0,1),ease=ratio*ratio*(3-2*ratio),offset=f.from+(f.to-f.from)*ease,derivative=(f.to-f.from)*6*ratio*(1-ratio)/f.length;
  const ux=a.track.ux,uz=a.track.uz;const h=Math.atan2(ux+uz*derivative,uz-ux*derivative),width=graph.edges[a.edge].halfWidth/Math.max(1,Math.floor(graph.edges[a.edge].lanes/2)),side=a.r+a.len*Math.abs(Math.sin(h-a.track.h)),valid=offset-side>=a.lane*width+.18&&offset+side<=(a.lane+1)*width-.18;return{x:p.x+uz*(offset-a.track.offset),z:p.z-ux*(offset-a.track.offset),h,valid};
 }
 function filterPlan(a,hash,ego,now,reason,crossingAhead=null){
  if(!a.filter&&(!config.filtering||reason!=='following'||a.followTime<1||a.roadside||a.change||a.speed>2.6||now-(a.lastFilterAt??-Infinity)<FILTER_LIMITS.cooldown))return null;
  if(a.type!=='bike'||a.variant==='bicycle'||a.phase!=='road')return null;
  const neighbors=hash.query(a.x,a.z,30);
  // If ego is nearby and lacks a trustworthy capsule, fail closed, not assume a small footprint.
  if(point(ego)&&Math.hypot(a.x-ego.x,a.z-ego.z)<30)neighbors.push(ego);
  const crossingDistance=Math.min(a.track.end-a.progress,crossingAhead?.(a)??Infinity,...breakers.map(b=>{const dx=b.x-a.x,dz=b.z-a.z,f=dx*a.track.ux+dz*a.track.uz,l=Math.abs(dx*a.track.uz-dz*a.track.ux);return f>0&&l<graph.edges[a.edge].halfWidth?f:Infinity;}));
  const input={actor:a,neighbors,edge:graph.edges[a.edge],now,crossingDistance,queryRadius:30,lastFilterAt:a.lastFilterAt??-Infinity};
  const offset=(a.x-a.track.a.x)*a.track.uz-(a.z-a.track.a.z)*a.track.ux;
  if(!a.filter){
   const plan=assessMotorcycleFilter(input);if(!plan.allowed){filtersRejected++;a.lastFilterAt=now-8;return null;}
   a.filter={stage:'shift',from:offset,to:plan.targetOffset,length:Math.max(2,plan.passSpeed*plan.duration),travel:0,leadId:plan.leadId,passSpeed:plan.passSpeed};filtersStarted++;
   return {cap:plan.passSpeed};
  }
  const f=a.filter;
  if(f.stage==='pass'){
   const lead=neighbors.find(b=>b.id===f.leadId),ahead=lead&&(lead.x-a.x)*a.track.ux+(lead.z-a.z)*a.track.uz;
   if(!lead||ahead<-(a.r+a.len+(lead.r||0)+(lead.len||0)+2)||crossingDistance<40){
    const plan=assessFilterReturn(input);if(plan.allowed){a.filter={...f,stage:'return',from:offset,to:plan.targetOffset,length:Math.max(2,plan.duration*plan.passSpeed),travel:0};return {cap:plan.passSpeed};}
   }
   const cont=assessFilterContinuation(input,f.to);return {cap:cont.allowed&&crossingDistance>25?f.passSpeed:0};
  }
  const cont=f.stage==='return'?assessFilterReturn(input):assessFilterContinuation(input,f.to);return {cap:cont.allowed?f.passSpeed:0};
 }
 function advanceFilter(a,ds,now){
  const f=a.filter;if(!f)return;f.travel+=ds;
  if(f.travel+1e-6>=f.length){
   if(f.stage==='shift'){f.stage='pass';f.from=f.to;f.travel=f.length;}
   else if(f.stage==='return'){a.filter=null;a.lastFilterAt=now;filtersCompleted++;noteDriverEvent(a.memory,'overtake',now);}
  }
 }
 function safeSpeed(a,hash,ego,sceneTime,signalsOn,dt){
  const d=a.driver,s=Math.sin(a.h),c=Math.cos(a.h),extent=a.r+a.len;let desired=Math.min(d.desired*(.9+.2*config.aggression),(graph.edges[a.edge].speed||8)*(d.riskDraw<config.violationFrequency*(1-d.ruleCompliance)?1.08:1)),boundary=Infinity,reason='cruise',leaderAhead=false,immediateLead=null;
  if(a.phase==='turn')desired=Math.min(desired,living(a.type)?1.5:4.0);
  const neighbors=hash.query(a.x,a.z,Math.min(34,12+a.speed*2.1));
  const perception=perceiveNpc(a,a.phase==='turn'?neighbors.filter(b=>!b.track):neighbors);
  for(const b of neighbors){
   if(b===a||a.filter&&b.id===a.filter.leadId)continue;
   // A vehicle stopped on an intersecting or opposing approach is not our
   // longitudinal leader. Junction reservation handles right-of-way; the
   // exact capsule candidate test still rejects actual cross-traffic overlap.
   if(b.track&&a.phase==='road'&&b.phase==='road'&&(b.edge!==a.edge||b.dir!==a.dir))continue;
   if(b.track&&a.phase==='turn')continue;
   checks++;const dx=b.x-a.x,dz=b.z-a.z,forward=dx*s+dz*c,lateral=Math.abs(dx*c-dz*s),bh=(b.h||0)-a.h,bfront=(b.r||.5)+Math.abs(Math.cos(bh))*(b.len||0),bside=(b.r||.5)+Math.abs(Math.sin(bh))*(b.len||0);
   if(forward<=0||lateral>a.r+bside+.45)continue;
   if(a.phase==='road'&&b.phase==='road'&&b.edge===a.edge&&b.dir===a.dir&&b.progress>a.progress+.05)leaderAhead=true;
   const gap=forward-extent-bfront;if(gap>25)continue;
   const targetSpeed=Math.min(Math.sqrt(2*d.brake*Math.max(0,gap-d.minGap)),Math.max(0,(gap-d.minGap)/(d.headway*(1.15-.3*config.aggression))));
   if(targetSpeed<desired)reason='following';
   if(!immediateLead||gap<immediateLead.gap)immediateLead={id:b.id,actor:b,gap,speed:(b.vx||0)*s+(b.vz||0)*c};
   boundary=Math.min(boundary,Math.max(0,gap-d.minGap));
  }
  for(const b of breakers)if(Math.hypot(b.x-a.x,b.z-a.z)<9&&!living(a.type)){desired=Math.min(desired,b.targetSpeed||3.3);if(reason==='cruise')reason='speed breaker';}
  if(point(ego)&&Math.hypot(ego.x-a.x,ego.z-a.z)<18){
   const dx=ego.x-a.x,dz=ego.z-a.z,f=dx*s+dz*c,l=Math.abs(dx*c-dz*s);
   if(f>0&&l<a.r+2){const gap=f-extent-3.8;desired=Math.min(desired,Math.max(0,(gap-d.minGap)/(d.headway*(1.15-.3*config.aggression))));boundary=Math.min(boundary,Math.max(0,gap-d.minGap));reason='yield ego';}
  }
  if(a.phase==='road'){
   const remain=a.track.end-a.progress,approach=controlledApproach(a.track.to,a.edge);
   if(approach){
    const node=a.track.to,markedLine=a.track.length-approach.stopDistance,stopline=Math.max(0,markedLine-a.progress-extent-.75);
    // Choose an actual, supported outgoing movement while approaching;
    // no U-turn at controlled intersections unless the registry explicitly supports it.
    if(!a.next&&stopline<Math.max(30,a.speed*3))a.next=pickEdge(a,true);
    const existing=reservationFor(node),held=existing?.actorId===String(a.id),committed=held&&(existing.entered||a.progress+extent>markedLine+.001&&a.controlledNode===node);
    if(a.controlledNode===node&&!held){a.controlledNode=null;a.reservedNode=null;}
    if(held&&!committed&&leaderAhead){cancelControlled(a);}
    const phase=a.next?authority.phaseForApproach(node,a.edge,a.next.edge):authority.phaseForApproach(node,a.edge);
    if(held&&!committed&&phase?.phase!=='green')cancelControlled(a);
    let granted=committed,reasonCode=phase?.phase==='green'?'merge queue':'signal queue';
    if(!granted&&phase?.phase==='green'&&stopline<5&&!a.filter&&!a.change&&!a.roadside&&!leaderAhead&&a.next&&(a.reservedNode==null||a.reservedNode===node)){
     // Check the actual outgoing lane through and beyond its marked crossing.
     // Exact geometry/ego guard is still used again for every motion.
     const t=a.next.track,outApproach=controlledApproach(node,a.next.edge),end=Math.min(t.end,Math.max(t.start,outApproach?.stopDistance||0)+extent+6);
     let through=true;for(let k=t.start;k<end+1e-6;k+=2){const p=t.at(Math.min(k,end));if(occupied({...a,...p},hash,ego,a,.8)){through=false;break;}}
     if(through&&occupied({...a,...t.at(end)},hash,ego,a,.8))through=false;
     const grant=authority.reserve({nodeId:node,inEdge:a.edge,outEdge:a.next.edge,actorId:a.id,downstreamClear:through});
     granted=!!grant?.allowed;if(granted){a.controlledNode=node;a.reservedNode=node;a.reservedAt=ticks;}else if(grant?.reason==='signal')reasonCode='signal queue';
    }
    if(granted){a.controlledNode=node;a.reservedNode=node;}
    else{desired=Math.min(desired,Math.sqrt(2*d.brake*stopline));boundary=Math.min(boundary,stopline);if(stopline<8+a.speed*2)reason=reasonCode;}
    a.intersection={node,inEdge:a.edge,outEdge:a.next?.edge??null,phase:phase?.phase??'red',granted,committed,stopDistance:stopline};
   }else{
   a.intersection=null;const stopline=Math.max(0,remain-extent-.75);
   const sig=bySignal.get(a.track.to),red=signalsOn&&sig&&getSignalPhase(sig,sceneTime,axisFor(a.track)).phase!=='green';
   // A queued follower cannot preempt the lead vehicle's reservation.
   // This avoids a common circular wait: rear actor owns junction, lead
   // actor cannot enter, and the owner is physically blocked by the lead.
   if(a.reservedNode===a.track.to&&leaderAhead){if(reservations.get(a.reservedNode)===a.id)reservations.delete(a.reservedNode);a.reservedNode=null;}
   if(a.reservedNode===a.track.to){/* already committed to intersection */}
   else if(red){desired=Math.min(desired,Math.sqrt(2*d.brake*stopline));boundary=Math.min(boundary,stopline);if(stopline<8+a.speed*2)reason='signal queue';}
   else if(remain<extent+Math.max(9,a.speed*2.5)){
    if(!a.next)a.next=pickEdge(a);
    const owner=reservations.get(a.track.to);
    const onward=a.next&&a.next.track.at(a.next.track.start),clearExit=a.next&&a.next.track.at(Math.min(a.next.track.end,a.next.track.start+extent+4));
    const merged=onward&&clearExit&&!occupied({...a,...onward},hash,null,a,.8)&&!occupied({...a,...clearExit},hash,null,a,.8);
    if(stopline<5.0&&!a.filter&&!leaderAhead&&a.reservedNode===null&&(owner===undefined||owner===a.id)&&merged){reservations.set(a.track.to,a.id);a.reservedNode=a.track.to;a.reservedAt=ticks;}
    else{desired=Math.min(desired,Math.sqrt(2*d.brake*stopline));boundary=Math.min(boundary,stopline);reason='merge queue';}
   }
   }
  }
  return {desired:Math.max(0,desired),boundary,reason,immediateLead,perception};
 }
 function stepOne(dt,ego,blockers,sceneTime,signalsOn,crossingConstraint=null,crossingAhead=null,intersectionUpdate=true,activeCrossings=null){
  trimPopulation(ego);const hash=new TrafficSpatialHash(config.cellSize||20);for(const o of blockers)if(external(o))hash.add(o);for(const a of actors)hash.add(a);
  // Fill density gradually on sparse networks; no actor recycling tied to camera.
  const budget=Math.max(0,Math.min(16,goal-actors.length));
  for(let i=0;i<budget;i++)if(!trySpawn(hash,ego))break;
  if(authority&&intersectionUpdate)authority.update({simTime:simClock,actors:[...actors,...blockers],ego,activeCrossings});
  for(const a of actors){
   a.prevX=a.x;a.prevZ=a.z;a.prevH=a.h;
   if(a.controlledNode!=null&&reservationFor(a.controlledNode)?.actorId!==String(a.id)){a.controlledNode=null;a.reservedNode=null;}
   if(a.controlledNode==null&&a.reservedNode===a.track.to&&a.phase==='road'&&a.speed<.05&&ticks-(a.reservedAt??ticks)>120){if(reservations.get(a.reservedNode)===a.id)reservations.delete(a.reservedNode);a.reservedNode=null;}
   if(a.controlledNode==null&&a.reservedNode!==null&&a.phase==='road'&&a.track.from===a.reservedNode&&a.track.to!==a.reservedNode&&a.progress>a.track.start+a.len+a.r+2){if(reservations.get(a.reservedNode)===a.id)reservations.delete(a.reservedNode);a.reservedNode=null;}
   let {desired,boundary,reason,immediateLead,perception}=safeSpeed(a,hash,ego,sceneTime,signalsOn,dt),driver=a.driver;
   const crossingStop=crossingConstraint?.(a)??Infinity;if(Number.isFinite(crossingStop)){boundary=Math.min(boundary,crossingStop);desired=Math.min(desired,Math.sqrt(2*driver.brake*Math.max(0,crossingStop)));if(crossingStop<8+a.speed*2)reason='yield crossing';}
   const now=simClock,service=(config.roadsideStopping>0||a.roadside)?roadside.plan(a,{dt,now,query:(x,z,r)=>hash.query(x,z,r),canOccupy:p=>!occupied(p,hash,ego,a,.35)}):null;
   if(service?.active){desired=Math.min(desired,service.speedCap);boundary=Math.min(boundary,service.boundary);a.indicator=service.indicator;reason='roadside '+service.state;}else if(a.hadRoadside&&!a.change)a.indicator=null;
   a.hadRoadside=!!service?.active;
   observeDriver(a.memory,perception,now,{speed:a.speed,routeIntent:a.journey?.destination});
   const delayed=a.filter||a.phase==='turn'||a.reservedNode===a.track.to&&!immediateLead?null:reactionLead(a.memory,now);
   const filter=!service?.active?filterPlan(a,hash,ego,now,reason,crossingAhead):null;
   if(filter){desired=Math.min(desired,filter.cap);if(filter.cap===0)boundary=0;reason='filter '+a.filter.stage;}
   if(!service?.active&&!a.filter)maybeChangeLane(a,hash,ego,reason,dt,immediateLead,desired,now);
   const command=controlNpc(driver,a.behavior,{speed:a.speed,desiredSpeed:desired,delayedLead:delayed,immediateLead,stopDistance:boundary,dt,metrics:behaviorMetrics,candidates:perception.candidates,observations:perception.observations.length});
   if(reason==='following'&&!command.emergency&&!service?.active&&immediateLead?.actor?.change&&perception.crossings.length===0){
    const other=immediateLead.actor,closing=a.speed-immediateLead.speed,ttc=closing>.1?immediateLead.gap/closing:Infinity;
    if(closing>1&&ttc>1.2&&ttc<3.5){const event=horn.evaluate({now,actor:a,other,kind:'moving-conflict',conflict:true,unavoidable:false,crossing:false});if(event){noteDriverEvent(a.memory,'horn',now);hornEvents.push(event);if(hornEvents.length>12)hornEvents.shift();}}
   }
   a.braking=command.acceleration<-.15;const previousSpeed=a.speed;a.debug={leadId:immediateLead?.id??null,leadGap:immediateLead?.gap??null,desiredGap:command.desiredGap,commandAcceleration:command.acceleration,actualAcceleration:0,commandReason:command.reason,laneEvaluation:a.debug?.laneEvaluation??null};
   let delta=command.travel,finish=a.phase==='road'?a.track.end-a.progress:a.turn.length-a.progress;
   if(finish<.001){
    if(a.filter){a.speed=a.vx=a.vz=0;a.state='filter waiting';continue;}
    if(a.phase==='road'){
     if(a.reservedNode!==a.track.to||!a.next){a.speed=a.vx=a.vz=0;a.state='merge queue';continue;}
     a.turn=connector(a.track,a.next.track);a.phase='turn';a.progress=0;
    }else{a.edge=a.next.edge;a.dir=a.next.dir;a.lane=a.next.lane;a.track=a.next.track;a.next=null;a.turn=null;a.phase='road';a.progress=a.track.start;}
    finish=a.phase==='road'?a.track.end-a.progress:a.turn.length-a.progress;
   }
   delta=Math.max(0,Math.min(delta,finish));
   // Candidate position is derived along the selected graph edge or connector.
   // Collision rejection remains bounded by the spatial hash and fixed substeps.
   const p=a.filter?filterPose(a,delta):service?.active?roadside.candidate(a,a.progress+delta)||candidate(a,delta,dt):candidate(a,delta,dt);
   if(delta>1e-6&&p.valid!==false&&!occupied({...a,...p},hash,ego,a,.2)){a.progress+=delta;a.x=p.x;a.z=p.z;a.h=p.h;a.speed=Math.min(command.speed,2*delta/dt);a.debug.actualAcceleration=(a.speed-previousSpeed)/dt;a.vx=Math.sin(a.h)*a.speed;a.vz=Math.cos(a.h)*a.speed;a.state=a.change?'lane change':reason;if(a.change){a.change.elapsed+=dt;if(a.change.elapsed>=a.change.duration){a.lane=a.change.lane;a.track=a.change.track;if(a.next&&controlledApproach(a.track.to,a.edge)){const e=graph.edges[a.next.edge],lane=clamp(a.lane,0,Math.max(0,Math.floor((e.lanes||2)/2)-1));a.next={...a.next,lane,track:locus(graph,e,a.next.dir,lane,a.type)};}a.change=null;a.indicator=null;a.followTime=0;noteDriverEvent(a.memory,'lane-change',now);completedLaneChanges++;}}if(a.filter)advanceFilter(a,delta,now);if(service?.active)roadside.onMove(a,a.progress);hash.add(a);}
   else{if(delta>1e-6){externalVetoes++;if(a.change){noteDriverEvent(a.memory,'maneuver-failed',now);}}a.speed=a.vx=a.vz=0;a.debug.actualAcceleration=-previousSpeed/dt;a.behavior.acceleration=0;a.state=delta>1e-6?'yield obstacle':reason;}
  }
  metrics={occupiedCells:hash.cells.size,maxCellOccupancy:Math.max(0,...Array.from(hash.cells.values(),s=>s.size)),queries:hash.queries,candidates:hash.candidates,averageCandidates:hash.queries?hash.candidates/hash.queries:0};ticks++;
 }
 function prime({ego=null,opening=false,blockers=[],intersectionController:provider=authority}={}){setAuthority(provider);lastEgo=point(ego)?{x:ego.x,z:ego.z}:null;const hash=new TrafficSpatialHash(config.cellSize||20);for(const o of blockers)if(external(o))hash.add(o);for(const a of actors)hash.add(a);
  // Called before first rendered frame: populate the whole graph while
  // respecting an immediate player exclusion. Later births are offscreen.
  if(opening&&ego&&goal>=50){
    // Populate legal lanes at launch only. Keep normal journey and signal logic.
    const edge=graph.edges.findIndex(e=>[graph.nodes[e.a],graph.nodes[e.b]].every(n=>n.z===-160&&n.x<=-160));
    if(edge>=0){
      const e=graph.edges[edge],east=graph.nodes[e.a].x<graph.nodes[e.b].x?1:-1;
      const junction=east===1?e.b:e.a;
      for(const dir of [-east,-east,-east,-east,-east,east,east])trySpawn(hash,ego,20,{edge,dir});
      for(const out of graph.adj[junction]){
        if(out.edge===edge)continue;
        const toward=-directionOf(graph.edges[out.edge],junction);
        for(let i=0;i<3;i++)trySpawn(hash,ego,20,{edge:out.edge,dir:toward});
      }
    }
  }
  const budget=Math.max(0,goal-actors.length);for(let i=0;i<budget;i++)if(!trySpawn(hash,ego,20))break;return actors;}
 function tick(dt,{ego=null,blockers=[],signalsOn=true,simTime=null,crossingConstraint=null,crossingAhead=null,intersectionController:provider=authority,intersectionUpdate=true,activeCrossings=null}={}){
  setAuthority(provider);if(!finite(dt)||dt<=0)return actors;
  lastEgo=point(ego)?{x:ego.x,z:ego.z}:null;
  accumulator=Math.min(TRAFFIC_LIMITS.maxSubsteps*TRAFFIC_LIMITS.step,accumulator+dt);
  checks=0;let n=0;while(accumulator+1e-9>=TRAFFIC_LIMITS.step&&n<TRAFFIC_LIMITS.maxSubsteps){accumulator-=TRAFFIC_LIMITS.step;simClock+=TRAFFIC_LIMITS.step;stepOne(TRAFFIC_LIMITS.step,ego,blockers||[],finite(simTime)?simTime-(accumulator||0):simClock,signalsOn,crossingConstraint,crossingAhead,intersectionUpdate,activeCrossings);n++;}
  return actors;
 }
 function visibleActors(ego,{radius=115,limit=48}={}){if(!point(ego))return [];const r=finite(radius)?Math.max(0,radius):115,n=clamp(Math.round(finite(limit)?limit:48),0,200);return actors.map(a=>({a,d:(a.x-ego.x)**2+(a.z-ego.z)**2})).filter(o=>o.d<=r*r).sort((a,b)=>a.d-b.d||a.a.id.localeCompare(b.a.id)).slice(0,n).map(o=>o.a);}
 return{actors,tick,prime,visibleActors,setTarget,setConfig,reset,drainHornEvents:()=>hornEvents.splice(0),get interpolationAlpha(){return clamp(accumulator/TRAFFIC_LIMITS.step,0,1)},get target(){return goal},getStats(){return{target:goal,actors:actors.length,moving:actors.filter(a=>a.speed>.1).length,queued:actors.filter(a=>a.state.includes('queue')).length,ticks,checks,reservations:reservations.size,controlledReservations:[...controlledNodes.keys()].filter(n=>!!reservationFor(n)).length,byVariant:actors.reduce((counts,a)=>(counts[a.variant]=(counts[a.variant]||0)+1,counts),{}),...metrics,completedJourneys:actors.reduce((sum,a)=>sum+(a.journey?.completed||0),0),byArchetype:actors.reduce((counts,a)=>(counts[a.driver.archetype]=(counts[a.driver.archetype]||0)+1,counts),{}),behavior:{...summarizeBehaviorMetrics(behaviorMetrics),externalVetoes,completedLaneChanges},roadside:roadside.getStats(),horn:horn.stats(),filtering:{started:filtersStarted,completed:filtersCompleted,rejected:filtersRejected,active:actors.filter(a=>a.filter).length}}}};
}
