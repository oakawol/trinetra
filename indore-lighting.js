// Procedural original sky and lighting for a stylized fictional Indore scene.
// No external HDRI, bloom, shadow lights, downloaded textures or sensor changes.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
const stages=[
 {zenith:0x4d83b5,horizon:0xc8d1d4,nadir:0x9a9e91,sunColor:0xfff5df,hemiSky:0xd7e6f0,hemiGround:0x79766b,sun:2.25,hemi:.69,exposure:1.00,angle:42,azimuth:28,fogNear:245,fogFar:870,disc:.75,glow:.23,contact:.66},
 {zenith:0x455c83,horizon:0xd5ac91,nadir:0x8a746a,sunColor:0xffc38e,hemiSky:0xbcc8e2,hemiGround:0x796b61,sun:1.03,hemi:.55,exposure:1.01,angle:12,azimuth:28,fogNear:210,fogFar:710,disc:.78,glow:.24,contact:.57},
 {zenith:0x081321,horizon:0x263745,nadir:0x131a23,sunColor:0xc7dbff,hemiSky:0x9cb9d8,hemiGround:0x52565f,sun:.15,hemi:.28,exposure:.93,angle:34,azimuth:28,fogNear:120,fogFar:500,disc:.16,glow:.035,contact:.44}
];
const rgb=v=>[(v>>>16&255)/255,(v>>>8&255)/255,(v&255)/255];
const srgbToLinear=v=>v<.04045?v/12.92:((v+.055)/1.055)**2.4;
const colorPair=(a,b,t)=>rgb(a).map((x,i)=>lerp(srgbToLinear(x),srgbToLinear(rgb(b)[i]),t));
export function sampleIndoreLighting(dayMix=0,{fog=false,quality=0}={}){
 const mix=clamp(Number.isFinite(dayMix)?dayMix:0,0,1),q=clamp(Number.isFinite(quality)?Math.floor(quality):0,0,4);
 const stage=mix<.5?0:1,t=smooth(mix<.5?mix*2:mix*2-1),a=stages[stage],b=stages[stage+1];
 const state={dayMix:mix,quality:q,fog:!!fog};
 for(const k of ['zenith','horizon','nadir','sunColor','hemiSky','hemiGround'])state[k]=colorPair(a[k],b[k],t);
 for(const k of ['sun','hemi','exposure','angle','azimuth','fogNear','fogFar','disc','glow','contact'])state[k]=lerp(a[k],b[k],t);
 if(fog){state.fogNear=lerp(32,20,mix);state.fogFar=lerp(165,105,mix);state.disc*=.22;state.glow*=.50;}
 else {const visibleFar=[870,680,520,390,300][q];state.fogFar=Math.min(state.fogFar,visibleFar);state.fogNear=Math.min(state.fogNear,state.fogFar*.45);}
 const altitude=state.angle*Math.PI/180,azimuth=state.azimuth*Math.PI/180;
 state.direction=[Math.cos(altitude)*Math.sin(azimuth),Math.sin(altitude),Math.cos(altitude)*Math.cos(azimuth)];
 state.shadowSpan=[31,28,24,22,20][q];
 // Low quality still has the same color/visibility profile. The existing
 // renderer owns resolution and shadow-map size; the smaller span preserves
 // near-car texel density. A contact shade remains available without shadows.
 state.contact=clamp(state.contact+.035*q,0,.88);
 state.shadowRadius=q>=2?1:2;
 state.shadowEnabled=mix<.83&&q<4;
 return state;
}
const vertexShader=`
varying vec3 vDirection;
void main(){
 vDirection=position;
 // Camera-relative at any camera (including the short-range mirror camera).
 vec3 viewDirection=mat3(viewMatrix)*position;
 gl_Position=projectionMatrix*vec4(viewDirection,1.0);
 gl_Position.z=gl_Position.w*0.99999;
}`;
const fragmentShader=`
uniform vec3 uZenith,uHorizon,uNadir,uSunColor,uDirection;
uniform float uDisc,uGlow;
varying vec3 vDirection;
void main(){
 vec3 dir=normalize(vDirection);
 float up=pow(max(dir.y,0.0),.52);
 float down=smoothstep(0.0,.48,-dir.y);
 vec3 color=mix(mix(uHorizon,uZenith,up),uNadir,down);
 float toward=clamp(dot(dir,uDirection),0.0,1.0);
 // Small soft light disc with broad low-intensity forward scattering.
 float halo=pow(toward,22.0)*uGlow*max(0.0,1.0-down);
 float disk=smoothstep(.99968,.99992,toward)*uDisc;
 color+=uSunColor*(halo+disk);
 gl_FragColor=vec4(color,1.0);
 #include <colorspace_fragment>
}`;
export function createIndoreLighting(THREE,{scene,renderer,sun,hemi,contactShade}={}){
 if(!scene||!renderer||!sun||!hemi)throw new TypeError('Lighting needs scene, renderer, sun and hemisphere light');
 const colors={};
 for(const k of ['Zenith','Horizon','Nadir','SunColor'])colors['u'+k]={value:new THREE.Color()};
 const uniforms={...colors,uDirection:{value:new THREE.Vector3()},uDisc:{value:0},uGlow:{value:0}};
 // Three r160 applies material fog in output color space after tone mapping.
 // Keep sky un-tone-mapped so its horizon and actual fog display RGB match.
 const material=new THREE.ShaderMaterial({uniforms,vertexShader,fragmentShader,side:THREE.BackSide,depthWrite:false,depthTest:false,fog:false,toneMapped:false});
 // One 16x8 sphere, independent of main camera position; the projection
 // shader places it at the far plane, including mirror rendering.
 const sky=new THREE.Mesh(new THREE.SphereGeometry(1,24,12),material);
 sky.name='Indore procedural sky';sky.frustumCulled=false;sky.renderOrder=-10000;scene.add(sky);
 if(!scene.fog?.isFog)scene.fog=new THREE.Fog(0xc8d1d4,245,870);
 if(!scene.background?.isColor)scene.background=new THREE.Color();
 let cached=null,cacheKey='',lastSpan=-1,disposed=false;
 function update({camera,ego,dayMix=0,fog=false,quality=0}={}){
   if(disposed)return null;
   const mix=clamp(Number.isFinite(dayMix)?dayMix:0,0,1),q=clamp(Number.isFinite(quality)?Math.floor(quality):0,0,4);
   // Quantize only lighting values; no allocations for stable lighting frames.
   const visualMix=Math.round(mix*500)/500,key=visualMix+'|'+Boolean(fog)+'|'+q;
   if(key!==cacheKey){
     cached=sampleIndoreLighting(visualMix,{fog,quality:q});cacheKey=key;const p=cached;
     for(const [key,prop] of [['uZenith','zenith'],['uHorizon','horizon'],['uNadir','nadir'],['uSunColor','sunColor']])uniforms[key].value.setRGB(...p[prop]);
     uniforms.uDirection.value.set(...p.direction);uniforms.uDisc.value=p.disc;uniforms.uGlow.value=p.glow;
     scene.background.setRGB(...p.horizon);scene.fog.color.setRGB(...p.horizon);scene.fog.near=p.fogNear;scene.fog.far=p.fogFar;
     sun.color.setRGB(...p.sunColor);sun.intensity=p.sun;hemi.color.setRGB(...p.hemiSky);hemi.groundColor.setRGB(...p.hemiGround);hemi.intensity=p.hemi;
     renderer.toneMappingExposure=p.exposure;sun.castShadow=p.shadowEnabled;sun.shadow.radius=p.shadowRadius;
     if(contactShade?.material)contactShade.material.opacity=p.contact;
     if(lastSpan!==p.shadowSpan){const sc=sun.shadow.camera;sc.left=sc.bottom=-p.shadowSpan;sc.right=sc.top=p.shadowSpan;sc.near=.5;sc.far=110;sc.updateProjectionMatrix();lastSpan=p.shadowSpan;}
   }
   const x=Number.isFinite(ego?.x)?ego.x:camera?.position?.x||0,z=Number.isFinite(ego?.z)?ego.z:camera?.position?.z||0;
   const sx=Math.round(x/2)*2,sz=Math.round(z/2)*2,d=cached.direction;
   sun.target.position.set(sx,0,sz);sun.position.set(sx+d[0]*42,d[1]*42,sz+d[2]*42);
   return cached;
 }
 function dispose(){if(disposed)return;disposed=true;scene.remove(sky);sky.geometry.dispose();material.dispose();}
 return Object.freeze({sky,update,dispose,snapshot:()=>cached});
}
