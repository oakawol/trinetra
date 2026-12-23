// Graph-derived geometry for TRINETRA's fictional browser simulation.
// No actual vehicle interfaces, geospatial data, or certified driving claims.
const finite=Number.isFinite,EPS=1e-7,TAU=2*Math.PI;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const point=p=>p&&finite(p.x)&&finite(p.z);
const angleDiff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const dot=(x,z,ux,uz)=>x*ux+z*uz;

function box(cx,cz,ux,uz,halfLength,halfWidth,extra={}){
 const nx=uz,nz=-ux,vertices=[[-1,-1],[-1,1],[1,1],[1,-1]].map(([f,l])=>({x:cx+f*halfLength*ux+l*halfWidth*nx,z:cz+f*halfLength*uz+l*halfWidth*nz}));
 return{cx,cz,ux,uz,nx,nz,halfLength,halfWidth,vertices,
   minX:Math.min(...vertices.map(p=>p.x)),maxX:Math.max(...vertices.map(p=>p.x)),
   minZ:Math.min(...vertices.map(p=>p.z)),maxZ:Math.max(...vertices.map(p=>p.z)),...extra};
}
function boxContains(b,x,z){
 if(x<b.minX-EPS||x>b.maxX+EPS||z<b.minZ-EPS||z>b.maxZ+EPS)return false;
 const dx=x-b.cx,dz=z-b.cz;
 return Math.abs(dot(dx,dz,b.ux,b.uz))<=b.halfLength+EPS&&Math.abs(dot(dx,dz,b.nx,b.nz))<=b.halfWidth+EPS;
}
function boxIntersects(a,b){
 // Separating axes for two oriented rectangles; touching a raised median
 // is counted conservatively as not drivable.
 const dx=b.cx-a.cx,dz=b.cz-a.cz;
 for(const [ux,uz] of [[a.ux,a.uz],[a.nx,a.nz],[b.ux,b.uz],[b.nx,b.nz]]){
   const r1=a.halfLength*Math.abs(dot(a.ux,a.uz,ux,uz))+a.halfWidth*Math.abs(dot(a.nx,a.nz,ux,uz));
   const r2=b.halfLength*Math.abs(dot(b.ux,b.uz,ux,uz))+b.halfWidth*Math.abs(dot(b.nx,b.nz,ux,uz));
   if(Math.abs(dot(dx,dz,ux,uz))>r1+r2+EPS)return false;
 }
 return true;
}
function distanceBoxPoint(b,x,z){
 const dx=x-b.cx,dz=z-b.cz;
 return Math.hypot(Math.max(0,Math.abs(dot(dx,dz,b.ux,b.uz))-b.halfLength),Math.max(0,Math.abs(dot(dx,dz,b.nx,b.nz))-b.halfWidth));
}
function makeSpatialIndex(items,cellSize=32){
 const cells=new Map();
 for(const b of items)for(let x=Math.floor((b.minX-EPS)/cellSize);x<=Math.floor((b.maxX+EPS)/cellSize);x++)for(let z=Math.floor((b.minZ-EPS)/cellSize);z<=Math.floor((b.maxZ+EPS)/cellSize);z++){
   const key=x+':'+z;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(b);
 }
 return {
  at(x,z){return cells.get(Math.floor(x/cellSize)+':'+Math.floor(z/cellSize))||[];},
  firstInRange(b,predicate){
   for(let x=Math.floor((b.minX-EPS)/cellSize);x<=Math.floor((b.maxX+EPS)/cellSize);x++)for(let z=Math.floor((b.minZ-EPS)/cellSize);z<=Math.floor((b.maxZ+EPS)/cellSize);z++){
    const list=cells.get(x+':'+z);if(list)for(const q of list)if(predicate(q))return q;
   }
   return null;
  }
 };
}
function ringRadiusAt(radius,theta,segments){
 const step=TAU/segments,relative=((theta%step)+step)%step-step/2;
 return radius*Math.cos(step/2)/Math.cos(relative);
}
function circleOutline(cx,cz,r,n){return Array.from({length:n},(_,i)=>({x:cx+r*Math.cos(i*TAU/n),z:cz+r*Math.sin(i*TAU/n)}));}
function stripFrame(graph,edge,edgeId){
 const a=graph.nodes[edge.a],b=graph.nodes[edge.b],length=point(a)&&point(b)?Math.hypot(b.x-a.x,b.z-a.z):0;
 if(!(length>0)||!finite(edge.halfWidth)||edge.halfWidth<=0)return null;
 const ux=(b.x-a.x)/length,uz=(b.z-a.z)/length;
 return{edgeId,edge,a,b,length,ux,uz,halfWidth:edge.halfWidth,shape:box((a.x+b.x)/2,(a.z+b.z)/2,ux,uz,length/2,edge.halfWidth,{kind:'strip',edgeId})};
}
const laneKey=(edge,direction,laneIndex)=>`${edge}:${direction}:${laneIndex}`;

