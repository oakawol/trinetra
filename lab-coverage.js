// Black Room coverage uses simulated vehicle-relative bearings and planar ranges.
export const sensors=[
 {id:'lidar',name:'LiDAR',range:35,angle:Math.PI*2,axes:[0],opacity:.013},
 {id:'radar',name:'Radar',range:13,angle:1.25,axes:[0,Math.PI],opacity:.032},
 {id:'camera',name:'Camera',range:9,angle:.75,axes:[0],opacity:.065}
];
export function coverage(o,on,blocked=false){
 const d=Math.hypot(o.x,o.z),theta=Math.atan2(-o.x,o.z);
 const active=sensors.filter(s=>on[s.id]);
 const sources=active.filter(s=>d<=s.range+1e-7&&s.axes.some(axis=>Math.cos(theta-axis)>=Math.cos(s.angle/2)-1e-9));
 const mode=!active.length?'offline':!sources.length?'outside':blocked?'blocked':
   sources.some(s=>s.id!=='radar')?'identify':'range';
 return {mode,via:sources.map(s=>s.name).join(' + '),measured:sources.some(s=>s.id!=='camera')};
}
