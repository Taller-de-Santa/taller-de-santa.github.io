'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const cfg = window.SYL_CONFIG || {};
  const STICKERS = ['🎅', '❤️', '🦌', '🎁', '🍪', '😂', '🌟', '🎄', '⛄', '😍', '🤗', '👋', '🙏', '🥳'];
  const APP = 3;            // versión de la app: la base sabe así qué puede mostrarle
  const POLL_MS = 5000;
  const CHAT_POLL_MS = 2000;
  const LOCALE = navigator.language?.startsWith('es') ? navigator.language : 'es';

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem('syl.' + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('syl.' + k, JSON.stringify(v)); } catch { /* modo privado */ } }
  };

  // El código llega en el QR como #código. Se deja en la dirección para que
  // funcione también al agregar la app a la pantalla de inicio del iPhone.
  let token = location.hash.slice(1);
  if (token) store.set('token', token); else token = store.get('token', '');
  // Se recibe al escribir la palabra clave. No se guarda: se pide cada vez que se abre la app.
  let access = '';
  try { localStorage.removeItem('syl.access'); } catch { /* modo privado */ }

  let kid = store.get('name', '');   // el nombre llega de la base privada
  const setName = (n) => { if (n) { kid = n; store.set('name', n); countdown(); } };
  let version = '';
  let messages = [];
  let view = 'videos';
  let firstLoad = true;
  let pending = [];      // mensajes que van en camino
  let state = { read: 0, online: false, typing: false };
  const drawn = new Set();
  let chatSeen = store.get('chatSeen', 0);
  const opened = new Set(store.get('opened', []));

  function showClosed(title, text) {
    $('app').hidden = true;
    $('closed').hidden = false;
    $('closedTitle').textContent = title;
    $('closedText').textContent = text;
    $('gate').hidden = true;
    $('closed').classList.remove('letter', 'waiting');
  }
  function askWord() {
    if (!$('closed').hidden && !$('gate').hidden) return;
    showClosed(`¡Hola${kid && `, ${kid}`}!`, 'Debes ingresar la palabra clave que te dieron tus padres.');
    $('gate').hidden = false;
    letter(store.get('welcome', ''));
  }
  // El mensaje de bienvenida es privado: llega de la base con el código del QR.
  function letter(text) {
    if (!text || $('gate').hidden) return;
    $('closedText').textContent = text;
    $('closed').classList.add('letter');
  }

  async function rpc(name, args) {
    const r = await fetch(`${cfg.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(args)
    });
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.json();
  }

  /* ---------- Fechas ---------- */
  const dayKey = (d) => new Date(d).toDateString();
  function dayLabel(d) {
    const date = new Date(d);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (dayKey(date) === dayKey(new Date())) return 'Hoy';
    if (dayKey(date) === dayKey(yesterday)) return 'Ayer';
    return date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' });
  }
  function countdown() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const at = (y) => new Date(y, 11, 25);
    const next = today > at(now.getFullYear()) ? at(now.getFullYear() + 1) : at(now.getFullYear());
    const n = Math.round((next - today) / 864e5);
    $('countdown').textContent = n === 0 ? `¡Feliz Navidad${kid && `, ${kid}`}!`
      : n === 1 ? '¡Esta noche llega Santa!'
      : `Faltan ${n} noches para Navidad`;
  }

  /* ---------- Videos ---------- */
  const isClip = (m) => m.kind !== 'text';
  const safeLink = (u) => /^https:\/\//.test(u);

  function bow() {
    const t = document.createElement('template');
    t.innerHTML = '<svg class="bow" viewBox="0 0 100 100" aria-hidden="true"><g fill="#f5bf4f" stroke="#c98d1d" stroke-width="3" stroke-linejoin="round"><path d="M46 56 28 88l12-3 5 9 9-36zM54 56l18 32-12-3-5 9-9-36z"/><path d="M50 50C36 22 8 20 8 42s26 26 42 8zM50 50c14-28 42-30 42-8S66 68 50 50z"/><circle cx="50" cy="50" r="10"/></g></svg>';
    return t.content.firstChild;
  }
  // Algunos regalos se abren ganando en la máquina de frutas. Lo que ya vio no se vuelve a cerrar.
  const won = new Set(store.get('won', []));
  const locked = (m) => m.locked && !won.has(m.id) && !opened.has(m.id);
  function win(m) {
    won.add(m.id);
    store.set('won', [...won]);
    render();
    tellWin(m.id);
  }
  // Si no hay internet justo al ganar, se avisa en la siguiente conexión.
  const telling = new Set();
  function tellWin(id) {
    if (telling.has(id) || !access) return;
    telling.add(id);
    rpc('child_win', { p_token: access, p_id: id }).catch(() => {}).finally(() => telling.delete(id));
  }
  function touchClip(m) {
    if (!locked(m)) return openClip(m);
    window.SYL_GAME.open({ id: m.id, prize: isDoc(m) ? 'Ver mi carta' : 'Ver mi video', onWin: () => win(m), onCheer: bells, onPrize: () => openClip(m) });
  }
  function frame(m) {
    const f = el('span', 'frame');
    if (!opened.has(m.id)) {
      f.classList.add('gift');
      f.append(bow());
      if (locked(m)) f.append(el('span', 'lock', '🔒'));
    }
    else if (m.poster?.startsWith(cfg.url)) f.style.backgroundImage = `url(${JSON.stringify(m.poster)})`;
    if (!isDoc(m)) f.append(el('span', 'play'));
    else if (opened.has(m.id)) { f.classList.add('sheet'); f.append(el('span', 'lock', '📜')); }
    return f;
  }
  function clipName(m) {
    return opened.has(m.id) ? (m.body || (isDoc(m) ? 'Una carta de Santa' : 'Un video de Santa')) : locked(m) ? '¡Un regalo nuevo! Juega para abrirlo' : '¡Un regalo nuevo! Tócalo';
  }

  const isDoc = (m) => m.kind === 'doc';
  // Una carta: sus páginas llegan como imágenes y se leen hacia abajo.
  function openDoc(m) {
    $('player').classList.add('doc');
    $('player').setAttribute('aria-label', 'Carta de Santa');
    $('player').hidden = false;
    $('playerText').textContent = m.body;
    $('sheets').replaceChildren(...m.urls.map((u, i) => {
      const p = el('img');
      p.alt = `Página ${i + 1} de ${m.urls.length}`;
      p.onload = () => p.classList.add('ready');
      p.onerror = () => { if (p.isConnected) $('playerText').textContent = 'La carta se quedó atorada en la nieve. Ciérrala y tócala otra vez.'; };
      p.src = u;
      return p;
    }));
    $('sheets').scrollTop = 0;
    $('closePlayer').focus();
    render();
  }
  let playing = 0;
  async function openClip(m) {
    opened.add(m.id);
    store.set('opened', [...opened]);
    if (m.kind === 'link') {
      if (safeLink(m.urls[0] || '')) window.open(m.urls[0], '_blank', 'noopener');
      render();
      return;
    }
    if (isDoc(m)) return openDoc(m);
    const run = ++playing;
    const v = $('video');
    $('player').hidden = false;
    $('closePlayer').focus();
    try {
      if (m.urls.length === 1) {
        v.src = m.urls[0];
      } else {
        // Los videos grandes se guardan en partes y se unen aquí.
        const parts = [];
        for (let i = 0; i < m.urls.length; i++) {
          $('playerText').textContent = `El trineo está trayendo tu video… ${Math.round(i / m.urls.length * 100)} %`;
          const r = await fetch(m.urls[i]);
          if (!r.ok) throw new Error('parte ' + r.status);
          parts.push(await r.blob());
          if (run !== playing) return;
        }
        v.src = URL.createObjectURL(new Blob(parts, { type: m.mime || 'video/mp4' }));
      }
      $('playerText').textContent = m.body;
      v.play().catch(() => { /* el botón de reproducir queda visible */ });
    } catch {
      if (run === playing) $('playerText').textContent = 'El video se quedó atorado en la nieve. Ciérralo y tócalo otra vez.';
    }
    render();
  }
  function closePlayer() {
    playing++;
    const v = $('video');
    v.pause();
    if (v.src.startsWith('blob:')) URL.revokeObjectURL(v.src);
    v.removeAttribute('src');
    v.load();
    $('playerText').textContent = '';
    $('player').hidden = true;
    $('player').classList.remove('doc');
    $('player').setAttribute('aria-label', 'Video de Santa');
    $('sheets').replaceChildren();
    if (owed) jingle();
  }
  $('video').addEventListener('error', () => {
    if ($('video').getAttribute('src')) $('playerText').textContent = 'El video se quedó atorado en la nieve. Ciérralo y tócalo otra vez.';
  });

  /* ---------- Pintar ---------- */
  function render() {
    const clips = messages.filter(isClip).reverse();
    $('gallery').replaceChildren(...clips.map((m) => {
      const b = el('button', 'card');
      b.type = 'button';
      b.append(frame(m), el('span', 'title', clipName(m)), el('span', 'when', dayLabel(m.at)));
      b.onclick = () => touchClip(m);
      return b;
    }));
    $('noVideos').hidden = clips.length > 0;

    renderChat();
    badges();
  }

  const TICKS = '<svg class="ticks" viewBox="0 0 20 12" role="img"><path d="M1 6.500 5 10.500 13 1.500M8.500 10 9 10.500 18 1.500"/></svg>';
  function bubble(m) {
    const b = el('div', `msg ${m.sender === 'luchi' ? 'out' : 'in'}`);
    if (!firstLoad && !drawn.has(m.key ?? m.id)) b.classList.add('new');
    drawn.add(m.key ?? m.id).add(m.id);
    if (isClip(m)) {
      b.classList.add('has-clip');
      const c = el('button', 'clip');
      c.type = 'button';
      c.setAttribute('aria-label', clipName(m));
      c.append(frame(m));
      c.onclick = () => touchClip(m);
      b.append(c);
    }
    const text = isClip(m) ? clipName(m) : m.body;
    const emoji = /^(?:[\p{Extended_Pictographic}\u200d\ufe0f]|\s){1,12}$/u.test(text);
    if (emoji) b.classList.add('big');
    b.append(el('span', 'text', text));
    const meta = el('span', 'meta', new Date(m.at).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' }));
    if (m.sender === 'luchi') {
      if (m.id) { meta.insertAdjacentHTML('beforeend', TICKS); b.dataset.id = m.id; }
      else meta.append(el('span', 'clock', '🕓'));
    }
    b.append(meta);
    return b;
  }
  function renderChat() {
    const log = $('log');
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
    const have = new Set(messages.map((m) => m.id));
    pending = pending.filter((m) => !m.id || !have.has(m.id));
    let day = '';
    let from = '';
    const nodes = [];
    for (const m of [...messages, ...pending]) {
      if (dayKey(m.at) !== day) { day = dayKey(m.at); from = ''; nodes.push(el('div', 'day', dayLabel(m.at))); }
      const b = bubble(m);
      if (m.sender !== from) b.classList.add('first');
      from = m.sender;
      nodes.push(b);
    }
    if (!nodes.length) nodes.push(el('div', 'day', 'Escríbele a Santa. Él lee todos tus mensajes.'));
    if (state.typing) {
      const t = el('div', 'msg in first dots');
      t.setAttribute('aria-label', 'Santa está escribiendo');
      t.append(el('i'), el('i'), el('i'));
      nodes.push(t);
    }
    log.replaceChildren(...nodes);
    ticks();
    if (atEnd || firstLoad) log.scrollTop = log.scrollHeight;
  }
  function ticks() {
    document.querySelectorAll('#log [data-id]').forEach((b) => {
      const read = Number(b.dataset.id) <= state.read;
      b.classList.toggle('read', read);
      b.querySelector('.ticks').setAttribute('aria-label', read ? 'Santa lo leyó' : 'Enviado');
    });
  }
  function presence(d) {
    const typingChanged = d.typing !== state.typing;
    state = { read: d.read, online: d.online, typing: d.typing };
    $('presence').textContent = d.typing ? 'escribiendo…' : d.online ? 'en línea' : 'En el Polo Norte';
    if (typingChanged) renderChat(); else ticks();
  }

  /* ---------- Foto de Santa: llega de la base privada, no está en el código ---------- */
  function photo(src) {
    if (!/^data:image\/(webp|jpeg|png);base64,/.test(src || '')) return;
    document.querySelectorAll('.santa-photo').forEach((i) => { i.src = src; });
    store.set('photo', src);
    // Ícono de la pestaña y de la pantalla de inicio del iPhone.
    const i = new Image();
    i.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 192;
      c.getContext('2d').drawImage(i, 0, 0, 192, 192);
      const png = c.toDataURL('image/png');
      document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach((l) => { l.href = png; });
    };
    i.src = src;
  }
  // Con solo el QR se ven la foto y el mensaje de bienvenida, nada más.
  async function door() {
    const show = () => $('closed').classList.remove('waiting');
    if (!store.get('welcome', '')) $('closed').classList.add('waiting');
    const slow = setTimeout(show, 4000);
    try {
      const d = await rpc('child_door', { p_token: token });
      if (d) {
        photo(d.photo);
        setName(d.name);
        store.set('welcome', d.welcome || '');
        letter(d.welcome);
      }
    } catch { /* queda lo guardado o el mensaje general */ }
    clearTimeout(slow);
    show();
  }

  function badges() {
    if (view === 'chat' && !document.hidden && messages.length) {
      chatSeen = Math.max(chatSeen, ...messages.map((m) => Date.parse(m.at)));
      store.set('chatSeen', chatSeen);
    }
    const put = (id, n) => { $(id).hidden = !n; $(id).textContent = n; };
    put('videosBadge', messages.filter((m) => isClip(m) && !opened.has(m.id)).length);
    put('chatBadge', messages.filter((m) => m.sender === 'santa' && !isClip(m) && Date.parse(m.at) > chatSeen).length);
  }

  /* ---------- Cascabeles cuando llega algo nuevo ---------- */
  let audio;
  addEventListener('pointerdown', () => {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    audio ??= new A();
    audio.resume().then(() => { if (owed) jingle(); }).catch(() => {});
  });
  function bells() {
    if (!audio || audio.state !== 'running') return;
    [0, .16, .32, .55].forEach((t, i) => [2093, 3136, 4699].forEach((f) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      const at = audio.currentTime + t;
      o.frequency.value = f * (i % 2 ? 1.12 : 1);
      g.gain.setValueAtTime(.05, at);
      g.gain.exponentialRampToValueAtTime(.0001, at + .35);
      o.connect(g).connect(audio.destination);
      o.start(at);
      o.stop(at + .36);
    }));
  }

  // «Navidad, Navidad» con campanas: suena cada vez que Santa escribe o manda un regalo.
  // Si el celular aún no deja sonar, o hay un video abierto, queda pendiente para después.
  let owed = false;
  let ringing = 0;
  async function jingle() {
    owed = true;
    if (!audio || (!$('player').hidden && !$('player').classList.contains('doc'))) return;
    if (audio.state !== 'running') {
      try { await audio.resume(); } catch { return; }
    }
    if (!owed || audio.state !== 'running') return;
    owed = false;
    if (audio.currentTime < ringing) return;
    const t0 = audio.currentTime + .05;
    ringing = t0 + 3.4;
    const out = audio.createDynamicsCompressor();
    out.connect(audio.destination);
    const ding = (f, at, vol, long) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(.0001, at);
      g.gain.exponentialRampToValueAtTime(vol, at + .008);
      g.gain.exponentialRampToValueAtTime(.0001, at + long);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + long + .02);
    };
    const [C, D, E, G] = [1046.5, 1174.66, 1318.51, 1567.98];
    [[E, 0], [E, 1], [E, 2], [E, 4], [E, 5], [E, 6], [E, 8], [G, 9], [C, 10], [D, 11.5], [E, 12]].forEach(([f, beat]) => {
      const at = t0 + beat * .19;
      const long = beat === 12 ? 1.1 : .6;
      ding(f, at, .3, long);
      ding(f * 2, at, .12, long * .7);
      ding(f * 3.01, at, .06, long * .4);
    });
    // Cascabeles del trineo marcando el paso.
    for (let i = 0; i <= 12; i += 2) [5200, 6350, 7480].forEach((f) => ding(f, t0 + i * .19, .035, .13));
  }

  /* ---------- Avisos de Santa con la app cerrada ---------- */
  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && (!isIos || standalone);
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  let pushKey = '';
  let pushReady = false;
  const ASK = '¡Jo, jo, jo! ¿Quieres que te avise cuando te escriba?';
  const worker = () => navigator.serviceWorker.register('santa-sw.js', { scope: './' });
  function offer(text) {
    $('notifyText').textContent = text;
    $('notifyOn').hidden = false;
    $('notify').hidden = false;
  }
  async function saveSub(sub) {
    const d = await rpc('child_push_on', {
      p_token: access, p_endpoint: sub.endpoint, p_p256dh: b64(sub.getKey('p256dh')), p_auth: b64(sub.getKey('auth'))
    });
    if (d.error) throw new Error(d.error);
  }
  async function subscribe() {
    const reg = await worker();
    for (let i = 0; i < 50 && !reg.active; i++) await new Promise((r) => setTimeout(r, 100));
    const raw = atob(pushKey.replace(/-/g, '+').replace(/_/g, '/'));
    const sub = await reg.pushManager.getSubscription() || await Promise.race([
      reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) }),
      new Promise((_, no) => setTimeout(() => no(new Error('sin respuesta')), 20000))
    ]);
    await saveSub(sub);
  }
  // Se revisa una vez al entrar. Si el permiso ya está dado, se renueva sin preguntar.
  async function setupPush() {
    if (pushReady || !canPush || Notification.permission === 'denied') return;
    pushReady = true;
    worker().catch(() => {});   // también pone al día una ventana vieja que haya quedado abierta
    try {
      pushKey = await rpc('child_push_key', { p_token: access });
      if (!pushKey) return;
      if (Notification.permission === 'granted') await subscribe(); else offer(ASK);
    } catch {
      if (pushKey) offer(ASK); else pushReady = false;
    }
  }
  $('notifyOn').onclick = async () => {
    $('notifyOn').disabled = true;
    try {
      // El iPhone exige que el permiso salga justo al tocar el botón.
      const asking = Notification.requestPermission();
      $('notifyText').textContent = 'Ahora toca «Permitir».';
      const answer = await asking;
      if (answer === 'denied') { $('notify').hidden = true; return; }
      if (answer !== 'granted') return offer(ASK);
      await subscribe();
      $('notifyOn').hidden = true;
      $('notifyText').textContent = '¡Listo! Te avisaré cuando te escriba.';
      setTimeout(() => { $('notify').hidden = true; }, 6000);
    } catch {
      offer('El aviso se quedó atorado en la nieve. Toca el botón otra vez.');
    } finally {
      $('notifyOn').disabled = false;
    }
  };

  /* ---------- Conexión ---------- */
  let busy = false;
  let sending = 0;
  function lock() {
    owed = false;
    access = '';
    version = '';
    messages = [];
    pending = [];
    firstLoad = true;
    if (!$('player').hidden) closePlayer();
    window.SYL_GAME.close();
    $('gallery').replaceChildren();
    $('log').replaceChildren();
    askWord();
    door();
  }
  async function poll() {
    if (busy || sending || !access) return;
    busy = true;
    try {
      const d = await rpc('child_feed', { p_token: access, p_version: version, p_app: APP });
      if (d.error) {
        lock();
        return;
      }
      $('closed').hidden = true;
      $('app').hidden = false;
      if (d.messages) {
        photo(d.photo);
        setName(d.name);
        // También suena al entrar, si Santa escribió mientras la app estaba cerrada.
        const last = Math.max(0, ...d.messages.filter((m) => m.sender === 'santa').map((m) => Number(m.id)));
        const fresh = last > store.get('heard', 0);
        if (fresh) store.set('heard', last);
        messages = d.messages;
        version = d.version;
        render();
        if (fresh) jingle();
        firstLoad = false;
        setupPush();
      }
      presence(d);
      messages.filter((m) => m.locked && (won.has(m.id) || opened.has(m.id))).forEach((m) => tellWin(m.id));
    } catch {
      if (firstLoad) showClosed('Hay mucha nieve en el camino', 'Revisa que tengas internet. Lo intento otra vez enseguida.');
    } finally {
      busy = false;
    }
  }

  // El mensaje aparece al instante; si no se pudo enviar, vuelve a la caja de texto.
  let count = 0;
  async function send(text) {
    text = text.trim();
    if (!text) return;
    const m = { key: `p${++count}`, sender: 'luchi', kind: 'text', body: text, at: new Date().toISOString() };
    pending.push(m);
    $('sendError').hidden = true;
    renderChat();
    $('log').scrollTop = $('log').scrollHeight;
    sending++;
    try {
      const d = await rpc('child_send', { p_token: access, p_body: text });
      if (d.error) throw new Error(d.error);
      m.id = d.id;
      drawn.add(d.id);
      renderChat();
    } catch (e) {
      pending = pending.filter((x) => x !== m);
      renderChat();
      if (!box.value) { box.value = text; box.oninput(); }
      $('sendError').textContent = e.message === 'rate'
        ? 'Santa está leyendo todo lo que le mandaste. Espera un minuto.'
        : 'No se pudo enviar. Revisa el internet y vuelve a intentarlo.';
      $('sendError').hidden = false;
    } finally {
      sending--;
    }
    poll();
  }

  function show(name) {
    view = name;
    for (const v of ['videos', 'chat']) $(v).hidden = v !== name;
    document.querySelectorAll('nav button').forEach((b) =>
      b.dataset.view === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    $('app').classList.toggle('in-chat', name === 'chat');
    if (name === 'chat') $('log').scrollTop = $('log').scrollHeight;
    badges();
  }

  /* ---------- Nieve ---------- */
  function snow() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = $('snow');
    const x = c.getContext('2d');
    const fit = () => { c.width = innerWidth; c.height = innerHeight; };
    fit();
    addEventListener('resize', fit);
    const flakes = Array.from({ length: 45 }, () => ({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2.5, s: Math.random() * 6 }));
    let prev = 0;
    const step = (t) => {
      requestAnimationFrame(step);
      if (t - prev < 33 || document.hidden || !$('player').hidden) return;
      prev = t;
      x.clearRect(0, 0, c.width, c.height);
      x.fillStyle = 'rgba(244,248,251,.55)';
      for (const f of flakes) {
        f.y += f.r / 2600;
        if (f.y > 1.02) { f.y = -.02; f.x = Math.random(); }
        x.beginPath();
        x.arc(f.x * c.width + Math.sin(t / 1800 + f.s) * 14, f.y * c.height, f.r, 0, 7);
        x.fill();
      }
    };
    requestAnimationFrame(step);
  }

  /* ---------- Inicio ---------- */
  document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => show(b.dataset.view); });
  $('closePlayer').onclick = closePlayer;
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('player').hidden) closePlayer(); });
  $('stickers').append(...STICKERS.map((s) => {
    const b = el('button', '', s);
    b.type = 'button';
    b.setAttribute('aria-label', 'Enviar ' + s);
    b.onclick = () => send(s);
    return b;
  }));
  $('smile').onclick = () => {
    $('stickers').hidden = !$('stickers').hidden;
    $('smile').setAttribute('aria-expanded', String(!$('stickers').hidden));
    $('log').scrollTop = $('log').scrollHeight;
  };
  const box = $('text');
  box.oninput = () => { box.style.height = 'auto'; box.style.height = box.scrollHeight + 'px'; };
  box.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form').requestSubmit(); }
  };
  $('form').onsubmit = (e) => {
    e.preventDefault();
    const text = box.value;
    box.value = '';
    box.oninput();
    send(text);
  };
  // Que el botón de enviar no cierre el teclado.
  document.querySelector('.go').onpointerdown = (e) => e.preventDefault();

  // En el iPhone el teclado tapa la página: se ajusta la altura a lo que se ve.
  const touch = matchMedia('(pointer: coarse)').matches;
  const fitScreen = () => {
    const vv = window.visualViewport;
    if (!vv || vv.scale > 1.01) return;
    document.documentElement.style.setProperty('--screen', vv.height + 'px');
    scrollTo(0, 0);
    $('log').scrollTop = $('log').scrollHeight;
  };
  if (touch) window.visualViewport?.addEventListener('resize', fitScreen);
  box.onfocus = () => { if (touch) $('app').classList.add('typing'); };
  box.onblur = () => $('app').classList.remove('typing');
  addEventListener('hashchange', () => location.reload());

  photo(store.get('photo', ''));
  countdown();
  setInterval(countdown, 60000);
  snow();
  if (!cfg.url || !cfg.key) return showClosed('El taller se está preparando', 'Muy pronto Santa abrirá esta puerta.');
  if (!token) return showClosed('Necesitas el código mágico', 'Escanea el código que Santa mandó para ti.');
  $('gate').onsubmit = async (e) => {
    e.preventDefault();
    if ($('enter').disabled) return;
    $('enter').disabled = true;
    $('gateError').textContent = '';
    try {
      const d = await rpc('child_enter', { p_token: token, p_word: $('word').value });
      if (d.access) {
        access = d.access;
        $('word').value = '';
        $('word').blur();
        await poll();
      } else if (d.error === 'token') {
        showClosed('Este código ya no abre la puerta', 'Pide a un adulto el código nuevo del Polo Norte.');
      } else {
        $('gateError').textContent = d.error === 'wait'
          ? 'Fueron muchos intentos. Espera cinco minutos y prueba otra vez.'
          : 'Esa no es la palabra clave. Pregúntales a tus padres y prueba otra vez.';
      }
    } catch {
      $('gateError').textContent = 'No hay conexión. Revisa el internet y prueba otra vez.';
    } finally {
      $('enter').disabled = false;
    }
  };
  askWord();
  door();
  let lastPoll = 0;
  setInterval(() => {
    if (document.hidden || Date.now() - lastPoll < (view === 'chat' ? CHAT_POLL_MS : POLL_MS) - 50) return;
    lastPoll = Date.now();
    poll();
  }, 1000);
  // Si la app queda en segundo plano más de diez minutos, al volver pide la palabra otra vez.
  // Se recarga la página para que siempre quede la versión más reciente.
  const restart = () => { if (navigator.onLine) location.reload(); else lock(); };
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (access && hiddenAt && Date.now() - hiddenAt > 10 * 60000) restart(); else poll();
  });
  // Al volver con el botón "atrás", el navegador puede mostrar la app como estaba.
  addEventListener('pageshow', (e) => { if (e.persisted && access) restart(); });
})();
