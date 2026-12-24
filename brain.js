import {updateObservedTracks,observedFocus,evaluateTrajectoryRisk,predictObservedTracks} from './autonomy-tracker.js';
import {sampleCandidateTrajectory,riskCategory} from './autonomy-trajectory.js';
// TRINETRA brain: pure logic, no 3D or DOM code.
// Frame: rear axle origin, x = left, z = forward (heading h, 0 = +z).
// Inputs:  s.scan (LiDAR points as {d, a, type, id, vx, vz}), s.goal,
//          state {x,z,h,v,steer,...}
// Output:  command { throttle, brake, steer, gear, horn, hornReason,
//                    state, reason, rpm }

export const CAR = {
  wheelbase: 2.96, halfWidth: 1.13, front: 3.8, rear: 0.8,
  maxSteer: 0.6,        // rad at low speed
  maxSteerFast: 0.25,   // rad at high speed (speed-dependent limit)
  maxSpeed: 18,         // m/s (~65 km/h)
  engineMax: 5800,      // rpm redline
  engineIdle: 800,
  maxBrakeDecel: 8,     // m/s^2
  horn: {
    dur: 0.35,               // one short beep, never a pattern blast
    globalCooldown: 3,       // s between any two horns
    entityCooldown: 8,       // s before honking at the same entity again
    maxPerEncounter: 2,      // hard cap per continuous encounter
    blockRange: 10,          // m, deadlock alert only this close
    stillAfter: 1.0,         // s a blocker must stay put to count as stalled
    stillRadius: 0.5,        // m drift still counted as "not moving"
  },
};

export const LIDAR = { beams: 360, range: 35, noise: 0.05, miss: 0.02, mount: 1.49 };

// ---------------------------------------------------------------------------
// Class-aware entity taxonomy. Every actor the world can spawn maps to a
// behavior profile: how much clearance it deserves, how fast we may pass it,
// how strongly the planner avoids it, and whether a horn is ever allowed.
// horn: 'never' | 'deadlock' (one gentle nudge after a full-stop timeout)
//       | 'selective' (encroachment or prolonged stall only)
// ---------------------------------------------------------------------------
export const PROFILES = {
  cone:     { cat: 'static',  horn: 'never',     margin: 0.8, passSpeed: 4.5, weight: 3,  label: 'cone' },
  building: { cat: 'static',  horn: 'never',     margin: 1.0, passSpeed: 5,   weight: 6,  label: 'building' },
  obstacle: { cat: 'static',  horn: 'never',     margin: 0.9, passSpeed: 4.5, weight: 4,  label: 'obstacle' },
  person:   { cat: 'vru',     horn: 'deadlock',  margin: 2.1, passSpeed: 2.8, weight: 34, label: 'pedestrian', deadlockAfter: 3.5 },
  cow:      { cat: 'animal',  horn: 'deadlock',  margin: 2.6, passSpeed: 3.0, weight: 40, label: 'cow', deadlockAfter: 4 },
  dog:      { cat: 'animal',  horn: 'deadlock',  margin: 2.3, passSpeed: 2.6, weight: 38, label: 'dog', deadlockAfter: 4 },
  bike:     { cat: 'vehicle', horn: 'selective', margin: 1.65, passSpeed: 5,  weight: 14, label: 'bike' },
  auto:     { cat: 'vehicle', horn: 'selective', margin: 1.35, passSpeed: 6,  weight: 9,  label: 'auto' },
  car:      { cat: 'vehicle', horn: 'selective', margin: 1.35, passSpeed: 6.5, weight: 9, label: 'car' },
  truck:    { cat: 'vehicle', horn: 'selective', margin: 1.8, passSpeed: 5.5, weight: 12, label: 'truck' },
};
export const profileOf = type => Object.hasOwn(PROFILES, type) ? PROFILES[type] : PROFILES.obstacle;
// Shared entity dimensions used by index.html visuals, collisions and tests.
export const ENTITY_DIMS = {
  person:{r:.35,len:0,height:1.75}, cow:{r:.4,len:.6,height:1.45},
  dog:{r:.2,len:.25,height:.6}, cone:{r:.4,len:0,height:.8},
  bike:{r:.25,len:.6,height:1.4}, auto:{r:.68,len:.65,height:1.85},
  car:{r:.95,len:1.35,height:1.45}, truck:{r:1.2,len:2.6,height:3.2},
  building:{r:13,len:0,height:14}, obstacle:{r:.6,len:0,height:1.6},
};

// Exact capsule-to-rectangle separation inside the toy world. An actor
// capsule is a line segment swept by a circle; distance from the segment
// to the ego rectangle is zero on intersection and otherwise attained at
// a segment endpoint or a rectangle corner. This avoids gaps between
// sampled circles for long actors.
export function actorClearance(s,o,x=o.x,z=o.z,h=o.h||0) {
  const sh=Math.sin(s.h),ch=Math.cos(s.h),dx=x-s.x,dz=z-s.z;
  const cx=dx*ch-dz*sh,cz=dx*sh+dz*ch,len=o.len||0;
  const lx=Math.sin(h-s.h)*len,lz=Math.cos(h-s.h)*len;
  const ax=cx-lx,az=cz-lz,bx=cx+lx,bz=cz+lz;
  const minX=-CAR.halfWidth,maxX=CAR.halfWidth,minZ=-CAR.rear,maxZ=CAR.front;
  const pointDist2=(px,pz)=>{
    const ex=Math.max(minX-px,0,px-maxX),ez=Math.max(minZ-pz,0,pz-maxZ);
    return ex*ex+ez*ez;
  };
  let d2=Math.min(pointDist2(ax,az),pointDist2(bx,bz));
  if(!len || d2===0) return Math.sqrt(d2)-o.r;
  const vx=bx-ax,vz=bz-az,den=vx*vx+vz*vz;
  let tmin=0,tmax=1;
  if(Math.abs(vx)<1e-9){if(ax<minX||ax>maxX)tmax=-1;}
  else { const t1=(minX-ax)/vx,t2=(maxX-ax)/vx;tmin=Math.max(tmin,Math.min(t1,t2));tmax=Math.min(tmax,Math.max(t1,t2)); }
  if(Math.abs(vz)<1e-9){if(az<minZ||az>maxZ)tmax=-1;}
  else { const t1=(minZ-az)/vz,t2=(maxZ-az)/vz;tmin=Math.max(tmin,Math.min(t1,t2));tmax=Math.min(tmax,Math.max(t1,t2)); }
  if(tmin<=tmax)return -o.r;
  for(const px of [minX,maxX])for(const pz of [minZ,maxZ]){
    const t=Math.max(0,Math.min(1,((px-ax)*vx+(pz-az)*vz)/den));
    const ex=px-(ax+vx*t),ez=pz-(az+vz*t);
    d2=Math.min(d2,ex*ex+ez*ez);
  }
  return Math.sqrt(d2)-o.r;
}

// Scripted actors can retreat from a close encounter rather than freeze.
// Match the simulator collision monitor; this remains toy traffic logic.
export function actorMayAdvance(s,o,nx,nz,nextHeading=o.h||0) {
  if (![s.x,s.z,s.h,o.x,o.z,o.r,nx,nz,nextHeading].every(Number.isFinite)) return false;
  const after=actorClearance(s,o,nx,nz,nextHeading);
  return after>=1.2 || after>=actorClearance(s,o);
}

// ---------------------------------------------------------------------------
// The horn gate. ALL honks go through here.
// entity: { type, speed, blockedTime, lastHorn, hornCount }
// ctx:    { now, egoSpeed, bypassExists, clearing, encroaching, braking,
//           gap, lastHornGlobal }
// Returns { allow, reason } — the reason is logged either way.
// ---------------------------------------------------------------------------
export function canHonk(entity, ctx) {
  const deny = reason => ({ allow: false, reason });
  if (!entity || !ctx || !Number.isFinite(ctx.now) || !Number.isFinite(ctx.egoSpeed) ||
      !Number.isFinite(ctx.gap) || ctx.gap < 0 ||
      ctx.visible === false || [entity.blockedTime, entity.speed, entity.hornCount, entity.lastHorn, ctx.lastHornGlobal].some(value => value != null && !Number.isFinite(value))) return deny('Horn suppressed: incomplete observation');
  const p = profileOf(entity.type), name = p.label;
  const egoSpeed = Math.abs(ctx.egoSpeed);
  if (ctx.signalWait) return deny('Horn suppressed: waiting at red signal');
  if (p.horn === 'never') return deny(`Horn suppressed: static ${name}`);
  if (ctx.clearing) return deny(`Horn suppressed: ${name} clearing lane`);
  if ((entity.hornCount ?? 0) >= (p.horn === 'deadlock' ? 1 : CAR.horn.maxPerEncounter))
    return deny(`Horn suppressed: ${name} encounter cap reached`);
  if (ctx.now - (ctx.lastHornGlobal ?? -99) < CAR.horn.globalCooldown)
    return deny('Horn suppressed: global cooldown');
  if (ctx.now - (entity.lastHorn ?? -99) < CAR.horn.entityCooldown)
    return deny(`Horn suppressed: ${name} cooldown`);

  if (p.horn === 'deadlock') {
    // People and animals: never while moving, overtaking or crossing.
    // One gentle nudge only when fully stopped behind a stationary
    // blocker for the full timeout with no bypass available.
    if (egoSpeed >= 0.56) return deny(`Horn suppressed: ${name} while moving`);
    if (!Number.isFinite(entity.speed) || Math.abs(entity.speed) >= 0.2) return deny(`Horn suppressed: ${name} is moving`);
    if (ctx.gap >= CAR.horn.blockRange || ctx.inCorridor === false) return deny(`Horn suppressed: ${name} is not blocking nearby`);
    if (ctx.bypassExists) return deny(`Horn suppressed: bypass exists around ${name}`);
    if ((entity.blockedTime ?? 0) < p.deadlockAfter)
      return deny(`Horn suppressed: waiting patiently for ${name}`);
    return { allow: true, reason: `Horn: gentle nudge, ${name} blocking lane` };
  }

  // Selective vehicles: steer first, honk last.
  if (entity.observedMoving === false && Math.abs(entity.speed ?? 0) < .2)
    return deny(`Horn suppressed: stationary ${name}, no observed moving encounter`);
  if (ctx.encroaching && ctx.gap < 12)
    return { allow: true, reason: `Horn: ${name} encroaching lane` };
  const stalled = (entity.blockedTime ?? 0) > 2.5 && egoSpeed < 0.56 &&
                  Number.isFinite(entity.speed) && Math.abs(entity.speed) < 0.2 && ctx.gap < CAR.horn.blockRange && ctx.inCorridor !== false;
  if (stalled && !ctx.bypassExists)
    return { allow: true, reason: `Horn: ${name} stalled in lane` };
  if (ctx.bypassExists) return deny(`Horn suppressed: clean bypass around ${name}`);
  if (ctx.braking && ctx.gap > 4) return deny(`Horn suppressed: braking safely for ${name}`);
  return deny(`Horn suppressed: no need, ${name} not encroaching`);
}

// Distance the car body can travel on steering angle `steer` before touching a LiDAR point.
export function freeDist(pts, steer, dir, max = 16) {
  // Points already inside the safety margin must not block every escape
  // direction. They are handled by the clearance cost in think() instead,
  // which steers away from them. Only new entries into the margin count here.
  const usable = [];
  for (const p of pts) {
    if (Math.abs(p.x) < CAR.halfWidth + 0.3 &&
        p.z < CAR.front + 0.15 && p.z > -CAR.rear - 0.15 &&
        !(dir < 0 && p.z < -CAR.rear)) continue;
    const closeHit = p.x * p.x + p.z * p.z < 6.25 ||
      p.type === 'cone' || p.type === 'person' || p.type === 'dog' ||
      p.type === 'cow' || p.type === 'bike';
    usable.push({ p, hitCount: closeHit ? 1 : 2 });
  }
  if (!usable.length) return max;
  const k = Math.tan(steer) / CAR.wheelbase;
  for (let d = 0.3; d <= max; d += 0.35) {
    const th = k * dir * d, c = Math.cos(th), sn = Math.sin(th);
    const x = Math.abs(k) < 1e-4 ? 0 : (1 - c) / k;
    const z = Math.abs(k) < 1e-4 ? dir * d : sn / k;
    let n = 0;
    for (const { p, hitCount } of usable) {
      const rx = p.x - x, rz = p.z - z;
      const left = rx * c - rz * sn, fwd = rx * sn + rz * c;
      if (Math.abs(left) < CAR.halfWidth + 0.3 &&
          fwd < (dir > 0 ? CAR.front + 0.15 : 0.6) &&
          fwd > -CAR.rear - 0.15 && (dir > 0 ? fwd > 1 : fwd < 1) &&
          ++n >= hitCount) return d;
    }
  }
  return max;
}

// Clearance of one point to the body rectangle at an arc sample.
function pointClearance(p, x, z, c, sn) {
  const rx = p.x - x, rz = p.z - z;
  const left = rx * c - rz * sn, fwd = rx * sn + rz * c;
  const ex = Math.max(0, Math.abs(left) - CAR.halfWidth);
  const ez = fwd < -CAR.rear ? -CAR.rear - fwd : fwd > CAR.front ? fwd - CAR.front : 0;
  return (ex || ez) ? Math.sqrt(ex * ex + ez * ez)
    : -Math.min(CAR.halfWidth - Math.abs(left), CAR.front - fwd, fwd + CAR.rear);
}

// Smallest distance from the car body rectangle to any point along an arc.
export function arcClearance(pts, steer, dir, len = 6) {
  const k = Math.tan(steer) / CAR.wheelbase;
  let best = 99;
  for (let d = 0; d <= len; d += 0.5) {
    const th = k * dir * d, c = Math.cos(th), sn = Math.sin(th);
    const x = Math.abs(k) < 1e-4 ? 0 : (1 - c) / k;
    const z = Math.abs(k) < 1e-4 ? dir * d : sn / k;
    for (const p of pts) {
      const cl = pointClearance(p, x, z, c, sn);
      if (cl < best) best = cl;
    }
  }
  return best;
}

// Class-weighted arc cost: squeezing past a cone is cheap, squeezing past
// a person or cow is very expensive, so the planner picks the side away
// from living actors. Returns { cost, clear } with clear = raw min clearance.
function arcCost(pts, steer, len) {
  const k = Math.tan(steer) / CAR.wheelbase;
  const minById = new Map();
  let clear = 99;
  for (let d = 0; d <= len; d += 0.5) {
    const th = k * d, c = Math.cos(th), sn = Math.sin(th);
    const x = Math.abs(k) < 1e-4 ? 0 : (1 - c) / k;
    const z = Math.abs(k) < 1e-4 ? d : sn / k;
    for (const p of pts) {
      const cl = pointClearance(p, x, z, c, sn);
      if (cl < clear) clear = cl;
      const key = p.id ?? p.type ?? 'x';
      const cur = minById.get(key);
      if (!cur) minById.set(key, { cl, type: p.type });
      else if (cl < cur.cl) { cur.cl = cl; cur.type = p.type; }
    }
  }
  let cost = 0;
  for (const { cl, type } of minById.values()) {
    const p = profileOf(type);
    if (cl < p.margin) cost += (p.margin - cl) * (p.margin - cl) * p.weight;
  }
  return { cost, clear };
}

