// Existing Quaternius rig; transform-only authored seating, not full-body motion capture.
const REQUIRED=['Hips','Body','Head','Chest',...['L','R'].flatMap(s=>['UpperLeg','LowerLeg','Foot','UpperArm','LowerArm','Wrist'].map(x=>x+s))];
const finiteVec=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
export function createSeatedOccupant(THREE,clone,asset,{seat,headroom,height=1.55,handTargets,footTargets,pose='driver',seed=0,lean=0,gripHands=false}={}){
 if(!asset?.scene||typeof clone!=='function'||!finiteVec(seat))return null;
 if(!Number.isFinite(height)||height<1.15||height>1.9)return null;
 const obj=clone(asset.scene),group=new THREE.Group();group.name='seated-rig-'+pose;group.add(obj);
 const b=Object.fromEntries(REQUIRED.map(n=>[n,obj.getObjectByName(n)]));if(REQUIRED.some(n=>!b[n]?.isBone))return null;
 const v=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z),world=o=>o.getWorldPosition(v());
 const idle=asset.animations?.find(a=>/idle/i.test(a.name));
 if(idle){const mixer=new THREE.AnimationMixer(obj);mixer.clipAction(idle).play();mixer.update(.1);mixer.stopAllAction();}
 obj.updateMatrixWorld(true);
 const standing=new THREE.Box3().setFromObject(obj,true),standingHeight=standing.max.y-standing.min.y;
 if(!Number.isFinite(standingHeight)||standingHeight<.6||standingHeight>4)return null;
 obj.scale.multiplyScalar(height/standingHeight);group.updateMatrixWorld(true);
 // Fit the hip/seat, not the standing feet; retain +Z-forward orientation.
 if(Number.isFinite(lean)&&lean!==0){const body=b.Body,q=body.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(v(1,0,0),clamp(lean,-.12,.28)));body.quaternion.copy(body.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));group.updateMatrixWorld(true);}
 const hip=world(b.Hips),pelvis=v(...seat).add(v(0,.08,0));obj.position.add(pelvis.sub(hip));group.updateMatrixWorld(true);
 const restLegs={},restArms={},feet={};
 for(const s of ['L','R']){
  const a=b['UpperLeg'+s],k=b['LowerLeg'+s],f=b['Foot'+s],u=b['UpperArm'+s],e=b['LowerArm'+s],w=b['Wrist'+s];
  restLegs[s]={upper:world(a).distanceTo(world(k)),lower:world(k).distanceTo(world(f))};
  restArms[s]={upper:world(u).distanceTo(world(e)),lower:world(e).distanceTo(world(w))};
  feet[s]=f.getWorldQuaternion(new THREE.Quaternion());
 }
 function aim(bone,childPoint,dir){
  group.updateMatrixWorld(true);
  const origin=world(bone),current=childPoint().sub(origin).normalize(),desired=dir.clone().normalize();
  if(!current.lengthSq()||!desired.lengthSq())return;
  const delta=new THREE.Quaternion().setFromUnitVectors(current,desired);
  const q=bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(delta);
  const parentQ=bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(parentQ.multiply(q));group.updateMatrixWorld(true);
 }
 const diagnostics={pose,anchorError:[],clampedAnchors:[],height,sourceRig:'person.glb'};
 function bend(upper,lower,end,measure,target,bendAxis,label){
  const origin=world(upper),delta=target.clone().sub(origin),raw=delta.length();
  const l1=measure.upper,l2=measure.lower,len=clamp(raw,Math.abs(l1-l2)+.006,l1+l2-.006),u=delta.normalize();
  if(!u.lengthSq())return;
  let pole=bendAxis.clone().addScaledVector(u,-bendAxis.dot(u));if(pole.lengthSq()<.01)pole=v(0,1,0).addScaledVector(u,-u.y);pole.normalize();
  const projection=(l1*l1+len*len-l2*l2)/(2*len),offset=Math.sqrt(Math.max(0,l1*l1-projection*projection));
  const joint=origin.clone().addScaledVector(u,projection).addScaledVector(pole,offset);
  const endpoint=origin.clone().addScaledVector(u,len);
  aim(upper,()=>world(lower),joint.clone().sub(origin));
  // Foot bone is independent of leg chain; +Y is rig's lower-leg longitudinal axis.
  const lowerDir=endpoint.clone().sub(world(lower));
  if(end.parent===lower)aim(lower,()=>world(end),lowerDir);
  else {
   aim(lower,()=>world(lower).add(v(0,1,0).applyQuaternion(lower.getWorldQuaternion(new THREE.Quaternion()))),lowerDir);
   end.position.copy(end.parent.worldToLocal(endpoint.clone()));group.updateMatrixWorld(true);
  }
  const error=world(end).distanceTo(target);
  diagnostics.anchorError.push({label,meters:error});if(raw!==len)diagnostics.clampedAnchors.push(label);
 }
 for(const s of ['L','R']){
  const sign=s==='L'?1:-1;
  const upper=b['UpperLeg'+s],lower=b['LowerLeg'+s],foot=b['Foot'+s];
  const leg=restLegs[s],p=world(upper);
  const legTarget=finiteVec(footTargets?.[s])?v(...footTargets[s]):p.clone().add(v(sign*(pose==='rider'?.105:.025),-leg.lower*.93,leg.upper*.95));
  bend(upper,lower,foot,leg,legTarget,v(sign*.2,-.04,1),'foot'+s);
  foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(feet[s]));group.updateMatrixWorld(true);
  const arm=restArms[s],u=b['UpperArm'+s],l=b['LowerArm'+s],w=b['Wrist'+s],sh=world(u),reach=arm.upper+arm.lower;
  const target=finiteVec(handTargets?.[s])?v(...handTargets[s]):sh.clone().add(v(sign*.035,-reach*(pose==='passenger'?.85:.52),reach*(pose==='passenger'?.2:.68)));
  const gripDir=v(-sign*.17,.14,1).normalize(),gripOffset=.080*height/1.65;
  const hand=gripHands&&finiteVec(handTargets?.[s])?target.clone().addScaledVector(gripDir,-gripOffset):target;
  bend(u,l,w,arm,hand,v(sign*.35,-1,-.25),'hand'+s);
  const middle=obj.getObjectByName('Middle2'+s);
  if(gripHands&&middle&&finiteVec(handTargets?.[s])){
   aim(w,()=>world(middle),gripDir);
   diagnostics.anchorError.push({label:'grip'+s,meters:world(w).addScaledVector(gripDir,gripOffset).distanceTo(target)});
  }
 }
 // Use posed true mesh bounds, not a standing mesh approximation.
 const bounds=new THREE.Box3().setFromObject(group,true);
 diagnostics.bounds={min:bounds.min.toArray(),max:bounds.max.toArray()};
 if(Number.isFinite(headroom)&&bounds.max.y>headroom+.015)return null;
 if(diagnostics.anchorError.some(a=>a.meters>.10))return null;
 const head=b.Head;if(lean){const worldQ=head.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(v(1,0,0),-clamp(lean,-.12,.28)*.8));head.quaternion.copy(head.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(worldQ));}const base=head.quaternion.clone(),p=(Number(seed)||0)*.131;
 const twist=v(0,1,0);const update=t=>{if(!Number.isFinite(t))return;head.quaternion.copy(base).multiply(new THREE.Quaternion().setFromAxisAngle(twist,.035*Math.sin(t*.7+p)));};
 group.userData.visualOnly=true;group.traverse(o=>{o.userData.visualOnly=true;if(o.isMesh){o.castShadow=false;o.receiveShadow=true}});
 return {group,update,diagnostics};
}
