// Virtual lane-centred endpoint adjustment. No live navigation or vehicle control.
const finite=Number.isFinite;
export function safeLanePose(model,graph,pose,nearestRoadPoint){
 if(!pose||![pose.x,pose.z,pose.h].every(finite))return null;
 if(model.isDrivablePose(pose.x,pose.z,pose.h,{excludeMedians:true}))return {...pose};
 const snap=nearestRoadPoint(pose.x,pose.z),edge=snap?.edge,edgeId=graph.edges.indexOf(edge);if(edgeId<0)return null;
 const a=graph.nodes[edge.a],b=graph.nodes[edge.b],ux=(b.x-a.x)/edge.length,uz=(b.z-a.z)/edge.length,direction=Math.sin(pose.h)*ux+Math.cos(pose.h)*uz>=0?1:-1;
 const progress=Math.max(0,Math.min(edge.length,(direction===1?snap.t:1-snap.t)*edge.length)),lanes=Math.max(1,Math.floor(edge.lanes/2));
 for(let i=0;i<lanes;i++){const p=model.lanePoint(edgeId,direction,i,progress);if(p&&model.isDrivablePose(p.x,p.z,p.h,{excludeMedians:true}))return {...pose,x:p.x,z:p.z,h:p.h};}
 return null;
}
export function adjustLaneRoute(model,graph,route,nearestRoadPoint){
 if(!route?.destination||!Array.isArray(route.waypoints)||route.waypoints.length<2)return route;
 const end=route.destination,prior=route.waypoints.at(-2),h=Math.atan2(end.x-prior.x,end.z-prior.z),p=safeLanePose(model,graph,{x:end.x,z:end.z,h},nearestRoadPoint);
 if(!p||Math.hypot(p.x-end.x,p.z-end.z)<.01)return route;
 const waypoints=route.waypoints.slice();waypoints[waypoints.length-1]={x:p.x,z:p.z};
 let length=0;for(let i=1;i<waypoints.length;i++)length+=Math.hypot(waypoints[i].x-waypoints[i-1].x,waypoints[i].z-waypoints[i-1].z);
 return {...route,waypoints,length,destination:{x:p.x,z:p.z}};
}
