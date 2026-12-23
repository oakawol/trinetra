// Presentation only. Always keep the last pair of completed physics steps.
// Read heading along the shortest arc across the +/- pi boundary.
export const angleDelta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
export const damping=(rate,dt)=>-Math.expm1(-rate*Math.max(0,dt));
export function createPoseSampler(){
 const from={},out={};
 let ready=false;
 function capture(s){
   from.x=s.x;from.z=s.z;from.h=s.h;from.v=s.v;ready=true;
 }
 function sample(s,t,snap=false){
   if(!ready||snap||(from.x-s.x)**2+(from.z-s.z)**2>4)capture(s);
   const u=Math.min(1,Math.max(0,t));
   out.x=from.x+(s.x-from.x)*u;out.z=from.z+(s.z-from.z)*u;
   out.v=from.v+(s.v-from.v)*u;
   out.h=from.h+angleDelta(from.h,s.h)*u;
   return out;
 }
 return {capture,sample};
}
