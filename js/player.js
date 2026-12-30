// Handy-Ansicht: beitreten (mit Selfie), antworten, buzzern, Joker setzen – oder Spielleiter.
import { createClient } from './net.js';
import { $, esc, squareImage, OPTION_LETTERS } from './ui.js';
import { renderGm } from './gm.js';
import { JOKERS } from './model.js';

const app = $('#app');
const params = new URLSearchParams(location.search);
let code = (params.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const isTest = params.has('test'); // Test-Tabs am Laptop bekommen eine eigene Identität
const baseStore = isTest ? sessionStorage : localStorage;
const ns = isTest ? '-t' + params.get('test') : '';
const store = {
  getItem: k => baseStore.getItem(k + ns),
  setItem: (k, v) => { try { baseStore.setItem(k + ns, v); } catch (e) { /* Speicher voll */ } },
  removeItem: k => baseStore.removeItem(k + ns),
};

let client = null;
let view = null;
let status = 'connecting';
let sentFor = null;     // Frage-ID, für die bereits geantwortet wurde
let buzzedFor = null;   // Frage-ID, für die gebuzzert wurde
let qDeadline = 0;
let raf = null;
let lastQ = null;
let lastKey = null;
let order = { qid: null, seq: [] }; // Reihenfolge-Frage: getippte Reihenfolge
let choice = { qid: null, v: null };  // MC/WF/Höher-Tiefer: angetippt, aber noch nicht bestätigt
let armedDouble = false;
let armedJoker = null;  // Klauen/Sperren/Frage doppelt: angetippt, aber noch nicht bestätigt
let isGm = false;
let pendingPhoto = null;

function pidKey() { return 'qa-pid-' + code; }
const roleKey = () => 'qa-role-' + code;
const gmPidKey = () => 'qa-gmpid-' + code;
const gmPwKey = () => 'qa-gmpw-' + code;

function start() {
  if (!code) return renderCodeForm();
  const role = store.getItem(roleKey());
  if (role === 'gm') {
    const pw = store.getItem(gmPwKey());
    return pw ? connectGm(pw) : renderGmLogin();
  }
  const pid = store.getItem(pidKey());
  const name = store.getItem('qa-name');
  if (pid && name) return connect(pid);
  renderRoleChoice();
}

// Bildschirm während des Spiels anlassen (wo der Browser das unterstützt)
let wakeLock = null;
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible' && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { /* nicht unterstützt oder abgelehnt */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && client) keepAwake(); });

// ---------------------------------------------------------------- Einstieg

function page(top, main, cls = '') {
  return `<div class="phone ${cls}"><div class="phone-top">${top}</div><div class="phone-main">${main}</div><div id="conn"></div></div>`;
}

const brand = () => `<span class="p-brand">Quiz<b>arena</b></span><span class="muted">Code ${esc(code)}</span>`;

function renderCodeForm() {
  app.innerHTML = page('<span class="p-brand">Quiz<b>arena</b></span>', `
    <div class="big-icon">🎮</div><h1>Beitreten</h1>
    <input type="text" id="code" class="p-input" maxlength="6" placeholder="CODE" autocapitalize="characters" autocomplete="off">
    <button class="btn primary big" id="go">Weiter</button>`);
  const go = () => {
    const c = $('#code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length < 4) return;
    location.search = '?r=' + c;
  };
  $('#go').onclick = go;
  $('#code').onkeydown = e => { if (e.key === 'Enter') go(); };
}

function renderRoleChoice() {
  app.innerHTML = page(brand(), `
    <div class="big-icon">🎮</div><h1>Willkommen!</h1>
    <p class="muted">Wie bist du heute dabei?</p>
    <button class="role-card" id="as-player"><span class="rc-i">🙋</span><span><b>Mitspielen</b><small>Fragen beantworten, buzzern, Joker setzen</small></span></button>
    <button class="role-card ghost" id="as-gm"><span class="rc-i">🎙</span><span><b>Spielleiter</b><small>Mit Passwort – sieht die Lösungen</small></span></button>`);
  $('#as-player').onclick = () => { store.setItem(roleKey(), 'player'); renderJoin(); };
  $('#as-gm').onclick = () => renderGmLogin();
}

function renderJoin() {
  const old = store.getItem('qa-name') || '';
  pendingPhoto = store.getItem('qa-photo') || null;
  app.innerHTML = page(brand(), `
    <h1>Wer bist du?</h1>
    <label class="selfie" id="selfie-l">
      <span class="selfie-img" id="selfie-img">${pendingPhoto ? `<img src="${pendingPhoto}" alt="">` : '<span>📸</span>'}</span>
      <span class="selfie-t">${pendingPhoto ? 'Foto ändern' : 'Selfie aufnehmen (freiwillig)'}</span>
      <input type="file" accept="image/*" capture="user" id="selfie" hidden>
    </label>
    <input type="text" id="name" class="p-input" maxlength="24" placeholder="Dein Name" value="${esc(old)}" autocomplete="nickname">
    <button class="btn primary big" id="go">Mitspielen</button>
    <button class="btn ghost small" id="back">Zurück</button>`);
  $('#selfie').onchange = async e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      pendingPhoto = await squareImage(f, 220);
      $('#selfie-img').innerHTML = `<img src="${pendingPhoto}" alt="">`;
      $('#selfie-l .selfie-t').textContent = 'Foto ändern';
    } catch (err) { /* Bild nicht lesbar – ohne Foto weiter */ }
  };
  const go = () => {
    const name = $('#name').value.trim();
    if (!name) { $('#name').focus(); $('#name').classList.add('err'); return; }
    store.setItem('qa-name', name);
    if (pendingPhoto) store.setItem('qa-photo', pendingPhoto);
    store.setItem(roleKey(), 'player');
    const pid = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    store.setItem(pidKey(), pid);
    app.innerHTML = page('', '<div class="big-icon">⏳</div><h1>Verbinde …</h1>');
    connect(pid);
  };
  $('#go').onclick = go;
  $('#name').onkeydown = e => { if (e.key === 'Enter') go(); };
  $('#back').onclick = () => { store.removeItem(roleKey()); renderRoleChoice(); };
}

