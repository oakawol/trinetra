// Context-only NPC honk policy for fictional simulation. Uses simulated seconds;
// audio has no influence on driving or safety logic.
const finite=Number.isFinite;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const vehicle=o=>o&&['car','auto','bike','truck'].includes(o.type)&&o.variant!=='bicycle';
const motion=o=>finite(o?.speed)?Math.max(0,o.speed):Math.hypot(o?.vx||0,o?.vz||0);
const mobile=o=>vehicle(o)&&o.static!==true&&o.parked!==true&&o.disabled!==true&&o.eventId==null;
function hashUnit(s){let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return (h>>>0)/4294967296;}
export const NPC_HORN_LIMITS=Object.freeze({actorCooldown:18,encounterGap:12,globalCooldown:2.8,maxPerMinute:9,maxActors:256,maxEncounters:512,maxDistance:17});
export function createNpcHornGate({seed=42,frequency=.45}={}){
 const actors=new Map(),encounters=new Map(),recent=[];let last=-Infinity,nowLast=-Infinity,prunedAt=-Infinity,emitted=0;
 const setFrequency=f=>{frequency=finite(f)?clamp(f,0,1):0;};setFrequency(frequency);
 function reset(){actors.clear();encounters.clear();recent.length=0;last=nowLast=prunedAt=-Infinity;emitted=0;}
 function prune(activeIds,now=nowLast){const alive=activeIds?new Set([...activeIds].map(String)):null;
   for(const [id,t] of actors)if(now-t>120||alive&&!alive.has(id))actors.delete(id);
   for(const [id,e] of encounters)if(now-e.last>NPC_HORN_LIMITS.encounterGap||alive&&(!alive.has(e.actor)||!alive.has(e.target)))encounters.delete(id);
   while(recent.length&&now-recent[0]>=60)recent.shift();
 }
 function evaluate(input={}){
   const {now,actor,other,kind,conflict,clearSignal,queueClear,unavoidable,crossing,waitSeconds}=input,L=NPC_HORN_LIMITS;
   if(!finite(now))return null;if(now<nowLast)reset();nowLast=now;if(now-prunedAt>=1){prune(null,now);prunedAt=now;}
   if(frequency===0||!mobile(actor)||!mobile(other)||actor.id==null||other.id==null||String(actor.id)===String(other.id)||unavoidable!==false||crossing!==false)return null;
   if(![actor.x,actor.z,other.x,other.z].every(finite)||Math.hypot(other.x-actor.x,other.z-actor.z)>L.maxDistance)return null;
   // Never infer queue clearance from a green light alone. The caller
   // explicitly verifies clear downstream, a roadworthy target and delay.
   if(kind==='moving-conflict'){
      if(conflict!==true||motion(other)<.35||motion(actor)<.25)return null;
   }else if(kind==='clear-signal-delay'){
      if(clearSignal!==true||queueClear!==true||other.mobile!==true||motion(other)>.15||motion(actor)>.15||!finite(waitSeconds)||waitSeconds<4)return null;
   }else return null;
   const aid=String(actor.id),tid=String(other.id),key=JSON.stringify([aid,tid]);let e=encounters.get(key);
   if(e&&now-e.last>L.encounterGap){encounters.delete(key);e=null;}
   if(!e){if(encounters.size>=L.maxEncounters)return null;e={actor:aid,target:tid,start:now,last:now,done:false};encounters.set(key,e);}else e.last=now;
   if(e.done||(now-e.start<(kind==='moving-conflict'?.25:.4)))return null;
   if(now-last<L.globalCooldown||now-(actors.get(aid)??-Infinity)<L.actorCooldown||recent.length>=L.maxPerMinute)return null;
   if(!actors.has(aid)&&actors.size>=L.maxActors)return null;
   // One seeded opportunity per encounter (including failed personality
   // draw). Never roll probability every frame to guarantee a honk.
   e.done=true;
   const trait=finite(actor.driver?.hornUsage)?clamp(actor.driver.hornUsage,0,1):.3;
   const epoch=Math.floor(e.start/5);
   if(hashUnit(JSON.stringify([seed,aid,tid,epoch,kind]))>=frequency*trait)return null;
   const event={actorId:aid,targetId:tid,kind,x:actor.x,z:actor.z,variant:actor.variant??actor.driver?.variant??actor.type,type:actor.type,time:now};
   actors.set(aid,now);recent.push(now);last=now;emitted++;return Object.freeze(event);
 }
 return Object.freeze({evaluate,setFrequency,prune,reset,stats:()=>({emitted,trackedActors:actors.size,trackedEncounters:encounters.size,lastMinute:recent.length,frequency})});
}
// Procedural, short dual-tone warning chirps (not licensed recordings).
// Uses the already unlocked simulation AudioContext; does not resume or
// create a context, and never creates a persistent horn/engine oscillator.
export function createNpcHornAudio(ac,master){
 let disposed=false;const active=new Set();
 const pitches={bike:[490,610],auto:[440,550],car:[390,485],truck:[228,310]};
 function play(event,{ego,cockpit=false,enabled=true}={}){
   if(!enabled||disposed||!event||!ac||ac.state!=='running'||!master||active.size>=2||![ego?.x,ego?.z,event.x,event.z].every(finite))return false;
   const dx=event.x-ego.x,dz=event.z-ego.z,d=Math.hypot(dx,dz);if(d>65)return false;
   const now=ac.currentTime,duration=event.type==='truck'?.24:.18,volume=.07*(cockpit?.43:1)/(1+(d/12)**2),g=ac.createGain(),p=ac.createStereoPanner?.();
   const heading=finite(ego.h)?ego.h:0;
   if(p){p.pan.value=clamp((dx*Math.cos(heading)-dz*Math.sin(heading))/Math.max(6,d),-1,1);g.connect(p);p.connect(master);}else g.connect(master);
   const oscillators=[];let remaining=2;const record={g,p,oscillators};active.add(record);
   const cleanup=()=>{if(!active.delete(record))return;for(const o of oscillators){o.onended=null;try{o.disconnect();}catch{}}try{g.disconnect();p?.disconnect();}catch{}};
   try{
      g.gain.setValueAtTime(0,now);g.gain.linearRampToValueAtTime(volume,now+.022);g.gain.setValueAtTime(volume,now+duration-.04);g.gain.linearRampToValueAtTime(0,now+duration);
      for(const pitch of pitches[event.type]||pitches.car){const o=ac.createOscillator();oscillators.push(o);o.type='triangle';o.frequency.value=pitch;o.connect(g);o.onended=()=>{if(--remaining===0)cleanup();};o.start(now);o.stop(now+duration+.005);}
      return true;
   }catch{for(const o of oscillators)try{o.stop();}catch{}cleanup();return false;}
 }
 function dispose(){disposed=true;for(const item of [...active]){active.delete(item);for(const o of item.oscillators){o.onended=null;try{o.stop();}catch{}try{o.disconnect();}catch{}}try{item.g.disconnect();item.p?.disconnect();}catch{}}}
 return Object.freeze({play,dispose});
}
