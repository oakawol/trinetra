// Original simplified meshes. Positions are in the fictional simulation, not real coordinates.
export const INDORE_LANDMARKS=Object.freeze([
  Object.freeze({id:'rajwada',name:'Rajwada',x:-296,z:-136,yaw:Math.PI,roadX:-296,roadZ:-160,area:'Old city'}),
  Object.freeze({id:'gandhi-hall',name:'Gandhi Hall',x:-24,z:-184,yaw:0,roadX:-24,roadZ:-160,area:'Heritage district'}),
  Object.freeze({id:'krishnapura',name:'Krishnapura Chhatris',x:-184,z:-136,yaw:Math.PI,roadX:-184,roadZ:-160,area:'Old city memorials'}),
  Object.freeze({id:'lal-bagh',name:'Lal Bagh',x:-136,z:136,yaw:-Math.PI/2,roadX:-160,roadZ:136,area:'Heritage district'}),
]);
const texColors={shadow:0x231c18,wood:0x884c32,beam:0x513226,ochre:0xc8875b,red:0xa85539,rose:0xc08366,
  stone:0xc3a990,light:0xe8d6b4,cream:0xe8d9b7,sand:0xad9277,rooftile:0x9b624d,metal:0x51554c,
  darkglass:0x3b4343,clock:0xe6dcc0,gold:0xbc8e46,olive:0xa7a895};

