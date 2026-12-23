// Display policy only. The decision frame remains the source of truth.
const actionStates = new Set(['EMERGENCY','BLOCKED','SLOWING','AVOIDING','REVERSING']);
export function selectHazardMarks(frame) {
  const result = new Map(), nearby = frame?.command?.debug;
  if (!nearby || frame.failed) return result;
  const entries = [];
  for (const e of nearby.entities || []) {
    if (e.id == null || e.visible !== true || e.clearing ||
        !Number.isFinite(e.x) || !Number.isFinite(e.z)) continue;
    const d = Math.hypot(e.x,e.z);
    if (d >= 26) continue;
    const focused = nearby.focusId != null && nearby.focusId === e.id;
    const gap = Number.isFinite(e.gap) ? e.gap : null;
    const marked = e.inCorridor === true || e.encroaching === true ||
      (focused && gap !== null && gap < 8 && actionStates.has(frame.command.state));
    if (!marked) continue;
    const urgent = gap !== null && (gap <= 0 ||
      (focused && frame.command.state === 'EMERGENCY' && gap < 5));
    const base = focused ? .64 : .40;
    const alpha = base * Math.min(1,(26-d)/12);
    entries.push({id:e.id, focused, urgent, alpha, distance:d, gap,
      label:e.label||e.type||'Road user'});
  }
  entries.sort((a,b)=>Number(b.urgent)-Number(a.urgent)||
    Number(b.focused)-Number(a.focused)||a.distance-b.distance);
  for (const mark of entries.slice(0,3)) result.set(mark.id,mark);
  return result;
}