function renderGmLogin(error = '') {
  app.innerHTML = page(brand(), `
    <div class="big-icon">🎙</div><h1>Spielleiter</h1>
    <p class="muted">Hier siehst du die Lösungen. Bitte Passwort eingeben.</p>
    ${error ? `<div class="conn-banner">${esc(error)}</div>` : ''}
    <input type="password" id="pw" class="p-input" placeholder="Passwort" inputmode="numeric" autocomplete="off">
    <button class="btn primary big" id="go">Anmelden</button>
    <button class="btn ghost small" id="back">Zurück</button>`);
  const go = () => {
    const pw = $('#pw').value.trim();
    if (!pw) return;
    store.setItem(roleKey(), 'gm');
    store.setItem(gmPwKey(), pw);
    app.innerHTML = page('', '<div class="big-icon">⏳</div><h1>Verbinde …</h1>');
    connectGm(pw);
  };
  $('#go').onclick = go;
  $('#pw').onkeydown = e => { if (e.key === 'Enter') go(); };
  $('#back').onclick = () => { store.removeItem(roleKey()); renderRoleChoice(); };
  $('#pw').focus();
}

function gmLogout() {
  if (client && client.stop) client.stop();
  client = null; view = null; isGm = false;
  store.removeItem(roleKey()); store.removeItem(gmPwKey());
  renderRoleChoice();
}

function connectGm(pw) {
  isGm = true;
  document.body.classList.add('gm-body');
  let pid = store.getItem(gmPidKey());
  if (!pid) { pid = 'g' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); store.setItem(gmPidKey(), pid); }
  keepAwake();
  app.addEventListener('gm-logout', gmLogout);
  client = createClient(code, pid, {
    helloData: () => ({ role: 'gm', pw }),
    onStatus: st => { status = st; if (!view) renderStatus(); else { const c = $('#gm-conn'); if (c) c.innerHTML = connBanner(); } },
    onMessage: msg => {
      if (msg.t === 'gm') {
        view = msg.v;
        renderGm(app, msg.v, m => client && client.send(m));
        app.insertAdjacentHTML('beforeend', `<div id="gm-conn">${connBanner()}</div>`);
      }
      if (msg.t === 'gmDenied') {
        if (client) client.stop();
        client = null; view = null;
        store.removeItem(gmPwKey());
        renderGmLogin('Falsches Passwort.');
      }
    },
  });
}

