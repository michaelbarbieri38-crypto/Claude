// Progress is kept in this browser, and mirrored to the viewer's private
// database row when the page has one, so it follows them between devices.
(function (root) {
  const CD = (root.CD = root.CD || {});
  const KEY = 'cornerdesk.save.v1';
  const PREF = 'cornerdesk.prefs.v1';
  let ref = null, pending = null, busy = false, cloudState = 'off', mem = null;

  const read = k => { try { return JSON.parse(root.localStorage.getItem(k)); } catch (e) { return null; } };
  const write = (k, v) => { try { root.localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

  function local() { return mem || read(KEY); }
  // Make a copy from another device the current save.
  function adopt(wrap) { mem = wrap; write(KEY, wrap); }

  // wrap = { ts, state } where state is null after a reset.
  function store(state) {
    const wrap = { ts: Date.now(), state };
    mem = wrap;
    write(KEY, wrap);
    pending = wrap;
    flush();
  }

  async function flush() {
    if (!ref || busy || !pending) return;
    busy = true;
    const w = pending; pending = null;
    try {
      await ref.set({ ts: w.ts, json: JSON.stringify(w.state) });
      cloudState = 'on';
    } catch (e) {
      cloudState = 'error';
    }
    busy = false;
    if (pending) setTimeout(flush, 800);
  }

  // Resolves with the cloud copy if it is newer than the local one, else null.
  async function connect() {
    try {
      if (!root.claude || !root.claude.use) return null;
      const [db, user] = await Promise.all([root.claude.use('db'), root.claude.use('user')]);
      if (!db || !user) return null;
      const id = await user.id();
      if (!id) return null;
      const doc = db.doc(`data/users/${id}/save`);
      const snap = await doc.get();
      ref = doc;
      cloudState = 'on';
      const mine = local();
      if (snap.exists) {
        const d = snap.data();
        if (!mine || d.ts > mine.ts) return { ts: d.ts, state: JSON.parse(d.json) };
      }
      if (mine) { pending = mine; flush(); }
      return null;
    } catch (e) {
      cloudState = 'error';
      return null;
    }
  }

  // A text code the player can copy somewhere safe.
  function encode(state) {
    const bytes = new TextEncoder().encode(JSON.stringify(state));
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return 'CD1.' + btoa(s);
  }
  function decode(code) {
    const m = String(code).trim().match(/^CD1\.([A-Za-z0-9+/=\s]+)$/);
    if (!m) return null;
    try {
      const s = atob(m[1].replace(/\s/g, ''));
      return JSON.parse(new TextDecoder().decode(Uint8Array.from(s, c => c.charCodeAt(0))));
    } catch (e) { return null; }
  }

  CD.save = {
    local, store, adopt, connect, encode, decode,
    prefs: () => read(PREF) || {},
    setPrefs: p => write(PREF, p),
    cloud: () => cloudState
  };
})(typeof window !== 'undefined' ? window : globalThis);
