/**
 * Original procedural surface artwork for the fictional TRINETRA city.
 * These are tileable, physically plausible material maps, not photographic
 * scans or measured real-world road reflectance. Render only; no hazards,
 * collision objects, road layout edits, or traffic behavior changes.
 */
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const wrap=(x,n=1)=>((x%n)+n)%n;
const ease=x=>x*x*(3-2*x);
const finite=Number.isFinite;
const mix=(a,b,t)=>a+(b-a)*t;
const rgb=(r,g,b)=>[clamp(r,0,255),clamp(g,0,255),clamp(b,0,255)];
function hash(x,y,seed){
 let h=Math.imul(x+127,0x85ebca77)^Math.imul(y+311,0xc2b2ae3d)^Math.imul(seed+17,0x9e3779b1);
 h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b);
 return ((h^(h>>>16))>>>0)/4294967296;
}
function noise(u,v,n,seed){
 const x=u*n,y=v*n,ix=Math.floor(x),iy=Math.floor(y),fx=ease(x-ix),fy=ease(y-iy);
 const x1=ix+1===n?0:ix+1,y1=iy+1===n?0:iy+1;
 const a=hash(ix,iy,seed),b=hash(x1,iy,seed);
 const c=hash(ix,y1,seed),d=hash(x1,y1,seed);
 return mix(mix(a,b,fx),mix(c,d,fx),fy);
}
// Only one fixed aggregate grid is needed. Cache the 29,241 jittered
// stone centers/tints rather than re-hashing nine centers per texel.
const stoneCache=new Map();
function stoneGrid(n,seed){
 const key=n+':'+seed;let grid=stoneCache.get(key);
 if(grid)return grid;
 grid=new Float32Array(n*n*3);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const p=(y*n+x)*3;grid[p]=.16+.68*hash(x,y,seed);grid[p+1]=.16+.68*hash(x,y,seed+1);grid[p+2]=hash(x,y,seed+2);
 }
 stoneCache.set(key,grid);return grid;
}
function stoneField(u,v,n,seed){
 // Wrapped jittered aggregate centers; toroidal neighbor distances make
 // the texture continuous across all four tile borders.
 const x=u*n,y=v*n,ix=Math.floor(x),iy=Math.floor(y),grid=stoneGrid(n,seed);
 let winner=Infinity,stoneTone=0;
 for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
  const gx=ix+dx,gy=iy+dy,a=gx<0?n-1:gx===n?0:gx,b=gy<0?n-1:gy===n?0:gy;
  const p=(b*n+a)*3,cx=gx+grid[p],cy=gy+grid[p+1];
  const deltaX=x-cx,deltaY=y-cy,d=deltaX*deltaX+deltaY*deltaY;
  if(d<winner){winner=d;stoneTone=grid[p+2];}
 }
 return{distance:Math.sqrt(winner),tone:stoneTone};
}

export const URBAN_SURFACE_TILE_METERS=Object.freeze({asphalt:7.5,concrete:3.6,pavers:3.6,grass:16});
export const SURFACE_QUALITY=Object.freeze({
 low:Object.freeze({asphalt:256,concrete:128,pavers:128,grass:128,paint:64,drain:64}),
 balanced:Object.freeze({asphalt:512,concrete:256,pavers:256,grass:256,paint:128,drain:128}),
 high:Object.freeze({asphalt:512,concrete:512,pavers:512,grass:256,paint:128,drain:128})
});
const KINDS=['asphalt','concrete','pavers','grass','paint','drain'];

