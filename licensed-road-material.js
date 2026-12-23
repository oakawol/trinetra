// Bundled verified Poly Haven CC0 material. Existing procedural road remains
// authoritative fallback on any missing image. No runtime external URL.
export async function loadLicensedAsphalt(THREE,{material,loader=new THREE.TextureLoader(),low=false,maxAniso=1,isActive=()=>true}={}){
 if(!material||typeof loader?.loadAsync!=='function')return{loaded:false,reason:'unavailable',dispose(){}};
 const suffix=low?'-256':'',names=['albedo','normal','roughness'],keys=['map','normalMap','roughnessMap'],textures=[];
 const results=await Promise.allSettled(names.map(async name=>{const t=await loader.loadAsync('./textures/phase07/asphalt03-'+name+suffix+'.jpg');textures.push(t);return t;}));
 if(results.some(r=>r.status!=='fulfilled')||!isActive()){for(const t of textures)t.dispose();return{loaded:false,reason:'local map unavailable or abandoned',dispose(){}};}
 const maps=results.map(r=>r.value),old=Object.fromEntries([...keys,'bumpMap','bumpScale','normalScale','roughness'].map(k=>[k,material[k]]));
 for(let i=0;i<maps.length;i++){const t=maps[i];t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(7.5/2,7.5/2);t.anisotropy=Math.min(8,Math.max(1,maxAniso));t.colorSpace=i===0?THREE.SRGBColorSpace:THREE.NoColorSpace;t.needsUpdate=true;material[keys[i]]=t;}
 material.bumpMap=null;material.normalScale=new THREE.Vector2(.68,.68);material.roughness=1;material.needsUpdate=true;
 let disposed=false;return{loaded:true,source:'Poly Haven Asphalt 03 · CC0',resolution:low?256:512,tileMeters:2,dispose(){if(disposed)return;disposed=true;Object.assign(material,old);material.needsUpdate=true;maps.forEach(t=>t.dispose());}};
}
