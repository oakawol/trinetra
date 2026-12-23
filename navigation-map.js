import { INDORE_LANDMARKS } from './indore-landmarks.js';
import { INDORE_DISTRICTS } from './indore-districts.js';

// Fictional destinations placed directly on the simulator's road graph.
// These coordinates are NOT geographic positions in real Indore.
const BASE_DESTINATIONS=[
  ...INDORE_LANDMARKS.map(({name,roadX,roadZ,area})=>Object.freeze({name,x:roadX,z:roadZ,area})),
  Object.freeze({name:'Sarafa Bazaar',x:80,z:-160,area:'Market district'}),
  Object.freeze({name:'Chappan Dukan',x:160,z:-80,area:'Food district'}),
  Object.freeze({name:'Palasia',x:0,z:160,area:'Central avenue'}),
  Object.freeze({name:'Vijay Nagar',x:240,z:320,area:'North district'}),
  Object.freeze({name:'Khajrana',x:320,z:80,area:'East district'}),
  Object.freeze({name:'Silicon City',x:-320,z:240,area:'West district'})
];
export const DESTINATIONS=Object.freeze([...BASE_DESTINATIONS,...INDORE_DISTRICTS.filter(d=>!BASE_DESTINATIONS.some(p=>p.name===d.name)).map(d=>Object.freeze({name:d.name,x:d.x,z:d.z,area:d.style+' district',hindi:d.hindi}))]);
export function remainingDistance(state){
  if(!state?.goal)return null;
  let prev=state,total=0;
  for(const p of state.route?.length?state.route:[state.goal]){
    total+=Math.hypot(p.x-prev.x,p.z-prev.z);prev=p;
  }
  return total;
}
// Navigation instructions derive from the remaining smoothed route, not
// the steering command (which may be temporarily avoiding an obstacle).
export function travelEstimate(state){
  const distance=remainingDistance(state);
  if(distance===null||!(state.v>=2)||!Number.isFinite(state.v))return '';
  const minutes=Math.max(1,Math.round(distance/state.v/60));
  return '≈'+minutes+' min at current speed';
}
export function nextManeuver(state){
  if(!state?.goal)return {kind:'idle',distance:null,text:'Choose a destination'};
  const route=state.route?.length?state.route:[state.goal];let first=0;
  // A just-passed waypoint may survive until the brain's next update; don't
  // report a spurious U-turn back to that point while advancing the route.
  if(route.length>1){
    const a=route[0],b=route[1],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
    if(len>.5&&Math.hypot(state.x-a.x,state.z-a.z)<20&&((state.x-a.x)*dx+(state.z-a.z)*dz)>0)first=1;
  }
  const points=[state,...route.slice(first)];
  const segments=[];let distance=0;
  for(let i=1;i<points.length;i++){
    const dx=points[i].x-points[i-1].x,dz=points[i].z-points[i-1].z,len=Math.hypot(dx,dz);
    if(len<.5)continue;
    segments.push({angle:Math.atan2(dx,dz),start:distance,length:len});distance+=len;
  }
  if(!segments.length)return {kind:'arrive',distance:0,text:'Approaching destination'};
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
  let start=null,total=0,sign=0;
  for(let i=1;i<segments.length;i++){
    const delta=wrap(segments[i].angle-segments[i-1].angle);
    if(Math.abs(delta)<.08){if(segments[i].length>18){start=null;total=0;sign=0;}continue;}
    const turn=Math.sign(delta);
    if(sign!==turn){total=0;start=segments[i].start;sign=turn;}
    total+=delta;
    if(Math.abs(total)>=Math.PI/6){
      const kind=Math.abs(total)>Math.PI*.83?'uturn':total>0?'right':'left';
      return {kind,distance:Math.max(0,start),text:kind==='uturn'?'Make a U-turn':kind==='right'?'Turn right':'Turn left'};
    }
  }
  return {kind:'arrive',distance,text:'Continue to destination'};
}
export function mapProjection(size,zoom,cx,cz){
  const scale=size/840*zoom,half=size/2;
  return {scale,x:x=>half+(x-cx)*scale,y:z=>half-(z-cz)*scale,
    world:(x,y)=>({x:cx+(x-half)/scale,z:cz-(y-half)/scale})};
}
export function createNavigationMap({canvas,graph,buildings,getState,getSignals,getObstacles,getRoad,previewRoute,onDestination,onCancel,els}){
  const ctx=canvas.getContext('2d');if(!ctx)return null;
  const W=canvas.width;let zoom=1,cx=0,cz=0,drag=null,choice=null,lastStatus='',lastManeuver='',follow=false,traffic=true,baseKey='',pending=null,recents=[];
  const overview=els.mini.getContext('2d');
  const base=document.createElement('canvas');base.width=base.height=W;const staticCtx=base.getContext('2d');
  const project=()=>mapProjection(W,zoom,cx,cz);
  const clamp=()=>{const lim=Math.max(0,420-420/zoom);cx=Math.max(-lim,Math.min(lim,cx));cz=Math.max(-lim,Math.min(lim,cz));};
  function setZoom(next,x=W/2,y=W/2){
    follow=false;els.follow.setAttribute('aria-pressed','false');
    const before=project().world(x,y);zoom=Math.max(1,Math.min(3,next));
    const after=project().world(x,y);cx+=before.x-after.x;cz+=before.z-after.z;clamp();draw();
  }
  function fit(){follow=false;els.follow.setAttribute('aria-pressed','false');zoom=1;cx=cz=0;draw()}
  function convert(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*W/r.height};}
  function select(place){
    pending={...place,route:previewRoute(place.x,place.z)};
    for(const button of els.list.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.place===place.name));
    draw();
  }
  function start(){
    if(!pending?.route)return;
    const place=pending;pending=null;onDestination(place.x,place.z);
    const goal=getState()?.goal;if(goal){choice={name:place.name,x:goal.x,z:goal.z};recents=[choice,...recents.filter(p=>p.name!==choice.name)].slice(0,3);}
    populate();draw();
  }
  function cancel(){
    if(pending)pending=null;
    else{onCancel();choice=null;}
    populate();draw();
  }
  function populate(){
    const filter=els.search.value.trim().toLowerCase();els.list.replaceChildren();
    if(!filter&&recents.length){const h=document.createElement('p');h.className='mapRecentLabel';h.textContent='Recent destinations';els.list.append(h);}
    const places=filter?DESTINATIONS.filter(p=>(p.name+' '+p.area).toLowerCase().includes(filter)):[...recents,...DESTINATIONS.filter(p=>!recents.some(r=>r.name===p.name))];
    for(const p of places){
      const button=document.createElement('button');button.type='button';button.dataset.place=p.name;
      button.setAttribute('aria-pressed',String((pending||choice)?.name===p.name));
      const name=document.createElement('strong'),area=document.createElement('small');name.textContent=p.name;area.textContent=p.area||'Recent destination';
      button.append(name,area);button.addEventListener('click',()=>select(p));els.list.append(button);
    }
    if(!places.length){const p=document.createElement('p');p.textContent='No matching destination';els.list.append(p);}
  }
  function label(text,x,y,color='#c3cad3',size=15,weight=600){
    const labelScale=Math.max(1,Math.min(2.5,650/(canvas.clientWidth||650)));
    ctx.font=weight+' '+Math.round(size*labelScale)+'px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    const light=document.body.classList.contains('map-light');
    ctx.strokeStyle=light?'#eff5f6':'#151b23';ctx.lineWidth=5;ctx.strokeText(text,x,y);ctx.fillStyle=light?'#203949':color;ctx.fillText(text,x,y);
  }
  function circle(x,y,r,fill){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();}
  function pin(x,y,fill){
    ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.moveTo(0,0);ctx.bezierCurveTo(-4,-8,-13,-15,-13,-22);
    ctx.arc(0,-22,13,Math.PI,0);ctx.bezierCurveTo(13,-15,4,-8,0,0);ctx.fillStyle=fill;ctx.fill();
    ctx.strokeStyle='#10151d';ctx.lineWidth=2;ctx.stroke();circle(0,-22,4,'#fff');ctx.restore();
  }
  function drawBase(pr){
    const {scale:sc,x:px,y:pz}=pr;
    const light=document.body.classList.contains('map-light');
    const key=[light,zoom,cx,cz,canvas.clientWidth,buildings.length,buildings.reduce((sum,b)=>sum+(b.halfW||b.r)*3+(b.halfD||b.r)*5,0)].join(':');
    if(staticCtx&&key===baseKey)return;
    baseKey=key;const c=staticCtx||ctx;
    c.fillStyle=light?'#e7edf0':'#16202a';c.fillRect(0,0,W,W);
    // Blocks and roof outlines correspond to actual simulation bounds. No fake
    // geography, invented side streets or park polygons.
    c.fillStyle=light?'#dbe5e5':'#202e37';c.fillRect(px(-320),pz(320),640*sc,640*sc);
    c.fillStyle=light?'#bccdce':'#33434c';c.strokeStyle=light?'#a7b8be':'#46555c';c.lineWidth=1;
    for(const b of buildings)if(b.x!==0||b.z!==0){
      const w=(b.halfW||b.r)*2*sc,d=(b.halfD||b.r)*2*sc,x=px(b.x)-w/2,y=pz(b.z)-d/2;
      c.fillRect(x,y,w,d);c.strokeRect(x,y,w,d);
      if(zoom>=1.4&&w>12&&d>12){c.strokeStyle='#394d55';c.strokeRect(x+3,y+3,w-6,d-6);c.strokeStyle='#46555c';}
    }
    c.lineJoin='round';c.lineCap='round';
    for(const casing of [true,false])for(const e of graph.edges){
      const a=graph.nodes[e.a],b=graph.nodes[e.b],major=e.district==='Avenue'||e.district==='Ring Road';
      c.strokeStyle=light?(casing?'#b8c5cc':major?'#fbfcfd':'#e9eff2'):(casing?'#111a23':major?'#6b7886':e.district==='Bazaar'?'#69727c':'#465662');
      c.lineWidth=Math.max(7,e.halfWidth*2*sc)+(casing?4:0);
      c.beginPath();c.moveTo(px(a.x),pz(a.z));c.lineTo(px(b.x),pz(b.z));c.stroke();
    }
    c.beginPath();c.arc(px(0),pz(0),16*sc,0,Math.PI*2);c.fillStyle='#365348';c.fill();
    c.strokeStyle='#638774';c.lineWidth=1;c.stroke();
  }
  function roadLabel(text,x,z,angle=0){
    const pr=project();ctx.save();ctx.translate(pr.x(x),pr.y(z));ctx.rotate(angle);
    label(text,0,0,'#d1dce4',12,650);ctx.restore();
  }
  function draw(){
    const s=getState();
    if(follow&&s){cx=s.x;cz=s.z;clamp();}
    const pr=project(),{scale:sc,x:px,y:pz}=pr;
    drawBase(pr);if(staticCtx)ctx.drawImage(base,0,0);
    // Names are the road classes defined in the simulation graph.
    roadLabel('Ring Road',0,320);roadLabel('Ring Road',320,-220,-Math.PI/2);
    roadLabel('Central Avenue',0,235,-Math.PI/2);roadLabel('Bazaar Road',-95,-160);
    if(zoom>1.35){roadLabel('Cross Street',-160,-235,-Math.PI/2);roadLabel('Cross Street',160,220,-Math.PI/2);}
    label('CENTRAL CHOWK',px(0),pz(0)+45*sc,'#b3c8c0',12,650);
    if(traffic)for(const sig of getSignals())circle(px(sig.x),pz(sig.z),2.5,sig.color);
    if(traffic)for(const o of getObstacles())circle(px(o.x),pz(o.z),2.4,['person','cow','dog'].includes(o.type)?'#d5a65d':'#99a9b9');
    if(s?.goal&&s.route?.length){
      ctx.beginPath();ctx.moveTo(px(s.x),pz(s.z));for(const p of s.route)ctx.lineTo(px(p.x),pz(p.z));
      ctx.strokeStyle='#0c2d56';ctx.lineWidth=14;ctx.stroke();ctx.strokeStyle='#4ba6ff';ctx.lineWidth=8;ctx.stroke();
    }
    if(pending?.route){
      ctx.beginPath();ctx.moveTo(px(s.x),pz(s.z));for(const p of pending.route.waypoints)ctx.lineTo(px(p.x),pz(p.z));
      ctx.strokeStyle='#1d749c';ctx.lineWidth=7;ctx.setLineDash([12,8]);ctx.stroke();ctx.setLineDash([]);
      pin(px(pending.route.destination.x),pz(pending.route.destination.z),'#32a4bf');
    }
    for(const p of DESTINATIONS){
      const x=px(p.x),y=pz(p.z),selected=s?.goal&&Math.hypot(s.goal.x-p.x,s.goal.z-p.z)<2;
      if(selected)continue;
      circle(x,y,8,'#15202a');circle(x,y,5,'#8fc3ed');label(p.name,x,y-18,'#d9e9f5',15,650);
    }
    if(s?.goal){
      const x=px(s.goal.x),y=pz(s.goal.z);pin(x,y,'#2c91f7');
      const dest=DESTINATIONS.find(p=>Math.hypot(s.goal.x-p.x,s.goal.z-p.z)<2);
      if(dest)label(dest.name,x,y-42,'#a9d7ff',15,700);
    }
    if(s){
      const x=px(s.x),y=pz(s.z);circle(x,y,19,'#4ba6ff33');ctx.save();ctx.translate(x,y);ctx.rotate(s.h);
      ctx.beginPath();ctx.moveTo(0,-17);ctx.lineTo(12,13);ctx.lineTo(0,8);ctx.lineTo(-12,13);ctx.closePath();
      ctx.strokeStyle='#f1f7ff';ctx.lineWidth=3;ctx.fillStyle='#238bff';ctx.stroke();ctx.fill();ctx.restore();
    }
    // North-up scale, actual remaining route distance, and current destination.
    ctx.fillStyle='#151b23';ctx.fillRect(14,W-46,120,32);ctx.strokeStyle='#e1e9f1';ctx.lineWidth=2;ctx.beginPath();
    const meters=zoom>1.8?50:100;ctx.moveTo(25,W-23);ctx.lineTo(25+meters*sc,W-23);ctx.stroke();
    ctx.fillStyle='#e1e9f1';ctx.textAlign='left';ctx.font='12px system-ui';ctx.fillText(meters+' m',25,W-33);
    label('N',W-28,26,'#e1e9f1',15,700);
    const distance=remainingDistance(s),dest=s?.goal?DESTINATIONS.find(p=>Math.hypot(p.x-s.goal.x,p.z-s.goal.z)<2):null;
    const status=pending?(pending.route?pending.name+' · '+Math.round(pending.route.length)+' m preview':'No road route available'):s?.goal?(dest?.name||'Road destination')+' · '+Math.round(distance)+' m remaining':choice&&s&&Math.hypot(s.x-choice.x,s.z-choice.z)<5?'Arrived · '+choice.name:'Choose a destination';
    if(status!==lastStatus){els.status.textContent=status;lastStatus=status;}
    const maneuver=nextManeuver(s),turnMeters=maneuver.distance===null?'':Math.round(maneuver.distance)+' m';
    const key=maneuver.kind+':'+turnMeters+':'+maneuver.text;
    if(key!==lastManeuver){lastManeuver=key;els.turn.textContent=({right:'↱',left:'↰',uturn:'↶',arrive:'↑',idle:'⌖'})[maneuver.kind];
      els.turnDistance.textContent=turnMeters||'Route preview';els.turnText.textContent=maneuver.text;}
    const road=getRoad(s),estimate=travelEstimate(s);
    els.road.textContent=road?'On '+road:'Not on a mapped road';
    els.destination.textContent=dest?.name||(s?.goal?'Road destination':'No active destination');
    els.eta.textContent=estimate;
    els.start.disabled=!pending?.route;els.cancel.disabled=!pending&&!s?.goal;
    els.cancel.textContent=pending?'Clear preview':'Cancel route';
    els.zoomLabel.textContent=Math.round(zoom*100)+'%';
    els.mini.hidden=zoom<=1;
    if(overview&&zoom>1){
      const m=mapProjection(els.mini.width,1,0,0),w=els.mini.width;
      overview.fillStyle='#15212c';overview.fillRect(0,0,w,w);
      overview.strokeStyle='#637d90';overview.lineWidth=2;
      for(const e of graph.edges){const a=graph.nodes[e.a],b=graph.nodes[e.b];overview.beginPath();overview.moveTo(m.x(a.x),m.y(a.z));overview.lineTo(m.x(b.x),m.y(b.z));overview.stroke();}
      overview.strokeStyle='#9dd2ff';overview.strokeRect(m.x(cx)-w/(zoom*2),m.y(cz)-w/(zoom*2),w/zoom,w/zoom);
      if(s){overview.fillStyle='#54abff';overview.beginPath();overview.arc(m.x(s.x),m.y(s.z),4,0,Math.PI*2);overview.fill();}
    }
  }
  canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;const p=convert(e);drag={...p,cx,cz,moved:false,id:e.pointerId};canvas.setPointerCapture?.(e.pointerId);});
  canvas.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;const p=convert(e),dx=p.x-drag.x,dy=p.y-drag.y;
    if(Math.hypot(dx,dy)>5)drag.moved=true;if(drag.moved){follow=false;els.follow.setAttribute('aria-pressed','false');const sc=project().scale;cx=drag.cx-dx/sc;cz=drag.cz+dy/sc;clamp();draw();}});
  canvas.addEventListener('pointerup',e=>{if(!drag||drag.id!==e.pointerId)return;const p=convert(e),moved=drag.moved;drag=null;if(moved)return;
    const pr=project();const found=DESTINATIONS.find(d=>Math.hypot(pr.x(d.x)-p.x,pr.y(d.z)-p.y)<20 || (Math.abs(pr.x(d.x)-p.x)<45&&Math.abs(pr.y(d.z)-14-p.y)<10));
    select(found||{name:'Road destination',...pr.world(p.x,p.y)});});
  canvas.addEventListener('pointercancel',()=>{drag=null});
  canvas.addEventListener('wheel',e=>{e.preventDefault();const p=convert(e);setZoom(zoom*(e.deltaY>0?.85:1.18),p.x,p.y)},{passive:false});
  els.plus.addEventListener('click',()=>setZoom(zoom*1.4));els.minus.addEventListener('click',()=>setZoom(zoom/1.4));els.fit.addEventListener('click',fit);
  els.follow.addEventListener('click',()=>{follow=!follow;els.follow.setAttribute('aria-pressed',String(follow));if(follow)zoom=Math.max(zoom,2);draw();});
  els.traffic.addEventListener('click',()=>{traffic=!traffic;els.traffic.setAttribute('aria-pressed',String(traffic));draw();});
  els.start.addEventListener('click',start);els.cancel.addEventListener('click',cancel);
  els.theme.addEventListener('click',()=>{const light=document.body.classList.toggle('map-light');els.theme.textContent=light?'Dark map':'Light map';els.theme.setAttribute('aria-pressed',String(light));draw();});
  els.search.addEventListener('input',populate);populate();
  return {draw,fit};
}
