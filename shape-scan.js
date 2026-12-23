// Nearest template classifier for the lab's finite set of simulated meshes.
// No labels or filenames are read from the query. Translation and uniform scale
// cancel out. Occupancy histograms preserve the difference between poses.
import {Vector3} from 'three';
export function descriptor(root){
  root.updateWorldMatrix(true,true);
  const p=new Vector3(),points=[],lo=new Vector3(Infinity,Infinity,Infinity),hi=new Vector3(-Infinity,-Infinity,-Infinity);
  root.traverse(m=>{
    const a=m.geometry?.attributes?.position;
    if(!m.isMesh||!a)return;
    const step=Math.max(1,Math.ceil(a.count/1600));
    for(let i=0;i<a.count;i+=step){
      p.fromBufferAttribute(a,i).applyMatrix4(m.matrixWorld);
      lo.min(p);hi.max(p);points.push(p.x,p.y,p.z);
    }
  });
  const size=hi.sub(lo),scale=size.length();
  if(!Number.isFinite(scale)||scale<1e-6||points.length<9)return null;
  const vec=size.divideScalar(scale).toArray(),bins=new Array(24).fill(0);
  const origin=lo.toArray();
  for(let i=0;i<points.length;i++){
    const axis=i%3;
    const u=(points[i]-origin[axis])/scale/(vec[axis]||1);
    bins[axis*8+Math.min(7,Math.floor(8*u))]+=3/points.length;
  }
  return vec.concat(bins);
}
export function identify(query,templates){
  if(!query)return 'unknown';
  const ranks=templates.filter(t=>t[1]).map(([name,v])=>[name,Math.sqrt(v.reduce((a,x,i)=>a+(query[i]-x)**2,0))]).sort((a,b)=>a[1]-b[1]);
  return ranks.length&&ranks[0][1]<.2&&(!ranks[1]||ranks[1][1]-ranks[0][1]>.025)?ranks[0][0]:'unknown';
}
