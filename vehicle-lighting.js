/** Optional near/mid visual-only vehicle effects. Motion state comes solely
 * from the simulator caller; no movement or route decisions are changed. */
export function vehicleLightState(state={},previousSpeed=null){const time=Number.isFinite(state.simTime)?state.simTime:0,blink=Math.floor(time/.45)%2===0;
 const speed=Number.isFinite(state.speed)?state.speed:0,dt=Number.isFinite(state.dt)&&state.dt>0?state.dt:0;
 const braking=Boolean(state.brake)||(previousSpeed!=null&&dt>0&&(Math.abs(previousSpeed)-Math.abs(speed))/dt>.7);
 return {head:Boolean(state.headlights||state.night),tail:Boolean(state.headlights||state.night),brake:braking,reverse:Boolean(state.reverse||speed<-.05),left:blink&&Boolean(state.hazards||state.indicator==='left'),right:blink&&Boolean(state.hazards||state.indicator==='right'),speed};
}
const styleColors={private:'#f3f3e9',commercial:'#e5bd38',electric:'#238a5c'};
export function createVehicleEffects(T,{canvasFactory=()=>document.createElement('canvas'),maxIdlePlates=24}={}){
 const plates=new Map(),handles=new Set(),plateGeo=new T.PlaneGeometry(1,1),lampGeo=new T.BoxGeometry(1,1,1),materials=new Map();let clock=0,disposed=false;
 const colors={head:0xe6e9ed,tail:0x9c2125,brake:0xf1252d,reverse:0xecece2,left:0xeb9a29,right:0xeb9a29};
 function material(key,on){const id=key+on;if(!materials.has(id)){const c=colors[key];materials.set(id,new T.MeshStandardMaterial({color:c,roughness:.40,metalness:.1,emissive:c,emissiveIntensity:on?(key==='tail'?.75:1.3):.02}))}return materials.get(id)}
 function prune(){const idle=[...plates].filter(([,v])=>v.refs===0).sort((a,b)=>a[1].last-b[1].last);while(idle.length>maxIdlePlates){const [key,entry]=idle.shift();entry.material.map?.dispose();entry.material.dispose();plates.delete(key)}}
 function acquire(appearance){const style=appearance?.plateStyle||'private',plate=appearance?.plate||'MP 09 · SIM 0000',key=style+':'+plate;let entry=plates.get(key);if(!entry){let texture=null;try{const canvas=canvasFactory();canvas.width=256;canvas.height=64;const c=canvas.getContext('2d');if(!c)throw Error('No canvas');c.fillStyle=styleColors[style]||styleColors.private;c.fillRect(0,0,256,64);c.strokeStyle='#30352f';c.lineWidth=2;c.strokeRect(2,2,252,60);c.fillStyle=style==='electric'?'#f5f5ef':'#161a1a';c.textAlign='center';c.textBaseline='middle';c.font='bold 26px sans-serif';c.fillText(plate.replace(' · ',' '),128,34,236);texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;texture.magFilter=T.LinearFilter}catch{}const material=new T.MeshBasicMaterial({map:texture,color:texture?0xffffff:(style==='commercial'?0xe5bd38:style==='electric'?0x238a5c:0xf3f3e9)});entry={refs:0,last:0,material};plates.set(key,entry)}entry.refs++;entry.last=++clock;return {key,material:entry.material}}
 function attach(model,{definition,appearance,lod='near'}={}){if(disposed||!model||lod==='low'||lod==='far')return null;const p=model.userData?.footprint;if(!p||![p.w,p.h,p.d].every(n=>Number.isFinite(n)&&n>0))return null;const w=p.w,h=p.h,l=p.d,root=new T.Group();root.name='automotive-effects';root.userData.visualOnly=true;const holder=acquire(appearance),category=definition?.category||'car',bike=category==='bike',auto=category==='auto';
  const plateWidth=Math.min(w*.42,bike?.25:.36),plateHeight=Math.min(h*.07,.09),plateY=h*(bike?.30:.24);
  for(const sign of(bike?[-1]:[-1,1])){const m=new T.Mesh(plateGeo,holder.material);m.name='fictional-plate';m.position.set(0,plateY,sign*(l/2+.012));m.scale.set(plateWidth,plateHeight,1);m.rotation.y=sign===1?0:Math.PI;root.add(m)}
  const lamps=[];function add(key,x,y,z,ww,hh){const m=new T.Mesh(lampGeo,material(key,false));m.position.set(x,y,z);m.scale.set(ww,hh,.018);m.name='visual-'+key;m.userData.visualOnly=true;root.add(m);lamps.push({key,node:m})}
  const lx=w*(bike?0:.30),ly=h*(bike?.59:auto?.38:.39),lw=Math.min(.15,w*.12),lh=Math.min(.055,h*.04);for(const side of(bike?[1]:[-1,1])){add('head',side*lx,ly,l*.488,lw,lh);add('tail',side*lx,h*.35,-l*.49,lw,lh);add('brake',side*lx,h*.40,-l*.492,lw,lh*.75);if(!bike)add('reverse',side*w*.185,h*.31,-l*.493,lw*.65,lh*.55)}
  for(const [key,side]of[['left',1],['right',-1]]){const x=side*w*.41;add(key,x,ly+.02,l*.49,lw*.45,lh*.70);add(key,x,h*.37,-l*.49,lw*.45,lh*.70)}
  model.add(root);let lastSpeed=null,released=false;
  const handle={model,root,update(state){if(released)return;const s=vehicleLightState(state,lastSpeed);lastSpeed=s.speed;for(const lamp of lamps)lamp.node.material=material(lamp.key,s[lamp.key]);return s},release(){if(released)return;released=true;model.remove(root);const ent=plates.get(holder.key);if(ent){ent.refs=Math.max(0,ent.refs-1);ent.last=++clock};handles.delete(handle);prune()}};handles.add(handle);return handle;
 }
 function dispose(){if(disposed)return;disposed=true;for(const h of [...handles])h.release();for(const p of plates.values()){p.material.map?.dispose();p.material.dispose()}plates.clear();for(const m of materials.values())m.dispose();materials.clear();plateGeo.dispose();lampGeo.dispose()}
 return {attach,dispose,statistics:()=>({active:handles.size,plates:plates.size,materials:materials.size})};
}
/** Animate only verified pivots, keeping transforms visual and local. */
export function animateRegisteredVehicle(instance,{distance=0,steer=0}={}){if(!Number.isFinite(distance))return;const turn=Number.isFinite(steer)?Math.max(-.48,Math.min(.48,steer)):0;
 for(const s of instance?.steers||[]){const q=s.baseQuaternion.clone();q.set(0,Math.sin(turn/2),0,Math.cos(turn/2));s.node.quaternion.copy(s.baseQuaternion).multiply(q)}
 for(const w of instance?.wheels||[]){if(!w.node||!Number.isFinite(w.radius)||w.radius<=0)continue;w.spin=((w.spin||0)+distance/w.radius*(w.direction||1))%(Math.PI*2);
   if(w.baseQuaternion){const spin=w.baseQuaternion.clone().set(Math.sin(w.spin/2),0,0,Math.cos(w.spin/2));w.node.quaternion.copy(w.baseQuaternion);if(w.front&&!instance.steers?.length){const q=w.baseQuaternion.clone().set(0,Math.sin(turn/2),0,Math.cos(turn/2));w.node.quaternion.multiply(q)}w.node.quaternion.multiply(spin)}else{w.node.rotation.x=w.spin;if(w.front)w.node.rotation.y=(w.base?.y||0)+turn;}
 }}
