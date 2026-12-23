/** Original, render-only landscaping of the fictional city. No real map,
 * plant-species claim, runtime asset fetch or collision/route changes. */
import {planRoadsideTrees} from './street-environment.js';
import {planIndoreDistricts,planDistrictGround} from './indore-districts.js';
const TAU=Math.PI*2,finite=(...v)=>v.every(Number.isFinite),clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const hash=(x,z,k=0)=>{let n=Math.imul(x+73,0x9e3779b1)^Math.imul(z+97,0x85ebca6b)^Math.imul(k+17,0xc2b2ae35);n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);return ((n^(n>>>16))>>>0)/4294967296;};
const dist=(x,z,a,b)=>{const dx=b.x-a.x,dz=b.z-a.z,d=dx*dx+dz*dz,t=d?clamp(((x-a.x)*dx+(z-a.z)*dz)/d,0,1):0;return Math.hypot(x-a.x-t*dx,z-a.z-t*dz);};
const boxDist=(x,z,b)=>Math.hypot(Math.max(0,Math.abs(x-b.x)-b.halfW),Math.max(0,Math.abs(z-b.z)-b.halfD));
const valid=(graph,buildings)=>Array.isArray(graph?.nodes)&&graph.nodes.length>0&&graph.nodes.every(n=>finite(n?.x,n?.z))&&Array.isArray(graph?.edges)&&graph.edges.length>0&&graph.edges.every(e=>graph.nodes[e.a]&&graph.nodes[e.b]&&finite(e.halfWidth)&&e.halfWidth>0)&&Array.isArray(buildings)&&buildings.every(b=>finite(b?.x,b?.z,b?.halfW,b?.halfD)&&b.halfW>=0&&b.halfD>=0);
function reserveOK(p,graph,building,other,ground,built){
 const {x,z,radius:r}=p;
 return finite(x,z,r)&&r>0&&Math.abs(x)+r<355&&Math.abs(z)+r<355&&Math.hypot(x,z)>44+r
 &&!graph.edges.some(e=>dist(x,z,graph.nodes[e.a],graph.nodes[e.b])<e.halfWidth+4+r)
 &&!graph.nodes.some(n=>Math.hypot(x-n.x,z-n.z)<19+r)
 &&!building.some(b=>boxDist(x,z,b)<r+3)
 &&!other.some(b=>Math.hypot(x-b.x,z-b.z)<r+b.radius+2)
 &&!ground.some(b=>boxDist(x,z,{...b,halfW:b.width/2,halfD:b.width/2})<r+.5)
 &&!built.some(b=>Math.hypot(x-b.x,z-b.z)<r+b.radius+2);
}
export function planIndoreLandscape(graph,buildings=[],{districtPlacements,districtGround,roadsideTrees}={}){
 if(!valid(graph,buildings))return [];
 const districts=districtPlacements??planIndoreDistricts(graph,buildings),ground=districtGround??planDistrictGround(graph,buildings),trees=roadsideTrees??planRoadsideTrees(graph,buildings);
 if(!Array.isArray(districts)||!Array.isArray(ground)||!Array.isArray(trees)||![...districts,...trees].every(p=>finite(p?.x,p?.z,p?.radius)&&p.radius>0)||!ground.every(p=>finite(p?.x,p?.z,p?.width)&&p.width>0))return [];
 const other=[...districts,...trees.map(p=>({...p,radius:p.radius+1}))],out=[];
 const axis=key=>[...new Set(graph.nodes.map(n=>n[key]).filter(v=>Math.abs(v)<=320&&v%160===0))].sort((a,b)=>a-b),xs=axis('x'),zs=axis('z');
 for(let i=0;i<xs.length-1;i++)for(let j=0;j<zs.length-1;j++){
   if(xs[i+1]-xs[i]!==160||zs[j+1]-zs[j]!==160)continue;
   const cx=(xs[i]+xs[i+1])/2,cz=(zs[j]+zs[j+1])/2;
   // Long, modestly irregular parcels in the four gaps between the central
   // district courts and corner buildings. All corners/overhangs reserved.
   for(let k=0;k<4;k++){
     const a=k*Math.PI/2,ux=Math.cos(a),uz=Math.sin(a),vx=-uz,vz=ux;
     const random=hash(i,j,k),width=11.5+hash(j,k,i+13)*3.8,length=17+hash(i,k,j+31)*4.0,radius=Math.hypot(width,length)/2+0.5;
     const kind=(i*3+j+k)%5===0?'utility':(i+j+k)%3===0?'gravel':(i+k)%3===0?'grove':'park';
     // Reject, rather than squeeze, a parcel where model widths differ.
     for(const d of [52,55,49,58]){let placed=false;for(const along of [0,-8,8,-16,16]){
       const p={x:cx+ux*d+vx*(along+(random-.5)*4),z:cz+uz*d+vz*(along+(random-.5)*4),radius,width,length,yaw:Math.PI/2-a,kind,seed:random,block:i*10+j};
       if(reserveOK(p,graph,buildings,other,ground,out)){out.push(p);placed=true;break;}
     }if(placed)break;}
   }
 }
 return out;
}
// The geometry is a flat irregular patch, with a muted radial color variation.
// One geometry, no transparent edges or tiled noise over the road.
function patchGeometry(THREE){
 const N=40,pos=[],col=[],uv=[],indexes=[];const make=(x,z,k)=>{pos.push(x,0,z);col.push(k,k,k);uv.push(x+.5,z+.5);};
 make(0,0,1);
 for(const r of [.52,1])for(let i=0;i<N;i++){
   const a=i*TAU/N,v=1+(hash(i,23,1)-.5)*.10;
   make(Math.cos(a)*r*.49*v,Math.sin(a)*r*.49*v, r===1?.89+hash(i,3,6)*.1:.96+hash(i,4,7)*.05);
 }
 for(let i=0;i<N;i++){const j=(i+1)%N;indexes.push(0,1+j,1+i,1+i,1+j,N+1+j,1+i,N+1+j,N+1+i);}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indexes);g.computeVertexNormals();return g;
}
function foliageGeometry(THREE){
 const g=new THREE.IcosahedronGeometry(1,2),p=g.attributes.position,n=g.attributes.normal,c=[];
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i),r=1+.085*Math.sin(x*9+z*7)*Math.cos(y*6-z*5);
  p.setXYZ(i,x*r,y*r,z*r);const len=Math.hypot(x,y,z);n.setXYZ(i,x/len,y/len,z/len);
  const shade=clamp(.84+y*.079+.08*Math.sin(x*8+y*4+z*3),.69,1);
  c.push(shade,shade,shade);
 }
 g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));return g;
}
// Small authored grayscale material maps break the solid plastic appearance.
// No external texture: deterministic mineral grain and mottled foliage.
function detailTexture(THREE,leaf){
 const size=128,rgba=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*4;const grain=hash(x,y,91),cell=hash(Math.floor(x/(leaf?3:8)),Math.floor(y/(leaf?3:8)),39);const value=Math.round(clamp((leaf?214:234)+(grain-.5)*(leaf?42:24)+(cell-.5)*(leaf?53:18),168,255));rgba[i]=rgba[i+1]=rgba[i+2]=value;rgba[i+3]=255;}
 const map=new THREE.DataTexture(rgba,size,size,THREE.RGBAFormat);map.colorSpace=THREE.SRGBColorSpace;map.wrapS=map.wrapT=THREE.RepeatWrapping;map.generateMipmaps=true;map.minFilter=THREE.LinearMipmapLinearFilter;map.magFilter=THREE.LinearFilter;map.repeat.set(leaf?2:4,leaf?2:4);map.needsUpdate=true;return map;
}
export function buildIndoreLandscape(THREE,{parent,graph,buildings=[],districtPlacements,districtGround,roadsideTrees}={}){
 if(!parent)throw new TypeError('Landscape requires parent');
 const placements=planIndoreLandscape(graph,buildings,{districtPlacements,districtGround,roadsideTrees}),group=new THREE.Group();
 group.name='Indore-inspired parcel landscaping (fictional)';group.userData.visualOnly=true;parent.add(group);
 const stats={parcels:placements.length,trees:0,shrubs:0,benches:0,utilityCabinets:0,planters:0,groundArea:0,instances:0,drawCalls:0,shadowDrawCalls:0,triangles:0};
 const batches={ground:[],solid:[],branch:[],foliage:[],planter:[]},objects=[],chunks=[];
 for(let q=0;q<4;q++){const rows=placements.filter(p=>(p.x<0?1:0)+(p.z<0?2:0)===q);if(!rows.length)continue;const minX=Math.min(...rows.map(p=>p.x-p.radius)),maxX=Math.max(...rows.map(p=>p.x+p.radius)),minZ=Math.min(...rows.map(p=>p.z-p.radius)),maxZ=Math.max(...rows.map(p=>p.z+p.radius));const sector=new THREE.Group();sector.name='Landscape quadrant '+q;sector.userData.visualOnly=true;group.add(sector);chunks.push({id:'landscape-'+q,q,group:sector,anchor:{x:(minX+maxX)/2,z:(minZ+maxZ)/2},bounds:{minX,maxX,minZ,maxZ}});}
 const add=(key,p,x,y,z,w,h,d,color,rotation=0,tilt=0)=>{
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
  batches[key].push({parcel:p,q:(p.x<0?1:0)+(p.z<0?2:0),x:p.x+x*c+z*s,z:p.z+z*c-x*s,y,w,h,d,color,yaw:p.yaw+rotation,tilt});
 };
 const tree=(p,x,z,r,h,seed)=>{
   // Rounded Indian-subcontinent broadleaf-inspired silhouettes, not
   // verified exact botanical species. Multiple asymmetric crown clusters.
   const bark=0x75644c,greens=[0x567044,0x4c633b,0x70854a,0x667b41,0x556b40];
   add('branch',p,x,h*.29,z,.28,h*.60,.28,bark);
   for(let n=0;n<3;n++){const a=seed*TAU+n*TAU/3;
     add('branch',p,x+Math.cos(a)*r*.24,h*.55,z+Math.sin(a)*r*.24,.12,h*.29,.12,bark,-a,.48);
   }
   for(let n=0;n<6;n++){const a=seed*TAU+n*TAU/5,variance=hash(Math.floor(seed*83),n,19),offset=n===0?0:r*(.39+.13*variance);
     add('foliage',p,x+Math.cos(a)*offset,h*(n===0?.81:.60+.16*variance),z+Math.sin(a)*offset,r*(n===0?.65:.45+.13*variance),h*(n===0?.20:.13+.04*variance),r*(.51+.08*variance),greens[(Math.floor(seed*19)+n)%greens.length],a);
   }
   stats.trees++;
 };
 const shrub=(p,x,z,size,h,seed)=>{
   const palette=[0x7c884a,0x697d40,0x607a4b,0x777e46];
   add('foliage',p,x,h*.55,z,size,h*.58,size*.85,palette[Math.floor(seed*4)%4],seed*TAU);stats.shrubs++;
 };
 const box=(p,...args)=>add('solid',p,...args);
 const bench=(p,x,z)=>{
   for(const k of [-.69,.69])box(p,x+k,.25,z,.12,.5,.43,0x535750);
   for(let k=0;k<4;k++)box(p,x,.51,z-.24+k*.13,1.85,.085,.105,0x906d49);
   for(const k of [-.7,.7])box(p,x+k,.77,z-.27,.08,.59,.08,0x535750);
   for(const k of [.76,.94])box(p,x,k,z-.31,1.85,.13,.09,0x906d49);
   stats.benches++;
 };
 const planter=(p,x,z)=>{
   add('planter',p,x,.21,z,.66,.42,.66,0xb2a28b);
   add('planter',p,x,.44,z,.58,.08,.58,0x5c5340);
   shrub(p,x,z,.48,.84,.62);stats.planters++;
 };
 for(const p of placements){
  const tone=p.kind==='gravel'?0xbaaa8b:p.kind==='utility'?0xa69d83:p.kind==='grove'?0x839366:0x8e9c70;
  add('ground',p,0,-.018,0,p.width,1,p.length,tone);
  stats.groundArea+=Math.PI*p.width*p.length*.25;
  const w=p.width/2,l=p.length/2;
  // Inner earthen tree basins read as intentional landscape, not grass spheres.
  for(let k=0;k<2;k++){
    const x=(k===0?-1:1)*(w*.39),z=(k===0?-1:1)*(l*.42),s=hash(p.block,k,Math.floor(p.seed*81));
    if(p.kind==='gravel'&&k===1)continue;
    add('ground',p,x,-.014,z,4.5,1,4.3,0x8c8065,.2);
    tree(p,x,z,1.65+s*.65,5+s*1.75,s);
  }
  if(p.kind==='park'||p.kind==='grove'){
    box(p,0,.007,0,1.6,.024,p.length*.69,0xb9ae97);
    for(const z of [-l*.34,l*.34])for(const x of [-w*.77,w*.77])shrub(p,x,z,.52,.58+.21*p.seed,hash(p.block,Math.floor(x*7),Math.floor(z*9)));
    bench(p,w*.34,l*.23);planter(p,w*.75,0);
  } else if(p.kind==='utility'){
    // Small service cabinet on an isolated off-street concrete pad; it
    // carries no simulator power/network functionality.
    box(p,0,.08,0,2.8,.16,2.1,0xbab1a1);
    box(p,0,.85,0,1.55,1.4,.74,0x69746c);
    box(p,0,1.58,0,1.62,.10,.81,0x515c55);
    box(p,0,.87,.383,1.39,1.16,.03,0x829186);
    box(p,.60,.87,.407,.06,.2,.03,0x4a5550);
    for(let i=0;i<6;i++)box(p,0,1.24-i*.075,.411,.75,.023,.014,0x4c5954);
    stats.utilityCabinets++;planter(p,w*.72,0);
  } else {
    // Dusty pocket space with planted border; no invented parked vehicles.
    for(const z of [-l*.57,0,l*.57])shrub(p,w*.65,z,.62,.8,hash(p.block,Math.floor(z),2));
  }
 }
 const materials={},geos={},textures=[],tmp=new THREE.Object3D(),color=new THREE.Color();
 for(const [key,items] of Object.entries(batches)){
   if(!items.length)continue;
   geos[key]=key==='ground'?patchGeometry(THREE):key==='solid'?new THREE.BoxGeometry(1,1,1):key==='foliage'?foliageGeometry(THREE):new THREE.CylinderGeometry(key==='planter'?1:.72,key==='planter'?.84:1,1,key==='planter'?12:7);
   const map=key==='foliage'||key==='ground'?detailTexture(THREE,key==='foliage'):null;if(map)textures.push(map);
   materials[key]=new THREE.MeshStandardMaterial({color:0xffffff,map,roughness:key==='foliage'?.94:1,metalness:0,vertexColors:key==='foliage'||key==='ground'});
   // Quadrant batches preserve frustum culling and shared primitive resources.
   for(let q=0;q<4;q++){
     const rows=items.filter(p=>p.q===q);if(!rows.length)continue;
     const m=new THREE.InstancedMesh(geos[key],materials[key],rows.length);
     m.name='Parcel landscape '+key+' '+q;m.userData.visualOnly=true;
     rows.forEach((r,i)=>{tmp.position.set(r.x,r.y,r.z);tmp.rotation.set(r.tilt,r.yaw,0);tmp.scale.set(r.w,r.h,r.d);tmp.updateMatrix();m.setMatrixAt(i,tmp.matrix);m.setColorAt(i,color.setHex(r.color));});
     m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;m.computeBoundingSphere();
     m.castShadow=key==='foliage'||key==='solid'||key==='branch';m.receiveShadow=true;
     chunks.find(c=>c.q===q).group.add(m);objects.push(m);stats.instances+=rows.length;stats.drawCalls++;stats.triangles+=rows.length*(geos[key].index?.count??geos[key].attributes.position.count)/3;if(m.castShadow)stats.shadowDrawCalls++;
   }
 }
 let disposed=false;
 return {group,chunks,placements,stats:Object.freeze(stats),dispose(){if(disposed)return;disposed=true;group.removeFromParent();for(const m of objects)m.dispose?.();for(const g of Object.values(geos))g.dispose();for(const m of Object.values(materials))m.dispose();for(const t of textures)t.dispose();}};
}