export function sampleUrbanSurface(kind,u,v){
 if(!KINDS.includes(kind)||!finite(u)||!finite(v))throw Error('Unknown material or invalid tile coordinate');
 return sampleNormalized(kind,wrap(u),wrap(v));
}
function sampleNormalized(kind,u,v){
 if(kind==='asphalt'){
  const large=noise(u,v,4,101),mid=noise(u,v,19,109),binder=noise(u,v,70,121),grain=noise(u,v,251,131);
  const stone=stoneField(u,v,171,211);
  const aggregate=ease(clamp((.55-stone.distance)/.23));
  const pale=aggregate*(stone.tone-.2)*33;
  const pit=clamp((.22-grain)*4)*7;
  const weather=(large-.5)*10+(mid-.5)*12;
  const tint=64+weather+(binder-.5)*9+(grain-.5)*9+pale-pit;
  const height=.48+(binder-.5)*.14+(grain-.5)*.13+aggregate*.18-pit*.009;
  const rough=.89+(mid-.5)*.09+aggregate*.07-(binder>.72?.045:0);
  return{albedo:rgb(tint+1.5+stone.tone*aggregate*2,tint+2,tint+3-stone.tone*aggregate*2),height:clamp(height),roughness:clamp(rough,.72,.99)};
 }
 if(kind==='concrete'){
  const cols=3,rows=3,x=u*cols,y=v*rows,ix=Math.floor(x),iy=Math.floor(y);
  const jointDist=Math.min(wrap(x),1-wrap(x),wrap(y),1-wrap(y));
  const slab=hash(wrap(ix,cols),wrap(iy,rows),403);
  const fine=noise(u,v,191,407),weather=noise(u,v,9,409),pitting=noise(u,v,53,419);
  const grout=1-ease(clamp((jointDist-.004)/.018));
  const stain=clamp((weather-.60)*3.5);
  const tint=158+(slab-.5)*18*(1-grout)+(weather-.5)*11+(fine-.5)*10-(stain*8)-grout*25;
  const height=.58+(fine-.5)*.08+(pitting-.5)*.06-grout*.22;
  return{albedo:rgb(tint+5,tint+1,tint-5),height:clamp(height),roughness:clamp(.92+(pitting-.5)*.07+grout*.04,.82,.99)};
 }
 if(kind==='pavers'){
  // Staggered rectangular sidewalk pavers, with even row count for seamless
  // running bond. Colors are muted concrete/terracotta, not neon blocks.
  const rows=12,cols=18,y=v*rows,row=Math.floor(y),x=u*cols+(row%2)*.5,col=Math.floor(x);
  const fx=wrap(x),fy=wrap(y),dist=Math.min(fx,1-fx,fy,1-fy),stamp=hash(wrap(col,cols),wrap(row,rows),503);
  const bevel=ease(clamp((dist-.025)/.065)),joint=1-ease(clamp((dist-.009)/.04));
  const fine=noise(u,v,199,509),weather=noise(u,v,11,517);
  const light=(fine-.5)*9+(weather-.5)*13+(stamp-.5)*16;
  const warm=hash(wrap(col,cols),wrap(row,rows),520);
  const base=warm<.20?[147,111,92]:warm<.48?[153,143,119]:[145,144,137];
  const grout=[91+(fine-.5)*7,88+(fine-.5)*6,82+(fine-.5)*6];
  const c=base.map((value,i)=>mix(value+light,grout[i],joint));
  return{albedo:rgb(...c),height:clamp(.27+.35*bevel+(fine-.5)*.08-joint*.08),roughness:clamp(.89+(fine-.5)*.08+joint*.08,.79,.99)};
 }
 if(kind==='grass'){
  const patch=noise(u,v,4,601),mid=noise(u,v,16,607),fine=noise(u,v,109,613);
  const dry=ease(clamp((patch-.53)*2.7)),shade=(mid-.5)*18+(fine-.5)*12;
  return{albedo:rgb(mix(83,120,dry)+shade,mix(105,118,dry)+shade,mix(63,81,dry)+shade),height:.5,roughness:.97};
 }
 if(kind==='paint'){
  const weather=noise(u,v,15,701),fine=noise(u,v,59,703),chip=ease(clamp((weather-.67)*5))*ease(clamp((fine-.30)*2.4));
  const tint=249+(fine-.5)*7-chip*72;
  // Tinted by the existing white/yellow material color; no alpha cutouts
  // or glowing white fake lane lines in the albedo.
  return{albedo:rgb(tint,tint,tint),height:clamp(.51+(fine-.5)*.09-chip*.08),roughness:clamp(.68+(weather-.5)*.22+chip*.13,.55,.95)};
 }
 // Flush cast-iron drain grate. Dark slots are shaded pixels, not holes,
 // and the texture is clamped to its own visual patch.
 const fine=noise(u,v,37,809),rust=noise(u,v,8,811);
 const frameDist=Math.min(u,1-u,v,1-v);
 const frame=frameDist<.075,barPhase=wrap(v*9),bar=barPhase<.35||barPhase>.90;
 const crossbar=Math.abs(u-.5)<.045;
 const metal=frame||bar||crossbar;
 const tint=metal?66+(fine-.5)*15+rust*13:21+(fine-.5)*6;
 const edgeRust=metal?clamp((rust-.55)*2.7)*20:0;
 return{albedo:rgb(tint+edgeRust,tint+edgeRust*.52,tint-edgeRust*.22),height:metal?.67+(fine-.5)*.08:.22,roughness:clamp(metal?.68+rust*.18:.94)};
}

