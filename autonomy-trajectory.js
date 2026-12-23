// Time-stamped candidate arc for educational virtual perception and diagnostics.
// A constant-curvature hypothesis, not a guarantee of future vehicle movement.
export function sampleCandidateTrajectory(pose,steer,direction,speed,{wheelbase=2.96,horizon=2,interval=.25,maxDistance=18}={}){
 if(![pose?.x,pose?.z,pose?.h,steer,direction,speed,wheelbase,horizon,interval,maxDistance].every(Number.isFinite)||wheelbase<=0||horizon<=0||interval<=0)return [];
 const tEnd=Math.max(0,Math.min(horizon,3,maxDistance/Math.max(Math.abs(speed),.01))),sign=Math.sign(direction),k=Math.tan(steer)/wheelbase,sh=Math.sin(pose.h),ch=Math.cos(pose.h),n=Math.max(1,Math.ceil(tEnd/Math.max(.1,interval))),out=[];
 for(let i=0;i<=n;i++){const t=tEnd*i/n,arc=sign*Math.abs(speed)*t,turn=k*arc,forward=Math.abs(k)<1e-7?arc:Math.sin(turn)/k,lateral=Math.abs(k)<1e-7?0:(1-Math.cos(turn))/k;out.push({t,x:pose.x+forward*sh+lateral*ch,z:pose.z+forward*ch-lateral*sh,h:pose.h+turn,speed:Math.abs(speed),steer});}
 return out;
}
export function riskCategory(result){if(!result?.valid)return null;if(result.ttc!==null&&result.ttc<=.5)return 'CRITICAL';if(result.ttc!==null&&result.ttc<=1.25)return 'HIGH';if(result.ttc!==null||Number.isFinite(result.minClearance)&&result.minClearance<1)return 'MODERATE';return 'LOW';}
