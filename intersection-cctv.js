/** Fixed virtual camera feeds from the existing fictional simulation scene.
 * No real surveillance, external stream, camera/device access, or new GL context.
 */
const finite=(...values)=>values.every(Number.isFinite);
const round=n=>Math.round(n*1000)/1000;
const linearToSRGB=new Uint8Array(256);
for(let i=0;i<256;i++){
  const v=i/255;linearToSRGB[i]=Math.round(255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055));
}

/**
 * Camera anchors are derived from signal nodes and actual incident road
 * envelopes. The virtual lens is placed above one corner of each junction,
 * not at a made-up geographic coordinate or a real CCTV installation.
 */
export function buildIntersectionCameras(graph,signals=[]){
  if(!Array.isArray(graph?.nodes)||!Array.isArray(graph?.edges)||!Array.isArray(signals))return [];
  const unique=new Set(),cameras=[];
  for(const signal of signals){
    if(signal?.id==null||!finite(signal.x,signal.z))continue;
    const id=String(signal.id);if(!id||unique.has(id))continue;
    const nodeIndex=graph.nodes.findIndex(n=>finite(n?.x,n?.z)&&Math.hypot(n.x-signal.x,n.z-signal.z)<.01);
    if(nodeIndex<0)continue;
    const node=graph.nodes[nodeIndex],incident=[];
    for(const [edgeIndex,edge] of graph.edges.entries()){
      if(!edge||!finite(edge.halfWidth)||edge.halfWidth<=0)continue;
      const otherIndex=edge.a===nodeIndex?edge.b:edge.b===nodeIndex?edge.a:null;
      const other=graph.nodes[otherIndex];
      if(!other||!finite(other.x,other.z))continue;
      const dx=other.x-node.x,dz=other.z-node.z,len=Math.hypot(dx,dz);if(len<5)continue;
      const horizontal=Math.abs(dx)>Math.abs(dz)*4,vertical=Math.abs(dz)>Math.abs(dx)*4;
      if(!horizontal&&!vertical)continue;
      incident.push({edgeIndex,edge,horizontal,vertical,dx,dz,len});
    }
    const h=incident.filter(a=>a.horizontal),v=incident.filter(a=>a.vertical);
    if(!h.length||!v.length)continue;
    // Use an existing east/west and north/south approach. The camera is
    // above the edge of a simulated intersection, avoiding building
    // centres on deeper corners and keeping all geometry render-only.
    const parity=cameras.length%2===0?1:-1;
    const xLeg=h.find(a=>Math.sign(a.dx)===parity)??h[0];
    const zLeg=v.find(a=>Math.sign(a.dz)===parity)??v[0];
    const hwZ=Math.max(...h.map(a=>a.edge.halfWidth)),hwX=Math.max(...v.map(a=>a.edge.halfWidth));
    const ox=Math.sign(xLeg.dx)*(hwX+2),oz=Math.sign(zLeg.dz)*Math.max(2.5,hwZ-2.3);
    const y=Math.max(11,Math.min(16,Math.hypot(hwX,hwZ)*.93));
    const districts=[...new Set(incident.map(a=>a.edge.district).filter(Boolean))];
    const label=districts.length?'Junction '+id+' · '+districts.join(' / '):'Junction '+id;
    const position=Object.freeze({x:round(node.x+ox),y:round(y),z:round(node.z+oz)});
    const focus=Object.freeze({x:node.x,y:.3,z:node.z});
    cameras.push(Object.freeze({id,signalId:signal.id,nodeId:node.id??nodeIndex,nodeIndex,label,
      x:node.x,z:node.z,position,focus,approaches:Object.freeze(incident.map(a=>a.edgeIndex)),fov:70}));
    unique.add(id);
  }
  return Object.freeze(cameras);
}

