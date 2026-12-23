import {createCabinMaterials} from './cabin-materials.js';
// TRINETRA cockpit. All coordinates use the brain's rear-axle frame:
// +Z forward, +X vehicle-left, +Y up. No assets or dependencies beyond Three.
const EYE = [-0.42, 1.47, 0.74];
const LOOK = [-0.37, 0.12, 16];
const FOV = 80;
const SCREEN_HZ = 8;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const numberOr = (value, alternative = 0) => Number.isFinite(value) ? value : alternative;

// Telemetry is derived only from the simulation's real state / controller.
export function cockpitTelemetry(state, command) {
  const v = state?.v;
  const gear = command?.gear ?? state?.gear;
  const gap = state?.gapNow;
  const limit = command?.speedLimit;
  const mode = typeof command?.state === 'string' && command.state
    ? command.state.replace(/_/g, ' ').slice(0, 22)
    : 'WAITING';
  const severity = /EMERGENCY|FALLBACK|BLOCKED|STUCK/.test(mode) ? 'danger'
    : /SLOWING|AVOIDING|REVERSING|SIGNAL WAIT/.test(mode) ? 'warn' : 'normal';
  return {
    speed: Number.isFinite(v) ? Math.round(Math.abs(v) * 3.6) : null,
    limit: Number.isFinite(limit) && limit > 0 ? Math.round(limit * 3.6) : null,
    gear: gear === -1 ? 'R' : gear === 0 ? 'N' : gear === 1 ? 'D' : '—',
    steer: clamp(numberOr(state?.steer), -0.6, 0.6),
    throttle: Number.isFinite(command?.throttle) ? clamp(command.throttle, 0, 1) : null,
    brake: Number.isFinite(command?.brake) ? clamp(command.brake, 0, 1) : null,
    clearance: Number.isFinite(gap) && gap >= 0 && gap < 99 ? gap : null,
    clear: Number.isFinite(gap) && gap >= 99,
    mode, severity,
    signal: ['red', 'amber', 'green'].includes(command?.signal?.phase) ? command.signal.phase : null,
    indicator: ['left', 'right'].includes(command?.indicator) ? command.indicator : null,
  };
}

