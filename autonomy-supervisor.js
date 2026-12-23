// Independent guard for the fictional browser simulation; not vehicle-control
// software or evidence of real-world safety. No privileged NPC state is used.
const finite = Number.isFinite;
const clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const angle=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const poseOK=p=>p&&['x','z','h'].every(k=>finite(p[k]));
const cmdOK=c=>c&&[-1,0,1].includes(c.gear)&&['throttle','brake','steer'].every(k=>finite(c[k]));
const stop=(c={})=>({...c,gear:0,throttle:0,brake:1,steer:0,horn:false,rpm:800});
export function captureSupervisorScan(scan,pose,time,mount=1.49){
  if(!Array.isArray(scan)||!poseOK(pose)||!finite(time)||!finite(mount))return null;
  const ox=pose.x+mount*Math.sin(pose.h),oz=pose.z+mount*Math.cos(pose.h),points=[];
  for(const p of scan.slice(0,720)){
    if(!p||!finite(p.a)||!finite(p.d)||p.d<0||p.d>36)continue;
    if((p.vx!=null&&!finite(p.vx))||(p.vz!=null&&!finite(p.vz)))continue;
    points.push({x:ox+p.d*Math.sin(pose.h+p.a),z:oz+p.d*Math.cos(pose.h+p.a),vx:p.vx??0,vz:p.vz??0,id:p.id,type:p.type});
  }
  // An empty valid scan is distinct from failed/malformed data.
  return scan.length&&!points.length?null:{time,points};
}
function local(pose,wx,wz){
  const x=wx-pose.x,z=wz-pose.z,ch=Math.cos(pose.h),sh=Math.sin(pose.h);
  return {x:x*ch-z*sh,z:x*sh+z*ch};
}
function segmentIntersects(ax,az,bx,bz,car,pad){
  const dx=bx-ax,dz=bz-az;let lo=0,hi=1;
  for(const [a,d,min,max] of [[ax,dx,-car.halfWidth-pad,car.halfWidth+pad],[az,dz,-car.rear-pad,car.front+pad]]){
    if(Math.abs(d)<1e-10){if(a<min||a>max)return false;continue;}
    const t1=(min-a)/d,t2=(max-a)/d;
    lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));if(lo>hi)return false;
  }
  return true;
}
const interp=(a,b,t)=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,h:a.h+angle(a.h,b.h)*t});
/** Test a time-matched sweep, not independent spatial paths. World points
 * are observed surface returns propagated by their measured velocity only. */
