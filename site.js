// NOTE: SALT, ITERATIONS and the file format (16-byte IV, then AES-256-CBC of the zlib payload) match publish.py.
const SALT = 'pengliu916.github.io tutorials', ITERATIONS = 600000, STORE = 'tutorial-key';
const THEME_KEY = 'tut-theme', THEMES = ['auto', 'light', 'dark'], TITLES_KEY = 'tutorial-titles';

function currentTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return THEMES.includes(t) ? t : 'auto';
  } catch {
    return 'auto';
  }
}

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  return theme;
}

function initTheme() {
  return applyTheme(currentTheme());
}

function cycleTheme() {
  const next = THEMES[(THEMES.indexOf(currentTheme()) + 1) % THEMES.length];
  try { localStorage.setItem(THEME_KEY, next); } catch {}
  return applyTheme(next);
}

function setSessionTitles(map) {
  try { sessionStorage.setItem(TITLES_KEY, JSON.stringify(map)); } catch {}
}

function getSessionTitle(slug) {
  try {
    const map = JSON.parse(sessionStorage.getItem(TITLES_KEY) || '{}');
    return map[slug] || '';
  } catch {
    return '';
  }
}

async function deriveKey(passphrase) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.trim()), 'PBKDF2', false, ['deriveBits']);
  const params = { name: 'PBKDF2', salt: new TextEncoder().encode(SALT), iterations: ITERATIONS, hash: 'SHA-256' };
  return new Uint8Array(await crypto.subtle.deriveBits(params, base, 256));
}

function storedKey() {
  try {
    const hex = localStorage.getItem(STORE);
    return hex && hex.length === 64 ? Uint8Array.from(hex.match(/../g), h => parseInt(h, 16)) : null;
  } catch {
    return null;
  }
}

function storeKey(raw) {
  localStorage.setItem(STORE, Array.from(raw, b => b.toString(16).padStart(2, '0')).join(''));
}

function clearKey() {
  try { localStorage.removeItem(STORE); } catch {}
  try { sessionStorage.removeItem(TITLES_KEY); } catch {}
}

function nextFrame() {
  // setTimeout(0) instead of requestAnimationFrame so background tabs and occluded views still finish decrypting.
  return new Promise(resolve => setTimeout(resolve, 0));
}

async function readStream(response, onChunk) {
  const total = Number(response.headers.get('content-length')) || 0;
  if (!onChunk || !response.body || !response.body.getReader) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (onChunk) onChunk(buf.byteLength, total || buf.byteLength);
    return buf;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onChunk(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return out;
}

async function decryptBytes(url, raw, onProgress) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const data = await readStream(response, onProgress ? (loaded, total) => onProgress({ stage: 'fetch', loaded, total }) : null);
  if (data.byteLength < 32) return null;
  if (onProgress) { onProgress({ stage: 'decrypt' }); await nextFrame(); }
  const key = await crypto.subtle.importKey('raw', raw, 'AES-CBC', false, ['decrypt']);
  try {
    const packed = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: data.slice(0, 16) }, key, data.slice(16));
    if (onProgress) { onProgress({ stage: 'inflate' }); await nextFrame(); }
    const inflated = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
    return new Uint8Array(inflated);
  } catch {
    return null;
  }
}

async function decrypt(url, raw, onProgress) {
  const bytes = await decryptBytes(url, raw, onProgress);
  return bytes ? new TextDecoder().decode(bytes) : null;
}

function fmtMB(bytes) {
  return (bytes / 1e6).toFixed(bytes >= 1e7 ? 1 : 2) + ' MB';
}

async function openPage() {
  initTheme();
  const raw = storedKey();
  const redirectToUnlock = () => {
    clearKey();
    location.replace('/?next=' + encodeURIComponent(location.pathname + location.hash));
  };
  if (!raw) return redirectToUnlock();

  const slug = location.pathname.split('/').filter(Boolean).pop() || '';
  const heading = document.getElementById('ld-title');
  const slugEl = document.getElementById('ld-slug');
  const bar = document.getElementById('ld-bar');
  const label = document.getElementById('ld-label');
  const bytesEl = document.getElementById('ld-bytes');
  const errEl = document.getElementById('ld-error');
  const retryEl = document.getElementById('ld-retry');
  const s1 = document.getElementById('ld-s1'), s2 = document.getElementById('ld-s2'), s3 = document.getElementById('ld-s3');

  const cachedTitle = getSessionTitle(slug);
  if (heading) heading.textContent = cachedTitle || slug || 'Tutorial';
  if (slugEl) slugEl.textContent = slug ? `${slug}/page.enc` : 'page.enc';

  const setStep = (el, state, text) => {
    if (!el) return;
    el.dataset.state = state;
    const val = el.querySelector('.val');
    if (val && text !== undefined) val.textContent = text;
  };

  let page;
  try {
    page = await decrypt('page.enc', raw, info => {
      if (info.stage === 'fetch') {
        const pct = info.total ? Math.min(82, Math.round((info.loaded / info.total) * 82)) : 45;
        if (bar) bar.style.width = pct + '%';
        if (label) label.textContent = 'Streaming encrypted page…';
        const showPct = info.total ? Math.min(100, Math.round((info.loaded / info.total) * 100)) + '%' : '';
        if (bytesEl) bytesEl.textContent = info.total ? `${fmtMB(info.loaded)} / ${fmtMB(info.total)} · ${showPct}` : fmtMB(info.loaded);
        setStep(s1, 'now', showPct || fmtMB(info.loaded));
      } else if (info.stage === 'decrypt') {
        if (bar) bar.style.width = '88%';
        if (label) label.textContent = 'Decrypting AES-256-CBC…';
        setStep(s1, 'done', 'done');
        setStep(s2, 'now', 'running');
      } else if (info.stage === 'inflate') {
        if (bar) bar.style.width = '95%';
        if (label) label.textContent = 'Inflating HTML…';
        setStep(s2, 'done', 'done');
        setStep(s3, 'now', 'running');
      }
    });
  } catch (error) {
    if (label) label.textContent = 'Could not load tutorial.';
    if (errEl) { errEl.textContent = error.message; errEl.hidden = false; }
    if (retryEl) retryEl.hidden = false;
    return;
  }

  if (!page) return redirectToUnlock();
  if (bar) bar.style.width = '100%';
  if (label) label.textContent = 'Rendering tutorial…';
  setStep(s3, 'done', 'ready');
  await nextFrame();
  document.open();
  document.write(page);
  document.close();
}
