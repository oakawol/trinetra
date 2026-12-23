// Opt-in logical transport state for TRINETRA's fictional pedestrian system.
// No physical passenger/interior movement or boarding animation is implied.
import {buildRoadsideStops} from './roadside-service.js';
import {planPedestrianRoute} from './urban-pedestrians.js';
const finite=Number.isFinite;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const maxCapacity={auto:2,bus:8}; // toy logical capacity, not vehicle seating specifications
const valid=o=>o&&finite(o.x)&&finite(o.z)&&finite(o.r)&&o.r>0;

export function accessibleServicePoint(graph,stop,vehicle){
 if(!stop||!vehicle||!['auto','bus'].includes(stop.kind)||vehicle.roadside?.state!=='dwell'||vehicle.roadside.stopId!==stop.id)return null;
 if(vehicle.roadside.kind!==stop.kind||!finite(vehicle.speed)||!finite(vehicle.h)||!finite(vehicle.vx)||!finite(vehicle.vz)||Math.abs(vehicle.speed)>.05||Math.hypot(vehicle.vx,vehicle.vz)>.08)return null;
 const edge=graph.edges[stop.edge],A=graph.nodes[stop.dir===1?edge?.a:edge?.b],B=graph.nodes[stop.dir===1?edge?.b:edge?.a];
 if(!A||!B||!valid(vehicle)||vehicle.edge!==stop.edge||vehicle.dir!==stop.dir)return null;
 const length=distance(A,B),ux=(B.x-A.x)/length,uz=(B.z-A.z)/length;if(!(length>0))return null;
 const dx=vehicle.x-stop.x,dz=vehicle.z-stop.z,f=dx*ux+dz*uz,l=dx*uz-dz*ux;
 const yaw=Math.atan2(ux,uz)-(vehicle.h||0);
 if(Math.abs(Math.sin(yaw))>.12||Math.cos(yaw)<.95||Math.abs(f)>1.25)return null;
 // Actual left-side vehicle envelope must lie close to the authored curb;
 // center is NOT a valid point at which to destroy/reveal a pedestrian.
 if(l+vehicle.r>edge.halfWidth-.10||edge.halfWidth-(l+vehicle.r)>1.0)return null;
 const offset=edge.halfWidth+1.15,point={x:stop.x+uz*offset,z:stop.z-ux*offset};
 return {...point,edgeId:stop.edge,dir:stop.dir,stopId:stop.id,kind:stop.kind,ux,uz,sideOffset:offset};
}
function closestSameSideNode(network,point){
 return network.nodes.filter(n=>n.role==='sidewalk'&&n.edgeId===point.edgeId&&Math.abs((n.x-point.x)*point.uz-(n.z-point.z)*point.ux)<.7)
   .sort((a,b)=>distance(a,point)-distance(b,point)||a.id-b.id)[0]||null;
}
export function reanchorPedestrianRoute(actor,network,point){
 const p=actor?.pedestrian;if(!p||!network||!point)return false;
 const origin=closestSameSideNode(network,point);if(!origin||distance(origin,point)>60)return false;
 let to=p.destination;
 if(!Number.isInteger(to)||!network.nodes[to]||network.component[origin.id]!==network.component[to]||to===origin.id){
  to=network.components[network.component[origin.id]].filter(id=>network.nodes[id].role==='sidewalk'&&distance(network.nodes[id],origin)>40).sort((a,b)=>a-b)[0];
 }
 const route=planPedestrianRoute(network,origin.id,to);if(!route?.length)return false;
 // Rejoining point lies directly on the same physical sidewalk as origin.
 // First route segment must remain on that sidewalk; no position teleport
 // to a crosswalk or vehicle interior.
 if(route[0].kind!=='sidewalk')return false;
 p.origin=origin.id;p.originName=origin.district+' sidewalk';p.destination=to;p.route=route;p.step=0;p.stage='walking';p.wait=0;p.crossingId=null;p.crossingDirection=null;
 if(network.nodes[to])p.destinationName=network.nodes[to].district+' sidewalk destination';
 actor.x=point.x;actor.z=point.z;actor.x0=point.x;actor.z0=point.z;actor.h=Math.atan2(point.ux,point.uz);actor.vx=actor.vz=0;
 return true;
}
function nearbyWalker(p,point){
 if(!p?.id||!p.pedestrian||!valid(p)||p.transport||!['walking','dwelling'].includes(p.pedestrian.stage))return false;
 const dx=p.x-point.x,dz=p.z-point.z;
 return Math.abs(dx*point.uz-dz*point.ux)<.50&&Math.abs(dx*point.ux+dz*point.uz)<4.0;
}
// Hosts must call tick before walking updates and skip actors for which
// holdsRoadActor returns true. Ride membership holds the exact actor object.
export function createPedestrianTransport({graph,sidewalk,breakers=[],maxReservations=12,capacity=maxCapacity}={}){
 const stops=new Map(buildRoadsideStops(graph,{breakers}).map(s=>[s.id,s]));
 const pending=new Map(),riders=new Map(),cooldown=new Map(),stats={reserved:0,boarded:0,alighted:0,cancelled:0,expired:0,missingCarrier:0,rejoinDenied:0};
 const holdsRoadActor=id=>pending.has(id);
 const isVehicleProtected=id=>[...riders.values()].some(r=>r.carrierId===id);
 const count=id=>[...pending.values(),...riders.values()].filter(r=>r.carrierId===id).length;
 function clearPending(id,reason,now){const r=pending.get(id);if(!r)return;pending.delete(id);cooldown.set(id,now+8);delete r.actor.transport;r.actor.vx=r.actor.vz=0;if(reason==='expired')stats.expired++;else stats.cancelled++;}
 function reset(){for(const r of pending.values())delete r.actor.transport;for(const r of riders.values())delete r.actor.transport;pending.clear();riders.clear();cooldown.clear();}
 function tick({pedestrians=[],vehicles=[],now,dt,canTransition,canKeepCarrier,canOccupy,removeRoadActor,rejoinRoadActor}={}){
  if(!finite(now)||!finite(dt)||dt<0)return;
  // Missing host hooks means the feature is inert, not fictional completed rides.
  if([canTransition,canKeepCarrier,canOccupy,removeRoadActor,rejoinRoadActor].some(f=>typeof f!=='function'))return;
  const byVehicle=new Map(vehicles.filter(v=>v?.id!=null).map(v=>[v.id,v]));
  const onRoad=new Set(pedestrians.map(p=>p.id));
  const service=[];
  for(const vehicle of vehicles){const stop=stops.get(vehicle.roadside?.stopId),point=accessibleServicePoint(graph,stop,vehicle);if(point)service.push({vehicle,stop,point});}
  // Riders remain owned by this coordinator until a later *actual* accessible dwell.
  // Missing carrier is flagged; there is no fantasy curb teleport or identity loss.
  for(const [id,r] of [...riders]){
   const v=byVehicle.get(r.carrierId);if(!v){if(!r.missing){r.missing=true;stats.missingCarrier++;}continue;}
   r.missing=false;const next=service.find(s=>s.vehicle===v&&s.stop.id!==r.boardStop);
   if(!next||now-r.boardedAt<2)continue;
   const p=next.point;if(onRoad.has(id)||!canTransition(r.actor,v,p,'alight')||!canOccupy(r.actor,p,v,'alight')){stats.rejoinDenied++;continue;}
   // Route reanchor is deterministic and must succeed before giving ownership back.
   const before={...r.actor, pedestrian:{...r.actor.pedestrian}};
   if(!reanchorPedestrianRoute(r.actor,sidewalk,p)){stats.rejoinDenied++;continue;}
   if(rejoinRoadActor(r.actor,p,v)!==true){Object.assign(r.actor,before);stats.rejoinDenied++;continue;}
   riders.delete(id);delete r.actor.transport;cooldown.set(id,now+20);onRoad.add(id);stats.alighted++;
  }
  // Cancel pending reservations if the vehicle leaves dwell, is retired,
  // actor leaves road ownership, or timeout expires.
  for(const [id,r] of [...pending]){
   const v=byVehicle.get(r.carrierId),s=service.find(x=>x.vehicle===v&&x.stop.id===r.stopId);
   if(now>r.deadline){clearPending(id,'expired',now);continue;}
   if(!s||!onRoad.has(id)||!canKeepCarrier(v)||!canTransition(r.actor,v,s.point,'board')){clearPending(id,'cancelled',now);continue;}
   const p=r.actor,point=s.point,d=distance(p,point);
   if(d>.18){
    const travel=Math.min(d,Math.max(.4,p.pedestrian.speed||1)*Math.min(dt,.2)),q={...point,x:p.x+(point.x-p.x)*travel/d,z:p.z+(point.z-p.z)*travel/d};
    if(canOccupy(p,q,v,'approach')){p.vx=(q.x-p.x)/(dt||1);p.vz=(q.z-p.z)/(dt||1);p.h=Math.atan2(p.vx,p.vz);p.x=q.x;p.z=q.z;}
    else p.vx=p.vz=0;
    continue;
   }
   p.vx=p.vz=0;if(!canOccupy(p,point,v,'board'))continue;
   // Host must detach visual/remove road actor exactly once; no visual
   // board transition when the user can see that point.
   if(removeRoadActor(p,point,v)!==true)continue;
   pending.delete(id);onRoad.delete(id);p.transport={state:'logical riding',carrierId:v.id,boardStop:s.stop.id,animation:false};
   riders.set(id,{actor:p,carrierId:v.id,boardStop:s.stop.id,boardedAt:now,missing:false});stats.boarded++;
  }
  for(const {vehicle:v,stop,point} of service){
   if(!canKeepCarrier(v)||pending.size>=maxReservations||count(v.id)>=(capacity[stop.kind]||0))continue;
   // Limit each dwell to one pending person at once; stable order avoids
   // multiple agents reserving the exact same curb point concurrently.
   if([...pending.values()].some(r=>r.stopId===stop.id))continue;
   const p=pedestrians.filter(p=>onRoad.has(p.id)&&!pending.has(p.id)&&!riders.has(p.id)&&now>=(cooldown.get(p.id)||0)&&nearbyWalker(p,point)&&canTransition(p,v,point,'board')).sort((a,b)=>distance(a,point)-distance(b,point)||String(a.id).localeCompare(String(b.id)))[0];
   if(!p||!canOccupy(p,point,v,'reserve'))continue;
   p.transport={state:'logical boarding reservation',carrierId:v.id,stopId:stop.id,animation:false};pending.set(p.id,{actor:p,carrierId:v.id,stopId:stop.id,deadline:now+6});stats.reserved++;
  }
 }
 return {tick,reset,holdsRoadActor,isVehicleProtected,get riders(){return [...riders.values()].map(r=>r.actor)},getStats(){return {pending:pending.size,riding:riders.size,...stats};}};
}
