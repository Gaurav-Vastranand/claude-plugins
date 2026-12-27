/* Plays out/plan.json on the feature's stand-in screen: pointer, taps, highlights, key chips, captions, the
   title and closing cards. Every look and timing choice comes from the plan's "prefs" (a copy of
   whats-new-video-generator.json): nothing is decided here. Each line's voice starts the moment its actions start,
   and that moment is logged, so the mix lays the voice exactly where the screen did it.
   window.__start() begins; window.__done at the end; window.__log holds the events. */
(() => {
const Q = new URLSearchParams(location.search);
const SPEED = +(Q.get('speed') || 1); window.__speed = SPEED;
const $ = s => document.querySelector(s);
const sleep = s => new Promise(r => setTimeout(r, s * 1000 / SPEED));
const ov = $('#ov'), cur = $('#cur');
let PLAN = null, PREFS = null, T0 = 0;
window.__log = []; window.__errs = []; window.__done = false;
const now = () => (performance.now() - T0) / 1000 * SPEED;
const log = (k, extra) => window.__log.push({ k, t: +now().toFixed(3), ...extra });
window.__snd = k => log(k);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const site = () => $('#frame').contentWindow;
function find(a) {
  const els = [...site().document.querySelectorAll(a.sel)].filter(e => e.getClientRects().length);
  return els[a.n || 0] || null;
}
function rectOf(el) {
  let r = el.getBoundingClientRect(), x = r.left, y = r.top, w = r.width, h = r.height;
  let win = el.ownerDocument.defaultView;
  while (win !== window) {
    const fe = win.frameElement, fr = fe.getBoundingClientRect(), s = fr.width / fe.offsetWidth;
    x = fr.left + (fe.clientLeft + x) * s; y = fr.top + (fe.clientTop + y) * s; w *= s; h *= s;
    win = fe.ownerDocument.defaultView;
  }
  return { x, y, w, h };
}

/* ---------- cursor ---------- */
let cx = 0, cy = 0;
cur.style.transform = `translate(${cx}px,${cy}px)`;
function moveTo(x, y, dur, onStep) {
  const x0 = cx, y0 = cy, t0 = performance.now(), D = Math.max(1, dur * 1000 / SPEED);
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const mx = (x0 + x) / 2 + (y - y0) * 0.08, my = (y0 + y) / 2 - Math.abs(x - x0) * 0.06;
  return new Promise(res => {
    const f = () => {
      const t = Math.min(1, (performance.now() - t0) / D), e = onStep ? t : ease(t);
      const px = onStep ? x0 + (x - x0) * e : (1 - e) * (1 - e) * x0 + 2 * (1 - e) * e * mx + e * e * x;
      const py = onStep ? y0 + (y - y0) * e : (1 - e) * (1 - e) * y0 + 2 * (1 - e) * e * my + e * e * y;
      cx = px; cy = py; cur.style.transform = `translate(${px - 6}px,${py - 4}px)`;
      if (onStep) onStep(px, py);
      if (t < 1) requestAnimationFrame(f); else res();
    };
    requestAnimationFrame(f);
  });
}
const travel = (x, y) => Math.min(0.65, 0.28 + Math.hypot(x - cx, y - cy) / 3000);
function ripple(x, y) { const r = document.createElement('div'); r.className = 'rip'; r.style.left = x + 'px'; r.style.top = y + 'px'; ov.appendChild(r); setTimeout(() => r.remove(), 900); }
async function pointAt(el) {
  const r = rectOf(el), tx = r.w > 320 ? r.x + Math.min(r.w / 2, 200) : r.x + r.w / 2, ty = r.y + r.h / 2;
  await moveTo(tx, ty, travel(tx, ty));
  return { x: tx, y: ty };
}
async function click(el, a) {
  const p = await pointAt(el);
  ring(el, a, 0.75);
  await sleep(0.08);
  cur.classList.add('press'); ripple(p.x, p.y); log('tap');
  await sleep(0.08);
  if (!el.isConnected && a) el = find(a) || el;
  el.click();
  cur.classList.remove('press');
  await sleep(0.3);
}

/* ---------- highlight: a glowing ring, with a label it also dims the rest ---------- */
function ring(el, a, dur, label, strong) {
  const box = document.createElement('div'); box.className = 'hl' + (strong ? '' : ' soft');
  const pad = 6; let alive = true;
  const place = () => {
    if (!alive) return;
    if (!el.isConnected && a) el = find(a) || el;
    if (el.isConnected && el.getClientRects().length) {
      const r = rectOf(el);
      box.style.left = (r.x - pad) + 'px'; box.style.top = (r.y - pad) + 'px';
      box.style.width = (r.w + pad * 2) + 'px'; box.style.height = (r.h + pad * 2) + 'px';
      const t = box.querySelector('.tag'); if (t) { const above = r.y > 110; t.style.left = '0px'; t.style.top = above ? '-48px' : `${r.h + pad * 2 + 10}px`; }
    }
    requestAnimationFrame(place);
  };
  if (label) { const t = document.createElement('div'); t.className = 'tag'; t.innerHTML = label; box.appendChild(t); }
  ov.insertBefore(box, cur); place();
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('on')));
  setTimeout(() => { box.classList.remove('on'); setTimeout(() => { alive = false; box.remove(); }, 400); }, Math.max(0.4, dur) * 1000 / SPEED);
}
async function highlight(el, a) {
  ring(el, a, a.hold + 0.15, a.label, true); log('pop');
  const r = rectOf(el), tx = r.x + Math.min(r.w * 0.85, r.w - 14), ty = r.y + Math.min(r.h * 0.78, r.h - 8);
  moveTo(tx, ty, travel(tx, ty));
  await sleep(a.hold);
}