// This is the rendered Avenue median geometry, not invented road closures.
// Index.html constructs these exact 1.2 m by at most 30 m boxes, height .06,
// with 14 m approach gaps and no segment centered within 52 m of the island.
export function buildMedianSegments(graph){
 const result=[];
 for(const [edgeId,e] of (graph?.edges||[]).entries()){
  if(e.district!=='Avenue')continue;
  const f=stripFrame(graph,e,edgeId);if(!f)continue;
  for(let start=14;start<f.length-14;start+=44){
   const length=Math.min(30,f.length-14-start);if(length<6)continue;
   const progress=start+length/2,x=f.a.x+f.ux*progress,z=f.a.z+f.uz*progress;
   if(Math.hypot(x,z)<52)continue;
   result.push(box(x,z,f.ux,f.uz,length/2,.6,{kind:'median',edgeId,start,end:start+length,height:.06}));
  }
 }
 return result;
}

export function createAutonomyRoadModel({graph,aprons=[],car,excludeMedians=false,roundabout=null,sampleStep=.30}={}){
 if(!Array.isArray(graph?.nodes)||!Array.isArray(graph?.edges)||!Array.isArray(aprons))throw Error('Autonomy road model requires actual graph and rendered aprons');
 if(!car||![car.front,car.rear,car.halfWidth,car.wheelbase].every(v=>finite(v)&&v>0))throw Error('Actual virtual vehicle footprint required');
 const ring=roundabout===false?null:roundabout|| (graph.edges.some(e=>e.district==='Central Chowk')?{x:0,z:0,inner:17,outer:38,segments:48}:null);
 if(ring&&(![ring.x,ring.z,ring.inner,ring.outer,ring.segments].every(finite)||ring.inner<0||ring.outer<=ring.inner||ring.segments<3))throw Error('Invalid rendered roundabout geometry');
 const frames=graph.edges.map((e,i)=>stripFrame(graph,e,i)).filter(Boolean);
 const byEdge=new Map(frames.map(f=>[f.edgeId,f]));
 const apronBoxes=aprons.filter(a=>point(a)&&finite(a.halfWidth)&&a.halfWidth>0).map((a,i)=>{
  const node=graph.nodes.find(n=>Math.hypot(n.x-a.x,n.z-a.z)<EPS);
  return box(a.x,a.z,0,1,a.halfWidth,a.halfWidth,{kind:'apron',nodeId:node?.id??null,apronId:i});
 });
 const pavedBoxes=[...frames.map(f=>f.shape),...apronBoxes],paved=makeSpatialIndex(pavedBoxes);
 const medianSegments=buildMedianSegments(graph),medianIndex=makeSpatialIndex(medianSegments);
 const lanes=[],byLane=new Map(),byDirection=new Map();
 for(const f of frames){
  // Actual graph has even total lane counts and is bidirectional. Do not
  // fabricate a lane arrangement for malformed/odd metadata or pretend
  // the Central Chowk chord links are one-way circular lanes.
  if(!Number.isInteger(f.edge.lanes)||f.edge.lanes<2||f.edge.lanes%2)continue;
  const count=f.edge.lanes/2,width=f.halfWidth/count;
  for(const direction of [-1,1]){
   const from=direction===1?f.a:f.b,to=direction===1?f.b:f.a;
   const ux=f.ux*direction,uz=f.uz*direction;
   const list=[];
   for(let laneIndex=0;laneIndex<count;laneIndex++){
    const offset=(laneIndex+.5)*width,inner=laneIndex*width,outer=(laneIndex+1)*width;
    const at=(s,l)=>({x:from.x+ux*s+uz*l,z:from.z+uz*s-ux*l});
    const lane=Object.freeze({id:laneKey(f.edgeId,direction,laneIndex),edgeId:f.edgeId,direction,laneIndex,
     fromNode:from.id,toNode:to.id,length:f.length,width,centerOffset:offset,innerOffset:inner,outerOffset:outer,
     ux,uz,heading:Math.atan2(ux,uz),speedLimit:finite(f.edge.speed)?f.edge.speed:null,district:f.edge.district||null,
     geometryKind:f.edge.district==='Central Chowk'?'graph-chord':'straight-strip',
     trafficDirection:'bidirectional-graph',centerLine:Object.freeze([at(0,offset),at(f.length,offset)]),
     innerBoundary:Object.freeze([at(0,inner),at(f.length,inner)]),outerBoundary:Object.freeze([at(0,outer),at(f.length,outer)]),
     adjacentLaneIds:Object.freeze([laneIndex-1,laneIndex+1].filter(i=>i>=0&&i<count).map(i=>laneKey(f.edgeId,direction,i)))});
    lanes.push(lane);byLane.set(lane.id,lane);list.push(lane);
   }
   byDirection.set(f.edgeId+':'+direction,list);
  }
 }
 function medianAt(edgeId,progress,direction){
  const f=byEdge.get(edgeId);if(!f)return null;
  const s=direction===1?progress:f.length-progress;
  return medianSegments.find(m=>m.edgeId===edgeId&&s>=m.start-EPS&&s<=m.end+EPS)||null;
 }
 function pointOnPavement(x,z){
  if(!finite(x)||!finite(z))return false;
  if(ring){
   const dx=x-ring.x,dz=z-ring.z,r2=dx*dx+dz*dz;
   // Rendered ring has a polygon exterior. The nominal island circle is
   // excluded conservatively: graph strips overlap it at diagonal chords.
   if(r2<(ring.inner-EPS)**2)return false;
   if(r2<=(ring.outer+EPS)**2&&Math.sqrt(r2)<=ringRadiusAt(ring.outer,Math.atan2(dz,dx),ring.segments)+EPS)return true;
  }
  return paved.at(x,z).some(b=>boxContains(b,x,z));
 }
 function isDrivablePoint(x,z,{excludeMedians:strict=excludeMedians}={}){
  if(!pointOnPavement(x,z))return false;
  return !strict||!medianIndex.at(x,z).some(b=>boxContains(b,x,z));
 }
 function lanePoint(edgeId,direction,laneIndex,progress){
  const lane=byLane.get(laneKey(edgeId,direction,laneIndex)),f=byEdge.get(edgeId);
  if(!lane||!finite(progress)||progress<0||progress>lane.length)return null;
  const o=direction===1?f.a:f.b,make=l=>({x:o.x+lane.ux*progress+lane.uz*l,z:o.z+lane.uz*progress-lane.ux*l});
  const median=medianAt(edgeId,progress,direction),innerUsable=median&&laneIndex===0?Math.max(lane.innerOffset,median.halfWidth):lane.innerOffset;
  const usableCenterOffset=(innerUsable+lane.outerOffset)/2;
  return{...make(lane.centerOffset),h:lane.heading,laneId:lane.id,edgeId,direction,laneIndex,progress,
   centerOffset:lane.centerOffset,markedInner:make(lane.innerOffset),markedOuter:make(lane.outerOffset),
   usableInner:make(innerUsable),usableOuter:make(lane.outerOffset),innerUsableOffset:innerUsable,
   usableCenter:make(usableCenterOffset),usableCenterOffset,medianPresent:!!median};
 }
 function adjacentLane(fromId,toId){
  const from=byLane.get(fromId);return !!from&&from.adjacentLaneIds.includes(toId);
 }
 function locateLane(pose,{edgeId=null,maxDistance=0,strictMedian=excludeMedians}={}){
  if(!point(pose)||!finite(maxDistance)||maxDistance<0)return null;
  const candidates=[];
  const boxesHere=paved.at(pose.x,pose.z),junction=boxesHere.find(b=>b.kind==='apron'&&boxContains(b,pose.x,pose.z));
  for(const f of frames){
   if(edgeId!==null&&edgeId!==f.edgeId)continue;
   const dx=pose.x-f.a.x,dz=pose.z-f.a.z,along=dot(dx,dz,f.ux,f.uz),lateral=dot(dx,dz,f.uz,-f.ux);
   if(along< -EPS||along>f.length+EPS||Math.abs(lateral)>f.halfWidth+maxDistance+EPS)continue;
   for(const direction of [-1,1]){
    const signed=lateral*direction,progress=direction===1?along:f.length-along,list=byDirection.get(f.edgeId+':'+direction);
    if(!list?.length||signed< -EPS)continue;
    const lane=list[clamp(Math.floor(Math.max(0,signed)/list[0].width),0,list.length-1)];
    const p=lanePoint(f.edgeId,direction,lane.laneIndex,clamp(progress,0,f.length));if(!p)continue;
    const headingError=finite(pose.h)?angleDiff(pose.h,lane.heading):null,alignment=headingError===null?null:Math.cos(headingError);
    const inside=signed>=p.innerUsableOffset-EPS&&signed<=lane.outerOffset+EPS;
    let bodyWithinMarkedLane=null;
    if(headingError!==null){
     const lf=Math.sin(headingError),side=car.halfWidth*Math.abs(Math.cos(headingError));
     const low=signed+Math.min(-car.rear*lf,car.front*lf)-side,high=signed+Math.max(-car.rear*lf,car.front*lf)+side;
     bodyWithinMarkedLane=low>=lane.innerOffset-EPS&&high<=lane.outerOffset+EPS;
    }
    candidates.push({lane,point:p,signedLateral:signed,centerError:signed-lane.centerOffset,usableCenterError:signed-p.usableCenterOffset,headingError,alignment,
     wrongWay:alignment!==null&&alignment<-.2,inLane:inside,bodyWithinMarkedLane,
     leftBoundaryDistance:lane.outerOffset-signed,rightBoundaryDistance:signed-lane.innerOffset,
     // Geometry chooses the side of road; heading cannot silently convert
     // a wrong-way actor into a vehicle in the opposite lane.
     score:Math.abs(lateral)+(alignment===null?0:(1-Math.abs(alignment))*5)+(Math.abs(lateral)<EPS&&alignment!==null&&alignment<0?2:0)});
   }
  }
  if(!candidates.length)return null;
  candidates.sort((a,b)=>a.score-b.score||a.lane.edgeId-b.lane.edgeId);
  const best=candidates[0];
  return {...best,onRoad:isDrivablePoint(pose.x,pose.z,{excludeMedians:strictMedian}),junctionId:junction?.nodeId??null,
   roundaboutArea:!!ring&&Math.hypot(pose.x-ring.x,pose.z-ring.z)<=ring.outer,
   ambiguous:candidates.length>1,candidates:candidates.map(c=>({laneId:c.lane.id,edgeId:c.lane.edgeId,direction:c.lane.direction,alignment:c.alignment,inLane:c.inLane}))};
 }
 function vehicleBox(pose){
  if(!point(pose)||!finite(pose.h))return null;
  const ux=Math.sin(pose.h),uz=Math.cos(pose.h),nx=uz,nz=-ux,center=(car.front-car.rear)/2;
  const cx=pose.x+ux*center,cz=pose.z+uz*center,halfLength=(car.front+car.rear)/2,halfWidth=car.halfWidth;
  const extentX=Math.abs(ux)*halfLength+Math.abs(nx)*halfWidth,extentZ=Math.abs(uz)*halfLength+Math.abs(nz)*halfWidth;
  // Avoid allocating four corner objects for every planner arc sample.
  return{cx,cz,ux,uz,nx,nz,halfLength,halfWidth,minX:cx-extentX,maxX:cx+extentX,minZ:cz-extentZ,maxZ:cz+extentZ};
 }
 function footprintStatus(pose,{excludeMedians:strict=excludeMedians}={}){
  const b=vehicleBox(pose);if(!b)return{safe:false,reason:'invalid-pose'};
  // Exact rectangle-vs-median and rectangle-vs-nominal-island tests.
  if(strict){
   const m=medianIndex.firstInRange(b,q=>boxIntersects(b,q));
   if(m)return{safe:false,reason:'raised-median',edgeId:m.edgeId};
  }
  if(ring&&distanceBoxPoint(b,ring.x,ring.z)<ring.inner-EPS)return{safe:false,reason:'roundabout-island'};
  // Exact containment in one convex pavement rectangle is the fast path.
  for(const q of paved.at(b.cx,b.cz)){
   const dx=b.cx-q.cx,dz=b.cz-q.cz;
   const extentF=b.halfLength*Math.abs(dot(b.ux,b.uz,q.ux,q.uz))+b.halfWidth*Math.abs(dot(b.nx,b.nz,q.ux,q.uz));
   const extentL=b.halfLength*Math.abs(dot(b.ux,b.uz,q.nx,q.nz))+b.halfWidth*Math.abs(dot(b.nx,b.nz,q.nx,q.nz));
   if(Math.abs(dot(dx,dz,q.ux,q.uz))+extentF<=q.halfLength+EPS&&Math.abs(dot(dx,dz,q.nx,q.nz))+extentL<=q.halfWidth+EPS)
    return{safe:true,method:'convex-contained'};
  }
  // A junction can span several rectangles and the annulus. Sample the
  // union densely across the footprint, including all edges/corners.
  // This is explicitly a sampled union check, not a certified continuous
  // polygon coverage proof at arbitrary infinitesimal gaps.
  const spacing=clamp(finite(sampleStep)?sampleStep:.30,.1,.5);
  const nF=Math.ceil((car.front+car.rear)/spacing),nL=Math.ceil(2*car.halfWidth/spacing);
  for(let f=0;f<=nF;f++)for(let l=0;l<=nL;l++){
   const along=-car.rear+(car.front+car.rear)*f/nF,across=-car.halfWidth+2*car.halfWidth*l/nL;
   const x=pose.x+b.ux*along+b.nx*across,z=pose.z+b.uz*along+b.nz*across;
   if(!pointOnPavement(x,z))return{safe:false,reason:'outside-pavement',point:{x,z},method:'sampled-union'};
  }
  return{safe:true,method:'sampled-union'};
 }
 function isDrivablePose(x,z,h,options){const pose=typeof x==='object'?x:{x,z,h};return footprintStatus(pose,typeof x==='object'?z||{}:options||{}).safe;}
 const cornerRadius=Math.hypot(Math.max(car.front,car.rear),car.halfWidth);
 function sweep(from,to,{excludeMedians:strict=excludeMedians,maxStep=.25}={}){
  if(!point(from)||!point(to)||!finite(from.h)||!finite(to.h)||!finite(maxStep)||maxStep<=0)return{safe:false,reason:'invalid-pose',samples:0};
  const theta=angleDiff(to.h,from.h),distance=Math.hypot(to.x-from.x,to.z-from.z),bound=distance+cornerRadius*Math.abs(theta);
  const n=Math.max(1,Math.ceil(bound/clamp(maxStep,.05,.5)));
  for(let i=0;i<=n;i++){
   const t=i/n,p={x:from.x+(to.x-from.x)*t,z:from.z+(to.z-from.z)*t,h:from.h+theta*t},status=footprintStatus(p,{excludeMedians:strict});
   if(!status.safe)return{...status,samples:i+1,fraction:t,firstInvalid:p};
  }
  return{safe:true,samples:n+1,fraction:1};
 }
 function sweepArc(pose,steer,dir,distance,{excludeMedians:strict=excludeMedians,maxStep=.25}={}){
  if(!point(pose)||!finite(pose.h)||!finite(steer)||Math.abs(steer)>=Math.PI/2||![1,-1].includes(dir)||!finite(distance)||distance<0||!finite(maxStep)||maxStep<=0)return{safe:false,reason:'invalid-arc',safeDistance:0,samples:0};
  const first=footprintStatus(pose,{excludeMedians:strict});if(!first.safe)return{...first,safeDistance:0,samples:1,firstInvalid:pose};
  const k=Math.tan(steer)/car.wheelbase,spacing=clamp(maxStep,.05,.5)/(1+Math.abs(k)*cornerRadius);
  const n=Math.max(1,Math.ceil(distance/spacing)),sh=Math.sin(pose.h),ch=Math.cos(pose.h);
  let last=0;
  for(let i=1;i<=n;i++){
   const d=distance*i/n,a=dir*d,lf=Math.abs(k)<1e-8?0:(1-Math.cos(k*a))/k,ff=Math.abs(k)<1e-8?a:Math.sin(k*a)/k;
   const p={x:pose.x+ff*sh+lf*ch,z:pose.z+ff*ch-lf*sh,h:pose.h+k*a},status=footprintStatus(p,{excludeMedians:strict});
   if(!status.safe)return{...status,safeDistance:last,samples:i+1,firstInvalid:p};
   last=d;
  }
  return{safe:true,safeDistance:distance,samples:n+1};
 }
 function arcDistance(pose,steer,dir,distance,options){return sweepArc(pose,steer,dir,distance,options).safeDistance;}
 // Validate rather than generate connections. Controller-path samples may
 // still be rejected by median/island/pavement checks; no graph connector
 // is promoted to an allowed lane trajectory just because it exists.
 function validateConnection(points,{excludeMedians:strict=true,maxStep=.25}={}){
  if(!Array.isArray(points)||points.length<2||!points.every(point))return{safe:false,reason:'invalid-connection'};
  const poses=points.map((p,i)=>{const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];return{x:p.x,z:p.z,h:finite(p.h)?p.h:Math.atan2(b.x-a.x,b.z-a.z)};});
  let samples=0;
  for(let i=1;i<poses.length;i++){
   const q=sweep(poses[i-1],poses[i],{excludeMedians:strict,maxStep});samples+=q.samples||0;
   if(!q.safe)return{...q,segmentIndex:i-1,samples};
  }
  return{safe:true,samples};
 }
 function auditControllerConnections(intersectionRegistry=[]){
  const verified=[],rejected=[];
  for(const j of intersectionRegistry){
   // Only actual signal-controller paths carry the explicit approach and
   // movement identity needed here. No guessed unsignalized or roundabout
   // turn-lane network.
   if(!j.signal)continue;
   for(const m of j.movements||[]){
    const incoming=j.approaches?.find(a=>a.edge===m.inEdge),outgoing=j.approaches?.find(a=>a.edge===m.outEdge);
    const eIn=byEdge.get(m.inEdge),eOut=byEdge.get(m.outEdge);
    if(!incoming||!outgoing||!eIn||!eOut)continue;
    const dirIn=eIn.edge.b===j.id?1:-1,dirOut=eOut.edge.a===j.id?1:-1;
    for(const p of m.paths||[]){
     const from=byLane.get(laneKey(m.inEdge,dirIn,p.incomingLane)),to=byLane.get(laneKey(m.outEdge,dirOut,p.outgoingLane));
     const key={nodeId:j.id,movementId:m.id,turn:m.turn,fromLaneId:from?.id??null,toLaneId:to?.id??null};
     if(!from||!to||!Array.isArray(p.points)||p.points.length<2){rejected.push({...key,reason:'missing-real-lane-path'});continue;}
     const entry=lanePoint(m.inEdge,dirIn,p.incomingLane,from.length-incoming.stopDistance);
     const exit=lanePoint(m.outEdge,dirOut,p.outgoingLane,outgoing.stopDistance);
     const first=p.points[0],last=p.points.at(-1);
     if(!entry||!exit||!point(first)||!point(last)||Math.hypot(first.x-entry.x,first.z-entry.z)>.05||Math.hypot(last.x-exit.x,last.z-exit.z)>.05){
      rejected.push({...key,reason:'path-does-not-match-actual-lane-endpoints'});continue;
     }
     const result=validateConnection(p.points);
     if(!result.safe){rejected.push({...key,reason:result.reason,segmentIndex:result.segmentIndex});continue;}
     verified.push({...key,status:'sampled-pavement-only',samples:result.samples,points:p.points.map(q=>({...q}))});
    }
   }
  }
  return{verified,rejected};
 }
 function overlayGeometry({intersectionRegistry=[],includeConnections=false}={}){
  // Plain graph geometry for an optional developer overlay; no render
  // objects, no invented obstacle/path data, no layer visible by default.
  return{
   strips:frames.map(f=>({edgeId:f.edgeId,vertices:f.shape.vertices.map(p=>({...p}))})),
   aprons:apronBoxes.map(a=>({nodeId:a.nodeId,vertices:a.vertices.map(p=>({...p}))})),
   medians:medianSegments.map(m=>({edgeId:m.edgeId,start:m.start,end:m.end,height:m.height,vertices:m.vertices.map(p=>({...p}))})),
   ring:ring?{inner:circleOutline(ring.x,ring.z,ring.inner,ring.segments),outer:circleOutline(ring.x,ring.z,ring.outer,ring.segments),geometryKind:'annulus-and-graph-chords'}:null,
   lanes:lanes.map(l=>({id:l.id,edgeId:l.edgeId,direction:l.direction,laneIndex:l.laneIndex,centerLine:l.centerLine,innerBoundary:l.innerBoundary,outerBoundary:l.outerBoundary,geometryKind:l.geometryKind})),
   stopLines:intersectionRegistry.filter(j=>j.signal).flatMap(j=>(j.approaches||[]).filter(a=>point(a.stopLine)&&finite(a.halfWidth)&&finite(a.ux)&&finite(a.uz)).map(a=>({nodeId:j.id,edgeId:a.edge,points:[{...a.stopLine},{x:a.stopLine.x-a.uz*a.halfWidth,z:a.stopLine.z+a.ux*a.halfWidth}]}))),
   crossings:intersectionRegistry.flatMap(j=>(j.crossings||[]).filter(c=>point(c)&&finite(c.ux)&&finite(c.uz)&&finite(c.walkHalf)).map(c=>({nodeId:j.id,crossingId:c.id,points:[{x:c.x-c.ux*c.walkHalf,z:c.z-c.uz*c.walkHalf},{x:c.x+c.ux*c.walkHalf,z:c.z+c.uz*c.walkHalf}]}))),
   ...(includeConnections?{connections:auditControllerConnections(intersectionRegistry)}:{})
  };
 }
 return{lanes:Object.freeze(lanes),medianSegments,roundabout:ring,lanePoint,locateLane,adjacentLane,isDrivablePoint,isDrivablePose,footprintStatus,sweep,sweepArc,arcDistance,validateConnection,auditControllerConnections,overlayGeometry};
}

