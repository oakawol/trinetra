/** Original decorative geometry for a fictional Indore-inspired simulation.
 *  These anchor positions are world meters, not real-world geography. */
import {planRoadsideTrees} from './street-environment.js';

const district=(id,name,hindi,x,z,style,tint)=>Object.freeze({id,name,hindi,x,z,style,tint});
export const INDORE_DISTRICTS=Object.freeze([
  district('rajwada','Rajwada','राजवाड़ा',-296,-160,'heritage',0x9b6142),
  district('sarafa','Sarafa Bazaar','सराफा बाज़ार',80,-160,'market',0xb56c47),
  district('chappan','Chappan Dukan','छप्पन दुकान',160,-80,'food',0xcb9a53),
  district('vijay','Vijay Nagar','विजय नगर',240,320,'commercial',0x78939c),
  district('bhawarkuan','Bhawarkuan','भंवरकुआँ',-160,80,'student',0x918c68),
  district('palasia','Palasia','पलासिया',0,160,'residential',0x859c84),
  district('silicon','Silicon City','सिलिकॉन सिटी',-320,240,'residential',0x78938b),
  district('ab-road','AB Road','ए. बी. रोड',0,-80,'commercial',0x82939a),
  district('bypass','Bypass','बायपास',320,-240,'green',0x789265),
  district('station','Railway Station','रेलवे स्टेशन',80,0,'station',0x9b765f),
  district('khajrana','Khajrana','खजराना',320,80,'heritage',0xb18b61),
]);
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const finite=(...ns)=>ns.every(Number.isFinite);
function distanceToSegment(x,z,a,b){
  const dx=b.x-a.x,dz=b.z-a.z,ss=dx*dx+dz*dz;
  const t=ss?clamp(((x-a.x)*dx+(z-a.z)*dz)/ss,0,1):0;
  return Math.hypot(x-a.x-dx*t,z-a.z-dz*t);
}
function validGraph(graph){
  return Array.isArray(graph?.nodes)&&graph.nodes.length>0
    &&graph.nodes.every(n=>finite(n?.x,n?.z))
    &&Array.isArray(graph?.edges)&&graph.edges.length>0
    &&graph.edges.every(e=>graph.nodes[e.a]&&graph.nodes[e.b]&&Number.isFinite(e.halfWidth)&&e.halfWidth>0);
}
function safe(x,z,r,graph,buildings,used){
  if(!finite(x,z,r)||r<=0||Math.abs(x)+r>365||Math.abs(z)+r>365||Math.hypot(x,z)<44+r)return false;
  // Full circular footprint, including all roof, branches, canopy and sign.
  // Four-meter roadside buffer exceeds two-meter sidewalk extension.
  if(graph.edges.some(e=>distanceToSegment(x,z,graph.nodes[e.a],graph.nodes[e.b])<e.halfWidth+4+r))return false;
  if(graph.nodes.some(n=>Math.hypot(x-n.x,z-n.z)<19+r))return false;
  if(buildings.some(b=>Math.hypot(Math.max(0,Math.abs(x-b.x)-b.halfW),Math.max(0,Math.abs(z-b.z)-b.halfD))<r+2))return false;
  return !used.some(p=>Math.hypot(x-p.x,z-p.z)<r+p.radius+2);
}
function blockAxes(graph,key){
  return [...new Set(graph.nodes.map(n=>n[key]).filter(v=>Math.abs(v)<=320&&v%160===0))].sort((a,b)=>a-b);
}
export function planDistrictGround(graph,buildings=[],reserved=[]){
  if(!validGraph(graph)||!Array.isArray(buildings)||!buildings.every(b=>finite(b?.x,b?.z,b?.halfW,b?.halfD)&&b.halfW>=0&&b.halfD>=0))return [];
  const out=[],xs=blockAxes(graph,'x'),zs=blockAxes(graph,'z');
  for(let i=0;i<xs.length-1;i++)for(let j=0;j<zs.length-1;j++){
    if(xs[i+1]-xs[i]!==160||zs[j+1]-zs[j]!==160)continue;
    const x=(xs[i]+xs[i+1])/2,z=(zs[j]+zs[j+1])/2,width=66,radius=Math.SQRT2*width/2;
    if(!safe(x,z,radius,graph,buildings,reserved))continue;
    out.push({x,z,width,radius,yaw:0,variant:(i+j)%3});
  }
  return out;
}
export function planIndoreDistricts(graph,buildings=[],reserved=[]){
  if(!validGraph(graph)||!Array.isArray(buildings)||!buildings.every(b=>finite(b?.x,b?.z,b?.halfW,b?.halfD)&&b.halfW>=0&&b.halfD>=0))return [];
  const used=[...planRoadsideTrees(graph,buildings).map(t=>({...t,radius:t.radius+1})),...reserved.filter(p=>finite(p?.x,p?.z,p?.radius)&&p.radius>0)];
  const out=[];
  const reserve=(p)=>{if(!safe(p.x,p.z,p.radius,graph,buildings,used))return false;used.push(p);out.push(p);return true};
  for(const [index,d] of INDORE_DISTRICTS.entries()){
    const edges=graph.edges.map(e=>({e,a:graph.nodes[e.a],b:graph.nodes[e.b]}))
      .filter(({a,b})=>Math.hypot(b.x-a.x,b.z-a.z)>50)
      .sort((p,q)=>distanceToSegment(d.x,d.z,p.a,p.b)-distanceToSegment(d.x,d.z,q.a,q.b));
    const candidates=[];
    for(const {e,a,b} of edges.slice(0,4)){
      const len=Math.hypot(b.x-a.x,b.z-a.z),ux=(b.x-a.x)/len,uz=(b.z-a.z)/len;
      const dc=clamp((d.x-a.x)*ux+(d.z-a.z)*uz,25,len-25);
      for(const side of [-1,1])for(const delta of [0,-11,11,-25,25,-40,40])for(const inset of [8,11,16,23,31]){
        const at=dc+delta;if(at<25||at>len-25)continue;
        const x=a.x+ux*at+uz*side*(e.halfWidth+inset),z=a.z+uz*at-ux*side*(e.halfWidth+inset);
        if(Math.hypot(x-d.x,z-d.z)>95)continue;
        const yaw=Math.atan2(-uz*side,ux*side); // local +z toward pavement
        candidates.push({x,z,yaw,dist:Math.hypot(x-d.x,z-d.z),inset,side});
      }
    }
    candidates.sort((a,b)=>a.dist-b.dist);
    const sign=candidates.find(c=>safe(c.x,c.z,2.1,graph,buildings,used));
    if(sign)reserve({...sign,radius:2.1,kind:'sign',district:d.id,index});
    const stallStyles=new Set(['market','food','heritage','student','station']);
    const kinds=stallStyles.has(d.style)?['stall','stall','shop','bench','tree']:d.style==='green'?['tree','tree','bench']:['shop','bench','tree'];
    for(const [slot,kind] of kinds.entries()){
      const radius=kind==='stall'?3.15:kind==='shop'?5.0:kind==='tree'?2.4:1.8;
      const p=candidates.find(c=>c.inset>=(kind==='shop'?16:kind==='stall'?11:8)&&safe(c.x,c.z,radius,graph,buildings,used));
      if(p)reserve({...p,radius,kind,district:d.id,index,variant:slot});
    }
  }
  // One or two original infill structures and landscaped courts per block.
  // A conservative radius covers every future roof, awning and facade.
  // No infill is added if the simulator uses an unfamiliar road graph.
  const xs=blockAxes(graph,'x'),zs=blockAxes(graph,'z');
  for(let i=0;i<xs.length-1;i++)for(let j=0;j<zs.length-1;j++){
    if(xs[i+1]-xs[i]!==160||zs[j+1]-zs[j]!==160)continue;
    const x=(xs[i]+xs[i+1])/2,z=(zs[j]+zs[j+1])/2;
    const nearest=INDORE_DISTRICTS.reduce((best,d)=>Math.hypot(x-d.x,z-d.z)<Math.hypot(x-best.x,z-best.z)?d:best,INDORE_DISTRICTS[0]);
    const index=INDORE_DISTRICTS.indexOf(nearest);
    for(const [k,[dx,dz]] of [[0,[-20,0]],[1,[20,0]],[2,[0,20]]]){
      const kind=k===2||nearest.style==='green'?'court':'infill',radius=kind==='court'?11:12.5;
      reserve({x:x+dx,z:z+dz,yaw:(i+j)%2*Math.PI/2,radius,kind,index,district:nearest.id,variant:k,style:nearest.style});
    }
  }
  return out;
}

