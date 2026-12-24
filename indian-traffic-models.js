/** Original, generic Indian-inspired traffic silhouettes. No external models,
 * brands, textures or new dependencies. All dimensions derive from the existing
 * toy-world actor envelope, never from real vehicle specifications. */
const C={rubber:0x181b1d,hub:0x949da0,dark:0x25282b,trim:0x42474b,glass:0x476878,head:0xf2eee0,tail:0xb02423,amber:0xe5a83b,skin:0xa66e43,seat:0x53504b};
const groups={car:['hatchback','sedan','suv','van'],auto:['auto','e-rickshaw'],bike:['motorcycle','scooter','bicycle'],truck:['truck','bus','mini-bus']};
const aliases={hatch:'hatchback',motorbike:'motorcycle',rickshaw:'auto',erickshaw:'e-rickshaw',minibus:'mini-bus'};
const palettes={car:[0xe8e7de,0x477080,0x914b48,0x9da4a1,0x262d36],auto:[0x2b773b,0x278a83,0x47592a],bike:[0x8b3435,0x324d6a,0x555b5f],truck:[0xbc6e31,0x9b3831,0xc9c8ae]};
const variantClass=Object.fromEntries(Object.entries(groups).flatMap(([type,variants])=>variants.map(v=>[v,type])));
const clamp=n=>Math.max(0,Math.min(1,n));
export const INDIAN_TRAFFIC_VARIANTS=Object.freeze(Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,Object.freeze([...v])])));
export function trafficVariantFor(type,{variant,seed=0}={}){
 const canonical=aliases[type]||type;
 const base=groups[canonical]?canonical:variantClass[canonical];if(!base)return null;
 const list=groups[base],n=(Number(seed)>>>0),requested=aliases[variant]||variant||(canonical!==base?canonical:null);
 return {base,variant:list.includes(requested)?requested:list[n%list.length],palette:Math.floor(n/list.length)%palettes[base].length};
}
export function createIndianTrafficFactory(T,dimensions){
 const templates=new Map();let sequence=0,disposed=false;
 const materials={body:new T.MeshStandardMaterial({vertexColors:true,roughness:.54,metalness:.15,side:T.DoubleSide}),glass:new T.MeshStandardMaterial({color:0xb5c7cf,vertexColors:true,roughness:.25,metalness:.05,transparent:true,opacity:.56,depthWrite:false,side:T.DoubleSide}),lights:new T.MeshStandardMaterial({vertexColors:true,roughness:.35,emissive:0x282823,emissiveIntensity:.28,side:T.DoubleSide})};
 const merge=parts=>{
   let nv=0,ni=0;for(const {geo} of parts){nv+=geo.attributes.position.count;ni+=geo.index?.count??geo.attributes.position.count}
   const pos=new Float32Array(nv*3),norm=new Float32Array(nv*3),col=new Float32Array(nv*3),idx=new Uint32Array(ni);let v=0,k=0;
   for(const {geo,color} of parts){const p=geo.attributes.position,n=geo.attributes.normal,c=new T.Color(color);pos.set(p.array,v*3);norm.set(n.array,v*3);for(let j=0;j<p.count;j++){col.set([c.r,c.g,c.b],(v+j)*3)}if(geo.index)for(const i of geo.index.array)idx[k++]=v+i;else for(let j=0;j<p.count;j++)idx[k++]=v+j;v+=p.count;geo.dispose()}
   const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('normal',new T.BufferAttribute(norm,3));g.setAttribute('color',new T.BufferAttribute(col,3));g.setIndex(new T.BufferAttribute(idx,1));g.computeBoundingBox();g.computeBoundingSphere();return g;
 };
 function template(v,d,paint,low=false,includeOccupants=true){
   const W=d.r*2,L=(d.r+(d.len||0))*2*(v.variant==='mini-bus'?.79:1),H=d.height*(v.variant==='mini-bus'?.86:1);
   if(![W,L,H].every(x=>Number.isFinite(x)&&x>0))throw new RangeError('Invalid actor dimensions');
   const root=new T.Group();root.name='Indian-inspired '+v.variant;
   const buckets={body:[],glass:[],lights:[]};let target=buckets.body;
   function add(geo,color,x=0,y=0,z=0,rot=0){if(rot)geo.rotateZ(rot);geo.translate(x*W,y*H,z*L);(low&&target===buckets.lights?buckets.body:target).push({geo,color})}
   const box=(color,w,h,l,x=0,y=0,z=0)=>add(new T.BoxGeometry(w*W,h*H,l*L),color,x,y,z);
   const ball=(color,w,h,l,x=0,y=0,z=0)=>{const g=new T.SphereGeometry(1,low?6:10,low?4:6);g.scale(w*W,h*H,l*L);add(g,color,x,y,z)};
   const cyl=(color,r,h,x,y,z,side=false)=>add(new T.CylinderGeometry(r,r,h,low?8:12),color,x,y,z,side?Math.PI/2:0);
   // Closed loft with trapezoidal cross-sections; curved silhouette, tapered ends.
   function loft(color,frames){const pts=[],faces=[];for(const [z,w,b,t,roof] of frames){pts.push(-w*W,b*H,z*L,w*W,b*H,z*L,w*roof*W,t*H,z*L,-w*roof*W,t*H,z*L)}
     for(let i=0;i<frames.length-1;i++){for(let j=0;j<4;j++){const a=i*4+j,b=i*4+(j+1)%4,c=(i+1)*4+(j+1)%4,d=(i+1)*4+j;faces.push(a,b,c,a,c,d)}}faces.push(0,3,2,0,2,1);const e=(frames.length-1)*4;faces.push(e,e+1,e+2,e,e+2,e+3);const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pts,3));geo.setIndex(faces);geo.computeVertexNormals();target.push({geo,color})}
   function pane(corners,color=C.glass){const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(corners.flatMap(([x,y,z])=>[x*W,y*H,z*L]),3));geo.setIndex([0,1,2,0,2,3]);geo.computeVertexNormals();(low?buckets.body:buckets.glass).push({geo,color:low?0x354754:color})}
   function human(x,y,z,shirt=0x467c8b,helmet=false){if(!includeOccupants)return;ball(shirt,.062,.12,.048,x,y+.10,z);ball(C.skin,.045,.055,.041,x,y+.245,z+.008);if(helmet)ball(0x20252b,.054,.058,.05,x,y+.255,z);else ball(0x2c2522,.045,.028,.042,x,y+.277,z-.005)}
   function lamps(front=.485,rear=-.485,y=.38,x=.32){target=buckets.lights;for(const side of [-1,1]){box(C.head,.18,.075,.016,side*x,y,front);box(C.tail,.17,.07,.016,side*x,y,rear);box(C.amber,.045,.058,.014,side*(x+.07),y,front)}target=buckets.body;}
   function plate(z,y,taxi=false){box(taxi?0xe9c541:0xf0f0e9,.25,.057,.012,0,y,z);const sign=Math.sign(z);if(low)return;for(let i=0;i<7;i++)box(0x353b39,.014,.024,.004,-.088+i*.029,y,z+sign*.007)}
   function wheel(x,z,r,wide){const old=target;target=[]; const y=r/H;const center=new T.Group();center.position.set(x*W,r,z*L);center.name='wheelPivot';
     // Use local coordinates relative to pivot before merging so the wheel may roll independently.
     cyl(C.rubber,r,wide,0,0,0,true);cyl(C.hub,r*.63,wide*1.035,0,0,0,true);cyl(C.dark,r*.25,wide*1.06,0,0,0,true);
     if(low){for(const piece of target){piece.geo.translate(x*W,r,z*L);buckets.body.push(piece)}target=old;return;}
     const m=new T.Mesh(merge(target),materials.body);m.castShadow=true;m.receiveShadow=true;center.add(m);root.add(center);target=old;
   }
   function cabin(rear,front,base,top,wide,roof,withDriver=true){const ry=top-.045,rz0=rear+.07,rz1=front-.09;box(paint,wide*roof*2,.055,rz1-rz0,0,ry+.024,(rz0+rz1)/2);box(C.seat,wide*1.5,.06,front-rear,0,base,(front+rear)/2);
     // Four pillars, roof rails and separate panes. Driver at right (x=- in demo frame).
     for(const side of[-1,1]){for(const z of[rear+.015,front-.015])box(paint,.055,top-base,.035,side*wide,(base+top)/2,z);box(paint,.04,top-base,.03,side*wide,(base+top)/2,(rear+front)/2);const bx=side*(wide+.002),tx=side*wide*roof;pane([[bx,base+.03,rear+.04],[bx,base+.03,front-.04],[tx,ry,rz1],[tx,ry,rz0]]);}
     for(const z of[rear,front]){const tz=z===rear?rz0:rz1;pane([[-wide+.025,base+.03,z],[wide-.025,base+.03,z],[wide*roof,ry,tz],[-wide*roof,ry,tz]])}
     if(withDriver)human(-wide*.48,base-.03,(rear+front)/2+.05,0x405f75);
   }
   const k=v.variant;
   if(v.base==='car'){
     const roof=k==='sedan'?.93:k==='suv'?.96:.98,base=k==='suv'?.62:.57;
     loft(paint,[[-.48,.35,.26,base-.06,.94],[-.35,.46,.24,base,.97],[.24,.46,.24,base,1],[.41,.43,.25,base-.08,.95],[.48,.34,.29,base-.12,.95]]);
     const rear=k==='sedan'?-.22:-.37,front=k==='van'?.34:k==='suv'?.25:.17;
     cabin(rear,front,base-.01,roof,.41,k==='van'?.94:.79);
     for(const side of[-1,1]){box(C.trim,.025,.09,.68,side*.465,.27,0);for(const z of[-.15,.14])box(C.hub,.013,.022,.075,side*.47,base-.04,z);box(C.dark,.065,.052,.10,side*.44,base+.06,front-.02)}
     box(C.dark,.68,.08,.035,0,.31,.472);box(C.hub,.46,.026,.014,0,.31,.492);box(C.trim,.66,.05,.024,0,.31,-.475);lamps(.485,-.485,base-.19);plate(.494,.235,k==='van');plate(-.494,.25,k==='van');
     const r=Math.min(.22*H,.125*L,.20*W);for(const side of[-1,1])for(const z of[-.32,.32])wheel(side*.40,z,r,W*.16);
     if(k==='suv'){for(const side of[-1,1])box(C.dark,.045,.025,.54,side*.30,.985,-.04)}
   }else if(v.base==='auto'){
     const e=k==='e-rickshaw',rear=-.43,front=e?.36:.23;
     loft(paint,[[-.47,.33,.15,.24,.85],[-.34,.47,.15,.24,1],[.13,.43,.15,.23,.94],[.37,.25,.16,.28,.83],[.48,.15,.24,.35,.88]]);
     box(C.seat,e?.72:.68,.14,.25,0,.29,-.23);box(C.seat,.55,.12,.22,0,.30,.10);box(C.dark,.76,.18,.065,0,.41,-.38);box(C.trim,.62,.035,.23,0,.245,.13);
     // Recognizable yellow-on-green/black canvas top, open passenger sides, three wheels.
     const canopy=e?0x3d77a2:0xf0bc36;
     loft(canopy,e?[[rear,.44,.89,.96,.98],[-.30,.46,.89,.975,.96],[.25,.46,.89,.975,.96],[front,.44,.89,.96,.98]]:[[rear,.39,.89,.94,.90],[-.30,.46,.89,.985,.82],[.15,.43,.89,.985,.82],[front,.34,.87,.94,.90]]);
     if(e){for(const side of[-1,1]){box(0x253139,.035,.14,.39,side*.44,.47,-.15);box(C.hub,.022,.025,.40,side*.47,.56,-.14)}box(0xeae5da,.64,.032,.029,0,.95,front);}
     for(const side of[-1,1]){for(const z of[rear+.02,front-.02])box(C.dark,.029,.42,.032,side*.38,.68,z);box(C.hub,.022,.025,.21,side*.45,.63,-.16)}
     pane([[-.34,.53,front],[.34,.53,front],[.30,.89,front-.04],[-.30,.89,front-.04]]);
     human(0,.36,.08,0x34604e);human(.15,.36,-.25,0xc79351);box(C.dark,.31,.022,.025,0,.62,.25);ball(C.dark,.20,.07,.14,0,.36,.32);lamps(.46,-.48,.38,.22);plate(.45,.28,true);plate(-.485,.30,true);
     const r=Math.min(.18*H,.13*L,.20*W);wheel(0,.36,r,W*.16);for(const side of[-1,1])wheel(side*.38,-.31,r,W*.18);
   }else if(k==='bicycle'){
     const r=Math.min(.22*H,.19*L),wide=W*.11;
     const tube=(color,a,b,radius=.019)=>{const p=new T.Vector3(a[0]*W,a[1]*H,a[2]*L),q=new T.Vector3(b[0]*W,b[1]*H,b[2]*L),v=q.clone().sub(p);const geo=new T.CylinderGeometry(radius,radius,v.length(),low?6:10);geo.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.clone().normalize()));geo.translate(...p.add(q).multiplyScalar(.5).toArray());target.push({geo,color})};
     const y=r/H,A=[0,y,-.34],B=[0,y,.34],C0=[0,.36,-.02],D=[0,.65,-.14],E=[0,.70,.21];for(const [a,b]of[[A,C0],[A,D],[C0,D],[D,E],[C0,E],[E,B]])tube(paint,a,b);
     tube(C.hub,E,[0,.81,.21]);box(C.dark,.7,.022,.022,0,.82,.21);box(C.seat,.35,.035,.17,0,.70,-.14);cyl(C.trim,.045,.06,0,.36,-.02,true);human(0,.62,-.09,0x52705d,true);
     wheel(0,.34,r,wide);wheel(0,-.34,r,wide);target=buckets.lights;box(C.tail,.14,.035,.012,0,.52,-.24);target=buckets.body;
   }else if(v.base==='bike'){
     const scooter=k==='scooter',r=Math.min(.22*H,.16*L,.32*W),wide=W*.29;
     // Central lower chassis, rear mudguard, two separate upright wheels.
     box(C.dark,.25,.12,.65,0,.28,0);ball(paint,scooter?.40:.36,.11,.24,0,.40,-.20);box(C.seat,.66,.065,.38,0,.49,-.13);
     if(scooter){loft(paint,[[.10,.34,.26,.40,.85],[.22,.45,.24,.60,.85],[.30,.30,.32,.71,.78]]);box(paint,.68,.075,.25,0,.28,.03)}
     else {ball(paint,.37,.13,.19,0,.47,.10);box(C.trim,.45,.16,.24,0,.30,0);for(const side of[-1,1])box(C.hub,.08,.055,.33,side*.36,.23,-.14)}
     for(const side of[-1,1])box(C.hub,.06,.32,.04,side*.15,.40,.31);box(C.dark,.84,.04,.04,0,.66,.27);for(const side of[-1,1]){box(C.dark,.07,.19,.028,side*.36,.69,.29);ball(C.hub,.105,.035,.035,side*.37,.79,.30)}
     human(0,.48,-.10,0x2b5c6b,true);target=buckets.lights;ball(C.head,.20,.065,.025,0,.59,.37);box(C.tail,.34,.043,.015,0,.43,-.45);target=buckets.body;plate(-.475,.34);wheel(0,.34,r,wide);wheel(0,-.34,r,wide);
   }else {
     const bus=k!=='truck',rear=bus?-.46:-.43,front=bus?.47:.46,base=bus?.43:.46;
     loft(paint,[[rear,.41,.16,base,.96],[-.35,.46,.16,base,1],[.35,.46,.16,base,1],[front,.41,.18,base,.93]]);
     if(bus){cabin(rear+.02,front-.02,base,.97,.43,.94,true);for(const side of[-1,1]){for(let i=0;i<5;i++)box(paint,.026,.42,.025,side*.431,.68,-.36+i*.16);box(0xf3d259,.018,.055,.86,side*.462,.39,0);box(C.dark,.027,.045,.86,side*.46,.21,0)}box(0xd1d4d0,.64,.05,.026,0,.91,.475);for(let i=0;i<9;i++)box(C.dark,.035,.021,.004,-.24+i*.06,.91,.491);}
     else {cabin(.10,.44,base,.85,.43,.89,true);box(0xb57a43,.91,.58,.54,0,.46,-.17);box(C.trim,.96,.043,.58,0,.76,-.17);for(const side of[-1,1])for(let i=0;i<4;i++)box(0x805735,.02,.55,.017,side*.464,.46,-.39+i*.14);box(0xe4b84e,.93,.045,.54,0,.32,-.17);}
     box(C.dark,.72,.09,.025,0,.25,.48);box(C.hub,.55,.025,.013,0,.25,.494);lamps(.483,-.478,.24);plate(.49,.155,true);plate(-.48,.15,true);
     const r=Math.min(.125*H,.09*L,.16*W);for(const side of[-1,1])for(const z of[-.31,.30])wheel(side*.385,z,r,W*.18);
   }
   for(const [key,parts]of Object.entries(buckets)){if(!parts.length)continue;const m=new T.Mesh(merge(parts),materials[key]);m.name='traffic-'+key;m.castShadow=key==='body';m.receiveShadow=true;root.add(m)}
   root.updateMatrixWorld(true);const box3=new T.Box3().setFromObject(root),size=box3.getSize(new T.Vector3());
   // Geometry is deliberately fitted only inward, retaining ground and centering.
   const fitted=new T.Group(),scale=new T.Vector3(Math.min(1,W/size.x),Math.min(1,H/size.y),Math.min(1,L/size.z));const center=box3.getCenter(new T.Vector3());root.position.set(-center.x,-box3.min.y,-center.z);fitted.scale.copy(scale);fitted.add(root);
   fitted.userData.footprint={w:size.x*scale.x,d:size.z*scale.z,h:size.y*scale.y};fitted.userData.variant=k;
   if(v.base==='bike'){
     const cycle=k==='bicycle',sy=cycle?.7175:.5225,sz=cycle?-.14:-.095;
     fitted.userData.riderAnchor={
       seat:[-center.x*scale.x,(sy*H-box3.min.y)*scale.y,(sz*L-center.z)*scale.z],
       width:Math.min(1,W/.61),height:Math.min(1,H/1.51),
       depth:Math.min(1.4,(cycle?.35:.365)*L*scale.z/(cycle?.583:.42))
     };
   }
   if(v.base==='auto'){
     // Cushion and handlebar positions come directly from the actual authored
     // boxes above. Convert to final actor space, including ground/center fit.
     const at=([x,y,z])=>[(x*W-center.x)*scale.x,(y*H-box3.min.y)*scale.y,(z*L-center.z)*scale.z];
     const seat=at([0,.36,.10]),headroom=at([0,.865,.10])[1];
     fitted.userData.seatAnchors={driver:{seat,headroom,height:Math.min(1.55,(headroom-seat[1]-.025)/.59),handTargets:{L:at([.125,.62,.25]),R:at([-.125,.62,.25])},footTargets:{L:at([.10,.27,.20]),R:at([-.10,.27,.20])},pose:'auto'}};
   }
   return fitted;
 }
 function build(type,options={}){const v=trafficVariantFor(type,{...options,seed:options.seed??sequence++});if(!v||disposed)return null;const d=options.footprint||(typeof dimensions==='function'?dimensions(type,v.variant,options.seed):dimensions[type]||dimensions[v.base]);if(!d)return null;const low=options.lod==='low',includeOccupants=options.occupants!==false,paint=Number.isInteger(options.paint)&&options.paint>=0&&options.paint<=0xffffff?options.paint:palettes[v.base][v.palette],key=`${v.variant}:${paint}:${d.r}:${d.len||0}:${d.height}:${low}:${includeOccupants}`;
   let model=templates.get(key);if(!model){model=template(v,d,paint,low,includeOccupants);templates.set(key,model)}
   const clone=model.clone(true);clone.userData.wheels=[];clone.traverse(o=>{if(o.name==='wheelPivot')clone.userData.wheels.push(o)});clone.userData.lod=low?'low':'high';clone.userData.includesOccupants=includeOccupants;clone.userData.shared=true;return clone;
 }
 function dispose(){if(disposed)return;disposed=true;const geos=new Set();for(const model of templates.values())model.traverse(o=>{if(o.isMesh)geos.add(o.geometry)});for(const g of geos)g.dispose();for(const m of Object.values(materials))m.dispose();templates.clear();}
 function animate(model,speed,dt){if(!Number.isFinite(speed)||!Number.isFinite(dt)||dt<0)return;const radius=Math.max(.06,(model?.userData?.footprint?.h||1.4)*.18);for(const w of model?.userData?.wheels||[])w.rotation.x=(w.rotation.x+speed*Math.min(dt,.15)/radius)%(Math.PI*2);}
 return {build,dispose,animate,get templateCount(){return templates.size}};
}
