/** Render-only materials and street dressing; the route and LiDAR world are untouched. */
const N=256, TAU=2*Math.PI;
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
function hash(x,y,seed) {
  let v=Math.imul(x+37,0x85ebca77)^Math.imul(y+71,0xc2b2ae3d)^seed;
  v=Math.imul(v^(v>>>16),0x7feb352d);v=Math.imul(v^(v>>>15),0x846ca68b);
  return ((v^(v>>>16))>>>0)/4294967296;
}
function noise(u,v,f,seed){
  const x=u*f,y=v*f,ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy),x0=ix%f,x1=(ix+1)%f,y0=iy%f,y1=(iy+1)%f;
  const a=hash(x0,y0,seed),b=hash(x1,y0,seed),c=hash(x0,y1,seed),d=hash(x1,y1,seed);
  return (a+(b-a)*sx)*(1-sy)+(c+(d-c)*sx)*sy;
}
export const STREET_TILE_METERS=Object.freeze({asphalt:7.5,concrete:3.6,grass:16});
export function materialTile(kind,side=N){
  const base=kind==='asphalt'?[70,72,73]:kind==='concrete'?[154,148,137]:[103,119,79];
  const color=new Uint8Array(side*side*4),height=new Uint8Array(color.length);
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
    const u=i/side,v=j/side,p=(j*side+i)*4;
    const blot=noise(u,v,5,300),mid=noise(u,v,17,519),grain=hash(i,j,125)-.5;
    let tint=(blot-.5)*13+(mid-.5)*11+grain*12,relief=128+(mid-.5)*32+grain*46;
    if(kind==='concrete'){
      const seam=Math.min(Math.abs(u*2-Math.round(u*2)),Math.abs(v*2-Math.round(v*2)))<.012;
      if(seam){tint-=21;relief-=24}
      tint+=(hash(Math.floor(u*2),Math.floor(v*2),324)-.5)*11;
    }else if(kind==='grass'){
      tint+=(blot-.5)*19+(mid-.5)*8;
      color[p+1]=clamp(base[1]+tint-.9*grain,0,255);
    }
    for(let k=0;k<3;k++){
      if(kind!=='grass'||k!==1)color[p+k]=clamp(base[k]+tint+(k===2?grain*3:0),0,255);
      height[p+k]=clamp(relief,0,255);
    }
    color[p+3]=height[p+3]=255;
  }
  return {color,height,side};
}
function dataTexture(THREE,bytes,side,{srgb=false,aniso=1,repeat=true}={}){
  const t=new THREE.DataTexture(bytes,side,side,THREE.RGBAFormat);
  t.wrapS=t.wrapT=repeat?THREE.RepeatWrapping:THREE.ClampToEdgeWrapping;
  t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;
  t.generateMipmaps=true;t.anisotropy=aniso;t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;
  t.needsUpdate=true;return t;
}
export function createStreetSurfaces(THREE,maxAniso=1){
  const result={};
  for(const key of ['asphalt','concrete','grass']){
    const tile=materialTile(key),aniso=Math.min(8,maxAniso);
    result[key]={map:dataTexture(THREE,tile.color,tile.side,{srgb:true,aniso})};
    if(key!=='grass') result[key].bumpMap=dataTexture(THREE,tile.height,tile.side,{aniso});
  }
  return result;
}
/** Bake continuous world-space planar UVs once; no run-time shader rebuilds. */
export function tileGroundUV(THREE,mesh,meters){
  mesh.updateMatrixWorld(true);
  const p=mesh.geometry.getAttribute('position'),uv=new Float32Array(p.count*2),point=new THREE.Vector3();
  for(let i=0;i<p.count;i++){
    point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
    uv[2*i]=point.x/meters;uv[2*i+1]=point.z/meters;
  }
  mesh.geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
}
function distanceToEdge(x,z,a,b){
  const dx=b.x-a.x,dz=b.z-a.z,n=dx*dx+dz*dz;
  const t=n?clamp(((x-a.x)*dx+(z-a.z)*dz)/n,0,1):0;
  return Math.hypot(x-a.x-t*dx,z-a.z-t*dz);
}
export function planRoadsideTrees(graph,buildings=[],max=32){
  const nodes=graph?.nodes,edges=(graph?.edges||[]).filter(e=>nodes?.[e.a]&&nodes[e.b]&&Number.isFinite(e.halfWidth));
  const picks=[];
  for(let i=0;i<edges.length;i++){
    const e=edges[i],a=nodes[e.a],b=nodes[e.b],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
    if(len<55||i%3===2)continue;
    for(const side of [-1,1]){
      const along=.24+hash(i,side,71)*.50;
      const radius=1.30+hash(i,side,86)*.42,off=e.halfWidth+5.2+radius;
      const x=a.x+dx*along+dz/len*off*side,z=a.z+dz*along-dx/len*off*side;
      if(Math.hypot(x,z)<44+radius||nodes.some(node=>Math.hypot(x-node.x,z-node.z)<18))continue;
      if(edges.some(edge=>distanceToEdge(x,z,nodes[edge.a],nodes[edge.b])<edge.halfWidth+2.5+radius))continue;
      if(buildings.some(o=>[o.x,o.z,o.halfW,o.halfD].every(Number.isFinite)&&
        Math.abs(x-o.x)<o.halfW+radius+1&&Math.abs(z-o.z)<o.halfD+radius+1))continue;
      if(picks.some(o=>Math.hypot(x-o.x,z-o.z)<14))continue;
      picks.push({x,z,radius,height:4.4+hash(i,side,166)*1.6,seed:hash(i,side,97)});
    }
  }
  // Distribute budget across the map instead of keeping only the first district.
  const anchors=picks.slice().sort((a,b)=>(Math.abs(a.z+160)>16)-(Math.abs(b.z+160)>16)||a.seed-b.seed);
  return anchors.slice(0,max);
}
export function buildRoadsideGreenery(THREE,{parent,graph,buildings}){
  const picks=planRoadsideTrees(graph,buildings),group=new THREE.Group();
  group.name='Roadside canopy and trunks';parent.add(group);
  const leafGeo=new THREE.IcosahedronGeometry(1,2);
  // Three overlapping lobes read as a rounded canopy, not a cone stack.
  const trunkGeo=new THREE.CylinderGeometry(.10,.17,1,7);
  const bark=new THREE.MeshStandardMaterial({color:0x685b46,roughness:1});
  const leaf=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.94});
  const palette=[0x536e42,0x5f784d,0x60764b,0x6d8252,0x6b7a49];
  const tmp=new THREE.Object3D(),color=new THREE.Color(),meshes=[];
  for(const block of [0,1,2,3]){
    const rows=picks.filter(o=>(o.x<0?1:0)+(o.z<0?2:0)===block);if(!rows.length)continue;
    const trunks=new THREE.InstancedMesh(trunkGeo,bark,rows.length),canopy=new THREE.InstancedMesh(leafGeo,leaf,rows.length*3);
    rows.forEach((o,i)=>{
      tmp.position.set(o.x,o.height*.35-.03,o.z);tmp.rotation.set(0,0,0);tmp.scale.set(1,o.height*.70,1);tmp.updateMatrix();trunks.setMatrixAt(i,tmp.matrix);
      for(let k=0;k<3;k++){
        const ang=o.seed*TAU+k*TAU/3,spread=k===0?0:o.radius*.40;
        tmp.position.set(o.x+Math.cos(ang)*spread,o.height*(k===0?.79:.69),o.z+Math.sin(ang)*spread);
        tmp.rotation.set(.18,ang,.1);tmp.scale.set(o.radius*.60,o.height*(k===0?.23:.19),o.radius*.62);tmp.updateMatrix();
        canopy.setMatrixAt(i*3+k,tmp.matrix);canopy.setColorAt(i*3+k,color.setHex(palette[(Math.floor(o.seed*13)+k)%palette.length]));
      }
    });
    for(const m of [trunks,canopy]){
      m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;
      m.receiveShadow=true;m.computeBoundingSphere();group.add(m);meshes.push(m);
    }
  }
  let disposed=false;return {group,trees:picks.length,drawCalls:meshes.length,dispose(){
    if(disposed)return;disposed=true;group.removeFromParent();
    for(const m of meshes)m.dispose();trunkGeo.dispose();leafGeo.dispose();bark.dispose();leaf.dispose();
  }};
}
export function createVehicleContactShade(THREE){
  const n=32,rgba=new Uint8Array(n*n*4);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=(i+.5)/n*2-1,z=(j+.5)/n*2-1,r=Math.hypot(x,z),q=clamp(1-r,0,1);
    rgba[(j*n+i)*4+3]=Math.round(130*q*q*(3-2*q));
  }
  const map=dataTexture(THREE,rgba,n,{repeat:false});
  const m=new THREE.Mesh(new THREE.PlaneGeometry(2.36,4.46),
    new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,opacity:.80,toneMapped:false}));
  m.name='Soft vehicle contact shade';m.rotation.x=-Math.PI/2;
  m.position.set(0,.029,1.5);m.renderOrder=1;return m;
}