function label(ctx, str, x, y, size = 14, color = '#9aafc0', weight = 500, align = 'left') {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px Arial,sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}
// Orient the road toward the vehicle's direction of travel; all positions
// use the same road basis, including the ego marker and nearby actors.
export function tabletRoadFrame(scene){
  const r=scene?.road;
  const hasRoad=Number.isFinite(r?.h)&&Number.isFinite(r?.x)&&Number.isFinite(r?.z);
  let heading=hasRoad?r.h:scene.h;
  if(Math.cos(scene.h-heading)<0)heading+=Math.PI;
  const sin=Math.sin(heading),cos=Math.cos(heading);
  const egoX=hasRoad?cos*(scene.x-r.x)-sin*(scene.z-r.z):0;
  return {egoX,turn:Math.atan2(Math.sin(scene.h-heading),Math.cos(scene.h-heading)),
    local(o){const dx=o.x-scene.x,dz=o.z-scene.z;return {x:egoX+cos*dx-sin*dz,z:sin*dx+cos*dz};}};
}
export function drawConsole(ctx,w,h,t,scene){
  const ink='#fafafa',muted='#c5c5c8',blue='#eeeef0',status=t.severity==='danger'?'#ff7373':t.severity==='warn'?'#ffbf6a':blue;
  const rect=(x,y,ww,hh,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,ww,hh);};
  const line=(pts,c,width=1)=>{if(!pts.length)return;ctx.strokeStyle=c;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(...pts[0]);for(const p of pts.slice(1))ctx.lineTo(...p);ctx.stroke();};
  const poly=(pts,c)=>{ctx.fillStyle=c;ctx.beginPath();ctx.moveTo(...pts[0]);for(const p of pts.slice(1))ctx.lineTo(...p);ctx.closePath();ctx.fill();};
  const valid=scene&&Number.isFinite(scene.x)&&Number.isFinite(scene.z)&&Number.isFinite(scene.h);
  // One full-width perception surface. Maps remain a separate existing control.
  rect(0,0,w,h,'#18181a');rect(0,0,w,27,'#101011');
  label(ctx,t.gear+'  ·  '+(t.limit===null?'LIMIT —':t.limit+' LIMIT'),12,18,10,muted,600);
  label(ctx,'TRINETRA',w-12,18,10,ink,700,'right');
  const half=Number.isFinite(scene?.halfWidth)?clamp(scene.halfWidth,3,15):null,lanes=Number.isFinite(scene?.lanes)?clamp(Math.round(scene.lanes),1,6):null;
  const frame=valid?tabletRoadFrame(scene):null;
  const project=(x,z)=>[w/2-x*Math.min(23,(w/2-15)/((half??7)+2))/(1+z/15),211-160*z/(z+15)];
  if(scene?.perceptionImage){ctx.drawImage(scene.perceptionImage,0,27,w,199);}
  else if(valid&&half&&lanes){
    ctx.save();ctx.beginPath();ctx.rect(0,27,w,199);ctx.clip();
    poly([project(-half,0),project(-half,65),project(half,65),project(half,0)],'#353538');
    for(const d of [-half,half])line([project(d,0),project(d,65)],'#727276',1.4);
    for(let l=1;l<lanes;l++){const x=-half+2*half*l/lanes;for(let d=0;d<62;d+=7)line([project(x,d),project(x,d+3.5)],'#101011',1.5);}
    const drawActualPath=(points,color,width)=>{let previous=null;for(const o of points||[]){if(!Number.isFinite(o?.x)||!Number.isFinite(o?.z)){previous=null;continue;}const p=frame.local(o);if(previous&&p.z>=0&&p.z<=65&&previous.z>=0&&previous.z<=65)line([project(previous.x,previous.z),project(p.x,p.z)],color,width);previous=p;}};
    drawActualPath([scene,...(scene.route||[])],'#92b5f4',2.5);drawActualPath(scene.plannedPath,blue,4);
    const nearby=(scene.actors||[]).filter(o=>Number.isFinite(o.x)&&Number.isFinite(o.z)).map(o=>({o,p:frame.local(o)})).filter(a=>a.p.z>=0&&a.p.z<65&&Math.abs(a.p.x)<half+4).sort((a,b)=>b.p.z-a.p.z);
    for(const {o,p} of nearby){
      const [x,y]=project(p.x,p.z),scale=1/(1+p.z/15),vehicle=['car','truck','auto','bike'].includes(o.type),ww=(o.type==='truck'?30:vehicle?20:9)*scale,hh=(vehicle?31:11)*scale;
      // A rear silhouette, shoulder and inset glass give each vehicle depth
      // without creating a second 3D scene or a second GPU renderer.
      if(vehicle){
        poly([[x-ww*.50,y],[x-ww*.50,y-hh*.56],[x-ww*.33,y-hh*.88],[x+ww*.33,y-hh*.88],[x+ww*.50,y-hh*.56],[x+ww*.50,y]],'#87939e');
        poly([[x-ww*.32,y-hh*.74],[x-ww*.40,y-hh*.48],[x+ww*.40,y-hh*.48],[x+ww*.32,y-hh*.74]],'#c7d0d6');
        rect(x-ww*.46,y-hh*.11,ww*.92,hh*.1,'#64717c');
      }else rect(x-ww/2,y-hh,ww,hh,o.type==='cone'?'#d5a065':'#a4a9ad');
    }
    const [egoPx]=project(frame.egoX,0);
    ctx.save();ctx.translate(egoPx,203);ctx.rotate(-frame.turn);
    poly([[-14,7],[-14,-6],[-9,-14],[9,-14],[14,-6],[14,7],[9,13],[-9,13]],'#dedee2');rect(-9,-9,18,8,'#738291');
    ctx.restore();ctx.restore();
  }
  // Quiet translucent speed/status card, outside the central driving lane.
  rect(9,34,117,63,'rgba(12,12,13,.94)');
  label(ctx,String(t.mode).replaceAll('_',' '),15,45,10,status,700);
  label(ctx,t.speed===null?'—':String(t.speed),15,77,35,ink,700);
  label(ctx,'km/h',16,91,10,muted,600);
  if(scene?.screenInteractive){
    rect(0,226,w,30,'#101011');rect(0,226,w,1,'#343437');
    for(const [i,name] of ['Maps','Sound','Ambient','Mirrors','Controls'].entries()){
      if(i)rect(i*w/5,234,1,14,'#424244');
      label(ctx,name,(i+.5)*w/5,246,12,ink,650,'center');
    }
    return;
  }
  rect(0,226,w,30,'#101011');rect(0,226,w,1,'#343437');label(ctx,'GAP '+(t.clear?'CLEAR':t.clearance===null?'—':t.clearance.toFixed(1)+' m'),12,245,11,muted,600);label(ctx,'THR '+(t.throttle===null?'—':Math.round(t.throttle*100)+'%'),190,245,11,muted,600);label(ctx,'BRAKE '+(t.brake===null?'—':Math.round(t.brake*100)+'%'),w-12,245,11,muted,600,'right');
}