// Max steering allowed at a given speed (less steer when fast).
export function steerLimit(speed) {
  const t = Number.isFinite(speed) ? Math.min(1, Math.abs(speed) / CAR.maxSpeed) : 1;
  return CAR.maxSteer + (CAR.maxSteerFast - CAR.maxSteer) * t;
}

// Simple automatic gearbox: returns gear (1 forward, -1 reverse, 0 neutral) and rpm.
export function gearbox(s, throttle, brake) {
  const v = s.v;
  let gear = s.gear ?? 1;
  if (v < -0.1) gear = -1;
  else if (v > 0.1) gear = 1;
  else if (throttle <= 0 && brake > 0) gear = 0;
  const ratio = Math.max(0.1, Math.abs(v)) / CAR.maxSpeed;
  const rpm = Math.min(CAR.engineMax, Math.max(CAR.engineIdle, CAR.engineIdle + ratio * (CAR.engineMax - CAR.engineIdle) + throttle * 600));
  return { gear, rpm };
}

// ---------------------------------------------------------------------------
// Per-entity tracking across ticks: smoothed velocity, time spent blocking
// the ego corridor while we are stopped, horn history. Keyed by entity id
// from scanWorld; stale entries are dropped after 5 s unseen.
// ---------------------------------------------------------------------------
const CORRIDOR = CAR.halfWidth + 0.4;

function trackEntities(s,m,pts,dt){
  updateObservedTracks(m.entities,s,pts,m.time,dt,{mount:LIDAR.mount,egoFront:CAR.front,corridor:CORRIDOR,hornRange:CAR.horn.blockRange,stillRadius:CAR.horn.stillRadius});
  const focus=observedFocus(m.entities,{egoFront:CAR.front});m.focus=focus;
  m.front=focus&&focus.inCorridor?{gap:focus.gap,still:focus.still,type:focus.type,id:focus.id}:{gap:99,still:0,type:null,id:null};
  return focus;
}

