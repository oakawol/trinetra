// Exterior-only detail for the known trinetra_car_model.glb.
// Attach after fitting the sensor hardware so none of these cosmetic meshes
// can move a calibrated mount or participate in sensing/collision.
export function buildHeroExterior(THREE, {parent, model, envMap, mode='simulation'}) {
  if (!parent || !model) throw new Error('Hero exterior needs the fitted model');
  parent.updateMatrixWorld(true); model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const bounds = new THREE.Box3(), point = new THREE.Vector3(), matrix = new THREE.Matrix4();
  model.traverse(o => {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox;
    matrix.multiplyMatrices(inv, o.matrixWorld);
    for (const a of [b.min.x,b.max.x]) for (const bY of [b.min.y,b.max.y]) for (const c of [b.min.z,b.max.z])
      bounds.expandByPoint(point.set(a,bY,c).applyMatrix4(matrix));
  });
  const size=bounds.getSize(new THREE.Vector3()), center=bounds.getCenter(new THREE.Vector3());
  // Calibrated specifically against the original 4.6m authored GLB.
  if (bounds.isEmpty() || Math.abs(size.z/size.x-4.6/2.261978)>.04 || Math.abs(size.y/size.z-1.597796/4.6)>.04)
    throw new Error('Hero exterior does not match the original vehicle proportions');
  const sx=size.x/2.261978, sy=size.y/1.597796, sz=size.z/4.6;
  const pos=(x,y,z)=>[center.x+x*sx,bounds.min.y+y*sy,center.z+z*sz];
  const group=new THREE.Group(); group.name='Hero rear valance and undertray';
  group.userData.visualOnly=true;
  // Geometry is authored in parent coordinates but inherits model visibility
  // (cockpit mode), ownership and transforms without changing the GLB.
  group.matrix.multiplyMatrices(new THREE.Matrix4().copy(model.matrixWorld).invert(),parent.matrixWorld);
  group.matrixAutoUpdate=false;
  model.add(group);
  const materials=[], geometries=[];
  const mat=(name,color,roughness,metalness)=>{
    const m=new THREE.MeshStandardMaterial({color,roughness,metalness,side:THREE.DoubleSide,
      ...(envMap?{envMap,envMapIntensity:.65}:{})});
    m.name=name; materials.push(m);return m;
  };
  const skid=mat('Graphite undertray',0x22262a,.82,.10);
  const valance=mat('Satin rear valance',0x353c43,.55,.22);
  const accent=mat('Graphite lower aero vane',0x25292d,.72,.16);
  const reflect=mat('Passive red reflector',0x7c161b,.38,.15);
  function mesh(name, vertices, indices, material) {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(vertices.flatMap(p=>pos(...p)),3));
    g.setIndex(indices);g.computeVertexNormals();geometries.push(g);
    const m=new THREE.Mesh(g,material);m.name=name;m.userData.visualOnly=true;
    m.castShadow=true;m.receiveShadow=true;group.add(m);return m;
  }
  // Shield seals the central underbody and intentionally stops inboard of
  // all four tyre envelopes; it remains above ground and below original floor.
  const outline=[[-.55,.23,-1.97],[-.73,.23,-1.6],[-.72,.23,1.54],[-.48,.23,1.93],
    [.48,.23,1.93],[.72,.23,1.54],[.73,.23,-1.6],[.55,.23,-1.97]];
  const p=[...outline,[0,.23,0]], idx=[];
  for(let i=0;i<8;i++)idx.push(i,(i+1)%8,8);
  mesh('Central floor shield',p,idx,skid);
  // Original low-rear central shell has no triangles at y=.12-.28 across
  // the centre; form a curved valance above ground, beneath existing bumper
  // sensors at y=.45. No surface extends beyond the original 4.6m envelope.
  const xs=[-.76,-.6,-.4,-.2,0,.2,.4,.6,.76];
  const rows=[{y:.17,z:-1.88},{y:.26,z:-2.015},{y:.385,z:-2.07}];
  const rear=[];
  for(const row of rows)for(const x of xs)rear.push([x,row.y,row.z+.14*Math.pow(Math.abs(x)/.76,2)]);
  const triangles=[];
  for(let r=0;r<rows.length-1;r++)for(let i=0;i<xs.length-1;i++){
    const a=r*xs.length+i,b=a+xs.length;triangles.push(a,b,b+1,a,b+1,a+1);
  }
  mesh('Curved rear lower valance',rear,triangles,valance);
  // Three short, low-contrast vanes on the lower panel, not fake exhausts.
  const vaneV=[],vaneI=[];
  for(const x of [-.37,0,.37]){
    const i=vaneV.length,z=-1.99+.14*Math.pow(Math.abs(x)/.76,2);
    vaneV.push([x-.018,.19,z+.043],[x+.018,.19,z+.043],[x+.018,.29,z-.027],
      [x-.018,.29,z-.027],[x-.018,.19,z-.025],[x+.018,.19,z-.025]);
    vaneI.push(i,i+1,i+2,i,i+2,i+3,i,i+4,i+3,i+1,i+2,i+5,i+4,i+5,i+2,i+4,i+2,i+3);
  }
  mesh('Rear diffuser vanes',vaneV,vaneI,accent);
  // Passive reflectors below parking sensors; original brake/turn LEDs remain
  // controlled exclusively by vehicle-hardware.js.
  const redV=[],redI=[];
  for(const x of [-.58,.58]){
    const i=redV.length;
    for(const dx of [-.09,.09])for(const y of [.295,.325]){
      const xx=x+dx,z=-2.04+.14*Math.pow(Math.abs(xx)/.76,2);
      redV.push([xx,y,z-.008]);
    }
    redI.push(i,i+1,i+3,i,i+3,i+2);
  }
  mesh('Lower passive reflectors',redV,redI,reflect);
  let disposed=false;
  function selectPart(id){
    if(!disposed) group.visible=!(mode==='showcase'&&['compute','battery','steering','brake'].includes(id));
  }
  function dispose(){
    if(disposed)return;disposed=true;group.removeFromParent?.();
    if(group.parent)group.parent.remove(group);
    for(const g of geometries)g.dispose();for(const m of materials)m.dispose();
  }
  group.updateMatrixWorld(true);
  return {group,selectPart,dispose};
}