export function urbanMaterialTile(kind,side=256){
 if(!KINDS.includes(kind)||!Number.isInteger(side)||side<8||side>1024||(side&(side-1))!==0)throw Error('Material tiles require a supported kind and power-of-two size');
 const color=new Uint8Array(side*side*4),height=new Uint8Array(color.length),roughness=new Uint8Array(color.length);
 for(let j=0;j<side;j++)for(let i=0;i<side;i++){
  const p=(j*side+i)*4,s=sampleNormalized(kind,(i+.5)/side,(j+.5)/side),h=Math.round(s.height*255),r=Math.round(s.roughness*255);
  for(let k=0;k<3;k++){color[p+k]=Math.round(s.albedo[k]);height[p+k]=h;roughness[p+k]=r;}
  color[p+3]=height[p+3]=roughness[p+3]=255;
 }
 return{kind,side,color,height,roughness};
}
function texture(THREE,bytes,size,{srgb=false,aniso=1,repeat=true}={}){
 const t=new THREE.DataTexture(bytes,size,size,THREE.RGBAFormat);
 t.wrapS=t.wrapT=repeat?THREE.RepeatWrapping:THREE.ClampToEdgeWrapping;
 t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;
 t.generateMipmaps=true;t.anisotropy=clamp(finite(aniso)?aniso:1,1,8);
 t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;t.needsUpdate=true;
 return t;
}
export function createUrbanSurfaceMaterials(THREE,maxAniso=1,{quality='balanced'}={}){
 const sizes=SURFACE_QUALITY[quality]||SURFACE_QUALITY.balanced,textures=[],packs={};
 let bytes=0;
 const scales={asphalt:.012,concrete:.010,pavers:.016,paint:.0025,drain:.006};
 for(const kind of KINDS){
  const tile=urbanMaterialTile(kind,sizes[kind]),repeat=kind!=='drain';
  const add=(bytesArray,srgb)=>{const t=texture(THREE,bytesArray,tile.side,{srgb,aniso:maxAniso,repeat});textures.push(t);bytes+=bytesArray.byteLength;return t;};
  const pack={map:add(tile.color,true),roughness:1,metalness:kind==='drain'?.28:0};
  if(kind!=='grass'){pack.bumpMap=add(tile.height,false);pack.bumpScale=scales[kind];pack.roughnessMap=add(tile.roughness,false);}
  else pack.roughness=.97;
  packs[kind]=pack;
 }
 let disposed=false;
 return{...packs,quality:SURFACE_QUALITY[quality]?quality:'balanced',stats:{textureCount:textures.length,baseTextureBytes:bytes,approxMipBytes:Math.round(bytes*4/3)},
  dispose(){if(disposed)return;disposed=true;textures.forEach(t=>t.dispose());}};
}