export function sweptObserved(before,after,points,car,t0,t1,{margin=.04}={}){
  if(!poseOK(before)||!poseOK(after)||!finite(t0)||!finite(t1)||t1<t0)return {blocked:true,reason:'invalid sweep'};
  const dist=Math.hypot(after.x-before.x,after.z-before.z),yaw=angle(before.h,after.h);
  const radius=Math.hypot(car.halfWidth,Math.max(car.front,car.rear));
  const n=Math.max(1,Math.ceil((dist+Math.abs(yaw)*radius)/.25));
  if(!finite(n)||n>2048)return {blocked:true,reason:'invalid sweep'};
  for(const p of points){
    if(![p.x,p.z,p.vx,p.vz].every(finite))continue;
    const a0=local(before,p.x+p.vx*t0,p.z+p.vz*t0);
    if(Math.hypot(a0.x,a0.z)>radius+dist+Math.hypot(p.vx,p.vz)*(t1-t0)+margin)continue;
    const a1=local(after,p.x+p.vx*t1,p.z+p.vz*t1);
    // Already-touching noisy returns: allow genuine retreat, not a new
    // penetration. Inside points use signed depth so exit can be gradual.
    const signed=q=>Math.max(Math.abs(q.x)-car.halfWidth,q.z-car.front,-car.rear-q.z);
    let retreating=signed(a0)<=margin;
    let last=signed(a0);
    for(let i=0;i<n;i++){
      const f=i/n,g=(i+1)/n,A=interp(before,after,f),B=interp(before,after,g);
      const M=interp(before,after,(f+g)/2),T=t0+(t1-t0)*f,U=t0+(t1-t0)*g;
      const pa=local({...M,x:A.x,z:A.z},p.x+p.vx*T,p.z+p.vz*T);
      const pb=local({...M,x:B.x,z:B.z},p.x+p.vx*U,p.z+p.vz*U);
      const pad=margin+radius*Math.abs(yaw)/(2*n);
      const next=signed(local(B,p.x+p.vx*U,p.z+p.vz*U));
      if(segmentIntersects(pa.x,pa.z,pb.x,pb.z,car,pad)){
        if(!(retreating&&next>last+1e-6))return {blocked:true,reason:'observed footprint',id:p.id,type:p.type};
      } else retreating=false;
      last=next;
    }
  }
  return {blocked:false};
}
export function sweptPavement(before,after,car,isDrivablePose){
  if(!poseOK(before)||!poseOK(after))return false;
  const n=Math.max(1,Math.ceil((Math.hypot(after.x-before.x,after.z-before.z)+Math.abs(angle(before.h,after.h))*Math.hypot(car.front,car.halfWidth))/.2));
  if(!finite(n)||n>2048)return false;
  for(let i=1;i<=n;i++){const p=interp(before,after,i/n);if(!isDrivablePose(p.x,p.z,p.h))return false;}
  return true;
}
export function createAutonomySupervisor({step,isDrivablePose,car,mount=1.49,maxScanAge=.25}){
  if(typeof step!=='function'||typeof isDrivablePose!=='function'||!car)throw Error('Missing virtual dynamics');
  let observation=null,lastThrottle=0,lastBrake=0,report={status:'unobserved'},lastTime=null;
  const reset=()=>{observation=null;lastThrottle=lastBrake=0;lastTime=null;report={status:'unobserved'};};
  const observe=(scan,pose,time)=>observation=captureSupervisorScan(scan,pose,time,mount);
  const valid=(s,c,dt,now)=>poseOK(s)&&finite(s.v)&&finite(s.steer)&&cmdOK(c)&&finite(dt)&&dt>0&&dt<=.5&&finite(now);
  function trial(s,c,dt){
    const copy={x:s.x,z:s.z,h:s.h,v:s.v,steer:s.steer,roadConstrained:false};
    step(copy,c,dt);return copy;
  }
  function limitCommand(s,c,dt,{now,speedLimit=c?.speedLimit}={}){
    report={status:"clear"};
    const age=observation?now-observation.time:Infinity;
    if(!valid(s,c,dt,now)||!finite(age)||age<-.001||age>maxScanAge){
      report={status:'hold',reason:'invalid or stale observation'};lastThrottle=0;lastBrake=1;return stop(c);
    }
    let out={...c,throttle:clamp(c.throttle,0,1),brake:clamp(c.brake,0,1)};
    const speed=Math.abs(s.v),cap=finite(speedLimit)&&speedLimit>=0?Math.min(speedLimit,car.maxSpeed):car.maxSpeed;
    // A brake request must not be weakened by comfort shaping. Only limit
    // propulsion rise and brake release, calibrated in command units/sec.
    out.throttle=Math.min(out.throttle,lastThrottle+dt*3);
    out.brake=Math.max(out.brake,lastBrake-dt*4);
    if(speed>=cap||speed+out.throttle*4.2*dt>cap){
      out.throttle=Math.min(out.throttle,Math.max(0,(cap-speed)/(4.2*dt)));
      out.brake=Math.max(out.brake,clamp((speed-cap)/(Math.max(dt,.05)*car.maxBrakeDecel),0,1));
    }
    // Stopping envelope in the requested direction. Use observed velocity,
    // never the NPC's planned path. Evaluate only when actually moving,
    // leaving stationary starts and low-speed avoidance to the final sweep.
    if(speed>.8){
      const braking=6,reaction=.12,dir=Math.sign(s.v),k=Math.tan(clamp(s.steer,-.6,.6))/car.wheelbase;
      const horizon=Math.min(3.5,reaction+speed/braking);
      let prev={x:s.x,z:s.z,h:s.h},prevT=0;
      const n=Math.ceil(horizon/.15);
      for(let i=1;i<=n;i++){
        const t=horizon*i/n,bt=Math.max(0,t-reaction),d=dir*(speed*t-.5*braking*bt*bt);
        const f=Math.abs(k)<1e-8?d:Math.sin(k*d)/k,l=Math.abs(k)<1e-8?0:(1-Math.cos(k*d))/k;
        const p={x:s.x+f*Math.sin(s.h)+l*Math.cos(s.h),z:s.z+f*Math.cos(s.h)-l*Math.sin(s.h),h:s.h+k*d};
        const hit=sweptObserved(prev,p,observation.points,car,age+prevT,age+t);
        if(hit.blocked){out.throttle=0;out.brake=Math.max(out.brake,.8);out.horn=false;report={status:'limited',reason:'observed stopping envelope',id:hit.id};break;}
        prev=p;prevT=t;
      }
    }
    if(report.reason!=='observed stopping envelope'||out.throttle>0||out.brake<.8)report={status:'clear'};
    if(out.brake>.01)out.throttle=0;
    lastThrottle=out.throttle;lastBrake=out.brake;lastTime=now;
    return out;
  }
  function advance(s,c,dt,opts={}){
    report={status:'clear'};
    const limited=limitCommand(s,c,dt,opts);
    if(!valid(s,c,dt,opts.now)){
      if(s&&finite(s.v))s.v=0;
      return {command:limited,...report};
    }
    const proposed=trial(s,limited,dt),constrained=s.roadConstrained===true||s.mem?.cityRoadGuard===true;
    const age=observation?opts.now-observation.time:Infinity;
    let hit=null;
    if(constrained&&!sweptPavement(s,proposed,car,isDrivablePose))hit={reason:'pavement footprint'};
    else if(finite(age)&&age>=-.001&&age<=maxScanAge) {
      const result=sweptObserved(s,proposed,observation.points,car,Math.max(0,age),Math.max(0,age)+dt);
      if(result.blocked)hit=result;
    }
    // Final virtual-step hold prevents tunneling. This is discrete simulation
    // rollback (not a claim that a real car can stop instantaneously).
    if(hit){
      s.v=0;s.steer=proposed.steer;s.gear=0;s.horn=false;s.rpm=800;
      s.roadBoundaryHold=hit.reason==='pavement footprint';s.intersectionBoundaryHold=false;
      lastThrottle=0;lastBrake=1;report={status:'hold',reason:hit.reason,id:hit.id};
      return {command:stop(limited),...report};
    }
    step(s,limited,dt);
    return {command:limited,...report};
  }
  return {observe,reset,limitCommand,advance,getState:()=>({...report,observedPoints:observation?.points.length??0,observationTime:observation?.time??null,lastTime})};
}
// Separate educational metric only; callers may inspect synthetic ground
// truth after a step. Never feed the result into the supervisor.
export function evaluateGroundTruth(before,after,actors,actorClearance){
  let min=Infinity,contact=false;
  if(!poseOK(before)||!poseOK(after)||!Array.isArray(actors)||typeof actorClearance!=='function')return {min:null,contact:false,valid:false};
  const n=Math.max(1,Math.ceil(Math.hypot(after.x-before.x,after.z-before.z)/.1));
  for(let i=0;i<=n;i++){
    const t=i/n,p=interp(before,after,t);
    for(const a of actors){
      if(![a.x,a.z,a.r].every(finite))continue;
      const x=finite(a.prevX)?a.prevX+(a.x-a.prevX)*t:a.x,z=finite(a.prevZ)?a.prevZ+(a.z-a.prevZ)*t:a.z;
      const h=finite(a.prevH)?a.prevH+angle(a.prevH,a.h||0)*t:a.h||0;
      const d=actorClearance(p,a,x,z,h);
      if(finite(d)){min=Math.min(min,d);if(d<0)contact=true;}
    }
  }
  return {min:finite(min)?min:null,contact,valid:true};
}
