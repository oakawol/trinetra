// A fictional, stationary classroom scene. No real perception or vehicle control.
export const OBSTACLE_TYPES = Object.freeze({
  cone: {label:'Traffic cone', file:'cone.glb', height:.65},
  auto: {label:'Auto-rickshaw', file:'traffic-tuk-tuk.runtime.glb', height:1.8},
  person: {label:'Pedestrian', file:'person.glb', height:1.75},
  injured: {label:'Injured person (NPC)', file:'person.glb', height:1.75},
  cow: {label:'Cow', file:'cow.glb', height:1.4},
  dog: {label:'Dog',file:'dog.glb',height:.73},
  car: {label:'Car',file:'car.glb',height:1.55},
  truck: {label:'Truck', file:'truck.glb', height:2.6},
});
export const FRONT_BUMPER = 2.3;
export const LIMIT=8;
export const MAX_RADIUS=35;
export const distanceFor=o=>Math.hypot(o.x,o.z);
export function polar(deg,r){const a=deg*Math.PI/180;return {x:-r*Math.sin(a),z:r*Math.cos(a)}}
export function bearing(o){return (Math.atan2(-o.x,o.z)*180/Math.PI+360)%360}
export function classification(o){return ['Front','Front right','Right','Rear right','Rear','Rear left','Left','Front left'][Math.round(bearing(o)/45)%8]}
const footprint={cone:[.3,.3],auto:[1,1.8],person:[.45,.45],injured:[1.1,1.1],cow:[1.35,1.35],dog:[.7,.7],car:[1.1,2.6],truck:[1.5,4.2],ego:[1.12,2.3]};
export function addObstacle(items,type,x,z,id){
 if(!Object.hasOwn(OBSTACLE_TYPES,type)||items.length>=LIMIT||items.some(o=>o.id===id)||!Number.isFinite(x+z)||Math.hypot(x,z)>MAX_RADIUS+1e-7)return items;
 const [w,h]=footprint[type];
 for(const o of [{type:'ego',x:0,z:0},...items]){
   const [a,b]=footprint[o.type];
   if(Math.abs(x-o.x)<w+a+.18&&Math.abs(z-o.z)<h+b+.18)return items;
 }
 return [...items,{type,id,x,z}];
}
export function obscured(o,items){
 return items.some(b=>{
   if(o===b||!['truck','auto','car'].includes(b.type)||distanceFor(b)>=distanceFor(o))return false;
   let near=0,far=1;
   for(const [i,k] of ['x','z'].entries()){
     const d=o[k],h=footprint[b.type][i];
     if(Math.abs(d)<1e-7){if(Math.abs(b[k])>h)return false;continue}
     const m=(b[k]-h)/d,n=(b[k]+h)/d;
     near=Math.max(near,Math.min(m,n));far=Math.min(far,Math.max(m,n));
   }
   return near<far;
 })
}
export function randomSeed(){return Math.floor(Math.random()*0xffffffff)>>>0;}
export function scenario(seed){
 let s=Number(seed)>>>0;const rng=()=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return s/4294967296};
 const types=Object.keys(OBSTACLE_TYPES), count=3+Math.floor(rng()*3);let result=[];
 const start=rng()*360;
 for(let i=0;i<count;i++){
   const p=polar(start+i*360/count,8+rng()*6);
   result=addObstacle(result,types[Math.floor(rng()*types.length)],p.x,p.z,i+1);
 }
 return result;
}
