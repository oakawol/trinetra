// Original low-resolution procedural environment reflection, not an HDRI
// photograph or calibrated lighting measurement. Uses the same authored sky
// palette as the actual fictional city lighting.
import {sampleIndoreLighting} from './indore-lighting.js';
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export function reflectionPixels(stage=0,width=256){
 width=clamp(Math.round(width)||256,64,512);const height=Math.floor(width/2),rgba=new Uint8Array(width*height*4),p=sampleIndoreLighting(stage),d=p.direction;
 for(let y=0;y<height;y++){const lat=((y+.5)/height-.5)*Math.PI,up=Math.sin(lat),rad=Math.cos(lat);for(let x=0;x<width;x++){const a=((x+.5)/width-.5)*2*Math.PI,xx=Math.cos(a)*rad,zz=Math.sin(a)*rad;const sky=Math.pow(Math.max(0,up),.52),ground=clamp(-up/.48,0,1),toward=Math.max(0,xx*d[0]+up*d[1]+zz*d[2]);const sun=Math.pow(toward,22)*p.glow+Math.pow(toward,1800)*p.disc;
 const i=(y*width+x)*4;for(let c=0;c<3;c++){const base=(p.horizon[c]*(1-sky)+p.zenith[c]*sky)*(1-ground)+p.nadir[c]*ground;rgba[i+c]=Math.round(clamp(base+sun*p.sunColor[c],0,1)*255);}rgba[i+3]=255;
 }}
 return {rgba,width,height,stage:p.dayMix};
}
export function createUrbanReflectionEnvironment(THREE,renderer,scene,{width=256}={}){
 const cache=new Map(),pmrem=new THREE.PMREMGenerator(renderer);let current=null,disposed=false;
 function update(dayMix=0){if(disposed)return null;const stage=dayMix<.25?0:dayMix<.75?.5:1;if(current===stage)return cache.get(stage);if(!cache.has(stage)){const p=reflectionPixels(stage,width),tex=new THREE.DataTexture(p.rgba,p.width,p.height,THREE.RGBAFormat);tex.colorSpace=THREE.NoColorSpace;tex.mapping=THREE.EquirectangularReflectionMapping;tex.minFilter=THREE.LinearFilter;tex.magFilter=THREE.LinearFilter;tex.needsUpdate=true;let target;try{target=pmrem.fromEquirectangular(tex);cache.set(stage,target);}finally{tex.dispose();}}const target=cache.get(stage);scene.environment=target.texture;current=stage;return target;}
 function dispose(){if(disposed)return;disposed=true;for(const target of cache.values())target.dispose();cache.clear();pmrem.dispose();}
 return{update,dispose,stats:()=>({cached:cache.size,stage:current,mapWidth:width,source:'original procedural LDR sky'})};
}