const atlasURL=new URL('./district-sign-atlas.png',import.meta.url).href;
export function buildIndoreDistricts(THREE,{parent,graph,buildings=[],loadTexture,reserved=[]}={}){
  if(!parent)throw new TypeError('districts require a parent');
  const placements=planIndoreDistricts(graph,buildings,reserved),groundPatches=planDistrictGround(graph,buildings,reserved),group=new THREE.Group();
  group.name='Indore-inspired district streetscapes (fictional)';
  const batches={box:[],cylinder:[],leaf:[]},signs=[];
  const add=(shape,p,x,y,z,w,h,d,tint,rotation=0)=>{
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
    batches[shape].push({x:p.x+x*c+z*s,y,z:p.z+z*c-x*s,w,h,d,yaw:p.yaw+rotation,tint});
  };
  const box=(p,...args)=>add('box',p,...args);
  const cyl=(p,...args)=>add('cylinder',p,...args);
  const leaf=(p,...args)=>add('leaf',p,...args);
  const sign=(p,index,w,h,y,z)=>signs.push({...p,atlasIndex:index,w,h,y,signZ:z});
  // Generic original business-category names, not actual Indore businesses.
  const shopLabels={heritage:[12,22,18],market:[11,18,25],food:[12,10,19],student:[14,17,20],station:[21,23,13],commercial:[17,20,16],residential:[15,24,16],green:[13,23,24]};
  const greens=[0x56714a,0x637b4d,0x6b8255];
  const stalls=[0xad5545,0x547f82,0xd09a56,0x8e6650,0x788756];
  // Flat, non-obstructing landscaped block interiors: the base is below the
  // kiosk/court plinths, so it replaces monotonous grass without z-fighting.
  for(const p of groundPatches){
    box(p,0,-.012,0,p.width,.025,p.width,[0xa5a090,0xb0a899,0x9a9e8d][p.variant]);
    for(const x of [-29,29])box(p,x,.007,0,5,.012,62,0x8c9976);
    for(const z of [-29,29])box(p,0,.007,z,52,.012,5,0x8c9976);
    for(const z of [-19,19])box(p,0,.009,z,52,.012,1.1,0xc4b8a3);
  }
  for(const p of placements){
    const d=INDORE_DISTRICTS[p.index],accent=stalls[(p.variant??p.index)%stalls.length];
    if(p.kind==='sign'){
      for(const x of [-1.35,1.35])cyl(p,x,1.28,0,.11,2.56,.11,0x687177);
      box(p,0,2.98,0,3.65,1.35,.12,0x365554);sign(p,p.index,3.56,1.28,2.98,.068);
    }else if(p.kind==='stall'){
      // Removable-looking vendor kiosk: behind sidewalk, never in driving lane.
      box(p,0,.10,0,4.1,.2,3.3,0xafa493);
      box(p,0,.53,-.05,2.7,1.05,1.5,0x806a56);
      box(p,0,1.10,-.05,2.8,.12,1.6,0x585853);
      for(const x of [-1.55,1.55])for(const z of [-1.18,1.18])cyl(p,x,1.43,z,.10,2.85,.10,0x5b605c);
      for(let k=0;k<6;k++)box(p,-1.55+(k+.5)*3.1/6,2.83,.04,3.1/6+.025,.17,2.65,k%2===0?accent:0xe0d1ae);
      box(p,0,2.60,1.38,3.13,.32,.10,accent);
      for(let i=0;i<3;i++){
        box(p,-.85+i*.85,1.22,.05,.63,.14,.45,0xae8b55);
        // Product baskets suggested by small clustered shapes.
        for(let j=0;j<3;j++)leaf(p,-.85+i*.85+(j-1)*.12,1.36,.06,.18,.20,.20,[0xe8a34d,0x8ca653,0xa76a4b][i]);
      }
      const labels=shopLabels[d.style];box(p,0,2.28,1.38,2.40,.94,.12,accent);sign(p,labels[p.variant%labels.length]+1,2.20,.88,2.28,1.445);
    }else if(p.kind==='shop'){
      const labels=shopLabels[d.style],style=d.style;
      const h=style==='heritage'?4.6:3.9;
      box(p,0,.08,0,7.1,.16,5.8,0xb1aa98);
      box(p,0,h/2,-.2,6.6,h,4.6,style==='market'?0xb28e6c:style==='heritage'?0xb27c56:0xb7b1a0);
      box(p,0,h+.12,-.2,6.75,.24,4.75,d.tint);
      for(const x of [-2.15,0,2.15]){
        box(p,x,1.2,2.14,1.91,2.4,.09,style==='station'?0x495960:0x455758);
        box(p,x,1.2,2.20,.065,2.35,.035,0xa8aaa0);
        box(p,x,1.17,2.21,1.9,.065,.035,0xa8aaa0);
      }
      box(p,0,2.66,2.25,6.50,.27,.22,d.tint);
      box(p,0,3.27,2.20,3.20,1.12,.10,0x514b40);
      sign(p,labels[(p.variant+1)%labels.length]+1,3.08,1.04,3.27,2.257);
      for(const side of [-1,1]){
        box(p,side*3.31,1.62,-.65,.07,1.48,1.60,0x9d937e);
        box(p,side*3.36,1.62,-.65,.04,1.30,1.42,0x635b4d);
        for(let i=0;i<4;i++)box(p,side*3.39,1.08+i*.30,-.65,.03,.08,1.40,0xa69f91);
        box(p,side*3.36,.20,-.3,.10,.22,4.45,0x827762);
      }
      box(p,0,.22,2.16,6.48,.22,.14,0x8d8c80);
      // Narrow door handle silhouettes and distinct recessed storefront trim.
      for(const x of [-2.15,0,2.15])box(p,x+.18,1.03,2.24,.05,.34,.075,0xd0c8b7);
      if(style==='heritage'||style==='market'||style==='food'){
        for(let i=0;i<8;i++)box(p,-2.7+(i+.5)*5.4/8,2.65,2.64,5.4/8+.025,.13,1.0,i%2?0xdcc8a1:accent);
      }else{
        box(p,0,2.65,2.54,6.5,.12,.75,0x64757a);
      }
      for(const x of [-2.75,2.75])box(p,x,.25,2.26,.42,.5,.4,0x77716b);
    }else if(p.kind==='bench'){
      box(p,0,.55,0,2.4,.14,.52,0xa88d68);
      box(p,0,.92,-.25,2.4,.62,.10,0x8d775c);
      for(const x of [-.85,.85])box(p,x,.26,0,.13,.52,.48,0x565d5a);
      cyl(p,1.38,.47,.25,.36,.94,.36,0x7b8c79);
    }else if(p.kind==='tree'){
      cyl(p,0,1.55,0,.27,3.1,.27,0x71604a);
      for(let i=0;i<3;i++){const a=i*2.094+p.index*.7;leaf(p,.65*Math.cos(a),3.48+i*.18,.65*Math.sin(a),2.45,2.20,2.45,greens[(p.index+i)%greens.length]);}
      cyl(p,0,.13,0,2.6,.26,2.6,0x9e9a86);
    }else if(p.kind==='court'){
      box(p,0,.035,0,16,.07,13,0xaca79a);
      for(const x of [-4.9,4.9])for(const z of [-3.4,3.4]){
        cyl(p,x,1.1,z,.30,2.20,.30,0x71604a);
        leaf(p,x,2.7,z,2.3,2.6,2.3,greens[(p.index+Math.abs(Math.round(x)))%greens.length]);
        cyl(p,x,.14,z,2.4,.28,2.4,0x878c77);
      }
      for(const x of [-2.5,2.5])box(p,x,.36,0,3.4,.65,.65,0x858779);
    }else if(p.kind==='infill'){
      const commercial=['commercial','station'].includes(p.style);
      const h=commercial?12.8+(p.variant??0)*2:7.2+(p.variant??0)*2.2;
      box(p,0,.06,0,17,.12,14,0xa59d8b);
      box(p,0,h/2,0,14.4,h,11.4,commercial?0xb1b4ac:0xc2ab8e);
      box(p,0,h+.18,0,14.8,.36,11.8,d.tint);
      box(p,0,h+.48,-2,6,.24,4.2,0x858c88);
      // Window rows + reveals, with a contrasting ground-level shop band.
      box(p,0,1.32,5.75,13.9,2.5,.13,0x506061);
      for(let n=0;n<5;n++)box(p,-5.8+n*2.9,1.31,5.86,.08,2.38,.08,0xa4aaa2);
      box(p,0,2.82,6.05,14.1,.24,.75,d.tint);
      for(let y=4;y<h-1;y+=2.65){
        for(let n=0;n<5;n++)for(const sign of [-1,1]){
          box(p,-5.65+n*2.82,y,sign*5.73,1.45,1.45,.08,commercial?0x4b6a76:0x606c68);
          box(p,-5.65+n*2.82,y-.78,sign*5.83,1.56,.10,.24,0xb4a083);
        }
        for(const sign of [-1,1])for(let n=0;n<3;n++)box(p,sign*7.24,y,-3.8+n*3.8,.08,1.44,1.75,0x657975);
      }
    }
  }
  const owned=[],dummy=new THREE.Object3D(),color=new THREE.Color();
  // Shared primitive geometry/material: at most three base draw calls.
  const baseMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.88});
  const geos={box:new THREE.BoxGeometry(1,1,1),cylinder:new THREE.CylinderGeometry(.5,.5,1,8),leaf:new THREE.IcosahedronGeometry(.5,1)};
  for(const [shape,items] of Object.entries(batches)){
    if(!items.length)continue;
    const mesh=new THREE.InstancedMesh(geos[shape],baseMat,items.length);mesh.name='District detail · '+shape;
    items.forEach((p,i)=>{
      dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,p.yaw,0);dummy.scale.set(p.w,p.h,p.d);dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);mesh.setColorAt(i,color.setHex(p.tint));
    });
    mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    mesh.castShadow=false;mesh.receiveShadow=true;mesh.computeBoundingSphere?.();mesh.userData.visualOnly=true;group.add(mesh);owned.push(mesh);
  }
  let signGeo=null,signMat=null,texture=null;
  // Atlas is baked from Devanagari shaping at build time, so runtime font
  // availability does not affect legibility. No web fonts or network CDN.
  if(signs.length&&(loadTexture||typeof document!=='undefined')){
    texture=loadTexture?loadTexture(atlasURL):new THREE.TextureLoader().load(atlasURL);
    if(texture){
      texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=2;
      const positions=[],uv=[],idx=[];
      for(const p of signs){
        const c=Math.cos(p.yaw),s=Math.sin(p.yaw),col=p.atlasIndex%4,row=Math.floor(p.atlasIndex/4);
        const us=[(col*256+3)/1024,(col*256+253)/1024],vs=[1-(row*128+125)/1024,1-(row*128+3)/1024];
        const start=positions.length/3;
        for(const [k,[x,y]] of [[-p.w/2,p.y-p.h/2],[p.w/2,p.y-p.h/2],[p.w/2,p.y+p.h/2],[-p.w/2,p.y+p.h/2]].entries()){
          positions.push(p.x+x*c+p.signZ*s,y,p.z-x*s+p.signZ*c);uv.push(us[k===0||k===3?0:1],vs[k<2?0:1]);
        }
        idx.push(start,start+1,start+2,start,start+2,start+3);
      }
      signGeo=new THREE.BufferGeometry();signGeo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));signGeo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));signGeo.setIndex(idx);signGeo.computeVertexNormals();
      signMat=new THREE.MeshBasicMaterial({map:texture,side:THREE.FrontSide,toneMapped:false});const mesh=new THREE.Mesh(signGeo,signMat);
      mesh.name='Bilingual district signs';mesh.userData.visualOnly=true;group.add(mesh);
    }
  }
  parent.add(group);
  let disposed=false;
  return {group,placements,groundPatches,stats:Object.freeze({signs:placements.filter(p=>p.kind==='sign').length,shopSigns:signs.length-placements.filter(p=>p.kind==='sign').length,placements:placements.length,groundPatches:groundPatches.length,instances:Object.values(batches).reduce((n,b)=>n+b.length,0),drawCalls:owned.length+(signGeo?1:0)}),dispose(){
    if(disposed)return;disposed=true;group.removeFromParent();
    for(const mesh of owned)mesh.dispose();for(const geo of Object.values(geos))geo.dispose();baseMat.dispose();
    signGeo?.dispose();signMat?.dispose();texture?.dispose();
  }};
}
