/**
 * Original, fictional Indore-inspired architectural set dressing.
 * No actual surveyed building reconstruction, no downloaded art.
 * The existing parcel footprint is authoritative. Every visible solid
 * (including balconies/awnings) stays inside its original XY plan.
 */
const finite=Number.isFinite,clamp=(value,lo,hi)=>Math.min(hi,Math.max(lo,value));
const hash=key=>{let h=2166136261;for(const c of String(key))h=Math.imul(h^c.charCodeAt(0),16777619);return(h>>>0)/4294967296;};
const colors={
 heritage:{wall:[0xc49c78,0xd0aa80,0xb58e72,0xe3c4a1],trim:[0xe7cbb0,0xc09a73,0x9e785b],base:[0x958575,0x89796b],glass:[0x354844,0x485b55,0x343c39],awning:[0x824638,0x947245,0x455d57]},
 market:{wall:[0xd5c7ae,0xc5a78d,0xb7c3ae,0xd6b4a2,0xb4c1bc],trim:[0x78695e,0xe5d5be,0xa69b88],base:[0x847d71,0x706c65],glass:[0x3a4849,0x516265,0x454b4b],awning:[0x8b3c37,0x507369,0xc09a53,0x595b70]},
 commercial:{wall:[0xd0d1ca,0x9da6a4,0xb4bfc1,0xa8a9a4],trim:[0x6a797b,0xd5d4cb,0x7e8a8a],base:[0x626a69,0x7d817c],glass:[0x405a66,0x5e7880,0x526671,0x354b55],awning:[0x657477,0x4f5c5f]},
 residential:{wall:[0xe2d5be,0xb9c6be,0xc7b5a3,0xd2b1a0,0xb6c4ca],trim:[0x947e68,0xe9deca,0xa5a69d],base:[0x938b7d,0x797a72],glass:[0x44504f,0x57665e,0x3a4646],awning:[0x7e8c77,0xa78665,0x818080]}
};
export const INDORE_BUILDING_ARCHETYPES=Object.freeze(Object.keys(colors));
const pick=(arr,key)=>arr[Math.min(arr.length-1,Math.floor(hash(key)*arr.length))];
function lightTint(hex,delta){const r=clamp((hex>>16&255)+delta,0,255),g=clamp((hex>>8&255)+delta,0,255),b=clamp((hex&255)+delta,0,255);return (r<<16)|(g<<8)|b;}
function nearestRoad(graph,x,z){
 let best=null;for(const e of graph?.edges||[]){const a=graph.nodes?.[e.a],b=graph.nodes?.[e.b];if(!a||!b)continue;const dx=b.x-a.x,dz=b.z-a.z,d2=dx*dx+dz*dz;if(!d2)continue;const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/d2,0,1),rx=a.x+t*dx,rz=a.z+t*dz,d=Math.hypot(x-rx,z-rz);if(!best||d<best.distance)best={district:e.district||'',x:rx,z:rz,distance:d};}
 return best;
}
function facadeToRoad(p,road){
 if(!road)return 0;const dx=road.x-p.x,dz=road.z-p.z;
 return Math.abs(dx)>Math.abs(dz)?(dx>0?1:3):(dz>0?0:2);
}
function chooseArchetype(district,key,height){
 const r=hash(key+'kind');
 if(district==='Bazaar')return height<20&&r<.45?'heritage':r<.83?'market':'residential';
 if(district==='Avenue')return r<.68?'commercial':'residential';
 if(district==='Ring Road')return r<.2?'market':r<.42?'commercial':'residential';
 return r<.13?'heritage':r<.42?'market':r<.67?'commercial':'residential';
}
/**
 * Pure model description. All component centres use parcel-local metres,
 * axis-aligned geometry or quarter-turn yaw, so exact extents are testable.
 * The full rectangular ground plinth matches the original building anchor.
 */
