/** Pure tracking math for the local-only MediaPipe showroom. */
const safeAspect=a=>Number.isFinite(a)&&a>.4&&a<4?a:16/9;
export const validHand=lm=>Array.isArray(lm)&&lm.length===21&&lm.every(p=>Number.isFinite(p?.x)&&Number.isFinite(p?.y)&&Math.abs(p.x)<3&&Math.abs(p.y)<3);
export const viewPoint=(p,a)=>({x:(1-p.x)*safeAspect(a),y:p.y});
export const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export function measureHand(lm,aspect){
  const p=i=>viewPoint(lm[i],aspect),w=p(0),k=p(9),t=p(4),f=p(8);
  const s=Math.max(.024,dist(w,k)*.6+dist(p(5),p(17))*.4);
  let px=0,py=0;for(const i of [0,5,9,13,17]){const q=p(i);px+=q.x;py+=q.y;}
  let extended=0;for(const [i,j] of [[8,6],[12,10],[16,14],[20,18]])if(dist(p(i),w)>dist(p(j),w)*1.12)extended++;
  return {palm:{x:px/5,y:py/5},mid:{x:(t.x+f.x)/2,y:(t.y+f.y)/2},
    ratio:dist(t,f)/s,extended,size:s};
}
export function pinchGate(state,ratio){
  // Two accepted samples on either side; wider release threshold prevents chatter.
  const wanted=Number.isFinite(ratio)&&(state.pinch?ratio<.44:ratio<.31);
  if(wanted===state.pinch){state.pc=0;return state.pinch;}
  if(++state.pc>=2){state.pc=0;state.pinch=wanted;}
  return state.pinch;
}
export function matchingHands(slots,detections,limit=.35){
  let best=[-1,-1],score=Infinity;
  const candidates=[-1,...detections.map((_,i)=>i)];
  for(const a of candidates)for(const b of candidates){
    if(a>=0&&a===b)continue;
    let cost=0,valid=true;
    for(let i=0;i<2;i++){
      const s=slots[i],j=i===0?a:b;
      if(j<0){cost+=s.on?limit:limit*.55;continue}
      if(!s.on){cost+=limit*.49;continue}
      const h=detections[j],d=dist(h.palm,s.palm);
      if(d>=limit){valid=false;break;}
      cost+=d+(s.hand&&h.hand&&s.hand!==h.hand?.065:0);
    }
    if(valid&&cost<score){score=cost;best=[a,b];}
  }
  return best;
}
export const smoothing=(dt,seconds=.055)=>1-Math.exp(-Math.min(.125,Math.max(.005,dt))/seconds);
export const gesturePriority=({pointer,pinch,grace,fist,two})=>
  pointer?'pointer':pinch?'pinch':grace?'recover':fist?'brake':two?'two':'single';


// Maps a two-hand spread to the existing engineering slider. Relative palm
// size cancels simple movement toward/away from the camera. Leaving a pose,
// switching ownership, or manually changing the slider re-arms the baseline.
export function createExplodedGesture(){
  let anchor=null,last=null,amountAtAnchor=0,lastApplied=null;
  const reset=()=>{anchor=null;last=null;lastApplied=null;};
  function update({pair,amount,pointer=false}){
    if(pointer||!Array.isArray(pair)||pair.length!==2||!pair.every(
      h=>h?.open===true&&h.palm&&Number.isFinite(h.palm.x)&&Number.isFinite(h.palm.y)&&Number.isFinite(h.palmScale)&&h.palmScale>.024
    )){reset();return null;}
    const spread=dist(pair[0].palm,pair[1].palm), scale=Math.sqrt(pair[0].palmScale*pair[1].palmScale);
    if(spread<.10||!Number.isFinite(amount)){reset();return null;}
    const normalized=spread/scale;
    if(anchor===null||Math.abs(lastApplied-amount)>.009||Math.abs(normalized-last)>1.25){
      anchor=last=normalized;amountAtAnchor=lastApplied=amount;return null;
    }
    last=normalized;
    const candidate=Math.min(1,Math.max(0,amountAtAnchor+(normalized-anchor)*.29));
    if(Math.abs(candidate-lastApplied)<.008)return null;
    lastApplied=candidate;return candidate;
  }
  return {reset,update};
}

// A slow device may legitimately deliver hands at 5–10 Hz. Keep the existing
// pose while inference is continuous, but never integrate a long gap as motion.
export function trackingTiming(rawSeconds){
  const seconds=Number.isFinite(rawSeconds)?Math.max(0,rawSeconds):Infinity;
  return {dt:Math.min(.30,Math.max(.012,seconds)),reanchor:seconds>.55};
}
export function trackingGraceMs(cadenceMs){
  return Math.max(240,Math.min(720,Number.isFinite(cadenceMs)?cadenceMs*2.5:240));
}
export function canDetectFrame({pending,ready,now,lastDetect,currentTime,lastVideoTime}){
  return !pending&&ready>=2&&Number.isFinite(currentTime)&&currentTime!==lastVideoTime&&now-lastDetect>=28;
}
