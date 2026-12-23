// Heading-up local view of the exact simulator graph. No geographic tiles.
import {DESTINATIONS,nextManeuver} from './navigation-map.js';

const SHADES={ground:'#142531',roof:'#2e4654',minor:'#506270',major:'#7b8e9b',market:'#667683',casing:'#1a2934',route:'#5cb6ff',routeEdge:'#113e64'};
const roadNames={Avenue:'Central Avenue',Bazaar:'Bazaar Road','Ring Road':'Ring Road','Central Chowk':'Central Chowk','Cross Street':'Cross Street'};
const finitePoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z);
export function tabletMapProjection(rect,pose,range=95){
  const h=(Number.isFinite(pose.h)?pose.h:0)+(pose.v<-.2?Math.PI:0),ch=Math.cos(h),sh=Math.sin(h);
  const scale=Math.min(rect.w/(range*1.15),rect.h/(range*1.35));
  const ox=rect.x+rect.w*.5,oy=rect.y+rect.h*.72;
  function project(x,z){const dx=x-pose.x,dz=z-pose.z;return {x:ox+(dx*ch-dz*sh)*scale,y:oy-(dx*sh+dz*ch)*scale};}
  function unproject(x,y){const lateral=(x-ox)/scale,forward=(oy-y)/scale;return {x:pose.x+lateral*ch+forward*sh,z:pose.z-lateral*sh+forward*ch};}
  return {project,unproject,scale,ox,oy};
}
export function tabletMapRange(maneuver){
  // Keep a nearby turn legible; do not zoom out to display a remote endpoint.
  const d=maneuver?.distance;
  return Number.isFinite(d)?Math.max(48,Math.min(145,d*1.4+44)):92;
}
export function drawTabletNavigation(ctx,rect,sample){
  const {x,y,w,h}=rect;
  if(!ctx||!(w>0&&h>0))return;
  ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
  ctx.fillStyle=SHADES.ground;ctx.fillRect(x,y,w,h);
  if(!finitePoint(sample)||!sample.graph?.nodes||!sample.graph?.edges){ctx.restore();return;}
  const route=Array.isArray(sample.route)?sample.route.filter(finitePoint):[],goal=finitePoint(sample.goal)?sample.goal:null;
  const maneuver=nextManeuver({...sample,route,goal});
  const {project,scale,ox,oy}=tabletMapProjection(rect,sample,tabletMapRange(maneuver));
  const displayUnit=Math.max(.6,Math.min(1.5,w/150));
  const inside=(p,pad=0)=>p.x>=x-pad&&p.x<=x+w+pad&&p.y>=y-pad&&p.y<=y+h+pad;
  const trace=points=>{ctx.beginPath();for(let i=0;i<points.length;i++){const p=points[i];if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);}};
  const dot=(p,r,c)=>{ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);ctx.fillStyle=c;ctx.fill();};
  const text=(value,p,size=9,color='#dce9f3')=>{
    ctx.font='600 '+Math.round(size*displayUnit)+'px system-ui,sans-serif';ctx.textAlign='left';ctx.textBaseline='middle';
    ctx.lineWidth=3*displayUnit;ctx.strokeStyle=SHADES.ground;ctx.strokeText(value,p.x,p.y);ctx.fillStyle=color;ctx.fillText(value,p.x,p.y);
  };
  ctx.lineCap='round';ctx.lineJoin='round';
  for(const b of sample.buildings||[]){
    if(!finitePoint(b))continue;
    const p=project(b.x,b.z),rx=b.halfW??b.r,rz=b.halfD??b.r;
    if(!Number.isFinite(rx)||!Number.isFinite(rz)||!inside(p,(rx+rz)*scale))continue;
    if(Math.abs(b.x)+Math.abs(b.z)<.01){dot(p,Math.min(rx,rz)*scale,'#36594c');continue;}
    trace([project(b.x-rx,b.z-rz),project(b.x+rx,b.z-rz),project(b.x+rx,b.z+rz),project(b.x-rx,b.z+rz)]);
    ctx.closePath();ctx.fillStyle=SHADES.roof;ctx.fill();
  }
  const roads=[];
  for(const edge of sample.graph.edges){
    const a=sample.graph.nodes[edge.a],b=sample.graph.nodes[edge.b];
    if(!finitePoint(a)||!finitePoint(b))continue;
    const p=project(a.x,a.z),q=project(b.x,b.z),pad=16*displayUnit;
    if(Math.max(p.x,q.x)<x-pad||Math.min(p.x,q.x)>x+w+pad||Math.max(p.y,q.y)<y-pad||Math.min(p.y,q.y)>y+h+pad)continue;
    const width=Math.max(2*displayUnit,(edge.halfWidth||5)*2*scale),major=edge.district==='Avenue'||edge.district==='Ring Road';
    roads.push({p,q,width,color:major?SHADES.major:edge.district==='Bazaar'?SHADES.market:SHADES.minor,edge});
  }
  for(const casing of [true,false])for(const r of roads){
    trace([r.p,r.q]);ctx.strokeStyle=casing?SHADES.casing:r.color;ctx.lineWidth=r.width+(casing?2*displayUnit:0);ctx.stroke();
  }
  if(route.length){
    trace([{x:ox,y:oy},...route.map(p=>project(p.x,p.z))]);
    ctx.strokeStyle=SHADES.routeEdge;ctx.lineWidth=7*displayUnit;ctx.stroke();
    ctx.strokeStyle=SHADES.route;ctx.lineWidth=4*displayUnit;ctx.stroke();
  }
  // At most one nearby major-road label and two visible POI names.
  const major=roads.find(r=>r.edge.district!=='Cross Street'&&roadNames[r.edge.district]&&inside({x:(r.p.x+r.q.x)*.5,y:(r.p.y+r.q.y)*.5},-11));
  if(major)text(roadNames[major.edge.district],{x:Math.min(x+w-56*displayUnit,(major.p.x+major.q.x)*.5+3),y:(major.p.y+major.q.y)*.5-6*displayUnit},8,'#bdced8');
  let shown=0;
  for(const d of DESTINATIONS){
    const p=project(d.x,d.z);
    if(shown>=2||!inside(p,-12)||(goal&&Math.hypot(goal.x-d.x,goal.z-d.z)<2))continue;
    dot(p,2*displayUnit,'#a9d8f3');text(d.name,{x:Math.min(p.x+4,x+w-53*displayUnit),y:p.y-6*displayUnit},8);shown++;
  }
  if(goal){
    const p=project(goal.x,goal.z);
    if(inside(p)){dot(p,4.6*displayUnit,'#d8f1ff');dot(p,2.7*displayUnit,'#338cc8');}
  }
  const r=6*displayUnit;
  trace([{x:ox,y:oy-r*1.15},{x:ox+r*.74,y:oy+r*.8},{x:ox,y:oy+r*.48},{x:ox-r*.74,y:oy+r*.8}]);
  ctx.closePath();ctx.fillStyle='#3c9fff';ctx.strokeStyle='#f0f9ff';ctx.lineWidth=1.5*displayUnit;ctx.stroke();ctx.fill();
  if(maneuver.distance!==null){
    const direction=({right:'RIGHT',left:'LEFT',uturn:'U-TURN',arrive:'AHEAD'})[maneuver.kind];
    ctx.fillStyle='#13293be8';ctx.fillRect(x+4*displayUnit,y+4*displayUnit,w-8*displayUnit,14*displayUnit);
    text(direction+'  '+Math.round(maneuver.distance)+' m',{x:x+7*displayUnit,y:y+11*displayUnit},9,'#c9e8ff');
  }
  ctx.restore();
}
