/**
 * Shared visual hardware for the normalized Trinetra hero. All placements
 * are measured in the vehicle parent's local coordinate frame after fitting
 * the existing GLB. +Z is forward, +X is the vehicle's left, Y is up.
 * These illustrative components do not change the driving brain or its sensors.
 */
export const VEHICLE_PART_IDS = Object.freeze([
  'lidar', 'cameras', 'radar', 'ultrasonic', 'gps', 'compute',
  'steering', 'brake', 'battery', 'led',
]);

export function buildVehicleHardware(THREE, options) {
  const {
    parent, model, envMap, mode = 'showcase', centerZ = 0, groundY = 0,
    brakeMaterial, leftIndicatorMaterial, rightIndicatorMaterial, reverseMaterial,
  } = options;
  if (!parent || !model) throw new Error('Vehicle hardware requires an attached model and parent');
  parent.updateMatrixWorld(true);
  model.updateMatrixWorld(true);
  const inverseParent = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const localBounds = new THREE.Box3();
  const wheelNodes = new Map();
  const bodyMeshes = [], allMeshes = [];
  const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const wheelName = object => {
    for (let node = object; node && node !== parent; node = node.parent) {
      if (/^wheel_(FL|FR|RL|RR)$/i.test(node.name || '')) return node.name.toUpperCase();
    }
    return null;
  };
  model.traverse(object => {
    const wheel = wheelName(object);
    if (wheel && !wheelNodes.has(wheel)) wheelNodes.set(wheel, object);
    if (!object.isMesh || !object.geometry) return;
    allMeshes.push(object);
    if (!wheel) bodyMeshes.push(object);
    if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
    const bounds = object.geometry.boundingBox;
    if (!bounds || bounds.isEmpty()) return;
    const matrix = new THREE.Matrix4().multiplyMatrices(inverseParent, object.matrixWorld);
    // GLB boxes are corner transformed into the parent rather than taking a
    // world AABB of a potentially yawed or road-oriented vehicle.
    for (const x of [bounds.min.x, bounds.max.x])
      for (const y of [bounds.min.y, bounds.max.y])
        for (const z of [bounds.min.z, bounds.max.z])
          localBounds.expandByPoint(v(x, y, z).applyMatrix4(matrix));
  });
  if (localBounds.isEmpty() || !allMeshes.length) throw new Error('Vehicle has no measurable geometry');
  const size = localBounds.getSize(v());
  if (!(size.x > 0 && size.y > 0 && size.z > 0)) throw new Error('Vehicle has invalid geometry');
  const c = localBounds.getCenter(v());
  const lengthScale = size.z / 4.6;
  const widthScale = size.x / 2.261978;
  const s = value => value * lengthScale;
  const x = value => c.x + value * widthScale;
  const y = value => localBounds.min.y + value * (size.y / 1.597796);
  const z = value => c.z + value * lengthScale;
  // centerZ/groundY document the caller's frame. The actual model is
  // authoritative; they are intentionally not added a second time.
  const group = new THREE.Group();
  group.name = 'Trinetra integrated vehicle hardware';
  group.userData.visualOnly = true;
  group.userData.frame = { centerZ, groundY, measuredCenterZ: c.z, measuredGroundY: localBounds.min.y };
  parent.add(group);

  const partMeshes = Object.fromEntries(VEHICLE_PART_IDS.map(id => [id, []]));
  const partMats = Object.fromEntries(VEHICLE_PART_IDS.map(id => [id, []]));
  const anchors = {};
  const pickList = [];
  const external = [], internal = new Map();
  const ownedMaterials = new Set(), ownedGeometries = new Set();
  const materialBase = new Map(), fadedMaterials = new Map();
  const externalLights = new Set([brakeMaterial, leftIndicatorMaterial, rightIndicatorMaterial, reverseMaterial].filter(Boolean));
  let selected = null, disposed = false, time = 0;

  const palette = {
    trim: 0x20262b, housing: 0x30383e, lens: 0x294352, glass: 0x41565d,
    metal: 0x89949a, fastener: 0x68737a, dark: 0x151a1e,
    accent: 0x709ba4, copper: 0x916340, red: 0x7d3b2e, white: 0xd8e2e4,
  };
  function material(id, color, roughness = .42, metalness = .36, emit = 0, intensity = 0) {
    const m = new THREE.MeshStandardMaterial({
      color, roughness, metalness, emissive: emit, emissiveIntensity: intensity,
      ...(envMap ? { envMap, envMapIntensity: .8 } : {}),
    });
    m.name = 'Trinetra ' + id;
    ownedMaterials.add(m); partMats[id].push(m);
    materialBase.set(m, { emissive: m.emissive.clone(), intensity });
    return m;
  }
  const materials = new Map();
  function mat(id, kind) {
    const key = id + ':' + kind;
    if (materials.has(key)) return materials.get(key);
    const m = kind === 'lens' || kind === 'glass'
      ? material(id, palette[kind], .2, .18)
      : kind === 'metal' || kind === 'fastener' ? material(id, palette[kind], .45, .74)
      : material(id, palette[kind] ?? palette.trim, .6, .28);
    materials.set(key, m);
    return m;
  }
  function roundedGeometry(w, h, d, r) {
    const X = w / 2, Y = h / 2;
    const rad = Math.max(.001, Math.min(r, X, Y));
    const q = new THREE.Shape();
    q.moveTo(-X + rad, -Y);
    q.lineTo(X - rad, -Y); q.quadraticCurveTo(X, -Y, X, -Y + rad);
    q.lineTo(X, Y - rad); q.quadraticCurveTo(X, Y, X - rad, Y);
    q.lineTo(-X + rad, Y); q.quadraticCurveTo(-X, Y, -X, Y - rad);
    q.lineTo(-X, -Y + rad); q.quadraticCurveTo(-X, -Y, -X + rad, -Y);
    const geom = new THREE.ExtrudeGeometry(q, { depth: d, bevelEnabled: false, curveSegments: 5, steps: 1 });
    geom.translate(0, 0, -d / 2);
    return geom;
  }
  function attach(id, geometry, m, at, host = group, hidden = false) {
    const mesh = new THREE.Mesh(geometry, m);
    mesh.name = id + ' component';
    mesh.userData.part = id;
    mesh.userData.visualOnly = true;
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (at) mesh.position.copy(at);
    mesh.visible = !hidden;
    host.add(mesh); partMeshes[id].push(mesh); ownedGeometries.add(geometry);
    if (hidden) {
      if (!internal.has(id)) internal.set(id, []);
      internal.get(id).push(mesh);
    } else external.push(mesh);
    return mesh;
  }
  function box(id, dims, at, kind = 'housing', hidden = false, host = group) {
    return attach(id, new THREE.BoxGeometry(...dims), mat(id, kind), at, host, hidden);
  }
  function axle(id, radius, width, at, kind = 'metal', hidden = false, host = group) {
    const m = attach(id, new THREE.CylinderGeometry(radius, radius, width, 20), mat(id, kind), at, host, hidden);
    m.rotation.z = Math.PI / 2;
    return m;
  }
  function anchor(id, at) {
    if (anchors[id]) return;
    const a = new THREE.Object3D();
    a.name = id + ' anchor'; a.position.copy(at); group.add(a);
    anchors[id] = a;
  }

  // Cast from outside the normalized shell onto the actual GLB surface.
  // Normals are expressed in vehicle-parent coordinates and face outwards.
  const ray = new THREE.Raycaster();
  const normalMatrix = new THREE.Matrix3();
  const localToWorld = p => p.clone().applyMatrix4(parent.matrixWorld);
  function surface(axis, side, a, b) {
    const outer = side > 0 ? localBounds.max[axis] + s(1) : localBounds.min[axis] - s(1);
    const from = axis === 'z' ? v(a, b, outer) : axis === 'x' ? v(outer, a, b) : v(a, outer, b);
    const toward = from.clone();
    toward[axis] = side > 0 ? localBounds.min[axis] - s(.3) : localBounds.max[axis] + s(.3);
    const out = v(); out[axis] = side;
    const worldFrom = localToWorld(from), worldTo = localToWorld(toward);
    ray.set(worldFrom, worldTo.sub(worldFrom).normalize());
    ray.far = worldFrom.distanceTo(localToWorld(toward));
    const hit = ray.intersectObjects(bodyMeshes.length ? bodyMeshes : allMeshes, false)[0];
    if (!hit) return null;
    const p = hit.point.clone().applyMatrix4(inverseParent);
    let n = out.clone();
    if (hit.face) {
      const objLocal = new THREE.Matrix4().multiplyMatrices(inverseParent, hit.object.matrixWorld);
      n.copy(hit.face.normal).applyMatrix3(normalMatrix.getNormalMatrix(objLocal)).normalize();
      if (n.dot(out) < 0) n.negate();
      // A sliver at a panel seam can be nearly sideways; use the outward
      // ray direction only when that normal would turn a pod into the body.
      if (n.dot(out) < .25) n.copy(out);
    }
    return { p, n };
  }
  function requireSurface(axis, side, a, b, id) {
    const hit = surface(axis, side, a, b);
    if (!hit) throw new Error('No vehicle shell surface for ' + id);
    return hit;
  }
  function offset(hit, distance) { return hit.p.clone().addScaledVector(hit.n, distance); }
  function orient(mesh, normal, localAxis = v(0, 0, 1)) {
    mesh.quaternion.setFromUnitVectors(localAxis, normal);
    return mesh;
  }
  function disc(id, hit, radius, depth, kind, protrusion = depth / 2, host = group) {
    const mesh = attach(id, new THREE.CylinderGeometry(radius, radius, depth, 24), mat(id, kind), offset(hit, protrusion), host);
    orient(mesh, hit.n, v(0, 1, 0));
    return mesh;
  }
  function panel(id, hit, w, h, d, r, kind) {
    return orient(attach(id, roundedGeometry(w, h, d, r), mat(id, kind), offset(hit, d * .19)), hit.n);
  }
  function cameraPod(hit, labelAnchor = false) {
    // The housing straddles the shell; only its narrow bezel and lens
    // emerge, rather than a separate floating camera box.
    const back = disc('cameras', hit, s(.045), s(.025), 'housing', s(.004));
    disc('cameras', hit, s(.031), s(.012), 'metal', s(.017));
    disc('cameras', hit, s(.024), s(.009), 'lens', s(.025));
    back.userData.cameraUnit = true;
    if (labelAnchor) anchor('cameras', offset(hit, s(.04)));
  }

  // Roof LiDAR: a low-profile two-piece automotive puck mounted flush to
  // the exact roof point. Its smoked aperture is not a glowing light ring.
  const roof = requireSurface('y', 1, x(0), z(-.12), 'roof LiDAR');
  const roofBase = disc('lidar', roof, s(.138), s(.032), 'housing', s(.011));
  const lidarHead = new THREE.Group();
  lidarHead.name = 'Roof LiDAR rotating scan head';
  // The rotating local Y axis follows the roof normal.
  lidarHead.position.copy(offset(roof, s(.051)));
  lidarHead.quaternion.setFromUnitVectors(v(0, 1, 0), roof.n);
  group.add(lidarHead);
  const lidarRotor = new THREE.Group();
  lidarRotor.name = 'LiDAR aperture'; lidarHead.add(lidarRotor);
  attach('lidar', new THREE.CylinderGeometry(s(.109), s(.118), s(.039), 32), mat('lidar', 'glass'), v(), lidarRotor);
  attach('lidar', new THREE.CylinderGeometry(s(.114), s(.114), s(.014), 32), mat('lidar', 'housing'), v(0, s(.026), 0), lidarRotor);
  box('lidar', [s(.031), s(.015), s(.006)], v(0, 0, s(.115)), 'lens', false, lidarRotor);
  roofBase.userData.mount = 'roof';
  anchor('lidar', offset(roof, s(.10)));

  // Exactly eight counted camera lenses, all fitted against the shell.
  for (const side of [-1, 1])
    cameraPod(requireSurface('z', 1, x(side * .105), y(1.35), 'upper windscreen camera'), side === 1);
  cameraPod(requireSurface('z', 1, x(0), y(.74), 'front grille camera'));
  for (const side of [-1, 1]) {
    cameraPod(requireSurface('x', side, y(1.10), z(.68), 'side front camera'));
    cameraPod(requireSurface('x', side, y(1.28), z(-.40), 'side pillar camera'));
  }
  cameraPod(requireSurface('z', -1, x(0), y(1.22), 'rear camera'));

  // Radar radomes are recessed panels, not external blocks.
  for (const side of [-1, 1]) {
    const hit = requireSurface('z', side, x(0), y(.61), 'bumper radar');
    panel('radar', hit, s(.35), s(.105), s(.025), s(.025), 'dark');
    panel('radar', hit, s(.31), s(.071), s(.032), s(.016), 'housing');
    if (side === 1) anchor('radar', offset(hit, s(.035)));
  }

  // Six per bumper, individually fitted to the curved fascia.
  for (const side of [-1, 1]) {
    for (const dx of [-.74, -.444, -.148, .148, .444, .74]) {
      const hit = requireSurface('z', side, x(dx), y(.45), 'ultrasonic sensor');
      const sensor = disc('ultrasonic', hit, s(.029), s(.018), 'housing', s(.002));
      sensor.userData.ultrasonicUnit = true;
      disc('ultrasonic', hit, s(.021), s(.01), 'metal', s(.008));
      if (side === 1 && dx === .74) anchor('ultrasonic', offset(hit, s(.026)));
    }
  }

  // Low shark-fin GNSS antenna following the sloped rear roof.
  const gps = requireSurface('y', 1, x(0), z(-.89), 'GPS antenna');
  const finBase = orient(attach('gps', roundedGeometry(s(.068), s(.20), s(.020), s(.025)), mat('gps', 'dark'), offset(gps, s(.004))), gps.n);
  // Use the fin cross-section in the local Y-Z plane.
  const finShape = new THREE.Shape();
  finShape.moveTo(-s(.075), 0); finShape.lineTo(s(.078), 0);
  finShape.quadraticCurveTo(s(.028), s(.026), -s(.012), s(.065));
  finShape.quadraticCurveTo(-s(.032), s(.075), -s(.052), s(.037));
  finShape.lineTo(-s(.075), 0);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: s(.038), steps: 1, bevelEnabled: false, curveSegments: 7 });
  finGeo.translate(0, 0, -s(.019));
  finGeo.rotateY(-Math.PI / 2);
  const fin = attach('gps', finGeo, mat('gps', 'housing'), offset(gps, s(.009)));
  fin.quaternion.setFromUnitVectors(v(0, 1, 0), gps.n);
  finBase.userData.mount = 'roof';
  box('gps', [s(.13), s(.055), s(.11)], gps.p.clone().addScaledVector(gps.n, -s(.095)), 'metal', true);
  anchor('gps', offset(gps, s(.085)));

  // Internal hardware is an educational schematic. It is only revealed by
  // selecting the corresponding part in showcase mode, with the body/rims
  // faded reversibly. Its layout derives from the actual named wheel nodes.
  function wheelCenter(name, fallback) {
    const node = wheelNodes.get('WHEEL_' + name);
    return node ? node.getWorldPosition(v()).applyMatrix4(inverseParent) : fallback;
  }
  const fl = wheelCenter('FL', v(x(.93), y(.423), z(1.47)));
  const fr = wheelCenter('FR', v(x(-.93), y(.423), z(1.47)));
  const rl = wheelCenter('RL', v(x(.93), y(.423), z(-1.49)));
  const rr = wheelCenter('RR', v(x(-.93), y(.423), z(-1.49)));
  const front = fl.clone().add(fr).multiplyScalar(.5);
  const rear = rl.clone().add(rr).multiplyScalar(.5);
  const wheelbase = Math.abs(front.z - rear.z);

  const computeAt = v(c.x, y(.73), rear.z + s(.36));
  box('compute', [s(.72), s(.14), s(.47)], computeAt, 'housing', true);
  for (let i = 0; i < 7; i++) box('compute', [s(.64), s(.021), s(.024)], computeAt.clone().add(v(0, s(.081), s(-.16 + .053 * i))), 'metal', true);
  for (const side of [-1, 1]) box('compute', [s(.045), s(.052), s(.13)], computeAt.clone().add(v(side * s(.35), 0, 0)), 'fastener', true);
  anchor('compute', computeAt.clone().add(v(0, s(.10), 0)));

  const rackAt = v(c.x, front.y - s(.08), front.z - s(.12));
  axle('steering', s(.037), Math.abs(fl.x - fr.x) * .80, rackAt, 'metal', true);
  box('steering', [s(.31), s(.12), s(.18)], rackAt.clone().add(v(s(.13), 0, 0)), 'housing', true);
  for (const side of [-1, 1]) {
    axle('steering', s(.058), s(.16), rackAt.clone().add(v(side * s(.66), 0, 0)), 'dark', true);
    axle('steering', s(.022), s(.20), rackAt.clone().add(v(side * s(.80), 0, 0)), 'metal', true);
  }
  anchor('steering', rackAt.clone().add(v(s(.59), s(.04), 0)));

  for (const [name, wheel] of [['FL', fl], ['FR', fr], ['RL', rl], ['RR', rr]]) {
    const sign = wheel.x >= c.x ? 1 : -1;
    const hub = wheel.clone().add(v(sign * s(.084), 0, 0));
    const discMesh = axle('brake', s(.247), s(.029), hub, 'metal', true);
    discMesh.userData.brakeUnit = name;
    axle('brake', s(.082), s(.045), hub.clone().add(v(sign * s(.021), 0, 0)), 'dark', true);
    box('brake', [s(.068), s(.14), s(.10)], hub.clone().add(v(sign * s(.018), s(.15), s(.155))), 'red', true);
    if (name === 'FL') anchor('brake', hub.clone().add(v(sign * s(.018), s(.15), s(.155))));
  }

  const batteryAt = v(c.x, y(.21), (front.z + rear.z) / 2);
  const batteryWidth = Math.min(size.x * .63, s(1.43));
  const batteryLength = Math.min(wheelbase * .77, s(2.30));
  box('battery', [batteryWidth, s(.13), batteryLength], batteryAt, 'dark', true);
  for (let r = 0; r < 3; r++) for (let col = 0; col < 4; col++) {
    const cell = batteryAt.clone().add(v(
      (r - 1) * batteryWidth / 3, s(.078), (col - 1.5) * batteryLength / 4));
    box('battery', [batteryWidth / 3 - s(.038), s(.024), batteryLength / 4 - s(.035)], cell, 'housing', true);
  }
  anchor('battery', batteryAt.clone().add(v(batteryWidth * .43, s(.08), 0)));

  // Curved LED ribbons sampled top and bottom along the actual front and
  // rear surface. A straight bar at bbox.max.z floats above curved bumpers.
  function ribbon(id, lo, hi, heightAt, thickness, dir, m, clearance, segments = 12) {
    const positions = [], indices = [];
    for (let i = 0; i <= segments; i++) {
      const xx = lo + (hi - lo) * i / segments;
      for (const dy of [-thickness / 2, thickness / 2]) {
        const h = requireSurface('z', dir, xx, heightAt + dy, 'LED light strip');
        positions.push(...offset(h, clearance).toArray());
      }
      if (i > 0) {
        const a = (i - 1) * 2, b = i * 2;
        if (dir > 0) indices.push(a, b, b + 1, a, b + 1, a + 1);
        else indices.push(a, b + 1, b, a, a + 1, b + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices); geometry.computeVertexNormals();
    return attach(id, geometry, m);
  }
  const ledFront = material('led', 0xd6e3e6, .25, .16, 0x8eb9c1, .45);
  const ledRear = brakeMaterial || material('led', 0x802320, .32, .25, 0xb62d25, .45);
  const ledLeft = leftIndicatorMaterial || material('led', 0x573f20, .35, .15, 0xe7a23d, .12);
  const ledRight = rightIndicatorMaterial || material('led', 0x573f20, .35, .15, 0xe7a23d, .12);
  for (const dir of [-1, 1]) {
    const heightAt = y(dir > 0 ? .86 : 1.081);
    ribbon('led', x(-.79), x(.79), heightAt, s(.052), dir, mat('led', 'dark'), s(.006));
    ribbon('led', x(-.76), x(.76), heightAt, s(.024), dir, dir > 0 ? ledFront : ledRear, s(.011));
    ribbon('led', x(.805), x(.94), heightAt, s(.034), dir, ledLeft, s(.010), 4);
    ribbon('led', x(-.94), x(-.805), heightAt, s(.034), dir, ledRight, s(.010), 4);
    if (dir > 0) anchor('led', offset(requireSurface('z', 1, x(0), heightAt, 'front LED anchor'), s(.023)));
  }
  if (reverseMaterial) for (const side of [-1, 1]) {
    ribbon('led', x(side * .36 - .065), x(side * .36 + .065), y(.76), s(.035), -1, reverseMaterial, s(.010), 3);
  }

  const originalWheelRotations = new Map();
  for (const code of ['WHEEL_FL', 'WHEEL_FR']) {
    const object = wheelNodes.get(code);
    if (object) originalWheelRotations.set(object, object.quaternion.clone());
  }
  function restoreWheels() {
    for (const [object, q] of originalWheelRotations) object.quaternion.copy(q);
  }
  function restoreBody() {
    for (const [mesh, entry] of fadedMaterials) mesh.material = entry.original;
  }
  function fade(mesh, alpha) {
    let entry = fadedMaterials.get(mesh);
    if (!entry) {
      const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const copies = source.map(m => {
        const copy = m.clone();
        copy.transparent = true; copy.depthWrite = false; copy.needsUpdate = true;
        return copy;
      });
      entry = { original: mesh.material, copies };
      fadedMaterials.set(mesh, entry);
    }
    for (const m of entry.copies) m.opacity = alpha;
    mesh.material = Array.isArray(entry.original) ? entry.copies : entry.copies[0];
  }
  let xrayEnabled=true;
  function setXrayEnabled(enabled) {
    const value=!!enabled;if(disposed||xrayEnabled===value)return;
    xrayEnabled=value;selectPart(selected);
  }
  function selectPart(id) {
    if (disposed) return;
    selected = VEHICLE_PART_IDS.includes(id) ? id : null;
    restoreWheels(); restoreBody();
    for (const [m, base] of materialBase) {
      m.emissive.copy(base.emissive); m.emissiveIntensity = base.intensity;
    }
    if (selected && mode === 'showcase') for (const m of partMats[selected]) {
      if (!externalLights.has(m)) { m.emissive.setHex(0x5e8c98); m.emissiveIntensity = .30; }
    }
    pickList.length = 0; pickList.push(...external);
    for (const [part, meshes] of internal) for (const mesh of meshes) {
      mesh.visible = mode === 'showcase' && selected === part;
      if (mesh.visible) pickList.push(mesh);
    }
    if (mode !== 'showcase' || !selected || !xrayEnabled) return;
    if (selected === 'compute' || selected === 'battery' || selected === 'steering') {
      for (const mesh of bodyMeshes) fade(mesh, .16);
    } else if (selected === 'brake') {
      for (const mesh of allMeshes) if (wheelName(mesh)) fade(mesh, .16);
    } else if (selected === 'gps') {
      const glass = bodyMeshes.filter(mesh => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some(m => /Material\.008|glass|window/i.test(m.name || '')));
      for (const mesh of glass.length ? glass : bodyMeshes) fade(mesh, .24);
    }
  }
  function update(dt) {
    if (disposed) return;
    const step = Number.isFinite(dt) ? Math.max(0, Math.min(.10, dt)) : 0;
    time += step;
    lidarRotor.rotation.y = (lidarRotor.rotation.y + step * 2.5) % (Math.PI * 2);
    if (mode === 'showcase' && selected === 'steering') {
      for (const [object, q] of originalWheelRotations) {
        object.quaternion.copy(q);
        object.rotateY(Math.sin(time * 1.5) * .20);
      }
    }
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    restoreBody(); restoreWheels();
    for (const entry of fadedMaterials.values()) for (const m of entry.copies) m.dispose();
    fadedMaterials.clear();
    for (const m of ownedMaterials) m.dispose();
    for (const g of ownedGeometries) g.dispose();
    pickList.length = 0;
    parent.remove(group);
  }
  selectPart(null);
  return { group, partMeshes, partMats, pickList, anchors, lidarHead, selectPart, setXrayEnabled, update, dispose };
}