/** Measure along the actual immutable waypoint polyline, not distance to
 * final goal. Bound projection around earlier progress to avoid jumping to
 * a later segment when the route loops/crosses itself. Does not create lanes.
 */
export function createRouteProgress(waypoints){
 if(!Array.isArray(waypoints)||waypoints.length<2||!waypoints.every(point))return null;
 const segments=[];let length=0;
 for(let i=1;i<waypoints.length;i++){
  const a={x:waypoints[i-1].x,z:waypoints[i-1].z},b={x:waypoints[i].x,z:waypoints[i].z},d=Math.hypot(b.x-a.x,b.z-a.z);
  if(d<=EPS)continue;
  segments.push({index:i-1,a,b,length:d,start:length,end:length+d,ux:(b.x-a.x)/d,uz:(b.z-a.z)/d});length+=d;
 }
 if(!segments.length)return null;
 function project(pose,{previous=null,maxBacktrack=4,maxAdvance=45,offRouteDistance=8}={}){
  if(!point(pose)||![maxBacktrack,maxAdvance,offRouteDistance].every(n=>finite(n)&&n>=0))return null;
  const previousDistance=typeof previous==='number'?previous:previous?.distanceAlong;
  const bounded=finite(previousDistance),lo=bounded?Math.max(0,previousDistance-maxBacktrack):0,hi=bounded?Math.min(length,previousDistance+maxAdvance):length;
  let best=null;
  for(const s of segments){
   if(s.end<lo-EPS||s.start>hi+EPS)continue;
   const f=clamp(dot(pose.x-s.a.x,pose.z-s.a.z,s.ux,s.uz),Math.max(0,lo-s.start),Math.min(s.length,hi-s.start));
   const x=s.a.x+s.ux*f,z=s.a.z+s.uz*f,dx=pose.x-x,dz=pose.z-z,distance=Math.hypot(dx,dz);
   const headingError=finite(pose.h)?angleDiff(pose.h,Math.atan2(s.ux,s.uz)):null;
   const distanceAlong=s.start+f;
   // The selected projection is geometric distance first, heading and
   // previous progress break ties only at actual crossings/overlaps.
   const score=distance+(headingError===null?0:Math.abs(headingError)*.0001)+(bounded?Math.abs(distanceAlong-previousDistance)*.000001:distanceAlong*.000001);
   if(!best||score<best.score)best={segmentIndex:s.index,position:{x,z},distanceAlong,remaining:length-distanceAlong,distanceToRoute:distance,signedLateral:dot(dx,dz,s.uz,-s.ux),headingError,offRoute:distance>offRouteDistance,score};
  }
  if(!best)return null;const{score,...result}=best;return result;
 }
 return{length,segments:Object.freeze(segments),project};
}
