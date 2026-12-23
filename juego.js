'use strict';
// La máquina de frutas: tres frutas iguales en línea y una pregunta de Navidad abren el regalo.
(() => {
  const FRUITS = ['🍓', '🍌', '🍇', '🍉', '🍍', '🍒'];
  const MIN_SPINS = 3;       // gana siempre entre el tercer y el quinto giro
  const MAX_SPINS = 5;
  // La primera respuesta es la correcta; en pantalla salen mezcladas.
  const QUESTIONS = [
    { q: 'Estoy pensando en un villancico. En él, unos animalitos beben y beben y vuelven a beber. ¿Cuál es?', a: ['Los peces en el río', 'Noche de paz', 'Campana sobre campana'], hint: 'Esos animalitos viven en el agua.' },
    { q: 'Estoy pensando en un villancico. En él, alguien va cantando camino a Belén, montado en su animalito. ¿Cuál es?', a: ['El burrito sabanero', 'Los peces en el río', 'Noche de paz'], hint: 'El animalito tiene orejas largas.' },
    { q: 'Estoy pensando en un villancico muy suave, perfecto para arrullar al Niño Jesús mientras todos duermen. ¿Cuál es?', a: ['Noche de paz', 'Cascabel, cascabel', 'El burrito sabanero'], hint: 'Su nombre habla de la noche y de estar tranquilos.' },
    { q: 'Estoy pensando en un villancico. En él suena una y otra vez algo que hace ¡talán, talán! ¿Cuál es?', a: ['Campana sobre campana', 'Los peces en el río', 'El tamborilero'], hint: 'Lo que suena está en la torre de la iglesia.' },
    { q: 'Estoy pensando en un villancico. Un niño no tiene regalo para llevar y toca su instrumento: ¡ropopompom! ¿Cuál es?', a: ['El tamborilero', 'Noche de paz', 'Campana sobre campana'], hint: 'El instrumento se toca con dos palitos.' },
    { q: '¿Qué día es Nochebuena?', a: ['El 24 de diciembre', 'El 31 de diciembre', 'El 6 de enero'], hint: 'Es la noche justo antes de Navidad.' },
    { q: '¿Qué día es Navidad?', a: ['El 25 de diciembre', 'El 1 de enero', 'El 7 de diciembre'], hint: 'Es el día después de Nochebuena.' },
    { q: '¿Cómo le dicen a mi esposa?', a: ['La señora Claus', 'La Reina de Corazones', 'La Bella Durmiente'], hint: 'Tiene el mismo apellido que yo.' },
    { q: '¿Cuál de estos es nombre de un elfo de Navidad?', a: ['Cascabelín', 'Drácula', 'Tiburón'], hint: 'Suena como una campanita.' },
    { q: '¿Quiénes me ayudan a hacer los juguetes?', a: ['Los elfos', 'Los piratas', 'Los dinosaurios'], hint: 'Son pequeñitos y tienen orejas puntiagudas.' },
    { q: '¿Cómo se llama mi reno de la nariz roja?', a: ['Rodolfo', 'Relámpago', 'Cometa'], hint: 'Su nombre empieza por «Ro».' },
    { q: '¿Dónde queda mi taller?', a: ['En el Polo Norte', 'En la selva', 'En la playa'], hint: 'Hace muchísimo frío y todo es blanco.' },
    { q: '¿Qué animales jalan mi trineo?', a: ['Los renos', 'Los caballos', 'Los pingüinos'], hint: 'Tienen cuernos grandes.' },
    { q: '¿Por dónde me gusta entrar a las casas?', a: ['Por la chimenea', 'Por la nevera', 'Por el garaje'], hint: 'Por ahí sale el humo.' },
    { q: '¿Qué me gusta comer cuando llego a una casa?', a: ['Galletas con leche', 'Sopa de cebolla', 'Pizza con piña'], hint: 'Son dulces y crujientes.' },
    { q: '¿Qué se pone en la punta del árbol de Navidad?', a: ['Una estrella', 'Un zapato', 'Una zanahoria'], hint: 'También brilla en el cielo.' },
    { q: '¿De qué es la nariz de un muñeco de nieve?', a: ['De zanahoria', 'De banano', 'De chocolate'], hint: 'A los conejos les encanta.' },
    { q: '¿Quién nació en Navidad?', a: ['El Niño Jesús', 'El rey Melchor', 'El Ratón Pérez'], hint: 'En el pesebre lo ponen en una cunita de paja.' },
    { q: '¿Qué dos animales acompañan al Niño Jesús en el pesebre?', a: ['La mula y el buey', 'El gato y el ratón', 'El león y el tigre'], hint: 'Los dos viven en el campo y son muy fuertes.' },
    { q: '¿Cuántos días dura la novena de aguinaldos?', a: ['9', '5', '20'], hint: 'La palabra "novena" te da la respuesta.' },
    { q: '¿Qué encienden las familias la noche del 7 de diciembre?', a: ['Velitas', 'Un ventilador', 'Un televisor'], hint: 'Tienen una llamita y son de colores.' },
    { q: '¿Cuántos Reyes Magos visitaron al Niño Jesús?', a: ['Tres', 'Siete', 'Diez'], hint: 'Son Melchor, Gaspar y…' }
  ];
  const WRONG = ['¡Casi!', '¡Uy, por poquito!', '¡Buen intento!'];
  const LOST = ['¡Uy, casi! Gira otra vez.', 'Esas frutas no se pusieron de acuerdo. ¡Otra vez!', '¡Los elfos dicen que ya casi sale!', '¡No te rindas, gira otra vez!'];

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (cls, text, onclick) => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.onclick = onclick;
    return b;
  };
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const shuffle = (list) => {
    const l = [...list];
    for (let i = l.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  };
  const read = (k) => { try { return JSON.parse(localStorage.getItem('syl.' + k)); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem('syl.' + k, JSON.stringify(v)); } catch { /* modo privado */ } };
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  let close = null;

  // id: el regalo que se juega; sin id es una partida de prueba y no se guarda nada.
  function open({ id, prize, onWin, onCheer, onPrize }) {
    close?.();
    const back = document.activeElement;
    let state = id && read('game');
    if (!state || state.id !== id) state = { id, left: MIN_SPINS + Math.floor(Math.random() * (MAX_SPINS - MIN_SPINS + 1)), q: null };
    const save = () => { if (id) write('game', state); };
    let alive = true;
    const later = (fn, ms) => setTimeout(() => { if (alive) fn(); }, ms);

    const root = el('div', 'game');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'La máquina de frutas');
    const inner = el('div', 'game-in');
    const body = el('div', 'game-body');
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    close = () => {
      alive = false;
      close = null;
      removeEventListener('keydown', onKey);
      root.remove();
      back?.focus?.();
    };
    addEventListener('keydown', onKey);
    const shut = button('game-close', 'Cerrar', () => close());
    inner.append(shut, body);
    root.append(inner);
    document.body.append(root);

    function confetti() {
      if (calm()) return;
      for (let i = 0; i < 46; i++) {
        const c = el('i', 'confetti');
        c.style.left = Math.random() * 100 + '%';
        c.style.background = pick(['#f5bf4f', '#c8332e', '#f4f8fb', '#4fa98c']);
        c.style.animationDelay = Math.random() * .8 + 's';
        c.style.setProperty('--dx', Math.random() * 120 - 60 + 'px');
        root.append(c);
        later(() => c.remove(), 4200);
      }
    }

    /* ---------- Primero: tres frutas iguales ---------- */
    function machine() {
      const box = el('div', 'machine');
      const reels = el('div', 'reels');
      reels.setAttribute('aria-hidden', 'true');
      const say = el('p', 'say', 'Consigue 3 frutas iguales en la línea para abrir tu regalo.');
      say.setAttribute('role', 'status');
      let shown = shuffle(FRUITS).slice(0, 3);
      const strips = shown.map((f) => {
        const r = el('div', 'reel');
        const s = el('div', 'strip');
        fill(s, [pick(FRUITS), f, pick(FRUITS)]);
        r.append(s);
        reels.append(r);
        return s;
      });
      function fill(strip, list) { strip.replaceChildren(...list.map((f) => el('span', '', f))); }

      const go = button('main', 'Girar', () => {
        go.disabled = true;
        say.textContent = '¡Girando!';
        state.left--;
        const win = state.left <= 0;
        let next;
        if (win) next = Array(3).fill(pick(FRUITS));
        else do { next = [pick(FRUITS), pick(FRUITS), pick(FRUITS)]; } while (next[0] === next[1] && next[1] === next[2]);
        if (win) state.q = newQuestion();
        save();
        let wait = 0;
        strips.forEach((s, i) => {
          const turns = 14 + i * 7;
          const ms = calm() ? 0 : 1300 + i * 650;
          // La fruta que ya se ve queda al final de la tira y la nueva al principio.
          const list = [pick(FRUITS), next[i], ...Array.from({ length: turns }, () => pick(FRUITS)), shown[i], pick(FRUITS)];
          fill(s, list);
          const cell = 100 / list.length;
          s.style.transition = 'none';
          s.style.transform = `translateY(${-cell * (list.length - 3)}%)`;
          s.getBoundingClientRect();
          s.style.transition = `transform ${ms}ms cubic-bezier(.2, .7, .25, 1)`;
          s.style.transform = 'translateY(0)';
          wait = Math.max(wait, ms);
        });
        shown = next;
        later(() => {
          if (!win) {
            say.textContent = pick(LOST);
            go.disabled = false;
            return;
          }
          box.classList.add('won');
          say.textContent = '¡Tres iguales! ¡Lo lograste!';
          onCheer?.();
          confetti();
          later(question, 2300);
        }, wait + 150);
      });
      box.append(reels, go);
      body.replaceChildren(el('h2', '', 'La máquina de frutas'), box, say);
      go.focus({ preventScroll: true });
    }

    /* ---------- Después: una pregunta de Navidad ---------- */
    function newQuestion() {
      let asked = read('asked') || [];
      let free = QUESTIONS.map((_, i) => i).filter((i) => !asked.includes(i));
      if (!free.length) { asked = []; free = QUESTIONS.map((_, i) => i); }
      const i = pick(free);
      if (id) write('asked', [...asked, i]);
      return i;
    }
    function question() {
      const item = QUESTIONS[state.q] || QUESTIONS[0];
      const card = el('div', 'ask');
      const hint = el('p', 'hint');
      hint.setAttribute('role', 'status');
      hint.hidden = true;
      const answers = el('div', 'answers');
      answers.append(...shuffle(item.a).map((a) => button('', a, (e) => {
        if (a === item.a[0]) return finish();
        e.currentTarget.disabled = true;
        hint.textContent = `${pick(WRONG)} Una pista: ${item.hint}`;
        hint.hidden = false;
      })));
      card.append(el('p', 'q', item.q), answers, hint);
      body.replaceChildren(el('h2', '', 'Ahora, la pregunta de Santa'), card);
      root.scrollTop = 0;
    }

    function finish() {
      onWin?.();
      onCheer?.();
      const see = button('main', prize, () => { close(); onPrize?.(); });
      body.replaceChildren(el('div', 'prize', '🎁'), el('h2', '', '¡Muy bien, ganaste!'), el('p', '', 'Tu regalo ya está abierto.'), see);
      confetti();
      see.focus({ preventScroll: true });
    }

    if (state.q == null) machine(); else question();
  }

  window.SYL_GAME = { open, close: () => close?.() };
})();
