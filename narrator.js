/* Local bilingual recordings only. */
(function (root) {
  'use strict';
  const PREF = 'trinetra.narrator.v1';
  const bounded = v => Math.max(0, Math.min(1, Number.isFinite(Number(v)) ? Number(v) : .8));
  const dialogue=[
  [
    "Welcome",
    "Welcome to Trinetra.",
    "त्रिनेत्र में आपका स्वागत है।"
  ],
  [
    "Voice narration enabled.",
    "Voice guidance is on.",
    "अब मैं आपको रास्ता बताऊँगी।"
  ],
  [
    "Following the route",
    "We're on the route.",
    "हम सही रास्ते पर हैं।"
  ],
  [
    "Slowing down",
    "I'm slowing down.",
    "मैं रफ़्तार कम कर रही हूँ।"
  ],
  [
    "Passing an obstacle",
    "I'm going around an obstacle.",
    "आगे रुकावट है। मैं बगल से निकल रही हूँ।"
  ],
  [
    "Reversing carefully",
    "I'm reversing slowly.",
    "मैं धीरे से पीछे जा रही हूँ।"
  ],
  [
    "Waiting for the signal",
    "Let's wait for the light to change.",
    "सिग्नल बदलने का इंतज़ार करते हैं।"
  ],
  [
    "Destination reached",
    "We've arrived.",
    "हम पहुँच गए हैं।"
  ],
  [
    "Waiting for a clear path",
    "Let's wait until the way is clear.",
    "रास्ता साफ़ होने तक रुकते हैं।"
  ],
  [
    "No clear route ahead",
    "There's no clear way through.",
    "आगे निकलने की जगह नहीं है।"
  ],
  [
    "Emergency braking",
    "Braking now!",
    "ब्रेक लगा रही हूँ!"
  ],
  [
    "Parked",
    "We're parked.",
    "गाड़ी पार्क हो गई है।"
  ],
  [
    "LiDAR unavailable",
    "Lidar is unavailable.",
    "लाइडार काम नहीं कर रहा है।"
  ],
  [
    "Controller fallback. Holding safely.",
    "We're holding here in backup mode.",
    "बैकअप मोड में यहीं रुकते हैं।"
  ],
  [
    "Slowing for the speed breaker.",
    "Speed breaker ahead. Slowing down.",
    "आगे स्पीड ब्रेकर है। धीरे चलेंगे।"
  ],
  [
    "Red signal. Stopping at the line.",
    "Red light. I'm stopping at the line.",
    "लाल बत्ती है। लाइन पर रुक रही हूँ।"
  ],
  [
    "Amber signal. Stopping.",
    "Amber light. I'm stopping.",
    "पीली बत्ती है। रुक रही हूँ।"
  ],
  [
    "Green signal. Proceeding.",
    "It's green. Let's go.",
    "हरी बत्ती हो गई। चलिए।"
  ],
  [
    "Waiting for a clear junction.",
    "Let's wait for the junction to clear.",
    "चौराहा खाली होने तक रुकते हैं।"
  ],
  [
    "Yielding at Central Chowk.",
    "Giving way at Central Chowk.",
    "सेंट्रल चौक पर रास्ता दे रही हूँ।"
  ],
  [
    "Keeping within the paved road.",
    "I'm staying on the paved road.",
    "मैं पक्की सड़क पर ही चल रही हूँ।"
  ],
  [
    "Slowing near a previously observed obstacle.",
    "There was an obstacle here. Slowing down.",
    "यहाँ पहले रुकावट थी। धीरे चलेंगे।"
  ],
  [
    "Maintaining clearance.",
    "I'm keeping some distance.",
    "थोड़ी दूरी बनाए रख रही हूँ।"
  ],
  [
    "Adjusting our path.",
    "I'm adjusting our path slightly.",
    "मैं थोड़ा रास्ता बदल रही हूँ।"
  ],
  [
    "Route started",
    "Route set. Let's go.",
    "रास्ता तय है। चलिए।"
  ],
  [
    "Navigation canceled",
    "Navigation cancelled.",
    "नेविगेशन बंद कर दिया है।"
  ],
  [
    "Orbit camera",
    "Orbit view.",
    "चारों तरफ़ का नज़ारा।"
  ],
  [
    "Chase camera",
    "Here's the view from behind.",
    "अब गाड़ी को पीछे से देखिए।"
  ],
  [
    "Top camera",
    "Here's the view from above.",
    "अब ऊपर से देखिए।"
  ],
  [
    "Cockpit camera",
    "Here's the driver's view.",
    "अब ड्राइवर की सीट से देखिए।"
  ],
  [
    "ambient lighting",
    "Cabin lighting updated.",
    "केबिन की रोशनी बदल दी है।"
  ],
  [
    "Traffic cone placed",
    "There's a traffic cone ahead.",
    "सामने ट्रैफ़िक कोन है।"
  ],
  [
    "Auto-rickshaw placed",
    "There's an auto ahead.",
    "सामने एक ऑटो है।"
  ],
  [
    "Pedestrian placed",
    "There's a pedestrian ahead.",
    "सामने कोई पैदल है।"
  ],
  [
    "Animal placed",
    "There's an animal ahead.",
    "आगे एक जानवर है।"
  ],
  [
    "Truck placed",
    "There's a truck ahead.",
    "सामने एक ट्रक है।"
  ],
  [
    "New scenario with",
    "A new test scene is ready.",
    "नया सीन तैयार है।"
  ],
  [
    "Simulation started. Virtual ambulance is en route.",
    "The simulated ambulance is on its way.",
    "डेमो की एम्बुलेंस रास्ते में है।"
  ],
  [
    "Virtual ambulance has arrived. Demonstration complete.",
    "The simulated ambulance has arrived.",
    "डेमो की एम्बुलेंस पहुँच गई है।"
  ],
  [
    "Roof LiDAR.",
    "The roof sensor measures distance in the simulation.",
    "छत का सेंसर दूरी मापता है।"
  ],
  [
    "8 Cameras.",
    "Eight cameras cover different angles.",
    "आठ कैमरों से चारों ओर का नज़ारा मिलता है।"
  ],
  [
    "Front and Rear Radar.",
    "Radar tracks movement ahead and behind.",
    "रडार आगे और पीछे की हलचल देखता है।"
  ],
  [
    "Ultrasonic Sensors.",
    "These sensors check for objects close by.",
    "ये सेंसर पास की चीज़ों का पता लगाते हैं।"
  ],
  [
    "GPS and IMU.",
    "These help track position and direction.",
    "इनसे जगह और दिशा पता चलती है।"
  ],
  [
    "AI Compute Box.",
    "This unit processes sensor data.",
    "यहाँ सेंसर का डेटा प्रोसेस होता है।"
  ],
  [
    "Steering Actuator.",
    "This unit controls the steering.",
    "यह यूनिट स्टीयरिंग घुमाती है।"
  ],
  [
    "Brake Actuator.",
    "This unit applies the brakes.",
    "यह यूनिट ब्रेक लगाती है।"
  ],
  [
    "Battery and Power.",
    "The battery supplies power to the car.",
    "बैटरी से गाड़ी को पावर मिलती है।"
  ],
  [
    "LED Light Bar.",
    "This is the front light bar.",
    "ये सामने की लाइट स्ट्रिप है।"
  ],
  [
    "Following the route",
    "We're continuing along the route.",
    "इसी रास्ते पर आगे चलते हैं।"
  ],
  [
    "Slowing down",
    "Let's take it a little slower.",
    "थोड़ा धीरे चलते हैं।"
  ],
  [
    "Waiting for a clear path",
    "I'll wait for some space.",
    "जगह मिलने तक यहीं रुकूँगी।"
  ],
  [
    "Passing an obstacle",
    "I'm easing past the obstruction.",
    "रुकावट के पास से धीरे निकल रही हूँ।"
  ],
  [
    "Destination reached",
    "Here we are. This is our stop.",
    "लीजिए। अपनी मंज़िल आ गई।"
  ],
  [
    "Scan started",
    "Analysing.",
    "स्कैन कर रही हूँ।"
  ],
  [
    "Cow detected",
    "Cow detected ahead.",
    "सामने गाय है।"
  ],
  [
    "Person down",
    "Person lying ahead.",
    "सामने एक इंसान लेटा है।"
  ],
  [
    "Unknown shape",
    "Object not recognised.",
    "ये क्या है समझ नहीं आया।"
  ],
  [
    "Scene scanned",
    "Scene scan complete.",
    "स्कैन पूरा हुआ।"
  ],
  [
    "Dog detected",
    "There’s a dog ahead.",
    "सामने एक कुत्ता है।"
  ],
  [
    "Car detected",
    "Car detected ahead.",
    "सामने एक कार है।"
  ]
];
  function matches(text){
    return dialogue.reduce((ids,[key],i)=>{
      if(key===text || (key.endsWith(' placed') && text.startsWith(key+' in simulated scene')) ||
        (key==='New scenario with' && text.startsWith(key+' ')) ||
        (key==='ambient lighting' && text.endsWith(' '+key)) ||
        (i>=39 && i<=48 && text.startsWith(key+' ')))ids.push(i);
      return ids;
    },[]);
  }
  function clip(id,lang){return './recordings/'+lang+String(id).padStart(2,'0')+'.wav';}
  function createEngine({ speak, cancel, now = Date.now, caption = () => {}, state = () => {}, visible = () => true, supported = true }) {
    let enabled = false, unlocked = false, volume = .8, current = null, pending = null, token = 0;
    const recent = new Map();
    function stop() { ++token; current = pending = null; try { cancel(); } catch {} }
    function launch(item) {
      if (!enabled || !unlocked || !visible() || !supported) return;
      const request = ++token; current = item;
      try {
        speak(item.text, volume, () => {
          if (request !== token) return;
          current = null; item.complete?.();
          const next = pending; pending = null;
          if (next && now() - next.time < 8000) launch(next);
        }, item.high);
      } catch { if (request === token) { current = pending = null; state('Captions only'); } }
    }
    function say(message, opt = {}) {
      if (!visible() || typeof message !== 'string') return false;
      const text = message.trim().slice(0, 280); if (!text) return false;
      const high = opt.priority === 'high', key = String(opt.key || text), t = now(), r = recent.get(key);
      if (!opt.repeat && r && t - r.time < (r.text === text ? 6000 : high ? 900 : 1600)) return false;
      recent.set(key, { text, time:t }); if (recent.size > 80) recent.delete(recent.keys().next().value);
      caption(text);
      if (!enabled || !unlocked || !supported) return true;
      const item = {text,complete:opt.complete, high, time:t, scope:typeof opt.scope==='string'?opt.scope:''};
      if (!current) launch(item);
      else if (high && !current.high) { stop(); launch(item); }
      else if (!pending || high || !pending.high) pending = item;
      return true;
    }
    // Cancel only narration originating in the obsolete decision context.
    // Preserve pending speech from another caller (SOS, settings, showcase).
    function cancelScope(scope) {
      if (!scope) return false;
      let changed = false;
      if (pending?.scope === scope) { pending = null; changed = true; }
      if (current?.scope === scope) {
        const next = pending; pending = null; stop(); changed = true;
        if (next && now() - next.time < 8000) launch(next);
      }
      return changed;
    }
    return { say, stop, cancelScope,
      setEnabled(v) { enabled = !!v; if (!enabled) stop(); else recent.clear(); state(); },
      unlock() { unlocked = true; },
      setVolume(v) { volume = bounded(v); state(); },
      getState() { return {enabled, unlocked, volume, supported}; }
    };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {createEngine, matches, dialogue, clip};
  if (!root || !root.document) return;
  const doc = root.document;
  const support=typeof root.Audio==='function';
  let lang='en';
  const rotations=new Map();
  let activeAudio=null, audioToken=0;
  function cancelAudio(){
    ++audioToken;
    if(activeAudio){activeAudio.onended=null;activeAudio.onerror=null;activeAudio.pause();activeAudio=null;}
  }
  let enabled = true, volume = .8, pace='natural', latest = '', panel, button, title, range, captionNode, voiceSelect, paceSelect, preview, voiceHint;
  try { const pref = JSON.parse(root.localStorage.getItem(PREF)); enabled = pref?.enabled !== false; volume = bounded(pref?.volume ?? .8); lang=pref?.recordingVersion===2&&pref.language==='hi'?'hi':'en'; pace=['relaxed','natural','quick'].includes(pref?.pace)?pref.pace:'natural'; } catch {}
  function save() { try { root.localStorage.setItem(PREF, JSON.stringify({enabled,volume,recordingVersion:2,language:lang,pace})); } catch {} }
  function renderVoices(){
    panel.querySelector('summary').textContent=lang==='hi'?'◖ Voice · HI':'◖ Voice · EN';
    voiceSelect.value=lang;
    preview.disabled=!enabled||!support;
    voiceHint.textContent=lang==='hi'?'हिन्दी · ६१ रिकॉर्ड किए गए संदेश':'Indian English · 61 recorded prompts';
  }
  function updateCaption(value){latest=value;if(captionNode)captionNode.textContent=value;}
  function localized(text,id){
    if(id==null)return text;
    const detail=text.match(/([0-9.]+) meters away/);
    return dialogue[id][lang==='hi'?2:1]+(detail?' · '+detail[1]+' m':'');
  }
  function render(message) {
    if (!button) return;
    button.textContent = support ? enabled ? 'Voice on' : 'Voice off' : 'Captions';
    button.setAttribute('aria-pressed', String(enabled));
    title.textContent = message || (!support ? 'Speech unavailable on this browser' : enabled ? 'Narration enabled' : 'Narration muted');
    range.value = String(Math.round(volume * 100));
    renderVoices();
  }
  const engine = createEngine({
    supported:support, visible:()=>!doc.hidden,
    cancel:cancelAudio,
    speak:(text,v,done)=>{
      const ids=matches(text);
      if(!ids.length){done();return;}
      const n=rotations.get(ids[0])||0,id=ids[n%ids.length];
      rotations.set(ids[0],n+1);
      updateCaption(localized(text,id));
      const request=++audioToken;
      const a=new root.Audio(clip(id,lang));activeAudio=a;
      a.volume=v;a.playbackRate=pace==='relaxed'?.92:pace==='quick'?1.08:1;
      function finish(failed){
        if(request!==audioToken||activeAudio!==a)return;
        a.onended=a.onerror=null;activeAudio=null;
        if(failed){a.pause();render('Audio unavailable · Captions only');}
        done();
      }
      a.onended=()=>finish(false);a.onerror=()=>finish(true);
      try{a.play()?.catch(()=>finish(true));}catch{finish(true);}
    },
    caption:text=>updateCaption(localized(text,matches(text)[0])),
    state:render,
  });
  engine.setVolume(volume); engine.setEnabled(enabled);
  root.TrinetraNarrator = Object.freeze({say:engine.say,cancelScope:engine.cancelScope,
    scan(){
      engine.cancelScope('scan');
      const state=engine.getState();
      if(!state.enabled||!state.unlocked||!support||doc.hidden)return Promise.resolve();
      return new Promise(resolve=>{
        const deadline=setTimeout(resolve,2900);
        engine.say('Scan started',{priority:'high',scope:'scan',repeat:true,complete(){clearTimeout(deadline);resolve();}});
      });
    }});
  function trustedUnlock(e) {
    if (e.isTrusted === false) return;
    engine.unlock();
    doc.removeEventListener('pointerdown', trustedUnlock, true);
    doc.removeEventListener('keydown', trustedUnlock, true);
  }
  doc.addEventListener('pointerdown',trustedUnlock,true);
  doc.addEventListener('keydown',trustedUnlock,true);
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)engine.stop();});
  root.addEventListener('pagehide',engine.stop);
  function mount() {
    if (doc.querySelector('.tn-narrator')) return;
    if (!doc.querySelector('link[href$="narrator.css"]')) {
      const css=doc.createElement('link');css.rel='stylesheet';css.href='./narrator.css';doc.head.append(css);
    }
    const host=doc.querySelector('[data-narrator-mount], #headerStatus') || doc.querySelector('.header .brand') || doc.querySelector('header') || doc.body;
    panel=doc.createElement('details');panel.className='tn-narrator';
    const summary=doc.createElement('summary');summary.textContent='◖ Voice';summary.setAttribute('aria-label','Narration settings');
    const controls=doc.createElement('div');controls.className='tn-narrator-controls';
    title=doc.createElement('span');title.className='tn-narrator-label';
    button=doc.createElement('button');button.type='button';
    button.addEventListener('click', e=>{ if(e.isTrusted===false)return; engine.unlock(); enabled=!enabled;engine.setEnabled(enabled);save();if(enabled)engine.say('Voice narration enabled.',{key:'voice-setting'}); });
    const label=doc.createElement('label');label.textContent='Volume';
    range=doc.createElement('input');range.type='range';range.min=0;range.max=100;range.step=5;range.setAttribute('aria-label','Narration volume');range.disabled=!support;
    range.addEventListener('input',()=>{volume=bounded(Number(range.value)/100);engine.setVolume(volume);if(activeAudio)activeAudio.volume=volume;save();});
    label.append(range);
    captionNode=doc.createElement('p');captionNode.className='tn-narrator-caption';captionNode.setAttribute('role','status');captionNode.textContent=latest || 'No announcement yet';
    const voiceLabel=doc.createElement('label');voiceLabel.className='tn-voice-field';voiceLabel.textContent='Language';
    voiceSelect=doc.createElement('select');voiceSelect.setAttribute('aria-label','Narration language');
    for(const [code,label] of [['en','English (India)'],['hi','हिन्दी']]){
      const option=doc.createElement('option');option.value=code;option.textContent=label;voiceSelect.append(option);
    }
    voiceSelect.addEventListener('change',()=>{
      engine.stop();lang=voiceSelect.value;save();render();updateCaption('');
      if(enabled){engine.unlock();engine.say('Welcome',{key:'switch-'+Date.now()});}
    });voiceLabel.append(voiceSelect);
    const paceLabel=doc.createElement('label');paceLabel.className='tn-voice-field';paceLabel.textContent='Delivery';
    paceSelect=doc.createElement('select');paceSelect.setAttribute('aria-label','Narration pace');
    for(const [v,name] of [['natural','Natural'],['relaxed','Relaxed'],['quick','Quick']]){const o=doc.createElement('option');o.value=v;o.textContent=name;paceSelect.append(o);}paceSelect.value=pace;paceSelect.addEventListener('change',()=>{pace=paceSelect.value;save();});paceLabel.append(paceSelect);
    preview=doc.createElement('button');preview.type='button';preview.textContent='Preview voice';preview.addEventListener('click',e=>{if(e.isTrusted===false||!enabled)return;engine.unlock();engine.stop();engine.say('Welcome',{key:'voice-preview-'+Date.now(),priority:'high'});});
    voiceHint=doc.createElement('p');voiceHint.className='tn-voice-hint';
    controls.append(title,button,voiceLabel,paceLabel,preview,voiceHint,label,captionNode);panel.append(summary,controls);host.append(panel);render();
  }
  if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})(typeof window !== 'undefined' ? window : null);
