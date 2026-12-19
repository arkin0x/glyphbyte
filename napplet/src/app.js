// Page logic. Expects the globals MODELS ({1, 2}: loaded weights), SHAPES and SHAPES_V1; everything else is in this file's scope.
const $ = id => document.getElementById(id);
// site links (the wordmark, the footer's spec link) point into glyphbyte.dev; inside a nostr shell (a frame) "/" would be the shell's own site
if (window.top !== window) for (const a of document.querySelectorAll('a[href^="/"]')) a.removeAttribute('href');   // wordmark, footer
const hexClean = s => s.trim().replace(/[^0-9a-fA-F]/g, '').toLowerCase();
const toBytes = h => { const out = []; for (let i = 0; i + 1 < h.length; i += 2) out.push(parseInt(h.slice(i, i + 2), 16)); return out; };

// ---------------------------------------------------------------- rows in 3D
// Every row of glyphs the reader makes gets a rainbow edge on its right. Tap it and the drawing melts into the
// floating glass glyphs of glyphbyte.dev, in the same box so nothing moves; the edge turns black, and tapping it
// melts back. The 3D (site/three, three.js) loads from glyphbyte.dev on the first tap, so a napplet inside a
// nostr shell (no network of its own) and v1 rows simply have no edge.
const CAN_3D = window.top === window && /^https?:$/.test(location.protocol) && 'WebGLRenderingContext' in window;
let crystalsLoad = null;
function loadCrystals() {
  if (!crystalsLoad) {
    window.GLYPHS = SHAPES;   // the module reads the v2 shapes when it loads
    crystalsLoad = import('/vendor/crystals.js').then(() => window.GBCrystals || Promise.reject(new Error('no 3D')));
    crystalsLoad.catch(() => { document.documentElement.classList.add('no-3d'); });
  }
  return crystalsLoad;
}
const live3d = new Set();
function glyphBox(canvas) {
  if (canvas.parentElement && canvas.parentElement.classList.contains('gbox')) return canvas.parentElement.gb;
  const box = document.createElement('div'); box.className = 'gbox';
  canvas.before(box); box.appendChild(canvas);
  const cv = document.createElement('canvas'); cv.className = 'gb3d'; cv.setAttribute('aria-hidden', 'true'); box.appendChild(cv);
  const edge = document.createElement('button'); edge.type = 'button'; edge.className = 'gedge';
  edge.setAttribute('aria-label', 'Show these glyphs in 3D'); edge.setAttribute('aria-pressed', 'false');
  edge.innerHTML = '<i class="rb"></i><i class="bk"></i>'; box.appendChild(edge);
  const gb = box.gb = { box, cv, edge, bytes: [], fmt: 2, ctl: null, on: false, busy: false };
  edge.addEventListener('click', () => toggle3d(gb));
  return gb;
}
function setGlyphRow(canvas, bytes, fmt) {
  for (const gb of live3d) if (!gb.box.isConnected) { gb.ctl && gb.ctl.dispose(); live3d.delete(gb); }   // rows replaced by a new reading
  const gb = glyphBox(canvas);
  gb.bytes = bytes; gb.fmt = fmt;
  gb.box.classList.toggle('flat-only', !CAN_3D || fmt !== 2 || !bytes.length);
  if (gb.on) { if (fmt !== 2 || !bytes.length) toggle3d(gb); else gb.ctl && gb.ctl.setBytes(bytes); }
}
function sweep(gb, cls) { gb.box.classList.remove('sweep-in', 'sweep-out'); void gb.box.offsetWidth; gb.box.classList.add(cls); }
async function toggle3d(gb) {
  if (gb.busy) return;
  gb.busy = true;
  try {
    if (!gb.on) {
      gb.box.classList.add('loading');
      const api = await loadCrystals();
      // a fresh canvas every time: going flat hands the WebGL context back, and a canvas whose context was
      // released can never get one again (reusing it failed silently and hid the edge on the second tap)
      const fresh = gb.cv.cloneNode(false); gb.cv.replaceWith(fresh); gb.cv = fresh;
      gb.ctl = api.mount(gb.cv, { bytes: gb.bytes, bg: 'solid', fit: 1.14, shiftX: 0.055, bloom: 0.2, vivid: true, host: gb.box });
      gb.box.classList.remove('loading');
      if (!gb.ctl) throw new Error('no WebGL');
      live3d.add(gb);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));   // the first frame is drawn
      gb.on = true; sweep(gb, 'sweep-in'); gb.box.classList.add('is3d');
      gb.edge.setAttribute('aria-pressed', 'true'); gb.edge.setAttribute('aria-label', 'Show these glyphs flat');
    } else {
      gb.on = false; sweep(gb, 'sweep-out'); gb.box.classList.remove('is3d');
      gb.edge.setAttribute('aria-pressed', 'false'); gb.edge.setAttribute('aria-label', 'Show these glyphs in 3D');
      await new Promise(r => setTimeout(r, 700));   // let the fade finish before the 3D goes away
      if (!gb.on && gb.ctl) { gb.ctl.dispose(); gb.ctl = null; live3d.delete(gb); }
    }
  } catch (e) { gb.box.classList.remove('loading'); gb.box.classList.add('flat-only'); }
  gb.busy = false;
}

// three tools on tabs: read (default), draw, publish. The hash names the tool, so glyphbyte.dev/app/#publish
// opens straight onto publishing. The matches below the tools are shared by all three.
const TABS = { read: 'readSection', make: 'cairnSection', draw: 'bytesSection' };
function showTab(name, scroll = true) {
  if (name === 'publish') name = 'make';   // the tab's first name
  if (!TABS[name]) name = 'read';
  const leaving = !!sharedCode();   // from a shared code's page: the tools live at /app/, one step on in the history
  closeShare();
  for (const [k, id] of Object.entries(TABS)) { $(id).hidden = k !== name; $('tab-' + k).setAttribute('aria-selected', String(k === name)); }
  try {
    if (leaving) history.pushState(null, '', location.pathname.replace(/[^/]+\/?$/, '') + '#' + name);
    else if (location.hash.slice(1) !== name) history.replaceState(null, '', '#' + name);
  } catch (e) { /* a sandboxed frame may refuse; the tab still shows */ }
  if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
}
for (const k of Object.keys(TABS)) $('tab-' + k).addEventListener('click', () => showTab(k));

