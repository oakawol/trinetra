/* Discrete UI narration only. Browser speech synthesis; no microphone or API key. */
(function (root) {
  'use strict';
  const PREF = 'trinetra.narrator.v1';
  const bounded = v => Math.max(0, Math.min(1, Number.isFinite(Number(v)) ? Number(v) : .8));
  // A voice's actual model architecture is not exposed by Web Speech. Rank
  // installed English voices by explicit quality-name hints, not a neural claim.
  const voiceId = voice => String(voice?.voiceURI || voice?.name || '');
  function localVoices(voices) {
    return Array.from(voices || []).filter(v => v?.localService === true && /^en(?:[-_]|$)/i.test(v.lang || '') && voiceId(v))
      .sort((a,b)=>voiceScore(b)-voiceScore(a)||String(a.name).localeCompare(String(b.name)));
  }
  function voiceScore(v) {
    const name=String(v.name || '');
    const language=String(v.lang || '').toLowerCase().replace('_','-');
    return (/natural|enhanced|premium|neural|high quality|studio/i.test(name)?100:0)
      - (/espeak|compact|robot|festival/i.test(name)?50:0)
      + (language==='en-in'?25:language==='en-gb'?20:language==='en-us'?18:10)
      + (v.default?3:0);
  }
  function pickVoice(voices, preferred='') {
    const options=localVoices(voices);
    return options.find(v=>voiceId(v)===preferred)||options[0]||null;
  }
  const conversational = {
    'Following the route':'We’re following the route.',
    'Slowing down':'I’m slowing down.',
    'Passing an obstacle':'Passing an obstacle now.',
    'Reversing carefully':'Reversing, carefully.',
    'Waiting for the signal':'Waiting for the signal to change.',
    'Waiting for a clear path':'I’m waiting for a clear path.',
    'No clear route ahead':'There’s no clear route ahead.',
    'Destination reached':'We’ve reached the destination.',
    'Emergency braking':'Emergency braking.',
    'LiDAR unavailable':'The lidar sensor is unavailable.',
    'Parked':'We’re parked.',
  };
  function spokenText(message) {
    const source=String(message).trim();
    const text=(conversational[source]||source)
      .replace(/\bLiDAR\b/gi,'lidar').replace(/\bSOS\b/g,'S O S')
      .replace(/\bNPC\b/g,'virtual person').replace(/\bAI\b/g,'A I')
      .replace(/(\d+(?:\.\d+)?)\s*km\/h\b/gi,'$1 kilometers per hour')
      .replace(/(\d+(?:\.\d+)?)\s*m\b/g,'$1 meters')
      .replace(/\s*[·|]\s*/g,'. ').replace(/\s*[—–]\s*/g,', ')
      .replace(/\s+/g,' ').trim();
    return /[.!?]$/.test(text)?text:text+'.';
  }
  function prosody(text, high=false, pace='natural') {
    const rates={relaxed:.88,natural:.97,quick:1.08};
    const base=rates[pace]||rates.natural;
    return {rate:Math.min(1.15,base+(high?.04:0)-(String(text).length>130?.04:0)),pitch:high?1.02:1};
  }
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
          current = null;
          const next = pending; pending = null;
          if (next && now() - next.time < 8000) launch(next);
        }, item.high);
      } catch { if (request === token) { current = pending = null; state('Captions only'); } }
    }
    function say(message, opt = {}) {
      if (!visible() || typeof message !== 'string') return false;
      const text = message.trim().slice(0, 280); if (!text) return false;
      const high = opt.priority === 'high', key = String(opt.key || text), t = now(), r = recent.get(key);
      if (r && t - r.time < (r.text === text ? 6000 : high ? 900 : 1600)) return false;
      recent.set(key, { text, time:t }); if (recent.size > 80) recent.delete(recent.keys().next().value);
      caption(text);
      if (!enabled || !unlocked || !supported) return true;
      const item = {text, high, time:t, scope:typeof opt.scope==='string'?opt.scope:''};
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
      setEnabled(v) { enabled = !!v; if (!enabled) stop(); state(); },
      unlock() { unlocked = true; },
      setVolume(v) { volume = bounded(v); state(); },
      getState() { return {enabled, unlocked, volume, supported}; }
    };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {createEngine, localVoices, pickVoice, spokenText, prosody};
  if (!root || !root.document) return;
  const doc = root.document;
  // Only successfully generated and validated same-origin clips are listed.
  const clipFiles = Object.freeze({"Emergency braking":"00.mp3","Simulated incident detected. Ready for operator review.":"01.mp3","Simulation started. Virtual ambulance is en route.":"02.mp3","Following the route":"04.mp3","Slowing down":"05.mp3","Passing an obstacle":"06.mp3","Waiting for a clear path":"09.mp3","Destination reached":"11.mp3"}); // KOKORO_CLIP_MANIFEST
  const clipSupport=typeof root.Audio==='function' && Object.keys(clipFiles).length>0;
  const previewText=clipFiles['Welcome to Trinetra. The sensor lab is ready.']?'Welcome to Trinetra. The sensor lab is ready.':clipFiles['Voice narration enabled.']?'Voice narration enabled.':clipFiles['Following the route']?'Following the route':'Welcome to Trinetra. The sensor lab is ready.';
  const speechSupport=!!root.speechSynthesis && typeof root.SpeechSynthesisUtterance === 'function';
  const support=clipSupport||speechSupport;
  let activeAudio=null, audioToken=0;
  function cancelAudio(){
    ++audioToken;
    if(activeAudio){activeAudio.onended=null;activeAudio.onerror=null;activeAudio.pause();activeAudio=null;}
  }
  let enabled = false, volume = .8, preferred='', pace='natural', latest = '', panel, button, title, range, captionNode, voiceSelect, paceSelect, preview, voiceHint;
  try { const pref = JSON.parse(root.localStorage.getItem(PREF)); enabled = pref?.enabled === true; volume = bounded(pref?.volume ?? .8); preferred=typeof pref?.voice==='string'?pref.voice:''; pace=['relaxed','natural','quick'].includes(pref?.pace)?pref.pace:'natural'; } catch {}
  function save() { try { root.localStorage.setItem(PREF, JSON.stringify({enabled,volume,voice:preferred,pace})); } catch {} }
  function installed() {
    try {return speechSupport ? root.speechSynthesis.getVoices() : [];} catch {return [];}
  }
  function renderVoices(){
    if(!voiceSelect)return;
    const available=localVoices(installed()), selected=pickVoice(available,preferred);
    voiceSelect.replaceChildren();
    const auto=doc.createElement('option');auto.value='';auto.textContent=clipSupport?'Auto · neural clips + device voice':'Auto · best available';voiceSelect.append(auto);
    for(const v of available){const o=doc.createElement('option');o.value=voiceId(v);o.textContent=v.name+' · '+v.lang;voiceSelect.append(o);}
    voiceSelect.value=available.some(v=>voiceId(v)===preferred)?preferred:'';
    voiceSelect.disabled=!available.length;preview.disabled=!enabled||(!selected&&!clipFiles[previewText]);
    voiceHint.textContent=!preferred&&clipSupport?(selected?'Kokoro neural clips · other phrases use '+selected.name:'Kokoro neural clips · other phrases use captions'):(selected?'Using '+selected.name+' (on device)':'No installed English voice. Captions only.');
    voiceHint.title=selected?'Quality depends on your operating system’s installed voices.':'Install an English voice in your device speech settings.';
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
    cancel:()=>{ cancelAudio(); if (speechSupport) root.speechSynthesis.cancel(); },
    speak:(text, v, done, high)=>{
      const phrase=spokenText(text), p=prosody(phrase,high,pace);
      function deviceFallback(){
        // No unverified default/remote voice, even when inventory is late.
        const voice=pickVoice(installed(),preferred);
        if(!voice){done();return;}
        try{
          const u=new root.SpeechSynthesisUtterance(phrase);
          u.voice=voice;u.lang=voice.lang;u.volume=v;u.rate=p.rate;u.pitch=p.pitch;
          let ended=false;const finish=()=>{if(!ended){ended=true;done();}};
          u.onend=finish;u.onerror=finish;root.speechSynthesis.speak(u);
        }catch{done();}
      }
      const clip=clipSupport&&!preferred&&Object.hasOwn(clipFiles,text)?clipFiles[text]:null;
      if(!clip){deviceFallback();return;}
      const request=++audioToken;
      try {
        const a=new root.Audio('./voice-pack/'+clip); activeAudio=a;
        a.volume=v;a.playbackRate=pace==='relaxed'?.91:pace==='quick'?1.08:1;
        const finish=(failed)=>{
          if(request!==audioToken||activeAudio!==a)return;
          activeAudio=null;a.onended=null;a.onerror=null;
          if(failed){a.pause();deviceFallback();}else done();
        };
        a.onended=()=>finish(false);a.onerror=()=>finish(true);a.play()?.catch(()=>finish(true));
      }catch{deviceFallback();}
    },
    caption:text=>{latest=text;if(captionNode)captionNode.textContent=text;},
    state:render,
  });
  engine.setVolume(volume); engine.setEnabled(enabled);
  root.TrinetraNarrator = Object.freeze({say:engine.say,cancelScope:engine.cancelScope});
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
  if(speechSupport)root.speechSynthesis.addEventListener?.('voiceschanged',renderVoices);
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
    range.addEventListener('input',()=>{volume=bounded(Number(range.value)/100);engine.setVolume(volume);save();});
    label.append(range);
    captionNode=doc.createElement('p');captionNode.className='tn-narrator-caption';captionNode.setAttribute('role','status');captionNode.textContent=latest || 'No announcement yet';
    const voiceLabel=doc.createElement('label');voiceLabel.className='tn-voice-field';voiceLabel.textContent='Device voice';
    voiceSelect=doc.createElement('select');voiceSelect.setAttribute('aria-label','Installed English voice');voiceSelect.addEventListener('change',()=>{preferred=voiceSelect.value;save();renderVoices();});voiceLabel.append(voiceSelect);
    const paceLabel=doc.createElement('label');paceLabel.className='tn-voice-field';paceLabel.textContent='Delivery';
    paceSelect=doc.createElement('select');paceSelect.setAttribute('aria-label','Narration pace');
    for(const [v,name] of [['natural','Natural'],['relaxed','Relaxed'],['quick','Quick']]){const o=doc.createElement('option');o.value=v;o.textContent=name;paceSelect.append(o);}paceSelect.value=pace;paceSelect.addEventListener('change',()=>{pace=paceSelect.value;save();});paceLabel.append(paceSelect);
    preview=doc.createElement('button');preview.type='button';preview.textContent='Preview voice';preview.addEventListener('click',e=>{if(e.isTrusted===false||!enabled)return;engine.unlock();engine.stop();engine.say(preferred?'Welcome to Trinetra. The sensor lab is ready.':previewText,{key:'voice-preview-'+Date.now(),priority:'high'});});
    voiceHint=doc.createElement('p');voiceHint.className='tn-voice-hint';
    controls.append(title,button,voiceLabel,paceLabel,preview,voiceHint,label,captionNode);panel.append(summary,controls);host.append(panel);render();
  }
  if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})(typeof window !== 'undefined' ? window : null);
