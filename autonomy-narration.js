// Narrate confirmed simulator controller decisions, never infer an observed
// object or action from risk scores alone. Every event is scoped for cancellation.
const SCOPE='autonomy';
const states={
 DRIVING:'Following the route',SLOWING:'Slowing down',AVOIDING:'Passing an obstacle',
 REVERSING:'Reversing carefully',SIGNAL_WAIT:'Waiting for the signal',ARRIVED:'Destination reached',
 BLOCKED:'Waiting for a clear path',STUCK:'No clear route ahead',EMERGENCY:'Emergency braking',PARKED:'Parked'
};
const urgent=new Set(['EMERGENCY','FALLBACK']);
const normalized=reason=>String(reason||'').trim().replace(/\b\d+(?:\.\d+)?\s*(?:m|meters|km\/h)\b/gi,'').replace(/\s+/g,' ').slice(0,180);
export function describeAutonomy(command){
 if(!command||typeof command.state!=='string')return null;
 const state=command.state,reason=String(command.reason||'').trim(),r=reason.toLowerCase();
 let text=states[state],kind=state;
 // A degraded controller is not necessarily a LiDAR failure.
 if(state==='FALLBACK'){text=/lidar/.test(r)?'LiDAR unavailable':'Controller fallback. Holding safely.';}
 else if(state==='EMERGENCY'){text='Emergency braking';}
 else if(state==='DRIVING'||state==='SLOWING'||state==='SIGNAL_WAIT'||state==='AVOIDING'){
   if(/slowing for speed breaker/.test(r)){text='Slowing for the speed breaker.';kind='SPEED_BREAKER';}
   else if(/red signal.*stopping/.test(r)){text='Red signal. Stopping at the line.';kind='RED';}
   else if(/amber signal.*stopping/.test(r)){text='Amber signal. Stopping.';kind='AMBER_STOP';}
   else if(/green signal.*proceeding/.test(r)){text='Green signal. Proceeding.';kind='GREEN';}
   else if(/waiting for junction admission/.test(r)){text='Waiting for a clear junction.';kind='JUNCTION_HOLD';}
   else if(/yielding at central chowk/.test(r)){text='Yielding at Central Chowk.';kind='JUNCTION';}
   else if(/paved road|pavement boundary/.test(r)){text='Keeping within the paved road.';kind='PAVEMENT';}
   else if(/last observed/.test(r)){text='Slowing near a previously observed obstacle.';kind='MEMORY';}
   else if(/maintaining clearance/.test(r)){text='Maintaining clearance.';kind='CLEARANCE';}
   else if(state==='AVOIDING'&&!reason){text='Adjusting our path.';}
   else if(state==='AVOIDING'&&!/avoid|pass|bypass|clearance|obstacle/.test(r)){text='Adjusting our path.';}
 }
 if(!text)return null;
 // Preserve common phrases for local neural clip playback; the reason
 // discriminator suppresses repeats due solely to changing distance numbers.
 return Object.freeze({text,kind,state,priority:urgent.has(state)?'high':'normal',reason:normalized(reason)});
}
export function createAutonomyNarration({say=()=>{},cancelScope=()=>{},now=()=>performance.now()}={}){
 let candidate=null,since=0,lastTime=-Infinity,lastPoll=-Infinity,spokenKind=null,lastContext=null;
 const recent=new Map();
 function reset(){cancelScope(SCOPE);candidate=null;since=0;lastTime=lastPoll=-Infinity;spokenKind=null;lastContext=null;recent.clear();}
 function update(command,{risk,now:givenTime,active=true}={}){
   const time=Number.isFinite(givenTime)?givenTime:now();
   if(!active||!Number.isFinite(time)){if(candidate||lastContext)reset();return null;}
   if(time<lastPoll)reset();lastPoll=time;
   const item=describeAutonomy(command);
   if(!item){if(candidate||lastContext)reset();return null;}
   // Actual command is authoritative. Risk may promote a currently asserted
   // safety action but does not synthesize braking or an invented cause.
   const severe=['critical','emergency','danger'].includes(String(risk?.level??risk?.severity??'').toLowerCase());
   const high=item.priority==='high'||(severe&&['SLOWING','BLOCKED','SIGNAL_WAIT'].includes(item.state));
   const key=item.kind;
   if(lastContext!==key){cancelScope(SCOPE);lastContext=key;candidate=key;since=time;spokenKind=null;}
   if(spokenKind===key)return null;
   if(!high&&time-since<450)return null;
   if(!high&&time-lastTime<3500)return null;
   const prev=recent.get(key)??-Infinity;
   if(time-prev<(high?3000:15000))return null;
   const evt={...item,priority:high?'high':'normal',key:'autonomy:'+key,scope:SCOPE};
   const accepted=say(evt.text,{key:evt.key,priority:evt.priority,scope:SCOPE});
   if(accepted===false){spokenKind=key;return null;}
   spokenKind=key;lastTime=time;recent.set(key,time);
   if(recent.size>32)recent.delete(recent.keys().next().value);
   return Object.freeze(evt);
 }
 return Object.freeze({update,reset});
}