// ---------------------------------------------------------------- a shared code: glyphbyte.dev/app/<hex>
// The address can carry a code: /app/0f4a6cbb opens straight onto those bytes as floating 3D glyphs, with
// each glyph described underneath and a picture to download. Hex in pairs, 1 to 32 bytes, either case;
// ?v=1 draws the first alphabet (flat: the 3D glyphs are v2). The host sends every /app/<anything> to
// this page (vercel.json, site/src/htaccess); anything that is not a code gets a quiet explanation.
const SITE = 'https://www.glyphbyte.dev';
const onSite = window.top === window && /^https?:$/.test(location.protocol);
const shareLink = (hex, fmt) => `${onSite ? location.origin : SITE}/app/${hex}${fmt === 1 ? '?v=1' : ''}`;
function sharedCode() {
  if (!onSite) return null;
  const m = /^\/app\/([^/]+)\/?$/.exec(location.pathname);
  if (!m || m[1] === 'index.html') return null;
  let raw = m[1]; try { raw = decodeURIComponent(raw); } catch (e) { /* shown as it came */ }
  return { raw, hex: /^(?:[0-9a-fA-F]{2}){1,32}$/.test(raw) ? raw.toLowerCase() : '' };
}
// how a code is laid out: one row while it is short, then rows of up to 8 (4 on a phone). aspect is the
// shape of the box that grid fills, kept wide where one or two glyphs would otherwise tower
const PITCH = 1.42, EDGE = 0.6;   // as in site/three/crystals.js: a glyph's cell and the air around the grid
function gridFor(n, narrow) {
  const rows = narrow ? Math.ceil(n / 4) : Math.ceil(n / (n <= 12 ? 6 : 8)), cols = Math.ceil(n / rows);
  const fill = (cols * PITCH + EDGE) / (rows * PITCH + EDGE);
  return { cols, rows, aspect: narrow ? (rows === 1 ? Math.max(1.5, fill) : fill) : Math.max(2.2, fill) };
}
// the glyphs flat, as a centred grid `unit` pixels per cell around (cx, cy): the stand-in before the 3D is
// ready, and the whole show for v1 or without WebGL
function paintGrid(ctx, shapes, bytes, cols, unit, cx, cy) {
  const rows = Math.ceil(bytes.length / cols);
  bytes.forEach((b, i) => {
    const r = Math.floor(i / cols), c = i % cols, inRow = Math.min(cols, bytes.length - r * cols);
    drawCell(ctx, shapes, b, cx + (c - (inRow - 1) / 2) * PITCH * unit, cy + (r - (rows - 1) / 2) * PITCH * unit, unit, Math.max(2, unit * 0.045));
  });
}
const narrowQuery = matchMedia('(max-width: 560px)');
let share = null;   // {hex, fmt, ctl} while a shared code is on the page
function closeShare() {
  if (share && share.ctl) share.ctl.dispose();
  share = null;
  $('shareSection').hidden = true; $('relaySection').hidden = false; $('stage').classList.remove('is3d');
  document.title = 'GlyphByte reader';
}
function openShare(code) {
  for (const [k, id] of Object.entries(TABS)) { $(id).hidden = true; $('tab-' + k).setAttribute('aria-selected', 'false'); }
  $('shareSection').hidden = false; $('relaySection').hidden = true;
  $('shareOk').hidden = !code.hex; $('shareBad').hidden = !!code.hex;
  if (!code.hex) {
    if (share && share.ctl) share.ctl.dispose();
    share = null;
    const shown = code.raw.length > 40 ? code.raw.slice(0, 40) + '…' : code.raw;
    $('shareBadWhat').innerHTML = `<code>${esc(shown)}</code> is not one.`;
    document.title = 'No glyphs for that code · GlyphByte';
    return;
  }
  const fmt = new URLSearchParams(location.search).get('v') === '1' ? 1 : 2;
  if (share && share.hex === code.hex && share.fmt === fmt) return;
  if (code.raw !== code.hex) try { history.replaceState(null, '', location.pathname.replace(code.raw, code.hex) + location.search); } catch (e) { /* the page still shows */ }
  if (share && share.ctl) share.ctl.dispose();
  share = { hex: code.hex, fmt, ctl: null };
  document.querySelector(`input[name=sfmt][value="${fmt}"]`).checked = true;
  renderShare();
}
function renderShare() {
  const me = share, bytes = toBytes(me.hex), n = bytes.length, spaced = me.hex.match(/../g).join(' ');
  document.title = `${spaced} in glyphs · GlyphByte`;
  $('shareCount').textContent = `${n} byte${n === 1 ? '' : 's'} in glyphs`;
  $('shareHex').textContent = spaced;
  $('shareDescribe').innerHTML = bytes.map(b => `<li><code>${b.toString(16).padStart(2, '0')}</code> ${describe(b, me.fmt)}</li>`).join('');
  $('dlNote').hidden = true;
  const stage = $('stage'), g = gridFor(n, narrowQuery.matches), flat = $('stageFlat'), unit = 150;
  stage.style.aspectRatio = String(g.aspect);
  flat.width = Math.round((g.cols * PITCH + EDGE) * unit * 1.14); flat.height = Math.round((g.rows * PITCH + EDGE) * unit * 1.14);
  const ctx = flat.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, flat.width, flat.height);
  paintGrid(ctx, shapesFor(me.fmt), bytes, g.cols, unit, flat.width / 2, flat.height / 2);
  if (me.ctl) { me.ctl.dispose(); me.ctl = null; }
  stage.classList.remove('is3d');
  if (me.fmt !== 2 || !CAN_3D) return;
  loadCrystals().then(async api => {
    if (share !== me || me.fmt !== 2) return;
    // a fresh canvas for every session: one whose WebGL context was handed back can never get another
    const old = stage.querySelector('.s3d'), cv = old.cloneNode(false); old.replaceWith(cv);
    me.ctl = api.mount(cv, { bytes, bg: 'solid', fit: 1.04, bloom: 0.2, vivid: true, host: stage, max: 32 });
    if (!me.ctl) return;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));   // the first frame is drawn
    if (share === me && me.ctl) stage.classList.add('is3d'); else if (me.ctl) { me.ctl.dispose(); me.ctl = null; }
  }).catch(() => { /* the flat glyphs stay */ });
}
narrowQuery.addEventListener('change', () => { if (share) $('stage').style.aspectRatio = String(gridFor(share.hex.length / 2, narrowQuery.matches).aspect); });
for (const r of document.querySelectorAll('input[name=sfmt]')) r.addEventListener('change', () => {
  if (!share) return;
  share.fmt = +r.value;
  try { history.replaceState(null, '', location.pathname + (share.fmt === 1 ? '?v=1' : '')); } catch (e) { /* the page still shows */ }
  renderShare();
});
$('shareCopy').addEventListener('click', () => { if (share) copyText(shareLink(share.hex, share.fmt)); });
function toDraw(hex, fmt) {
  if (hex) {
    $('hex').value = hex;
    document.querySelector('input[name=nbytes][value="0"]').checked = true;   // every byte of it
    document.querySelector(`input[name=fmt][value="${fmt}"]`).checked = true;
    $('drawHint').textContent = HINTS[fmt]; renderEncode();
  }
  showTab('draw');
}
$('shareEdit').addEventListener('click', () => { if (share) toDraw(share.hex, share.fmt); });
$('shareBadDraw').addEventListener('click', () => toDraw('', 2));