function connBanner() {
  const msg = { connecting: 'Verbinde mit dem Spiel …', offline: 'Verbindung unterbrochen – verbinde neu …', 'no-host': 'Spiel nicht gefunden. Läuft der Spielleiter-Bildschirm?' }[status];
  return msg && status !== 'online' ? `<div class="conn-banner">${msg}</div>` : '';
}

function connect(pid) {
  keepAwake();
  renderStatus();
  client = createClient(code, pid, {
    helloData: () => ({ name: store.getItem('qa-name') || '', photo: store.getItem('qa-photo') || null }),
    onStatus: st => { status = st; renderStatus(); },
    onMessage: msg => {
      if (msg.t === 'view') { onView(msg.v); }
      if (msg.t === 'kicked') {
        store.removeItem(pidKey());
        app.innerHTML = page('', `<div class="big-icon">🚪</div><h1>Du wurdest entfernt</h1><p class="muted">Frag den Spielleiter, wenn das ein Versehen war.</p>
          <button class="btn primary" onclick="location.reload()">Neu beitreten</button>`);
        client = null;
      }
    },
  });
}

function renderStatus() {
  const el = $('#conn');
  if (!el) return;
  el.innerHTML = connBanner();
  if (!view && status !== 'online') {
    const main = document.querySelector('.phone-main');
    if (main && !main.dataset.waiting) {
      main.dataset.waiting = '1';
      main.innerHTML = `<div class="big-icon">⏳</div><h1>${status === 'no-host' ? 'Suche Spiel …' : 'Verbinde …'}</h1><p class="muted">Code ${esc(code)}</p>`;
    }
  }
}

// ---------------------------------------------------------------- Spielansicht

function viewKey(v) {
  if (v.phase === 'q' && v.q) {
    const q = v.q;
    return ['q', q.id, q.run, q.answered, q.locked, q.waiting, q.paused, q.out, q.hints ? q.hints.length : '', q.options ? q.options.length : '',
      q.buzz ? q.buzz.name : '', q.usedFifty, q.usedTime, JSON.stringify(q.jokers || {}), q.entry, q.boost, q.blocking, q.stole, armedJoker, sentFor, buzzedFor].join('|');
  }
  if (v.phase === 'intro') return ['intro', v.title, v.double ? `${v.double.left}/${v.double.used}` : '', armedDouble].join('|');
  if (v.phase === 'reveal' && v.r) return ['reveal', v.r.id, v.r.good, v.r.penalty, v.r.pts].join('|');
  if (v.phase === 'rehearsal') return ['reh', v.rehearsal && v.rehearsal.ready].join('|');
  return null;
}

function onView(v) {
  const newQ = v.q && (!lastQ || lastQ !== v.q.run);
  if (v.q) {
    qDeadline = Date.now() + v.q.remaining;
    if (newQ) {
      if (navigator.vibrate) navigator.vibrate(60);
      order = { qid: v.q.id, seq: [] };
      // neue Runde (auch dieselbe Frage noch einmal): alte Eingaben vergessen
      sentFor = null; buzzedFor = null; armedJoker = null; choice = { qid: null, v: null };
    }
    lastQ = v.q.run;
  } else lastQ = null;
  if (v.phase !== 'intro') armedDouble = false;
  view = v;
  const key = viewKey(v);
  if (key && key === lastKey) {
    const topEl = document.querySelector('.phone-top');
    if (topEl) topEl.innerHTML = topBar(v);
    const tol = $('#ptol'); if (tol && v.q) tol.textContent = tolText(v.q.tol);
    if (v.q && !v.q.locked && !v.q.waiting) { const t = $('.p-timer'); if (t) t.classList.toggle('off', !v.q.timed); animateTimer(v.q); }
    return;
  }
  lastKey = key;
  render();
}

