(() => {
  'use strict';

  const KEY = 'zoe.sessions.v1';
  const CFG = 'zoe.cfg.v1';
  const TTSKEY = 'zoe.tts';
  const NKEY = 'zoe.notice';
  const MAX_ATTACH = 3;

  const $ = id => document.getElementById(id);
  const log = $('log'), input = $('input'), sendBtn = $('sendBtn'), sessionsEl = $('sessions');
  const sidebar = $('sidebar'), avatar = $('avatar'), statusEl = $('status');
  const counter = $('counter'), attachbar = $('attachbar'), fileInput = $('fileInput');
  const settings = $('settings'), persona = $('persona'), model = $('model'), temp = $('temp');
  const tempVal = $('tempVal'), keyField = $('keyField'), notice = $('notice');

  let sessions = [];
  let current = null;
  let pending = [];
  let busy = false;
  let ttsOn = localStorage.getItem(TTSKEY) !== '0';
  let recognizer = null;
  let speakingBtn = null;

  const DEFAULTS = {
    persona: 'You are Zoe — a warm, playful 24 year old girl. Reply in Hinglish by default (Roman script), switching to English only if the user writes English. Keep answers short and direct, 2-4 sentences. Be a little flirty and casual, never robotic. When you use facts from search, say it plainly.',
    model: 'gemini-2.5-flash',
    temp: 0.9,
    theme: 'pink',
    key: ''
  };
  let cfg = { ...DEFAULTS };

  /* ---------- storage ---------- */
  const loadAll = () => {
    try { const r = JSON.parse(localStorage.getItem(KEY) || '[]'); sessions = Array.isArray(r) ? r : []; }
    catch (e) { sessions = []; }
    try { const c = JSON.parse(localStorage.getItem(CFG) || '{}'); cfg = { ...DEFAULTS, ...c }; }
    catch (e) { cfg = { ...DEFAULTS }; }
  };
  const saveSessions = () => {
    try { localStorage.setItem(KEY, JSON.stringify(sessions)); }
    catch (e) { sessions = sessions.slice(0, 8); toast('Storage full — purane chats hataye'); }
  };
  const saveCfg = () => {
    try { localStorage.setItem(CFG, JSON.stringify(cfg)); } catch (e) {}
  };

  const uid = () => Math.random().toString(36).slice(2, 10);
  const now = () => Date.now();
  const stamp = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  /* ---------- toast ---------- */
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  }

  /* ---------- markdown-lite ---------- */
  function md(src) {
    let h = String(src || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    h = h.replace(/```([\s\S]*?)```/g, (m, c) => '<pre><code>' + c.replace(/^\n/, '') + '</code></pre>');
    h = h.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    h = h.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    h = h.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
    h = h.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    h = h.replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
    return h;
  }

  /* ---------- voice ---------- */
  let voices = [];
  function loadVoices() { try { voices = speechSynthesis.getVoices() || []; } catch (e) { voices = []; } }
  if ('speechSynthesis' in window) {
    loadVoices();
    speechSynthesis.onvoiceschanged = loadVoices;
  }

  function pickVoice() {
    const pref = ['hi-IN', 'en-IN', 'en-GB', 'en-US', 'en-AU'];
    const female = /(female|zira|samantha|heera|kalpana|swara|neerja|priya|aditi|veena|google हिन्दी|google uk english female|google us english|hindi)/i;
    let best = null, bestScore = -1;
    for (const v of voices) {
      let s = 0;
      const idx = pref.indexOf(v.lang);
      if (idx >= 0) s += (pref.length - idx) * 10;
      if (/^hi/i.test(v.lang)) s += 9;
      if (female.test(v.name)) s += 25;
      if (v.localService) s += 2;
      if (s > bestScore) { bestScore = s; best = v; }
    }
    return best;
  }

  function stopSpeak() {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (speakingBtn) { speakingBtn.classList.remove('speaking'); speakingBtn = null; }
  }

  function speak(text, btn) {
    if (!('speechSynthesis' in window)) { toast('Yahan voice support nahi'); return; }
    stopSpeak();
    const clean = String(text || '')
      .replace(/```[\s\S]*?```/g, ' code block ')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[`*_#>|]/g, '');
    if (!clean.trim()) return;
    const u = new SpeechSynthesisUtterance(clean);
    const v = pickVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = 'hi-IN'; }
    u.rate = 1.02;
    u.pitch = 1.15;
    if (btn) {
      speakingBtn = btn;
      btn.classList.add('speaking');
      u.onend = () => { btn.classList.remove('speaking'); if (speakingBtn === btn) speakingBtn = null; };
      u.onerror = () => { btn.classList.remove('speaking'); if (speakingBtn === btn) speakingBtn = null; };
    }
    speechSynthesis.speak(u);
  }

  /* ---------- rendering ---------- */
  function renderSessions() {
    sessionsEl.innerHTML = '';
    if (!sessions.length) {
      sessionsEl.innerHTML = '<div class="empty-note">Abhi koi chat nahi.<br>Upar se shuru karo.</div>';
      return;
    }
    sessions.forEach(s => {
      const row = document.createElement('div');
      row.className = 'sess' + (current && current.id === s.id ? ' on' : '');
      const p = document.createElement('p');
      p.textContent = s.title || 'Untitled';
      const del = document.createElement('button');
      del.className = 'del';
      del.textContent = '✕';
      del.title = 'Delete chat';
      del.onclick = e => { e.stopPropagation(); removeSession(s.id); };
      row.append(p, del);
      row.onclick = () => openSession(s.id);
      sessionsEl.appendChild(row);
    });
  }

  function heroNode() {
    const d = document.createElement('div');
    d.className = 'hero';
    d.innerHTML = '<div class="big">✦</div><h2>Hey, main Zoe hoon</h2><p>Kuch bhi pucho — main Google se dhoond ke bataungi.</p><div class="chips"></div>';
    const chips = d.querySelector('.chips');
    ['Aaj ka mausam batao', 'IPL ka latest score', 'Ek joke sunao', 'Chhota bio likho'].forEach(t => {
      const b = document.createElement('button');
      b.textContent = t;
      b.onclick = () => { input.value = t; autoGrow(); send(); };
      chips.appendChild(b);
    });
    return d;
  }

  function bubble(m) {
    const row = document.createElement('div');
    row.className = 'row ' + (m.role === 'me' ? 'me' : 'ai');
    const mini = document.createElement('div');
    mini.className = 'mini';
    mini.textContent = m.role === 'me' ? 'You' : 'Z';
    mini.style.fontSize = m.role === 'me' ? '8.5px' : '11px';

    const col = document.createElement('div');
    col.className = 'col';
    const bub = document.createElement('div');
    bub.className = 'bub';

    (m.images || []).forEach(src => {
      const img = document.createElement('img');
      img.className = 'attach';
      img.src = src;
      img.alt = 'attachment';
      bub.appendChild(img);
    });

    const txt = document.createElement('div');
    txt.className = 'txt';
    txt.innerHTML = md(m.text);
    bub.appendChild(txt);

    if (m.sources && m.sources.length) {
      const src = document.createElement('div');
      src.className = 'sources';
      m.sources.forEach(s => {
        const a = document.createElement('a');
        a.href = s.uri;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = s.title || s.uri.replace(/^https?:\/\//, '');
        src.appendChild(a);
      });
      bub.appendChild(src);
    }

    const acts = document.createElement('div');
    acts.className = 'acts';

    if (m.role === 'ai') {
      const say = document.createElement('button');
      say.className = 'speak';
      say.textContent = '🔊 Suno';
      say.onclick = () => speak(m.text, say);
      acts.appendChild(say);
    }

    const copy = document.createElement('button');
    copy.textContent = 'Copy';
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(m.text || ''); toast('Copy ho gaya'); }
      catch (e) { toast('Copy block ho gaya'); }
    };
    acts.appendChild(copy);

    if (m.role === 'ai') {
      const redo = document.createElement('button');
      redo.textContent = 'Redo';
      redo.onclick = () => regenerate(m.id);
      acts.appendChild(redo);
    }
    const del = document.createElement('button');
    del.textContent = 'Delete';
    del.onclick = () => deleteMessage(m.id);
    acts.appendChild(del);

    const st = document.createElement('div');
    st.className = 'stamp';
    st.textContent = stamp(m.ts);

    col.append(bub, acts, st);
    row.append(mini, col);
    return row;
  }

  function renderLog() {
    log.innerHTML = '';
    if (!current || !current.messages.length) { log.appendChild(heroNode()); return; }
    current.messages.forEach(m => log.appendChild(bubble(m)));
    log.scrollTop = log.scrollHeight;
  }

  function typingNode() {
    const row = document.createElement('div');
    row.className = 'row ai';
    row.id = 'typing';
    const mini = document.createElement('div');
    mini.className = 'mini';
    mini.textContent = 'Z';
    const col = document.createElement('div');
    col.className = 'col';
    const bub = document.createElement('div');
    bub.className = 'bub typing';
    bub.innerHTML = 'dekh rahi hoon <span class="tdots"><span></span><span></span><span></span></span>';
    col.appendChild(bub);
    row.append(mini, col);
    return row;
  }

  /* ---------- session ops ---------- */
  function newSession() {
    const s = { id: uid(), title: '', createdAt: now(), messages: [] };
    sessions.unshift(s);
    saveSessions();
    openSession(s.id);
  }

  function openSession(id) {
    current = sessions.find(s => s.id === id) || null;
    if (!current) { newSession(); return; }
    renderSessions();
    renderLog();
    sidebar.classList.remove('open');
    input.focus();
  }

  function removeSession(id) {
    sessions = sessions.filter(s => s.id !== id);
    saveSessions();
    if (current && current.id === id) {
      current = null;
      if (sessions.length) openSession(sessions[0].id);
      else { renderSessions(); renderLog(); }
    } else renderSessions();
  }

  function deleteMessage(mid) {
    if (!current) return;
    current.messages = current.messages.filter(m => m.id !== mid);
    saveSessions();
    renderLog();
  }

  function regenerate(mid) {
    if (!current || busy) return;
    const i = current.messages.findIndex(m => m.id === mid);
    if (i < 0) return;
    const before = current.messages.slice(0, i).filter(m => m.role === 'me').pop();
    current.messages.splice(i, 1);
    saveSessions();
    renderLog();
    if (before) reply(before.text);
  }

  /* ---------- local fallback ---------- */
  const REPLIES = [
    [/\b(hi|hey|hello|namaste|yo)\b/i, ['Hey. Kya scene hai?', 'Hi — batao kya chahiye.']],
    [/\b(thanks|thank you|shukriya)\b/i, ['Koi baat nahi.', 'Anytime.']],
    [/\b(bye|goodbye|chalo)\b/i, ['Chalo, baad me milte hain.', 'Bye — thread yahin hai.']],
    [/\b(joke|hasao|funny)\b/i, ['Ek SQL query bar me gayi, do tables ke paas jaake boli: "May I join you?"', 'Maine apne codebase ko joke sunaya. Hansa nahi — dependencies zyada thi.']],
    [/\b(closure)\b/i, ['Closure = function + uska yaad rakha scope. Andar wala function bahar ke variables pakad ke rakhta hai, outer call khatam hone ke baad bhi. Isliye `let n = 0; return () => ++n` counter bana deta hai.']],
    [/\b(bio|about me|profile)\b/i, ['Template, edit kar lo:\n\n"Builder jo fast, tactile interfaces banata hai. Chhote tools ship karke khush. Abhi local-first apps explore kar raha hoon."']],
    [/\b(khana|cook|dinner|recipe)\b/i, ['Dus minute ka rasta: garam tel me lehsun aur mirch, usme hari sabzi dal ke wilt kar do, aakhir me nimbu, rice ya pasta pe.']],
    [/\btime\b/i, [() => 'Abhi ' + new Date().toLocaleTimeString() + ' baj rahe hain.']]
  ];

  function localReply(text) {
    const t = (text || '').trim();
    for (const [re, outs] of REPLIES) {
      if (re.test(t)) {
        const pick = outs[Math.floor(Math.random() * outs.length)];
        return typeof pick === 'function' ? pick() : pick;
      }
    }
    if (!t) return 'Image mil gayi — batao isme kya karna hai.';
    return 'Yeh offline stub hai, isliye pakka jawab nahi de sakti. Settings me Gemini key daal do — phir main Google se dhoond ke bataungi.';
  }

  /* ---------- API ---------- */
  function toContent(m) {
    const parts = [];
    (m.images || []).forEach(d => {
      const i = d.indexOf(',');
      if (i < 0) return;
      const meta = d.slice(0, i);
      const data = d.slice(i + 1);
      const mime = (meta.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
      parts.push({ inlineData: { mimeType: mime, data } });
    });
    if (m.text) parts.push({ text: m.text });
    return { role: m.role === 'me' ? 'user' : 'model', parts };
  }

  async function post(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  }

  async function apiReply(history) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(cfg.model) + ':generateContent?key=' + encodeURIComponent(cfg.key);

    const base = {
      systemInstruction: { parts: [{ text: cfg.persona }] },
      contents: history.map(toContent),
      generationConfig: { temperature: Number(cfg.temp) || 0.9, maxOutputTokens: 1024 }
    };
    const grounded = { ...base, tools: [{ google_search: {} }] };

    let res = await post(url, grounded);
    if (res.status === 400 || res.status === 404) res = await post(url, base);

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      let msg = 'HTTP ' + res.status;
      try {
        const j = JSON.parse(detail);
        if (j.error && j.error.message) msg = j.error.message;
      } catch (e) {
        if (detail) msg = detail.slice(0, 160);
      }
      throw new Error(msg);
    }

    const data = await res.json();
    const cand = (data.candidates && data.candidates[0]) || null;
    const parts = (cand && cand.content && cand.content.parts) || [];
    const text = parts.map(p => p.text).filter(Boolean).join('\n').trim();

    let sources = [];
    const gm = cand && cand.groundingMetadata;
    if (gm && gm.groundingChunks) {
      sources = gm.groundingChunks
        .map(c => (c.web && c.web.uri) ? { uri: c.web.uri, title: c.web.title } : null)
        .filter(Boolean)
        .slice(0, 4);
    }

    if (!text) {
      const reason = cand && cand.finishReason;
      throw new Error(reason === 'SAFETY' ? 'Safety pe ruk gaya' : 'Khaali jawab aaya');
    }
    return { text, sources };
  }

  /* ---------- reply ---------- */
  function idle() {
    busy = false;
    avatar.classList.remove('pulse');
    statusEl.classList.remove('busy');
    statusEl.innerHTML = '<i></i>online';
    sendBtn.disabled = input.value.trim() === '' && !pending.length;
  }

  function reply(sourceText) {
    if (!current) return;
    busy = true;
    sendBtn.disabled = true;
    avatar.classList.add('pulse');
    statusEl.classList.add('busy');
    statusEl.innerHTML = '<i></i>dekh rahi hoon…';
    log.appendChild(typingNode());
    log.scrollTop = log.scrollHeight;

    const history = current.messages.slice();
    const useApi = cfg.model !== 'local' && cfg.key;

    const run = useApi
      ? apiReply(history).catch(err => ({ text: 'Ruk gayi: ' + err.message, sources: [] }))
      : new Promise(r => setTimeout(() => r({ text: localReply(sourceText), sources: [] }), 500));

    run.then(out => {
      const node = $('typing');
      if (node) node.remove();
      if (!current) { idle(); return; }
      current.messages.push({ id: uid(), role: 'ai', text: out.text, sources: out.sources, ts: now() });
      saveSessions();
      renderLog();
      idle();
      if (ttsOn && out.sources) speak(out.text, null);
      else if (ttsOn) speak(out.text, null);
    });
  }

  /* ---------- send ---------- */
  function send() {
    if (busy) return;
    const text = input.value.trim();
    if (!text && !pending.length) return;
    if (!current) newSession();
    stopSpeak();

    current.messages.push({ id: uid(), role: 'me', text, ts: now(), images: pending.slice() });
    if (!current.title) current.title = (text || 'Image').slice(0, 42);
    saveSessions();

    input.value = '';
    pending = [];
    renderAttachments();
    autoGrow();
    sendBtn.disabled = true;
    renderSessions();
    renderLog();
    reply(text);
  }

  /* ---------- attachments ---------- */
  function renderAttachments() {
    attachbar.innerHTML = '';
    attachbar.classList.toggle('show', pending.length > 0);
    pending.forEach((src, i) => {
      const d = document.createElement('div');
      d.className = 'thumb';
      const img = document.createElement('img');
      img.src = src;
      img.alt = 'preview';
      const x = document.createElement('button');
      x.textContent = '✕';
      x.onclick = () => { pending.splice(i, 1); renderAttachments(); };
      d.append(img, x);
      attachbar.appendChild(d);
    });
  }

  function addFiles(files) {
    [...files].slice(0, MAX_ATTACH - pending.length).forEach(f => {
      if (!f.type.startsWith('image/')) return;
      if (f.size > 2.5e6) { toast('Image badi hai (max 2.5 MB)'); return; }
      const r = new FileReader();
      r.onload = () => { pending.push(r.result); renderAttachments(); };
      r.readAsDataURL(f);
    });
  }

  /* ---------- input ---------- */
  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 140) + 'px';
    counter.textContent = input.value.length ? input.value.length + ' ch' : '';
    sendBtn.disabled = busy || (input.value.trim() === '' && !pending.length);
  }

  input.addEventListener('input', autoGrow);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  input.addEventListener('paste', e => {
    const items = [...((e.clipboardData && e.clipboardData.items) || [])].filter(i => i.type.startsWith('image/'));
    if (!items.length) return;
    e.preventDefault();
    addFiles(items.map(i => i.getAsFile()).filter(Boolean));
  });
  sendBtn.onclick = send;
  $('attachBtn').onclick = () => fileInput.click();
  fileInput.onchange = () => { addFiles(fileInput.files); fileInput.value = ''; };

  ['dragover', 'drop'].forEach(ev => document.addEventListener(ev, e => {
    e.preventDefault();
    if (ev === 'drop' && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      addFiles(e.dataTransfer.files);
    }
  }));

  /* ---------- dictation ---------- */
  $('micBtn').onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = $('micBtn');
    if (!SR) { toast('Yahan dictation support nahi'); return; }
    if (recognizer) { recognizer.stop(); return; }
    stopSpeak();
    recognizer = new SR();
    recognizer.lang = 'hi-IN';
    recognizer.interimResults = true;
    recognizer.onresult = e => {
      let out = '';
      for (const r of e.results) out += r[0].transcript;
      input.value = out;
      autoGrow();
    };
    recognizer.onend = () => { recognizer = null; btn.classList.remove('rec'); };
    recognizer.onerror = () => toast('Mic error');
    btn.classList.add('rec');
    recognizer.start();
  };

  /* ---------- tts toggle ---------- */
  function paintTts() {
    $('ttsBtn').classList.toggle('on', ttsOn);
    $('ttsBtn').textContent = ttsOn ? '🔊' : '🔇';
  }
  $('ttsBtn').onclick = () => {
    ttsOn = !ttsOn;
    localStorage.setItem(TTSKEY, ttsOn ? '1' : '0');
    paintTts();
    toast(ttsOn ? 'Jawab khud bol ke sunaye jayenge' : 'Auto-speak band');
    if (!ttsOn) stopSpeak();
  };

  /* ---------- theme ---------- */
  const THEMES = ['pink', 'violet', 'cyber', 'ember', 'mint'];
  function setTheme(t) {
    if (t === 'pink') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
    [...$('swatches').children].forEach(b => b.classList.toggle('sel', b.dataset.theme === t));
    cfg.theme = t;
    saveCfg();
  }
  $('themeBtn').onclick = () => setTheme(THEMES[(THEMES.indexOf(cfg.theme) + 1) % THEMES.length]);
  $('swatches').onclick = e => {
    const b = e.target.closest('button[data-theme]');
    if (b) setTheme(b.dataset.theme);
  };

  /* ---------- settings ---------- */
  function openSettings() {
    persona.value = cfg.persona;
    model.value = cfg.model;
    temp.value = cfg.temp;
    tempVal.textContent = cfg.temp;
    keyField.value = cfg.key;
    setTheme(cfg.theme);
    settings.classList.add('open');
  }
  const closeSettings = () => settings.classList.remove('open');

  $('settingsBtn').onclick = () => {
    if (settings.classList.contains('open')) closeSettings();
    else openSettings();
  };
  temp.oninput = () => { tempVal.textContent = temp.value; };
  $('saveSet').onclick = () => {
    cfg.persona = persona.value.trim() || DEFAULTS.persona;
    cfg.model = model.value;
    cfg.temp = Number(temp.value);
    cfg.key = keyField.value.trim();
    saveCfg();
    closeSettings();
    toast('Save ho gaya');
    checkKey();
  };
  $('resetSet').onclick = () => {
    cfg = { ...DEFAULTS, theme: cfg.theme };
    saveCfg();
    openSettings();
    toast('Reset ho gaya');
  };

  /* ---------- notice ---------- */
  function checkKey() {
    const hide = !!cfg.key || cfg.model === 'local' || localStorage.getItem(NKEY) === '1';
    notice.hidden = hide;
  }
  $('noticeClose').onclick = () => {
    localStorage.setItem(NKEY, '1');
    notice.hidden = true;
  };

  /* ---------- drawer / esc ---------- */
  $('drawerBtn').onclick = () => sidebar.classList.toggle('open');
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeSettings();
      sidebar.classList.remove('open');
      if (recognizer) recognizer.stop();
      stopSpeak();
    }
  });

  /* ---------- export ---------- */
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  const datestamp = () => new Date().toISOString().slice(0, 10);

  $('exportTxt').onclick = () => {
    if (!sessions.length) { toast('Kuch export karne ko nahi'); return; }
    const out = sessions.map(s =>
      '=== ' + (s.title || 'Untitled') + ' — ' + new Date(s.createdAt).toLocaleString() + ' ===\n' +
      s.messages.map(m => (m.role === 'me' ? 'You: ' : 'Zoe: ') + (m.text || '[image]')).join('\n')
    ).join('\n\n');
    download('zoeai-' + datestamp() + '.txt', out, 'text/plain');
    toast('Export ho gaya');
  };
  $('exportJson').onclick = () => {
    if (!sessions.length) { toast('Kuch export karne ko nahi'); return; }
    download('zoeai-' + datestamp() + '.json', JSON.stringify({ cfg, sessions }, null, 2), 'application/json');
    toast('Export ho gaya');
  };
  $('newChat').onclick = newSession;

  /* ---------- stars ---------- */
  const cv = $('stars'), cx = cv.getContext('2d');
  let stars = [];
  function seedStars() {
    cv.width = innerWidth;
    cv.height = innerHeight;
    stars = Array.from({ length: Math.round(innerWidth / 9) }, () => ({
      x: Math.random() * cv.width,
      y: Math.random() * cv.height,
      r: Math.random() * 1.2 + 0.2,
      a: Math.random() * 0.7 + 0.15,
      s: Math.random() * 0.014 + 0.003
    }));
  }
  function drawStars() {
    cx.clearRect(0, 0, cv.width, cv.height);
    for (const st of stars) {
      st.a += st.s;
      const alpha = 0.25 + Math.abs(Math.sin(st.a)) * 0.6;
      cx.beginPath();
      cx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      cx.fillStyle = 'rgba(255,225,240,' + alpha.toFixed(3) + ')';
      cx.fill();
    }
    requestAnimationFrame(drawStars);
  }
  addEventListener('resize', seedStars);

  /* ---------- boot ---------- */
  loadAll();
  setTheme(cfg.theme);
  paintTts();
  checkKey();
  seedStars();
  drawStars();
  renderSessions();
  if (sessions.length) openSession(sessions[0].id);
  else renderLog();
  autoGrow();
})();