/* ---------- typing ---------- */
async function type(el, a) {
  await click(el, a);
  if (!el.isConnected) el = find(a) || el;
  el.focus(); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true }));
  const per = 1 / a.cps;
  for (const ch of a.text) {
    el.value += ch; el.dispatchEvent(new Event('input', { bubbles: true }));
    if (ch !== ' ') log('key');
    await sleep(per * (0.75 + ((ch.charCodeAt(0) * 37) % 50) / 100));
  }
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/* ---------- key chip: the keys pressed, Windows and Mac ---------- */
async function keys(a) {
  const k = $('#keys');
  const kb = s => s.split(' + ').map(x => `<kbd>${x}</kbd>`).join('<span class="plus">+</span>');
  k.innerHTML = `<span class="os">Windows</span>${kb(a.win)}<span class="sep"></span><span class="os">Mac</span>${kb(a.mac)}`;
  k.classList.add('on'); log('pop');
  await sleep(0.5);
  log('key'); await sleep(0.07); log('key');
  if (a.code) { try { site().eval(a.code); } catch (e) { window.__errs.push('keys js: ' + e.message); } }
  await sleep(Math.max(0.3, (a.hold || 1.6) - 0.57));
  k.classList.remove('on');
}

/* ---------- drag inside an element (drawing a box) ---------- */
async function drag(el, a) {
  const r = rectOf(el), lr = el.getBoundingClientRect();
  const sx = r.x + r.w * a.a[0], sy = r.y + r.h * a.a[1], ex = r.x + r.w * a.b[0], ey = r.y + r.h * a.b[1];
  const lx = f => lr.left + lr.width * f, ly = f => lr.top + lr.height * f;
  await moveTo(sx, sy, travel(sx, sy));
  await sleep(0.15);
  cur.classList.add('press'); log('tap');
  const ev = (type, x, y) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
  ev('mousedown', lx(a.a[0]), ly(a.a[1]));
  await moveTo(ex, ey, a.s, (px, py) => ev('mousemove', lx((px - r.x) / r.w), ly((py - r.y) / r.h)));
  ev('mouseup', lx(a.b[0]), ly(a.b[1])); cur.classList.remove('press'); log('tap');
  await sleep(0.45);
}

async function act(a, si) {
  if (a.do === 'wait') return sleep(a.s);
  if (a.do === 'js') { try { site().eval(a.code); } catch (e) { window.__errs.push(`seg ${si} js: ${e.message}`); } return; }
  if (a.do === 'keys') return keys(a);
  const el = find(a);
  if (!el) { window.__errs.push(`seg ${si} ${a.do} missing: ${a.sel}`); return; }
  if (a.do === 'click') return click(el, a);
  if (a.do === 'hl') return highlight(el, a);
  if (a.do === 'type') return type(el, a);
  if (a.do === 'drag') return drag(el, a);
}

/* ---------- captions and progress ---------- */
const capBox = $('#cap'); let capT = 0;
function showCap(html, d) {
  clearTimeout(capT);
  if (!PREFS.captions.show) return;
  const dv = document.createElement('div'); dv.innerHTML = html; capBox.innerHTML = ''; capBox.appendChild(dv);
  requestAnimationFrame(() => requestAnimationFrame(() => dv.classList.add('on')));
  capT = setTimeout(() => dv.classList.remove('on'), (d + 0.6) * 1000 / SPEED);
}
function runProg() {
  const bar = $('#prog i'), tot = PLAN.total;
  const f = () => { bar.style.width = Math.max(0, Math.min(1, now() / tot)) * 100 + '%'; if (!window.__done) requestAnimationFrame(f); };
  f();
}

/* ---------- cards: only a title and a closing card (no chapters, no step numbers) ---------- */
function cardHTML(type) {
  const b = PREFS.brand, st = PLAN.story, z = '<div class="edge"></div>';
  const where = PLAN.platform === 'app' ? b.app_label : b.panel_label;
  if (type === 'title') return z + `<div class="in"><i class="mk an"></i><div class="kick an">${esc(b.badge)}</div>
    <div class="where an delay1">${esc(st.where || where)}</div><div class="h1 an delay1">${esc(st.title)}</div>
    ${st.summary ? `<div class="h2 an delay2">${esc(st.summary)}</div>` : ''}</div>`;
  return z + `<div class="in"><i class="mk an"></i><div class="h1 an delay1">${esc(b.closing_line)}</div><i class="wt an delay2"></i></div>`;
}
function showCard(type) {
  const d = document.createElement('div'); d.className = `card ${type}` + (PREFS.theme.brand_border ? '' : ' plain'); d.innerHTML = cardHTML(type);
  $('#cards').appendChild(d);
  requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add('on')));
  log('whoosh');
  return d;
}

