// Physical signals for the fictional TRINETRA city, driven solely by its
// intersection controller. This module has no independent timing schedule.
const FINITE=Number.isFinite;
const SIGNALS=['red','amber','green'];
const ACTIVE={red:0xff323c,amber:0xffbd35,green:0x27e682};
const INACTIVE={red:0x49191d,amber:0x48351b,green:0x18432e};
const TEXT={red:'#ff626a',amber:'#ffca51',green:'#52ffa0',white:'#f5f8fb'};
const MAX_DISPLAY_CACHE=96;

// Never present an uncertain adaptive interval, an unknown red duration,
// or a rounded-up/clamped number as a committed countdown.
export function committedCountdown(phase){
 if(!phase||phase.estimate===true||['red','dont-walk','clearance'].includes(phase.phase)||!FINITE(phase.remaining)||phase.remaining<=0)return '';
 const n=Math.ceil(phase.remaining);
 return n<=99?String(n).padStart(2,'0'):'';
}

export function vehicleIndication(controller,nodeId,inEdge,enabled=true){
 const dark={phase:null,arrow:null,arrowPhase:null,countdown:''};
 if(!enabled||!controller?.phaseForApproach)return dark;
 const raw=controller.phaseForApproach(nodeId,inEdge);
 if(!raw||!SIGNALS.includes(raw.phase))return dark;
 const protectedMovement=raw.protectedMovement;
 // A general green must never be inferred for a protected-only movement.
 // The physical arrow panel names just the authorized turning movement.
 const junction=controller.registry?.find(j=>j.id===nodeId);
 const movement=protectedMovement&&junction?.movements?.find(m=>m.id===protectedMovement&&m.inEdge===inEdge&&['left','right','straight'].includes(m.turn));
 if(movement){
  const specific=controller.phaseForApproach(nodeId,inEdge,movement.outEdge);
  if(specific&&['green','amber'].includes(specific.phase)){
   return{phase:'red',arrow:movement.turn,arrowPhase:specific.phase,countdown:committedCountdown(specific)};
  }
 }
 return{...dark,phase:raw.phase,countdown:raw.phase==='red'?'':committedCountdown(raw)};
}

export function pedestrianIndication(controller,crossingId,enabled=true){
 if(!enabled||!controller?.pedestrianPermission)return{symbol:null,countdown:''};
 const p=controller.pedestrianPermission(crossingId);
 if(!p)return{symbol:null,countdown:''};
 // The controller's actual permission is stricter than its scheduled phase
 // when an occupant blocks the intersection. A clearance interval is a
 // red-hand "do not begin" indication, not another WALK permission.
 if(p.phase==='walk'&&p.allowed===true)return{symbol:'walk',countdown:committedCountdown(p)};
 if(p.phase==='clearance')return{symbol:'clearance',countdown:''};
 return{symbol:'wait',countdown:''};
}

