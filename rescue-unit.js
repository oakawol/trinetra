import * as T from 'three';

// Local +Z points forward. Side profiles use [longitudinal position, height].
export function buildRescue(){
  const unit=new T.Group(), wheels=[],lamps=[];
  unit.visible=false;
  const finish=(color,metalness=.1,roughness=.35)=>new T.MeshStandardMaterial({color,metalness,roughness});
  const pearl=finish(0xbabdc2,.45,.25),glass=finish(0x101319,.72,.17),trim=finish(0x17191b,.42),rubber=finish(0x090909,0,.88),alloy=finish(0x999da2,.78,.21);
  const led=new T.MeshBasicMaterial({color:0xffffff});
  function mesh(g,m,x=0,y=0,z=0,parent=unit){
    const o=new T.Mesh(g,m);o.position.set(x,y,z);parent.add(o);return o;
  }
  function profile(points,width,mat,r=.01,x=0){
    const shape=new T.Shape(points.map(([z,y])=>new T.Vector2(z,y)));
    shape.closePath();
    const geo=new T.ExtrudeGeometry(shape,{depth:width,bevelThickness:r,bevelSize:r,bevelSegments:5});
    geo.translate(0,0,-width/2).rotateY(-Math.PI/2);
    return mesh(geo,mat,x);
  }
  function slab(w,h,d,x,y,z,m,r=.012){
    return profile([[-d/2,0],[d/2,0],[d/2,h],[-d/2,h]],w,m,r,x).translateY(y-h/2).translateZ(z);
  }
  profile([[-2.46,.56],[2.46,.56],[2.45,1.06],[2.3,1.19],[1.94,1.29],[1.29,2.12],[1.04,2.26],[.72,2.31],[-2.31,2.31],[-2.46,2.16]],1.76,pearl,.136);
  slab(1.87,.18,5,0,.46,0,trim,.065);
  slab(1.78,.37,.08,0,.92,2.57,glass,.05);
  slab(1.79,.033,.04,0,1.04,2.665,led);
  slab(1.49,.09,.05,0,.49,2.59,alloy);
  const windshield=slab(1.74,.99,.05,0,1.806,1.79,finish(0x13171c,.24,.29),.038);
  windshield.geometry.translate(0,-.495,0);
  windshield.position.y=1.806;
  windshield.rotation.x=-.666;
  slab(1.46,.08,.27,0,2.49,.82,trim,.038);
  slab(1.2,.05,1.36,0,2.46,-1.26,alloy,.06);
  for(const side of [-1,1]){
    const lamp=finish(0x444444);lamp.emissive.setHex(0xffffff);lamps.push(lamp);
    slab(.57,.073,.26,.39*side,2.57,.82,lamp,.03);
    profile([[.62,1.36],[1.99,1.36],[1.34,2.16],[.62,2.16]],.016,glass,.025,side*1.015);
    slab(.024,.66,2.58,side*1.017,1.81,-.92,glass,.048);
    slab(.018,.41,.119,side*1.084,1.81,-1.53,pearl);
    slab(.018,.119,.41,side*1.084,1.81,-1.53,pearl);
    slab(.018,.058,4.81,side*1.02,1.09,0,trim);
    slab(.025,.049,.22,side*1.03,1.23,.82,trim);
    slab(.01,1.43,.012,side*1.021,1.37,.5,alloy,.002);
    slab(.19,.19,.23,side*1.117,1.49,1.76,glass,.046);
    slab(.06,.71,.085,side*.933,1.29,-2.535,trim,.04);
    slab(.033,.56,.04,side*.954,1.3,-2.605,lamp);
    slab(.21,.04,.033,side*.75,.94,2.663,led);
    slab(.8,.62,.03,side*.449,1.8,-2.605,glass,.025);
    slab(.8,.048,.025,side*.45,1.09,-2.61,trim);
    for(const z of [-1.67,1.68]){
      const wheel=new T.Group();unit.add(wheel);wheels.push(wheel);
      wheel.position.set(side*.986,.414,z);
      const disc=(r,w,x,m)=>mesh(new T.CylinderGeometry(r,r,w,40),m,side*x,0,0,wheel).rotateZ(Math.PI/2);
      disc(.414,.235,0,rubber);disc(.282,.024,.12,alloy);disc(.241,.026,.122,glass);
      for(let i=0;i<5;i++)mesh(new T.BoxGeometry(.022,.475,.044),alloy,side*.14,0,0,wheel).rotation.x=i*Math.PI/5;
      disc(.097,.033,.152,trim);disc(.06,.035,.158,alloy);
    }
  }
  const c=document.createElement('canvas');c.width=1024;c.height=180;
  const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.font='600 104px Arial';ctx.textAlign='center';ctx.fillText('AMBULANCE',512,130);
  const decal=new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false});
  for(const side of [-1,1])mesh(new T.PlaneGeometry(1.73,.31),decal,side*1.08,1.8,-.37).rotation.y=side*Math.PI/2;

  const shadowCanvas=document.createElement('canvas');shadowCanvas.width=shadowCanvas.height=128;
  const g=shadowCanvas.getContext('2d'),fade=g.createRadialGradient(64,64,16,64,64,64);
  fade.addColorStop(0,'rgba(0,0,0,.85)');fade.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=fade;g.fillRect(0,0,128,128);
  mesh(new T.PlaneGeometry(3.9,7.8),new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false}),0,.039,0).rotation.x=-Math.PI/2;
  const motion=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {unit,roll(distance,t){
    for(const w of wheels)w.rotation.x=distance/.414;
    lamps.forEach((m,i)=>m.emissiveIntensity=.38+(motion ? .35*Math.sin(14*Math.PI*t+i*Math.PI):0));
  }};
}

