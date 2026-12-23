'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const cfg = window.SYL_CONFIG || {};
  const PART = 45 * 1024 * 1024;           // El plan gratis de Supabase acepta 50 MB por archivo.
  const TEN_YEARS = 10 * 365 * 24 * 3600;
  let session = null;
  let token = '';
  let messages = [];
  let signature = '';
  let kid = 'Ella';       // el nombre llega de la base privada

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const say = (text) => { $('status').hidden = !text; $('status').textContent = text; };

  /* ---------- Sesión ---------- */
  function keep(s) {
    session = s && { access: s.access_token, refresh: s.refresh_token, until: Date.now() + s.expires_in * 1000 };
    if (session) localStorage.setItem('syl.admin', JSON.stringify(session));
    else localStorage.removeItem('syl.admin');
  }
  async function auth(grant, body) {
    const r = await fetch(`${cfg.url}/auth/v1/token?grant_type=${grant}`, {
      method: 'POST',
      headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!r.ok) throw Object.assign(new Error('auth'), { status: r.status });
    keep(await r.json());
  }
  let refreshing = null;
  async function access() {
    if (session.until - Date.now() < 60000) {
      refreshing ??= auth('refresh_token', { refresh_token: session.refresh }).finally(() => { refreshing = null; });
      try {
        await refreshing;
      } catch (e) {
        if (e.status >= 400 && e.status < 500) { keep(null); showLogin(); }
        throw e;
      }
    }
    return session.access;
  }
  async function api(path, { method = 'GET', body, headers = {} } = {}) {
    const r = await fetch(cfg.url + path, {
      method,
      headers: { apikey: cfg.key, Authorization: `Bearer ${await access()}`, 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status} ${await r.text()}`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  }

  /* ---------- Videos ---------- */
  async function upload(path, blob, type, onProgress) {
    const bearer = await access();
    return new Promise((ok, fail) => {
      const x = new XMLHttpRequest();
      x.open('POST', `${cfg.url}/storage/v1/object/videos/${path}`);
      x.setRequestHeader('apikey', cfg.key);
      x.setRequestHeader('Authorization', `Bearer ${bearer}`);
      x.setRequestHeader('Content-Type', type);
      x.setRequestHeader('cache-control', 'max-age=31536000');
      x.upload.onprogress = (e) => onProgress?.(e.loaded);
      x.onload = () => (x.status < 300 ? ok() : fail(new Error(`subida: ${x.status} ${x.responseText}`)));
      x.onerror = () => fail(new Error('subida: sin conexión'));
      x.send(blob);
    });
  }
  async function sign(path) {
    const d = await api(`/storage/v1/object/sign/videos/${path}`, { method: 'POST', body: { expiresIn: TEN_YEARS } });
    return `${cfg.url}/storage/v1${d.signedURL}`;
  }
  const removeFiles = (paths) =>
    paths.length ? api('/storage/v1/object/videos', { method: 'DELETE', body: { prefixes: paths } }) : null;

  // Portada: un cuadro del video. Si el navegador no puede leerlo, se sigue sin portada.
  function poster(file) {
    return new Promise((done) => {
      const v = document.createElement('video');
      const url = URL.createObjectURL(file);
      const end = (b) => { clearTimeout(timer); URL.revokeObjectURL(url); done(b); };
      const timer = setTimeout(() => end(null), 8000);
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.onerror = () => end(null);
      v.onloadeddata = () => { v.currentTime = Math.min(3, (v.duration || 0) / 3); };
      v.onseeked = () => {
        const c = document.createElement('canvas');
        c.width = 640;
        c.height = Math.round(640 * v.videoHeight / v.videoWidth) || 360;
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(end, 'image/jpeg', .75);
      };
      v.src = url;
    });
  }

  async function sendVideo(file, row) {
    const id = crypto.randomUUID();
    const type = file.type || 'video/mp4';
    const count = Math.ceil(file.size / PART);
    const done = [];
    $('progress').hidden = false;
    try {
      say('Preparando el video…');
      const image = await poster(file);
      if (image) {
        await upload(`${id}/portada.jpg`, image, 'image/jpeg');
        done.push(`${id}/portada.jpg`);
        row.poster = await sign(`${id}/portada.jpg`);
      }
      say('Subiendo el video. No cierres esta página.');
      row.urls = [];
      for (let i = 0; i < count; i++) {
        const path = `${id}/${i}`;
        // slice() no copia el archivo en memoria, y sirve también con una sola parte.
        await upload(path, file.slice(i * PART, (i + 1) * PART, type), type, (n) => {
          const pct = Math.min(99, Math.round((i * PART + n) / file.size * 100));
          $('progress').value = pct;
          say(`Subiendo el video: ${pct} %. No cierres esta página.`);
        });
        done.push(path);
        row.urls.push(await sign(path));
      }
      await insert({ ...row, kind: 'video', mime: type, paths: done });
    } catch (e) {
      try { await removeFiles(done); } catch { /* quedan sin usar; no se ven en la app */ }
      throw e;
    } finally {
      $('progress').hidden = true;
      $('progress').value = 0;
    }
  }

  /* ---------- PDF ---------- */
  // Cada página se convierte aquí en imagen y solo se suben las imágenes: así se ve igual en
  // cualquier teléfono y no viajan el nombre del archivo ni los datos que el PDF lleva por dentro.
  const MAX_PAGES = 40;
  const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  const picked = () => $('file').files[0] || $('pdf').files[0];
  let pdfjs = null;
  let pdfDoc = null;      // el PDF elegido, ya abierto
  async function readPdf(file) {
    if (!pdfjs) {
      const lib = await import('./assets/pdfjs/pdf.min.mjs');
      lib.GlobalWorkerOptions.workerSrc = new URL('assets/pdfjs/pdf.worker.min.mjs', location.href).href;
      pdfjs = lib;
    }
    return pdfjs.getDocument({
      data: await file.arrayBuffer(),
      standardFontDataUrl: new URL('assets/pdfjs/fonts/', location.href).href,
      isEvalSupported: false
    }).promise;
  }
  async function pageImage(doc, n, width, quality) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(width / base.width, Math.sqrt(5e6 / (base.width * base.height))) });
    const c = document.createElement('canvas');
    c.width = Math.round(viewport.width);
    c.height = Math.round(viewport.height);
    await page.render({ canvasContext: c.getContext('2d'), viewport, background: '#fff' }).promise;
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', quality));
    c.width = c.height = 0;      // el iPhone tiene poca memoria para dibujar
    page.cleanup();
    if (!blob) throw new Error('página sin imagen');
    return blob;
  }
  async function sendPdf(doc, row) {
    const id = crypto.randomUUID();
    const done = [];
    const put = async (name, blob) => {
      await upload(`${id}/${name}.jpg`, blob, 'image/jpeg');
      done.push(`${id}/${name}.jpg`);
      return sign(`${id}/${name}.jpg`);
    };
    $('progress').hidden = false;
    try {
      say('Preparando el PDF…');
      row.poster = await put('portada', await pageImage(doc, 1, 640, .75));
      row.urls = [];
      for (let n = 1; n <= doc.numPages; n++) {
        say(`Subiendo la página ${n} de ${doc.numPages}. No cierres esta página.`);
        row.urls.push(await put(n, await pageImage(doc, n, 1600, .85)));
        $('progress').value = Math.round(n / doc.numPages * 100);
      }
      await insert({ ...row, kind: 'doc', mime: 'image/jpeg', paths: done });
    } catch (e) {
      try { await removeFiles(done); } catch { /* quedan sin usar; no se ven en la app */ }
      throw e;
    } finally {
      $('progress').hidden = true;
      $('progress').value = 0;
    }
  }
  const insert = (row) =>
    api('/rest/v1/messages', { method: 'POST', body: { sender: 'santa', ...row }, headers: { Prefer: 'return=minimal' } });

  $('compose').onsubmit = async (e) => {
    e.preventDefault();
    const file = picked();
    const link = $('link').value.trim();
    const row = { body: [file ? $('title').value.trim() : '', $('body').value.trim()].filter(Boolean).join('\n') };
    if (!file && !link && !row.body) return say('Escribe un mensaje o agrega un video o un PDF.');
    if (file && link) return say('Elige una sola cosa: el archivo o el enlace.');
    if (link && !link.startsWith('https://')) return say('El enlace debe empezar con https://');
    if (file && !file.size) return say('Ese archivo está vacío. Elige otro.');
    if (file && isPdf(file) && !pdfDoc) return say('El PDF todavía no está listo. Espera un momento o elige otro.');
    if (file || link) row.game = $('game').checked;
    if ($('when').value) {
      const at = new Date($('when').value);
      if (at < new Date()) return say('La hora de entrega ya pasó. Elige otra.');
      row.publish_at = at.toISOString();
    }
    $('sendBtn').disabled = $('sendVideo').disabled = $('clearFile').disabled = $('file').disabled = $('pdf').disabled = true;
    try {
      if (file && isPdf(file)) await sendPdf(pdfDoc, row);
      else if (file) await sendVideo(file, row);
      else if (link) await insert({ ...row, kind: 'link', urls: [link] });
      else await insert(row);
      $('compose').reset();
      typedAt = 0;
      grow();
      fileLabel();
      say(row.publish_at ? `Programado. ${kid} lo verá a esa hora.` : `Enviado. ${kid} ya puede verlo.`);
      await load();
    } catch (err) {
      console.error(err);
      const code = /: (\d{3})/.exec(err.message)?.[1];
      say(`No se pudo enviar${code ? ` (error ${code})` : ''}. Revisa tu conexión y vuelve a tocar Enviar.`);
    } finally {
      $('sendBtn').disabled = $('sendVideo').disabled = $('clearFile').disabled = $('file').disabled = $('pdf').disabled = false;
    }
  };
  let previewUrl = '';
  function fileLabel() {
    const f = picked();
    const pdf = !!f && isPdf(f);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = f && !pdf ? URL.createObjectURL(f) : '';
    if (previewUrl) $('preview').src = previewUrl; else $('preview').removeAttribute('src');
    $('preview').hidden = pdf;
    $('sheet').hidden = true;
    $('titleLabel').textContent = pdf ? 'Título del PDF (opcional)' : 'Título del video (opcional)';
    $('title').placeholder = pdf ? 'Una carta para ti' : 'Un saludo desde mi taller';
    $('fileName').textContent = !f ? '' : pdf ? 'Abriendo el PDF…' : `${f.name} (${Math.max(1, Math.round(f.size / 1048576))} MB)`;
    $('picked').hidden = !f;
    $('pick').hidden = $('pickPdf').hidden = !!f;
    $('game').checked = true;
    pdfDoc?.destroy();
    pdfDoc = null;
    if (f) { say(''); $('picked').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    if (pdf) openPdf(f);
  }
  async function openPdf(f) {
    let doc;
    try {
      doc = await readPdf(f);
      const first = doc.numPages > MAX_PAGES ? null : await pageImage(doc, 1, 640, .75);
      if (picked() !== f) return doc.destroy();
      if (!first) {
        doc.destroy();
        $('fileName').textContent = `Ese PDF tiene ${doc.numPages} páginas y el máximo es ${MAX_PAGES}. Elige uno más corto.`;
        return;
      }
      pdfDoc = doc;
      previewUrl = URL.createObjectURL(first);
      $('sheet').src = previewUrl;
      $('sheet').hidden = false;
      $('fileName').textContent = `${f.name} (${doc.numPages} ${doc.numPages === 1 ? 'página' : 'páginas'})`;
    } catch (e) {
      console.error(e);
      doc?.destroy();
      if (picked() !== f) return;
      $('fileName').textContent = e.name === 'PasswordException'
        ? 'Ese PDF tiene contraseña. Quítasela o elige otro.'
        : 'No se pudo abrir ese PDF. Prueba otra vez o elige otro.';
    }
  }
  $('tryGame').onclick = () => window.SYL_GAME.open({ prize: 'Terminar la prueba' });
  $('file').onchange = () => { $('pdf').value = ''; fileLabel(); };
  $('pdf').onchange = () => { $('file').value = ''; fileLabel(); };
  $('clearFile').onclick = () => { $('file').value = $('pdf').value = ''; fileLabel(); };

  /* ---------- Conversación ---------- */
  // Primer toque pregunta, segundo toque confirma.
  function confirmTwice(btn, label, ask, run) {
    let timer;
    btn.textContent = label;
    btn.onclick = async () => {
      if (!timer) {
        btn.textContent = ask;
        timer = setTimeout(() => { timer = null; btn.textContent = label; }, 4000);
        return;
      }
      clearTimeout(timer);
      timer = null;
      btn.disabled = true;
      try { await run(); } catch (e) { console.error(e); say('No se pudo completar. Intenta otra vez.'); }
      btn.disabled = false;
      btn.textContent = label;
    };
  }
  async function removeMessage(m) {
    await api(`/rest/v1/messages?id=eq.${m.id}`, { method: 'DELETE' });
    try { await removeFiles(m.paths); } catch (e) { console.error(e); }
    await load();
  }
  const LOCALE = navigator.language?.startsWith('es') ? navigator.language : 'es';
  confirmTwice($('wipe'), 'Borrar todo el chat, los videos y los PDF', '¿Seguro? No se puede deshacer. Borrar todo', async () => {
    if ($('sendBtn').disabled) return say('Espera a que termine el envío.');
    await api('/rest/v1/messages?id=gt.0', { method: 'DELETE' });
    await sweep(0);
    await load();
    say('El chat quedó vacío.');
  });
  // Borra los archivos de videos que ya no están en el chat.
  async function sweep(minAge) {
    const list = (prefix) => api('/storage/v1/object/list/videos', { method: 'POST', body: { prefix, limit: 1000 } });
    const [folders, rows] = await Promise.all([list(''), api('/rest/v1/messages?select=paths&kind=in.(video,doc)')]);
    const used = new Set(rows.flatMap((m) => m.paths.map((p) => p.split('/')[0])));
    for (const f of folders.filter((x) => !used.has(x.name))) {
      const files = await list(f.name);
      if (files.length && files.every((x) => Date.now() - new Date(x.created_at) >= minAge)) {
        await removeFiles(files.map((x) => `${f.name}/${x.name}`));
      }
    }
  }
  const stamp = (d) => new Date(d).toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  const drawn = new Set();
  function render() {
    const log = $('log');
    const atEnd = !drawn.size || log.scrollHeight - log.scrollTop - log.clientHeight < 120;
    const now = new Date();
    let day = '';
    let from = '';
    const nodes = [];
    for (const m of messages) {
      const at = new Date(m.publish_at);
      if (at.toDateString() !== day) {
        day = at.toDateString();
        from = '';
        nodes.push(el('div', 'day', day === now.toDateString() ? 'Hoy' : at.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' })));
      }
      const later = at > now;
      const b = el('div', `msg ${m.sender === 'santa' ? 'out' : 'in'}${later ? ' later' : ''}`);
      if (m.sender !== from) b.classList.add('first');
      from = m.sender;
      if (drawn.size && !drawn.has(m.id)) b.classList.add('new');
      if (m.poster) { const i = el('img', 'poster'); i.src = m.poster; i.alt = ''; b.append(i); }
      if (m.kind !== 'text') b.append(el('span', 'kind', (m.kind === 'video' ? 'Video' : m.kind === 'doc' ? `PDF, ${m.urls.length} ${m.urls.length === 1 ? 'página' : 'páginas'}` : 'Enlace de video')
        + (!m.game ? '' : m.won_at ? `. Ganó el juego: ${stamp(m.won_at)}` : '. Aún no gana el juego')));
      if (m.body) b.append(el('span', 'text', m.body));
      const meta = el('span', 'meta');
      const del = el('button');
      del.type = 'button';
      confirmTwice(del, 'Borrar', '¿Seguro? Borrar', () => removeMessage(m));
      const hour = at.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' });
      if (m.game && !m.won_at) {
        const free = el('button');
        free.type = 'button';
        confirmTwice(free, 'Quitar juego', '¿Seguro? Quitar', async () => {
          await api('/rest/v1/rpc/santa_unlock', { method: 'POST', body: { p_id: m.id } });
          await load();
        });
        meta.append(free);
      }
      meta.append(del, el('span', '', later ? `Se entrega: ${hour}` : hour));
      b.append(meta);
      nodes.push(b);
    }
    messages.forEach((m) => drawn.add(m.id));
    if (!messages.length) nodes.push(el('p', 'none', 'Todavía no hay mensajes. Escribe el primero como Santa.'));
    log.replaceChildren(...nodes);
    if (atEnd) log.scrollTop = log.scrollHeight;
  }

  /* ---------- "En línea", "escribiendo…" y leído ---------- */
  let typedAt = 0;
  let pinged = 0;
  function ping() {
    if (document.hidden || !session) return;
    pinged = Date.now();
    const read = Math.max(0, ...messages.filter((m) => m.sender === 'luchi').map((m) => m.id));
    api('/rest/v1/rpc/santa_ping', { method: 'POST', body: { p_read: read, p_typing: Date.now() - typedAt < 4000 } }).catch(console.error);
  }
  function grow() { const t = $('body'); t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
  $('body').oninput = () => {
    grow();
    typedAt = $('body').value.trim() ? Date.now() : 0;
    if (Date.now() - pinged > 2500) ping();
  };
  $('body').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) {
      e.preventDefault();
      if (!$('sendBtn').disabled) $('compose').requestSubmit();
    }
  };
  function unread() {
    const luchi = messages.filter((m) => m.sender === 'luchi').map((m) => m.id);
    const seen = Number(localStorage.getItem('syl.adminSeen') || 0);
    const n = luchi.filter((id) => id > seen).length;
    if (!document.hidden && luchi.length) localStorage.setItem('syl.adminSeen', Math.max(...luchi));
    document.title = document.hidden && n ? `(${n}) Taller` : 'Taller';
  }
  async function load() {
    const [channel, list] = await Promise.all([
      api('/rest/v1/channel?select=token,child_seen_at,photo,name'),
      api('/rest/v1/messages?select=*&order=publish_at.desc,id.desc&limit=500')
    ]);
    if (!channel.length) throw Object.assign(new Error('sin permiso'), { denied: true });
    const seen = channel[0].child_seen_at;
    $('seen').textContent = !seen ? 'Todavía no ha entrado'
      : Date.now() - new Date(seen) < 120000 ? 'En la app ahora'
      : `Últ. vez: ${stamp(seen)}`;
    if (channel[0].token !== token) { token = channel[0].token; drawQr(); }
    if (channel[0].name && channel[0].name !== kid) {
      kid = channel[0].name;
      document.querySelectorAll('.kid').forEach((n) => { n.textContent = kid; });
      $('initial').textContent = kid[0];
    }
    if (channel[0].photo) document.querySelectorAll('.santa-photo').forEach((i) => { i.src = channel[0].photo; });
    messages = list.reverse();
    const next = messages.map((m) => m.id + (new Date(m.publish_at) > new Date() ? 'p' : '') + (m.game ? (m.won_at ? 'w' : 'g') : '')).join();
    if (next !== signature || !messages.length) { signature = next; render(); }
    unread();
    ping();
  }

  /* ---------- Avisos en este dispositivo ---------- */
  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const rpc = (name, body = {}) => api(`/rest/v1/rpc/${name}`, { method: 'POST', body });
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const worker = () => navigator.serviceWorker.register('aviso-sw.js', { scope: './taller.html' });
  let pushKey = null;

  function alerts(state, text) {
    $('alertText').textContent = text;
    $('alertOn').hidden = state !== 'off';
    $('alertTest').hidden = $('alertOff').hidden = state !== 'on';
    // Mientras falte activarlos, en el teléfono quedan arriba del chat.
    document.querySelector('.alerts').classList.toggle('todo', state === 'off');
  }
  const saveSub = (sub) => rpc('push_subscribe', {
    p_endpoint: sub.endpoint, p_p256dh: b64(sub.getKey('p256dh')), p_auth: b64(sub.getKey('auth'))
  });
  // Dice si el celular de ella ya recibe los avisos de Santa.
  async function kidAlerts() {
    const n = await rpc('santa_push_count');
    $('kidAlerts').textContent = n ? `Celular de ${kid}: avisos de Santa activados.`
      : `Celular de ${kid}: avisos de Santa sin activar. Se activan allá, en la pestaña Videos, con el botón "Sí, avísame".`;
  }
  async function setupAlerts() {
    if (isIos && !standalone) {
      return alerts('none', 'Para recibir avisos en el iPhone, abre este panel en Safari, toca Compartir y luego "Agregar a inicio". Después ábrelo desde ese ícono y activa los avisos aquí.');
    }
    if (!canPush) return alerts('none', 'Este navegador no permite avisos.');
    if (Notification.permission === 'denied') {
      return alerts('none', 'Los avisos están bloqueados. Actívalos en los ajustes de notificaciones de este dispositivo y vuelve a abrir el panel.');
    }
    // La llave se pide antes: el iPhone exige que el permiso salga justo al tocar el botón.
    pushKey = await rpc('push_key');
    const reg = await worker();
    const sub = await reg.pushManager.getSubscription();
    if (sub && Notification.permission === 'granted') {
      await saveSub(sub);
      return alerts('on', 'Activados en este dispositivo.');
    }
    alerts('off', 'Recibe un aviso discreto en este dispositivo, sin nombres ni el texto del mensaje.');
  }
  async function testAlert() {
    try {
      await rpc('push_test');
      $('alertText').textContent = 'Activados. Te enviamos un aviso de prueba: bloquea la pantalla, debe llegar en unos segundos.';
    } catch (e) {
      console.error(e);
      $('alertText').textContent = 'No se pudo enviar la prueba. Intenta otra vez.';
    }
  }
  $('alertOn').onclick = async () => {
    $('alertOn').disabled = true;
    $('alertText').textContent = 'Activando… Si el teléfono pregunta, toca "Permitir".';
    try {
      const answer = await Notification.requestPermission();
      if (answer === 'denied') return await setupAlerts();
      if (answer !== 'granted') return alerts('off', 'Falta el permiso. Toca el botón otra vez y elige "Permitir".');
      const reg = await worker();
      for (let i = 0; i < 50 && !reg.active; i++) await new Promise((r) => setTimeout(r, 100));
      const raw = atob(pushKey.replace(/-/g, '+').replace(/_/g, '/'));
      const sub = await Promise.race([
        reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0))
        }),
        new Promise((_, no) => setTimeout(() => no(new Error('El teléfono no respondió')), 20000))
      ]);
      await saveSub(sub);
      alerts('on', 'Activados en este dispositivo.');
      await testAlert();
    } catch (e) {
      console.error(e);
      alerts('off', `No se pudieron activar. Intenta otra vez. Detalle: ${e.name || 'Error'}: ${e.message || e}`);
    } finally {
      $('alertOn').disabled = false;
    }
  };
  $('alertTest').onclick = testAlert;
  $('alertOff').onclick = async () => {
    try {
      const sub = await (await worker()).pushManager.getSubscription();
      if (sub) { await rpc('push_unsubscribe', { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
      await setupAlerts();
    } catch (e) {
      console.error(e);
      $('alertText').textContent = 'No se pudieron desactivar. Intenta otra vez.';
    }
  };

  /* ---------- Código QR ---------- */
  const childLink = () => `${new URL('./', location.href.split(/[?#]/)[0]).href}#${token}`;
  function drawQr() {
    const q = qrcode(0, 'M');
    q.addData(childLink());
    q.make();
    const c = $('qr');
    const x = c.getContext('2d');
    const n = q.getModuleCount() + 8;
    const s = Math.floor(720 / n);
    c.width = c.height = s * n;
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#000';
    for (let r = 0; r < n - 8; r++) for (let k = 0; k < n - 8; k++) if (q.isDark(r, k)) x.fillRect((k + 4) * s, (r + 4) * s, s, s);
  }
  $('print').onclick = () => print();
  $('saveQr').onclick = () => {
    const a = el('a');
    a.href = $('qr').toDataURL('image/png');
    a.download = 'codigo-santa-y-luchi.png';
    a.click();
  };
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(childLink()); $('copy').textContent = 'Copiado'; }
    catch { $('copy').textContent = 'No se pudo copiar'; }
    setTimeout(() => { $('copy').textContent = 'Copiar enlace'; }, 2000);
  };
  confirmTwice($('rotate'), 'Crear un código nuevo', '¿Seguro? El código anterior dejará de abrir', async () => {
    await api('/rest/v1/rpc/rotate_token', { method: 'POST', body: {} });
    await load();
  });

  /* ---------- Inicio ---------- */
  function showLogin(error) {
    $('desk').hidden = true;
    $('login').hidden = false;
    $('loginError').hidden = !error;
    $('loginError').textContent = error || '';
  }
  async function enter() {
    try {
      await load();
      $('login').hidden = true;
      $('desk').hidden = false;
      $('log').scrollTop = $('log').scrollHeight;
      setupAlerts().catch((e) => { console.error(e); alerts('none', 'No se pudieron revisar los avisos. Recarga la página.'); });
      kidAlerts().catch(console.error);
      sweep(20 * 60000).catch(console.error);   // no toca una subida en curso
    } catch (e) {
      console.error(e);
      if (e.denied) { keep(null); showLogin('Esta cuenta no tiene permiso para entrar al taller.'); }
      else showLogin(session ? 'No se pudo conectar. Revisa tu internet y recarga la página.' : '');
    }
  }
  $('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await auth('password', { email: $('email').value.trim(), password: $('password').value });
      $('password').value = '';
      await enter();
    } catch (err) {
      showLogin(err.status === 400 ? 'El correo o la contraseña no coinciden.' : 'No se pudo conectar. Intenta otra vez.');
    }
  };
  $('logout').onclick = () => { keep(null); location.reload(); };
  const tick = () => { if (session && !$('desk').hidden) load().catch(console.error); };
  setInterval(tick, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

  if (!cfg.url || !cfg.key) { $('notReady').hidden = false; return; }
  try { session = JSON.parse(localStorage.getItem('syl.admin')); } catch { session = null; }
  if (session) enter(); else showLogin();
})();
