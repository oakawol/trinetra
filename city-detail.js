/**
 * Static, lightweight city dressing. Original building geometry and road graph
 * remain authoritative; accent panels only mount on measured, flat near-side
 * surfaces and ground details are paint/paving, never additional obstacles.
 */
export async function buildCityDetail(THREE,{parent,placements=[],graph,isActive=()=>true}={}){
  if(!parent)throw new TypeError('city detail requires a parent');
  const group=new THREE.Group();group.name='City architectural detail';parent.add(group);
  const stats={buildings:0,facadePanels:0,paving:0,drawCalls:0,instances:0,raycasts:0};
  const buckets={frame:[],glass:[],shop:[],paving:[]}, cache=new Map();
  const raycaster=new THREE.Raycaster(), rayOrigin=new THREE.Vector3(),rayDirection=new THREE.Vector3();
  const normalMatrix=new THREE.Matrix3(),normal=new THREE.Vector3();
  const color=new THREE.Color(), matrix=new THREE.Matrix4(),dummy=new THREE.Object3D();
  
  const inverseParent=new THREE.Matrix4();
  const owned=[];let sliceStart=performance.now();
  const yieldSoon=()=>performance.now()-sliceStart>8;
  const pause=async()=>{await new Promise(resolve=>setTimeout(resolve,0));sliceStart=performance.now();};
  const abort=()=>{group.removeFromParent();return {group,stats:Object.freeze(stats),dispose(){}}};
  parent.updateMatrixWorld(true);inverseParent.copy(parent.matrixWorld).invert();
  const hash=(n)=>{const x=Math.sin(n*19.73+11.41)*43758.5453;return x-Math.floor(x)};
  const tone=(palette,n)=>palette[Math.floor(hash(n)*palette.length)];
  const add=(key,x,y,z,w,h,d,yaw,tint)=>{
    dummy.position.set(x,y,z);dummy.rotation.set(0,yaw,0);dummy.scale.set(w,h,d);dummy.updateMatrix();
    matrix.multiplyMatrices(inverseParent,dummy.matrix);
    buckets[key].push({matrix:matrix.clone(),tint});stats.instances++;
  };
  // Fall back to no adornment when graph clearance cannot be established.
  const safePaving=(x,z,w,d)=>{
    if(!Array.isArray(graph?.edges)||!graph.edges.length)return false;
    const radius=Math.hypot(w,d)/2+2.2;
    if(Math.hypot(x,z)<38+radius)return false;
    for(const edge of graph.edges){
      const a=graph.nodes?.[edge.a],b=graph.nodes?.[edge.b];
      if(!a||!b||!Number.isFinite(edge.halfWidth))return false;
      const dx=b.x-a.x,dz=b.z-a.z,sq=dx*dx+dz*dz;
      const t=sq?Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/sq)):0;
      if(Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<radius+edge.halfWidth)return false;
    }
    return true;
  };
  for(let bi=0;bi<placements.length;bi++){
    if(yieldSoon())await pause();if(!isActive())return abort();
    const p=placements[bi];
    if(!p?.model||![p.x,p.z,p.halfW,p.halfD].every(Number.isFinite)||p.halfW<2||p.halfD<2)continue;
    p.model.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(p.model),size=bounds.getSize(new THREE.Vector3());
    const center=bounds.getCenter(new THREE.Vector3());
    if(!Number.isFinite(size.y)||size.y<5||!Number.isFinite(size.x)||!Number.isFinite(size.z))continue;
    stats.buildings++;
    // Every pre-existing building placement is a rotated/scaled clone. Cache
    // dimensionless raycast profiles per shared source geometry/orientation.
    const meshes=[];p.model.traverse(o=>{if(o.isMesh&&o.geometry)meshes.push(o)});
    if(!meshes.length)continue;
    const quarter=p.model.rotation.y/(Math.PI/2), axisAligned=Math.abs(quarter-Math.round(quarter))<1e-5;
    const key=axisAligned?meshes.map(m=>m.geometry.uuid).join(':')+'@'+Math.round(quarter)%4:null;
    let surface=key&&cache.get(key);
    if(!surface){
      surface=[];
      for(let side=0;side<4;side++){
        const alongX=side%2===0,sign=side<2?1:-1;
        const halfSpan=(alongX?size.x:size.z)/2,halfDepth=(alongX?size.z:size.x)/2;
        const fixed=alongX?center.z:center.x,along=alongX?center.x:center.z;
        if(halfSpan<2||halfDepth<2)continue;
        const sample=(u,v)=>{
          const x=along+u*halfSpan,y=bounds.min.y+v*size.y,depth=fixed+sign*(halfDepth+1);
          rayOrigin.set(alongX?x:depth,y,alongX?depth:x);
          rayDirection.set(alongX?0:-sign,0,alongX?-sign:0);
          raycaster.set(rayOrigin,rayDirection);raycaster.far=halfDepth*.35+1.05;stats.raycasts++;
          const hits=raycaster.intersectObjects(meshes,false);
          const hit=hits[0];if(!hit?.face)return null;
          normalMatrix.getNormalMatrix(hit.object.matrixWorld);normal.copy(hit.face.normal).applyMatrix3(normalMatrix).normalize();
          if(normal.dot(rayDirection)>-.82||Math.abs(normal.y)>.3)return null;
          return ((alongX?hit.point.z:hit.point.x)-fixed)/halfDepth;
        };
        // Regular bays, but only on broad surfaces. Corners prevent floating
        // accents over setbacks, roof steps, or missing walls.
        for(const [v,isShop] of [[.12,true],[.32,false],[.51,false],[.70,false],[.87,false]]){
          for(const u of [-.69,-.23,.23,.69]){
            if(yieldSoon())await pause();if(!isActive())return abort();
            const du=isShop?.15:.115,dv=isShop?.07:.050;
            const mid=sample(u,v);
            if(mid===null)continue;
            const a=sample(u-du,v-dv),b=sample(u+du,v+dv);
            if(a===null||b===null||Math.max(Math.abs(a-mid),Math.abs(b-mid))>.006)continue;
            surface.push({side,u,v,du,dv,depth:sign*Math.max(sign*mid,sign*a,sign*b),isShop});
          }
        }
      }
      if(key)cache.set(key,surface);
    }
    for(const item of surface){
      const {side,u,v,du,dv,depth,isShop}=item, alongX=side%2===0,sign=side<2?1:-1;
      const halfSpan=(alongX?size.x:size.z)/2,halfDepth=(alongX?size.z:size.x)/2;
      // All accessories are sub-decimetre facade layers, not protruding
      // balconies/awnings that could contradict collision geometry.
      const along=(alongX?center.x:center.z)+u*halfSpan;
      const fixed=(alongX?center.z:center.x)+depth*halfDepth;
      const y=bounds.min.y+v*size.y, w=du*halfSpan*2,h=dv*size.y*2;
      // Small storefront panels for ground level; use no flashing neon.
      const tintSeed=bi*31+side*13+Math.round((u+1)*100);
      const yaw=alongX?0:Math.PI/2;
      const place=(bucket,dist,cy,bw,bh,bd,tint)=>{
        const coord=fixed+sign*dist;
        add(bucket,alongX?along:coord,cy,alongX?coord:along,bw,bh,bd,yaw,tint);
      };
      place('frame',.012,y,w,h,.040,tone([0x686965,0x5a5551,0x8f8a80,0x767d7b],bi+side));
      place(isShop?'shop':'glass',.041,y,w*.84,h*.77,.018,
        isShop?tone([0x434849,0x635e50,0x3d4e50,0x504e4b],tintSeed):
        tone([0x364851,0x55676b,0x48545a,0x46565a,0x61716c],tintSeed+Math.round(v*49)));
      stats.facadePanels++;
    }
    // Flat paths/forecourt: choose the quieter two inner sides, with graph
    // clearance accounting for the entire rectangular detail and sidewalk.
    for(const side of [bi%2,bi%2+2]){
      const alongX=side%2===0,sign=side<2?1:-1;
      const span=Math.min(15,(alongX?p.halfW:p.halfD)*1.35),depth=3.1;
      const off=(alongX?p.halfD:p.halfW)+depth/2+.15;
      const x=p.x+(alongX?0:sign*off),z=p.z+(alongX?sign*off:0);
      const w=alongX?span:depth,d=alongX?depth:span;
      if(safePaving(x,z,w,d)){
        add('paving',x,.014,z,w,.012,d,0,tone([0x9d9b91,0xaaa79d,0x92958d],bi+side));stats.paving++;
      }
    }
  }
  for(const [key,items] of Object.entries(buckets)){
    if(!items.length)continue;
    const geo=key==='paving'?new THREE.BoxGeometry(1,1,1):new THREE.PlaneGeometry(1,1),material=new THREE.MeshStandardMaterial({
      color:0xffffff,roughness:key==='glass'?.48:.89,metalness:key==='glass'?.12:0,side:key==='paving'?THREE.FrontSide:THREE.DoubleSide,
    });
    const mesh=new THREE.InstancedMesh(geo,material,items.length);mesh.name='City detail: '+key;
    items.forEach((entry,i)=>{mesh.setMatrixAt(i,entry.matrix);mesh.setColorAt(i,color.setHex(entry.tint))});
    mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    mesh.castShadow=false;mesh.receiveShadow=key==='paving';
    mesh.computeBoundingSphere?.();group.add(mesh);owned.push(mesh);stats.drawCalls++;
  }
  let disposed=false;return {group,stats:Object.freeze(stats),dispose(){
    if(disposed)return;disposed=true;
    for(const mesh of owned){mesh.geometry.dispose();mesh.material.dispose();mesh.dispose?.()}
    group.removeFromParent();
  }};
}