function feedConfig(quality){
  const low=quality==='low'||(typeof quality==='number'&&quality>=4);
  const balanced=quality==='balanced'||(typeof quality==='number'&&quality>=2);
  return low?{width:256,height:144,interval:333,fps:3}:balanced?{width:320,height:180,interval:250,fps:4}:{width:320,height:180,interval:200,fps:5};
}
function copyFeedPixels(src,dst,width,height){
  // WebGL readback is bottom-up, while canvas ImageData is top-down.
  // Non-XR Three r160 render targets are linear-sRGB; browser canvas data
  // is sRGB. Convert color channels only; no synthetic image or post overlays.
  const stride=width*4;
  for(let y=0;y<height;y++){
    const from=(height-1-y)*stride,to=y*stride;
    for(let i=0;i<stride;i+=4){
      dst[to+i]=linearToSRGB[src[from+i]];
      dst[to+i+1]=linearToSRGB[src[from+i+1]];
      dst[to+i+2]=linearToSRGB[src[from+i+2]];
      dst[to+i+3]=255;
    }
  }
}
/**
 * Uses one existing renderer and one selected offscreen WebGLRenderTarget.
 * Update is explicitly owned by simulation frame loop; no timer, RAF,
 * second renderer, stream, camera permissions, or persistent recording.
 */
