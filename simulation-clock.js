// Fixed-step virtual simulation clock; rendering cadence is measured separately.
export function nextSimulationAccumulator(acc,frameDelta,speed,paused,singleStep,dt){
 if(paused)return singleStep&&Number.isFinite(dt)&&dt>0?Math.min(.25,dt):0;
 return Math.min(.25,Math.max(0,Number.isFinite(acc)?acc:0)+Math.min(.1,Math.max(0,Number.isFinite(frameDelta)?frameDelta:0))*Math.max(0,Number.isFinite(speed)?speed:0));
}
