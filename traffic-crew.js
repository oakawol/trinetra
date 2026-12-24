// Seat anchors in model space. Shared coloured geometry, one draw per rider.
export function createTrafficCrew(T){
 const cache=new Map(),mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.77});
 function build(key,rider,cycle,shirt,low){
  const xyz=[],rgb=[],normals=[],indices=[],dark=0x1b2332,skin=0xaf704b,sole=0x16191e;
  function ell(color,x,y,z,w,h,d,rot){
   const g=new T.SphereGeometry(1,low?6:10,low?4:7);
   g.scale(w,h,d);if(rot)g.applyQuaternion(rot);g.translate(x,y,z);
   const a=g.attributes.position,c=new T.Color(color);
   const base=xyz.length/3;for(const i of g.index.array)indices.push(base+i);normals.push(...g.attributes.normal.array);for(let i=0;i<a.count;i++){xyz.push(a.getX(i),a.getY(i),a.getZ(i));rgb.push(c.r,c.g,c.b)}
   g.dispose()
  }
  function limb(c,a,b,w){
   const u=new T.Vector3(...a),v=new T.Vector3(...b),delta=v.clone().sub(u);
   ell(c,...u.lerp(v,.5).toArray(),w,delta.length()*.55+w*.36,w,new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()))
  }
  const lean=cycle?.22:rider?.105:.035;
  ell(dark,0,.075,0,.17,.105,.152);
  limb(shirt,[0,.11,0],[0,.47,lean],.158);
  ell(shirt,0,.46,lean,.211,.111,.123);
  ell(skin,0,.58,lean,.072,.09,.07);
  ell(skin,0,.69,lean+.024,.109,.135,.112);
  if(rider){
   ell(0x232733,0,.73,lean,.141,.158,.151);
   ell(0x556576,0,.716,lean+.075,.137,.083,.112);
   ell(0xecebea,0,.845,lean,.065,.05,.11);
   if(!low)ell(0x303844,0,.35,lean-.19,.156,.196,.08)
  }else ell(0x291f20,0,.775,lean,.116,.074,.121);
  for(const sign of [-1,1]){
   const elbow=[sign*.223,.28,lean+.135],hand=[sign*(rider?.241:.155),rider?.286:.32,cycle?.583:rider?.42:.365];
   limb(shirt,[sign*.151,.47,lean],elbow,.064);limb(skin,elbow,hand,.044);ell(sole,...hand,.052,.049,.065);
   const knee=[sign*(rider?.172:.098),-.032,.314],foot=[sign*(rider?.17:.099),cycle?-.49:-.381,cycle?.19:.273];
   limb(dark,[sign*.106,.08,0],knee,.085);limb(dark,knee,foot,.066);ell(sole,...foot,.068,.062,.134)
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));geo.setIndex(indices);geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3));geo.computeBoundingSphere();
  cache.set(key,geo);return geo
 }
 function attach(inst){
  const def=inst.definition,m=inst.model.userData,imported=m.actualGeometry==='imported',bike=def.category==='bike',cycle=def.variant==='bicycle';
  if(!bike&&!imported)return null;
  const low=inst.lod!=='near',shade=(inst.appearance.modelSeed>>>0)%4;
  const key=[bike,cycle,shade,low].join('/');
  const mesh=new T.Mesh(cache.get(key)||build(key,bike,cycle,[0x26656d,0xaa482e,0xd69943,0x405285][shade],low),mat);
  const seats={'tevy-scooter':[0,.867,-.169,1],'tevy-city-bus':[-.72,.94,4.05,1],'tevy-kei-van':[-.39,.74,.62,.92],'grab3d-hatchback':[-.4,.409,.12,.94],'grab3d-tuk-tuk':[0,.51,.19,1]};
  if(imported){
    const [x,y,z,k]=seats[def.id]||[0,.45,0,1],f=m.fitScale||1;
    mesh.position.set(x*f,y*f,z*f);mesh.scale.setScalar(k*f)
  }else{
    const a=m.riderAnchor;if(!a)return null;
    mesh.position.fromArray(a.seat);mesh.scale.set(a.width,a.height,a.depth)
  }
  mesh.name=bike?'Helmeted rider':'Seated driver';mesh.userData.visualOnly=true;mesh.receiveShadow=true;
  return {group:mesh,update(){}}
 }
 return {attach,dispose(){for(const g of cache.values())g.dispose();cache.clear();mat.dispose()}}
}