function design(THREE,id){
  const parts=[];
  const add=(geo,key,x,y,z)=>{geo.translate(x,y,z);parts.push({geo,color:new THREE.Color(texColors[key])});};
  const box=(x,y,z,w,h,d,c)=>add(new THREE.BoxGeometry(w,h,d),c,x,y,z);
  const col=(x,y,z,r,h,c,sides=10,top=r)=>add(new THREE.CylinderGeometry(top,r,h,sides),c,x,y,z);
  const lathe=(x,y,z,profile,c,sides=16)=>add(new THREE.LatheGeometry(profile.map(([r,h])=>new THREE.Vector2(r,h)),sides),c,x,y,z);
  const arch=(x,y,z,w,h,c,pointed=false)=>{
    const p=new THREE.Shape(),r=w/2,base=h-(pointed?r*1.25:r);
    p.moveTo(-r,0);p.lineTo(r,0);p.lineTo(r,base);
    if(pointed){p.quadraticCurveTo(r*.82,base+r*.7,0,h);p.quadraticCurveTo(-r*.82,base+r*.7,-r,base);}
    else p.absarc(0,base,r,0,Math.PI,false);
    p.closePath();add(new THREE.ExtrudeGeometry(p,{depth:.085,bevelEnabled:false,curveSegments:5}),c,x,y,z);
  };
  const window=(x,y,z,w,h,trim='light',pointed=false)=>{
    arch(x,y-.09,z,w+.33,h+.3,trim,pointed);arch(x,y,z+.10,w,h,'darkglass',pointed);
    box(x,y-.09,z+.17,w+.48,.13,.25,trim);
  };
  // Side and rear architectural bays, original simplified geometry, not
  // measured reconstruction. All faces remain inside the assigned envelope.
  const faceBox=(x,y,z,w,h,d,key,yaw=0)=>{const g=new THREE.BoxGeometry(w,h,d);g.rotateY(yaw);add(g,key,x,y,z);};
  const facePanel=(x,y,z,w,h,key,yaw)=>{const g=new THREE.PlaneGeometry(w,h);g.rotateY(yaw);add(g,key,x,y,z);};
  const faceWindow=(x,y,z,w,h,yaw,trim='light')=>{
    const nx=Math.sin(yaw),nz=Math.cos(yaw),tx=Math.cos(yaw),tz=-Math.sin(yaw);
    facePanel(x,y,z,w+.27,h+.24,trim,yaw);
    facePanel(x+nx*.045,y,z+nz*.045,w,h,'darkglass',yaw);
    facePanel(x+nx*.07,y,z+nz*.07,.075,h,trim,yaw);
    facePanel(x+nx*.07,y+h*.13,z+nz*.07,w,.07,trim,yaw);
    facePanel(x+nx*.08,y-h*.58,z+nz*.08,w+.35,.12,trim,yaw);
  };
  if(id==='rajwada'){
    box(0,.22,0,21,.44,11,'sand');
    box(0,3.65,0,20.1,6.9,10.2,'stone');
    box(0,10.76,-.25,19.7,7.5,9.3,'wood');
    for(const side of [-1,1]){
      col(side*9.12,4.72,3.51,1.75,9.0,'ochre',12);
      col(side*9.12,11.47,3.51,1.49,4.5,'wood',12);
      for(const h of [1.4,4.6,7.06,9.05,11.0,13.15])col(side*9.12,h,3.51,1.82,.18,'light',12);
      lathe(side*9.12,13.71,3.51,[[1.68,0],[1.55,.38],[1.08,1.02],[.51,1.64],[.12,1.79]],'rooftile',12);
    }
    arch(0,.45,5.17,4.7,5.65,'light');arch(0,.47,5.28,4.05,5.18,'beam');
    box(0,2.55,5.39,.11,4.12,.10,'metal');
    for(const xx of [-1.55,-.8,.8,1.55])for(const yy of [1.09,1.91,2.73,3.55])box(xx,yy,5.38,.13,.13,.06,'gold');
    for(const x of [-6.75,-4.25,4.25,6.75])for(const y of [1.32,4.19])window(x,y,5.12,1.03,1.69,'light');
    for(const y of [7.16,8.97,10.76,12.54]){
      box(0,y-.07,4.52,18.3,.22,1.36,'beam');
      for(const x of [-7.47,-5,-2.5,0,2.5,5,7.47]){
        window(x,y+.15,4.44,.97,1.28,'ochre');
        box(x,y+.17,5.01,1.52,.20,.42,'light');
        box(x,y+.42,4.97,.055,.42,.15,'beam');
      }
    }
    for(const side of [-1,1]){
      const yaw=side*Math.PI/2;
      for(const z of [-3.0,-.65,1.65])for(const y of [2.5,5.0,7.85,9.65,11.45,13.23])faceWindow(side*(y>7?9.88:10.08),y,z,1.05,y>7?1.12:1.48,yaw,y>7?'ochre':'light');
      for(const y of [6.92,9.0,12.5])faceBox(side*9.9,y,-.3,8.8,.17,.25,'beam',yaw);
    }
    for(const x of [-7,-4.5,-2,2,4.5,7])for(const y of [2.6,4.9,7.8,9.5,11.3,13.1])faceWindow(x,y,y>7?-4.96:-5.14,.9,1.2,Math.PI,y>7?'ochre':'light');
    box(0,14.52,-.25,19.9,.35,9.8,'beam');
    for(const x of [-5,0,5])lathe(x,14.7,3.7,[[1.07,0],[1.05,.37],[.73,.75],[.1,1.0]],'rooftile',10);
  }else if(id==='gandhi-hall'){
    box(0,.24,0,21,.48,10.8,'sand');box(0,3.54,-.4,19.9,6.1,9.8,'red');
    box(0,6.67,-.6,20.44,.29,10.02,'light');
    box(0,6.1,1.86,5.15,11.23,5.05,'red');
    for(const yy of [4.8,8.2,10.0,11.58])box(0,yy,1.86,5.55,.32,5.36,'light');
    for(const x of [-8,-5.15,5.15,8]){
      window(x,1.28,4.54,1.42,3.73,'light',true);
      box(x-1.08,3.25,4.55,.26,4.68,.45,'rose');
    }
    arch(0,.43,4.43,3.13,4.27,'light',true);arch(0,.46,4.54,2.58,3.95,'shadow',true);
    const disk=new THREE.CylinderGeometry(1.11,1.11,.13,32);disk.rotateX(Math.PI/2);add(disk,'clock',0,9.1,4.48);
    for(let i=0;i<12;i++){
      const a=i/12*Math.PI*2;
      box(Math.sin(a)*.87,9.1+Math.cos(a)*.87,4.55,.09,.11,.05,'beam');
    }
    box(0,9.39,4.56,.08,.62,.06,'beam');box(.21,9.11,4.56,.47,.08,.06,'beam');
    lathe(0,11.69,1.86,[[2.38,0],[2.39,.3],[2.19,1.08],[1.45,1.7],[.52,2.15],[.08,2.62]],'olive');
    for(const x of [-8.1,8.1]){
      box(x,6.28,2.71,3.0,1.8,3.0,'rose');
      lathe(x,7.2,2.71,[[1.37,0],[1.38,.5],[.99,1.08],[.36,1.4],[.04,1.78]],'olive',14);
      col(x,9.06,2.71,.07,.57,'gold',8,0);
    }
    for(const side of [-1,1]){
      const yaw=side*Math.PI/2;
      for(const z of [-3.6,-.4,2.6])faceWindow(side*9.98,3.45,z,1.38,3.45,yaw,'light');
      faceBox(side*9.99,5.77,-.4,9.5,.16,.16,'light',yaw);
    }
    for(const x of [-8,-5,-2.5,2.5,5,8])faceWindow(x,3.35,-5.35,1.42,3.15,Math.PI,'light');
    col(0,14.46,1.86,.08,.8,'gold',10,0);
  }else if(id==='krishnapura'){
    box(0,.29,.24,22.4,.58,10.9,'sand');box(0,.62,3.95,20.8,.19,2.4,'light');
    for(const [x,z,s] of [[-7.12,-.45,.79],[0,-.25,1],[7.12,-.75,.83]]){
      box(x,.84,z,6.55, .43,6.25,'stone');box(x,1.16,z,6.16,.27,5.82,'light');
      box(x,2.17,z-.38,4.02,2.11,3.91,'sand');
      arch(x,1.27,z+1.65,1.75,2.50,'shadow',true);
      for(const dx of [-2.36,2.36])for(const dz of [-2.16,2.16]){
        col(x+dx,2.8,z+dz,.26,2.9,'light',8,.21);
        box(x+dx,1.43,z+dz,.62,.25,.62,'sand');
        box(x+dx,4.16,z+dz,.63,.28,.63,'light');
      }
      box(x,4.45,z,5.5,.56,5.36,'stone');
      lathe(x,4.68,z,[[2.48,0],[2.45,.49],[2.22,1.15*s],[1.62,1.95*s],[1.05,2.7*s],[.5,3.4*s],[.14,3.95*s],[.02,4.24*s]],'sand',16);
      for(const a of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
        const px=x+Math.cos(a)*1.85,pz=z+Math.sin(a)*1.85;
        lathe(px,5.2,pz,[[.45,0],[.4,.23],[.24,.62],[.025,.95]],'light',8);
      }
      for(const dx of [-2.36,2.36])for(const dz of [-2.16,2.16])for(const y of [1.76,3.96])col(x+dx,y,z+dz,.33,.10,'sand',8);
      for(const side of [-1,1])for(const u of [-1.85,-.92,0,.92,1.85])box(x+u,4.43,z+side*2.71,.28,.31,.16,'light');
      col(x,4.72+4.33*s,z,.09,.34,'gold',6,0);
    }
  }else if(id==='lal-bagh'){
    box(0,.24,0,22.3,.48,11,'stone');box(0,4.08,-.30,21.8,7.7,9.8,'cream');
    box(0,4.44,3.73,8.6,8.22,2.9,'cream');box(0,8.74,3.69,8.93,.34,3.17,'light');
    box(0,8.10,-.3,22.1,.30,10.12,'light');
    box(0,8.37,-.39,21.65,.23,9.57,'rooftile');
    for(const x of [-9,-7,-5,5,7,9])for(const y of [1.16,3.6,5.97]){
      box(x,y+.71,4.66,1.31,1.66,.14,'light');box(x,y+.71,4.76,.96,1.37,.09,'darkglass');
      box(x,y+.71,4.83,.055,1.37,.06,'light');box(x,y-.12,4.84,1.5,.14,.30,'stone');
    }
    for(const x of [-3.55,-1.2,1.2,3.55]){
      col(x,4.77,5.35,.27,5.15,'light',12,.20);
      box(x,2.15,5.36,.68,.36,.66,'stone');box(x,7.4,5.36,.66,.25,.65,'stone');
    }
    arch(0,.52,5.23,2.62,2.42,'light');arch(0,.60,5.33,2.1,2.1,'shadow');
    for(const x of [-2.33,0,2.33])window(x,3.03,5.23,1.05,2.42,'light');
    box(0,2.15,5.31,8.2,.27,.97,'stone');box(0,7.77,5.30,8.5,.26,.71,'light');
    for(const side of [-1,1]){
      const yaw=side*Math.PI/2;
      for(const z of [-3.8,-1.6,.7,2.9])for(const y of [1.85,4.25,6.65])faceWindow(side*10.93,y,z,.93,1.45,yaw,'light');
      for(const z of [-4.7,-.5,3.8])faceBox(side*10.96,4.11,z,.26,7.2,.22,'light',yaw);
    }
    for(const x of [-9,-7,-5,-2.5,0,2.5,5,7,9])for(const y of [1.85,4.25,6.65])faceWindow(x,y,-5.28,.94,1.46,Math.PI,'light');
    for(const yy of [2.85,5.28,7.75])box(0,yy,-5.24,21.8,.13,.19,'light');
  }else throw new RangeError('Unknown Indore landmark '+id);
  return parts;
}