function topBar(v) {
  const me = v.me || {};
  let right = `${me.total ?? 0} ${me.total === 1 ? 'Punkt' : 'Punkte'}`;
  if (v.final) right = v.final.lives !== undefined ? `❤ ${v.final.lives}` : `Finale ${v.final.score}${v.final.target ? '/' + v.final.target : ''}`;
  const j = me.jokers || {};
  const jk = Object.entries(JOKERS).map(([k, x]) => [k, x.icon]).filter(([k]) => j[k] > 0).map(([k, i]) => `${i}${j[k] > 1 ? j[k] : ''}`).join(' ');
  const photo = store.getItem('qa-photo');
  const av = photo ? `<img class="p-av" src="${photo}" alt="">` : `<span class="dot" style="background:${me.color || '#888'}"></span>`;
  return `<span class="me">${av}${esc(me.name || '')}${jk ? ` <span class="p-jk">${jk}</span>` : ''}</span><span class="p-score">${right}${me.rank && !v.final ? ` · Platz ${me.rank}` : ''}</span>`;
}

function render() {
  cancelAnimationFrame(raf);
  const v = view;
  if (!v) return;
  // angefangene Eingaben retten
  const keep = [...document.querySelectorAll('.p-input[data-qid]')].map(i => ({ id: i.id, qid: i.dataset.qid, val: i.value, focus: i === document.activeElement }));

  let main;
  if (v.phase === 'q' && v.q) main = renderQuestion(v.q);
  else if (v.phase === 'reveal' && v.r) main = renderReveal(v.r);
  else if (v.phase === 'intro') main = renderIntro(v);
  else if (v.phase === 'rehearsal') main = renderRehearsal(v);
  else if (v.phase === 'lobby') main = renderLobby(v);
  else main = waitScreen(v);
  app.innerHTML = page(topBar(v), main, `ph-${v.phase}`);
  renderStatus();
  bind();
  keep.forEach(k => {
    const i = $('#' + k.id);
    if (!i || i.dataset.qid !== k.qid) return;
    i.value = k.val;
    if (k.focus) i.focus();
  });
  if (v.phase === 'q' && v.q && !v.q.locked && !v.q.waiting) animateTimer(v.q);
}

function waitScreen(v) {
  return `<div class="big-icon">${v.icon || '🎲'}</div><h1>${esc(v.title)}</h1>${v.sub ? `<p class="muted lead">${esc(v.sub)}</p>` : ''}`;
}

function renderLobby(v) {
  const add = !store.getItem('qa-photo')
    ? `<label class="btn ghost small p-addphoto">📸 Selfie hinzufügen<input type="file" accept="image/*" capture="user" id="late-photo" hidden></label>` : '';
  return `${waitScreen(v)}${add}`;
}

function renderRehearsal(v) {
  if (v.rehearsal && v.rehearsal.ready) return `<div class="big-icon">✅</div><h1>Bereit!</h1><p class="muted lead">Auf dem großen Bildschirm siehst du dein Häkchen.</p>`;
  return `<div class="big-icon">🧪</div><h1>Generalprobe</h1><p class="muted lead">Tippe auf den Knopf, damit wir sehen, dass dein Handy verbunden ist.</p>
    <button class="btn primary big p-ready" id="ready">Bereit ✓</button>`;
}

function renderIntro(v) {
  let joker = '';
  if (v.double) {
    if (v.double.used) joker = '<div class="p-joker-set">⚡ Verdoppelt! Ein Sieg in diesem Spiel zählt doppelt.</div>';
    else if (v.double.left > 0) {
      joker = `<button class="btn big p-joker-btn ${armedDouble ? 'armed' : ''}" id="double">${armedDouble ? 'Wirklich setzen? Nochmal tippen' : `⚡ Verdoppeln-Joker setzen (noch ${v.double.left})`}</button>`;
    }
  }
  return `${waitScreen(v)}${joker}`;
}

const tolText = t => (t ? `Spielraum: ± ${t} ${t === 1 ? 'Jahr' : 'Jahre'}` : 'Nur das exakte Jahr zählt');

