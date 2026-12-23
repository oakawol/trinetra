// The original person GLB splits its skinned vertices at every face and
// bakes flat normals. Smooth only close-angle normals at coincident vertices
// with the same skin influences. Preserve hard clothing/face seams and rig.
const done = new WeakSet();
const cosine = Math.cos(42 * Math.PI / 180);
export function softenPedestrianNormals(THREE, root) {
  let updated = 0;
  root.traverse(mesh => {
    if (!mesh.isSkinnedMesh || !mesh.geometry || done.has(mesh.geometry)) return;
    const g = mesh.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal');
    const joint = g.getAttribute('skinIndex'), w = g.getAttribute('skinWeight');
    if (!p || !n || !joint || !w || p.count !== n.count || p.count !== joint.count || p.count !== w.count) return;
    done.add(g);
    const a = new Float32Array(n.count * 3), b = new Float32Array(a.length);
    const groups = new Map();
    for (let i = 0; i < n.count; i++) {
      const at=i*3, nx=n.getX(i),ny=n.getY(i),nz=n.getZ(i), mag=Math.hypot(nx,ny,nz);
      if (mag > 0) {a[at]=nx/mag; a[at+1]=ny/mag; a[at+2]=nz/mag}
      const q=[w.getX(i),w.getY(i),w.getZ(i),w.getW(i)];
      const j=[joint.getX(i),joint.getY(i),joint.getZ(i),joint.getW(i)];
      const influences=[];
      for (let k=0;k<4;k++) if(q[k]>0) influences.push(j[k]+':'+q[k]);
      influences.sort();
      const key=p.getX(i)+','+p.getY(i)+','+p.getZ(i)+'/'+influences.join(',');
      const list=groups.get(key);
      if(list) list.push(at); else groups.set(key,[at]);
    }
    b.set(a);
    let changed=0;
    for (const offsets of groups.values()) {
      if(offsets.length<2)continue;
      // Quads split into coplanar triangles must not vote twice.
      const distinct=new Map();
      for(const at of offsets){
        const key=a[at]+','+a[at+1]+','+a[at+2];
        if(!distinct.has(key))distinct.set(key,at);
      }
      if(distinct.size<2)continue;
      for(const at of offsets){
        const x=a[at],y=a[at+1],z=a[at+2];
        let nx=0,ny=0,nz=0,count=0;
        for(const s of distinct.values()){
          if(x*a[s]+y*a[s+1]+z*a[s+2]<cosine)continue;
          nx+=a[s];ny+=a[s+1];nz+=a[s+2];count++;
        }
        if(count<2)continue;
        const mag=Math.hypot(nx,ny,nz);
        if(mag<=0)continue;
        b[at]=nx/mag;b[at+1]=ny/mag;b[at+2]=nz/mag;changed++;
      }
    }
    if(changed){g.setAttribute('normal',new THREE.BufferAttribute(b,3));updated+=changed}
  });
  return updated;
}
