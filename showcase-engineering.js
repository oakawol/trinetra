// Illustrative assembly spacing. Model geometry and mounting transforms are
// unchanged on disk; the authored shell and four wheel objects stay intact.
export function createShowcaseEngineering(THREE,{root,model,hardware,exterior,controls}){
  const entries=[],seen=new Set(),world=new THREE.Vector3();
  let disposed=false,amount=0,xray=true;
  root.updateMatrixWorld(true);
  function mountedAt(object){object.getWorldPosition(world);return root.worldToLocal(world);}
  function add(object,dx,dy,dz){
    if(!object?.parent||seen.has(object))return;
    seen.add(object);
    const rootSpace=new THREE.Vector3(dx,dy,dz);
    const localOrigin=object.parent.worldToLocal(root.localToWorld(new THREE.Vector3()));
    const localDelta=object.parent.worldToLocal(root.localToWorld(rootSpace)).sub(localOrigin);
    entries.push({object,base:object.position.clone(),delta:localDelta,
      matrix:object.matrixAutoUpdate?null:object.matrix.clone()});
  }
  const wheelRoots=[];
  model.traverse(object=>{
    if(/^body$/i.test(object.name))add(object,0,.35,0);
    if(/^wheel_(FL|FR|RL|RR)$/i.test(object.name)){
      const p=mountedAt(object);const side=Math.sign(p.x)||1;
      wheelRoots.push(object);add(object,side*.64,-.045,0);
    }
  });
  // Concept hardware translates in grouped mounting directions. Shift the
  // rotating LiDAR's mount once so its existing rotor animation still works.
  const offsets={
    lidar:()=>[0,.82,0],cameras:p=>[Math.sign(p.x)*.18,.33,Math.sign(p.z)*.46],
    radar:p=>[Math.sign(p.x)*.12,.18,Math.sign(p.z)*.42],
    ultrasonic:p=>[Math.sign(p.x)*.12,.18,Math.sign(p.z)*.50],
    gps:()=>[0,.56,-.18],compute:()=>[-.74,.44,-.08],battery:()=>[0,-.09,.58],
    steering:()=>[0,-.19,.43],brake:p=>[Math.sign(p.x)*.34,-.04,0],
    led:p=>[0,.21,Math.sign(p.z)*.38]
  };
  const position=(id,object)=>{const p=mountedAt(object);return offsets[id]?.(p)||[0,.35,0];};
  for(const [id,parts] of Object.entries(hardware?.partMeshes||{})){
    for(const object of parts){
      if(id==='lidar'&&hardware.lidarHead){
        let parent=object.parent;
        while(parent&&parent!==hardware.lidarHead)parent=parent.parent;
        if(parent){add(parent,...position(id,parent));continue;}
      }
      add(object,...position(id,object));
    }
    const anchor=hardware.anchors?.[id];if(anchor)add(anchor,...position(id,anchor));
  }
  if(exterior?.group)add(exterior.group,0,.35,0);
  function setAmount(value){
    if(disposed)return;
    const n=Number(value);amount=Number.isFinite(n)?Math.max(0,Math.min(1,n)):0;
    for(const {object,base,delta,matrix} of entries){
      if(!matrix){object.position.copy(base).addScaledVector(delta,amount);continue;}
      // The fitted valance has a manually authored matrix. Mutating its
      // position alone would leave it stationary when the main shell lifts.
      object.matrix.copy(matrix);
      const v=object.matrix.elements;v[12]+=delta.x*amount;v[13]+=delta.y*amount;v[14]+=delta.z*amount;
      object.matrixWorldNeedsUpdate=true;
    }
    controls.slider.value=String(Math.round(amount*100));controls.value.textContent=Math.round(amount*100)+'%';
    controls.reset.disabled=amount===0;
  }
  function setXray(enabled){
    if(disposed)return;
    xray=!!enabled;hardware?.setXrayEnabled?.(xray);
    controls.xray.setAttribute('aria-pressed',String(xray));
    controls.xray.textContent='Selective X-ray: '+(xray?'On':'Off');
  }
  const onInput=()=>setAmount(Number(controls.slider.value)/100);
  const onReset=()=>setAmount(0),onXray=()=>setXray(!xray);
  controls.slider.disabled=!entries.length;
  controls.xray.disabled=typeof hardware?.setXrayEnabled!=='function';
  controls.slider.addEventListener('input',onInput);controls.reset.addEventListener('click',onReset);controls.xray.addEventListener('click',onXray);
  setAmount(0);
  return {setAmount,setXray,getState:()=>({amount,xray,wheelCount:wheelRoots.length,movableCount:entries.length}),dispose(){
    if(disposed)return;setAmount(0);setXray(true);disposed=true;
    controls.slider.removeEventListener('input',onInput);controls.reset.removeEventListener('click',onReset);controls.xray.removeEventListener('click',onXray);
    controls.slider.disabled=true;controls.reset.disabled=true;controls.xray.disabled=true;entries.length=0;seen.clear();
  }};
}
