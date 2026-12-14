// NOTE: SALT, ITERATIONS and the file format (16-byte IV, then AES-256-CBC of the zlib text) match publish.py.
const SALT = 'pengliu916.github.io tutorials', ITERATIONS = 600000, STORE = 'tutorial-key';

async function deriveKey(passphrase) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.trim()), 'PBKDF2', false, ['deriveBits']);
  const params = {name: 'PBKDF2', salt: new TextEncoder().encode(SALT), iterations: ITERATIONS, hash: 'SHA-256'};
  return new Uint8Array(await crypto.subtle.deriveBits(params, base, 256));
}

function storedKey() {
  const hex = localStorage.getItem(STORE);
  return hex ? Uint8Array.from(hex.match(/../g), h => parseInt(h, 16)) : null;
}

function storeKey(raw) {
  localStorage.setItem(STORE, Array.from(raw, b => b.toString(16).padStart(2, '0')).join(''));
}

async function decrypt(url, raw) {
  const response = await fetch(url, {cache: 'no-cache'});
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  const key = await crypto.subtle.importKey('raw', raw, 'AES-CBC', false, ['decrypt']);
  try {
    const packed = await crypto.subtle.decrypt({name: 'AES-CBC', iv: data.slice(0, 16)}, key, data.slice(16));
    return await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
  } catch {
    return null;
  }
}

async function openPage() {
  const raw = storedKey(), page = raw && await decrypt('page.enc', raw);
  if (!page) {
    localStorage.removeItem(STORE);
    location.replace('/?next=' + encodeURIComponent(location.pathname + location.hash));
    return;
  }
  document.open();
  document.write(page);
  document.close();
}
