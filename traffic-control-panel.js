// Compact read-only telemetry plus simulation controller requests.
const finite=Number.isFinite;
const number=(v,d=0)=>finite(v)?v.toFixed(d):'—';
export const approachLabel=a=>!a?'—':Math.abs(a.ux)>Math.abs(a.uz)?(a.ux>0?'East arm':'West arm'):(a.uz>0?'South arm':'North arm');
const phaseLabel=s=>String(s??'unknown').replaceAll('-',' ');
const template=`<section class="tcp" aria-label="Virtual traffic control room">
<button type="button" class="tcp-toggle" aria-expanded="false"><span><small>TRINETRA · SIMULATION</small><b>Traffic control</b></span><span class="tcp-pill">VIEW</span></button>
<div class="tcp-body" hidden><div class="tcp-field"><label for="tcp-junction">Junction</label><select id="tcp-junction"></select></div>
<div class="tcp-readout"><div><small>Controller mode</small><strong data-tcp="mode">—</strong></div><div><small>Stage</small><strong data-tcp="stage">—</strong></div><div><small>Next stage check</small><strong data-tcp="remaining">—</strong></div></div>
<p class="tcp-line" data-tcp="movement">No current movement</p><p class="tcp-line" data-tcp="occupancy">Virtual sensors waiting for data.</p><p class="tcp-line" data-tcp="throughput">No observed arrivals or completed reservations.</p>
<div class="tcp-table-wrap"><table><thead><tr><th>Approach</th><th>Demand</th><th>Queue</th><th>Wait</th><th>Exit</th></tr></thead><tbody></tbody></table></div>
<div class="tcp-field"><label for="tcp-mode">Request mode</label><select id="tcp-mode"><option value="fixed">Fixed</option><option value="actuated">Actuated</option><option value="adaptive">Adaptive</option><option value="manual">Manual request</option><option value="failure">Failure demo · all red</option></select></div>
<button class="tcp-request" type="button" data-tcp-request="mode">Queue mode request</button>
<div class="tcp-field"><label for="tcp-movement">Manual movement</label><select id="tcp-movement"></select></div>
<button class="tcp-request" type="button" data-tcp-request="movement">Queue movement request</button>
<p class="tcp-note">Requests only. Existing clearance, occupancy and pedestrian gates remain active.</p><output class="tcp-status" aria-live="polite"></output>
<div class="tcp-violations"><b>Red-light crossings</b><span data-tcp="violations">No detector data</span><small data-tcp="coverage">Virtual front-axle observations only; not CCTV or enforcement.</small></div>
<div class="tcp-foot">Fictional control room · no real infrastructure connection</div></div></section>`;
export function panelView(j,s,violations=null){
 const approach=j?.approaches.find(a=>a.edge===s?.edge);
 const movement=j?.movements.find(m=>m.id===s?.protectedMovement);
 const demand=(j?.approaches||[]).map(a=>{
  const d=s?.demand?.find(x=>x.edge===a.edge);
  return [approachLabel(a),number(d?.approaching),d?number(d.queued)+' · '+number(d.queueLength,1)+'m':'—',d?number(d.maxWait,1)+'s':'—',d?(d.downstreamBlocked?'Blocked':'Clear'):'—'];
 });
 const measured=(s?.demand||[]).filter(d=>finite(d.arrivalCount)&&finite(d.discharges));
 const v=violations?.events?.filter(e=>e.nodeId===j?.id)||[];
 const count=violations?.byNode?.[j?.id]??v.length;
 return {mode:s?.mode??'—',stage:s?phaseLabel(s.state):'—',remaining:s&&finite(s.remaining)?number(s.remaining,1)+'s':'—',
 movement:movement?approachLabel(approach)+' → '+approachLabel(j.approaches.find(a=>a.edge===movement.outEdge))+' · '+movement.turn:approach?approachLabel(approach):'No vehicle movement assigned',
 throughput:measured.length?'Observed arrivals '+measured.reduce((n,d)=>n+d.arrivalCount,0)+' · Completed reservations '+measured.reduce((n,d)=>n+d.discharges,0):'No observed arrivals or completed reservations.',
 occupancy:s?'Vehicle occupants '+(s.occupants?.length??0)+' · Pedestrians waiting '+number(s.waitingPedestrians)+' · Crossing occupants '+(s.pedOccupants?.length??0)+(s.reservation?' · Reservation '+s.reservation.movement:''):'Virtual sensors waiting for data.',
 demand,violations:violations?count+' sampled at this junction':'No detector data',
 coverage:violations?'Observed axle samples '+number(violations.observedSamples)+' · Skipped without axle metadata '+number(violations.unmeasuredSamples):'No verified axle observations available'};
}
export function mountTrafficControlPanel(element,{registry=[],getSnapshot=()=>null,onModeRequest,onMovementRequest,onSelect,getViolations}={}){
 if(!element)throw Error('Traffic control panel mount element required');
 if(!document.querySelector('link[data-traffic-control-css]')){
  const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./traffic-control-panel.css',import.meta.url).href;css.dataset.trafficControlCss='';document.head.append(css);
 }
 element.innerHTML=template;
 const panel=element.querySelector('.tcp'),toggle=panel.querySelector('.tcp-toggle'),body=panel.querySelector('.tcp-body'),junction=panel.querySelector('#tcp-junction'),modes=panel.querySelector('#tcp-mode'),movements=panel.querySelector('#tcp-movement'),status=panel.querySelector('.tcp-status'),tbody=panel.querySelector('tbody');
 const mb=panel.querySelector('[data-tcp-request=mode]'),pb=panel.querySelector('[data-tcp-request=movement]');
 const choices=registry.filter(j=>j.signal);let selected=choices[0]?.id??null,opened=false,lastRender='';
 const option=(select,value,text)=>{const o=document.createElement('option');o.value=String(value);o.textContent=text;select.append(o);};
 for(const j of choices)option(junction,j.id,'Junction '+j.id+' · '+Math.round(j.x)+', '+Math.round(j.z));
 function select(nodeId){
  const j=choices.find(x=>String(x.id)===String(nodeId));if(!j)return false;
  selected=j.id;junction.value=String(j.id);const currentMode=getSnapshot(selected)?.mode;if(currentMode&&[...modes.options].some(o=>o.value===currentMode))modes.value=currentMode;movements.replaceChildren();
  for(const m of j.movements){const a=j.approaches.find(a=>a.edge===m.inEdge),b=j.approaches.find(a=>a.edge===m.outEdge);option(movements,m.id,approachLabel(a)+' → '+approachLabel(b)+' · '+m.turn);}
  lastRender='';status.textContent='';try{onSelect?.(selected);}catch{}update();return true;
 }
 function update(){
  if(!opened)return;
  const j=choices.find(x=>x.id===selected),s=j?getSnapshot(selected):null,v=panelView(j,s,getViolations?.());
  mb.disabled=!s||typeof onModeRequest!=='function';pb.disabled=!s||s.mode!=='manual'||typeof onMovementRequest!=='function'||!j?.movements?.length;
  const serial=JSON.stringify(v);if(serial===lastRender)return;lastRender=serial;
  for(const k of ['mode','stage','remaining','movement','occupancy','throughput','violations','coverage'])panel.querySelector('[data-tcp="'+k+'"]').textContent=v[k];
  // Static number of rows per approach; update only changed text via nodes.
  if(tbody.children.length!==v.demand.length){tbody.replaceChildren(...v.demand.map(row=>{const tr=document.createElement('tr');row.forEach((_,i)=>tr.append(document.createElement(i===0?'th':'td')));return tr;}));}
  v.demand.forEach((row,i)=>row.forEach((cell,j)=>{const td=tbody.children[i].children[j];if(td.textContent!==cell)td.textContent=cell;}));
 }
 function click(e){
  if(e.target.closest('.tcp-toggle')){opened=!opened;toggle.setAttribute('aria-expanded',String(opened));body.hidden=!opened;toggle.querySelector('.tcp-pill').textContent=opened?'CLOSE':'VIEW';if(opened){if(selected!==null&&movements.options.length===0)select(selected);update();}return;}
  const request=e.target.closest('[data-tcp-request]')?.dataset.tcpRequest;if(!request)return;
  try{
   if(request==='mode'){status.textContent=onModeRequest?.(selected,modes.value)===true?'Mode request queued; waiting for safe transition.':'Mode request not accepted.';}
   else{const j=choices.find(x=>x.id===selected),m=j?.movements.find(x=>x.id===movements.value);
    if(!m||getSnapshot(selected)?.mode!=='manual'){status.textContent='Enable manual mode after safe transition first.';return;}
    status.textContent=onMovementRequest?.(selected,m.inEdge,m.outEdge)===true?'Movement request queued; clearance still required.':'Movement request not accepted.';}
  }catch{status.textContent='Request unavailable.';}
 }
 const change=e=>{if(e.target===junction)select(junction.value);};
 panel.addEventListener('click',click);panel.addEventListener('change',change);
 if(selected!==null)select(selected);else{junction.disabled=modes.disabled=movements.disabled=mb.disabled=pb.disabled=true;status.textContent='No signalized junctions available.';}
 return {update,select,get selectedId(){return selected},destroy(){panel.removeEventListener('click',click);panel.removeEventListener('change',change);element.replaceChildren();}};
}
