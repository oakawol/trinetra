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
export function clampPoint(x,z){return {x:Math.max(-4,Math.min(4,Number.isFinite(x)?x:0)),z:Math.max(4,Math.min(15,Number.isFinite(z)?z:7))};}
export function distanceFor(o) { return Math.hypot(o.x,o.z-FRONT_BUMPER); }
export function classification(o){return distanceFor(o)<=4?'Near vehicle':'In test area';}
export function addObstacle(items,type,x,z,id){
 if(!OBSTACLE_TYPES[type]||items.length>=LIMIT||items.some(o=>o.id===id))return items;
 const point=clampPoint(x,z);if(items.some(o=>Math.hypot(point.x-o.x,point.z-o.z)<1.8))return items;
 return [...items,{type,id,...point}];
}
export function randomSeed(){return Math.floor(Math.random()*0xffffffff)>>>0;}
export function scenario(seed){
 let s=Number(seed)>>>0;const rng=()=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return s/4294967296};
 const slots=[[-3,5],[0,5],[3,5],[-3,9],[0,9],[3,9],[-3,13],[0,13],[3,13]];
 const types=Object.keys(OBSTACLE_TYPES), count=2+Math.floor(rng()*3);let result=[];
 for(let i=0;i<count;i++){const slot=slots.splice(Math.floor(rng()*slots.length),1)[0];result=addObstacle(result,types[Math.floor(rng()*types.length)],slot[0],slot[1],i+1);}
 return result;
}