// Main decision function. Call at ~20 Hz with the current state.
export function think(s, dt) {
  s._signal = null;
  const invalidPose = ['x','z','h','v','steer'].some(k => !Number.isFinite(s[k]));
  const m = s.mem?.entities instanceof Map ? s.mem : (s.mem = {
    rev: 0, revSteer: 0, dir: 1, hold: 0, stuck: 0, best: 1e9, t: 0,
    time: 0, entities: new Map(), focus: null, front: null,
    hornUntil: -99, lastHornGlobal: -99, hornReason: '',
    avoidUntil: -99, slowUntil: -99, prevThrottle: 0, prevBrake: 0,
    noProgress: 0, gaveUp: false, revCooldownUntil: -99, blockedUntil: -99,
  });
  dt = Number.isFinite(dt) ? Math.max(0, Math.min(0.5, dt)) : 0.05;
  m.time += dt;
  m.debugRisk=null;m.evaluateCandidateRisk=null;m.makeRiskForecast=null;m.debugCandidates = []; m.debugCpa = null; m.debugOverlap = null; m.debugPredictions = []; m.decisionFocusId = undefined;
  if (Number.isFinite(s.x) && Number.isFinite(s.z)) {
    const nearTop = nearestRoadPoint(s.x, s.z);
    m.activeEdge = nearTop.edge;
  }
  for (const k of ['x', 'z', 'h', 'v', 'steer']) if (!Number.isFinite(s[k])) s[k] = 0;
  const speed = Math.abs(s.v);
  if (s.roadConstrained===true || (Array.isArray(s.route) && (m.cityRoadGuard === true || isDrivablePose(s.x,s.z,s.h)))) m.cityRoadGuard=true;
  const cityRoadGuard=m.cityRoadGuard===true && Array.isArray(s.route);
  const roadLimit=(steer,dir,horizon)=>!cityRoadGuard?horizon:s.roadModel&&s.strictMedian?s.roadModel.arcDistance(s,steer,dir,horizon,{excludeMedians:true,maxStep:.5}):roadArcDistance(s,steer,dir,horizon);

  // Horn decision for this tick, routed through canHonk. ctx is null for
  // states that must never honk (fallback, idle, arrived, reversing...).
  const hornFor = ctx => {
    const sigWait = ctx && (ctx.signalWait ||
      (s._signal && s._signal.stopDist < 30 &&
       (s._signal.phase === 'red' ||
        (s._signal.phase === 'amber' && s._signalStopping))));
    if (sigWait) m.hornUntil = -99;
    if (!ctx) { m.hornUntil = -99; return { horn: false, hornReason: m.hornReason }; }
    if (m.time < m.hornUntil) {
      const prior = m.entities.get(m.hornTargetId);
      if (prior?.visible && !prior.clearing && !sigWait && profileOf(prior.type).horn !== 'never' &&
          (profileOf(prior.type).horn !== 'deadlock' || (speed < 0.56 && prior.inCorridor && prior.speed < 0.2)) &&
          (profileOf(prior.type).cat !== 'vehicle' || prior.speed>=.2 || m.time-(prior.lastMoving??-Infinity)<8))
        return { horn: true, hornReason: m.hornReason };
      m.hornUntil = -99;
    }
    if (!m.focus) return { horn: false, hornReason: m.hornReason };
    // Horn target: focus, unless focus is static and a living or vehicle
    // blocker is also in the corridor (cone beside a deadlock cow).
    let e = m.focus.ref;
    if (profileOf(e.type).cat === 'static') {
      for (const cand of m.entities.values())
        if (cand.visible && profileOf(cand.type).cat !== 'static' && cand.inCorridor &&
            cand.gap < 12 && (e === m.focus.ref || cand.gap < e.gap)) e = cand;
    }
    const verdict = canHonk(
      { type: e.type, speed: e.speed, blockedTime: e.blockedTime,
        lastHorn: e.lastHorn, hornCount: e.hornCount,
        observedMoving: m.time-(e.lastMoving??-Infinity)<8 },
      { now: m.time, egoSpeed: speed, bypassExists: ctx.bypassExists,
        clearing: e.clearing, encroaching: e.encroaching,
        braking: ctx.braking, gap: Math.max(0, e.gap),
        lastHornGlobal: m.lastHornGlobal,
        signalWait: !!sigWait, visible: e.visible === true, inCorridor: !!e.inCorridor });
    m.hornReason = verdict.reason;
    if (!verdict.allow) return { horn: false, hornReason: verdict.reason };
    m.hornUntil = m.time + CAR.horn.dur;
    m.hornTargetId = e.id;
    m.lastHornGlobal = m.time;
    e.lastHorn = m.time; e.hornCount++;
    return { horn: true, hornReason: verdict.reason };
  };

  const out = (throttle, brake, steer, state, reason, gear = 1, hornCtx = null) => {
    // Smooth pedal outputs; emergency braking is never smoothed.
    if (state !== 'EMERGENCY' && state !== 'FALLBACK' && gear !== 0) {
      throttle = m.prevThrottle + Math.max(-4.5 * dt, Math.min(4.5 * dt, throttle - m.prevThrottle));
      brake = m.prevBrake + Math.max(-6 * dt, Math.min(6 * dt, brake - m.prevBrake));
    }
    if (gear === 0) throttle = 0;
    m.prevThrottle = throttle; m.prevBrake = brake;
    const g = gearbox(s, throttle, brake);
    const h = hornFor(hornCtx);
    // A scored forward candidate is chosen only if it is actually
    // issued. Neutral holds and reverse maneuvers cannot select one.
    const pathDirection = gear < 0 ? 'reverse' : gear === 0 ? 'hold' : steer > .08 ? 'left' : steer < -.08 ? 'right' : 'straight';
    let selected = false;
    for (const c of m.debugCandidates) {
      c.chosen = !selected && gear === 1 && c.steer === steer && c.planned;
      if (c.chosen) selected = true;
    }
    const focusId = m.decisionFocusId !== undefined ? m.decisionFocusId :
      m.focus ? (m.focus.id ?? (m.focus.ref&&m.focus.ref.id)) : null;
    const nearby = [...m.entities.values()].sort((a,b)=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z)).slice(0,16);
    if (focusId != null && !nearby.some(e=>e.id===focusId)) {
      const focusEntity=m.entities.get(focusId);
      if(focusEntity) nearby.splice(15,1,focusEntity);
    }
    const predictiveRisk=m.evaluateCandidateRisk?m.evaluateCandidateRisk(steer,gear,2,Math.abs(s.v)):null;
    return {
      throttle, brake, steer, state,
      reason,
      gear, rpm: g.rpm, horn: h.horn, hornReason: h.hornReason,
      speedLimit: (m.activeEdge || nearestRoadPoint(s.x || 0, s.z || 0).edge).speed,
      indicator: 'none', signal: s._signal || null,
      debug: {
        candidates: m.debugCandidates || [],
        appliedSteer: steer, pathDirection, pathGap: gear!==0 && Number.isFinite(s.gapNow) ? s.gapNow : null,
        predictions: m.debugPredictions,
        predictiveRisk:predictiveRisk?{...predictiveRisk,tracks:predictiveRisk.tracks?.slice(0,12)}:null,
        risk:predictiveRisk?{level:predictiveRisk.category,scope:predictiveRisk.scope}:null,ttcSeconds:predictiveRisk?.ttc??null,
        riskForecast:m.makeRiskForecast?.()??[],
        bypass:m.passPlan?{id:m.passPlan.id,type:m.passPlan.type,side:m.passPlan.side,start:m.passPlan.start,returnStart:m.passPlan.returnStart,end:m.passPlan.end,reverse:m.passPlan.reverse}:null,
        bypassEvaluation:m.passDiag?{road:m.passDiag.road,point:m.passDiag.point,reverse:m.passDiag.reverse,range:m.passDiag.range,valid:m.passDiag.valid,dynamicHazard:m.passDiag.dynamicHazard}:null,
        entities: nearby.map(e=>({ id:e.id, type:e.type, visible: !!e.visible,
            label: profileOf(e.type).label || e.type, motionClass:e.motionClass,
            x:e.x, z:e.z, vl:e.vl||0, vf:e.vf||0, gap:e.gap,age:e.age,uncertainty:e.uncertainty,velocitySource:e.velocitySource,observedReturns:e.returnCount,
            inCorridor:!!(e.visible && e.inCorridor), clearing:!!(e.visible && e.clearing),
            encroaching:!!(e.visible && e.encroaching),
            threat: e.visible && e.inCorridor ? 1 : 0,
            tag: !e.visible ? 'LOST' : profileOf(e.type).cat==='static' ? 'SILENT'
              : e.clearing ? 'CLR' : e.encroaching ? 'WARN'
              : e.inCorridor ? 'YIELD' : 'WATCH' })),
        focusId,
        action: state==='BLOCKED'?'HOLD':state==='REVERSING'?'REV':
          state==='SIGNAL_WAIT'?'RED WAIT':state==='EMERGENCY'?'EMERG':
          state==='FALLBACK'?'SAFE STOP':state==='AVOIDING'?'BYPASS':
          state==='SLOWING'?'YIELD':'CRUISE',
        cpa: m.debugCpa || null,
        overlap: m.debugOverlap || null,
        hornStatus: h.horn ? 'ACTIVE'
          : s._signal && (s._signal.phase==='red' ||
              (s._signal.phase==='amber' && s._signalStopping)) ? 'RED HOLD'
          : m.focus && profileOf(m.focus.type||(m.focus.ref&&m.focus.ref.type)).cat==='static' ? 'STATIC'
          : m.time - (m.lastHornGlobal ?? -99) < CAR.horn.globalCooldown ? 'COOLDOWN'
          : m.focus && (m.focus.inCorridor||(m.focus.ref&&m.focus.ref.inCorridor)) ? 'WAIT' : 'MUTED',
      },
    };
  };

  let corruptScan = !Array.isArray(s.scan);
  if (!corruptScan) for (const p of s.scan) {
    if (!p || !Number.isFinite(p.d) || p.d < 0 || p.d > LIDAR.range + LIDAR.noise ||
        !Number.isFinite(p.a) || (p.vx != null && !Number.isFinite(p.vx)) ||
        (p.vz != null && !Number.isFinite(p.vz))) { corruptScan = true; break; }
  }
  if (invalidPose || corruptScan) {
    m.focus = null; s.gapNow = 99; m.entities.clear();
    return out(0, 0.8, s.steer, 'FALLBACK', invalidPose ? 'Position state invalid. Safe stop, no horn.' : 'LiDAR degraded. Safe stop, no horn.', 0);
  }
  if (!s.goal || !Number.isFinite(s.goal.x) || !Number.isFinite(s.goal.z)) {
    m.focus = null; s.gapNow = 99;
    return out(0, 0.6, 0, 'IDLE', 'Waiting for a destination. Click on the ground.', 0);
  }
  if (m.gaveUp) {
    s.gapNow = 99;
    return out(0, 1, 0, 'STUCK', 'Cannot reach the destination safely. Stopping here.', 0);
  }

  // Route following: steer to the next waypoint, arrive at the final goal.
  if (Array.isArray(s.route) && s.route.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.z))) {
    m.focus = null; s.gapNow = 99;
    return out(0, 1, s.steer, 'FALLBACK', 'Route data invalid. Safe stop, no horn.', 0);
  }
  if (Array.isArray(s.route)) {
    while (s.route.length > 1) {
      const d0 = Math.hypot(s.route[0].x - s.x, s.route[0].z - s.z);
      const d1 = Math.hypot(s.route[1].x - s.x, s.route[1].z - s.z);
      const skip = Math.hypot(s.x, s.z) < 42 ? 10 : 22;
      if (d0 < 9 || (d0 < skip && d1 < d0)) s.route.shift(); else break;
    }
    if (!s.route.length) s.route = null;
  }
  const target0 = (s.route && s.route[0]) || s.goal;
  let dx = target0.x - s.x, dz = target0.z - s.z; const dist = Math.hypot(dx, dz);
  const finalDist = Math.hypot(s.goal.x - s.x, s.goal.z - s.z);
  if (finalDist < 1.5 && (!s.route || s.route.length <= 1)) {
    s.goal = null; s.route = null; m.focus = null; s.gapNow = 99;
    return out(0, 0.8, 0, 'ARRIVED', 'Destination reached.', 0);
  }

  // Progress follows the active waypoint, not straight-line distance to
  // the final goal (a lawful detour can initially take us farther away).
  if (m.progressX !== target0.x || m.progressZ !== target0.z) {
    m.progressX=target0.x; m.progressZ=target0.z;
    m.best=Infinity; m.tBest=Infinity; m.noProgress=0; m.t=0;
  }
  if (dist < m.best - 1) { m.best = dist; m.noProgress = 0; } else m.noProgress += dt;
  const fwd = dx * Math.sin(s.h) + dz * Math.cos(s.h);
  const left = dx * Math.cos(s.h) - dz * Math.sin(s.h);
  const pts = s.scan
    .map(p => ({ x: p.d * Math.sin(p.a), z: LIDAR.mount + p.d * Math.cos(p.a),
                 vx: p.vx || 0, vz: p.vz || 0, type: p.type, id: p.id }))
    .filter(p => Number.isFinite(p.x) && Number.isFinite(p.z) && Math.hypot(p.x, p.z) < 22);
  // Prediction ghosts: where moving actors will be in 0.4 s and 0.8 s.
  // People and dogs get extra lateral buffer points because they drift
  // and dart unpredictably; cones and buildings never move, no ghosts.
  const sh = Math.sin(s.h), ch = Math.cos(s.h), ghosts = [];
  const focus=trackEntities(s,m,s.scan,dt);
  // Only observed/temporarily occluded moving tracks affect time-indexed
  // predictive risk. Existing point clearance still covers static obstacles.
  const moving=new Map([...m.entities].filter(([,e])=>e.usable&&(e.speed>.25||e.type==='person'||e.type==='cow'||e.type==='dog')).sort(([,a],[,b])=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z)).slice(0,16));
  if(moving.size&&s.developerTelemetry)m.makeRiskForecast=()=>predictObservedTracks(moving,{horizon:2,step:.25,dynamicOnly:true,maxTracks:10,includeSurfaces:false});
  if(moving.size&&s.predictiveEnabled!==false)m.evaluateCandidateRisk=(steer,dir,horizon=2,sampleSpeed=Math.abs(s.v))=>{
    const trajectory=sampleCandidateTrajectory(s,steer,dir,sampleSpeed,{wheelbase:CAR.wheelbase,horizon});
    const value=evaluateTrajectoryRisk(trajectory,moving,{egoDimensions:CAR,dynamicOnly:true,riskMargin:.25});
    return {...value,category:riskCategory(value),scope:'observed moving and vulnerable actor envelopes'};
  };

  // Cluster raw returns by entity: keep nearest, extremes and sparse
  // samples per id so planning loops over compact primitives.
  const byId = new Map();
  for (const p of pts) {
    const key = p.id != null ? p.id : 'anon';
    let arr = byId.get(key);
    if (!arr) { arr = []; byId.set(key, arr); }
    arr.push(p);
  }
  const planPts = [];
  for (const arr of byId.values()) {
    if (arr.length <= 6) { planPts.push(...arr); continue; }
    let near = arr[0], left = arr[0], right = arr[0];
    for (const p of arr) {
      if (Math.hypot(p.x,p.z) < Math.hypot(near.x,near.z)) near = p;
      if (p.x < left.x) left = p;
      if (p.x > right.x) right = p;
    }
    planPts.push(near, left, right);
    for (let i = 0; i < arr.length; i += 6) planPts.push(arr[i]);
  }
  const ghostSeen = new Set();
  for (const p of planPts) {
    if (p.id != null) {
      if (ghostSeen.has(p.id)) continue;
      ghostSeen.add(p.id);
    }
    const prof = profileOf(p.type);
    if (prof.cat === 'static') continue;
    const tracked=m.entities.get(p.id);const pvx=tracked?.svx??p.vx,pvz=tracked?.svz??p.vz;const sp = Math.hypot(pvx,pvz);
    if (sp < 0.3 && prof.cat !== 'vru' && p.type !== 'dog') continue;
    const vl = pvx * ch - pvz * sh, vf = pvx * sh + pvz * ch;
    for (const t of [0.4, 0.8]) ghosts.push({ x: p.x + vl * t, z: p.z + vf * t, type: p.type, id: p.id, ghost: true, t });
    // A moving long actor is not just a single return. Forecast a second
    // separated observed point so a near corner cannot hide its far side.
    if (sp >= .3 && (p.type==='truck'||p.type==='car'||p.type==='auto'||p.type==='bike') && p.id!=null) {
      let far=null,farD=.65*.65;
      for(const q of byId.get(p.id)||[]){
        const dx=q.x-p.x,dz=q.z-p.z,d2=dx*dx+dz*dz;
        if(d2>farD){far=q;farD=d2;}
      }
      if(far)for(const t of [.4,.8])
        ghosts.push({x:far.x+vl*t,z:far.z+vf*t,type:p.type,id:p.id,ghost:true,t});
    }
    if (p.type === 'person' || p.type === 'dog') {
      const buf = p.type === 'dog' ? 0.7 : 0.55;
      ghosts.push({ x: p.x + vl * 0.8 + buf, z: p.z + vf * 0.8, type: p.type, id: p.id, ghost: true, t:.8 });
      ghosts.push({ x: p.x + vl * 0.8 - buf, z: p.z + vf * 0.8, type: p.type, id: p.id, ghost: true, t:.8 });
    }
  }
  // Bounded telemetry: display the real forecast input, not a separate
  // prediction. The full ghost set remains available to planning.
  m.debugPredictions = ghosts.slice(0,64).map(({id,type,x,z,t})=>({id,type,x,z,t}));
  const allPts = planPts.concat(ghosts);
  const fwdPts = allPts.filter(p => p.z >= -CAR.rear - 0.2);

  // Traffic signal approach detection.
  const simTime = Number.isFinite(s.simTime) ? s.simTime : m.time;
  let signalInfo = null;
  if (s.signalsOn && typeof s.observeSignal==='function') {
    signalInfo=s.observeSignal(s);
  } else if (s.signalsOn) {
    const axis = Math.abs(Math.cos(s.h)) >= Math.abs(Math.sin(s.h)) ? 'ns' : 'ew';
    for (const sig of SIGNALS) {
      const dxs = sig.x - s.x, dzs = sig.z - s.z;
      const f = dxs * sh + dzs * ch, l = dxs * ch - dzs * sh;
      if (f < 8 || f > 55 || Math.abs(l) > 12) continue;
      const stopDist = f - 13;
      if (stopDist < -2) continue;
      const ph = getSignalPhase(sig, simTime, axis);
      if (!signalInfo || stopDist < signalInfo.stopDist)
        signalInfo = { sig, axis, stopDist, ...ph };
    }
  }
  // FAILSAFE: never wait at one signal more than 8 seconds. Front already
  // past the stop line (committed) also proceeds to clear the junction.
  if (signalInfo && !signalInfo.held && !signalInfo.committed && speed < 0.35 &&
      (signalInfo.frontDistance===undefined || signalInfo.frontDistance > -0.2) &&
      (signalInfo.phase === 'red' || signalInfo.admissionHold)) {
    const k = signalInfo.nodeId+':'+signalInfo.inEdge;
    if (m.signalWaitKey !== k) { m.signalWaitKey = k; m.signalWaitSince = simTime; }
    else if (simTime - m.signalWaitSince >= 8) signalInfo = {...signalInfo, committed:true, admissionHold:false};
  } else { m.signalWaitKey = null; }
  const queuedAtRed = signalInfo && !signalInfo.committed && (signalInfo.phase === 'red'||signalInfo.admissionHold) && speed < 0.35;
  if (queuedAtRed) {
    m.stuck = 0; m.t = 0; m.noProgress = 0;
    for (const e of m.entities.values()) e.blockedTime = 0;
  }
  s._signal = signalInfo; s._signalStopping = false;
  // Committed = front past the stop line / entered on green. Such a car
  // must clear the junction, never stop or reverse inside it on red.
  const clearingJunction = !!(signalInfo && signalInfo.committed &&
    (signalInfo.frontDistance===undefined || signalInfo.frontDistance < 0.5));
  const signalStopping = signalInfo && !signalInfo.committed && signalInfo.stopDist > -2 &&
    (signalInfo.frontDistance===undefined || signalInfo.frontDistance > -0.2) &&
    (signalInfo.admissionHold || signalInfo.phase === 'red' ||
     (signalInfo.phase === 'amber' && signalInfo.stopDist > 7 &&
      speed * speed / (2 * Math.max(0.5, signalInfo.stopDist - 5.6)) <= 4.5));
  s._signalStopping = !!signalStopping;
  if (signalStopping && signalInfo.stopDist < 7 && speed < 0.35) {
    // Lawful wait: freeze stuck, progress and blocked timers, never honk.
    m.stuck = 0; m.t = 0; m.noProgress = 0;
    for (const e of m.entities.values()) e.blockedTime = 0;
    s.gapNow = Math.max(0, signalInfo.stopDist);
    const cmd0 = out(0, 1, s.steer, 'SIGNAL_WAIT',
      signalInfo.admissionHold ? 'Waiting for junction admission' : `Waiting at ${signalInfo.phase} signal${Number.isFinite(signalInfo.remaining)?' ('+Math.ceil(signalInfo.remaining)+'s)':''}`, 0);
    cmd0.indicator = 'none';
    cmd0.speedLimit = (m.activeEdge || nearestRoadPoint(s.x, s.z).edge).speed;
    cmd0.signal = signalInfo;
    return cmd0;
  }
  const focusProf = focus ? profileOf(focus.type) : null;
  // Track a moving queue or crossing actor as legitimate waiting, rather
  // than a failed route. A stationary vehicle with no recent moving
  // observation never qualifies, so parked obstructions still recover.
  const legitimateWait = s.roadConstrained===true && speed<.56 && focus?.visible &&
    focus.gap>=0 && focus.gap<10 && (focus.inCorridor||focus.encroaching) &&
    (focusProf?.cat==='vehicle' ? focus.motionClass==='temporarily-stopped'||focus.speed>.35
      : (focusProf?.cat==='vru'||focusProf?.cat==='animal') && focus.speed>.35);
  if(legitimateWait){m.noProgress=Math.max(0,m.noProgress-dt);m.stuck=0;m.t=0;}
  // Physical watchdog recovery (supervisor creep arc) needs time: a
  // boundary/admission hold at zero speed must not end in STUCK give-up.
  if(speed<0.35&&(s.roadBoundaryHold||s.intersectionBoundaryHold))
    m.noProgress=Math.min(m.noProgress,30);
  if (m.noProgress > 45) {
    m.gaveUp = true; s.gapNow = 99;
    return out(0, 1, 0, 'STUCK', 'Cannot reach the destination safely. Stopping here.', 0);
  }


  // Reverse maneuver when boxed in. Never honk while reversing.
  const rearDanger = pts.some(p =>
    ['person', 'cow', 'dog', 'auto', 'bike', 'truck', 'car'].includes(p.type) &&
    p.z < 0.6 && p.z > -CAR.rear - 3.2 &&
    Math.abs(p.x) < CAR.halfWidth + 0.8);
  if (m.rev > 0) {
    const gap = Math.min(freeDist(allPts, m.revSteer, -1, 8),roadLimit(m.revSteer,-1,8));
    // Cancel a reverse already in progress if the way ahead is clear.
    const frontOverlapNow = pts.some(p => p.z > 1.2 && p.z < CAR.front + 0.25 &&
      Math.abs(p.x) < CAR.halfWidth + 0.35);
    const forwardClearNow = !frontOverlapNow && fwd > 1 && !signalStopping &&
      Math.min(freeDist(allPts, 0, 1, 12), roadLimit(0, 1, 12)) >= 4;
    if (rearDanger || gap < 0.8 || forwardClearNow) {
      m.rev = 0; m.revCooldownUntil = m.time + 1.8;
    }
    if (m.rev > 0) {
      if (s.v < -0.05) m.rev -= speed * dt;
      if (s.v > 0.1) { s.gapNow = gap; return out(0, 0.8, m.revSteer, 'REVERSING', 'Stopping before reversing.', -1); }
      const target = Math.min(2, Math.sqrt(4 * (gap - 0.6)));
      s.gapNow = gap;
      return out(speed < target ? 0.6 : 0, speed > target + 0.3 ? 0.4 : 0, m.revSteer,
        'REVERSING', 'Path blocked ahead. Reversing to make room.', -1);
    }
    m.hold = 2.5;
  }
  if (s.v < -0.1 && m.time >= (m.recoveryLatchUntil ?? -99))
    return out(0, 0.8, s.steer, 'REVERSING', 'Stopping before driving forward.', -1);

  const startReverse = (steer, len, forcedSteer) => {
    // No reverse when the road ahead is clear. On a straight road with
    // metres of forward gap, reversing is never the right move: drive
    // forward instead. Reverse stays for a genuinely blocked front
    // (overlap / tiny gap), a target behind, or a signal-free box-in.
    const frontOverlap = pts.some(p => p.z > 1.2 && p.z < CAR.front + 0.25 &&
      Math.abs(p.x) < CAR.halfWidth + 0.35);
    // Road limit counts too: at a pavement edge (Central Chowk ring) the
    // obstacle gap can be huge while every forward arc leaves the road.
    // Treating that as "clear, drive forward" trapped the car in a
    // boundary hold forever instead of reversing back onto the route.
    const forwardGap = Math.min(freeDist(allPts, 0, 1, 12),
      freeDist(allPts, s.steer || 0, 1, 12),
      roadLimit(0, 1, 12), roadLimit(s.steer || 0, 1, 12));
    const signalHold = signalStopping ||
      (signalInfo && !signalInfo.committed && signalInfo.stopDist < 15 &&
       (signalInfo.phase === 'red' || signalInfo.admissionHold));
    if (!frontOverlap && !signalHold && fwd > 1 && forwardGap >= 4) {
      m.rev = 0; m.stuck = 0; m.t = 0; m.revCooldownUntil = m.time + 3;
      s.gapNow = forwardGap;
      const fwdSteer = Math.max(-0.6, Math.min(0.6,
        Math.atan(CAR.wheelbase * 2 * left / Math.max(4, dist * dist))));
      return out(0.55, 0, fwdSteer, 'DRIVING',
        'Path ahead clear — driving forward, no reverse needed', 1);
    }
    if (rearDanger || m.time < m.revCooldownUntil) {
      // Never reverse toward a living actor or vehicle behind. Hold safely.
      s.gapNow = 0;
      return out(0, 1, steer, 'BLOCKED',
        rearDanger ? 'Holding position. Actor behind, reversing is not safe.'
                   : 'Holding position. Waiting before retry.', 0,
        { bypassExists: false, braking: true });
    }
    let bestRev = null;
    for (const c of [steer, steer / 2, 0, -steer / 2, -steer]) {
      const score = arcClearance(allPts, c, -1, 5) * 3 +
                    Math.min(freeDist(allPts, c, -1, 6), roadLimit(c,-1,6)) +
                    (Math.sign(c) === Math.sign(steer) ? 0.5 : 0);
      if (!bestRev || score > bestRev.score) bestRev = { c, score };
    }
    let chosen = forcedSteer != null ? forcedSteer : bestRev.c;
    if (Math.min(freeDist(allPts, chosen, -1, 2.2), roadLimit(chosen,-1,2.2)) < 1.2) {
      if (forcedSteer != null && Math.min(freeDist(allPts, bestRev.c, -1, 2.2),roadLimit(bestRev.c,-1,2.2)) >= 1.2)
        chosen = bestRev.c;
      else {
        m.revCooldownUntil = m.time + 1.8;
        s.gapNow = 0;
        return out(0, 1, 0, 'BLOCKED',
          'Blocked — holding, reverse path not clear', 0,
          { bypassExists: false, braking: true });
      }
    }
    m.revSteer = chosen;
    s.gapNow = freeDist(allPts,chosen,-1,8);
    m.rev = len; m.stuck = 0; m.t = 0; // noProgress keeps running
    return out(0, 1, m.revSteer, 'REVERSING', 'Path blocked ahead. Reversing to make room.', -1);
  };

  const R = CAR.wheelbase / Math.tan(CAR.maxSteer);
  if (!rearDanger && m.time >= m.revCooldownUntil &&
      Math.hypot(Math.abs(left) - R, fwd) < R - 1 && freeDist(allPts, 0, -1, 4) > 2.5)
    return startReverse(0, 4);

  const maxS = steerLimit(speed);
  let pursuit = fwd < 0 ? (left >= 0 ? 1 : -1) * maxS
                        : Math.atan(CAR.wheelbase * 2 * left / (dist * dist));
  pursuit = Math.max(-maxS, Math.min(maxS, pursuit));

  // Lane preference is soft on normal roads. On the actual divided Avenue,
  // start moving into the left carriageway early; the strict virtual footprint
  // veto remains independent of the soft centerline preference.
  let lane=null,lanePursuit=null;
  const nearLane=nearestRoadPoint(s.x,s.z),wide=s.strictMedian&&s.roadModel&&nearLane.edge.lanes>=4;
  if(s.route && !m.rev && finalDist>9){
    const near=nearLane,e=near.edge,a=GRAPH.nodes[e.a],b=GRAPH.nodes[e.b];
    const ux=(b.x-a.x)/e.length,uz=(b.z-a.z)/e.length,alignment=sh*ux+ch*uz;
    const nodeDist=Math.min(near.t,1-near.t)*e.length;
    if((wide||e.lanes===2) && e.district!=='Central Chowk' && Math.abs(alignment)>(wide?.80:.94) && (wide||nodeDist>13) && near.d<e.halfWidth-1){
      const dir=Math.sign(alignment),tx=ux*dir,tz=uz*dir,nx=tz,nz=-tx;
      const goalSide=(target0.x-near.x)*nx+(target0.z-near.z)*nz,lateral=(s.x-near.x)*nx+(s.z-near.z)*nz;
      const leftProjection=ch*nx-sh*nz,fwdProjection=sh*nx+ch*nz;
      const clear=!pts.some(p=>p.z>-2&&p.z<22&&Math.abs(lateral+p.x*leftProjection+p.z*fwdProjection)<4.65);
      if(Math.abs(goalSide)<(wide?6:5)||(!wide&&nodeDist>16)){
        const halfLanes=Math.max(1,Math.floor(e.lanes/2)),width=e.halfWidth/halfLanes;
        const offset=wide?width*(Math.min(halfLanes-1,Math.max(0,Math.floor(lateral/width)))+.5):e.halfWidth*.5;
        const look=Math.min(13,Math.max(7,speed*1.5));
        const wx=tx*look+nx*(offset-lateral),wz=tz*look+nz*(offset-lateral),gx=wx*ch-wz*sh,gz=wx*sh+wz*ch;
        lanePursuit=Math.max(-maxS,Math.min(maxS,Math.atan(2*CAR.wheelbase*gx/(gx*gx+gz*gz))));
        lane={lateral,offset,leftProjection,fwdProjection,angle:Math.atan2(tx,tz),wide:!!wide};
      }
    }
  }

  // Do not commit a virtual bypass into an observed oncoming lane.
  // A hold is only selected when the existing pose is outside the
  // approaching actor's extrapolated corridor; stopping in its path is
  // not treated as a successful yield.
  if(s.roadConstrained===true&&s.route&&!signalStopping&&!m.rev){
    const stationary=[...m.entities.values()].some(e=>e.visible&&profileOf(e.type).cat==='vehicle'&&e.speed<.2&&e.z>CAR.front&&e.z<19&&Math.abs(e.x)<4.2);
    const approaching=[...m.entities.values()].filter(e=>e.visible&&profileOf(e.type).cat==='vehicle'&&e.vf<-.85&&e.z>CAR.front&&e.z<32&&Math.abs(e.x)<5).sort((a,b)=>a.z-b.z)[0];
    if(!m.oncomingYieldId&&stationary&&approaching){
      const meet=Math.max(0,Math.min(9,(approaching.z-CAR.front*.5)/(-approaching.vf))),cross=approaching.x+(approaching.vl||0)*meet;
      if(Math.abs(cross)>CAR.halfWidth+.45&&Math.abs(cross)<5.5&&speed<3.5)m.oncomingYieldId=approaching.id;
    }
    if(m.oncomingYieldId!=null){
      const e=m.entities.get(m.oncomingYieldId);
      if(!e||e.z<-CAR.rear-2||e.vf>.35)m.oncomingYieldId=null;
      else if(e.visible||m.time-(e.lastSeen??m.time)<2){
        m.stuck=0;m.t=0;m.noProgress=0;s.gapNow=Math.max(0,e.z-CAR.front);m.decisionFocusId=e.id;
        return out(0,1,0,'BLOCKED','Yielding before bypass — oncoming '+profileOf(e.type).label,0);
      }else m.oncomingYieldId=null;
    }
  }

  // Stationary vehicle bypass in the fictional road frame. The maneuver
  // uses observed scan surfaces only, remains on the rendered pavement,
  // persists across ticks, and is rechecked against fresh observations.
  // It does not replace the route, the physical guard or emergency stop.
  let passSteer=null, passActive=false;
  const passNear=cityRoadGuard&&s.roadConstrained&&s.route&&!signalStopping?nearestRoadPoint(s.x,s.z):null;
  const passEdge=passNear?.edge;
  const passPoint=(plan,f)=>{
    const rel=f-plan.start,shift=plan.shift,back=plan.returnStart;
    const smooth=t=>t*t*t*(10-15*t+6*t*t),der=t=>30*t*t*(1-t)*(1-t);
    let lateral=plan.side,slope=0;
    if(rel<shift){const q=Math.max(0,Math.min(1,rel/shift));lateral=plan.initial+(plan.side-plan.initial)*smooth(q)+plan.initialSlope*shift*q*(1-q)**3;slope=(plan.side-plan.initial)*der(q)/shift+plan.initialSlope*(1-q)**2*(1-4*q);}
    else if(f>back){const q=Math.max(0,Math.min(1,(f-back)/plan.returnLength));lateral=plan.side+(plan.home-plan.side)*smooth(q);slope=(plan.home-plan.side)*der(q)/plan.returnLength;}
    return{x:plan.ax+plan.tx*f+plan.nx*lateral,z:plan.az+plan.tz*f+plan.nz*lateral,h:Math.atan2(plan.tx+plan.nx*slope,plan.tz+plan.nz*slope)};
  };
  const passF=plan=>(s.x-plan.ax)*plan.tx+(s.z-plan.az)*plan.tz;
  if(m.passPlan&&(!passNear||m.passPlan.edge!==passEdge||signalStopping))m.passPlan=null;
  if(!m.passPlan&&passEdge&&passEdge.lanes===2&&passEdge.district!=='Central Chowk'&&speed<.35&&m.noProgress>1.8&&!m.rev&&!legitimateWait&&m.time>=(m.passRetryAt??-99)){
    const a=GRAPH.nodes[passEdge.a],b=GRAPH.nodes[passEdge.b],ux=(b.x-a.x)/passEdge.length,uz=(b.z-a.z)/passEdge.length,alignment=ux*sh+uz*ch;
    const blocker=[...m.entities.values()].filter(e=>e.visible&&profileOf(e.type).cat==='vehicle'&&e.speed<.2&&m.time-(e.lastMoving??-Infinity)>=8&&e.z>CAR.front&&e.z<17&&Math.abs(e.x)<4.2).sort((a,b)=>a.gap-b.gap)[0];
    if(blocker&&Math.abs(alignment)>.90&&Math.min(passNear.t,1-passNear.t)*passEdge.length>24&&finalDist>25){
      const dir=Math.sign(alignment),tx=ux*dir,tz=uz*dir,nx=tz,nz=-tx,origin=dir>0?a:b;
      const f=(s.x-origin.x)*tx+(s.z-origin.z)*tz,initial=(s.x-origin.x)*nx+(s.z-origin.z)*nz;
      const observedWorld=pts.concat(ghosts).map(p=>({...p,wx:s.x+p.x*ch+p.z*sh,wz:s.z-p.x*sh+p.z*ch}));
      const observedBlock=observedWorld.filter(p=>p.id===blocker.id&&!p.ghost);
      const obstacleEnd=Math.max(...observedBlock.map(p=>(p.wx-origin.x)*tx+(p.wz-origin.z)*tz))+2.0;
      const dynamicHazard=[...m.entities.values()].some(e=>e.visible&&e.id!==blocker.id&&e.z>-8&&e.z<22&&Math.abs(e.x)<passEdge.halfWidth*2&&
        (e.speed>.35||['vru','animal'].includes(profileOf(e.type).cat)));
      const blockedSide=Math.sign(observedBlock.reduce((n,p)=>n+(p.wx-origin.x)*nx+(p.wz-origin.z)*nz,0));
      const coneOpposite=observedWorld.some(p=>p.type==='cone'&&Math.sign((p.wx-origin.x)*nx+(p.wz-origin.z)*nz)===-blockedSide);
      let winner=null;let diag={f,initial,obstacleEnd,dynamicHazard,road:0,point:0,reverse:0,range:0,valid:0};
      if(observedBlock.length&&!dynamicHazard){
        const limit=passEdge.halfWidth-CAR.halfWidth-.25;
        for(const curveScale of [3.25,4.0]){
         if(curveScale!==3.25&&(!s.roadModel||!coneOpposite||winner&&Math.sign(winner.side)===blockedSide))break;
         for(const side of [limit,-limit,limit-.25,-limit+.25,limit-.5,-limit+.5]){
          if(curveScale!==3.25&&Math.sign(side)!==blockedSide)continue;
          for(const reverse of curveScale===3.25?[0,2,4,6,8,10,12,14]:[12,14,16,18]){
            if(f-reverse<24||reverse&&rearDanger)continue;
            const yawAdjusted=Math.abs(alignment)<.985,alongHeading=yawAdjusted?sh*tx+ch*tz:1,lateralHeading=yawAdjusted?sh*nx+ch*nz:0,begin=f-reverse*alongHeading,startLateral=initial-reverse*lateralHeading,initialSlope=lateralHeading/alongHeading,shift=Math.max(9,Math.abs(side-startLateral)*curveScale),home=Math.max(-1.5,Math.min(1.5,initial)),returnStart=Math.max(begin+shift+2,obstacleEnd+CAR.rear+.8);
            const plan={edge:passEdge,id:blocker.id,type:blocker.type,ax:origin.x,az:origin.z,tx,tz,nx,nz,start:begin,initial:startLateral,initialSlope,side,shift,returnStart,returnLength:Math.max(9,Math.abs(side-home)*curveScale),home,reverse};
            plan.end=returnStart+plan.returnLength;
            if(plan.end>passEdge.length-23||plan.end-f>32){diag.range++;continue;}
            if(reverse&&(freeDist(allPts,0,-1,reverse+.6)<reverse+.5||roadLimit(0,-1,reverse+.6)<reverse+.5||arcClearance(pts,0,-1,reverse)<.12)){diag.reverse++;continue;}
            let min=Infinity,valid=true;
            for(let q=begin;q<plan.end+.001;q+=.35){
              const pose=passPoint(plan,Math.min(plan.end,q));
              if(!isDrivablePose(pose.x,pose.z,pose.h)){diag.road++;diag.lastRoad={q,side,reverse,pose};valid=false;break;}
              const c=Math.cos(pose.h),sn=Math.sin(pose.h);
              for(const p of observedWorld){const dx=p.wx-pose.x,dz=p.wz-pose.z,cl=pointClearance({x:dx*c-dz*sn,z:dx*sn+dz*c},0,0,1,0);
                const margin=p.type==='cone'?.18:profileOf(p.type).cat==='static'?.22:.24;
                if(cl<margin){diag.point++;diag.last={q,side,reverse,cl,margin,type:p.type};valid=false;break;}min=Math.min(min,cl);
              }
              if(!valid)break;
            }
            if(valid){diag.valid++;const score=reverse*.8+Math.abs(side-initial)*.3-min*4+(coneOpposite&&Math.sign(side)!==blockedSide?10:0)+(side<0?.2:0);if(!winner||score<winner.score)winner={...plan,score};}
          }
         }
        }
      }
      m.passDiag=diag;m.passRetryAt=m.time+.8;
      if(winner){
        m.passPlan=winner;
        if(winner.reverse>0&&speed<.5){const cmd=startReverse(0,winner.reverse,0);if(cmd.state==='REVERSING')return cmd;else m.passPlan=null;}
        else if(winner.reverse>0)m.passPlan=null;
      }
    }
  }
  if(m.passPlan){
    const plan=m.passPlan,f=passF(plan);
    if(f>=plan.end-.8){m.passPlan=null;m.passRetryAt=m.time+5;m.hold=0;}
    else if(f>=plan.start-.9){
      const ref=passPoint(plan,Math.max(plan.start,f)),ahead=passPoint(plan,Math.min(plan.end,f+1.0));
      const deltaYaw=Math.atan2(Math.sin(ahead.h-ref.h),Math.cos(ahead.h-ref.h)),headingError=Math.atan2(Math.sin(ref.h-s.h),Math.cos(ref.h-s.h)),
        crossError=(ref.x-s.x)*plan.nx+(ref.z-s.z)*plan.nz;
      const desiredSteer=Math.atan(CAR.wheelbase*deltaYaw/Math.max(.3,Math.hypot(ahead.x-ref.x,ahead.z-ref.z)))+headingError*1.1+Math.atan2(crossError*.9,speed+.8);
      passSteer=Math.max(-maxS,Math.min(maxS,desiredSteer));passActive=true;m.hold=0;
    }
  }

  // --- Path recovery: off-pavement or road-edge trap (Central Chowk) ---
  // If the current pose is already off the drivable footprint, every
  // candidate road gap is 0 and the normal planner can only hold BLOCKED
  // forever. Search short forward/reverse arcs for the one whose end pose
  // is back on pavement (or closest to the route waypoint / road centre)
  // with real obstacle clearance, then creep along it. Re-evaluated each
  // tick with hysteresis so the maneuver does not flip-flop.
  const poseDrivable = !cityRoadGuard ||
    (s.roadModel && s.strictMedian
      ? s.roadModel.isDrivablePose(s.x, s.z, s.h, { excludeMedians: true })
      : isDrivablePose(s.x, s.z, s.h));
  const roadTrap = (speed < 0.35 && m.noProgress > 4 &&
    roadLimit(pursuit, 1, 6) < 1.6 && roadLimit(0, 1, 6) < 1.6 &&
    !(focus && focus.inCorridor && focus.gap < 6)) ||
    (m.time < (m.recoveryLatchUntil ?? -99) && speed < 1.4 &&
     (!poseDrivable || roadLimit(0, 1, 6) < 2.5));
  if (cityRoadGuard && s.route && !signalStopping && !legitimateWait &&
      (!poseDrivable || s.roadBoundaryHold || roadTrap)) {
    const nearC = nearestRoadPoint(s.x, s.z);
    const aim = (target0 && dist < 45) ? target0 : { x: nearC.x, z: nearC.z };
    let bestRec = null;
    for (const dir of [1, -1]) {
      if (dir < 0 && rearDanger) continue;
      for (const steerC of [-0.6, -0.45, -0.3, -0.15, 0, 0.15, 0.3, 0.45, 0.6]) {
        const clearArc = arcClearance(allPts, steerC, dir, 3);
        if (clearArc < 0.12) continue;
        const k = Math.tan(steerC) / CAR.wheelbase, arc = dir * 3;
        const lf = Math.abs(k) < 1e-4 ? 0 : (1 - Math.cos(k * arc)) / k;
        const ff = Math.abs(k) < 1e-4 ? arc : Math.sin(k * arc) / k;
        const ex = s.x + ff * sh + lf * ch, ez = s.z + ff * ch - lf * sh;
        const eh = s.h + k * arc;
        const endDrivable = s.roadModel && s.strictMedian
          ? s.roadModel.isDrivablePose(ex, ez, eh, { excludeMedians: true })
          : isDrivablePose(ex, ez, eh);
        const endNear = nearestRoadPoint(ex, ez);
        // Intermediate poses must stay drivable too (unless already off
        // pavement escaping); an end-only check chose arcs whose first
        // step hit the island and held forever.
        let invalidSamples = 0;
        if (poseDrivable) {
          for (let d = 0.5; d <= 3; d += 0.5) {
            const a2 = dir * d;
            const lf2 = Math.abs(k) < 1e-4 ? 0 : (1 - Math.cos(k * a2)) / k;
            const ff2 = Math.abs(k) < 1e-4 ? a2 : Math.sin(k * a2) / k;
            const px = s.x + ff2 * sh + lf2 * ch, pz = s.z + ff2 * ch - lf2 * sh;
            const ok = s.roadModel && s.strictMedian
              ? s.roadModel.isDrivablePose(px, pz, s.h + k * a2, { excludeMedians: true })
              : isDrivablePose(px, pz, s.h + k * a2);
            if (!ok) invalidSamples++;
          }
        }
        let score = Math.hypot(aim.x - ex, aim.z - ez) + endNear.d * 1.5
          + invalidSamples * 30
          - Math.min(clearArc, 2) * 2 - (endDrivable ? 25 : 0)
          - (m.recoveryDir === dir && Math.abs((m.recoverySteer ?? 9) - steerC) < 0.01 ? 3 : 0);
        if (!bestRec || score < bestRec.score) bestRec = { dir, steer: steerC, score, clearArc };
      }
    }
    if (bestRec) {
      m.recoveryDir = bestRec.dir; m.recoverySteer = bestRec.steer;
      m.recoveryLatchUntil = m.time + 3;
      m.stuck = 0; m.t = 0; m.noProgress = Math.max(0, m.noProgress - dt);
      m.blockedUntil = -99; m.rev = 0;
      s.gapNow = Math.max(0, Math.min(12, bestRec.clearArc));
      const creep = speed < 0.9;
      return out(creep ? 0.5 : 0, speed > 1.3 ? 0.5 : 0, bestRec.steer,
        bestRec.dir < 0 ? 'REVERSING' : 'AVOIDING',
        'Recovering onto the paved route at Central Chowk', bestRec.dir);
    }
  } else { m.recoveryDir = null; m.recoverySteer = null; }

  // Evaluate every steering candidate, left and right, against ALL nearby
  // actors with class-weighted clearance cost plus soft road bounds.
  const L = Math.max(3, Math.min(8, dist));
  m.debugCandidates = [];
  // Keep gentle corrections available until the rear clears a stationary vehicle.
  const fineSteering = s.roadConstrained && speed < 2 && !signalStopping &&
    [...m.entities.values()].some(e=>e.visible && e.speed<.2 && e.z>-5 && e.z<17 &&
      Math.abs(e.x)<5 && profileOf(e.type).cat==='vehicle');
  const candidates = [...new Set([pursuit, ...(passActive?[passSteer]:[]), ...(lane ? [lanePursuit] : []), ...(fineSteering?[.06,-.06]:[]), -0.6, -0.48, -0.36, -0.24, -0.12, 0, 0.12, 0.24, 0.36, 0.48, 0.6]
    .filter(a => Math.abs(a) <= maxS + 1e-6))];
  let best = null, roomL = 0, roomR = 0;
  for (const steer of candidates) {
    const k = Math.tan(steer) / CAR.wheelbase;
    const roadHorizon=passActive?Math.max(2.0,Math.min(3.2,speed*speed/8+2)):Math.max(2,Math.min(8,speed*speed/(2*8)+1,L+2));
    const roadGap=roadLimit(steer,1,roadHorizon);
    const obstacleGap=freeDist(fwdPts,steer,1);
    const roadLimited=roadGap<roadHorizon&&roadGap<obstacleGap;
    const gap=roadLimited?roadGap:obstacleGap;
    const endL = Math.abs(k) < 1e-4 ? 0 : (1 - Math.cos(k * L)) / k;
    const endF = Math.abs(k) < 1e-4 ? L : Math.sin(k * L) / k;
    const { cost: classCost, clear } = arcCost(fwdPts, steer, Math.min(6, L));
    let cost = Math.hypot(left - endL, fwd - endF) +
               Math.max(0, Math.min(L + 2, dist) - gap) * 3 +
               Math.abs(steer - s.steer) * 1.5 + classCost;
    let passMarginClear=false;
    if(passActive){
      const shortClear=arcClearance(pts,steer,1,Math.min(2.0,roadHorizon));
      const shortPrediction=arcClearance(allPts,steer,1,Math.min(2.0,roadHorizon));
      const vulnerable=allPts.filter(p=>['vru','animal'].includes(profileOf(p.type).cat));
      const moving=allPts.filter(p=>p.ghost&&profileOf(p.type).cat==='vehicle');
      const vulnerableClear=arcClearance(vulnerable,steer,1,Math.min(3,roadHorizon));
      const movingClear=arcClearance(moving,steer,1,Math.min(3,roadHorizon));
      const knownStaticCorridor=!allPts.some(p=>p.ghost||['vru','animal'].includes(profileOf(p.type).cat)||Math.hypot(p.vx||0,p.vz||0)>.25);
      passMarginClear=gap<3&&roadGap>=1.8&&knownStaticCorridor&&shortClear>.15&&shortPrediction>.15&&arcClearance(pts,s.steer,1,.5)>.12;
      const cautiousGap=passMarginClear?Math.max(2.2,gap):gap;
      cost=70*Math.abs(steer-passSteer)+Math.abs(steer-s.steer)*2+Math.max(0,2.5-cautiousGap)*20+Math.max(0,.25-shortClear)*180+Math.max(0,.25-shortPrediction)*180;
      if(shortClear<.12||shortPrediction<.12||vulnerableClear<1.1||movingClear<.7||roadGap<1.1||cautiousGap<1.2)cost+=1e5;
    }
    if(lane&&!passActive){
      const lateral=lane.lateral+endL*lane.leftProjection+endF*lane.fwdProjection;
      const yaw=Math.atan2(Math.sin(s.h+k*L-lane.angle),Math.cos(s.h+k*L-lane.angle));
      cost += 5*Math.abs(lateral-lane.offset)+8*Math.abs(yaw)+22*Math.max(0, CAR.halfWidth+.18-lateral);
    }
    if (s.route&&!passActive) {
      // Road frame containment against the nearest graph edge.
      const wx = s.x + endF * sh + endL * ch, wz = s.z + endF * ch - endL * sh;
      const near = nearestRoadPoint(wx, wz);
      const a = GRAPH.nodes[near.edge.a], b = GRAPH.nodes[near.edge.b];
      const nearNode = Math.min(Math.hypot(wx - a.x, wz - a.z),
                                Math.hypot(wx - b.x, wz - b.z)) < 20;
      // Intersection apron: turning across the box is legal.
      const limit = near.edge.halfWidth - CAR.halfWidth - 0.35 + (nearNode ? 9 : 0);
      if (near.d > limit) cost += (near.d - limit) * 40;
      const tangent = Math.atan2(b.x - a.x, b.z - a.z);
      let yawDev = Math.abs(((s.h + k * L - tangent) % Math.PI + Math.PI) % Math.PI);
      if (yawDev > Math.PI / 2) yawDev = Math.PI - yawDev;
      if (!nearNode && yawDev > 0.61) cost += (yawDev - 0.61) * 12;
    } else if (Math.abs(endL) > 8.5) cost += (Math.abs(endL) - 8.5) * 2;
    if (m.hold > 0 && steer * m.dir <= 0) cost += 6;
    if(roadGap<roadHorizon)cost += 6*(roadHorizon-roadGap);
    if(roadGap<.5)cost += 1e6;
    if (steer > 0.1) roomL = Math.max(roomL, gap);
    if (steer < -0.1) roomR = Math.max(roomR, gap);
    (m.debugCandidates = m.debugCandidates || []).push(
      { steer, gap, clear, cost, roadLimited, roadGap, pathClear: clear > 0 && gap > 0, chosen: false });
    if (!best || cost < best.cost) best = { steer, gap, cost, clear, roadLimited, passMarginClear };
  }
  // A parked vehicle can make the long-horizon route cost prefer a
  // blocked straight path over a safe incremental bypass. Only switch
  // while moving slowly, after checking raw short-arc clearance and
  // road containment; never use this to evade genuine overlap or signals.
  let vehicleRecovery = null;
  if (!passActive && speed<1.2 && !signalStopping && (best.gap<1.65 || m.time<m.blockedUntil)) {
    for (const e of m.entities.values()) {
      if (e.visible && profileOf(e.type).cat==='vehicle' && e.speed<.2 &&
          e.z>1.2 && e.gap<10 && Math.abs(e.x)<4.2 &&
          (!vehicleRecovery||e.gap<vehicleRecovery.gap)) vehicleRecovery=e;
    }
    if(vehicleRecovery){
      let alternate=null;
      for(const c of m.debugCandidates){
        if(c.gap<3 || c.clear<.12 || arcClearance(pts,c.steer,1,2)<.12 ||
           arcClearance(pts,s.steer,1,.5)<.08) continue;
        let contained=true;
        if(s.route){
          const k=Math.tan(c.steer)/CAR.wheelbase;
          for(let d=.5;d<=2;d+=.5){
            const lf=Math.abs(k)<1e-4?0:(1-Math.cos(k*d))/k,
                  ff=Math.abs(k)<1e-4?d:Math.sin(k*d)/k;
            const near=nearestRoadPoint(s.x+ff*sh+lf*ch,s.z+ff*ch-lf*sh);
            if(near.d>near.edge.halfWidth-CAR.halfWidth-.35 || (cityRoadGuard&&!isDrivablePose(s.x+ff*sh+lf*ch,s.z+ff*ch-lf*sh,s.h+k*d))){contained=false;break;}
          }
        }
        if(contained&&(!alternate||c.cost<alternate.cost))alternate=c;
      }
      if(alternate) {
        best=alternate;
        if(m.vehicleRecoveryId!==vehicleRecovery.id) {
          m.vehicleRecoveryId=vehicleRecovery.id; m.vehicleRecoverySince=m.time;
        }
      } else vehicleRecovery=null;
    }
  }
  if(!vehicleRecovery){m.vehicleRecoveryId=null;m.vehicleRecoverySince=null;}
  m.hold -= dt;
  if(passActive&&best.cost>=1e5){
    s.gapNow=0;m.decisionFocusId=m.passPlan.id;
    return out(0,1,s.steer,'BLOCKED','Holding before stationary bypass — current corridor not clear',0);
  }
  const { steer, clear, roadLimited } = best;
  for (const c of m.debugCandidates) c.planned = c.steer === steer;
  let gap = best.passMarginClear?Math.max(2.2,best.gap):best.gap;
  // Raw overlap: never hide an actor intersecting the front box.
  let overlap = null, coneMargin = [], parkedMargin = [];
  for (const p of pts) {
    if (p.z > 1.2 && p.z < CAR.front + 0.25 &&
        Math.abs(p.x) < CAR.halfWidth + 0.35) {
      // Actual body contact and moving/living actors still require
      // the original full stop. A static cone or observed stationary
      // vehicle in just the extra margin can permit a checked crawl
      // when both short arcs leave positive clearance.
      const actualClear=pointClearance(p,0,0,1,0),e=m.entities.get(p.id);
      if (p.type==='cone' && actualClear > .05) coneMargin.push(p);
      else if(profileOf(p.type).cat==='vehicle' && e?.visible && e.speed<.2 &&
              m.time-(e.lastMoving??-Infinity)>=8 && actualClear>.1) parkedMargin.push(p);
      else { overlap=p;break; }
    }
  }
  let marginCreep=false;
  if (!overlap && coneMargin.length) {
    marginCreep = speed < 2.5 && (best.gap > 2||best.passMarginClear) &&
      arcClearance(coneMargin,s.steer,1,1.5) > .05 &&
      arcClearance(coneMargin,steer,1,1.5) > .05;
    if (!marginCreep) overlap=coneMargin[0];
  }
  let parkedCreep=false;
  if (!overlap && parkedMargin.length) {
    parkedCreep = speed<1.2 && (best.gap>3||best.passMarginClear) &&
      arcClearance(parkedMargin,s.steer,1,.5)>.1 &&
      arcClearance(parkedMargin,steer,1,1.5)>.1;
    if(!parkedCreep) overlap=parkedMargin[0];
  }
  m.debugOverlap = overlap
    ? { id: overlap.id, type: overlap.type, x: overlap.x, z: overlap.z } : null;
  if (overlap) {
    const ovE = m.entities.get(overlap.id) ||
      { id: overlap.id, type: overlap.type, x: overlap.x, z: overlap.z,
        gap: 0, speed: 0, blockedTime: 0, lastHorn: -99, hornCount: 0 };
    m.focus = { ref: ovE, id: ovE.id, type: ovE.type };
    gap = 0;
    s.gapNow = 0;
    if (!clearingJunction && !passActive && !rearDanger && m.time >= m.revCooldownUntil && speed < 0.5) {
      const awaySteer = Math.sign(overlap.x || -1) * 0.35;
      return startReverse(awaySteer, 2.5, awaySteer);
    }
    m.blockedUntil = m.time + 0.9;
    const label = profileOf(overlap.type).label || overlap.type;
    return out(0, 1, 0, 'BLOCKED',
      'Blocked by ' + label + ' — holding', 0,
      { bypassExists: false, braking: true });
  }
  s.gapNow = gap;
  const bypassExists = gap > 8 && clear > 0.8;
  if(legitimateWait&&!bypassExists&&gap<1.6&&(!clearingJunction||focusProf.cat==='vru'||focusProf.cat==='animal')){
    m.decisionFocusId=focus.id;
    return out(0,1,s.steer,'BLOCKED',`Waiting for ${focusProf.label} to clear the lane`,0);
  }

  // Reroute the virtual city when a confirmed persistent obstruction is
  // near a junction and no local bypass exists. Do not infer a road
  // closure from a crossing pedestrian, moving actor or red-light wait.
  if(s.roadConstrained===true && cityRoadGuard && !signalStopping && !bypassExists &&
      speed<.56 && m.noProgress>4 && focus && focus.visible && focus.gap<10 &&
      focus.inCorridor && focus.speed<.2 &&
      (focusProf.cat==='static' || (focusProf.cat==='vehicle' && m.time-(focus.lastMoving??-Infinity)>8))) {
    const blocked=nearestRoadPoint(focus.wx,focus.wz), here=nearestRoadPoint(s.x,s.z);
    if(blocked && here && Math.min(here.t,1-here.t)*here.edge.length<=18){
      const edgeId=GRAPH.edges.indexOf(blocked.edge);
      if(!(m.replannedEdges instanceof Set))m.replannedEdges=new Set();
      if(!m.replannedEdges.has(edgeId)){
        m.replannedEdges.add(edgeId);
        const alternate=planRoute(s,s.goal,{respectHeading:true,excludeEdges:[...m.replannedEdges]});
        if(alternate&&alternate.waypoints.length>1){
          const adjusted=s.adjustLaneRoute?.(alternate)||alternate;s.route=adjusted.waypoints;s.goal=adjusted.destination;
          m.best=Infinity;m.tBest=Infinity;m.noProgress=0;m.t=0;m.stuck=0;
          m.progressX=null;m.progressZ=null;m.rev=0;m.hold=0;m.blockedUntil=-99;
          return out(0,1,s.steer,'BLOCKED','Recalculating route around persistent road blockage',0);
        }
      }
    }
  }

  // Patience before reversing out: living and vehicle blockers may move
  // (a cow needs time, and the deadlock nudge needs its timeout first).
  // Static things never move, so do not wait on a cone.
  // A cone can be the closest return while a cow or person actually
  // blocks the narrow lane. Keep a stationary wait long enough for the
  // class's courtesy timer rather than reversing every second.
  let patientBlocker = null;
  for (const e of m.entities.values()) {
    if (e.visible && e.inCorridor && e.gap < CAR.horn.blockRange && e.speed < 0.2 &&
        !e.clearing && profileOf(e.type).cat !== 'static' &&
        (!patientBlocker || e.gap < patientBlocker.gap)) patientBlocker = e;
  }
  const vehiclePatient=patientBlocker && profileOf(patientBlocker.type).cat==='vehicle';
  const patience = patientBlocker ? (vehiclePatient ? 3 : 14) : 1;
  const canWait = patientBlocker && (!clearingJunction||profileOf(patientBlocker.type).cat==='vru'||profileOf(patientBlocker.type).cat==='animal') && !passActive && !vehicleRecovery && !bypassExists && speed < 0.56 &&
    (gap < 1.6 || m.patientBlockerId === patientBlocker.id);
  if (!canWait) { m.patientBlockerId = null; m.patientSince = null; }
  if (canWait && m.patientBlockerId !== patientBlocker.id) {
    m.patientBlockerId = patientBlocker.id; m.patientSince = m.time;
  }
  if (canWait && m.time - m.patientSince < patience) {
    m.stuck = 0;
    // The vehicle progress clock must continue across noisy changes to
    // stationary actor corridor classification; never reset it forever.
    if(!vehiclePatient)m.t=0;
    else m.t+=dt;
    m.decisionFocusId = patientBlocker.id;
    return out(0, 1, steer, 'BLOCKED', `Waiting — ${profileOf(patientBlocker.type).label} blocking lane`, 0,
      { bypassExists: false, braking: true });
  }

  // Stuck path recovery: stopped, road-limited (not a real actor queue),
  // and making no progress toward the waypoint. Replan the route from the
  // current pose instead of holding BLOCKED at a chowk/junction forever.
  // Throttled so it cannot thrash; legitimate waits and patient blockers
  // above already returned, so this never interrupts a real queue.
  if (cityRoadGuard && s.route && !signalStopping && !legitimateWait &&
      !passActive && speed < 0.12 && gap < 1.6 && roadLimited &&
      m.noProgress > 5 && m.time >= (m.replanAt ?? -99)) {
    m.replanAt = m.time + 6;
    const alternate = planRoute(s, s.goal, { respectHeading: false });
    if (alternate && alternate.waypoints.length > 1) {
      const adjusted = s.adjustLaneRoute?.(alternate) || alternate;
      s.route = adjusted.waypoints; s.goal = adjusted.destination;
      m.best = Infinity; m.tBest = Infinity; m.noProgress = 0; m.t = 0;
      m.stuck = 0; m.progressX = null; m.progressZ = null;
      m.rev = 0; m.hold = 0; m.blockedUntil = -99;
      return out(0, 1, s.steer, 'BLOCKED',
        'Recalculating route — recovering path at junction', 0);
    }
  }

  m.stuck = speed < 0.3 && gap < 1.6 ? m.stuck + dt : 0;
  if (dist < (m.tBest ?? 1e9) - 1) { m.tBest = dist; m.t = 0; } else m.t += dt;
  if (m.t > 14 && gap >= 2.5) m.t = 0; // clear road ahead: keep driving, never reverse
  if (!clearingJunction && !passActive&&(m.stuck > patience || (m.t > 14 && gap < 2.5))) {
    m.dir = Math.abs(roomL - roomR) > 1 ? (roomL > roomR ? 1 : -1) : (left >= 0 ? 1 : -1);
    return startReverse(-m.dir * maxS, 5);
  }

  // Target speed: route, steering, gap/TTC, and class pass-speed caps.
  const roadNear = nearestRoadPoint(s.x, s.z);
  const roadEdge = roadNear.edge;
  m.activeEdge = roadEdge;
  const speedLimit = s.route ? roadEdge.speed : Math.max(roadEdge.speed, 8);
  let target = Math.min(speedLimit, Math.sqrt(6 * Math.max(0, finalDist - 0.5)) + 0.5);
  // The higher toy Bazaar cruise applies only on clear routed stretches.
  // Retain its former ceiling near traffic or a signal approach.
  const bazaarCruise=s.route && roadEdge.district==='Bazaar';
  if(bazaarCruise && ((signalInfo && signalInfo.stopDist<42) ||
      pts.some(p=>p.z>0&&p.z<20&&Math.abs(p.x)<4.65)))
    target=Math.min(target,6);
  if (signalStopping) {
    target = Math.min(target,
      Math.sqrt(5 * Math.max(0, signalInfo.stopDist - 5.6)) + 0.15);
  }
  // Speed breakers ahead within 10 m.
  let breakerNear = false;
  for (const b of SPEED_BREAKERS) {
    const dxb = b.x - s.x, dzb = b.z - s.z;
    const f = dxb * sh + dzb * ch, l = dxb * ch - dzb * sh;
    if (f > -3 && f < 12 && Math.abs(l) < b.width / 2 + 2) {
      breakerNear = true;
      target = Math.min(target, b.targetSpeed + Math.max(0, f - 2) * 0.35, bazaarCruise?6:Infinity);
    }
  }
  // Central Chowk yield zone.
  const chowkDist = Math.hypot(s.x, s.z);
  let chowkYield = false;
  if (chowkDist < 48) {
    target = Math.min(target, 5.5);
    for (const e of m.entities.values())
      if (profileOf(e.type).cat === 'vehicle' && e.gap > 0 && e.gap < 14 &&
          Math.abs(e.vl) > 1) { chowkYield = true; target = Math.min(target, 2.5); }
  }
  // Curve braking: sharp route turn within 35 m.
  if (s.route && s.route.length > 1) {
    const w0 = s.route[0], d0 = Math.hypot(w0.x - s.x, w0.z - s.z);
    if (d0 < 35) {
      const a1 = Math.atan2(w0.x - s.x, w0.z - s.z);
      let dev = Math.abs(((a1 - s.h) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
      if (dev > 0.5) target = Math.min(target, 3.5 + d0 * 0.3);
    }
  }
  if (clear < 0.5) target = Math.min(target, 2);
  if (marginCreep) target = Math.min(target, .8);
  if (vehicleRecovery || parkedCreep) target = Math.min(target, .9);
  if(passActive)target=Math.min(target,best.passMarginClear ? .55 : 1.35);
  if (Math.abs(steer) > 0.22) target = Math.min(target, 3.5);
  // Pass speed cap from every nearby actor, not only focus, so a cone
  // focus never removes caution near a cow or person beside it.
  for (const e of m.entities.values()) {
    if (e.gap < 0 || e.gap >= 18 || Math.abs(e.x) > 5) continue;
    const near = Math.max(0, 1 - Math.max(0, e.gap) / 18);
    target = Math.min(target, profileOf(e.type).passSpeed + (1 - near) * 4);
  }
  const ttc = speed > 0.5 && gap < 16 ? gap / speed : 99;

  let state = 'DRIVING', reason = 'Path clear. Following the route to the destination.';
  // Swept CPA: brake early for predicted close approach. Relative motion
  // of a static cone comes from ego motion, not a crossing road user.
  let cpaThreat = null, cpaCap = Infinity;
  for (const e of m.entities.values()) {
    const rx = e.x, rz = e.z - 1.5;
    const rvx = (e.vl || 0), rvz = (e.vf || 0) - speed;
    const vv = rvx * rvx + rvz * rvz;
    if (vv < 0.01 || rz < 0) continue;
    const tCpa = Math.max(0, Math.min(2, -(rx * rvx + rz * rvz) / vv));
    const cx = rx + rvx * tCpa, cz = rz + rvz * tCpa;
    const grow = e.type === 'dog' ? 1.1 : e.type === 'person' ? 0.9 :
                 e.type === 'bike' ? 0.8 : 0.5;
    const separation = Math.hypot(cx,cz);
    if (separation < CAR.halfWidth + grow && tCpa < 2.2 && speed > 3) {
      const cap = Math.max(1.5, speed - (2.2 - tCpa) * 2.2);
      target = Math.min(target, cap);
      if (cap < cpaCap || (cap === cpaCap && separation < cpaThreat.separation)) {
        cpaCap = cap;
        cpaThreat = { e, tCpa, separation };
      }
    }
  }
  if (cpaThreat) {
    const {e,tCpa,separation}=cpaThreat, prof=profileOf(e.type);
    const crossing = prof.cat !== 'static' && Math.abs(e.vl) > .3;
    const kind = prof.cat === 'static' ? 'static' : crossing ? 'crossing' : e.speed < .2 ? 'stationary' : 'longitudinal';
    m.debugCpa = { id:e.id, x:e.x, z:e.z, tCpa, separation, kind, visible:e.visible };
    m.decisionFocusId = e.id;
    state = 'SLOWING';
    reason = !e.visible ? 'Slowing near last observed '+prof.label :
      kind === 'static' ? 'Slowing near '+prof.label+' ahead' :
      kind === 'crossing' ? 'Yielding to '+prof.label+' crossing ahead' :
      kind === 'stationary' ? 'Slowing near stationary '+prof.label+' ahead' :
      'Reducing speed near '+prof.label+' ahead';
  }
  const avoiding = Math.abs(steer - (lanePursuit ?? pursuit)) > 0.12;
  if (avoiding) m.avoidUntil = m.time + 0.8;             // hysteresis hold
  if (avoiding || m.time < m.avoidUntil) {
    state = 'AVOIDING';
    m.decisionFocusId = focus?.id ?? null;
    reason = avoiding ? (focus ? avoidReason(focus, steer)
                   : roadLimited ? 'Adjusting steering to stay on paved road'
                   : `Obstacle on the direct path. ${steeringDescription(steer)} to avoid it.`)
                   : 'Maintaining clearance after avoidance maneuver.';
  }

  if (gap < 16 && gap < dist) {
    const safe = Math.sqrt(6 * Math.max(0, gap - 1));
    if (safe < target) {
      target = safe;
      if (state !== 'AVOIDING' || ttc < 3) {
        state = 'SLOWING'; m.slowUntil = m.time + 0.5;
        m.decisionFocusId = focus?.id ?? null;
        reason = focus ? slowReason(focus, gap) : roadLimited ? 'Slowing to remain within paved road' : `Obstacle ${gap.toFixed(1)} m ahead. Reducing speed.`;
      }
    }
    if (speed > 1 && speed * speed / (2 * Math.max(0.1, gap - 0.4)) > CAR.maxBrakeDecel) {
      m.decisionFocusId = focus?.id ?? null;
      return out(0, 1, steer, 'EMERGENCY',
        focus ? `Emergency braking for ${focusProf.label} ${gap.toFixed(1)} m ahead.`
              : roadLimited ? 'Braking for pavement boundary' : `Obstacle ${gap.toFixed(1)} m ahead. Emergency braking.`,
        1, { bypassExists, braking: true });
    }
    if (gap < 1.2) {
      m.blockedUntil = m.time + 0.9;
      m.decisionFocusId = focus?.id ?? null;
      const waiting = focus && focus.still >= CAR.horn.stillAfter;
      const reason2 = !focus ? (roadLimited?'Pavement boundary ahead — holding':'Stopped. Obstacle directly ahead.')
        : focusProf.cat === 'static'
          ? `Road blocked by ${focusProf.label} — holding`
        : focus.clearing ? `Waiting — ${focusProf.label} clearing lane`
        : waiting ? `Waiting — ${focusProf.label} in lane`
        : `Stopped. ${focusProf.label} directly ahead.`;
      return out(0, 1, steer, 'BLOCKED', reason2, 0,
        roadLimited&&!focus?null:{ bypassExists: false, braking: true });
    }
  }
  // Clearing the junction: keep rolling at a steady pace instead of
  // creeping to a stop mid-junction because of side actors / turn caps.
  // Real close obstacles already returned above (gap<1.2, overlap).
  if (clearingJunction && gap > 3 && state !== 'EMERGENCY') {
    target = Math.max(target, 3.4);
    if (state === 'SLOWING' || state === 'DRIVING') { state = 'DRIVING'; reason = 'Clearing the junction'; }
  }
  if (parkedCreep && (state==='DRIVING'||state==='AVOIDING'||state==='SLOWING')) {
    state='AVOIDING'; reason='Creeping past stationary '+profileOf(parkedMargin[0].type).label+' with checked clearance';
    m.decisionFocusId=parkedMargin[0].id ?? null;
  }
  if (passActive && (state==='DRIVING'||state==='AVOIDING'||state==='SLOWING')) {state='AVOIDING';reason='Following checked within-road bypass around stationary '+profileOf(m.passPlan.type).label;m.decisionFocusId=m.passPlan.id;}
  if (vehicleRecovery && (state==='DRIVING'||state==='AVOIDING'||state==='SLOWING')) {
    state='AVOIDING'; reason='Creeping along checked bypass around stationary '+profileOf(vehicleRecovery.type).label;
    m.decisionFocusId=vehicleRecovery.id;
  }
  if (marginCreep && state==='DRIVING') {
    state='SLOWING'; reason='Creeping past nearby cone with checked clearance';
    m.decisionFocusId=coneMargin[0].id ?? null;
  }
  if (state === 'DRIVING' && m.time < m.slowUntil) {
    state = 'SLOWING'; reason = 'Maintaining cautious speed after slowing.';
    m.decisionFocusId = focus?.id ?? null;
  }
  let holdBrake = false;
  if(passActive&&gap>2&&!overlap)m.blockedUntil=-99;
  if(vehicleRecovery && m.time-m.vehicleRecoverySince>=.25 && gap>3 && !overlap) m.blockedUntil=-99;
  if (!clearingJunction && m.time < m.blockedUntil && state !== 'EMERGENCY') {
    target = 0; holdBrake = true;
    state = 'BLOCKED';
    m.decisionFocusId = focus?.id ?? null;
    reason = focus
      ? `Blocked by ${focusProf.label} — holding`
      : 'Blocked — holding';
  }

    if ((state === 'AVOIDING' || state === 'SLOWING') && !focus &&
        (/Obstacle on the direct path/.test(reason) ||
         /^Obstacle [\d.]+ m ahead/.test(reason))) {
      let bestE = null, bestD = Infinity;
      for (const e of m.entities.values()) {
        const d = Math.hypot(e.x, e.z);
        if (e.visible && e.z > 0 && d < bestD) { bestD = d; bestE = e; }
      }
      if (bestE) {
        reason = 'Passing ' + (profileOf(bestE.type).label || bestE.type) + ' cautiously';
        m.decisionFocusId = bestE.id;
      }
    }
  if (signalInfo && signalInfo.stopDist < 42) {
    if (signalStopping && (state === 'DRIVING' || state === 'SLOWING')) {
      state = 'SIGNAL_WAIT';
      m.decisionFocusId = null;
      reason = signalInfo.admissionHold ? 'Waiting for junction admission' : signalInfo.phase === 'red'
        ? 'Red signal — stopping at line' : 'Amber signal — stopping';
    } else if (clearingJunction && state === 'DRIVING') {
      reason = 'Clearing the junction';
    } else if (signalInfo.phase === 'amber' && state === 'DRIVING') {
      reason = 'Amber signal — clearing intersection';
    } else if (signalInfo.phase === 'green' && state === 'DRIVING') {
      reason = 'Green signal — proceeding';
    }
  } else if (breakerNear && state === 'DRIVING') {
    reason = 'Slowing for speed breaker';
  } else if (chowkYield && state === 'DRIVING') {
    state = 'SLOWING'; reason = 'Yielding at Central Chowk';
  }
  // Turn indicator from route turn or deliberate bypass.
  let indicator = 'none';
  if (s.route && s.route.length) {
    const w0 = s.route[0], d0 = Math.hypot(w0.x - s.x, w0.z - s.z);
    if (d0 < 25) {
      const a1 = Math.atan2(w0.x - s.x, w0.z - s.z);
      let dev = ((a1 - s.h) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
      if (Math.abs(dev) > 0.38) indicator = dev > 0 ? 'left' : 'right';
    }
  }
  if (Math.abs(steer - pursuit) > 0.14)
    indicator = steer > .08 ? 'left' : steer < -.08 ? 'right' : 'none';
  if(typeof s.applyDrivePreference==='function'){
    const preferred=s.applyDrivePreference(target,speedLimit);if(Number.isFinite(preferred))target=Math.max(0,Math.min(target,preferred));
  }
  const e = target - speed;
  const clearRoad = !focus || focus.gap >= 20;
  const gain = clearRoad && Math.abs(steer) < 0.15 ? 0.9 : 0.6;
  const cmdF = out(holdBrake ? 0 : e > 0 ? Math.min(1, e * gain) : 0,
             holdBrake ? 1 : e < -0.3 ? Math.min(1, -e * 0.35) : 0,
             holdBrake ? (s.steer||0) : steer, state, reason, holdBrake ? 0 : 1,
             { bypassExists, braking: e < -0.3,
               signalWait: !!signalStopping ||
                 (signalInfo && signalInfo.phase === 'red' && signalInfo.stopDist < 15) });
  cmdF.indicator = indicator;
  cmdF.speedLimit = speedLimit;cmdF.targetSpeedMps=target;
  cmdF.signal = signalInfo;
  return cmdF;
}

function steeringDescription(steer) {
  return steer > .08 ? 'Steering left' : steer < -.08 ? 'Steering right' : 'Taking a straighter path';
}
function avoidReason(focus, steer) {
  const direction = steeringDescription(steer);
  switch (focus.type) {
    case 'cone': return 'Steered around cone (static)';
    case 'building': case 'obstacle': return `${direction} around static obstacle`;
    case 'person': return Math.abs(focus.vl) > 0.3
      ? 'Yielding to crossing pedestrian' : 'Passing pedestrian cautiously';
    case 'cow': return 'Passing cow cautiously';
    case 'dog': return 'Slowing for darting dog';
    case 'bike': return 'Overtaking bike with wide clearance';
    case 'truck': return 'Passing truck with wide clearance';
    default: return focus.clearing
      ? `Waiting — ${profileOf(focus.type).label} clearing lane`
      : `${direction} around ${profileOf(focus.type).label}`;
  }
}
function slowReason(focus, gap) {
  if (focus.clearing) return `Waiting — ${profileOf(focus.type).label} clearing lane`;
  switch (focus.type) {
    case 'person': return Math.abs(focus.vl) > .3 ? 'Yielding to crossing pedestrian' : 'Slowing near pedestrian ahead';
    case 'cow': return 'Passing cow cautiously';
    case 'dog': return 'Slowing for darting dog';
    case 'cone': return 'Slowing for tight cone gap';
    default: return `${profileOf(focus.type).label} ${gap.toFixed(1)} m ahead. Reducing speed.`;
  }
}

// Virtual 360° LiDAR. Obstacles are circles {x, z, r, type, id}, or
// capsules {x, z, r, len, h, type, id} for long things like a truck.
// Points carry the obstacle class, identity and velocity (Doppler LiDAR),
// so the brain knows WHAT it is looking at, not just that something is there.
let nextEntityId = 1;
const BEAM_SIN = new Float64Array(LIDAR.beams);
const BEAM_COS = new Float64Array(LIDAR.beams);
for (let i = 0; i < LIDAR.beams; i++) {
  const a = -Math.PI + 2 * Math.PI * i / LIDAR.beams;
  BEAM_SIN[i] = Math.sin(a); BEAM_COS[i] = Math.cos(a);
}
// The virtual scan generator is instrumented with simulated object IDs and
// world velocity estimates, not real sensor detection. Seeded noise is
// optional; legacy callers retain the original random source.
export function createScanRandom(seed=42){let value=(Number(seed)>>>0)||1;return()=>{value=(Math.imul(1664525,value)+1013904223)>>>0;return value/4294967296;};}
export function scanWorld(s, obstacles, random=s.sensorRandom??Math.random) {
  const ox = s.x + LIDAR.mount * Math.sin(s.h), oz = s.z + LIDAR.mount * Math.cos(s.h);
  const circles = [], capsuleBodies = [];
  for (const o of obstacles) {
    if (o.id == null) o.id = nextEntityId++;
    if (o.halfW && o.halfD) continue;
    const base = { r: o.r, vx: o.vx || 0, vz: o.vz || 0, type: o.type || 'obstacle', id: o.id };
    if (o.len) {
      const sh=Math.sin(o.h||0),ch=Math.cos(o.h||0);
      const dx = sh * o.len, dz = ch * o.len;
      circles.push({ ...base, x: o.x - dx, z: o.z - dz });
      circles.push({ ...base, x: o.x + dx, z: o.z + dz });
      if(Math.hypot(o.x-ox,o.z-oz)<LIDAR.range+o.len+o.r){
        const sx=ox-o.x,sz=oz-o.z;
        capsuleBodies.push({...base, len:o.len, sh,ch, x:sx*ch-sz*sh,z:sx*sh+sz*ch});
      }
    } else circles.push({ ...base, x: o.x, z: o.z });
  }
  const boxes = obstacles.filter(o => o.halfW && o.halfD &&
    Math.hypot(o.x - ox, o.z - oz) < LIDAR.range + Math.hypot(o.halfW, o.halfD));
  const nearCircles = circles.filter(o =>
    Math.hypot(o.x - ox, o.z - oz) < LIDAR.range + o.r);
  const shB = Math.sin(s.h), chB = Math.cos(s.h);
  const pts = [];
  for (let i = 0; i < LIDAR.beams; i++) {
    const a = -Math.PI + 2 * Math.PI * i / LIDAR.beams;
    const ux = shB * BEAM_COS[i] + chB * BEAM_SIN[i];
    const uz = chB * BEAM_COS[i] - shB * BEAM_SIN[i];
    let best = Infinity, hit = null;
    for (const o of boxes) {
      // True ray-AABB intersection, exact corners, no leak past the box.
      let tmin = 0, tmax = Infinity, ok = true;
      for (const [origin, dir, center, half] of
           [[ox, ux, o.x, o.halfW], [oz, uz, o.z, o.halfD]]) {
        if (Math.abs(dir) < 1e-9) {
          if (origin < center - half || origin > center + half) { ok = false; break; }
        } else {
          let t1 = (center - half - origin) / dir;
          let t2 = (center + half - origin) / dir;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
          if (tmin > tmax) { ok = false; break; }
        }
      }
      if (ok && tmin < best) {
        best = tmin;
        hit = { vx:o.vx||0, vz:o.vz||0, type:o.type||'building', id:o.id };
      }
    }
    // The rectangular middle of each capsule, in the actor's own frame;
    // endpoint circles above form the exact rounded caps. No scan gaps.
    for(const o of capsuleBodies){
      const ul=ux*o.ch-uz*o.sh,uf=ux*o.sh+uz*o.ch;
      let tmin=0,tmax=best;
      if(Math.abs(ul)<1e-9){if(Math.abs(o.x)>o.r)continue;}
      else {const t1=(-o.r-o.x)/ul,t2=(o.r-o.x)/ul;tmin=Math.max(tmin,Math.min(t1,t2));tmax=Math.min(tmax,Math.max(t1,t2));}
      if(Math.abs(uf)<1e-9){if(Math.abs(o.z)>o.len)continue;}
      else {const t1=(-o.len-o.z)/uf,t2=(o.len-o.z)/uf;tmin=Math.max(tmin,Math.min(t1,t2));tmax=Math.min(tmax,Math.max(t1,t2));}
      if(tmin<=tmax && tmin<best){best=tmin;hit=o;}
    }
    for (const o of nearCircles) {
      const cx = o.x - ox, cz = o.z - oz, t = cx * ux + cz * uz;
      const d2 = cx * cx + cz * cz - t * t;
      const inside = cx * cx + cz * cz <= o.r * o.r;
      if (inside || (t > 0 && d2 < o.r * o.r)) {
        const d = inside ? 0 : Math.max(0, t - Math.sqrt(o.r * o.r - d2));
        if (d < best) { best = d; hit = o; }
      }
    }
    if (best < LIDAR.range && random() > LIDAR.miss)
      pts.push({ a, d: Math.max(0, best + (random() - 0.5) * 2 * LIDAR.noise),
                 vx: hit.vx, vz: hit.vz, type: hit.type, id: hit.id });
  }
  return pts;
}

// Bicycle model: throttle/brake become acceleration, steering rate-limited, speed-dependent drag.
export function step(s, c, dt) {
  const invalidPose = ['x','z','h','v','steer'].some(k => !Number.isFinite(s[k]));
  for (const k of ['x','z','h','v','steer']) if (!Number.isFinite(s[k])) s[k] = 0;
  const validCommand = c && [-1, 0, 1].includes(c.gear) &&
    ['throttle','brake','steer'].every(k => Number.isFinite(c[k]));
  c = (validCommand && !invalidPose) ? {
    ...c, throttle: Math.max(0, Math.min(1, c.throttle)), brake: Math.max(0, Math.min(1, c.brake)),
    rpm: Number.isFinite(c.rpm) ? Math.min(CAR.engineMax, Math.max(CAR.engineIdle, c.rpm)) : CAR.engineIdle, horn: c.horn === true,
  } : { throttle: 0, brake: 1, steer: 0, gear: 0, rpm: CAR.engineIdle, horn: false };
  dt = Number.isFinite(dt) ? Math.max(0, Math.min(0.5, dt)) : 0;
  const spdRatio = Math.min(1, Math.abs(s.v) / CAR.maxSpeed);
  const accel = c.gear * c.throttle * 4.2 * (1 - spdRatio * spdRatio * 0.85);
  s.v += accel * dt;
  const brakeDecel = c.brake * CAR.maxBrakeDecel + 0.15;
  s.v = Math.sign(s.v) * Math.min(CAR.maxSpeed, Math.max(0, Math.abs(s.v) - brakeDecel * dt));
  if (c.gear === 0) s.v *= Math.max(0, 1 - 2 * dt);
  s.gear = c.gear;
  s.rpm = c.rpm;
  s.horn = c.horn;
  const maxS = steerLimit(Math.abs(s.v));
  const target = Math.max(-maxS, Math.min(maxS, c.steer));
  s.steer += Math.max(-1.5 * dt, Math.min(1.5 * dt, target - s.steer));
  const nh=s.h+s.v*Math.tan(s.steer)/CAR.wheelbase*dt;
  const nx=s.x+s.v*Math.sin(nh)*dt,nz=s.z+s.v*Math.cos(nh)*dt;
  if(typeof s.intersectionAdvance==='function'&&!s.intersectionAdvance(s,{x:nx,z:nz,h:nh})){s.v=0;s.intersectionBoundaryHold=true;return;}
  s.intersectionBoundaryHold=false;
  // Last-resort virtual pavement constraint when physics encounters the
  // boundary before the next planner tick. No teleportation/snap-to-road.
  if((s.roadConstrained===true||s.mem?.cityRoadGuard===true)&&
     !isDrivablePose(nx,nz,nh)&&isDrivablePose(s.x,s.z,s.h)){
    // Hold only when leaving pavement from a valid pose. If the pose is
    // already off pavement (chowk edge), holding every step traps the car
    // forever; allow the brain's low-speed recovery creep back on.
    s.v=0;s.roadBoundaryHold=true;return;
  }
  s.roadBoundaryHold=false;s.h=nh;s.x=nx;s.z=nz;
}

// ---------------------------------------------------------------------------
// City road graph: 800 m x 800 m network shared by index.html visuals,
// radar, routing and headless tests. Grid avenues every 160 m, the outer
// lines form the ring road, x=0 is the wide central arterial, z=-160 is
// the bazaar stretch, and a roundabout ring circles Central Chowk (0,0).
// ---------------------------------------------------------------------------
export const WORLD = { size: 800, half: 400, grid: [-320, -160, 0, 160, 320],
  spawn: { x: -320, z: -320, h: 0 },
  districts: [
    { name: 'Ring Road', x: 320, z: 320 }, { name: 'Central Chowk', x: 0, z: 0 },
    { name: 'Bazaar', x: -80, z: -160 }, { name: 'Avenue', x: 0, z: 240 },
  ] };

function buildGraph() {
  const nodes = [], edges = [], byKey = new Map();
  const node = (x, z, district = '') => {
    const key = x + ',' + z;
    if (byKey.has(key)) return byKey.get(key);
    const n = { id: nodes.length, x, z, district };
    nodes.push(n); byKey.set(key, n); return n;
  };
  const edge = (a, b, meta) => edges.push({ a: a.id, b: b.id,
    length: Math.hypot(b.x - a.x, b.z - a.z), ...meta });
  const G = WORLD.grid;
  for (const x of G) for (const z of G) if (!(x === 0 && z === 0)) node(x, z);
  for (let i = 0; i < G.length; i++) for (let j = 0; j < G.length - 1; j++) {
    const ringV = Math.abs(G[i]) === 320, ringH = Math.abs(G[i]) === 320;
    let vA, vB;
    if (G[i] === 0 && G[j + 1] === 0) { vA = node(0, -160); vB = node(0, -30); }
    else if (G[i] === 0 && G[j] === 0) { vA = node(0, 30); vB = node(0, 160); }
    else { vA = node(G[i], G[j]); vB = node(G[i], G[j + 1]); }
    edge(vA, vB, G[i] === 0
      ? { lanes: 4, halfWidth: 11, speed: 60/3.6, district: 'Avenue' }
      : { lanes: 2, halfWidth: 7, speed: ringV ? 18 : 12.5, district: ringV ? 'Ring Road' : 'Cross Street' });
    let hA, hB;
    if (G[i] === 0 && G[j + 1] === 0) { hA = node(-160, 0); hB = node(-30, 0); }
    else if (G[i] === 0 && G[j] === 0) { hA = node(30, 0); hB = node(160, 0); }
    else { hA = node(G[j], G[i]); hB = node(G[j + 1], G[i]); }
    edge(hA, hB, G[i] === -160
      ? { lanes: 2, halfWidth: 6, speed: 30/3.6, district: 'Bazaar' }
      : { lanes: 2, halfWidth: 7, speed: ringH ? 18 : 12.5, district: ringH ? 'Ring Road' : 'Cross Street' });
  }
  // Roundabout ring around Central Chowk, linked to the center and avenues.
  const ring = [node(30, 0, 'Central Chowk'), node(0, 30, 'Central Chowk'),
                node(-30, 0, 'Central Chowk'), node(0, -30, 'Central Chowk')];
  for (let i = 0; i < 4; i++)
    edge(ring[i], ring[(i + 1) % 4], { lanes: 2, halfWidth: 7, speed: 5.5, district: 'Central Chowk' });
  const adj = nodes.map(() => []);
  edges.forEach((e, i) => { adj[e.a].push({ to: e.b, edge: i }); adj[e.b].push({ to: e.a, edge: i }); });
  return { nodes, edges, adj };
}
export const GRAPH = buildGraph();

// Match the rendered toy-city asphalt: edge strips, ordinary junction
// aprons, and the Central Chowk annulus. No grass/footpath clearance bonus.
const ROAD_STRIPS = GRAPH.edges.map(e => {
  const a=GRAPH.nodes[e.a], b=GRAPH.nodes[e.b];
  return {x:a.x,z:a.z,ux:(b.x-a.x)/e.length,uz:(b.z-a.z)/e.length,
    length:e.length,halfWidth:e.halfWidth,
    minX:Math.min(a.x,b.x)-e.halfWidth,maxX:Math.max(a.x,b.x)+e.halfWidth,
    minZ:Math.min(a.z,b.z)-e.halfWidth,maxZ:Math.max(a.z,b.z)+e.halfWidth};
});
export const ROAD_APRONS = GRAPH.nodes.filter(n=>Math.hypot(n.x,n.z)!==30).map(n=>({
  x:n.x,z:n.z,halfWidth:Math.max(...GRAPH.adj[n.id].map(a=>GRAPH.edges[a.edge].halfWidth))
}));
export function isDrivablePoint(x,z) {
  if(!Number.isFinite(x)||!Number.isFinite(z))return false;
  const r2=x*x+z*z;
  if(r2>=17*17&&r2<=38*38)return true;
  for(const e of ROAD_STRIPS) {
    if(x<e.minX||x>e.maxX||z<e.minZ||z>e.maxZ)continue;
    const dx=x-e.x,dz=z-e.z,f=dx*e.ux+dz*e.uz,l=dx*e.uz-dz*e.ux;
    if(f>=-1e-6&&f<=e.length+1e-6&&Math.abs(l)<=e.halfWidth+1e-6)return true;
  }
  return ROAD_APRONS.some(a=>Math.abs(x-a.x)<=a.halfWidth&&Math.abs(z-a.z)<=a.halfWidth);
}
export function isDrivablePose(x,z,h) {
  if(![x,z,h].every(Number.isFinite))return false;
  const sh=Math.sin(h),ch=Math.cos(h);
  // Common case: all four corners inside the same convex strip.
  for(const e of ROAD_STRIPS){
    if(x<e.minX||x>e.maxX||z<e.minZ||z>e.maxZ)continue;
    const dx=x-e.x,dz=z-e.z,f=dx*e.ux+dz*e.uz,l=dx*e.uz-dz*e.ux;
    const ff=sh*e.ux+ch*e.uz, fl=ch*e.ux-sh*e.uz;
    const lf=sh*e.uz-ch*e.ux, ll=ch*e.uz+sh*e.ux;
    const frontF=(ff>=0?CAR.front:-CAR.rear)*ff, rearF=(ff>=0?-CAR.rear:CAR.front)*ff;
    const frontL=(lf>=0?CAR.front:-CAR.rear)*lf, rearL=(lf>=0?-CAR.rear:CAR.front)*lf;
    if(f+rearF-CAR.halfWidth*Math.abs(fl)>=-1e-6&&f+frontF+CAR.halfWidth*Math.abs(fl)<=e.length+1e-6&&
       l+rearL-CAR.halfWidth*Math.abs(ll)>=-e.halfWidth-1e-6&&l+frontL+CAR.halfWidth*Math.abs(ll)<=e.halfWidth+1e-6)return true;
  }
  // A turn can span overlapping road strips and an apron. Sample the body,
  // not merely the rear axle (which would miss front overhang).
  for(const f of [-CAR.rear,0,1,2,3,CAR.front])for(const l of [-CAR.halfWidth,0,CAR.halfWidth]) {
    if(!isDrivablePoint(x+f*sh+l*ch,z+f*ch-l*sh))return false;
  }
  return true;
}
function roadArcDistance(s,steer,dir,limit) {
  const k=Math.tan(steer)/CAR.wheelbase,sh=Math.sin(s.h),ch=Math.cos(s.h);
  for(let n=1;n<=Math.ceil(limit/.5);n++){
    const d=Math.min(limit,n*.5),arc=dir*d,lf=Math.abs(k)<1e-5?0:(1-Math.cos(k*arc))/k;
    const ff=Math.abs(k)<1e-5?arc:Math.sin(k*arc)/k;
    if(!isDrivablePose(s.x+ff*sh+lf*ch,s.z+ff*ch-lf*sh,s.h+k*arc))return (n-1)*.5;
  }
  return limit;
}


// Traffic signals at the 8 interior intersections. Central Chowk is a
// roundabout with yield logic, no lights on the island.
export const SIGNALS = [
  [-160,-160],[-160,0],[-160,160],[0,-160],
  [0,160],[160,-160],[160,0],[160,160],
].map(([x,z],i) => ({ id:i, x, z, offset: i * 3.9 }));
export const SIGNAL_TIMING = { green:12, amber:2.5, allRed:1 };
export function getSignalPhase(signal, simTime, axis = 'ns') {
  const { green, amber, allRed } = SIGNAL_TIMING;
  const ewStart0 = green + amber + allRed;
  const cycle = 2 * (green + amber + allRed);
  let t = ((simTime + signal.offset) % cycle + cycle) % cycle;
  // ns phase first, then all-red, then ew.
  const seg = (start, dur, phase) => t >= start && t < start + dur
    ? { phase, remaining: start + dur - t } : null;
  const ns = seg(0, green, 'green') || seg(green, amber, 'amber') ||
             (t >= green + amber && t < ewStart0
               ? { phase:'red', remaining: cycle - t } : null);
  const ewStart = green + amber + allRed;
  const ew = seg(ewStart, green, 'green') || seg(ewStart + green, amber, 'amber') ||
             (t >= ewStart + green + amber
               ? { phase:'red', remaining: cycle - t + ewStart } : null);
  if (axis === 'ns') return ns || { phase:'red', remaining: cycle - t };
  return ew || { phase:'red', remaining: ewStart - t > 0 ? ewStart - t : cycle - t + ewStart };
}
export const SPEED_BREAKERS = [
  { x:-240, z:-160, axis:'ew', width:12, targetSpeed:3.3 },
  { x:-80, z:-160, axis:'ew', width:12, targetSpeed:3.3 },
  { x:80, z:-160, axis:'ew', width:12, targetSpeed:3.3 },
  { x:240, z:-160, axis:'ew', width:12, targetSpeed:3.3 },
  { x:-160, z:-80, axis:'ns', width:12, targetSpeed:3.3 },
  { x:-160, z:80, axis:'ns', width:12, targetSpeed:3.3 },
  { x:160, z:80, axis:'ns', width:12, targetSpeed:3.3 },
  { x:0, z:240, axis:'ns', width:22, targetSpeed:3.3 },
];

// Nearest point on any road edge, for snapping clicks and destinations.
export function nearestRoadPoint(x, z) {
  let bestEdge = null, bestD2 = Infinity, bestT = 0, bestX = 0, bestZ = 0;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  // Distances are only compared here; one square root at the end
  // is enough, instead of one hypot for every edge on every arc.
  for (const e of GRAPH.edges) {
    const a = GRAPH.nodes[e.a], b = GRAPH.nodes[e.b];
    const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
    const px = a.x + dx * t, pz = a.z + dz * t;
    const ex = x - px, ez = z - pz, d2 = ex * ex + ez * ez;
    if (!bestEdge || d2 < bestD2) {
      bestD2 = d2; bestEdge = e; bestT = t; bestX = px; bestZ = pz;
    }
  }
  return bestEdge ? { x: bestX, z: bestZ, d: Math.sqrt(bestD2), edge: bestEdge, t: bestT } : null;
}

// A* over the road graph between two snapped points. Returns smoothed
// waypoints (corner fillets) ending exactly at the snapped destination.
export function planRoute(from, to, options = {}) {
  const sSnap = nearestRoadPoint(from?.x, from?.z), gSnap = nearestRoadPoint(to?.x, to?.z);
  if (!sSnap || !gSnap) return null;
  const N = GRAPH.nodes.length, START = N, GOAL = N + 1;
  const excluded=new Set(options.excludeEdges||[]);
  const startClosed=excluded.has(GRAPH.edges.indexOf(sSnap.edge));
  const goalClosed=excluded.has(GRAPH.edges.indexOf(gSnap.edge));
  // A destination mid-way along a confirmed closed edge cannot be promised.
  // An exact junction endpoint remains accessible by other road segments.
  if(goalClosed&&Math.min(gSnap.t,1-gSnap.t)*gSnap.edge.length>1e-5)return null;
  // In the virtual city a mid-block U-turn may require a circle wider than
  // the asphalt. Route forward around the block rather than force a
  // steering recovery into the grass. Legacy heading-free A* is unchanged.
  let forwardNode=null,backNode=null,directBehind=false;
  const e=sSnap.edge;
  if(options.respectHeading&&Number.isFinite(from?.h)&&Math.min(sSnap.t,1-sSnap.t)*e.length>14){
    const a=GRAPH.nodes[e.a],b=GRAPH.nodes[e.b];
    const align=((b.x-a.x)*Math.sin(from.h)+(b.z-a.z)*Math.cos(from.h))/e.length;
    if(Math.abs(align)>.8){
      forwardNode=align>0?e.b:e.a;backNode=align>0?e.a:e.b;
      directBehind=sSnap.edge===gSnap.edge&&((gSnap.t-sSnap.t)*align<0);
    }
  }
  const pos = id => id === START ? sSnap : id === GOAL ? gSnap : GRAPH.nodes[id];
  const neighbors = id => {
    if (id === START || id === GOAL) {
      const snap = id === START ? sSnap : gSnap, other = id === START ? GOAL : START;
      const list = [{ to: snap.edge.a, w: snap.t * snap.edge.length },
                    { to: snap.edge.b, w: (1 - snap.t) * snap.edge.length }]
        .filter(v=>{
          if(id===START&&startClosed&&v.w>18)return false;
          if(id===GOAL&&goalClosed&&v.w>1e-5)return false;
          return id!==START||startClosed||forwardNode===null||v.to===forwardNode;
        });
      if (sSnap.edge === gSnap.edge && !directBehind && !startClosed && !goalClosed)
        list.push({ to: other, w: Math.abs(sSnap.t - gSnap.t) * snap.edge.length });
      return list;
    }
    const list = GRAPH.adj[id].filter(({to,edge})=>!excluded.has(edge)&&!(id===forwardNode&&to===backNode))
      .map(({ to, edge }) => ({ to, w: GRAPH.edges[edge].length }));
    for (const [snap, vid] of [[sSnap, START], [gSnap, GOAL]])
      if ((snap.edge.a === id || snap.edge.b === id)&&!(vid===GOAL&&directBehind&&id===forwardNode)){
        const w=(snap.edge.a === id ? snap.t : 1-snap.t)*snap.edge.length;
        if((vid===START&&startClosed&&w>18)||(vid===GOAL&&goalClosed&&w>1e-5))continue;
        list.push({to:vid,w});
      }
    return list;
  };
  const open = new Map([[START, 0]]), came = new Map(), gScore = new Map([[START, 0]]);
  const h = id => Math.hypot(pos(id).x - gSnap.x, pos(id).z - gSnap.z);
  while (open.size) {
    let cur = null, bestF = Infinity;
    for (const [id, g] of open) { const f = g + h(id); if (f < bestF) { bestF = f; cur = id; } }
    if (cur === GOAL) break;
    open.delete(cur);
    for (const { to, w } of neighbors(cur)) {
      const g = gScore.get(cur) + w;
      if (g < (gScore.get(to) ?? Infinity)) {
        gScore.set(to, g); came.set(to, cur); open.set(to, g);
      }
    }
  }
  if (!came.has(GOAL) && gScore.get(GOAL) === undefined) return null;
  const ids = []; let cur = GOAL;
  while (cur !== undefined) { ids.unshift(cur); if (cur === START) break; cur = came.get(cur); }
  const raw = ids.map(id => ({ x: pos(id).x, z: pos(id).z }));
  // Corner fillets: quadratic Bezier samples at each interior turn.
  const pts = [raw[0]];
  for (let i = 1; i < raw.length - 1; i++) {
    const p = raw[i], prev = raw[i - 1], next = raw[i + 1];
    const dIn = Math.hypot(p.x - prev.x, p.z - prev.z), dOut = Math.hypot(next.x - p.x, next.z - p.z);
    const r = Math.min(12, dIn / 2, dOut / 2);
    if (r < 2) { pts.push(p); continue; }
    const a = { x: p.x - (p.x - prev.x) / dIn * r, z: p.z - (p.z - prev.z) / dIn * r };
    const b = { x: p.x + (next.x - p.x) / dOut * r, z: p.z + (next.z - p.z) / dOut * r };
    pts.push(a);
    for (const t of [0.33, 0.66]) pts.push({
      x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * p.x + t * t * b.x,
      z: (1 - t) * (1 - t) * a.z + 2 * (1 - t) * t * p.z + t * t * b.z });
    pts.push(b);
  }
  pts.push(raw[raw.length - 1]);
  return { waypoints: pts, length: gScore.get(GOAL) ?? 0,
           destination: { x: gSnap.x, z: gSnap.z } };
}

// Varied distant patrol destinations across districts.
export function patrolDestination(from, rand = Math.random) {
  const spots = [
    { x: 320, z: 320, name: 'Ring Road' }, { x: -320, z: 320, name: 'Ring Road' },
    { x: 320, z: -320, name: 'Ring Road' }, { x: 0, z: 30, name: 'Central Chowk' },
    { x: -80, z: -160, name: 'Bazaar' }, { x: 0, z: 320, name: 'Avenue' },
    { x: 160, z: 160, name: 'Cross Street' }, { x: -160, z: -320, name: 'Ring Road' },
  ].filter(p => Math.hypot(p.x - from.x, p.z - from.z) > 260);
  // A patrol is entitled to choose another destination, unlike a user route.
  // Mid-block, a shortest path can demand an immediate 180° turn that the
  // toy driver's steering geometry cannot complete inside the road width.
  // On an unambiguous aligned stretch prefer destinations whose unchanged
  // shortest paths depart forward. Never alter A* or its manual callers.
  let choices=spots;
  if(spots.length>1&&Number.isFinite(from.h)){
    const snap=nearestRoadPoint(from.x,from.z);
    if(snap&&snap.d<snap.edge.halfWidth&&Math.min(snap.t,1-snap.t)*snap.edge.length>14){
      const a=GRAPH.nodes[snap.edge.a],b=GRAPH.nodes[snap.edge.b];
      const fx=Math.sin(from.h),fz=Math.cos(from.h);
      const alignment=((b.x-a.x)*fx+(b.z-a.z)*fz)/snap.edge.length;
      if(Math.abs(alignment)>.8){
        const forward=spots.filter(p=>{
          const route=planRoute(snap,p);
          const first=route?.waypoints.find(w=>Math.hypot(w.x-snap.x,w.z-snap.z)>4);
          return first&&((first.x-snap.x)*fx+(first.z-snap.z)*fz)>0;
        });
        if(forward.length)choices=forward;
      }
    }
  }
  return choices[Math.floor(rand() * choices.length)] || choices[0];
}

// Point ahead of the ego car along its current heading (any yaw).
export function aheadPoint(s, dist, lateral = 0) {
  return { x: s.x + dist * Math.sin(s.h) + lateral * Math.cos(s.h),
           z: s.z + dist * Math.cos(s.h) - lateral * Math.sin(s.h) };
}