/* ---------- run ---------- */
async function runSeg(seg) {
  const st = now();
  let card = null;
  if (seg.card) { card = showCard(seg.card); await sleep(1.0); } else await sleep(0.25);
  for (const b of seg.beats) {
    const bt = now();
    log('line', { f: b.f, d: b.d });
    showCap(b.cap, b.d);
    const acts = (async () => { for (const a of b.acts) { try { await act(a, seg.i); } catch (e) { window.__errs.push(`line "${b.cap.replace(/<[^>]+>/g, '').slice(0, 40)}" ${a.do}: ${e.message}`); } } })();
    await Promise.all([acts, sleep(b.d)]);
    const over = now() - bt - b.d;
    if (over > 0.6) window.__errs.push(`over ${over.toFixed(1)}s: ${b.cap.replace(/<[^>]+>/g, '').slice(0, 50)}`);
    await sleep(b.pause);
  }
  if (card) {
    const least = seg.card === 'title' ? PREFS.cards.title_seconds : 2.2;
    const left = st + least - now(); if (left > 0) await sleep(left);
    if (seg.card === 'title') { card.classList.remove('on'); setTimeout(() => card.remove(), 700); await sleep(0.35); }
  }
}
window.__start = async () => {
  T0 = performance.now(); window.__t0wall = Date.now();
  runProg();
  for (const seg of PLAN.segs) await runSeg(seg);
  await sleep(1.2);
  window.__done = true;
};

/* ---------- set the stage from the preferences ---------- */
/* the brand border: one 100 x 271 piece of the company's own design (dots, triangles, a line), repeated */
function border(brown, cream) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 271" width="100" height="271"><path fill="${brown}" d="M0 0h100v271H0z"/><g fill="${cream}"><circle cx="50" cy="50" r="10.5"/><path d="M0 141L50 75l50 66zM0 170h100v11H0z"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
/* a brand drawing: loaded before the video starts, so it is never missing from a frame */
async function drawing(name, file) {
  const i = new Image(); i.src = file;
  try { await i.decode(); } catch (e) { window.__errs.push(`brand picture missing: ${file}`); return; }
  const r = document.documentElement.style;
  r.setProperty(name, `url("${i.src}")`); r.setProperty(name + '-ar', `${i.naturalWidth}/${i.naturalHeight}`);
}
function stage() {
  const t = PREFS.theme, f = PREFS.formats[PLAN.platform], b = PREFS.brand, r = document.documentElement.style;
  const set = (k, v) => r.setProperty(k, v);
  set('--bg', t.background); set('--glow', t.background_glow); set('--brown', t.brown); set('--cream', t.cream); set('--text', t.text);
  set('--foot', t.footer_text); set('--gold', t.pointer_gold); set('--gold2', t.pointer_gold_soft); set('--capc', PREFS.captions.highlight_color);
  set('--hf', `'${t.heading_font}'`); set('--bf', `'${t.body_font}'`); set('--df', `'${t.hindi_font}'`);
  set('--border', border(t.brown, t.cream));
  set('--W', f.width + 'px'); set('--H', f.height + 'px'); set('--cap', PREFS.captions.font_px[PLAN.platform] + 'px');
  document.body.className = PLAN.platform;
  const where = PLAN.story.where || (PLAN.platform === 'app' ? b.app_label : b.panel_label);
  $('#bd-badge').textContent = b.badge; $('#bd-where').textContent = where;
  const fr = $('#frame'), win = $('#win').getBoundingClientRect(), s = win.width / f.screen_width;
  fr.style.width = f.screen_width + 'px'; fr.style.height = f.screen_height + 'px'; fr.style.transform = `scale(${s})`;
  cx = f.width * 0.78; cy = f.height * 0.62; cur.style.transform = `translate(${cx}px,${cy}px)`;
}
window.__ready = (async () => {
  PLAN = await (await fetch('story/out/plan.json?' + Date.now())).json(); PREFS = PLAN.prefs;
  stage();
  const b = PREFS.brand;
  await Promise.all([drawing('--mark', b.mark), drawing('--word', b.wordmark), drawing('--wordtag', b.wordmark_with_tagline)]);
  await new Promise(r => { const f = $('#frame'); f.addEventListener('load', r, { once: true }); f.src = 'story/site/index.html'; });
  await document.fonts.ready; await site().document.fonts.ready;
  await new Promise(r => setTimeout(r, 300));
  return true;
})();
})();