// The picture: the 3D glyphs rendered once at 2000 pixels wide (not a copy of the screen), the code printed
// underneath, and the site's mark in the corner. v1 codes, and browsers without WebGL, get the flat glyphs
// on white in the same layout.
function drawMark(ctx, x, y, s, ink) {   // the glyphbyte mark, byte 0f, in a box s pixels square at (x, y)
  const grad = ctx.createLinearGradient(x, y, x + s, y + s);
  [[0, '#3fc6ff'], [.35, '#6d7bff'], [.65, '#b76bff'], [1, '#ff6fae']].forEach(([t, c]) => grad.addColorStop(t, c));
  ctx.lineWidth = s * 0.09; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = grad; ctx.beginPath(); ctx.rect(x, y, s, s); ctx.stroke();
  ctx.strokeStyle = ink;
  for (const st of SHAPES.icons[0].strokes) {
    ctx.beginPath();
    st.points.forEach((p, i) => { const px = x + s / 2 + p[0] * s * SHAPES.icon_scale, py = y + s / 2 + p[1] * s * SHAPES.icon_scale; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    if (st.closed) ctx.closePath();
    ctx.stroke();
  }
  ctx.fillStyle = grad;
  for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.arc(x + s / 2 + dx * SHAPES.dot_offset * s, y + s / 2 + dy * SHAPES.dot_offset * s, SHAPES.dot_radius * s * 1.1, 0, 2 * Math.PI); ctx.fill(); }
}
async function makePicture(me) {
  const bytes = toBytes(me.hex), n = bytes.length, W = 2000, g = gridFor(n, false);
  const band = Math.round(W / g.aspect), fs = g.cols > 6 ? 60 : 68, lh = Math.round(fs * 1.5), H = band + g.rows * lh + 150;
  let pic = me.fmt === 2 && me.ctl ? me.ctl.snapshot({ width: W, height: H, band }) : null;
  const dark = !!pic && matchMedia('(prefers-color-scheme: dark)').matches;
  if (!pic) {
    pic = document.createElement('canvas'); pic.width = W; pic.height = H;
    const c = pic.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    paintGrid(c, shapesFor(me.fmt), bytes, g.cols, Math.min(band / (g.rows * PITCH + EDGE), W / (g.cols * PITCH + EDGE)) / 1.1, W / 2, band / 2);
  }
  // the site's own faces if they are here (inside another app they are not, and system faces stand in)
  try { await Promise.all([document.fonts.load(`500 ${fs}px "JetBrains Mono"`), document.fonts.load('500 36px "Sora"')]); } catch (e) { /* system faces */ }
  const ctx = pic.getContext('2d'), ink = dark ? '#eef0ff' : '#0d0f1c', muted = dark ? '#8f94b5' : '#767b97';
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center'; ctx.fillStyle = ink;
  ctx.font = `500 ${fs}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  for (let r = 0; r < g.rows; r++) ctx.fillText(bytes.slice(r * g.cols, (r + 1) * g.cols).map(b => b.toString(16).padStart(2, '0')).join(' '), W / 2, band + fs * 0.6 + r * lh);
  const pad = 56, ms = 44;
  ctx.font = '500 36px "Sora", ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillStyle = muted;
  try { ctx.letterSpacing = '-1px'; } catch (e) { /* older browsers */ }
  ctx.fillText('glyphbyte.dev', W - pad, H - pad - 9);
  const tw = ctx.measureText('glyphbyte.dev').width;
  drawMark(ctx, W - pad - tw - 18 - ms, H - pad - ms, ms, ink);
  return pic;
}
let pictureUrl = '';
async function downloadPicture() {
  const me = share, btn = $('dlBtn'), note = $('dlNote');
  if (!me || btn.disabled) return;
  btn.disabled = true; note.hidden = true;
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));   // the button shows it is working first
  try {
    const pic = await makePicture(me), name = `glyphbyte-${me.hex}.png`;
    const blob = await new Promise(r => pic.toBlob(r, 'image/png'));
    if (!blob) throw new Error('no picture');
    if (pictureUrl) URL.revokeObjectURL(pictureUrl);
    pictureUrl = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = pictureUrl; a.download = name; a.rel = 'noopener';
    // a browser that cannot save a file from a link (some in-app browsers) gets the picture opened instead
    let saved = false;
    if ('download' in HTMLAnchorElement.prototype) { try { document.body.appendChild(a); a.click(); saved = true; } catch (e) { saved = false; } a.remove(); }
    if (!saved) { try { saved = !!window.open(pictureUrl, '_blank'); } catch (e) { saved = false; } }
    // the link stays for browsers that ignore a download without saying so
    note.innerHTML = `${saved ? `Saved as <code>${esc(name)}</code>.` : 'The picture is ready.'} <a href="${pictureUrl}" target="_blank" rel="noopener">Open the picture</a>`;
    note.className = 'muted';
  } catch (e) { note.textContent = 'Could not make the picture in this browser.'; note.className = 'warn'; }
  note.hidden = false; btn.disabled = false;
}
$('dlBtn').addEventListener('click', downloadPicture);

// which page this is: a shared code if the address has one, else the tool the hash names
function route() { const code = sharedCode(); if (code) openShare(code); else showTab(location.hash.slice(1), false); }
addEventListener('hashchange', route);
addEventListener('popstate', route);
if (!sharedCode()) showTab(location.hash.slice(1), false);   // a shared code opens at the end of this file, once everything it draws with exists
// Two ways in from glyphbyte.dev. The homepage's "Make my glyphs" puts the text in this tab's sessionStorage
// (gb-make) and the reader publishes it as soon as it loads: the person asked for it on the page before. A
// ?link=... address only fills the box and waits for a press, so a shared link can never publish for anyone.
let autoMake = false;
try {
  const h = JSON.parse(sessionStorage.getItem('gb-make') || 'null');
  sessionStorage.removeItem('gb-make');
  if (h && h.text && Date.now() - h.at < 60000) { $('cairnText').value = String(h.text).slice(0, 2000); autoMake = true; showTab('make', false); }
} catch (e) { /* no storage in a nostr shell */ }
try { const l = new URLSearchParams(location.search).get('link'); if (l && !autoMake) { $('cairnText').value = l.slice(0, 2000); showTab('make', false); } } catch (e) { /* no query in a shell */ }

// what the box holds: raw hex, or a NIP-19 entity (npub, note, nevent, nprofile, naddr), optionally nostr:-prefixed
function parseEntry(raw) {
  const v = raw.trim().replace(/^nostr:/i, '');
  if (/^(npub|note|nevent|nprofile|naddr)1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+$/i.test(v)) {
    try { const d = decodeEntity(v); return { hex: d.hex, entity: d }; } catch (e) { return { hex: '', entity: null, error: `${v.slice(0, 6)}…: ${e.message}` }; }
  }
  return { hex: hexClean(v), entity: null };
}
function drawFormat() { const r = document.querySelector('input[name=fmt]:checked'); return r ? +r.value : 2; }
const shapesFor = fmt => fmt === 1 ? SHAPES_V1 : SHAPES;
const HINTS = {
  2: 'Draw a square frame, the icon upright and small in the middle, and the corner dots so they touch nothing. Underline the row and put a fat dot at the start of the underline, about a quarter of a frame across.',
  1: 'Format v1: draw each pictogram rotated as shown inside its square or circle frame, filled ones scribbled solid. Underline the row and put a fat dot at the start of the underline. The reader still reads v1; v2 is easier to draw.',
};
function nBytes() { const r = document.querySelector('input[name=nbytes]:checked'); return r ? +r.value : 6; }
function currentPrefix() {
  const { hex } = parseEntry($('hex').value); const n = nBytes();
  return n ? hex.slice(0, 2 * n) : hex;
}
function renderEncode() {
  const { hex, entity, error } = parseEntry($('hex').value); const n = nBytes(), h = n ? hex.slice(0, 2 * n) : hex;
  const note = $('entity');
  if (error) { note.className = 'warn'; note.textContent = error; }
  else if (entity) {
    const what = entity.type === 'npub' || entity.type === 'nprofile' ? 'pubkey' : entity.type === 'naddr' ? "author's pubkey (an naddr has no event id)" : 'event id';
    note.className = 'muted';
    note.innerHTML = `${entity.type}: ${what} <code>${esc(hex.slice(0, 16))}…</code>, drawing the first ${h.length / 2} bytes` + (entity.relays.length ? ` · relay hint <button id="useHint" data-relay="${esc(entity.relays[0])}">${esc(entity.relays[0])}</button>` : '');
    const b = $('useHint'); if (b) b.addEventListener('click', () => { $('relay').value = b.dataset.relay; $('relay').dispatchEvent(new Event('input')); });
  } else { note.className = 'muted'; note.textContent = hex.length > 2 * n && n ? `drawing the first ${n} of ${hex.length / 2} bytes` : ''; }
  $('copyLinkBtn').disabled = h.length < 2;
  if (h.length < 2) { $('row').hidden = true; $('describe').innerHTML = ''; return; }
  const bytes = toBytes(h), fmt = drawFormat();
  drawRow($('row'), shapesFor(fmt), bytes, 140); $('row').hidden = false; setGlyphRow($('row'), bytes, fmt);
  $('describe').innerHTML = bytes.map(b => `<li><code>${b.toString(16).padStart(2, '0')}</code> ${describe(b, fmt)}</li>`).join('');
}
let timer; $('hex').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(renderEncode, 200); });
$('copyLinkBtn').addEventListener('click', () => { const h = currentPrefix().slice(0, 64); if (h.length >= 2) copyText(shareLink(h.slice(0, h.length & ~1), drawFormat())); });
$('sheetBtn').addEventListener('click', () => { const c = $('sheet'); drawSheet(c, shapesFor(drawFormat()), 56); c.hidden = !c.hidden; });
for (const r of document.querySelectorAll('input[name=fmt]')) r.addEventListener('change', () => {
  $('drawHint').textContent = HINTS[drawFormat()]; renderEncode();
  if (!$('sheet').hidden) drawSheet($('sheet'), shapesFor(drawFormat()), 56);
});

// Photo: one button. On a touch device it opens a small menu, because some phone browsers (Brave on
// Android) offer only files for a plain image picker; "take a photo" asks for the camera explicitly.
// With a mouse there is no camera to offer, so the button opens the file dialog directly.
const closePhotoMenu = () => { $('photoMenu').hidden = true; $('photoBtn').setAttribute('aria-expanded', 'false'); };
$('photoBtn').addEventListener('click', () => {
  if (!matchMedia('(pointer: coarse)').matches) { $('file').click(); return; }
  const m = $('photoMenu'); m.hidden = !m.hidden; $('photoBtn').setAttribute('aria-expanded', String(!m.hidden));
});
document.addEventListener('click', e => { if (!e.target.closest('.picker')) closePhotoMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closePhotoMenu(); });
for (const id of ['file', 'fileCam']) $(id).addEventListener('change', () => { closePhotoMenu(); const f = $(id).files[0]; $(id).value = ''; readFile(f); });
// on a computer: drop an image on the zone, or paste one from the clipboard anywhere on the page
if (!matchMedia('(pointer: coarse)').matches) $('dropHint').textContent = 'Click to choose, or drop or paste an image here.';
for (const t of ['dragenter', 'dragover']) $('photoBtn').addEventListener(t, e => { e.preventDefault(); $('photoBtn').classList.add('over'); });
for (const t of ['dragleave', 'drop']) $('photoBtn').addEventListener(t, () => $('photoBtn').classList.remove('over'));
$('photoBtn').addEventListener('drop', e => { e.preventDefault(); const f = Array.from(e.dataTransfer.files || []).find(x => /^image\//.test(x.type)); if (f) readFile(f); });
document.addEventListener('paste', e => {
  if (e.target.closest && e.target.closest('textarea, input')) return;
  const f = Array.from((e.clipboardData && e.clipboardData.files) || []).find(x => /^image\//.test(x.type));
  if (f) { e.preventDefault(); showTab('read'); readFile(f); }
});
async function readFile(f) {
  if (!f) return;
  $('busy').hidden = false; $('result').innerHTML = ''; $('readFound').hidden = true;
  try {
    let bmp;
    try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch (e) { bmp = await createImageBitmap(f); }
    const m = Math.max(bmp.width, bmp.height), s = Math.min(1, 1600 / m);
    const cv = $('photo'); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
    const ctx = cv.getContext('2d'); ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    await new Promise(r => setTimeout(r, 20));
    const t0 = performance.now();
    const res = readImage(toGray(img.data, cv.width, cv.height), cv.width, cv.height, MODELS, { rgba: img.data });
    show(res, Math.round(performance.now() - t0));
    drawDetection(ctx, res.detection); cv.hidden = false;
  } catch (e) { $('result').innerHTML = `<p class="warn">could not read that image: ${e}</p>`; }
  $('busy').hidden = true;
}

function show(d, ms) {
  let h = '';
  if (!d.sequences.length) h += `<p class="warn">no glyphs found</p>`;
  else {
    h += `<div class="best"><div class="k">Most likely</div><div class="v"><code class="big">${d.best}</code><span class="muted">${d.format === 1 ? 'format v1 · ' : ''}read in ${ms} ms</span></div><canvas id="bestRow" class="render glyphs"></canvas></div>`;
    if (d.sequences.length > 1) h += `<p class="muted">Not sure about some glyphs. Pick the reading that matches what you see, or query all of them:</p>`;
    h += `<div class="seq">` + d.sequences.map(s => `<button data-hex="${s.hex}" data-fmt="${s.format}" title="draw this reading">${s.hex} <span class="muted">${Math.round(s.p * 100)}%${s.format !== d.format ? ' v' + s.format : ''}</span></button>`).join('') + `</div>`;
    h += `<ol class="symbols">` + d.reads.map(r => { const alts = r.candidates.slice(1).map(([b, p]) => `${describe(b, d.format)} (${Math.round(p * 100)}%)`).join('; ');
      return `<li><code>${r.byte.toString(16).padStart(2, '0')}</code> ${describe(r.byte, d.format)} <span class="muted">${Math.round(r.p * 100)}%</span>${alts ? `<div class="alts">or ${alts}</div>` : ''}</li>`; }).join('') + `</ol>`;
  }
  h += d.warnings.map(w => `<p class="warn">${w}</p>`).join('');
  $('result').innerHTML = h;
  if (d.sequences.length) { drawRow($('bestRow'), shapesFor(d.format), toBytes(d.best), 110); setGlyphRow($('bestRow'), toBytes(d.best), d.format); runLookup(d.sequences.map(s => s.hex)); }
  // tapping a reading shows it drawn, in the format it was read in
  for (const b of $('result').querySelectorAll('button[data-hex]')) b.addEventListener('click', () => {
    $('hex').value = b.dataset.hex; const fr = document.querySelector(`input[name=fmt][value="${b.dataset.fmt}"]`); if (fr) fr.checked = true;
    $('drawHint').textContent = HINTS[drawFormat()]; renderEncode();
    for (const o of $('result').querySelectorAll('button[data-hex]')) o.classList.toggle('picked', o === b);
    showTab('draw');
  });
}


// ---------------------------------------------------------------- relay lookup
let lastCandidates = [], profiles = {};
const nappletRelay = () => (typeof window !== 'undefined' && window.napplet && window.napplet.relay) ? window.napplet.relay : null;
const relayUrl = () => $('relay').value.trim();
$('lookupHexBtn').addEventListener('click', () => { const h = currentPrefix(); if (h.length >= 2) runLookup([h]); });
for (const r of document.querySelectorAll('input[name=nbytes]')) r.addEventListener('change', renderEncode);


// the answer shows inside the tool that asked: under the photo box (Read) or under Look it up (Draw)
function foundSlot() {
  const here = !$('bytesSection').hidden ? 'drawFound' : 'readFound', other = here === 'drawFound' ? 'readFound' : 'drawFound';
  $(here).querySelector('.slot').appendChild($('lookup'));
  $(here).hidden = false; $(other).hidden = true;
  return $(here);
}
async function runLookup(candidates) {
  lastCandidates = candidates;
  const found = foundSlot(), box = $('lookup'); box.innerHTML = `<p class="muted"><span class="spin" style="display:inline-block;vertical-align:-3px;margin-right:8px"></span>Looking it up…</p>`;
  const opts = { relay: relayUrl(), nappletRelay: nappletRelay() };
  // the relay in the box, plus the others glyphbyte has published to, all at once; results merged by id
  const relays = Array.from(new Set([relayUrl(), ...LOOKUP_RELAYS]));
  const all = await Promise.all(relays.map(u => lookup(candidates, { ...opts, relay: u })));
  const seenId = new Set(), r = { events: [], notices: [], error: all.every(x => x.error) ? all[0].error : undefined, via: all[0].via };
  for (const x of all) { for (const ev of x.events) if (!seenId.has(ev.id)) { seenId.add(ev.id); r.events.push(ev); } }
  // grain answers every prefix query with the same notice; it says nothing a reader needs
  r.notices = all[0].notices.filter(n => !/matched as prefixes/.test(n));
  if (lastCandidates !== candidates) return;
  const authors = Array.from(new Set(r.events.map(e => e.pubkey)));
  for (const ev of r.events) if (ev.kind === 0 && (!profiles[ev.pubkey] || profiles[ev.pubkey].created_at < ev.created_at)) profiles[ev.pubkey] = ev;
  const missing = authors.filter(pk => !profiles[pk]);
  if (missing.length) Object.assign(profiles, await fetchProfiles(missing, opts));
  if (lastCandidates !== candidates) return;
  let h = '';
  if (r.error) h += `<p class="warn">Could not reach the lookup server: ${esc(r.error)}</p>`;
  for (const n of r.notices) h += `<p class="warn">server: ${esc(n)}</p>`;
  if (!r.events.length && !r.error) h += `<p class="muted">Nothing found for ${candidates.length > 1 ? `any of the ${candidates.length} readings` : 'those glyphs'}. Check them, or try another photo.</p>`;
  const seenPk = new Set(), items = [];
  for (const ev of r.events.filter(e => e.kind === CAIRN_KIND).sort((a, b) => b.created_at - a.created_at)) items.push(ev);
  for (const ev of r.events.filter(e => e.kind === 0).sort((a, b) => b.created_at - a.created_at)) { if (!seenPk.has(ev.pubkey)) { seenPk.add(ev.pubkey); items.push(ev); } }
  for (const ev of r.events.filter(e => e.kind !== 0 && e.kind !== CAIRN_KIND).sort((a, b) => b.created_at - a.created_at).slice(0, 30)) items.push(ev);
  h += items.map((ev, i) => eventCard(ev, i, candidates)).join('');
  if (r.events.length) h += `<p class="muted">${r.events.length} match${r.events.length === 1 ? '' : 'es'} from ${relays.length} server${relays.length === 1 ? '' : 's'}</p>`;
  box.innerHTML = h;
  window.__events = items;
  if (items.length) found.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function profileOf(pk) { const ev = profiles[pk]; if (!ev) return {}; try { return JSON.parse(ev.content || '{}'); } catch (e) { return {}; } }
// a cairn shows as the link it carries: the website first, the full link, and a button. Never opened by itself.
function linkCard(ev, i, candidates, url) {
  const m = matchPrefix(ev, candidates), note = String(ev.content || '').split(/\s+/).filter(t => t !== url).join(' ').trim();
  return `<div class="ev link" data-i="${i}">
    <button class="dots" data-menu="${i}" aria-label="more"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg></button>
    <div class="k">These glyphs reveal…</div>
    <div class="host">${esc(hostOf(url))}</div>
    <div class="url">${esc(url)}</div>
    ${note ? `<div class="body">${esc(note.slice(0, 280))}</div>` : ''}
    <div class="row" style="margin-bottom:0"><a class="open" href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow">Open ${esc(hostOf(url))}</a>${m ? `<span class="muted">matches <code>${m.prefix}</code></span>` : ''}</div>
  </div>`;
}
// a text cairn shows its text, as plain text: it has no destination
function textCard(ev, i, candidates, text) {
  const m = matchPrefix(ev, candidates);
  return `<div class="ev link" data-i="${i}">
    <button class="dots" data-menu="${i}" aria-label="more"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg></button>
    <div class="k">These glyphs reveal…</div>
    <div class="said">${esc(text.slice(0, 2000))}</div>
    <div class="row" style="margin-bottom:0"><button data-copytext="${i}">Copy the text</button>${m ? `<span class="muted">matches <code>${m.prefix}</code></span>` : ''}</div>
  </div>`;
}
document.addEventListener('click', e => { const b = e.target.closest('button[data-copytext]'); if (b) copyText(window.__events[+b.dataset.copytext].content || ''); });
function eventCard(ev, i, candidates) {
  if (ev.kind === CAIRN_KIND) { const v = validateCairn(ev); if (v.ok) return v.url ? linkCard(ev, i, candidates, v.url) : textCard(ev, i, candidates, v.text); }
  const pr = profileOf(ev.pubkey), m = matchPrefix(ev, candidates), when = new Date(ev.created_at * 1000).toLocaleString();
  const name = pr.display_name || pr.name || ev.pubkey.slice(0, 12) + '…';
  const pic = pr.picture ? `<img src="${esc(String(pr.picture))}" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : `<div style="width:44px;height:44px;border-radius:50%;background:var(--card);flex:none"></div>`;
  const body = ev.kind === 0 ? `<span class="sub">${esc(pr.about || '')}</span>` : esc(String(ev.content || '').slice(0, 400));
  return `<div class="ev" data-i="${i}">
    <div class="head">${pic}<div><div class="name">${esc(name)}</div><div class="sub">${pr.nip05 ? esc(pr.nip05) + ' · ' : ''}${when}</div></div></div>
    <button class="dots" data-menu="${i}" aria-label="more"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg></button>
    <div class="body"><span class="kind">kind ${esc(String(ev.kind))}${ev.kind === 0 ? ' profile' : ''}</span>${body}</div>
    ${m ? `<div class="ok" style="font-size:13px">matches <code>${m.prefix}</code> by ${m.how}</div>` : ''}
  </div>`;
}

document.addEventListener('click', e => {
  const open = document.querySelector('.ev .menu'); if (open && !open.contains(e.target)) open.remove();
  const b = e.target.closest('button[data-menu]'); if (!b) return;
  const ev = window.__events[+b.dataset.menu], card = b.closest('.ev'), d = dTag(ev), relays = [relayUrl()];
  const menu = document.createElement('div'); menu.className = 'menu';
  const items = [
    ['copy event id', () => copyText(ev.id)],
    ['copy nevent (with relay hint)', () => copyText(nevent(ev.id, { relays, author: ev.pubkey, kind: ev.kind }))],
    isAddressable(ev.kind) ? ['copy naddr (with relay hint)', () => copyText(naddr(ev.kind, ev.pubkey, d, { relays }))] : null,
    ['copy pubkey (hex)', () => copyText(ev.pubkey)],
    ['copy npub', () => copyText(npub(ev.pubkey))],
    ['copy content', () => copyText(ev.content || '')],
    ['copy raw event', () => copyText(JSON.stringify(ev))],
    ['view raw event', () => showModal(`kind ${ev.kind} · ${ev.id.slice(0, 16)}…`, JSON.stringify(ev, null, 2))],
  ].filter(Boolean);
  for (const [label, fn] of items) { const bt = document.createElement('button'); bt.textContent = label; bt.addEventListener('click', ev2 => { ev2.stopPropagation(); menu.remove(); fn(); }); menu.appendChild(bt); }
  card.appendChild(menu); e.stopPropagation();
});
function dTag(ev) { const t = (ev.tags || []).find(t => t[0] === 'd'); return t ? (t[1] || '') : ''; }
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('copied'); }
  catch (e) { showModal('copy this', text); }
}
function toast(msg) { const t = document.createElement('div'); t.textContent = msg; t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:8px 14px;border-radius:8px;z-index:30;font-size:14px'; document.body.appendChild(t); setTimeout(() => t.remove(), 1200); }
function showModal(title, body) { $('modalTitle').textContent = title; $('modalBody').textContent = body; $('modal').hidden = false; }
$('modalClose').addEventListener('click', () => { $('modal').hidden = true; });
$('modal').addEventListener('click', e => { if (e.target === $('modal')) $('modal').hidden = true; });

// ---------------------------------------------------------------- make glyphs: publish a cairn
// What a person types becomes a kind 1738 cairn (spec/CAIRN.md): with a link, a link cairn that opens
// it; without one, a text cairn that carries the text itself. Either way it is signed with a key made for it and forgotten right after, published
// to DEFAULT_RELAY, looked up again by its first 6 bytes, and drawn in "Bytes to glyphs".
// The signer is a separate script (BigInt): a browser that cannot run it still gets the reader.
$('cairnRelay').textContent = DEFAULT_RELAY;
const hostOf = u => { try { return new URL(u).host; } catch (e) { return u; } };
const cannotPublish = nappletRelay() ? 'Making glyphs for a link works on glyphbyte.dev/app, not inside a nostr app.'
  : (typeof signEvent !== 'function' || typeof BigInt !== 'function' || !(window.crypto && crypto.subtle))
    ? 'This browser is too old to make glyphs for a link. Reading still works.' : '';
let cairnPick = '', cairnBusy = false;
function cairnUrl(urls) { return urls.includes(cairnPick) ? cairnPick : urls[0] || ''; }
function renderCairnInfo() {
  const text = $('cairnText').value, { urls, content, blank } = parseCairnText(text), url = cairnUrl(urls), info = $('cairnInfo');
  if (cannotPublish) info.innerHTML = `<p class="warn">${esc(cannotPublish)}</p>`;
  else if (blank) info.innerHTML = '';
  else if (!urls.length) info.innerHTML = `<p class="muted">No link, so the glyphs will lead to this text itself. Add a link that starts with https:// to make glyphs that open it.</p>`;
  else if (urls.length === 1) info.innerHTML = `<p class="dest">Opens <b>${esc(hostOf(url))}</b> <code>${esc(url)}</code></p>`;
  else info.innerHTML = `<p class="muted" style="margin-bottom:2px">Which link should the glyphs open?</p>` + urls.map(u =>
    `<label class="pick"><input type="radio" name="cairnUrl" value="${esc(u)}"${u === url ? ' checked' : ''}><span><b>${esc(hostOf(u))}</b> <code>${esc(u)}</code></span></label>`).join('');
  if (!cannotPublish && !blank && content !== text.trim()) info.innerHTML += `<p class="muted dest">Saved as <code>${esc(content)}</code>, tidied so that every link stands on its own.</p>`;
  for (const r of info.querySelectorAll('input[name=cairnUrl]')) r.addEventListener('change', () => { cairnPick = r.value; });
  $('cairnBtn').textContent = 'Make glyphs';
  $('cairnBtn').disabled = !!cannotPublish || cairnBusy || blank;
  $('cairnText').readOnly = !!cannotPublish || cairnBusy;   // what is being published cannot change under it
}
$('cairnText').addEventListener('input', renderCairnInfo);
$('cairnBtn').addEventListener('click', publishText);
renderCairnInfo();
if (autoMake && !$('cairnBtn').disabled) setTimeout(publishText, 0);   // after the rest of the page has wired up

async function publishText() {
  const { urls, content, blank } = parseCairnText($('cairnText').value), url = cairnUrl(urls);
  if (cannotPublish || blank || cairnBusy) return;
  const st = $('cairnStatus'), relay = DEFAULT_RELAY, say = (cls, msg) => { st.className = cls; st.textContent = msg; };
  const opts = { relay, nappletRelay: nappletRelay() };
  cairnBusy = true; renderCairnInfo(); $('cairnResult').innerHTML = '';
  let sk = null, published = null;
  try {
    const tpl = cairnTemplate(url, content), check = validateCairn(tpl);
    if (!check.ok) throw new Error(url || !contentUrls(content).length ? check.errors.join('; ') : 'the text has something that looks like an unfinished link; finish it or remove it');
    say('muted', 'Making…');
    sk = generateSecretKey();
    const ev = await signEvent(tpl, sk);
    sk.fill(0);   // the key's only job is done; nothing keeps it
    say('muted', 'Saving…');
    const sent = await publishEvent(ev, opts);
    if (!sent.ok && sent.answered) throw new Error(`the server refused it${sent.message ? ': ' + sent.message : ''}`);
    say('muted', 'Checking it can be found…');
    const back = await lookup([ev.id.slice(0, 2 * CAIRN_MIN_BYTES)], opts), found = back.events.some(e => e.id === ev.id);
    // no OK (timeout, dropped connection): the relay may still have stored it, and only finding it tells
    if (!sent.ok && !found) throw new Error(`${sent.message}, and the server does not have it, so nothing was saved`);
    published = ev;
    say('muted', '');
    $('cairnText').value = ''; cairnPick = '';
    cairnBusy = false; renderCairnInfo();   // before showPublished scrolls, so nothing above the card moves
    showPublished(ev, url, found, relay);
  } catch (e) {
    say('warn', published ? `Saved (id ${published.id.slice(0, 12)}…), but the page failed to show it: ${e.message || e}`
      : `Not saved: ${e.message || e}`);
  } finally {
    if (sk) sk.fill(0);
    cairnBusy = false; renderCairnInfo();
  }
}

// the card for what was just published, and its glyphs in "Bytes to glyphs" (at least 6 bytes: the
// minimum for a cairn, and the recommended prefix length for any event id)
function showPublished(ev, url, found, relay) {
  const prefix = ev.id.slice(0, 2 * CAIRN_MIN_BYTES), chars = Array.from(ev.content), n = 280;
  $('cairnResult').innerHTML = `<div class="ev">
    <div class="${found ? 'ok' : 'warn'}" style="font-size:14px">${found
      ? `Done. Draw these ${CAIRN_MIN_BYTES} glyphs and anyone can read them${url ? ' to open the link' : ' to see the text'}.`
      : `Saved, but the lookup cannot find it yet. Try reading the glyphs again in a minute.`}</div>
    <div class="body dest">${url ? `Opens <b>${esc(hostOf(url))}</b> <code>${esc(url)}</code>`
      : `Leads to the text <b>${esc(chars.slice(0, n).join(''))}${chars.length > n ? '…' : ''}</b>`}</div>
    <canvas id="cairnRow" class="render glyphs"></canvas>
    <div class="sub">id <code>${esc(prefix)}</code>${esc(ev.id.slice(2 * CAIRN_MIN_BYTES, 24))}…</div>
    <div class="row" style="margin-bottom:0"><button id="cairnDraw">Bigger, with a description</button><button id="cairnCopyId">Copy id</button><button id="cairnCopyNevent">Copy nevent</button></div>
  </div>`;
  $('cairnCopyId').addEventListener('click', () => copyText(ev.id));
  $('cairnCopyNevent').addEventListener('click', () => copyText(nevent(ev.id, { relays: [relay], author: ev.pubkey, kind: ev.kind })));
  $('cairnDraw').addEventListener('click', () => showTab('draw'));
  drawRow($('cairnRow'), SHAPES, toBytes(prefix), 110); setGlyphRow($('cairnRow'), toBytes(prefix), 2);
  $('hex').value = ev.id;
  if (nBytes() && nBytes() < CAIRN_MIN_BYTES) { const r = document.querySelector(`input[name=nbytes][value="${CAIRN_MIN_BYTES}"]`); if (r) r.checked = true; }
  renderEncode();
  $('cairnResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------------------------------------------------------------- relay capability probe
let probeTimer, probeSeq = 0;
async function probe() {
  const url = relayUrl(), seq = ++probeSeq, st = $('relayStatus');
  if (!/^wss?:\/\//.test(url)) { st.textContent = ''; return; }
  st.className = 'muted'; st.textContent = 'checking…';
  const r = await probeRelay(url, { nappletRelay: nappletRelay() });
  if (seq !== probeSeq) return;
  if (r.ok) { st.className = 'ok'; st.textContent = 'ready'; }
  else if (r.ids === 'rejected' || r.authors === 'rejected') { st.className = 'bad'; st.textContent = `this relay rejects partial queries${r.detail ? ': ' + r.detail.replace(/^CLOSED: /, '') : ''}`; }
  else if (r.ids === 'ignored' || r.authors === 'ignored') { st.className = 'bad'; st.textContent = 'this server answered, but not to short ids (exact matches only), so rows cannot be looked up on it'; }
  else { st.className = 'warn'; st.textContent = `could not check this server: ${r.detail}`; }
}
$('relay').addEventListener('input', () => { clearTimeout(probeTimer); probeTimer = setTimeout(probe, 700); });
probe();
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
if (sharedCode()) route();
