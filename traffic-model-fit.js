/**
 * Visual fit for the existing stylized actor GLBs. No original mesh or authored
 * orientation is modified. Apply to the actor's outer fit group after the
 * source bounds have been centered and grounded.
 *
 * This is a visual envelope, not a new collision model. The brain owns
 * ENTITY_DIMS and the shape used for sensing/contact.
 */
export const TRAFFIC_MODEL_CLASSES = Object.freeze([
  'car', 'truck', 'auto', 'bike', 'person', 'cow', 'dog', 'cone',
]);
const TRAFFIC = new Set(TRAFFIC_MODEL_CLASSES);
export function isTrafficModelClass(type) { return TRAFFIC.has(type); }

/** Intended overall dimensions of the existing logical capsule.
 * Its bounding rectangle is the visual fit envelope. Capsule curved ends
 * are not a promise every corner of a rectangular mesh is covered.
 */
export function trafficVisualEnvelope(entityDims) {
  if (!entityDims || !Number.isFinite(entityDims.r) || entityDims.r <= 0
      || !Number.isFinite(entityDims.len) || entityDims.len < 0
      || !Number.isFinite(entityDims.height) || entityDims.height <= 0) return null;
  return { width: entityDims.r * 2,
    length: (entityDims.r + entityDims.len) * 2, height: entityDims.height };
}

/**
 * @param {string} cls Actor class. Ego hero, driver and buildings stay unchanged.
 * @param {{x:number,y:number,z:number}} size Source AABB in forward/up frame.
 * @param {{r:number,len:number,height:number}} entityDims Shared logical envelope.
 * @param {number} primaryScale Original uniform length/height manifest scale.
 */
export function trafficModelFit(cls, size, entityDims, primaryScale) {
  if (!size || ![size.x, size.y, size.z].every(v => Number.isFinite(v) && v >= 0)
      || !Number.isFinite(primaryScale) || primaryScale <= 0) {
    throw new RangeError('A visual model fit requires finite bounds and positive scale');
  }
  const envelope = isTrafficModelClass(cls) ? trafficVisualEnvelope(entityDims) : null;
  let scaleX = primaryScale, scaleY = primaryScale, scaleZ = primaryScale;
  // The actual skinned person has a normal default posed footprint; the
  // walking extremities extend beyond its stationary capsule. Preserve the
  // authored animation instead of deforming the actor to the idle envelope.
  if (envelope && cls !== 'person') {
    const limit = (extent, target) => extent > 0 ? Math.min(primaryScale, target / extent) : primaryScale;
    const sx = limit(size.x, envelope.width), sy = limit(size.y, envelope.height), sz = limit(size.z, envelope.length);
    const uniform = Math.min(sx, sy, sz);
    if (uniform >= primaryScale * .97) {
      // Tiny discrepancies use a uniform fit to preserve original proportions.
      scaleX = scaleY = scaleZ = uniform;
    } else {
      // Confirmed big mismatch: the old length-only fit made the 7 m truck
      // 4.24 m wide and 6.07 m tall. Uniform shrink would produce a truck
      // shorter than 4 m. Keep unaffected axes at their original fitted
      // size and cap only axes exceeding the documented actor envelope.
      scaleX = sx; scaleY = sy; scaleZ = sz;
    }
  }
  return {
    scaleX, scaleY, scaleZ,
    width: size.x * scaleX, height: size.y * scaleY, length: size.z * scaleZ,
    envelope,
    adjusted: scaleX < primaryScale || scaleY < primaryScale || scaleZ < primaryScale,
  };
}

/**
 * Traffic GLBs use a texture atlas with authored metallic/roughness and
 * normal maps. Flattening metalness to zero discards per-pixel material data
 * (e.g. actual metal vs rubber). Only preserve mapped PBR for known traffic
 * actors, with restrained reflection strength and no texture duplication.
 */
export function preserveTrafficPbr(cls, material) {
  if (!isTrafficModelClass(cls) || !material || !material.map
      || (!material.roughnessMap && !material.metalnessMap)
      || !('roughness' in material) || !('metalness' in material)) return false;
  material.envMapIntensity = .65;
  return true;
}