function jokerBar(q) {
  if (!q.jokers) return '';
  if (armedJoker && q.jokers[armedJoker] > 0) {
    const j = JOKERS[armedJoker];
    const go = armedJoker === 'boost'
      ? '<button class="btn p-jgo" data-jgo="">Ja, Frage doppelt werten</button>'
      : q.rivals.map(r => `<button class="btn p-jgo" data-jgo="${esc(r.id)}">${armedJoker === 'steal' ? 'Bei' : ''} ${esc(r.name)} ${armedJoker === 'steal' ? 'klauen' : 'sperren'}</button>`).join('');
    return `<div class="p-jarm"><b>${j.icon} ${j.label}</b><small>${j.hint}. Die Gegner sehen es erst bei der Auflösung.</small>${go}<button class="btn small ghost" data-jcancel>Doch nicht</button></div>`;
  }
  const b = Object.entries(JOKERS).filter(([k]) => q.jokers[k] > 0)
    .map(([k, j]) => `<button class="btn small p-jbtn" data-joker="${k}">${j.icon} ${j.label}${q.jokers[k] > 1 ? ` (${q.jokers[k]})` : ''}</button>`);
  return b.length ? `<div class="p-jokers">${b.join('')}</div>` : '';
}

function hintsList(q) {
  if (!q.hints) return '';
  return `<ol class="p-hints">${q.hints.map((h, i) => `<li class="${i === q.hints.length - 1 ? 'new' : ''}">${esc(h)}</li>`).join('')}
    ${q.hintTotal > q.hints.length ? `<li class="more">noch ${q.hintTotal - q.hints.length} Hinweis${q.hintTotal - q.hints.length > 1 ? 'e' : ''} …</li>` : ''}</ol>`;
}

