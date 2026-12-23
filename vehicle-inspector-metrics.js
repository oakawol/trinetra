/** Counts actual geometry references and unique GPU resource objects. Hidden
 * meshes are omitted; shared meshes still contribute per draw-instance. */
export function inspectGeometry(root){
 const geometries=new Set(),materials=new Set(),textures=new Set();let meshes=0,triangles=0,vertices=0;
 if(!root?.traverse)return {meshes,triangles,vertices,geometries:0,materials:0,textures:0};
 root.traverse(node=>{
   if(!node.isMesh||!node.geometry)return;
   for(let p=node;p;p=p.parent){if(p.visible===false)return;if(p===root)break;}
   const g=node.geometry,p=g.attributes?.position;if(!p?.count)return;
   const count=Math.max(0,Math.floor(node.isInstancedMesh?(node.count||0):1));
   if(!count)return;
   meshes+=count;geometries.add(g);vertices+=p.count*count;
   const max=g.index?.count??p.count,first=Math.max(0,g.drawRange?.start||0),drawCount=g.drawRange?.count??Infinity;
   triangles+=Math.floor(Math.max(0,Math.min(max-first,drawCount))/3)*count;
   for(const m of (Array.isArray(node.material)?node.material:[node.material])){
     if(!m||m.visible===false)continue;materials.add(m);
     for(const value of Object.values(m)){if(value?.isTexture)textures.add(value);else if(Array.isArray(value))for(const t of value)if(t?.isTexture)textures.add(t);}
   }
 });
 return {meshes,triangles,vertices,geometries:geometries.size,materials:materials.size,textures:textures.size};
}
export function collisionDimensions(dim){
 if(!dim||![dim.r,dim.height,dim.len??0].every(Number.isFinite)||dim.r<=0||dim.height<=0||dim.len<0)return null;
 return {w:dim.r*2,h:dim.height,l:2*(dim.r+(dim.len||0))};
}
/** Capsule in the x/z plane matching Phase01's centered actor envelope. */
export function capsuleOutline(dim,segments=24){
 const shape=collisionDimensions(dim);if(!shape)return [];
 const r=dim.r,l=dim.len||0,n=Math.max(4,Math.floor(segments/2)),points=[];
 for(let i=0;i<=n;i++){const a=i*Math.PI/n;points.push({x:r*Math.cos(a),z:l+r*Math.sin(a)});}
 for(let i=0;i<=n;i++){const a=Math.PI+i*Math.PI/n;points.push({x:r*Math.cos(a),z:-l+r*Math.sin(a)});}
 return points;
}