// ---------- Flush curb/drain visual details, not simulated hazards ----------
function corners(record){
 const ux=Math.sin(record.yaw),uz=Math.cos(record.yaw),nx=uz,nz=-ux;
 return[-1,1].flatMap(f=>[-1,1].map(l=>({x:record.x+ux*f*record.length/2+nx*l*record.width/2,z:record.z+uz*f*record.length/2+nz*l*record.width/2})));
}
function spread(records,max){
 const buckets=new Map();
 for(const r of records){if(!buckets.has(r.edgeId))buckets.set(r.edgeId,[]);buckets.get(r.edgeId).push(r);}
 const result=[],limit=Math.max(0,Math.floor(finite(max)?max:0));
 for(let i=0;result.length<limit;i++){
  let any=false;
  for(const group of buckets.values())if(group[i]){result.push(group[i]);any=true;if(result.length===limit)break;}
  if(!any)break;
 }
 return result;
}
export function planCurbDrainDetails(graph,{aprons=[],crossings=[],isDrivablePoint=null,maxDrains=112,maxCurbs=256}={}){
 const drains=[],curbs=[];
 if(!Array.isArray(graph?.edges)||!Array.isArray(graph?.nodes))return{drains,curbs};
 const validEdges=graph.edges.filter(e=>graph.nodes[e.a]&&graph.nodes[e.b]&&finite(e.halfWidth));
 function paved(x,z){
  if(typeof isDrivablePoint==='function')return !!isDrivablePoint(x,z);
  if(aprons.some(a=>Math.abs(x-a.x)<=a.halfWidth&&Math.abs(z-a.z)<=a.halfWidth))return true;
  if(Math.hypot(x,z)<39)return true; // conservative around island/ring geometry
  return validEdges.some(e=>{
   const a=graph.nodes[e.a],b=graph.nodes[e.b],dx=b.x-a.x,dz=b.z-a.z,L=Math.hypot(dx,dz);
   if(!L)return false;const f=((x-a.x)*dx+(z-a.z)*dz)/L,l=((x-a.x)*dz-(z-a.z)*dx)/L;
   return f>=0&&f<=L&&Math.abs(l)<=e.halfWidth;
  });
 }
 function acceptable(r){
  // Sample the entire decal footprint. Exclude other road strips/aprons,
  // the crossing width and the pedestrian curb approach. No raised mesh.
  const samples=[{x:r.x,z:r.z},...corners(r)];
  return samples.every(p=>!paved(p.x,p.z)&&!crossings.some(c=>finite(c.x)&&finite(c.z)&&Math.hypot(p.x-c.x,p.z-c.z)<(c.walkHalf||7)+2))&&
   !graph.nodes.some(n=>Math.hypot(r.x-n.x,r.z-n.z)<21);
 }
 for(const [edgeId,e] of graph.edges.entries()){
  const a=graph.nodes[e.a],b=graph.nodes[e.b];if(!a||!b||!finite(e.halfWidth)||e.district==='Central Chowk')continue;
  const dx=b.x-a.x,dz=b.z-a.z,L=Math.hypot(dx,dz);if(L<62)continue;
  const ux=dx/L,uz=dz/L,yaw=Math.atan2(ux,uz);
  function record(kind,d,side,offset,width,length){return{kind,edgeId,side,progress:d,x:a.x+ux*d+uz*offset*side,z:a.z+uz*d-ux*offset*side,yaw,width,length,offset,lateralOffset:offset,flush:true};}
  for(const side of [-1,1]){
   // Drain grates outside the +1.15m pedestrian path center and inside the
   // existing +2m sidewalk extent. Curb strips also remain flush.
   const phase=31+Math.floor(hash(edgeId,side,911)*11);
   for(let d=phase;d<L-31;d+=44){const q=record('drain',d,side,e.halfWidth+1.73,.38,1.04);if(acceptable(q))drains.push(q);}
   for(let d=27;d<L-27;d+=13){const q=record('curb',d,side,e.halfWidth+.26,.16,7.8);if(acceptable(q))curbs.push(q);}
  }
 }
 return{drains:spread(drains,maxDrains),curbs:spread(curbs,maxCurbs)};
}
export function buildCurbDrainDetails(THREE,{graph,aprons=[],crossings=[],isDrivablePoint=null,surfaces=null,maxDrains,maxCurbs}={}){
 const sites=planCurbDrainDetails(graph,{aprons,crossings,isDrivablePoint,maxDrains,maxCurbs});
 const group=new THREE.Group();group.name='Flush decorative curb strips and drainage grates';
 const owned=surfaces?null:createUrbanSurfaceMaterials(THREE,2,{quality:'low'});
 const materials=surfaces||owned;
 const geo=new THREE.PlaneGeometry(1,1);
 const curbMaterial=new THREE.MeshStandardMaterial({...materials.concrete,color:0xaaa69c,roughness:.95,bumpScale:.003});
 const drainMaterial=new THREE.MeshStandardMaterial({...materials.drain,color:0xffffff});
 const o=new THREE.Object3D(),meshes=[];
 function batch(name,list,material,height){
  if(!list.length)return;
  const m=new THREE.InstancedMesh(geo,material,list.length);m.name=name;m.castShadow=false;m.receiveShadow=true;
  list.forEach((r,i)=>{
   o.position.set(r.x,height,r.z);o.rotation.order='YXZ';o.rotation.set(-Math.PI/2,r.yaw,0);o.scale.set(r.width,r.length,1);
   o.updateMatrix();m.setMatrixAt(i,o.matrix);
  });
  m.instanceMatrix.needsUpdate=true;m.computeBoundingSphere?.();group.add(m);meshes.push(m);
 }
 // Existing sidewalk surface y=.005. These are thin planar decals slightly
 // above it for depth separation, not collision geometry or real obstacles.
 batch('Flush concrete curb detail',sites.curbs,curbMaterial,.009);
 batch('Flush cast iron drain grate detail',sites.drains,drainMaterial,.011);
 let disposed=false;return{group,sites,drawCalls:meshes.length,dispose(){if(disposed)return;disposed=true;group.removeFromParent();geo.dispose();curbMaterial.dispose();drainMaterial.dispose();owned?.dispose();for(const m of meshes)m.dispose?.();group.clear();}};
}
