// Virtual lane-centred endpoint adjustment. No live navigation or vehicle control.
const finite=Number.isFinite;
export function safeLanePose(model,graph,pose,nearestRoadPoint){
 if(!pose||![pose.x,pose.z,pose.h].every(finite))return null;

 const snap=nearestRoadPoint(pose.x,pose.z),edge=snap?.edge,edgeId=graph.edges.indexOf(edge);if(edgeId<0)return null;
 const a=graph.nodes[edge.a],b=graph.nodes[edge.b],ux=(b.x-a.x)/edge.length,uz=(b.z-a.z)/edge.length,direction=Math.sin(pose.h)*ux+Math.cos(pose.h)*uz>=0?1:-1;
 const progress=Math.max(0,Math.min(edge.length,(direction===1?snap.t:1-snap.t)*edge.length)),lanes=Math.max(1,Math.floor(edge.lanes/2));
 for(let i=0;i<lanes;i++){const p=model.lanePoint(edgeId,direction,i,progress);if(p&&model.isDrivablePose(p.x,p.z,p.h,{excludeMedians:true}))return {...pose,x:p.x,z:p.z,h:p.h};}
 return null;
}

// Offset the smoothed path along its local left normal, including junctions.
export function adjustLaneRoute(model,graph,route,nearestRoadPoint,pin=null){
 const pts=route?.waypoints;
 if(!pts||pts.length<2)return route;
 const waypoints=pts.map((p,i)=>{
   const prev=pts[i-1]||p,next=pts[i+1]||p;
   const v=(a,b)=>{const x=b.x-a.x,z=b.z-a.z,d=Math.hypot(x,z)||1;return [x/d,z/d]};
   const a=v(prev,p),b=v(p,next),x=a[0]+b[0],z=a[1]+b[1];
   const len=Math.hypot(x,z),snap=nearestRoadPoint(p.x,p.z);
   if(len<1e-6||!snap)return p;
   const nx=z/len,nz=-x/len,h=Math.atan2(x,z);
   const half=snap.edge.halfWidth,lanes=Math.max(1,Math.floor(snap.edge.lanes/2));
   let offset=half/(2*lanes);
   if(pin&&i===pts.length-1){
     const side=(pin.x-p.x)*nx+(pin.z-p.z)*nz;
     if(side>0)offset=Math.max(1.55,Math.min(half-1.55,side));
   }
   for(const k of [offset,half/(2*lanes),half*.65,1.55,1,.5]){
     const q={x:p.x+nx*k,z:p.z+nz*k};
     if(model.isDrivablePose(q.x,q.z,h,{excludeMedians:true}))return q;
   }
   return p;
 });
 let length=0;for(let i=1;i<waypoints.length;i++)length+=Math.hypot(waypoints[i].x-waypoints[i-1].x,waypoints[i].z-waypoints[i-1].z);
 return {...route,waypoints,length,destination:{...waypoints.at(-1)}};
}
