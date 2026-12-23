/** Deterministic, locally generated PBR material inputs for the virtual cabin. */
const TAU=2*Math.PI;
function hash(x,y,s){
  let n=Math.imul(x+17,0x9e3779b1)^Math.imul(y+31,0x85ebca77)^s;
  n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}
const wrap=(x,f)=>(x%f+f)%f;
const mix=(a,b,t)=>a+(b-a)*t;
function noise(u,v,fx,fy,seed){
  const x=u*fx,y=v*fy,ix=Math.floor(x),iy=Math.floor(y),dx=x-ix,dy=y-iy;
  const sx=dx*dx*(3-2*dx),sy=dy*dy*(3-2*dy);
  const a=hash(wrap(ix,fx),wrap(iy,fy),seed), b=hash(wrap(ix+1,fx),wrap(iy,fy),seed);
  const c=hash(wrap(ix,fx),wrap(iy+1,fy),seed),d=hash(wrap(ix+1,fx),wrap(iy+1,fy),seed);
  return mix(mix(a,b,sx),mix(c,d,sx),sy);
}
function pebbles(u,v,n){
  const x=u*n,y=v*n,ix=Math.floor(x),iy=Math.floor(y);
  let a=3,b=4;
  for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
    const xx=ix+i,yy=iy+j,hx=wrap(xx,n),hy=wrap(yy,n);
    const d=(xx+.24+.54*hash(hx,hy,18)-x)**2+(yy+.24+.54*hash(hx,hy,37)-y)**2;
    if(d<a){b=a;a=d;}else if(d<b)b=d;
  }
  return Math.min(1,(b-a)*3);
}
const layouts=Object.freeze({walnut:128,leather:64,alcantara:64,carpet:64,alloy:64});
export function cabinMaterialTile(kind){
  if(!Object.hasOwn(layouts,kind))throw new Error('Unknown cabin material: '+kind);
  const size=layouts[kind], bump=new Uint8Array(size*size*4);
  const albedo=kind==='walnut'?new Uint8Array(bump.length):null;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,u=x/size,v=y/size,g=hash(x,y,1232)-.5;
    let h;
    if(kind==='walnut'){
      const warp=(noise(u,v,2,3,821)-.5)*1.35+(noise(u,v,4,7,263)-.5)*.34;
      const wood=noise(u,v+warp*.09,3,34,11);
      const ring=Math.sin(TAU*(v*9+warp))*.5+.5;
      const tight=Math.sin(TAU*(v*44+warp*2.7))*.5+.5;
      const strength=(wood-.5)*24+(ring-.5)*9+(tight-.5)*3+g*3;
      albedo[i]=96+strength;albedo[i+1]=65+strength*.80;albedo[i+2]=48+strength*.65;
      albedo[i+3]=255;h=131+(wood-.5)*31+(tight-.5)*13+g*6;
    }else if(kind==='leather'){
      h=117+pebbles(u,v,13)*42+(noise(u,v,22,22,611)-.5)*13+g*7;
    }else if(kind==='alcantara'){
      h=124+(noise(u,v,34,11,221)-.5)*25+(noise(u,v,7,7,994)-.5)*10+g*16;
    }else if(kind==='carpet'){
      const threads=noise(u,v,29,17,103)*.57+noise(u,v,17,29,710)*.43;
      h=117+threads*27+g*29;
    }else{
      h=138+(noise(u,v,3,35,87)-.5)*13+(noise(u,v,7,52,98)-.5)*16+g*4;
    }
    bump[i]=bump[i+1]=bump[i+2]=Math.round(h);bump[i+3]=255;
  }
  return {size,bump,albedo};
}
export function createCabinMaterials(THREE){
  const textures=[];
  const install=(pixels,size,rx,ry,srgb=false)=>{
    const t=new THREE.DataTexture(pixels,size,size,THREE.RGBAFormat);
    t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rx,ry);
    t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;
    t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;
    t.generateMipmaps=true;t.needsUpdate=true;textures.push(t);return t;
  };
  const grains={};
  let walnutAlbedo;
  for(const [kind,rx,ry] of [['walnut',1,1],['leather',3,3],['alcantara',4,4],['carpet',3,4],['alloy',2,4]]){
    const {size,bump,albedo}=cabinMaterialTile(kind);
    grains[kind]=install(bump,size,rx,ry);
    if(albedo)walnutAlbedo=install(albedo,size,rx,ry,true);
  }
  const presets={
    walnut:{color:0xece2d8,map:walnutAlbedo,roughness:.51,metalness:0,bumpMap:grains.walnut,bumpScale:.0013},
    leather:{color:0x3a3734,roughness:.75,metalness:0,bumpMap:grains.leather,bumpScale:.0010},
    alcantara:{color:0x292a2b,roughness:.98,metalness:0,bumpMap:grains.alcantara,bumpScale:.0008},
    carpet:{color:0x282623,roughness:.99,metalness:0,bumpMap:grains.carpet,bumpScale:.0015},
    alloy:{color:0xb7ad9e,roughness:.43,metalness:.75,bumpMap:grains.alloy,bumpScale:.00045},
    darkAlloy:{color:0x42454a,roughness:.49,metalness:.56,bumpMap:grains.alloy,bumpScale:.0004},
  };
  let disposed=false;
  return {presets,textures:Object.freeze(textures),dispose(){
    if(disposed)return;disposed=true;
    for(const t of textures)t.dispose();
  }};
}
