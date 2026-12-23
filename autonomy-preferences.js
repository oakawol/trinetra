// Fictional simulator-only driver preferences; never relax an existing cap,
// widen collision envelopes, or change emergency braking thresholds.
export const DRIVE_PREFERENCES=Object.freeze({
 comfort:Object.freeze({id:'comfort',label:'Comfort',speedScale:.9}),
 standard:Object.freeze({id:'standard',label:'Standard',speedScale:1}),
 eco:Object.freeze({id:'eco',label:'Eco',speedScale:.8}),
 cautious:Object.freeze({id:'cautious',label:'Cautious',speedScale:.7})
});
export const getDrivePreference=id=>DRIVE_PREFERENCES[typeof id==='string'?id.toLowerCase():id?.id]||DRIVE_PREFERENCES.standard;
export function applyComfortTarget(target,profile='standard',{limit=Infinity}={}){
 if(!Number.isFinite(target)||target<=0)return 0;
 const cap=Number.isFinite(limit)?Math.max(0,limit):Infinity;
 return Math.min(target,cap,target*getDrivePreference(profile).speedScale);
}
export function createComfortMetrics(){
 let duration=0,distance=0,targetError=0,targetDuration=0,maxAccel=0,maxJerk=0,maxSteerRate=0,accelSq=0,accelDuration=0,jerkDuration=0,jerkSq=0,steerSamples=0,lastSpeed=null,lastAccel=null,lastSteer=null;
 function reset(){duration=distance=targetError=targetDuration=maxAccel=maxJerk=maxSteerRate=accelSq=accelDuration=jerkDuration=jerkSq=steerSamples=0;lastSpeed=lastAccel=lastSteer=null;}
 function sample({speed,targetSpeed,dt,acceleration,steer}={}){
   if(!Number.isFinite(speed)||!Number.isFinite(dt)||dt<=0||dt>.5){lastSpeed=lastAccel=lastSteer=null;return false;}
   speed=Math.abs(speed);duration+=dt;
   distance+=(lastSpeed===null?speed:(lastSpeed+speed)/2)*dt;
   if(Number.isFinite(targetSpeed)&&targetSpeed>=0){targetError+=Math.abs(speed-targetSpeed)*dt;targetDuration+=dt;}
   const a=Number.isFinite(acceleration)?acceleration:lastSpeed===null?null:(speed-lastSpeed)/dt;
   if(a!==null){maxAccel=Math.max(maxAccel,Math.abs(a));accelDuration+=dt;accelSq+=a*a*dt;if(lastAccel!==null){const j=(a-lastAccel)/dt;maxJerk=Math.max(maxJerk,Math.abs(j));jerkSq+=j*j*dt;jerkDuration+=dt;}}
   if(Number.isFinite(steer)&&lastSteer!==null){maxSteerRate=Math.max(maxSteerRate,Math.abs(steer-lastSteer)/dt);steerSamples++;}
   lastSpeed=speed;lastAccel=a;lastSteer=Number.isFinite(steer)?steer:null;return true;
 }
 const snapshot=()=>Object.freeze({elapsedSeconds:duration,estimatedDistanceM:distance,meanSpeedMps:duration?distance/duration:null,meanAbsoluteTargetErrorMps:targetDuration?targetError/targetDuration:null,maxAbsAccelerationMps2:accelDuration?maxAccel:null,rmsAccelerationMps2:accelDuration?Math.sqrt(accelSq/accelDuration):null,maxAbsJerkMps3:jerkDuration?maxJerk:null,rmsJerkMps3:jerkDuration?Math.sqrt(jerkSq/jerkDuration):null,maxSteerRatePerSecond:steerSamples?maxSteerRate:null});
 return Object.freeze({sample,snapshot,reset});
}