function drawHud(ctx, w, h, t) {
  ctx.clearRect(0, 0, w, h);
  const color = t.severity === 'danger' ? '#ff847b' : t.severity === 'warn' ? '#f8d29b' : '#a3e8fa';
  // Edge strokes instead of a solid rectangle preserve the scene.
  ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.globalAlpha = .70;
  for (const x of [15, w - 15]) {
    const side = x < w / 2 ? 1 : -1;
    ctx.beginPath();ctx.moveTo(x + side * 18, 10);ctx.lineTo(x, 10);ctx.lineTo(x, 36);ctx.stroke();
    ctx.beginPath();ctx.moveTo(x, h - 36);ctx.lineTo(x, h - 10);ctx.lineTo(x + side * 18, h - 10);ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Short opaque shadow keeps HUD legible in both sky and dark backgrounds.
  ctx.shadowColor = 'rgba(5,14,22,.8)'; ctx.shadowBlur = 5;
  label(ctx, t.speed === null ? '—' : String(t.speed), w / 2, 57, 42, '#e6fbff', 700, 'center');
  label(ctx, 'km/h', w / 2, 72, 11, color, 600, 'center');
  label(ctx, t.mode, w / 2, 94, 13, color, 700, 'center');
  if (t.limit !== null) label(ctx, `LIM ${t.limit}`, w - 24, 29, 11, color, 600, 'right');
  ctx.shadowBlur = 0;
}

/**
 * Create a compact, rear-axle-local right-hand-drive cabin. It is not a
 * vehicle model replacement: only show it in cockpit view.
 */
export function createCockpit(THREE) {
  const group = new THREE.Group();
  group.name = 'TRINETRA cockpit';
  const mats = [];
  const geos = [];
  const textures = [];
  const material = (params) => {
    const m = new THREE.MeshStandardMaterial(params); mats.push(m); return m;
  };
  const basic = (params) => {
    const m = new THREE.MeshBasicMaterial(params); mats.push(m); return m;
  };
  const cabin=THREE.DataTexture?createCabinMaterials(THREE):null;
  const p=cabin?.presets||{};
  const dark = material({ color: 0x171b20, roughness: .88, metalness: .03 });
  const leather = material(p.leather||{ color: 0x363b40, roughness: .77, metalness: .02 });
  const dash = material({ color: 0x272c30, roughness: .85, metalness: .03 });
  const metal = material(p.alloy||{ color: 0xa69d8e, roughness: .37, metalness: .48 });
  const blackMetal = material(p.darkAlloy||{ color: 0x363b42, roughness: .40, metalness: .55 });
  const wheel = material(p.leather||{ color: 0x30363a, roughness: .69, metalness: .04 });
  const ceiling = material(p.alcantara||{ color: 0x34383b, roughness: 1 });
  const bezel = material({ color: 0x0d1014, roughness: .35, metalness: .24 });
  const stitching = material({color:0xa29b91,roughness:.85});
  const trim = basic({color:0x7999a5, toneMapped:false});
  const mirrorSurfaces=[];let glassMirrorColor=0xffffff;
  const glass = material({color:0x46535c,roughness:.17,metalness:.35});
  const walnut=material(p.walnut||{color:0x483025,roughness:.55});
  const carpet=material(p.carpet||{color:0x292626,roughness:.96});
  const mesh = (geo,mat,x=0,y=0,z=0,parent=group) => {
    const m = new THREE.Mesh(geo,mat);
    m.position.set(x,y,z);
    m.castShadow = false; m.receiveShadow = false;
    m.userData.visualOnly = true;
    parent.add(m); geos.push(geo); return m;
  };
  const box = (w,h,d,mat,x,y,z,parent=group) => mesh(new THREE.BoxGeometry(w,h,d),mat,x,y,z,parent);
  const part = (points,d,bevel,mat,x,y,z,parent=group)=>{
    const shape=new THREE.Shape();
    shape.moveTo(...points[0]);
    for(const p of points.slice(1))p.length===4?shape.quadraticCurveTo(...p):shape.lineTo(...p);
    const geo=new THREE.ExtrudeGeometry(shape,{depth:d,bevelEnabled:bevel>0,bevelThickness:bevel,bevelSize:bevel,bevelSegments:3,curveSegments:8});
    geo.translate(0,0,-d/2);return mesh(geo,mat,x,y,z,parent);
  };
  const roundedBox = (w,h,d,r,mat,x,y,z,parent=group) => {
    const a=w/2,b=h/2;r=Math.max(.001,Math.min(r,a-.001,b-.001));
    return part([[-a+r,-b],[a-r,-b],[a,-b,a,-b+r],[a,b-r],[a,b,a-r,b],[-a+r,b],[-a,b,-a,b-r],[-a,-b+r],[-a,-b,-a+r,-b]],d,Math.min(.008,r*.35,d*.25),mat,x,y,z,parent);
  };
  // Rounded pillars follow an actual curved windscreen silhouette.
  const frame=(a,b,w,d,mat)=>{
    const from=new THREE.Vector3(...a),to=new THREE.Vector3(...b),dir=to.clone().sub(from),center=from.clone().add(to).multiplyScalar(.5);
    const m=roundedBox(w,dir.length(),d,Math.min(w,d)*.34,mat,center.x,center.y,center.z);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());return m;
  };
  const tube=(points,r,mat,parent=group,segments=20,closed=false)=>{
    if(!THREE.CatmullRomCurve3||!THREE.TubeGeometry)return null;
    const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)),closed);
    return mesh(new THREE.TubeGeometry(curve,segments,r,segments>=48?12:8,closed),mat,0,0,0,parent);
  };
  // Sculpted dashboard: continuous cross sections, tapered ends and rounded front.
  // Plates are intentionally shallower toward passengers, leaving the windscreen open.
  const shelf=(y,z,w,h,d,mat)=>{
    if(!THREE.BufferGeometry||!THREE.Float32BufferAttribute)return roundedBox(w,h,d,.08,mat,0,y,z);
    const rings=24,sides=16,positions=[],uv=[],indices=[];
    for(let ix=0;ix<=rings;ix++){
      const s=ix/rings*2-1,abs=Math.abs(s),taper=Math.max(.07,Math.min(1,(1-abs)*9));
      const crest=-.045*abs**3, bow=.14*abs**2;
      for(let k=0;k<sides;k++){
        const a=k/sides*Math.PI*2,cy=Math.cos(a),sz=Math.sin(a);
        positions.push(s*w/2,y+crest+h*.5*cy*taper,z+bow+d*.5*sz*taper);
        uv.push(ix/rings,k/sides);
      }
    }
    for(let i=0;i<rings;i++)for(let k=0;k<sides;k++){
      const a=i*sides+k,b=i*sides+(k+1)%sides,c=a+sides,e=b+sides;
      indices.push(a,b,c,b,e,c);
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(indices);geo.computeVertexNormals();
    // Surface winding is outward; matching material is two-sided for thin end caps.
    return mesh(geo,mat);
  };
  shelf(1.065,1.98,2.04,.32,.64,dash);
  shelf(.905,1.94,1.99,.26,.55,dark);
  shelf(1.103,1.804,1.96,.046,.30,walnut);
  shelf(1.054,1.785,1.93,.043,.27,blackMetal);
  shelf(.991,1.79,1.91,.065,.25,bezel);
  const trimPath=[[-.92,1.026,1.83],[-.64,1.047,1.735],[0,1.052,1.666],[.64,1.047,1.735],[.92,1.026,1.83]];
  tube(trimPath,.006,trim,group,28);
  for(const sx of [-.72,.72]){
    for(let i=0;i<4;i++)roundedBox(.27,.009,.018,.004,metal,sx,.975+i*.012,1.682+.075*Math.abs(sx));
    roundedBox(.022,.035,.022,.006,blackMetal,sx,.995,1.724);
  }
  tube([[-.94,1.18,1.95],[-.57,1.209,1.86],[0,1.224,1.78],[.57,1.209,1.86],[.94,1.18,1.95]],.003,stitching,group,32);
  // Low, broad nose underneath glazing, sculpted rather than a floating slab.
  shelf(.90,2.87,1.94,.15,1.35,dash);
  // Thin windscreen seals, headliner brow and covered pillar bases.
  for(const side of [-1,1]){
    const a=[side*1.025,1.02,2.27],b=[side*.89,1.91,1.65];
    frame(a,b,.065,.074,ceiling);
    tube([[side*1.00,1.03,2.28],[side*.97,1.30,2.10],[side*.92,1.61,1.84],[side*.86,1.92,1.65]],.014,bezel,group,16);
    const lower=roundedBox(.68,.40,.105,.09,dark,side*1.04,.86,1.47);lower.rotation.y=Math.PI/2;
    const inset=roundedBox(.57,.22,.055,.06,leather,side*1.005,.92,1.45);inset.rotation.y=Math.PI/2;
    frame([side*.995,1.095,2.22],[side*1.00,1.095,.64],.060,.07,dash);
    const rail=roundedBox(.72,.045,.05,.014,metal,side*.975,1.081,1.47);rail.rotation.y=Math.PI/2;
    const arm=roundedBox(.43,.075,.12,.032,leather,side*.947,.855,1.22);arm.rotation.y=Math.PI/2;
    const handle=roundedBox(.14,.039,.053,.013,metal,side*.970,.970,1.49);handle.rotation.y=Math.PI/2;
    const pocket=roundedBox(.38,.11,.05,.025,bezel,side*1.00,.65,1.34);pocket.rotation.y=Math.PI/2;
    tube([[side*.974,1.035,1.08],[side*.96,1.033,1.46],[side*.98,1.032,1.82]],.004,trim,group,12);
    for(let i=0;i<3;i++){
      const sw=roundedBox(.028,.016,.04,.007,blackMetal,side*.935,.908,1.23+i*.055);sw.rotation.y=Math.PI/2;
    }
    // Aerodynamic mirror shell and dark reflective glass; no fake scenery.
    const mir=roundedBox(.255,.105,.09,.045,dash,side*1.12,1.17,1.80);mir.rotation.y=side*.15;
    const lens=roundedBox(.226,.077,.008,.034,glass,side*1.12,1.17,1.747);lens.rotation.y=side*.15;
    const reflection=mesh(new THREE.PlaneGeometry(.212,.065),basic({color:glassMirrorColor,toneMapped:false,fog:false}),side*1.12,1.17,1.736);
    reflection.rotation.y=Math.PI+side*.15;reflection.visible=false;
    reflection.geometry.type='MirrorPlane';
    mirrorSurfaces.push({plane:reflection,x:side*1.18,y:1.17,z:1.75,side});
    tube([[side*.96,1.11,1.88],[side*1.06,1.14,1.82]],.022,dark,group,5);
  }
  frame([-.89,1.91,1.65],[.89,1.91,1.65],.065,.065,ceiling);
  // A gently curved brow instead of a low roof plane blocking the road.
  shelf(1.938,1.34,1.83,.060,.58,ceiling);
  for(const x of [-.47,.47])roundedBox(.54,.22,.025,.036,ceiling,x,1.901,1.42).rotation.x=Math.PI/2-.12;
  roundedBox(.23,.045,.19,.028,dark,0,1.884,1.38);
  frame([0,1.89,1.69],[0,1.776,1.80],.026,.026,dark);
  roundedBox(.305,.066,.034,.027,bezel,0,1.767,1.82);
  roundedBox(.281,.048,.006,.020,glass,0,1.767,1.795);
  const innerMirror=mesh(new THREE.PlaneGeometry(.259,.041),basic({color:glassMirrorColor,toneMapped:false,fog:false}),0,1.767,1.787);
  innerMirror.rotation.y=Math.PI;innerMirror.visible=false;
  innerMirror.geometry.type='MirrorPlane';
  mirrorSurfaces.unshift({plane:innerMirror,x:0,y:1.64,z:-.86,side:0});
  box(2.15,.10,2.66,carpet,0,.34,1.14);
  roundedBox(2.14,.82,.09,.045,dark,0,.735,2.13);
  for(const side of [-1,1]) {
    box(.095,.79,2.55,dark,side*1.052,.745,1.13);
    roundedBox(.075,.12,1.80,.028,leather,side*1.018,.49,1.16);
    const mat=roundedBox(.57,.60,.018,.055,dark,side*.48,.40,1.72);
    mat.rotation.x=Math.PI/2;
    roundedBox(.58,.18,.065,.025,leather,side*.49,.66,2.065);
  }
  box(2.06,.12,.30,dash,0,1.06,2.21);
  // Contoured seats and center-console trim.
  for(const x of [-.50,.50]){
    roundedBox(.53,.17,.66,.075,leather,x,.59,.97);
    const back=roundedBox(.51,.66,.16,.14,leather,x,.91,.55);back.rotation.x=-.11;
    roundedBox(.26,.18,.13,.075,leather,x,1.35,.51);
    for(const side of[-1,1]){
      roundedBox(.075,.13,.58,.034,dark,x+side*.215,.685,.96);
      tube([[x+side*.17,.68,.69],[x+side*.19,.69,.98],[x+side*.17,.68,1.25]],.002,stitching,group,12);
    }
  }
  roundedBox(.35,.36,.89,.085,dark,0,.68,1.27);
  const deck=roundedBox(.32,.82,.035,.058,walnut,0,.86,1.27);deck.rotation.x=Math.PI/2;
  const tray=roundedBox(.255,.30,.028,.035,bezel,0,.883,1.48);tray.rotation.x=Math.PI/2;
  const charger=roundedBox(.185,.235,.035,.028,leather,0,.898,1.50);charger.rotation.x=Math.PI/2;
  for(const z of [1.13,.96]){
    mesh(new THREE.CylinderGeometry(.069,.065,.019,28),bezel,0,.894,z);
    const ring=mesh(new THREE.TorusGeometry(.073,.004,6,32),blackMetal,0,.905,z);ring.rotation.x=-Math.PI/2;
  }
  roundedBox(.32,.12,.30,.06,leather,0,.91,.81);
  // Wheel: shaped cushioned rim with grip seams, a sculpted horn pad, metallic
  // spoke insets, thumb controls and realistic recessed switch pods.
  const column=mesh(new THREE.CylinderGeometry(.055,.075,.25,16),dark,-.42,1.08,1.82);
  column.rotation.x=Math.PI/2;
  const hub=new THREE.Group();hub.name='Steering wheel tilt';hub.position.set(-.42,1.085,1.66);hub.rotation.x=.23;group.add(hub);
  const spin=new THREE.Group();spin.name='Steering wheel rotation';hub.add(spin);
  // Continuous closed leather rim with softly flattened lower profile.
  const rimPath=[[0,.201,0],[-.106,.175,0],[-.182,.107,0],[-.210,.012,0],[-.181,-.104,0],[-.104,-.158,0],[0,-.161,0],[.104,-.158,0],[.181,-.104,0],[.210,.012,0],[.182,.107,0],[.106,.175,0]];
  const rim=tube(rimPath,.028,wheel,spin,64,true)||mesh(new THREE.TorusGeometry(.202,.031,12,56),wheel,0,0,0,spin);
  rim.name='Main steering rim';
  if(THREE.SphereGeometry){
    for(const sign of [-1,1]){

      // Subtle leather grip join seams rather than a glowing decorative ring.
      tube([[sign*.183,.100,-.021],[sign*.200,.101,-.030],[sign*.220,.104,-.022]],.0027,stitching,spin,8);
    }
  }
  part([[-.085,.046],[-.067,.080,.0,.077],[.067,.080],[.085,.046],[.058,-.046],[.020,-.075,-.020,-.075],[-.058,-.046],[-.085,.046]],.055,.018,leather,0,0,-.022,spin);
  for(const sign of [-1,1]){
    part([[sign*.06,.046],[sign*.187,.056],[sign*.194,.013],[sign*.08,-.036],[sign*.06,.046]],.032,.011,blackMetal,0,0,-.008,spin);
    const pod=roundedBox(.091,.049,.014,.017,bezel,sign*.129,.024,-.036,spin);pod.rotation.z=sign*.10;
    const scroll=mesh(new THREE.CylinderGeometry(.013,.013,.032,14),metal,sign*.137,.027,-.050,spin);scroll.rotation.z=Math.PI/2;
    for(let k=0;k<2;k++)roundedBox(.012,.014,.007,.005,blackMetal,sign*(.101+.064*k),.025,-.048,spin);
    tube([[sign*.074,-.044,-.040],[sign*.108,-.028,-.038],[sign*.175,-.001,-.025]],.004,metal,spin,10);
    // Grip seam near transition between smooth lower and padded upper rim.
    tube([[sign*.163,-.112,-.024],[sign*.174,-.116,-.027],[sign*.187,-.133,-.018]],.003,stitching,spin,7);
  }
  part([[-.058,-.038],[.058,-.038],[.069,-.151],[.028,-.186],[-.028,-.186],[-.069,-.151],[-.058,-.038]],.035,.012,bezel,0,0,-.003,spin);
  tube([[-.047,-.066,-.036],[-.054,-.145,-.034],[-.022,-.172,-.035],[.022,-.172,-.035],[.054,-.145,-.034],[.047,-.066,-.036]],.004,metal,spin,18);
  // Screen is subtly raised from dash. Fine aluminum rim and dark bezel.
  roundedBox(.440,.244,.021,.023,metal,.095,1.151,1.609);
  roundedBox(.431,.236,.015,.019,bezel,.095,1.151,1.599);
  roundedBox(.072,.096,.067,.020,blackMetal,.095,1.031,1.650);
  const useCanvas = typeof document !== 'undefined' && typeof document.createElement === 'function';
  function display(width,height,planeW,planeH,x,y,z,transparent) {
    if(!useCanvas) return null;
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d');if(!ctx) return null;
    const tex=new THREE.CanvasTexture(canvas);
    if(THREE.SRGBColorSpace) tex.colorSpace=THREE.SRGBColorSpace;
    tex.generateMipmaps=!transparent;
    tex.minFilter=transparent?THREE.LinearFilter:THREE.LinearMipmapLinearFilter;tex.magFilter=THREE.LinearFilter;
    tex.anisotropy=transparent?1:2;
    textures.push(tex);
    const m=basic({map:tex,transparent,depthWrite:!transparent,toneMapped:false,fog:false});
    const plane=mesh(new THREE.PlaneGeometry(planeW,planeH),m,x,y,z);
    plane.rotation.y=Math.PI;
    if(transparent) plane.renderOrder=4;
    return {ctx,tex,width,height,plane};
  }
  const screen=display(960,512,.420,.224,.095,1.151,1.586,false);
  const hud=display(320,112,.39,.137,-.42,1.39,2.31,true);
  // Fallback panel remains physically plausible without DOM/canvas.
  if(!screen) box(.420,.224,.005,bezel,.095,1.151,1.583);

  let visible=false, dirty=true, elapsed=0, drawnSignature='',drawnScene=null;
  group.visible=false;
  function setVisible(value) {
    const next=!!value;
    if(next&&!visible)dirty=true;
    visible=next;group.visible=next;
  }
  function update(state,command,dt=0,forceTelemetry=false,scene=null) {
    if(!visible)return;
    const delta=clamp(numberOr(dt),0,.1);
    const wanted=-clamp(numberOr(state?.steer),-.6,.6)*3.4;
    const blend=1-Math.exp(-12*delta);
    spin.rotation.z=delta>0?spin.rotation.z+(wanted-spin.rotation.z)*blend:wanted;
    elapsed+=delta;
    if(!dirty&&!forceTelemetry&&elapsed<1/SCREEN_HZ)return;
    elapsed=0;dirty=false;
    const t=cockpitTelemetry(state,command);
    // Small rounding in signature avoids re-uploading textures for tiny
    // control noise which cannot change the visible number/bar width.
    const signature=JSON.stringify({...t,steer:undefined,throttle:t.throttle===null?null:Math.round(t.throttle*100),
      brake:t.brake===null?null:Math.round(t.brake*100),clearance:t.clearance===null?null:t.clearance.toFixed(1)});
    const telemetryChanged=signature!==drawnSignature;
    if(!telemetryChanged&&scene===drawnScene)return;
    drawnSignature=signature;drawnScene=scene;
    if(screen){screen.ctx.save();screen.ctx.scale(screen.width/480,screen.height/256);drawConsole(screen.ctx,480,256,t,scene);screen.ctx.restore();screen.tex.needsUpdate=true;}
    if(hud&&telemetryChanged){drawHud(hud.ctx,hud.width,hud.height,t);hud.tex.needsUpdate=true;}
  }
  function cameraPose(aspect=16/9){
    const narrow=clamp((1.25-aspect)/.69,0,1);
    return {position:new THREE.Vector3(EYE[0]+.14*narrow,EYE[1],EYE[2]),target:new THREE.Vector3(LOOK[0]+1.12*narrow,LOOK[1],LOOK[2]),fov:FOV+34*narrow};
  }
  function dispose(){
    group.removeFromParent?.();cabin?.dispose();geos.forEach(g=>g.dispose());mats.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
  }
  return {group,setVisible,update,cameraPose,dispose,screenMesh:screen?.plane,hudMesh:hud?.plane,mirrorSurfaces,
    setAmbient(color){trim.color.setHex(color)},
    mirrorTexture(i,tex,brightness=1){
      const face=mirrorSurfaces[i]?.plane;if(!face)return;
      face.visible=!!tex;
      if(face.material.map!==tex){face.material.map=tex;face.material.needsUpdate=true;}
      face.material.color.setRGB(brightness,brightness,brightness);
    }};
}