function createCanvas(w,h){if(typeof document==='undefined')throw Error('A canvasFactory is required outside browsers');const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
function drawArrow(ctx,direction,color,x,y,size){
 const d=direction==='left'?-1:direction==='right'?1:0;
 ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=size*.15;ctx.lineJoin='round';ctx.lineCap='round';
 ctx.beginPath();
 if(d===0){ctx.moveTo(x,y+size*.43);ctx.lineTo(x,y-size*.38);}
 else{ctx.moveTo(x-d*size*.12,y+size*.43);ctx.lineTo(x-d*size*.12,y-size*.12);ctx.lineTo(x+d*size*.38,y-size*.12);}
 ctx.stroke();ctx.beginPath();
 if(d===0){ctx.moveTo(x,y-size*.55);ctx.lineTo(x-size*.29,y-size*.19);ctx.lineTo(x+size*.29,y-size*.19);}
 else{ctx.moveTo(x+d*size*.55,y-size*.12);ctx.lineTo(x+d*size*.18,y-size*.41);ctx.lineTo(x+d*size*.18,y+size*.17);}
 ctx.closePath();ctx.fill();
}
function drawPedestrian(ctx,symbol,color,x,y,size){
 ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=size*.12;ctx.lineCap='round';ctx.lineJoin='round';
 if(symbol==='walk'){
  ctx.beginPath();ctx.arc(x+size*.075,y-size*.39,size*.115,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.moveTo(x+size*.075,y-size*.21);ctx.lineTo(x-size*.03,y+size*.09);
  ctx.lineTo(x+size*.22,y+size*.46);ctx.moveTo(x-size*.03,y+size*.09);ctx.lineTo(x-size*.30,y+size*.37);
  ctx.moveTo(x+size*.02,y-size*.18);ctx.lineTo(x-size*.24,y-size*.06);ctx.lineTo(x-size*.38,y+size*.16);
  ctx.moveTo(x+size*.02,y-size*.18);ctx.lineTo(x+size*.29,y+size*.04);ctx.stroke();
 }else{
  // Open raised hand, rather than an ambiguous red walking silhouette.
  ctx.lineWidth=size*.12;ctx.beginPath();
  ctx.moveTo(x-size*.29,y+size*.04);ctx.lineTo(x-size*.39,y-size*.10);
  ctx.moveTo(x-size*.19,y+size*.07);ctx.lineTo(x-size*.19,y-size*.33);
  ctx.moveTo(x-size*.055,y+size*.02);ctx.lineTo(x-size*.055,y-size*.47);
  ctx.moveTo(x+size*.08,y+size*.02);ctx.lineTo(x+size*.08,y-size*.43);
  ctx.moveTo(x+size*.215,y+size*.06);ctx.lineTo(x+size*.215,y-size*.30);ctx.stroke();
  ctx.fillRect(x-size*.26,y-size*.03,size*.53,size*.36);ctx.fillRect(x-size*.13,y+size*.26,size*.28,size*.18);
 }
}
function drawDisplay(canvas,kind,view){
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('Signal display canvas has no 2D context');
 ctx.fillStyle='#090d12';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.textAlign='center';ctx.textBaseline='middle';
 if(kind==='vehicle'){
  if(view.arrow){
   const color=TEXT[view.arrowPhase]||TEXT.white,withTime=!!view.countdown;
   drawArrow(ctx,view.arrow,color,withTime?38:64,32,43);
   if(withTime){ctx.fillStyle=color;ctx.font='bold 36px monospace';ctx.fillText(view.countdown,91,34);}
  }else if(view.countdown){
   ctx.fillStyle=TEXT[view.phase]||TEXT.white;ctx.font='bold 46px monospace';ctx.fillText(view.countdown,64,34);
  }
 }else if(view.symbol){
  const color=view.symbol==='walk'?TEXT.green:TEXT.red;
  drawPedestrian(ctx,view.symbol,color,64,48,74);
  ctx.fillStyle=color;
  if(view.countdown){ctx.font='bold 30px monospace';ctx.fillText(view.countdown,64,104);}
  else{ctx.font='bold 20px sans-serif';ctx.fillText(view.symbol==='clearance'?'WAIT':view.symbol==='walk'?'WALK':'STOP',64,104);}
 }
}

/**
 * Build one static, reusable signal assembly. No PointLight/SpotLight,
 * per-frame geometry/material allocation, or external assets.
 */
export function createSignalInfrastructure(THREE,{registry=[],canvasFactory=createCanvas,drawStopLines=true}={}){
 if(!Array.isArray(registry))throw Error('Signal infrastructure requires controller registry');
 const group=new THREE.Group();group.name='Controller-bound physical traffic signals';
 const geometries=[],materials=[],cache=new Map(),panels=[],heads=[],pedestrians=[],stopLines=[];
 const pot=new THREE.Object3D();let createdTextures=0,disposed=false;
 const geom=g=>(geometries.push(g),g),mat=m=>(materials.push(m),m);
 const steel=mat(new THREE.MeshStandardMaterial({color:0x434a50,roughness:.72,metalness:.35}));
 const housing=mat(new THREE.MeshStandardMaterial({color:0x161a1f,roughness:.85,metalness:.12}));
 const visorMat=mat(new THREE.MeshStandardMaterial({color:0x101317,roughness:.9,side:THREE.DoubleSide}));
 const stopMat=mat(new THREE.MeshStandardMaterial({color:0xf4f3ea,roughness:.9}));
 const lensMat=mat(new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false}));
 const poleGeo=geom(new THREE.CylinderGeometry(.095,.115,1,8));
 const bracketGeo=geom(new THREE.BoxGeometry(1,.12,.15));
 const vehicleHousingGeo=geom(new THREE.BoxGeometry(.68,1.78,.48));
 const displayHousingGeo=geom(new THREE.BoxGeometry(.68,.36,.38));
 const pedHousingGeo=geom(new THREE.BoxGeometry(.52,.63,.30));
 const lensGeo=geom(new THREE.CircleGeometry(.205,16));
 const visorGeo=geom(new THREE.CylinderGeometry(.257,.257,.28,12,1,true,-Math.PI/2,Math.PI));
 visorGeo.rotateX(-Math.PI/2);
 const stopGeo=geom(new THREE.BoxGeometry(1,.018,.40));
 const plateGeo=geom(new THREE.PlaneGeometry(.59,.295));
 const pedPlateGeo=geom(new THREE.PlaneGeometry(.45,.55));
 const records={pole:[],bracket:[],vehicleHousing:[],displayHousing:[],pedHousing:[],lens:[],visor:[],stop:[]};
 function local(x,y,z,yaw,ox=0,oy=0,oz=0,sx=1,sy=1,sz=1){
  return{x:x+Math.cos(yaw)*ox+Math.sin(yaw)*oz,y:y+oy,z:z-Math.sin(yaw)*ox+Math.cos(yaw)*oz,yaw,sx,sy,sz};
 }
 function instanceBatch(name,geometry,material,list,dynamic=false){
  if(!list.length)return null;
  const mesh=new THREE.InstancedMesh(geometry,material,list.length);mesh.name=name;mesh.castShadow=false;mesh.receiveShadow=false;
  list.forEach((p,i)=>{
   pot.position.set(p.x,p.y,p.z);pot.rotation.set(0,p.yaw,0);pot.scale.set(p.sx,p.sy,p.sz);pot.updateMatrix();mesh.setMatrixAt(i,pot.matrix);
   if(dynamic)mesh.setColorAt(i,new THREE.Color(INACTIVE[p.lamp]));
  });
  mesh.instanceMatrix.needsUpdate=true;if(dynamic&&mesh.instanceColor){mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);mesh.instanceColor.needsUpdate=true;}
  mesh.computeBoundingSphere?.();group.add(mesh);return mesh;
 }
 function textureEntry(kind,view){
  const key=kind+':'+JSON.stringify(view);let entry=cache.get(key);
  if(entry){cache.delete(key);cache.set(key,entry);return entry;}
  const canvas=canvasFactory(128,kind==='vehicle'?64:128);canvas.width=128;canvas.height=kind==='vehicle'?64:128;
  drawDisplay(canvas,kind,view);
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace||tex.colorSpace;tex.generateMipmaps=false;
  tex.minFilter=THREE.LinearFilter;tex.magFilter=THREE.LinearFilter;
  const material=new THREE.MeshBasicMaterial({map:tex,side:THREE.FrontSide,toneMapped:false});
  createdTextures++;entry={key,texture:tex,material,refs:0};cache.set(key,entry);return entry;
 }
 function assignPanel(panel,kind,view){
  panel.mesh.visible=kind==='vehicle'?!!(view.arrow||view.countdown):!!view.symbol;
  const next=textureEntry(kind,view);if(panel.entry===next)return;
  if(panel.entry)panel.entry.refs--;next.refs++;panel.entry=next;panel.mesh.material=next.material;
 }
 function makePanel(kind,pose){
  const initial=kind==='vehicle'?{phase:null,arrow:null,arrowPhase:null,countdown:''}:{symbol:null,countdown:''};
  const entry=textureEntry(kind,initial);entry.refs++;
  const mesh=new THREE.Mesh(kind==='vehicle'?plateGeo:pedPlateGeo,entry.material);
  mesh.name=kind==='vehicle'?'Committed signal countdown / protected movement':'Pedestrian permission display';
  mesh.position.set(pose.x,pose.y,pose.z);mesh.rotation.y=pose.yaw;mesh.visible=false;group.add(mesh);
  const panel={mesh,entry};panels.push(panel);return panel;
 }
 for(const j of registry){
  if(!j.signal)continue;
  for(const approach of j.approaches||[]){
   const a=approach;if(![a.ux,a.uz,a.halfWidth,a.stopLine?.x,a.stopLine?.z].every(FINITE)||a.halfWidth<=0)continue;
   const yaw=Math.atan2(a.ux,a.uz);
   // Incoming traffic heads toward the node (-u); the visible lens normal
   // is +u, facing the actual road approach. The pole is on the incoming
   // left curb, with a small arm reaching toward the lane.
   const px=a.stopLine.x-a.uz*(a.halfWidth+1.05),pz=a.stopLine.z+a.ux*(a.halfWidth+1.05);
   records.pole.push(local(px,2.91,pz,yaw,0,0,0,1,5.82,1));
   records.bracket.push(local(px,5.17,pz,yaw,.47,0,0,1,1,1));
   records.vehicleHousing.push(local(px,5.08,pz,yaw,.85));
   records.displayHousing.push(local(px,3.98,pz,yaw,.85));
   const lensIndices=[];
   for(let i=0;i<SIGNALS.length;i++){
    const lamp=SIGNALS[i],y=5.60-i*.52;
    lensIndices.push(records.lens.length);
    records.lens.push({...local(px,y,pz,yaw,.85,0,.251),lamp});
    records.visor.push(local(px,y,pz,yaw,.85,0,.38));
   }
   const panel=makePanel('vehicle',local(px,3.98,pz,yaw,.85,0,.197));
   heads.push({nodeId:j.id,inEdge:a.edge,yaw,x:px,z:pz,face:{x:a.ux,z:a.uz},lensIndices,panel,indication:null});
   if(drawStopLines){
    const p=local(a.stopLine.x,.063,a.stopLine.z,yaw,-a.halfWidth/2,0,0,Math.max(.2,a.halfWidth-.18),1,1);
    records.stop.push(p);stopLines.push({nodeId:j.id,inEdge:a.edge,...p,width:p.sx});
   }
  }
  for(const c of j.crossings||[]){
   if(![c.x,c.z,c.ux,c.uz,c.walkHalf].every(FINITE)||c.walkHalf<=0)continue;
   for(const side of [-1,1]){
    // Far-side display faces a pedestrian across the crossing, not the
    // wrong sidewalk. A two-sided installation covers both directions.
    const px=c.x+c.ux*(c.walkHalf+.28)*side,pz=c.z+c.uz*(c.walkHalf+.28)*side;
    const yaw=Math.atan2(-c.ux*side,-c.uz*side);
    records.pole.push(local(px,1.48,pz,yaw,0,0,0,.72,2.96,.72));
    records.pedHousing.push(local(px,2.62,pz,yaw,0,0,.09));
    const panel=makePanel('pedestrian',local(px,2.62,pz,yaw,0,0,.246));
    pedestrians.push({nodeId:j.id,crossingId:c.id,side,x:px,z:pz,yaw,panel,indication:null});
   }
  }
 }
 instanceBatch('Signal poles · instanced',poleGeo,steel,records.pole);
 instanceBatch('Signal arm brackets · instanced',bracketGeo,steel,records.bracket);
 instanceBatch('Vehicle signal housings · instanced',vehicleHousingGeo,housing,records.vehicleHousing);
 instanceBatch('Countdown housings · instanced',displayHousingGeo,housing,records.displayHousing);
 instanceBatch('Pedestrian signal housings · instanced',pedHousingGeo,housing,records.pedHousing);
 instanceBatch('Signal lens visors · instanced',visorGeo,visorMat,records.visor);
 const lensMesh=instanceBatch('Signal lenses · controller colors',lensGeo,lensMat,records.lens,true);
 instanceBatch('Registry incoming stop lines · instanced',stopGeo,stopMat,records.stop);
 const color=new THREE.Color();
 function trimCache(){
  if(cache.size<=MAX_DISPLAY_CACHE)return;
  for(const [k,e] of cache){if(cache.size<=MAX_DISPLAY_CACHE)break;if(e.refs===0){e.material.dispose();e.texture.dispose();cache.delete(k);}}
 }
 function update(controller,{signalsOn=true}={}){
  if(disposed)return;
  let changed=false;
  for(const h of heads){
   const next=vehicleIndication(controller,h.nodeId,h.inEdge,signalsOn);
   if(!h.indication||h.indication.phase!==next.phase){
    h.lensIndices.forEach((idx,i)=>{color.set(next.phase===SIGNALS[i]?ACTIVE[SIGNALS[i]]:INACTIVE[SIGNALS[i]]);lensMesh.setColorAt(idx,color);});changed=true;
   }
   if(!h.indication||h.indication.phase!==next.phase||h.indication.arrow!==next.arrow||h.indication.arrowPhase!==next.arrowPhase||h.indication.countdown!==next.countdown)assignPanel(h.panel,'vehicle',next);
   h.indication=next;
  }
  if(changed&&lensMesh?.instanceColor)lensMesh.instanceColor.needsUpdate=true;
  for(const p of pedestrians){
   const next=pedestrianIndication(controller,p.crossingId,signalsOn);
   if(!p.indication||p.indication.symbol!==next.symbol||p.indication.countdown!==next.countdown)assignPanel(p.panel,'pedestrian',next);
   p.indication=next;
  }
  trimCache();
 }
 function dispose(){
  if(disposed)return;disposed=true;group.removeFromParent();group.clear();
  geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());
  for(const e of cache.values()){e.texture.dispose();e.material.dispose();}cache.clear();
 }
 return{group,update,heads,pedestrians,stopLines,lensMesh,dispose,getStats(){return{vehicleHeads:heads.length,pedestrianHeads:pedestrians.length,stopLines:stopLines.length,displayTextures:cache.size,createdTextures,staticBatches:group.children.filter(c=>c.isInstancedMesh).length};}};
}