export function describeIndoreBuilding(parcel,{graph=null,seed=57}={}){
 const {x,z,halfW,halfD}=parcel||{};
 if(![x,z,halfW,halfD].every(finite)||halfW<2||halfD<2)return null;
 const key=seed+':'+x+':'+z,road=nearestRoad(graph,x,z),district=road?.district||'Local Street';
 const h=clamp(finite(parcel.height)?parcel.height:14+hash(key+'height')*17,6,40);
 const archetype=chooseArchetype(district,key,h),palette=colors[archetype],front=facadeToRoad(parcel,road);
 const wall=pick(palette.wall,key+'wall'),trim=pick(palette.trim,key+'trim'),base=pick(palette.base,key+'base'),awning=pick(palette.awning,key+'awning');
 const parts=[];let outsideRejected=0;
 const add=(geometry,material,kind,cx,cy,cz,w,hh,d,yaw,tint,near=false)=>{
  if(![cx,cy,cz,w,hh,d,yaw].every(finite)||w<=0||hh<=0||d<=0)return;
  const ex=Math.abs(Math.cos(yaw))*w/2+Math.abs(Math.sin(yaw))*d/2,ez=Math.abs(Math.sin(yaw))*w/2+Math.abs(Math.cos(yaw))*d/2;
  // A rejected component never protrudes beyond the authoritative footprint.
  if(Math.abs(cx)+ex>halfW+1e-6||Math.abs(cz)+ez>halfD+1e-6||cy-hh/2<-.001||cy+hh/2>h+.001){outsideRejected++;return;}
  parts.push({geometry,material,kind,x:cx,y:cy,z:cz,w,h:hh,d,yaw,tint,near});
 };
 const box=(kind,cx,cy,cz,w,hh,d,tint,near=false,material='masonry')=>add('box',material,kind,cx,cy,cz,w,hh,d,0,tint,near);
 const inset=Math.min(.92,Math.min(halfW,halfD)*.18),coreW=halfW-inset,coreD=halfD-inset;
 const roofTop=h-.72,ground=Math.min(3.7,Math.max(2.5,h*.21)),floorCount=Math.max(1,Math.min(10,Math.floor((roofTop-ground)/2.7))),floorH=(roofTop-ground)/floorCount;
 // Exact full-width low plinth; smaller wall inset encloses relief features.
 box('parcel-plinth',0,.16,0,2*halfW,.32,2*halfD,base);
 box('ground-wall',0,(ground+.32)/2,0,2*coreW,ground-.32,2*coreD,lightTint(wall,-12));
 box('upper-wall',0,(roofTop+ground)/2,0,2*coreW,roofTop-ground,2*coreD,wall);
 // Roof slab and layered parapet, with equipment kept below original height.
 box('roof-slab',0,roofTop+.1,0,2*(coreW+.13),.2,2*(coreD+.13),lightTint(base,18));
 const parapetH=.32,py=h-.23;
 for(const side of [0,1,2,3]){
  const alongX=side%2===0,sign=side<2?1:-1,span=alongX?coreW:coreD,depth=alongX?coreD:coreW;
  const face=(kind,along,cy,w,hh,d,offset,tint,near=false,material='masonry',geometry='box')=>{
    const normal=sign*(depth+offset);
    add(geometry,material,kind,alongX?along:normal,cy,alongX?normal:along,w,hh,d,alongX?0:Math.PI/2,tint,near);
  };
  face('parapet',0,py,span*2-.1,parapetH,.20,.04,trim);
  face('roof-cornice',0,roofTop-.06,span*2+.18,.15,.33,.16,lightTint(trim,10));
  // Vertical pilasters near corners plus smaller colour bands in the upper facade.
  for(const u of [-1,1])face('corner-pilaster',u*(span-.26),(roofTop+ground)/2,.42,Math.max(.1,roofTop-ground-.18),.18,.07,archetype==='commercial'?lightTint(trim,14):lightTint(wall,17));
  const primary=side===front,shopFace=primary&&(archetype==='market'||archetype==='heritage'||archetype==='commercial');
  const bayWidth=archetype==='commercial'?3.2:archetype==='heritage'?3.5:3.8;
  const bays=clamp(Math.floor((span*2-1)/bayWidth),2,6),spanUsable=span*2-1.3,bay=spanUsable/bays;
  const shopHeight=ground-.9,groundCy=.32+shopHeight/2;
  if(shopFace){
   for(let j=0;j<bays;j++){
    const u=-spanUsable/2+bay*(j+.5),width=bay*.86,shade=lightTint(pick(palette.awning,key+'canopy'+side+j),Math.round((hash(key+side+j)-.5)*22));
    face('shop-pilaster',u-bay*.44,groundCy,.22,shopHeight,.22,.12,trim);
    face('shop-reveal',u,groundCy,width,shopHeight,.18,.13,0x343a38);
    const shutter=archetype!=='commercial'&&j%3!==0&&hash(key+'shutter'+j)<.61;
    if(shutter){
     face('shutter',u,groundCy,width*.91,shopHeight*.95,.1,.23,pick([lightTint(base,19),0x878c7e,0x91958c,0x727d7c],key+'shuttercolor'+j),false,'metal');
     for(let k=1;k<7;k++)face('shutter-groove',u,.32+shopHeight*k/7,width*.86,.028,.05,.29,lightTint(base,-18),true,'metal');
    }else{
     face('storefront-glass',u,groundCy,width*.88,shopHeight*.92,.08,.24,pick(palette.glass,key+'shop'+j),false,'glass');
     for(const k of [-.25,.25])face('storefront-mullion',u+width*k,groundCy,.065,shopHeight*.92,.075,.29,trim,true,'metal');
     face('storefront-transom',u,groundCy+shopHeight*.24,width*.9,.09,.075,.29,trim,true,'metal');
     // Muted warm interior panel gives depth without transparent overlaps.
     face('shop-kickplate',u,.52,width*.85,.35,.10,.29,lightTint(base,-10),true);
    }
    // Shallow canopy entirely inside parcel; no overhang beyond collision.
    face('shop-canopy',u,ground-.25,width+.04,.15,Math.min(.72,inset*.8),Math.min(.38,inset*.42),shade,false);
    if(archetype==='market'||archetype==='heritage')for(let k=0;k<3;k++)face('canopy-rib',u+width*(k-1)*.28,ground-.15,.046,.06,Math.min(.68,inset*.7),Math.min(.38,inset*.42),lightTint(shade,25),true);
   }
  }else{
   // Recessed residential or side entrance, service and ventilation panels.
   const u=primary?0:(hash(key+side+'door')-.5)*span*.75;
   face('entrance-frame',u,groundCy,Math.min(2.4,bay*.68),shopHeight,.17,.13,trim);
   face('entrance-door',u,groundCy,Math.min(1.85,bay*.55),shopHeight*.88,.10,.22,0x4f514c,false,'metal');
  }
  face('ground-stringcourse',0,ground-.04,span*2+.10,.19,.3,.13,trim);
  for(let floor=0;floor<floorCount;floor++){
   const cy=ground+floorH*(floor+.5),rowKey=key+':'+side+':'+floor;
   const windowH=clamp(floorH*(archetype==='commercial'?.68:.55),.85,2.05);
   const bandTint=archetype==='commercial'?lightTint(trim,7):lightTint(wall,floor%2===0?8:-3);
   if(archetype==='commercial'||archetype==='heritage'||floor%2===0)
    face('floor-band',0,ground+floorH*floor+.09,span*2-.12,.13,.19,.08,bandTint);
   for(let j=0;j<bays;j++){
    const u=-spanUsable/2+bay*(j+.5),w=bay*(archetype==='commercial'?.78:archetype==='heritage'?.57:.63),wk=rowKey+':'+j;
    const glass=pick(palette.glass,wk+'glass');
    const arch=archetype==='heritage'&&(floor===0||primary);
    if(arch){
      face('arched-reveal',u,cy,w+.18,windowH+.16,.16,.11,trim,false,'masonry','arch');
      face('arched-window',u,cy-.025,w*.84,windowH*.86,.08,.22,glass,false,'glass','arch');
    }else{
      face('window-reveal',u,cy,w+.14,windowH+.12,.15,.10,primary?trim:lightTint(wall,-19));
      face('window-glass',u,cy,w*.89,windowH*.84,.09,.20,glass,false,'glass');
    }
    // Fine detail is only useful within a few city blocks.
    if(primary||floor<2){
      face('window-mullion',u,cy-.03,.052,windowH*.69,.065,.263,lightTint(trim,-15),true,'metal');
      if(archetype!=='commercial')face('window-sill',u,cy-windowH*.49,w+.19,.08,.24,.15,lightTint(trim,12),true);
      else face('window-transom',u,cy+windowH*.13,w*.90,.045,.065,.263,lightTint(trim,8),true,'metal');
    }
    // A shallow but real 3D balcony with a slab, railing and posts.
    if((archetype==='residential'||archetype==='heritage')&&primary&&floor%2===0&&j%2===0&&inset>.48){
      const off=inset*.42,bd=inset*.76,by=cy-windowH*.5-.12,bw=w+.25;
      face('balcony-slab',u,by,bw,.16,bd,off,trim);
      face('balcony-front',u,by+.42,bw,.12,.09,inset*.76,lightTint(trim,-15),true,'metal');
      for(const k of [-.46,-.15,.15,.46])face('balcony-rail',u+bw*k,by+.25,.047,.40,.06,inset*.76,lightTint(trim,-22),true,'metal');
    }
    // Occasional compact AC compressor; behind façade line no road obstruction.
    if(archetype==='residential'&&primary&&hash(wk+'ac')<.18)
      face('air-conditioner',u+w*.4,cy-windowH*.42,Math.min(.78,w*.32),.42,.3,.21,0xa8aca6,true,'metal');
   }
  }
 }
 // Low profile roof machinery: an enclosed stair core and dark tank are
 // integrated under the original bounding height, never jut above it.
 const roofW=Math.min(coreW*.44,2.6),roofD=Math.min(coreD*.42,2.4);
 box('roof-utility',coreW*.36,h-.28,-coreD*.24,roofW,.48,roofD,lightTint(wall,-13));
 if(archetype!=='commercial')add('cylinder','metal','roof-water-tank',-coreW*.31,h-.29,coreD*.28,Math.min(1.4,coreW*.7),.48,Math.min(1.4,coreD*.7),0,0x4f5655,true);
 return {x,z,halfW,halfD,height:h,district,archetype,front,parts,outsideRejected};
}
// One original, seamlessly repeating packed texture: R plaster grain,
// G large masonry courses, B roughness variation. Periodic value-noise
// lattices wrap exactly at their boundaries. World-space sampling below
// makes grain scale independent of the instanced box/window dimensions.
export function makeIndoreFinishPixels(size=128){
 size=clamp(Math.round(size),16,256);const data=new Uint8Array(size*size*4);
 const mod=(n,f)=>((n%f)+f)%f;
 const noise=(x,y,f)=>{
   const gx=x*f,gy=y*f,ix=Math.floor(gx),iy=Math.floor(gy),tx=gx-ix,ty=gy-iy,sx=tx*tx*(3-2*tx),sy=ty*ty*(3-2*ty);
   const p=(a,b)=>hash('plaster:'+f+':'+mod(a,f)+':'+mod(b,f));
   return (p(ix,iy)*(1-sx)+p(ix+1,iy)*sx)*(1-sy)+(p(ix,iy+1)*(1-sx)+p(ix+1,iy+1)*sx)*sy;
 };
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const u=x/size,v=y/size,cloud=noise(u,v,3)*.46+noise(u,v,7)*.29+noise(u,v,15)*.17+noise(u,v,31)*.08;
   const fleck=noise(u,v,53),row=Math.floor(v*6),course=v*6-row,col=u*5+(row%2)*.5,edge=Math.min(col-Math.floor(col),1-(col-Math.floor(col)));
   const joint=Math.min(course,1-course)<.035||edge<.027;
   const ix=(y*size+x)*4;
   data[ix]=Math.round(160+cloud*85+fleck*10);
   data[ix+1]=Math.round((joint?164:211)+noise(u,v,9)*(joint?27:32));
   data[ix+2]=Math.round(160+cloud*80);
   data[ix+3]=255;
 }
 return {size,data};
}
function createFinishTexture(THREE){
 const {size,data}=makeIndoreFinishPixels(),texture=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
 texture.name='TRINETRA original periodic facade finish · packed linear data (R plaster/G stone/B roughness)';
 texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.generateMipmaps=true;texture.needsUpdate=true;
 return texture;
}
function applyFinishShader(material,name,texture){
 material.customProgramCacheKey=()=> 'trinetra-building-finish-v1-'+name;
 material.onBeforeCompile=shader=>{
  shader.uniforms.trinetraFinish={value:texture};
  shader.vertexShader=shader.vertexShader.replace('#include <common>',[
   '#include <common>','varying vec3 vBuildingWorld;','varying vec3 vBuildingWorldNormal;','varying vec3 vBuildingLocal;'
  ].join('\n'));
  shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',[
   'vec4 buildingP=vec4(transformed,1.0);',
   'vec3 buildingN=normal;',
   '#ifdef USE_INSTANCING',
   'buildingP=instanceMatrix*buildingP;',
   'mat3 bn=mat3(instanceMatrix);',
   'buildingN/=max(vec3(dot(bn[0],bn[0]),dot(bn[1],bn[1]),dot(bn[2],bn[2])),vec3(0.00001));',
   'buildingN=bn*buildingN;',
   '#endif',
   'vBuildingWorld=(modelMatrix*buildingP).xyz;','vBuildingLocal=position;',
   'vBuildingWorldNormal=normalize(mat3(modelMatrix)*buildingN);',
   '#include <project_vertex>'
  ].join('\n'));
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',[
   '#include <common>','varying vec3 vBuildingWorld;','varying vec3 vBuildingWorldNormal;','varying vec3 vBuildingLocal;','uniform sampler2D trinetraFinish;',
   'vec3 buildingBlend(vec3 n){ vec3 w=pow(abs(n),vec3(4.0));return w/max(w.x+w.y+w.z,0.0001); }',
   'vec4 buildingFinish(vec3 p,vec3 n){vec3 w=buildingBlend(n);return texture2D(trinetraFinish,p.zy/vec2(2.4,1.2))*w.x+texture2D(trinetraFinish,p.xz/vec2(2.4,1.2))*w.y+texture2D(trinetraFinish,p.xy/vec2(2.4,1.2))*w.z;}'
  ].join('\n'));
  const common=['#include <color_fragment>','vec3 buildingNormal=normalize(vBuildingWorldNormal);','vec4 buildFinish=buildingFinish(vBuildingWorld,buildingNormal);'];
  if(name==='masonry'){
   common.push(
    'float wallWarm=smoothstep(0.015,0.20,diffuseColor.r-diffuseColor.b);',
    'float verticalFace=1.0-abs(buildingNormal.y);',
    'float stoneMix=wallWarm*verticalFace*0.52;',
    'float plaster=mix(0.70,1.17,buildFinish.r);',
    'float stone=mix(0.58,1.10,buildFinish.g);',
    'float weather=(0.955+0.045*sin(vBuildingWorld.y*0.34+sin(vBuildingWorld.x*1.2+vBuildingWorld.z*0.9)*0.7))*mix(0.92,1.02,smoothstep(0.0,5.0,vBuildingWorld.y));',
    'diffuseColor.rgb*=mix(plaster,stone,stoneMix)*weather;'
   );
  }else if(name==='glass'){
   // A lightweight sky-tint approximation, not a physical reflection of
   // the surrounding real or virtual scene. Fresnel emphasizes oblique view.
   common.push(
    'vec3 buildView=normalize(cameraPosition-vBuildingWorld);',
    'float fresnel=pow(1.0-clamp(abs(dot(buildingNormal,buildView)),0.0,1.0),3.0);',
    'vec3 reflected=reflect(-buildView,buildingNormal);',
    'float sky=smoothstep(-0.36,0.58,reflected.y);',
    'float panelSky=smoothstep(-0.42,0.43,vBuildingLocal.y);','vec3 reflectionTint=mix(vec3(0.12,0.16,0.17),vec3(0.52,0.68,0.78),0.45*sky+0.55*panelSky);',
    'float variation=0.92+0.10*buildFinish.r;',
    'diffuseColor.rgb=mix(diffuseColor.rgb*variation,reflectionTint,0.19+0.26*fresnel);'
   );
  }else{
   common.push('float brush=0.93+0.045*sin(vBuildingWorld.y*73.0)+0.04*buildFinish.b;','diffuseColor.rgb*=brush;');
  }
  shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',common.join('\n'));
  shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',['#include <roughnessmap_fragment>','roughnessFactor=clamp(roughnessFactor+(buildFinish.b-0.75)*0.17,0.22,1.0);'].join('\n'));
 };
}
function geometryFor(THREE,kind){
 if(kind==='box')return new THREE.BoxGeometry(1,1,1);
 if(kind==='cylinder')return new THREE.CylinderGeometry(.5,.5,1,12);
 if(kind==='arch'){
  // Arched solid normalized to unit width/height/depth, suitable as a
  // recessed opening or window face, no texture transparency required.
  const shape=new THREE.Shape();shape.moveTo(-.5,-.5);shape.lineTo(.5,-.5);shape.lineTo(.5,.10);
  shape.absellipse(0,.10,.5,.4,0,Math.PI,false,0);shape.lineTo(-.5,-.5);
  const geo=new THREE.ExtrudeGeometry(shape,{depth:1,bevelEnabled:false,curveSegments:8,steps:1});geo.translate(0,0,-.5);return geo;
 }
 return null;
}
function worldHeight(THREE,p){
 if(finite(p.height))return p.height;
 if(!p.model)return null;
 p.model.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(p.model);
 const h=b.max.y-b.min.y;return finite(h)&&h>0?h:null;
}
/** Build only after all parcel descriptors are checked. A failed or aborted
 * build never hides original assets. Shared geometries/materials are disposed
 * once, and original visibility is restored exactly on dispose. */