function renderQuestion(q) {
  const head = `<div class="p-qtext">${esc(q.text)}</div>`;
  if (q.input === 'round') return `<div class="big-icon">🏁</div><h1>${esc(q.text)}</h1><p class="muted lead">Handy weglegen – jetzt wird gespielt!</p>`;
  if (q.waiting) return `<div class="big-icon">👀</div><h1>Gut aufpassen!</h1><p class="muted lead">Schau auf den großen Bildschirm. Gleich geht es los.</p>`;
  const timer = `<div class="p-timer ${q.timed ? '' : 'off'}"><i id="ptimer"></i></div>`;
  const look = q.type === 'reveal' ? '<div class="p-look">🖼 Schau auf den großen Bildschirm</div>' : '';

  const active = `${q.usedFifty ? '<span class="p-used">½ 50:50 aktiv</span>' : ''}${q.usedTime ? '<span class="p-used">⏱ +10 s aktiv</span>' : ''}${q.boost ? '<span class="p-used">✌ Frage zählt doppelt</span>' : ''}${q.blocking ? `<span class="p-used">🚫 ${esc(q.blocking)} gesperrt</span>` : ''}`;
  const used = active ? `<div>${active}</div>` : '';

  if (q.input === 'buzz') {
    if (q.entry) {
      if (sentFor === q.id) return '<div class="big-icon">📅</div><h1>Gesendet …</h1>';
      return `${timer}${head}<div class="p-tol">${tolText(q.tol)}</div>
        <input type="text" inputmode="numeric" id="est" data-qid="${q.id}" class="p-input" placeholder="Jahr, z. B. 1994" maxlength="4" autocomplete="off">
        <button class="btn primary big" id="send">Jahr abschicken</button>`;
    }
    if (q.out) return `<div class="big-icon">🙈</div><h1>Leider falsch</h1><p class="muted lead">Bei dieser Frage bist du raus. Die anderen raten weiter.</p>${hintsList(q)}`;
    if (q.buzz) {
      return q.buzz.me
        ? '<div class="big-icon">🎤</div><h1>Du bist dran!</h1><p class="muted lead">Sag deine Antwort laut.</p>'
        : `<div class="big-icon">🔔</div><h1>${esc(q.buzz.name)} hat gebuzzert</h1>${hintsList(q)}`;
    }
    if (q.locked) return `<div class="big-icon">⌛</div><h1>${q.timed ? 'Zeit abgelaufen' : 'Buzzer geschlossen'}</h1>${hintsList(q)}`;
    if (buzzedFor === q.id) return '<div class="big-icon">🔔</div><h1>Gebuzzert …</h1>';
    return `${timer}${head}${q.tol !== null ? `<div class="p-tol" id="ptol">${tolText(q.tol)}</div>` : ''}${used}${look}${hintsList(q)}<button class="p-buzz" id="buzz">BUZZ!</button>${jokerBar(q)}`;
  }

  if (q.stole) return `<div class="big-icon">🕵</div><h1>Geklaut!</h1><p class="muted lead">Du übernimmst die Antwort von ${esc(q.stole)}. Lass dir nichts anmerken.</p>`;

  const answered = q.answered || sentFor === q.id;
  if (answered) return `<div class="big-icon">✅</div><h1>Antwort gesendet</h1><p class="muted lead">Warte auf die Auflösung …</p>${hintsList(q)}`;
  if (q.locked) return `<div class="big-icon">⌛</div><h1>${q.timed ? 'Zeit abgelaufen' : 'Antworten geschlossen'}</h1>`;

  let input;
  if (q.type === 'mc' && choice.qid === q.id && !q.options.some(o => o.i === choice.v)) choice = { qid: null, v: null };
  const picked = choice.qid === q.id ? choice.v : null;
  const sel = v => (picked !== null && String(picked) === String(v) ? 'sel' : picked !== null ? 'unsel' : '');
  const confirmBtn = `<button class="btn primary big p-confirm" id="confirm" ${picked === null ? 'disabled' : ''}>${picked === null ? 'Antwort antippen …' : 'Antwort bestätigen ✓'}</button>`;
  if (q.input === 'mc') {
    input = `<div class="p-answers">${q.options.map(o => `<button class="p-ans ${sel(o.i)}" data-v="${o.i}"><span class="l">${OPTION_LETTERS[o.i]}</span><span class="t">${esc(o.t)}</span></button>`).join('')}</div>${confirmBtn}`;
  } else if (q.input === 'tf') {
    input = `<div class="p-answers two"><button class="p-ans ${sel(true)}" data-v="true"><span class="l">✓</span><span class="t">Wahr</span></button>
      <button class="p-ans ${sel(false)}" data-v="false"><span class="l">✗</span><span class="t">Falsch</span></button></div>${confirmBtn}`;
  } else if (q.input === 'hilo') {
    input = `<div class="p-hilo"><span>${esc(q.hilo.ref)}</span><b>${esc(q.hilo.refValue)} ${esc(q.hilo.unit)}</b><span class="vs">vs.</span><span>${esc(q.hilo.item)}</span><b>?</b></div>
      <div class="p-answers two"><button class="p-ans ${sel(true)}" data-v="true"><span class="l">▲</span><span class="t">Mehr / höher</span></button>
      <button class="p-ans ${sel(false)}" data-v="false"><span class="l">▼</span><span class="t">Weniger / tiefer</span></button></div>${confirmBtn}`;
  } else if (q.input === 'order') {
    const seq = order.qid === q.id ? order.seq : [];
    input = `<div class="muted sm">Tippe die Einträge in der richtigen Reihenfolge an.</div>
      <div class="p-order">${q.items.map(it => {
        const pos = seq.indexOf(it.i);
        return `<button class="p-order-item ${pos >= 0 ? 'set' : ''}" data-oi="${it.i}" ${pos >= 0 ? 'disabled' : ''}>${pos >= 0 ? `<span class="badge">${pos + 1}</span>` : ''}${esc(it.t)}</button>`;
      }).join('')}</div>
      <div class="p-row">
        <button class="btn" id="oreset" ${seq.length ? '' : 'disabled'}>Zurücksetzen</button>
        <button class="btn primary" id="osend" ${seq.length === q.items.length ? '' : 'disabled'}>Abschicken</button>
      </div>`;
  } else if (q.input === 'song') {
    input = `<input type="text" id="sa" data-qid="${q.id}" class="p-input" placeholder="Interpret" autocomplete="off" maxlength="80">
      <input type="text" id="st" data-qid="${q.id}" class="p-input" placeholder="Titel" autocomplete="off" maxlength="80">
      <button class="btn primary big" id="ssend">Antwort abschicken</button>`;
  } else if (q.input === 'text') {
    input = `${look}${hintsList(q)}<input type="text" id="txt" data-qid="${q.id}" class="p-input" placeholder="Deine Antwort" autocomplete="off" autocapitalize="sentences" maxlength="80">
      <button class="btn primary big" id="tsend">Antwort abschicken</button>`;
  } else {
    input = `<input type="text" inputmode="decimal" id="est" data-qid="${q.id}" class="p-input" placeholder="Deine Schätzung" autocomplete="off">
      ${q.unit ? `<div class="muted">in ${esc(q.unit)}</div>` : ''}
      <button class="btn primary big" id="send">Abschicken</button>`;
  }
  return `${timer}${head}${used}${input}${jokerBar(q)}`;
}