// Bake every building into one vertex-colored mesh. No assets or runtime
// textures are fetched and all decorative pieces share one material.
export function createIndoreLandmark(THREE,spec,{halfW,halfD}={}){
  if(!(halfW>0&&halfD>0))throw new TypeError('A positive anchor envelope is required');
  const parts=design(THREE,spec.id);
  const nv=parts.reduce((sum,{geo})=>sum+geo.attributes.position.count,0);
  const ni=parts.reduce((sum,{geo})=>sum+(geo.index?.count??geo.attributes.position.count),0);
  const pos=new Float32Array(nv*3), norm=new Float32Array(nv*3), rgb=new Float32Array(nv*3);
  const indices=nv>65535?new Uint32Array(ni):new Uint16Array(ni);
  let vertex=0,index=0;
  for(const {geo,color} of parts){
    const p=geo.attributes.position,n=geo.attributes.normal, ix=geo.index;
    pos.set(p.array,vertex*3);norm.set(n.array,vertex*3);
    for(let j=0;j<p.count;j++){
      const v=(vertex+j)*3;
      const shade=.985+.028*Math.sin((vertex+1)*.017);rgb[v]=Math.min(1,color.r*shade);rgb[v+1]=Math.min(1,color.g*shade);rgb[v+2]=Math.min(1,color.b*shade);
    }
    const total=ix?.count??p.count;
    for(let i=0;i<total;i++)indices[index+i]=vertex+(ix?ix.getX(i):i);
    vertex+=p.count;index+=total;geo.dispose();
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(pos,3));
  g.setAttribute('normal',new THREE.BufferAttribute(norm,3));
  g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  g.setIndex(new THREE.BufferAttribute(indices,1));
  g.computeBoundingBox();
  const bbox=g.boundingBox, p=new THREE.Vector3(),size=new THREE.Vector3();
  bbox.getCenter(p);bbox.getSize(size);
  g.translate(-p.x,-bbox.min.y,-p.z);
  const m=new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.86}));
  const sideways=Math.abs(Math.sin(spec.yaw))>.9;
  const scale=Math.min(1.45,(halfW*2-.2)/(sideways?size.z:size.x),(halfD*2-.2)/(sideways?size.x:size.z));
  if(scale<=0){g.dispose();m.material.dispose();throw new RangeError('Landmark anchor too small');}
  m.scale.setScalar(scale);m.position.set(spec.x,0,spec.z);m.rotation.y=spec.yaw;
  m.name=spec.name;m.userData.visualOnly=true;
  return m;
}
