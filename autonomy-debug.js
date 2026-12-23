// Read-only developer telemetry for the fictional simulator.
// Missing planner measurements remain null. Never infer a probability from a cost.
const finite=v=>Number.isFinite(v)?v:null;
const label=v=>typeof v==='string'?v.slice(0,180):typeof v==='number'&&Number.isFinite(v)?String(v):null;
const limit=(a,n)=>Array.isArray(a)?a.slice(0,n):[];
const kmh=v=>Number.isFinite(v)?Math.abs(v)*3.6:null;
const percent=v=>Number.isFinite(v)?v*100:null;
const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)?{x:p.x,z:p.z}:null;
const maybeBool=v=>typeof v==='boolean'?v:null;
export function autonomySnapshot(frame,context={}){
 if(!frame?.command)return null;
 const c=frame.command,d=c.debug||{},t=frame.telemetry||{},failed=frame.failed===true;
 const source=failed?[]:limit(d.candidates,48);
 const candidates=source.map(a=>({
  steerDegrees:Number.isFinite(a?.steer)?a.steer*180/Math.PI:null,
  selected:a?.chosen===true,planned:a?.planned===true,clearance:finite(a?.clear),gap:finite(a?.gap),roadGap:finite(a?.roadGap),
  cost:finite(a?.cost),roadLimited:maybeBool(a?.roadLimited),pathClear:maybeBool(a?.pathClear),
  reason:label(a?.reason??a?.rejectionReason),
 }));
 const cpa=!failed&&d.cpa?{kind:label(d.cpa.kind),id:label(d.cpa.id),timeSeconds:finite(d.cpa.tCpa),separation:finite(d.cpa.separation),visible:maybeBool(d.cpa.visible)}:null;
 const predictions=failed?[]:limit(d.predictions,96).map(p=>({...point(p),t:finite(p?.t),id:label(p?.id)})).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.z)&&p.t!==null);
 const sampledPath=failed?[]:limit(context.sampledPath??frame.tablet?.plannedPath,64).map(point).filter(Boolean);
 const total=finite(context.routeDistance),remaining=finite(context.routeRemaining);
 const progress=total>0&&remaining!==null&&remaining>=0&&remaining<=total?(1-remaining/total)*100:null;
 return {simulated:true,simTime:finite(context.simTime),state:label(c.state),reason:label(c.reason),action:label(d.action),
  failed,plannerMs:finite(frame.brainMs),speedKmh:kmh(t.v),targetKmh:kmh(context.targetSpeedMps??d.targetSpeedMps),
  speedLimitKmh:kmh(c.speedLimit),gear:finite(c.gear),throttlePercent:percent(c.throttle),brakePercent:percent(c.brake),
  pathDirection:failed?null:label(frame.path?.direction??d.pathDirection),pathGap:failed?null:finite(frame.path&&Object.hasOwn(frame.path,"gap")?frame.path.gap:d.pathGap),
  routeRemaining:remaining,routeDistance:total,routeProgressPercent:progress,
  intervention:label(context.interventionReason??d.interventionReason),hornStatus:label(d.hornStatus),hornReason:label(c.hornReason),
  focusId:failed?null:label(d.focusId),observedRisk:failed?null:label(d.risk?.level??d.riskLevel),
  ttcSeconds:failed?null:finite(d.ttcSeconds??d.ttc),cpa,bypass:failed?null:d.bypass,bypassEvaluation:failed?null:d.bypassEvaluation,lane:frame.lane?{id:label(frame.lane.lane?.id),wrongWay:maybeBool(frame.lane.wrongWay),onRoad:maybeBool(frame.lane.onRoad),centerError:finite(frame.lane.centerError),bodyWithinMarkedLane:maybeBool(frame.lane.bodyWithinMarkedLane)}:null,comfort:frame.comfort?{meanSpeedMps:finite(frame.comfort.meanSpeedMps),maxAbsAccelerationMps2:finite(frame.comfort.maxAbsAccelerationMps2),rmsJerkMps3:finite(frame.comfort.rmsJerkMps3),maxSteerRatePerSecond:finite(frame.comfort.maxSteerRatePerSecond)}:null,
  overlap:!failed&&d.overlap?{id:label(d.overlap.id),type:label(d.overlap.type),...point(d.overlap)}:null,
  candidateCount:failed?0:Array.isArray(d.candidates)?d.candidates.length:0,candidates,predictions,sampledPath,
 };
}
// Bounded local export. When disabled the component records no data.
export function createAutonomyLog(capacity=180){
 const max=Math.min(360,Math.max(1,Math.floor(Number.isFinite(capacity)?capacity:180)));const samples=[];
 return {push(snapshot){if(!snapshot)return;if(samples.length===max)samples.shift();samples.push(snapshot);},
  reset(){samples.length=0;},get count(){return samples.length;},
  exportJSON(){return JSON.stringify({schema:'trinetra-autonomy-1',simulated:true,note:'Local virtual simulator observations; null means unavailable.',samples},null,2);}
 };
}
const num=(v,d=1,unit='')=>Number.isFinite(v)?v.toFixed(d)+unit:'—';
const template=`<section class="adbg" aria-label="Autonomy developer telemetry"><button class="adbg-toggle" type="button" aria-expanded="false"><span><small>DEVELOPER · SIMULATION</small><strong>Autonomy diagnostics</strong></span><b>VIEW</b></button>
<div class="adbg-body" hidden><div class="adbg-state" data-a="state"></div><p data-a="reason"></p>
<div class="adbg-grid"><div><small>Planner tick</small><strong data-a="planner"></strong></div><div><small>Target speed</small><strong data-a="target"></strong></div><div><small>Path clearance</small><strong data-a="gap"></strong></div><div><small>Route remaining</small><strong data-a="remaining"></strong></div><div><small>Route progress</small><strong data-a="progress"></strong></div><div><small>Estimated conflict</small><strong data-a="ttc"></strong></div></div>
<p data-a="risk"></p><p data-a="intervention"></p><p data-a="path"></p><p data-a="lane"></p><p data-a="comfort"></p><p data-a="bypass"></p>
<div class="adbg-subtitle">Evaluated steering candidates <span data-a="count"></span></div><div class="adbg-scroll"><table><thead><tr><th>Steer</th><th>Gap</th><th>Cost</th><th>Decision</th></tr></thead><tbody></tbody></table></div>
<p class="adbg-note">Steering signs are simulator coordinates. Cost is the planner objective, not a risk percentage. Not selected ≠ unsafe.</p>
<div class="adbg-actions"><button type="button" data-act="export">Export local JSON</button><button type="button" data-act="clear">Clear log</button></div><p class="adbg-note" data-a="history"></p></div></section>`;
export function mountAutonomyDebug(element,{enabled=false,onExport}={}){
 if(!element)throw new Error('Autonomy diagnostics mount required');
 const doc=element.ownerDocument;
 if(!doc.querySelector('link[data-autonomy-debug-css]')){
  const css=doc.createElement('link');css.rel='stylesheet';css.href=new URL('./autonomy-debug.css',import.meta.url).href;css.dataset.autonomyDebugCss='';doc.head.append(css);
 }
 element.innerHTML=template;const panel=element.querySelector('.adbg'),body=panel.querySelector('.adbg-body'),toggle=panel.querySelector('.adbg-toggle'),tbody=panel.querySelector('tbody'),log=createAutonomyLog();
 let active=false,opened=false,last=null,lastFrame=null,lastRender='';
 function field(k,v){const n=panel.querySelector('[data-a="'+k+'"]');if(n.textContent!==v)n.textContent=v;}
 function render(){
  if(!active||!opened)return;
  const s=last;
  const rows=(s?.candidates||[]).map(c=>[num(c.steerDegrees,0,'°'),num(c.gap,1,' m'),num(c.cost,1),c.selected?'Issued':c.planned?'Planned, not issued':c.reason|| (c.roadLimited?'Road-limited':c.pathClear===false?'Blocked':'Not selected')]);
  const sig=JSON.stringify([s,log.count]);if(sig===lastRender)return;lastRender=sig;
  field('state',s?.failed?'Perception unavailable':s?.state||'Waiting for planner');
  field('reason',s?.reason||'No current decision sample.');
  field('planner',num(s?.plannerMs,2,' ms'));field('target',num(s?.targetKmh,1,' km/h'));
  field('gap',num(s?.pathGap,1,' m'));field('remaining',num(s?.routeRemaining,0,' m'));field('progress',num(s?.routeProgressPercent,0,'%'));field('ttc',num(s?.ttcSeconds,1,' s'));
  field('risk',s?.cpa?(s.observedRisk?'Observed risk · '+s.observedRisk+' · ':'')+'Closest approach · '+num(s.cpa.timeSeconds,1,' s')+' · separation '+num(s.cpa.separation,2,' m')+(s.cpa.kind?' · '+s.cpa.kind:'')+(s.cpa.visible===false?' · last observed':''):s?.observedRisk?'Reported risk · '+s.observedRisk:'No closest-approach observation reported.');
  field('intervention',s?.intervention?'Intervention · '+s.intervention:'Intervention · not separately reported');
  field('path',s?'Issued path · '+(s.pathDirection||'unavailable')+' · '+s.sampledPath.length+' supplied path samples · '+s.predictions.length+' evaluated forecast samples':'No trajectory supplied.');
  field('lane',s?.lane?'Lane '+s.lane.id+' · '+(s.lane.wrongWay?'opposing direction':'observed direction')+' · center error '+num(s.lane.centerError,2,' m'):'Lane association unavailable');field('comfort',s?.comfort?'Measured accel max '+num(s.comfort.maxAbsAccelerationMps2,1,' m/s²')+' · jerk RMS '+num(s.comfort.rmsJerkMps3,1,' m/s³'):'Comfort sample unavailable');field('bypass',s?.bypass?'Active checked bypass · '+s.bypass.type+' · return at '+num(s.bypass.returnStart,1,' m along edge'):s?.bypassEvaluation?'Last bypass evaluation · '+num(s.bypassEvaluation.valid,0)+' feasible · '+num(s.bypassEvaluation.point,0)+' clearance rejections':'No recorded bypass evaluation');field('count',s?String(s.candidateCount):'0');field('history',log.count+' samples retained · only while developer view is enabled · local file');
  if(tbody.children.length!==rows.length){tbody.replaceChildren(...rows.map(row=>{const tr=doc.createElement('tr');for(const _ of row)tr.append(doc.createElement('td'));return tr;}));}
  rows.forEach((row,i)=>row.forEach((v,j)=>{const td=tbody.children[i].children[j];if(td.textContent!==v)td.textContent=v;}));
  rows.forEach((_,i)=>tbody.children[i].classList.toggle('issued',s.candidates[i].selected));
 }
 function setEnabled(v){active=!!v;element.hidden=!active;if(!active){opened=false;body.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.querySelector('b').textContent='VIEW';lastFrame=null;last=null;lastRender='';log.reset();}}
 function reset(){log.reset();last=null;lastFrame=null;lastRender='';render();}
 function update(frame,context={}){if(!active||!frame||frame===lastFrame)return;lastFrame=frame;last=autonomySnapshot(frame,context);log.push(last);render();}
 function exportJSON(){return log.exportJSON();}
 function click(e){
  if(e.target.closest('.adbg-toggle')){opened=!opened;body.hidden=!opened;toggle.setAttribute('aria-expanded',String(opened));toggle.querySelector('b').textContent=opened?'CLOSE':'VIEW';lastRender='';render();return;}
  const act=e.target.closest('[data-act]')?.dataset.act;if(act==='clear'){reset();return;}
  if(act==='export'){const json=exportJSON();if(onExport){onExport(json);return;}const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));const a=doc.createElement('a');a.href=url;a.download='trinetra-autonomy-virtual.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 panel.addEventListener('click',click);setEnabled(enabled);
 return {setEnabled,update,reset,exportJSON,destroy(){panel.removeEventListener('click',click);reset();element.replaceChildren();element.hidden=true;}};
}
