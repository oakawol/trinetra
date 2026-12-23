/** Deterministic off-road infill for the fictional city grid. These are
 * actual mapped building collision parcels, not real geographic addresses. */
const finite=Number.isFinite,clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
function pointEdge(p,a,b){const dx=b.x-a.x,dz=b.z-a.z,ss=dx*dx+dz*dz,t=ss?clamp(((p.x-a.x)*dx+(p.z-a.z)*dz)/ss,0,1):0;return Math.hypot(p.x-a.x-dx*t,p.z-a.z-dz*t);}
function rectDist(p,b){return Math.hypot(Math.max(0,Math.abs(p.x-b.x)-(b.halfW||0)),Math.max(0,Math.abs(p.z-b.z)-(b.halfD||0)));}
const overlap=(a,b,pad=2)=>Math.abs(a.x-b.x)<a.halfW+b.halfW+pad&&Math.abs(a.z-b.z)<a.halfD+b.halfD+pad;
export function planCityInfill(graph,buildings,{districtPlacements=[],districtGround=[],landscape=[],trees=[],max=24}={}){
 if(!Array.isArray(graph?.nodes)||!Array.isArray(graph?.edges)||!Array.isArray(buildings)||!buildings.every(b=>[b.x,b.z,b.halfW,b.halfD].every(finite)))return [];
 const circles=[...districtPlacements,...landscape,...trees].filter(p=>[p.x,p.z,p.radius].every(finite)),lots=districtGround.filter(p=>[p.x,p.z,p.width].every(finite)).map(p=>({...p,halfW:p.width/2,halfD:p.width/2})),result=[];
 const axis=k=>[...new Set(graph.nodes.map(n=>n[k]).filter(v=>Math.abs(v)<=320&&v%160===0))].sort((a,b)=>a-b),xs=axis('x'),zs=axis('z');
 function ok(p){const r=Math.hypot(p.halfW,p.halfD);if(Math.hypot(p.x,p.z)<44+r||graph.nodes.some(n=>Math.hypot(p.x-n.x,p.z-n.z)<19+r))return false;
  if(graph.edges.some(e=>{const a=graph.nodes[e.a],b=graph.nodes[e.b];return !a||!b||pointEdge(p,a,b)<e.halfWidth+3.5+r;}))return false;
  if([...buildings,...lots,...result].some(b=>overlap(p,b)))return false;
  return !circles.some(c=>rectDist(c,p)<c.radius+2);
 }
 // Fill side gaps between reserved courtyard landscape and original corner
 // parcels. Smaller 8–18m wide footprints keep the street setbacks honest.
 for(let pass=0;pass<2&&result.length<max;pass++)for(let i=0;i<xs.length-1&&result.length<max;i++)for(let j=0;j<zs.length-1&&result.length<max;j++){
  if(xs[i+1]-xs[i]!==160||zs[j+1]-zs[j]!==160)continue;
  const cx=(xs[i]+xs[i+1])/2,cz=(zs[j]+zs[j+1])/2;let found=false;
  for(let k=0;k<4&&!found;k++){const side=(i+j+pass+k)%4,theta=side*Math.PI/2,ux=Math.cos(theta),uz=Math.sin(theta),vx=-uz,vz=ux;
   for(const depth of [47,51,44,58,62]){if(found)break;for(const sideOffset of [22,-22,29,-29,14,-14,35,-35,0]){
    for(const size of [7.5,5.5,4]){const along=size+.5,thick=size;const p={x:cx+ux*depth+vx*sideOffset,z:cz+uz*depth+vz*sideOffset,halfW:Math.abs(ux)>.5?thick:along,halfD:Math.abs(uz)>.5?thick:along,height:7+(i*7+j*3+pass+k)%7,r:Math.max(along,thick),vx:0,vz:0,type:'building',infill:true};if(ok(p)){result.push(p);found=true;break;}}
    if(found)break;
   }}
  }
 }
 return result;
}