function renderReveal(r) {
  let inner;
  if (r.type === 'round') {
    return `<div class="big-icon">${r.good ? '🎉' : '🏁'}</div>${r.good ? '<div class="verdict good">Runde gewonnen!</div>' : '<h1>Runde vorbei</h1>'}`;
  }
  const extra = `${r.good && r.pts > 1 ? `<p class="p-plus">+${r.pts} Punkte${r.boost ? ' (✌ doppelt)' : ''}</p>` : ''}
    ${r.blockedBy ? `<p class="p-life">🚫 ${esc(r.blockedBy)} hat euch gesperrt – die Antwort zählt nicht.</p>` : ''}
    ${r.stole ? `<p class="muted">🕵 Geklaut bei ${esc(r.stole)}</p>` : ''}
    ${r.stolenBy ? `<p class="muted">🕵 ${esc(r.stolenBy)} hat eure Antwort geklaut.</p>` : ''}`;
  if (!r.eligible) inner = `<div class="big-icon">👀</div><h1>Auflösung</h1><p class="muted lead">Lösung: ${esc(r.solution)}</p>`;
  else if (r.buzz) {
    if (r.good) inner = `<div class="big-icon">🎉</div><div class="verdict good">Richtig!</div><p>Lösung: <b>${esc(r.solution)}</b></p>`;
    else if (r.penalty) inner = `<div class="big-icon">😬</div><div class="verdict bad">Falsch – Minuspunkt</div><p>Lösung: <b>${esc(r.solution)}</b></p>`;
    else inner = `<div class="big-icon">💡</div><h1>${esc(r.solution)}</h1>${r.buzzName ? `<p class="muted">${esc(r.buzzName)} hatte gebuzzert.</p>` : '<p class="muted">Niemand hat es erraten.</p>'}`;
    if (r.lostLife) inner += '<p class="p-life">−1 Leben</p>';
  } else {
    const verdict = r.good ? '<div class="verdict good">Richtig!</div>' : r.blockedBy ? '<div class="verdict bad">Gesperrt!</div>' : r.answered ? '<div class="verdict bad">Leider falsch</div>' : '<div class="verdict bad">Keine Antwort</div>';
    inner = `<div class="big-icon">${r.good ? '🎉' : '😬'}</div>${verdict}
      <p class="lead">Lösung: <b>${esc(r.solution)}</b></p>
      ${r.mine !== null ? `<p class="muted">Deine Antwort: ${esc(r.mine)}</p>` : ''}
      ${r.lostLife ? '<p class="p-life">−1 Leben</p>' : ''}`;
  }
  // Das Ergebnis erscheint erst, wenn der TV mit dem Auflösen begonnen hat
  return `<div class="p-wait">Auflösung am TV …</div><div class="p-late">${inner}${extra}</div>`;
}

