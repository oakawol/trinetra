import { CAR, ENTITY_DIMS, getSignalPhase } from './brain.js';
const finite=n=>Number.isFinite(n);
const point=p=>p&&finite(p.x)&&finite(p.z);
const bounded=(n,a,b)=>Math.max(a,Math.min(b,n));
const palette={ground:0x101011,road:0x303033,junction:0x303033,lane:0xffffff,edge:0x737377,body:0x8d949a,trailer:0x9da3a8,glass:0x28282b,pole:0x444b51,wheel:0x101012,light:0xf4f6f7,ego:0xe4e4e6,blue:0x9fcaff,route:0x6699cc,pedestrian:0x758994,animal:0xa8917c,cone:0xed9b54,wall:0x262628,breaker:0xa9b2bd,red:0xcb515f,amber:0xe2a045,green:0x48aa78,unknown:0x9099a3};
const car=[['rounded','body',0,.30,0,1,.42,.96],['rounded','glass',0,.62,-.03,.78,.34,.59],['rounded','body',0,.83,-.04,.75,.18,.48],['rounded','wheel',-.45,.16,.29,.15,.30,.22],['rounded','wheel',.45,.16,.29,.15,.30,.22],['rounded','wheel',-.45,.16,-.29,.15,.30,.22],['rounded','wheel',.45,.16,-.29,.15,.30,.22],['rounded','light',0,.4,.48,.70,.08,.06]];
const templates={
 car,ego:car.map(p=>p[1]==='body'?[p[0],'ego',...p.slice(2)]:p),
 auto:[['box','body',0,.30,0,.94,.43,.92],['box','glass',0,.63,.06,.79,.39,.53],['box','light',0,.89,.01,.98,.17,.86],['box','wheel',0,.14,.36,.19,.27,.19],['box','wheel',-.36,.14,-.31,.23,.27,.20],['box','wheel',.36,.14,-.31,.23,.27,.20]],
 truck:[['box','wheel',0,.15,0,.93,.28,.92],['box','trailer',0,.55,-.15,.98,.82,.68],['box','body',0,.49,.38,.82,.72,.29],['box','glass',0,.72,.50,.70,.20,.07]],
 bike:[['box','wheel',0,.15,-.34,.33,.28,.27],['box','wheel',0,.15,.34,.32,.27,.27],['box','body',0,.31,0,.85,.29,.72],['sphere','pedestrian',0,.59,-.03,.88,.49,.26],['sphere','glass',0,.89,.13,.94,.21,.23]],
 person:[['sphere','pedestrian',0,.64,0,.72,.44,.60],['sphere','light',0,.91,0,.48,.23,.47],['box','glass',-.18,.23,0,.19,.46,.23],['box','glass',.18,.23,0,.19,.46,.23]],
 cow:[['sphere','animal',0,.60,-.08,.86,.56,.88],['sphere','animal',0,.81,.37,.59,.36,.31],['box','glass',-.27,.20,.22,.15,.38,.10],['box','glass',.27,.20,.22,.15,.38,.10],['box','glass',-.27,.20,-.27,.15,.38,.10],['box','glass',.27,.20,-.27,.15,.38,.10]],
 dog:[['sphere','animal',0,.52,-.08,.73,.53,.87],['sphere','animal',0,.77,.34,.62,.42,.31],['box','animal',-.25,.14,.15,.17,.29,.18],['box','animal',.25,.14,-.20,.17,.29,.18]],
 cone:[['cone','cone',0,.53,0,.80,.94,.80],['box','light',0,.065,0,1,.13,1]],
 obstacle:[['box','animal',0,.43,0,.95,.86,.95],['box','light',0,.86,0,1,.11,1]]
};
// Representative low-cost perception shapes for actual traffic registry variants.
// Dimensions/poses are always supplied by the authoritative world actor.
const bus=[['rounded','body',0,.44,0,.98,.72,.98],['box','glass',0,.74,.03,.92,.18,.93],['rounded','light',0,.91,0,.98,.12,.98],['box','wheel',-.44,.13,.30,.13,.26,.12],['box','wheel',.44,.13,.30,.13,.26,.12],['box','wheel',-.44,.13,-.30,.13,.26,.12],['box','wheel',.44,.13,-.30,.13,.26,.12]];
const van=[['rounded','body',0,.35,0,.98,.54,.98],['rounded','glass',0,.70,.05,.89,.34,.9],['rounded','body',0,.875,-.04,.94,.16,.9],...templates.car.filter(p=>p[1]==='wheel')];
const scooter=[['sphere','wheel',0,.14,-.33,.24,.27,.22],['sphere','wheel',0,.14,.33,.24,.27,.22],['rounded','body',0,.42,-.10,.83,.50,.72],['rounded','body',0,.55,.26,.68,.31,.32],['rounded','glass',0,.68,.22,.65,.10,.18]];
const bicycle=[['sphere','wheel',0,.18,-.33,.19,.36,.26],['sphere','wheel',0,.18,.33,.19,.36,.26],['box','glass',0,.42,0,.16,.36,.64],['box','body',0,.66,-.05,.62,.07,.26]];
Object.assign(templates,{bus,van,scooter,bicycle});
const shapePoint=(o,w,h,l,p,sin,cos)=>[o.x+cos*p[2]*w+sin*p[4]*l,p[3]*h,o.z-sin*p[2]*w+cos*p[4]*l,p[5]*w,p[6]*h,p[7]*l,o.h];
export function createPerception3D(THREE,{graph,canvas,width=960,height=398}={}){
  let renderer=null,alive=true,lost=false;
  const surface=canvas||(typeof document!=='undefined'?document.createElement('canvas'):null);
  const api={canvas:surface,get available(){return !!renderer&&alive&&!lost;},render:()=>false,dispose:()=>{alive=false;}};
  if(!surface||!THREE?.WebGLRenderer||!THREE?.InstancedMesh)return api;
  try{renderer=new THREE.WebGLRenderer({canvas:surface,alpha:false,antialias:true,powerPreference:'low-power',preserveDrawingBuffer:true});}
  catch{return api;}
  renderer.setPixelRatio(1);renderer.setSize(width,height,false);
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.04;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.setClearColor(palette.ground,1);
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(56,width/height,.1,190);
  // Light atmospheric depth fades the actual road geometry at the horizon,
  // without adding simulated actors or modifying the road graph.
  scene.fog=new THREE.Fog(palette.ground,36,108);
  scene.add(new THREE.HemisphereLight(0xfffcfa,0xa8b5c4,2.1));
  const light=new THREE.DirectionalLight(0xffffff,2.0);light.position.set(-45,70,-16);scene.add(light);
  // Rounded cube instance geometry gives traffic silhouettes molded contours
  // without loading any additional model assets or inventing sample traffic.
  const rounded=new THREE.BoxGeometry(1,1,1,4,4,4),positions=rounded.getAttribute('position'),r=.12,core=.5-r;
  const v=new THREE.Vector3(),q=new THREE.Vector3();
  for(let i=0;i<positions.count;i++){v.fromBufferAttribute(positions,i);q.set(bounded(v.x,-core,core),bounded(v.y,-core,core),bounded(v.z,-core,core));v.sub(q).normalize().multiplyScalar(r).add(q);positions.setXYZ(i,v.x,v.y,v.z);}
  rounded.computeVertexNormals();
  const geos={rounded,box:new THREE.BoxGeometry(1,1,1),sphere:new THREE.SphereGeometry(.5,9,6),cone:new THREE.ConeGeometry(.5,1,10)};
  const mats=new Map(),batches=new Map(),dummy=new THREE.Object3D();
  const mat=(key)=>{if(!mats.has(key))mats.set(key,new THREE.MeshStandardMaterial({color:palette[key],roughness:.79,metalness:0}));return mats.get(key);};
  const batch=(shape,key,capacity=256,dynamic=true)=>{
    const id=(dynamic?'moving/':'static/')+shape+'/'+key;
    let b=batches.get(id);if(b)return b;
    const m=new THREE.InstancedMesh(geos[shape],mat(key),capacity);m.count=0;m.frustumCulled=false;
    if(dynamic&&THREE.DynamicDrawUsage!==undefined)m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);b={m,n:0,capacity,dynamic};batches.set(id,b);return b;
  };
  const put=(b,x,y,z,w,h,l,angle=0)=>{if(b.n>=b.capacity)return;dummy.position.set(x,y,z);dummy.scale.set(w,h,l);dummy.rotation.y=angle;dummy.updateMatrix();b.m.setMatrixAt(b.n++,dummy.matrix);};
  const segment=(b,a,c,w,y,h=.035)=>{const dx=c.x-a.x,dz=c.z-a.z,length=Math.hypot(dx,dz);if(length>.05)put(b,(a.x+c.x)*.5,y,(a.z+c.z)*.5,w,h,length,Math.atan2(dx,dz));};
  const finish=(dynamic)=>{for(const b of batches.values())if(b.dynamic===dynamic){if(b.m.count!==b.n||b.n){b.m.count=b.n;b.m.instanceMatrix.needsUpdate=true;}}};
  const roads=batch('box','road',256,false),junctions=batch('box','junction',256,false),edges=batch('box','edge',512,false),lanes=batch('box','lane',8192,false);
  const nodes=graph?.nodes||[],links=graph?.edges||[],intersection=new Map();
  for(const edge of links){const a=nodes[edge.a],b=nodes[edge.b];if(!point(a)||!point(b)||!finite(edge.halfWidth)||edge.halfWidth<=0)continue;
    const hw=edge.halfWidth,dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz);if(d<.1)continue;
    segment(roads,a,b,hw*2,-.015,.10);
    intersection.set(edge.a,Math.max(intersection.get(edge.a)||0,hw));intersection.set(edge.b,Math.max(intersection.get(edge.b)||0,hw));
    const ux=dx/d,uz=dz/d,at=(s,t)=>({x:a.x+ux*s+uz*t,z:a.z+uz*s-ux*t});
    for(const side of [-1,1])if(d>2*hw)segment(edges,at(hw,side*(hw-.14)),at(d-hw,side*(hw-.14)),.13,.047);
    const count=finite(edge.lanes)?bounded(Math.round(edge.lanes),1,8):1;
    for(let k=1;k<count;k++){const off=hw*(2*k/count-1);for(let s=hw;s<d-hw;s+=8){const end=Math.min(s+4,d-hw);segment(lanes,at(s,off),at(end,off),.16,.049);}}
  }
  for(const [id,hw] of intersection){const n=nodes[id];put(junctions,n.x,-.014,n.z,hw*1.97,.10,hw*1.97);}
  finish(false);
  const path=batch('box','route',96),plan=batch('box','blue',64),walls=batch('box','wall',40),bumps=batch('box','breaker',26),poll=batch('box','pole',40),marker=batch('sphere','blue',8);
  const actorBatch=new Map();
  for(const entries of Object.values(templates))for(const [shape,key] of entries){const id=shape+'/'+key;if(!actorBatch.has(id))actorBatch.set(id,batch(shape,key));}
  function actor(o,type,w,h,l,time){
    const heading=finite(o.h)?o.h:0,s=Math.sin(heading),c=Math.cos(heading),fixed={x:o.x,z:o.z,h:heading};
    const stride=type==='person'&&Math.hypot(o.vx||0,o.vz||0)>.1?Math.sin(time*10)*.16:0;
    for(const p of templates[type]){
      const leg=stride&&p[1]==='glass'&&p[3]<.3;
      const part=leg?[...p]:p;
      if(leg)part[4]+=stride*Math.sign(p[2]);
      put(actorBatch.get(p[0]+'/'+p[1]),...shapePoint(fixed,w,h,l,part,s,c));
    }
  }
  const onLost=e=>{e.preventDefault();lost=true;};
  const onRestored=()=>{lost=false;};
  surface.addEventListener?.('webglcontextlost',onLost);surface.addEventListener?.('webglcontextrestored',onRestored);
  api.render=sample=>{
    if(!api.available||!point(sample)||!finite(sample.h))return false;
    const {x,z,h}=sample,s=Math.sin(h),c=Math.cos(h);
    for(const b of batches.values())if(b.dynamic)b.n=0;
    const near=(p,r=85)=>point(p)&&(p.x-x)**2+(p.z-z)**2<=r*r;
    // A modest rear chase pitch keeps the actual ego in the lower third while
    // the real lanes, visible actors and planned path recede toward a horizon.
    camera.position.set(x-s*11,10,z-c*11);camera.lookAt(x+s*8,0,z+c*8);
    actor({x:x+s*(CAR.front-CAR.rear)*.5,z:z+c*(CAR.front-CAR.rear)*.5,h},'ego',2*CAR.halfWidth,ENTITY_DIMS.car.height,CAR.front+CAR.rear,0);
    let n=0;
    for(const a of sample.actors||[]){if(n>=40)break;if(!near(a,66))continue;
      const variant=['bus','mini-bus'].includes(a.variant)?'bus':a.variant==='van'?'van':a.variant==='scooter'?'scooter':a.variant==='bicycle'?'bicycle':null;
      const type=variant|| (Object.hasOwn(templates,a.type)&&a.type!=='ego'?a.type:'obstacle');
      const dims=ENTITY_DIMS[a.type]||ENTITY_DIMS.obstacle;
      const r=finite(a.r)&&a.r>0?a.r:dims.r,l=finite(a.len)&&a.len>=0?a.len:dims.len;
      actor(a,type,r*2,finite(a.height)&&a.height>0?a.height:dims.height,2*(r+l),sample.simTime||0);n++;
    }
    for(const a of sample.buildings||[]){if(walls.n>=walls.capacity)break;if(!near(a,94))continue;
      const r=finite(a.r)&&a.r>0?a.r:ENTITY_DIMS.building.r;
      const w=finite(a.halfW)&&a.halfW>0?a.halfW:r,d=finite(a.halfD)&&a.halfD>0?a.halfD:r;
      const height=finite(a.height)&&a.height>0?a.height:ENTITY_DIMS.building.height;
      put(walls,a.x,height/2,a.z,2*w,height,2*d,finite(a.h)?a.h:0);
    }
    const drawPath=(b,list,w,y,origin=null)=>{let prev=origin;
      for(const a of Array.isArray(list)?list:[]){if(!point(a)){prev=null;continue;}
        if(prev&&(near(prev,98)||near(a,98)))segment(b,prev,a,w,y,.045);
        prev=a;if(b.n>=b.capacity)break;
      }
    };
    drawPath(path,sample.route,.43,.084,sample);
    drawPath(plan,sample.plannedPath,.72,.116);
    if(near(sample.goal,98))put(marker,sample.goal.x,.48,sample.goal.z,1.1,.82,1.1);
    for(const a of sample.breakers||[]){if(bumps.n>=bumps.capacity)break;if(!near(a)||!finite(a.width))continue;
      put(bumps,a.x,.085,a.z,a.width,.14,.65,a.axis==='ew'?Math.PI/2:0);
    }
    for(const a of sample.signals||[]){if(poll.n>=poll.capacity)break;if(!near(a))continue;
      const phase=a.phase||((finite(a.offset)&&finite(sample.simTime))?getSignalPhase(a,sample.simTime,Math.abs(s)>Math.abs(c)?'ew':'ns').phase:null);
      const col=['red','amber','green'].includes(phase)?phase:'unknown';
      put(poll,a.x,1.25,a.z,.25,2.5,.25);put(batch('sphere',col,40),a.x,2.53,a.z,.65,.65,.65);
    }
    finish(true);
    try{renderer.render(scene,camera);return true;}catch{return false;}
  };
  api.dispose=()=>{if(!alive)return;alive=false;
    surface.removeEventListener?.('webglcontextlost',onLost);surface.removeEventListener?.('webglcontextrestored',onRestored);
    for(const b of batches.values()){scene.remove(b.m);b.m.dispose?.();}
    for(const g of Object.values(geos))g.dispose();for(const m of mats.values())m.dispose();
    renderer.dispose();renderer.forceContextLoss?.();renderer=null;
  };
  return api;
}