export function createIntersectionCCTV(THREE,{renderer,scene,graph,signals,canvas,hideObjects=()=>[],onState}={}){
  const cameras=buildIntersectionCameras(graph,signals),byId=new Map(cameras.map(c=>[c.id,c]));
  let ctx=null;try{ctx=canvas?.getContext?.('2d',{alpha:false})??null}catch{ /* unavailable */ }
  const available=!!(THREE?.PerspectiveCamera&&THREE?.WebGLRenderTarget&&renderer?.setRenderTarget&&renderer?.getRenderTarget&&renderer?.render&&renderer?.readRenderTargetPixels&&scene&&ctx&&cameras.length);
  const camera=available?new THREE.PerspectiveCamera(70,16/9,.1,125):null;
  let selected=cameras[0]??null,active=false,disposed=false,target=null,bytes=null,image=null;
  let status=available?'closed':'unavailable',error=available?null:'Live virtual camera unavailable';
  let nextAt=-Infinity,lastFrameAt=null,frameCount=0,lastRenderMs=null,config=feedConfig('high'),frameReady=false;
  const clock=()=>typeof performance!=='undefined'?performance.now():Date.now();
  const state=()=>Object.freeze({available:available&&!disposed,active,selectedId:selected?.id??null,
    selected,status,error,frameReady,frameCount,lastFrameAt,lastRenderMs,width:target?.width??0,height:target?.height??0,
    fpsTarget:config.fps,virtual:true});
  function emit(){try{onState?.(state())}catch{/* UI callback cannot break renderer */}}
  function clearFeed(){
    frameReady=false;lastFrameAt=null;lastRenderMs=null;
    try{ctx?.clearRect(0,0,canvas.width,canvas.height)}catch{/* closed canvas */}
  }
  function freeTarget(){
    const old=target;target=null;bytes=null;image=null;
    try{old?.dispose()}catch{/* already-lost GL context */}
  }
  function configure(quality){
    const next=feedConfig(quality);
    if(target&&target.width===next.width&&target.height===next.height){config=next;return;}
    freeTarget();config=next;
    target=new THREE.WebGLRenderTarget(next.width,next.height,{depthBuffer:true,stencilBuffer:false,
      minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat,type:THREE.UnsignedByteType});
    target.texture.generateMipmaps=false;target.texture.name='Selected virtual intersection camera color';
    // Preserve default renderer viewport/scissor; target carries its own.
    target.viewport?.set(0,0,next.width,next.height);target.scissor?.set(0,0,next.width,next.height);target.scissorTest=false;
    bytes=new Uint8Array(next.width*next.height*4);
    canvas.width=next.width;canvas.height=next.height;
    image=ctx.createImageData(next.width,next.height);
    camera.aspect=next.width/next.height;camera.updateProjectionMatrix();
  }
  function setActive(value){
    if(!available||disposed)return false;
    const next=!!value;if(active===next)return true;active=next;
    clearFeed();nextAt=-Infinity;error=null;
    status=active?'waiting':'closed';if(!active)freeTarget();emit();return true;
  }
  function select(id){
    if(!available||disposed)return false;
    const next=byId.get(String(id));if(!next)return false;
    if(next===selected)return true;
    selected=next;clearFeed();nextAt=-Infinity;error=null;status=active?'waiting':'closed';emit();return true;
  }
  function unavailable(message){
    status='unavailable';error=message;clearFeed();freeTarget();emit();
  }
  function capture(){
    // No main viewport, scissor, pixel ratio or clear color mutation.
    // setRenderTarget restores the target's viewport/scissor and default
    // renderer's own values automatically, including cube face and mip.
    const prevTarget=renderer.getRenderTarget(),prevFace=renderer.getActiveCubeFace?.()??0,prevMip=renderer.getActiveMipmapLevel?.()??0;
    const autoClear=renderer.autoClear,clearColor=renderer.autoClearColor,clearDepth=renderer.autoClearDepth,clearStencil=renderer.autoClearStencil;
    const shadow=renderer.shadowMap,shadowAuto=shadow?.autoUpdate,shadowNeeds=shadow?.needsUpdate;
    const xr=renderer.xr,xrEnabled=xr?.enabled,objects=[];
    try{
      const hidden=typeof hideObjects==='function'?hideObjects(selected):hideObjects;
      for(const object of new Set(hidden||[])){
        if(!object||typeof object.visible!=='boolean')continue;
        objects.push([object,object.visible]);object.visible=false;
      }
      if(shadow){shadow.autoUpdate=false;shadow.needsUpdate=false;}
      if(xr)xr.enabled=false;
      renderer.autoClear=true;renderer.autoClearColor=true;renderer.autoClearDepth=true;renderer.autoClearStencil=false;
      renderer.setRenderTarget(target);renderer.render(scene,camera);
      // Three can report a failed readback without throwing. A sentinel
      // prevents the previous selected camera frame from being reused.
      bytes.fill(205);
      renderer.readRenderTargetPixels(target,0,0,target.width,target.height,bytes);
      if(renderer.getContext?.()?.isContextLost?.()||!bytes.some(v=>v!==205))
        throw Error('No current camera pixels');
      copyFeedPixels(bytes,image.data,target.width,target.height);
      ctx.putImageData(image,0,0);
    }finally{
      // Restore transient visibility/shadows even if context, renderer or
      // readback failed. Do not dispose any objects from the live scene.
      for(const [object,visible] of objects)object.visible=visible;
      if(shadow){shadow.autoUpdate=shadowAuto;shadow.needsUpdate=shadowNeeds;}
      if(xr)xr.enabled=xrEnabled;
      renderer.autoClear=autoClear;renderer.autoClearColor=clearColor;
      renderer.autoClearDepth=clearDepth;renderer.autoClearStencil=clearStencil;
      renderer.setRenderTarget(prevTarget,prevFace,prevMip);
    }
  }
  function update(now,{visible=true,quality='high'}={}){
    if(!available||disposed||!active||!selected||!Number.isFinite(now))return false;
    if(!visible){
      if(status!=='hidden'){status='hidden';error=null;clearFeed();freeTarget();nextAt=-Infinity;emit();}
      return false;
    }
    if(status==='unavailable')return false; // Explicit close/re-open or camera selection retries.
    if(now<nextAt)return false;
    const preferred=feedConfig(quality);
    nextAt=now+preferred.interval;
    if(renderer.getContext?.()?.isContextLost?.()){unavailable('Renderer context unavailable');return false;}
    try{
      configure(quality);
      camera.fov=selected.fov;camera.position.set(selected.position.x,selected.position.y,selected.position.z);
      camera.lookAt(selected.focus.x,selected.focus.y,selected.focus.z);camera.updateProjectionMatrix();
      const start=clock();capture();lastRenderMs=clock()-start;
      frameCount++;frameReady=true;lastFrameAt=now;status='live';error=null;emit();return true;
    }catch{
      unavailable('Live virtual render failed');return false;
    }
  }
  function dispose(){
    if(disposed)return;active=false;disposed=true;status='closed';clearFeed();freeTarget();emit();
  }
  return {cameras,select,setActive,update,getState:state,dispose};
}