export async function buildIndoreBuildings(THREE,{parent,placements=[],graph,seed=57,isActive=()=>true}={}){
 if(!parent||!Array.isArray(placements))throw TypeError('Indore architecture requires parent and placements');
 const group=new THREE.Group();group.name='Modular Indore-inspired architecture';
 const stats={buildings:0,archetypes:{},instances:0,baseInstances:0,detailInstances:0,drawCalls:0,baseDrawCalls:0,detailDrawCalls:0,sectors:0,outsideRejected:0,triangles:0,originalsHidden:0};
 const buckets=new Map(),sectorSize=160,originals=[],geometries=new Map(),materials=new Map(),details=[],meshes=[],chunkGroups=new Map();
 let start=performance.now(),disposed=false;
 const abort=()=>({group,chunks:[],stats:Object.freeze({...stats,aborted:true}),updateCamera(){},updateViews(){},dispose(){}});
 for(const p of placements){
  if(performance.now()-start>8){await new Promise(r=>setTimeout(r,0));start=performance.now();}
  if(!isActive())return abort();
  const desc=describeIndoreBuilding({...p,height:worldHeight(THREE,p)??p.height},{graph,seed});
  if(!desc)continue;stats.buildings++;stats.archetypes[desc.archetype]=(stats.archetypes[desc.archetype]||0)+1;stats.outsideRejected+=desc.outsideRejected;
  if(p.model)originals.push({model:p.model,visible:p.model.visible});
  const sx=Math.floor(p.x/sectorSize),sz=Math.floor(p.z/sectorSize),sector=sx+','+sz;
  let chunk=chunkGroups.get(sector);
  if(!chunk){const child=new THREE.Group();child.name='Building sector '+sector;chunk={id:'buildings:'+sector,group:child,anchor:{x:0,z:0},bounds:{minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity}};chunkGroups.set(sector,chunk);group.add(child);}
  const b=chunk.bounds;b.minX=Math.min(b.minX,p.x-desc.halfW);b.maxX=Math.max(b.maxX,p.x+desc.halfW);b.minZ=Math.min(b.minZ,p.z-desc.halfD);b.maxZ=Math.max(b.maxZ,p.z+desc.halfD);chunk.anchor.x=(b.minX+b.maxX)/2;chunk.anchor.z=(b.minZ+b.maxZ)/2;
  for(const part of desc.parts){
    const key=[sector,part.near?'detail':'base',part.geometry,part.material].join('|');
    if(!buckets.has(key))buckets.set(key,{sector,sx,sz,near:part.near,geometry:part.geometry,material:part.material,items:[]});
    buckets.get(key).items.push({...part,x:part.x+p.x,z:part.z+p.z});
    stats.instances++;if(part.near)stats.detailInstances++;else stats.baseInstances++;
  }
 }
 if(!isActive())return abort();
 parent.updateMatrixWorld(true);
 const inverse=new THREE.Matrix4().copy(parent.matrixWorld).invert(),matrix=new THREE.Matrix4(),dummy=new THREE.Object3D(),color=new THREE.Color(),sectors=new Set();
 const finishTexture=createFinishTexture(THREE);
 const getMaterial=name=>{
  if(materials.has(name))return materials.get(name);
  const mat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:name==='glass'?.34:name==='metal'?.61:.90,metalness:name==='glass'?.18:name==='metal'?.20:0});
  applyFinishShader(mat,name,finishTexture);materials.set(name,mat);return mat;
 };
 try{
  for(const bucket of buckets.values()){
   const {items,geometry,material,sx,sz,sector,near}=bucket;sectors.add(sector);
   if(!geometries.has(geometry))geometries.set(geometry,geometryFor(THREE,geometry));
   const geo=geometries.get(geometry),mat=getMaterial(material),mesh=new THREE.InstancedMesh(geo,mat,items.length);
   mesh.name='Buildings '+sector+' '+(near?'detail ':'base ')+geometry+' '+material;
   for(let i=0;i<items.length;i++){
    const p=items[i];dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,p.yaw,0);dummy.scale.set(p.w,p.h,p.d);dummy.updateMatrix();
    matrix.multiplyMatrices(inverse,dummy.matrix);mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color.setHex(p.tint));
   }
   mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
   mesh.castShadow=!near&&material==='masonry';mesh.receiveShadow=!near&&material==='masonry';mesh.computeBoundingBox?.();mesh.computeBoundingSphere?.();
   chunkGroups.get(sector).group.add(mesh);meshes.push(mesh);stats.drawCalls++;if(near){stats.detailDrawCalls++;details.push({mesh,bounds:chunkGroups.get(sector).bounds});}else stats.baseDrawCalls++;
   stats.triangles+=items.length*(geo.index?geo.index.count:geo.attributes.position.count)/3;
  }
  if(!isActive())throw new Error('Architecture build aborted before commit');
  stats.sectors=sectors.size;parent.add(group);
  for(const p of originals){p.model.visible=false;stats.originalsHidden++;}
 }catch(error){
  for(const mesh of meshes)mesh.dispose?.();for(const g of geometries.values())g.dispose();for(const m of materials.values())m.dispose();finishTexture.dispose();group.removeFromParent();
  if(!isActive())return abort();
  throw error;
 }
 function updateViews(views,{quality=0}={}){
   const valid=(views||[]).map(v=>v?.position??v).filter(p=>p&&finite(p.x)&&finite(p.z));if(!valid.length)return;
   const threshold=[220,180,140,110,85][clamp(Math.round(finite(quality)?quality:0),0,4)];
   for(const d of details){const b=d.bounds,distance=Math.min(...valid.map(p=>Math.hypot(Math.max(0,b.minX-p.x,p.x-b.maxX),Math.max(0,b.minZ-p.z,p.z-b.maxZ))));
    if(d.mesh.visible&&distance>threshold+18)d.mesh.visible=false;else if(!d.mesh.visible&&distance<threshold-10)d.mesh.visible=true;}

 }
 return {group,chunks:[...chunkGroups.values()],stats:Object.freeze(stats),updateViews,updateCamera(cameraOrPosition){updateViews([cameraOrPosition]);},dispose(){
   if(disposed)return;disposed=true;group.removeFromParent();
   for(const p of originals)p.model.visible=p.visible;
   for(const mesh of meshes)mesh.dispose?.();for(const g of geometries.values())g.dispose();for(const m of materials.values())m.dispose();finishTexture.dispose();
 }};
}
