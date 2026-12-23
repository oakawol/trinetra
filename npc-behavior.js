// Phase03 foundation, deliberately independent of Three/DOM/ego controller.
// All distances use metres, speed m/s, acceleration m/s², jerk m/s³.
// Tunables are fictional simulation parameters, not measured traffic statistics.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const finite=Number.isFinite;
const value=(v,d)=>finite(v)?v:d;
const nonneg=(v,d=0)=>Math.max(0,value(v,d));
const angleDiff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
export const NPC_BEHAVIOR_LIMITS=Object.freeze({observationCapacity:32,historyCapacity:16,observationInterval:.10,memoryTtl:2.5,occlusionGrace:.45,perceptionRange:48,maxDt:.25});
const archetypes={
 calm:[.19,.81,.84,.12],normal:[.42,.58,.59,.43],commuter:[.53,.70,.88,.58],
 impatient:[.77,.23,.46,.71],aggressive:[.90,.17,.64,.84],beginner:[.31,.66,.29,.29],conservative:[.12,.87,.63,.14],
 taxi:[.62,.50,.86,.67],auto:[.55,.52,.73,.58],delivery:[.68,.43,.72,.69],bus:[.27,.76,.89,.31],truck:[.35,.75,.84,.35],emergency:[.63,.64,.94,.64]
};
export const DRIVER_ARCHETYPES=Object.freeze(Object.keys(archetypes));
const vehicleProfiles={
 motorcycle:[16,2.8,2.8,6.5,3.4,6.2,1.4],scooter:[12,1.8,2.4,5.2,2.6,5.2,1.9],bicycle:[5.0,1.1,1.7,3.2,1.5,2.5,2.1],
 hatchback:[15,2.0,2.7,6.4,3.0,5.0,1.7],sedan:[17,2.0,2.6,6.5,2.8,5.1,1.8],suv:[15,1.8,2.5,5.8,2.6,4.5,2.0],
 auto:[10,1.4,2.2,4.8,2.2,4.1,1.7],'e-rickshaw':[8,1.15,1.8,3.8,1.8,3.8,2.0],van:[12,1.4,2.1,4.9,2.0,3.7,2.2],
 bus:[11,.85,1.5,3.9,1.6,3.2,2.9],'mini-bus':[11,1.1,1.7,4.3,1.8,3.5,2.6],truck:[11,.75,1.4,3.8,1.4,3.0,3.2],
 ambulance:[15,1.8,2.5,5.7,2.7,4.7,2.0],police:[16,2.1,2.7,6.0,2.9,5.0,1.8]
};
const typeDefault={bike:'motorcycle',car:'hatchback',auto:'auto',truck:'truck'};
function hash32(x){let h=2166136261;for(const c of String(x)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
export function driverSeed(seed,id){return hash32(String(seed)+'|'+String(id));}
export function driverRandom(seed,id){let s=driverSeed(seed,id);return()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
const jitter=(rng,scale=.09)=>(rng()+rng()-1)*scale;
const unit=v=>clamp(v,0,1);
function chooseArchetype(variant,rng){
 const specific=variant==='ambulance'||variant==='police'?'emergency':variant==='truck'?'truck':variant==='bus'||variant==='mini-bus'?'bus':variant==='auto'||variant==='e-rickshaw'?'auto':variant==='van'?'delivery':null;
 if(specific&&rng()<.78)return specific;
 const choices=['calm','normal','normal','normal','commuter','commuter','impatient','aggressive','beginner','conservative','taxi'];
 return choices[Math.floor(rng()*choices.length)];
}
export function createDriverProfile({seed=42,id='npc',variant,type,archetype}={}){
 variant=vehicleProfiles[variant]?variant:(typeDefault[type]||'hatchback');const rng=driverRandom(seed,id);
 archetype=Object.hasOwn(archetypes,archetype)?archetype:chooseArchetype(variant,rng);
 const base=archetypes[archetype],aggression=unit(base[0]+jitter(rng)),patienceTrait=unit(base[1]+jitter(rng)),experience=unit(base[2]+jitter(rng)),overtakingPreference=unit(base[3]+jitter(rng));
 const riskTolerance=unit(.1+.72*aggression+.12*(1-experience)+jitter(rng,.055)),courtesy=unit(.2+.58*patienceTrait+.2*experience-.20*aggression+jitter(rng,.05));
 const laneDiscipline=unit(.46+.45*experience+.22*patienceTrait-.25*riskTolerance+jitter(rng)),ruleCompliance=unit(.63+.3*experience+.14*patienceTrait-.35*riskTolerance+jitter(rng,.05));
 const hazardAwareness=unit(.32+.64*experience-.10*aggression+jitter(rng,.05));
 const [maxSpeed,maxAcceleration,comfortBrake,maxBrake,maxJerk,lateralAccel,minPhysicalGap]=vehicleProfiles[variant];
 const physical=Object.freeze({maxSpeed,maxAcceleration,comfortBrake,maxBrake,maxJerk,maxLateralAcceleration:lateralAccel,minGap:minPhysicalGap});
 const desired=clamp(maxSpeed*(.53+.38*aggression+.10*experience),1,maxSpeed);
 const accel=maxAcceleration*(.48+.42*aggression+.06*experience);
 const brake=Math.min(comfortBrake,comfortBrake*(.65+.28*aggression+.06*experience));
 const headway=clamp(.85+1.18*patienceTrait+.37*(1-experience)-.26*aggression,1.0,2.8);
 const minGap=Math.max(minPhysicalGap,minPhysicalGap+.7*patienceTrait+.45*(1-experience)-.22*aggression);
 const reactionTime=clamp(.42+.48*(1-experience)+.21*patienceTrait+.12*aggression+jitter(rng,.08),.35,1.4);
 return Object.freeze({archetype,variant,physical,experience,aggression,patienceTrait,courtesy,riskTolerance,ruleCompliance,
  desired,accel,brake,headway,minGap,reactionTime,patience:2+7*patienceTrait,overtakingPreference,laneDiscipline,
  indicatorUsage:unit(.38+.54*ruleCompliance+.12*courtesy+jitter(rng,.04)),hornUsage:unit(.12+.60*aggression-.20*courtesy+jitter(rng,.08)),
  gapAcceptance:1.1+.9*patienceTrait+.45*(1-experience),hazardAwareness,riskDraw:rng(),
  laneCooldown:2.5+3.5*patienceTrait+1.5*(1-experience),jerk:Math.min(maxJerk,1.5+1.8*aggression) });
}
function point(o){return !!o&&finite(o.x)&&finite(o.z);}
function speedOf(o){if(finite(o.speed))return Math.max(0,o.speed);return Math.max(0,Math.hypot(value(o.vx,0),value(o.vz,0)));}
function extent(o,relativeHeading){return Math.max(.1,value(o.r,.5))+Math.abs(Math.cos(relativeHeading))*nonneg(o.len);}
const widthExtent=(o,relativeHeading)=>Math.max(.1,value(o.r,.5))+Math.abs(Math.sin(relativeHeading))*nonneg(o.len);
const vru=o=>['person','cow','dog','pedestrian'].includes(o.type);
const vehicle=o=>['bike','car','auto','truck'].includes(o.type);
function relative(self,o){
 const h=value(self.h,0),dh=angleDiff(value(o.h,h),h),s=Math.sin(h),c=Math.cos(h),dx=o.x-self.x,dz=o.z-self.z,
 forward=dx*s+dz*c,lateral=dx*c-dz*s,ownFront=nonneg(self.len)+Math.max(.1,value(self.r,.5)),otherFront=extent(o,dh),otherSide=widthExtent(o,dh),ownSide=Math.max(.1,value(self.r,.5));
 const velocity=finite(o.vx)&&finite(o.vz)?o.vx*s+o.vz*c:Math.cos(dh)*speedOf(o),closing=speedOf(self)-velocity,gap=forward-ownFront-otherFront,sideGap=Math.abs(lateral)-ownSide-otherSide;
 return{id:String(o.id??''),type:o.type||'obstacle',forward,lateral,gap,rearGap:-forward-ownFront-otherFront,sideGap,headingDiff:dh,speed:velocity,closing,ttc:closing>.02&&gap>=0?gap/closing:gap<0?0:Infinity,distance:Math.hypot(dx,dz),x:o.x,z:o.z,h:value(o.h,h),r:value(o.r,.5),len:nonneg(o.len),rawSpeed:speedOf(o)};
}
// Pure local perception. Caller supplies a spatial-query result, not the global actor list.
export function perceiveNpc(self,neighbors,{range=NPC_BEHAVIOR_LIMITS.perceptionRange,maxObservations=NPC_BEHAVIOR_LIMITS.observationCapacity}={}){
 if(!point(self))return{lead:null,rear:null,observations:[],adjacent:[],oncoming:[],crossings:[],nearestHazard:null,candidates:0};
 let lead=null,rear=null,hazard=null,candidates=0;const observations=[],adjacent=[],oncoming=[],crossings=[],seen=new Set();
 for(const o of neighbors||[]){if(o===self||!point(o)||o.id==null||String(o.id)===String(self.id)||seen.has(String(o.id)))continue;seen.add(String(o.id));candidates++;const r=relative(self,o);if(r.distance>range+nonneg(o.r)+nonneg(o.len))continue;
  const sameDirected=o.track&&self.track&&o.phase==='road'&&self.phase==='road'?(o.edge===self.edge&&o.dir===self.dir):Math.abs(r.headingDiff)<Math.PI/3||r.rawSpeed<.08;
  const sameCorridor=r.sideGap<=.35;
  if(sameCorridor&&sameDirected&&r.forward>0&&(!lead||r.gap<lead.gap))lead=r;
  if(sameCorridor&&sameDirected&&r.forward<0&&(!rear||r.rearGap<rear.rearGap))rear=r;
  if(vehicle(o)&&Math.abs(r.headingDiff)>Math.PI*.68)oncoming.push(r);
  else if(!sameCorridor&&Math.abs(r.headingDiff)<Math.PI/3)adjacent.push(r);
  // Crossing/near-side threats are not longitudinal traffic leads. A projected
  // crossing of the corridor during a finite two-second window is a hazard.
  const lateralV=finite(o.vx)&&finite(o.vz)?o.vx*Math.cos(value(self.h,0))-o.vz*Math.sin(value(self.h,0)):0;
  const enterT=Math.abs(lateralV)>.04?-r.lateral/lateralV:Infinity;
  const crossConflict=enterT>=0&&enterT<=2.0&&r.forward>=0&&r.forward<speedOf(self)*2.0+nonneg(self.len)+nonneg(self.r)+3;
  if((vru(o)||!sameDirected)&&(sameCorridor&&r.forward>0||crossConflict)){crossings.push(r);if(!hazard||r.distance<hazard.distance)hazard=r;}
  observations.push(r);
 }
 observations.sort((a,b)=>a.distance-b.distance||a.id.localeCompare(b.id));return{lead,rear,observations:observations.slice(0,maxObservations),adjacent,oncoming,crossings,nearestHazard:hazard,candidates};
}
export function createDriverMemory(profile){
 return {reactionTime:profile.reactionTime,observations:new Map(),leadHistory:[],lastLeadId:null,timeWaiting:0,lastLaneChangeAt:-Infinity,lastOvertakeAt:-Infinity,lastHornAt:-Infinity,lastFailedManeuverAt:-Infinity,routeIntent:null,passedIds:[],lastObservationAt:-Infinity,lastUpdatedAt:null};
}
function copyObservation(o){return o?{...o}:null;}
function boundedHistoryPush(history,entry,cap=NPC_BEHAVIOR_LIMITS.historyCapacity){history.push(entry);if(history.length>cap)history.splice(0,history.length-cap);}
export function observeDriver(memory,perception,now,{speed=0,routeIntent=null}={}){
 if(!finite(now))return memory;
 if(memory.lastUpdatedAt!==null&&now<memory.lastUpdatedAt){memory.observations.clear();memory.leadHistory.length=0;memory.lastObservationAt=-Infinity;memory.timeWaiting=0;memory.lastLeadId=null;memory.passedIds.length=0;}
 const dt=memory.lastUpdatedAt===null?0:clamp(now-memory.lastUpdatedAt,0,.25);memory.lastUpdatedAt=now;
 memory.timeWaiting=speed<.12?memory.timeWaiting+dt:0;memory.routeIntent=routeIntent;
 for(const [id,item] of memory.observations)if(now-item.lastSeen>NPC_BEHAVIOR_LIMITS.memoryTtl)memory.observations.delete(id);
 if(now-memory.lastObservationAt+1e-9<NPC_BEHAVIOR_LIMITS.observationInterval)return memory;
 memory.lastObservationAt=now;
 // Current lead is always prioritized even if farther than 32 nearest entries.
 const list=[...(perception?.lead?[perception.lead]:[]),...(perception?.observations||[])],seen=new Set();
 for(const o of list){if(seen.has(o.id))continue;seen.add(o.id);let old=memory.observations.get(o.id);if(!old){old={lastSeen:now,history:[]};memory.observations.set(o.id,old);}
  const prev=old.history.at(-1)?.observation;if(prev&&prev.forward>=0&&o.forward<0){boundedHistoryPush(memory.passedIds,o.id,16);memory.lastOvertakeAt=now;}
  old.lastSeen=now;boundedHistoryPush(old.history,{time:now,observation:copyObservation(o)});
 }
 while(memory.observations.size>NPC_BEHAVIOR_LIMITS.observationCapacity){let oldest=null;for(const [id,item] of memory.observations)if(id!==perception?.lead?.id&&(!oldest||item.lastSeen<oldest[1].lastSeen))oldest=[id,item];if(!oldest)break;memory.observations.delete(oldest[0]);}
 let lead=perception?.lead||null;
 if(!lead&&memory.lastLeadId!==null){const prior=memory.observations.get(memory.lastLeadId);if(prior&&now-prior.lastSeen<=NPC_BEHAVIOR_LIMITS.occlusionGrace){const old=prior.history.at(-1)?.observation;if(old)lead={...old,gap:old.gap-Math.max(0,old.closing)*(now-prior.lastSeen),occluded:true};}}
 memory.lastLeadId=lead?.id??null;boundedHistoryPush(memory.leadHistory,{time:now,lead:copyObservation(lead)});
 return memory;
}
// Read a temporally delayed lead observation, extrapolate only conservatively
// for closing speed. Missing brief observations retain historical samples;
// current geometry is always separately enforced by the safety layer.
export function reactionLead(memory,now){
 if(!finite(now)||!memory.leadHistory.length)return null;
 const cutoff=now-memory.reactionTime;let sample=null;
 for(let i=memory.leadHistory.length-1;i>=0;i--)if(memory.leadHistory[i].time<=cutoff+1e-9){sample=memory.leadHistory[i];break;}
 if(!sample||now-sample.time>NPC_BEHAVIOR_LIMITS.memoryTtl)return null;
 const lead=sample.lead;if(!lead)return null;
 const elapsed=clamp(now-sample.time,0,NPC_BEHAVIOR_LIMITS.memoryTtl);
 return {...lead,gap:lead.gap-Math.max(0,lead.closing)*elapsed,observedAt:sample.time};
}
export function noteDriverEvent(memory,event,now,details=null){
 if(!finite(now))return;
 if(event==='lane-change')memory.lastLaneChangeAt=now;
 else if(event==='horn')memory.lastHornAt=now;
 else if(event==='overtake')memory.lastOvertakeAt=now;
 else if(event==='maneuver-failed')memory.lastFailedManeuverAt=now;
 else if(event==='route-intent')memory.routeIntent=details;
}
export function idmAcceleration(driver,{speed,desiredSpeed,lead=null}={}){
 const v=nonneg(speed),limit=clamp(nonneg(desiredSpeed,driver.desired),.1,driver.physical.maxSpeed),a=driver.accel,b=driver.brake;
 let result=a*(1-(v/limit)**4),desiredGap=driver.minGap+v*driver.headway;
 if(lead&&finite(lead.gap)){const dv=v-value(lead.speed,0);desiredGap=driver.minGap+Math.max(0,v*driver.headway+v*dv/(2*Math.sqrt(a*b)));const ratio=desiredGap/Math.max(.05,lead.gap);result-=a*ratio*ratio;}
 return{acceleration:clamp(result,-driver.physical.maxBrake,a),desiredGap};
}
export function createBehaviorState(){return {acceleration:0,reason:'cruise',laneStage:'idle',laneUntil:0};}
export function createBehaviorMetrics(){return {ticks:0,accelerationSamples:0,absJerkSum:0,maxNormalJerk:0,emergencyCount:0,travelVetoCount:0,stopSamples:0,perceptionCandidates:0,observations:0,laneAttempts:0,laneAccepted:0,laneRejected:0,gapRejected:0};}
export function summarizeBehaviorMetrics(m){return {...m,meanAbsJerk:m.accelerationSamples?m.absJerkSum/m.accelerationSamples:0,meanPerceptionCandidates:m.ticks?m.perceptionCandidates/m.ticks:0,laneAcceptanceRate:m.laneAttempts?m.laneAccepted/m.laneAttempts:0};}
// Single longitudinal command. Reaction lead affects comfort only. Immediate
// gap/boundary remains independently active, including while perception lags.
// Existing manager's swept capsule/ego collision test is the final arbiter.
export function controlNpc(profile,state,{speed,desiredSpeed,delayedLead=null,immediateLead=null,stopDistance=Infinity,dt,metrics=null,candidates=0,observations=0}={}){
 const step=clamp(nonneg(dt),0,NPC_BEHAVIOR_LIMITS.maxDt),v=nonneg(speed);let previous=clamp(value(state.acceleration,0),-profile.physical.maxBrake,profile.physical.maxAcceleration);
 if(!step)return{speed:v,travel:0,acceleration:previous,reason:'paused',emergency:false,desiredGap:profile.minGap+v*profile.headway};
 const cap=Math.min(profile.physical.maxSpeed,Math.max(0,value(desiredSpeed,profile.desired)));
 const comfortable=idmAcceleration(profile,{speed:v,desiredSpeed:Math.max(.1,cap),lead:delayedLead});
 let target=cap<=.001?-profile.brake:clamp(comfortable.acceleration,-profile.brake,profile.accel);
 let stop=Math.max(0,finite(stopDistance)?stopDistance:Infinity),clearance=Infinity;
 if(immediateLead&&finite(immediateLead.gap))clearance=Math.max(0,immediateLead.gap-profile.minGap);
 const limit=Math.min(stop,clearance),freeTravel=v*step;
 let emergency=false,reason=delayedLead?'following':'cruise';
 // Stop-distance cap is based on conservative stationary obstruction even
 // if delayed lead assumes movement. Don't add motion of an unobserved lead.
 const hard=profile.physical.maxBrake,safe=Math.sqrt(2*hard*limit);
 if(safe<v||freeTravel>limit||cap===0&&v>profile.brake*step){
  const needed=limit===0?-hard:Math.max(-hard,-v*v/(2*limit));target=Math.min(target,needed);emergency=target<-profile.brake||freeTravel>limit;reason='safety limit';
 }
 const normal=clamp(target,previous-profile.jerk*step,previous+profile.jerk*step);
 let accel=emergency?Math.max(-hard,Math.min(normal,target)):normal;
 accel=clamp(accel,-hard,profile.physical.maxAcceleration);
 let next=clamp(v+accel*step,0,profile.physical.maxSpeed);
 // Do not fake a discontinuous speed cut merely due desired cruise; brake
 // smoothly. Hard travel clamp is the independent collision-safety fallback.
 let travel=(v+next)*.5*step,veto=false;
 if(travel>limit){travel=limit;next=clamp(2*travel/step-v,0,next);accel=(next-v)/step;veto=true;emergency=true;reason='hard travel cap';}
 if(next<=.001){next=0;if(limit<=.02)travel=0;reason=limit<=.02?'waiting':reason;}
 const jerk=Math.abs(accel-previous)/step;state.acceleration=clamp(accel,-hard,profile.physical.maxAcceleration);state.reason=reason;
 if(metrics){metrics.ticks++;metrics.accelerationSamples++;metrics.absJerkSum+=jerk;if(!emergency)metrics.maxNormalJerk=Math.max(metrics.maxNormalJerk,jerk);if(emergency)metrics.emergencyCount++;if(veto)metrics.travelVetoCount++;if(next<.12)metrics.stopSamples++;metrics.perceptionCandidates+=candidates;metrics.observations+=observations;}
 return{speed:next,travel,acceleration:accel,reason,emergency,veto,desiredGap:comfortable.desiredGap};
}
// A bounded MOBIL-inspired decision helper. It does not move the actor.
// The authoritative lane geometry and swept avoidance checks stay in manager.
export function assessLaneChange(profile,memory,{now,speed,currentLead=null,targetLead=null,targetRear=null,desiredSpeed,mandatory=false,distanceToJunction=Infinity,metrics=null,allowedSide=true}={}){
 if(metrics)metrics.laneAttempts++;const reject=(reason,gap=false)=>{if(metrics){metrics.laneRejected++;if(gap)metrics.gapRejected++;}return{allowed:false,reason};};
 if(!allowedSide)return reject('road boundary');
 if(!finite(now)||now-memory.lastLaneChangeAt<profile.laneCooldown||now-memory.lastFailedManeuverAt<1.8)return reject('cooldown');
 if(distanceToJunction<15&&!mandatory)return reject('junction proximity');
 const v=nonneg(speed),frontRequired=profile.minGap+v*(.55*profile.headway+.35*profile.gapAcceptance);
 if(targetLead&&(!finite(targetLead.gap)||targetLead.gap<frontRequired))return reject('front gap',true);
 let followerAcceleration=0;
 if(targetRear){const rearV=nonneg(targetRear.speed),rearGap=value(targetRear.rearGap,value(targetRear.gap,-Infinity)),closing=rearV-v;
  const required=profile.minGap+rearV*.8+Math.max(0,closing)*profile.gapAcceptance;
  if(!finite(rearGap)||rearGap<required)return reject('rear gap',true);
  const rearProfile=targetRear.profile?.physical?targetRear.profile:profile;
  followerAcceleration=idmAcceleration(rearProfile,{speed:rearV,desiredSpeed:rearProfile.desired,lead:{speed:v,gap:rearGap}}).acceleration;
  if(followerAcceleration<-rearProfile.brake)return reject('follower braking',true);
 }
 const oldA=idmAcceleration(profile,{speed:v,desiredSpeed,lead:currentLead}).acceleration,newA=idmAcceleration(profile,{speed:v,desiredSpeed,lead:targetLead}).acceleration,
 incentive=newA-oldA+profile.courtesy*Math.min(0,followerAcceleration),threshold=.2+.5*profile.patienceTrait+.2*profile.laneDiscipline;
 if(!mandatory&&(profile.overtakingPreference<.22||incentive<threshold))return reject('insufficient incentive');
 if(metrics)metrics.laneAccepted++;
 return{allowed:true,reason:mandatory?'route preparation':'speed improvement',incentive,followerAcceleration,indicator:profile.indicatorUsage>.3,duration:2.6+1.1*profile.patienceTrait};
}
