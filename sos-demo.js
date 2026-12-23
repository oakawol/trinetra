// TRINETRA V4.2: fictional incident/dispatch visualization only.
// No networking, telephony, emergency services or real-world health inference.
export function createSOSDemo({narrate=()=>{},onState=()=>{},schedule=setTimeout,cancel=clearTimeout,arrivalMs=6500,auto=false,connectMs=1250}={}){
  let stage='idle',distance=null,timer=null,epoch=0;
  let log=[];
  const state=()=>({stage,distance,simulated:true,log:[...log]});
  const emit=()=>onState(state());
  const announce=(message)=>narrate(message);
  function reset(){
    ++epoch;if(timer!==null){cancel(timer);timer=null;}
    stage='idle';distance=null;log=[];emit();
  }
  function detect(incident){
    if(!incident){if(stage!=='idle')reset();return;}
    const next=typeof incident.distance==='number'&&Number.isFinite(incident.distance)&&incident.distance>=0?incident.distance:null;
    const changed=next!==distance;distance=next;
    if(stage==='idle'){
      stage='detected';
      if(auto){
        stage='calling';
        log=['Injured person detected'];
        const seq=++epoch;
        timer=schedule(()=>{
          if(seq!==epoch||stage!=='calling')return;
          timer=null;
          stage='detected';
          dispatch();
        },connectMs);
        emit();
        return;
      }
      log=['Virtual injured-person obstacle detected.','Awaiting operator confirmation.'];
      emit();
      announce('Simulated incident detected. Ready for operator review.');
    }else if(changed)emit();
  }
  function dispatch(){
    if(stage!=='detected')return false;
    stage='dispatching';log.push('Demo request accepted by virtual dispatcher.','Virtual ambulance en route.');
    emit();announce('Simulation started. Virtual ambulance is en route.');
    const seq=++epoch;timer=schedule(()=>{
      if(seq!==epoch||stage!=='dispatching')return;
      timer=null;stage='arrived';log.push('Virtual ambulance arrived at scenario.');
      emit();announce('Virtual ambulance has arrived. Demonstration complete.');
    },arrivalMs);
    return true;
  }
  return {detect,dispatch,reset,state,destroy(){++epoch;if(timer!==null){cancel(timer);timer=null;}}};
}
const steps={
  idle:['Auto dispatch on','Place an injured person ahead to start a simulated call.'],
  calling:['Calling dispatch…','Injured person detected'],
  dispatching:['Ambulance en route','Call connected · Unit 01 assigned'],
  arrived:['Ambulance arrived','Unit 01 on scene · Call ended']
};
export function mountSOSDemo(element,{narrate,onState}={}){
  const css=document.createElement('link');
  css.rel='stylesheet';css.href=new URL('./sos-demo.css?v=rescue1',import.meta.url).href;
  document.head.append(css);
  element.innerHTML=`<section class="response" aria-label="Automatic SOS simulation">
    <header>MEDICAL RESPONSE <span>DEMO</span></header>
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12h5l3-9 4 18 3-9h5"/></svg>
    <div role="status"><strong></strong><p></p></div>
    <div class="routeLine"></div>
    <footer>Simulated call only · No external calls</footer>
  </section>`;
  const card=element.firstElementChild;
  const controller=createSOSDemo({auto:true,narrate,onState(state){
    const [title,body]=steps[state.stage];
    card.dataset.phase=state.stage;
    card.querySelector('strong').textContent=title;
    card.querySelector('p').textContent=body+(state.distance===null?'':' · '+state.distance.toFixed(1)+' m');
    onState?.(state);
  }});
  controller.reset();
  return controller;
}