function parseNumber(s) {
  s = String(s).trim().replace(/\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return s !== '' && Number.isFinite(n) ? n : null;
}

function send(value) {
  const q = view && view.q;
  if (!q || !client) return;
  if (client.send({ t: 'answer', qid: q.id, value })) {
    sentFor = q.id;
    render();
  }
}

function bind() {
  document.querySelectorAll('.p-ans').forEach(b => b.onclick = () => {
    const raw = b.dataset.v;
    choice = { qid: view.q.id, v: raw === 'true' ? true : raw === 'false' ? false : Number(raw) };
    if (navigator.vibrate) navigator.vibrate(15);
    render();
  });
  const conf = $('#confirm');
  if (conf) conf.onclick = () => { if (choice.qid === view.q.id && choice.v !== null) send(choice.v); };
  const est = $('#est');
  if (est) {
    const go = () => {
      const n = parseNumber(est.value);
      if (n === null) { est.classList.add('err'); return; }
      send(n);
    };
    $('#send').onclick = go;
    est.onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  const txt = $('#txt');
  if (txt) {
    const go = () => { const t = txt.value.trim(); if (!t) { txt.classList.add('err'); return; } send(t); };
    $('#tsend').onclick = go;
    txt.onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  document.querySelectorAll('[data-oi]').forEach(b => b.onclick = () => {
    if (order.qid !== view.q.id) order = { qid: view.q.id, seq: [] };
    order.seq.push(Number(b.dataset.oi));
    render();
  });
  const reset = $('#oreset');
  if (reset) reset.onclick = () => { order.seq = []; render(); };
  const osend = $('#osend');
  if (osend) osend.onclick = () => send(order.seq.slice());
  const buzz = $('#buzz');
  if (buzz) buzz.onclick = () => {
    const q = view.q;
    if (client && client.send({ t: 'buzz', qid: q.id })) {
      buzzedFor = q.id;
      if (navigator.vibrate) navigator.vibrate(150);
      render();
    }
  };
  const ssend = $('#ssend');
  if (ssend) {
    const go = () => {
      const a = $('#sa').value.trim(), t = $('#st').value.trim();
      if (!a && !t) { $('#sa').classList.add('err'); return; }
      send({ a, t });
    };
    ssend.onclick = go;
    $('#sa').onkeydown = e => { if (e.key === 'Enter') $('#st').focus(); };
    $('#st').onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  const useJoker = (kind, target) => { if (client) client.send({ t: 'joker', kind, target, qid: view.q && view.q.id }); };
  document.querySelectorAll('[data-joker]').forEach(b => b.onclick = () => {
    const kind = b.dataset.joker;
    if (kind === 'fifty' || kind === 'time') { useJoker(kind); b.disabled = true; return; }
    armedJoker = kind; // erst nach Bestätigung setzen
    render();
  });
  document.querySelectorAll('[data-jgo]').forEach(b => b.onclick = () => {
    useJoker(armedJoker, b.dataset.jgo);
    armedJoker = null;
    document.querySelectorAll('[data-jgo]').forEach(x => { x.disabled = true; });
  });
  const jc = $('[data-jcancel]');
  if (jc) jc.onclick = () => { armedJoker = null; render(); };
  const dbl = $('#double');
  if (dbl) dbl.onclick = () => {
    if (!armedDouble) { armedDouble = true; lastKey = null; render(); return; }
    armedDouble = false;
    if (client) client.send({ t: 'joker', kind: 'double' });
    dbl.disabled = true;
  };
  const ready = $('#ready');
  if (ready) ready.onclick = () => { if (client) client.send({ t: 'ready' }); ready.disabled = true; if (navigator.vibrate) navigator.vibrate(40); };
  const late = $('#late-photo');
  if (late) late.onchange = async e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const photo = await squareImage(f, 220);
      store.setItem('qa-photo', photo);
      if (client) client.send({ t: 'photo', photo });
      render();
    } catch (err) { /* egal */ }
  };
}

function animateTimer(q) {
  cancelAnimationFrame(raf);
  const bar = $('#ptimer');
  if (!bar) return;
  if (q.paused) { bar.style.transform = `scaleX(${q.dur ? Math.min(1, q.remaining / q.dur) : 0})`; bar.classList.add('paused'); return; }
  (function frame() {
    const rest = Math.max(0, qDeadline - Date.now());
    bar.style.transform = `scaleX(${q.dur ? Math.min(1, rest / q.dur) : 0})`;
    if (rest > 0) raf = requestAnimationFrame(frame);
  })();
}

start();
