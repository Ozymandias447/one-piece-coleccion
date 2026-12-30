(() => {
  'use strict';

  const TOTAL = 116;          // Tomos publicados en Japón (dic. 2026, tomo 116: 4 dic 2026)
  const ES_MAX = { ivrea: 111, planeta: 113 };
  const STORAGE_KEY = 'op_coleccion_v1';
  const THEME_KEY = 'op_tema_v1';
  const PIN_KEY = 'op_pin_v1';
  const UNLOCK_KEY = 'op_desbloqueado_v1';
  const PIN_SALT = 'op-coleccion-pin-v1';
  const SHARE_VERSION = 2;
  const EXTRA_ID = 0; // Tomo 00 · Wanted!
  const REPO = 'Ozymandias447/one-piece-coleccion';
  const COLLECTION_FILE = 'collection.json';
  const TOKEN_KEY = 'op_github_token_v1';
  const SYNC_KEY = 'op_synced_v1';

  const SAGA_COLORS = [
    [21, 'East Blue', '#4f83a3'],
    [35, 'Arabasta', '#d99b52'],
    [44, 'Skypiea', '#6fa39a'],
    [61, 'Water Seven', '#6d7fa8'],
    [66, 'Thriller Bark', '#8a6fa3'],
    [73, 'Marine Ford', '#c46b62'],
    [82, 'Hombres-Pez', '#5d9bb5'],
    [97, 'Dressrosa', '#d48c5b'],
    [101, 'Whole Cake Island', '#c48ca8'],
    [108, 'Wano', '#a96b6b'],
    [116, 'Saga Final', '#88a06b'],
  ];

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const esc = (str) => String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  /* ---------- Datos de tomos ---------- */
  const rawVolumes = Array.isArray(window.ONE_PIECE_VOLUMES) ? window.ONE_PIECE_VOLUMES : [];
  const volumes = Array.from({ length: TOTAL }, (_, i) => {
    const n = i + 1;
    const found = rawVolumes.find((v) => Number(v.n) === n);
    const fallbackArc = SAGA_COLORS.find(([max]) => n <= max)?.[1] || 'One Piece';
    return {
      n,
      title: found?.title || '',
      arc: found?.arc || fallbackArc,
      jpDate: found?.jpDate || '',
      cover: found?.cover || `covers/vol-${String(n).padStart(3, '0')}.webp`,
    };
  });

  const rawExtra = window.ONE_PIECE_EXTRA || {};
  const wanted = {
    n: EXTRA_ID,
    extra: true,
    title: rawExtra.title || "Wanted! · Eiichiro Oda's Short Stories Collection",
    arc: rawExtra.arc || 'Wanted! · Relatos cortos',
    jpDate: rawExtra.jpDate || '1998-11-04',
    cover: rawExtra.cover || 'covers/wanted.webp',
  };
  const allItems = [wanted, ...volumes];
  const CATALOG_SIZE = allItems.length;
  const byId = (id) => allItems.find((v) => String(v.n) === String(id));

  function sagaColor(arc) {
    const text = String(arc || '').toLowerCase();
    const match = SAGA_COLORS.find(([, name]) => text.includes(name.toLowerCase()));
    return match ? match[2] : '#c89a45';
  }

  /* ---------- Estado ---------- */
  const emptyState = () => ({
    es: new Set(),
    jp: new Set(),
    owner: 'Luffy',
    edition: 'ivrea',
  });

  let localState = emptyState();
  let sharedState = null;
  let storageOk = true;
  let localUpdated = '';
  let publishedState = null;
  let publishedUpdated = '';
  let collectionSha = null;
  let syncTimer = null;
  let syncInFlight = false;
  let pendingPublish = false;
  const getToken = () => (readStore(TOKEN_KEY) || '').trim();
  const hasOwnerAccess = () => !!getToken();

  function getState() { return sharedState || localState; }
  const isReadOnly = () => sharedState !== null;
  const esMax = () => ES_MAX[getState().edition] || ES_MAX.ivrea;

  const validKey = (x) => x === 'W' || x === EXTRA_ID
    || (Number.isInteger(Number(x)) && Number(x) >= 1 && Number(x) <= TOTAL);
  const normalizeKey = (x) => (x === 'W' || x === EXTRA_ID || Number(x) === EXTRA_ID) ? EXTRA_ID : Number(x);
  const normalizeSet = (arr) => new Set((Array.isArray(arr) ? arr : []).filter(validKey).map(normalizeKey));
  const sortKeys = (set) => [...set].sort((a, b) => a - b);

  function parseCollectionData(parsed) {
    if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.es) && !Array.isArray(parsed.jp))) return null;
    const state = emptyState();
    state.es = normalizeSet(parsed.es);
    state.jp = normalizeSet(parsed.jp);
    if (typeof parsed.owner === 'string' && parsed.owner.trim()) state.owner = parsed.owner.trim().slice(0, 40);
    if (parsed.edition === 'planeta' || parsed.edition === 'ivrea') state.edition = parsed.edition;
    return { ...state, updated: typeof parsed.updated === 'string' ? parsed.updated : '' };
  }

  async function loadPublished() {
    try {
      const res = await fetch(`${COLLECTION_FILE}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const parsed = parseCollectionData(await res.json());
      if (!parsed) return;
      publishedState = parsed;
      publishedUpdated = parsed.updated;
    } catch (err) {
      console.warn('No se pudo leer la colección publicada:', err);
    }
  }

  function adoptPublished() {
    if (!publishedState) return;
    localState = { es: new Set(publishedState.es), jp: new Set(publishedState.jp), owner: publishedState.owner, edition: publishedState.edition };
    localUpdated = publishedUpdated || new Date().toISOString();
    writeStore(SYNC_KEY, publishedUpdated);
    saveLocal(false);
  }

  function loadLocal() {
    let parsed = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch (err) {
      storageOk = false;
      console.warn('No se pudo leer la colección guardada:', err);
    }
    const stamp = parsed && typeof parsed.updated === 'string' ? parsed.updated : '';
    // Si no hay datos locales, son viejos sin fecha o la web tiene una versión más nueva, manda collection.json
    if (publishedState && (!parsed || !stamp || (publishedUpdated && publishedUpdated > stamp))) {
      adoptPublished();
      return;
    }
    if (!parsed || typeof parsed !== 'object') return;
    localState.es = normalizeSet(parsed.es);
    localState.jp = normalizeSet(parsed.jp);
    if (typeof parsed.owner === 'string' && parsed.owner.trim()) localState.owner = parsed.owner.trim().slice(0, 40);
    if (parsed.edition === 'planeta' || parsed.edition === 'ivrea') localState.edition = parsed.edition;
    localUpdated = stamp;
  }

  function buildCollectionPayload() {
    return {
      app: 'one-piece-coleccion',
      version: 2,
      updated: localUpdated || new Date().toISOString(),
      owner: localState.owner,
      edition: localState.edition,
      es: sortKeys(localState.es),
      jp: sortKeys(localState.jp),
    };
  }

  function hasUnpublishedChanges() {
    return !!publishedUpdated && (!localUpdated || localUpdated > publishedUpdated);
  }

  function saveLocal(touch = true) {
    if (touch) localUpdated = new Date().toISOString();
    if (!storageOk) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        ...buildCollectionPayload(),
        updated: localUpdated || new Date().toISOString(),
      }));
    } catch (err) {
      storageOk = false;
      toast('No se pudo guardar en este navegador; hacé una copia JSON desde Ajustes.');
    }
    if (touch) schedulePublish();
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  }

  function schedulePublish() {
    updateSyncBadge();
    if (isReadOnly() || !getToken()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => publishCollection(), 900);
  }

  async function publishCollection(showToast = false) {
    if (isReadOnly() || !getToken()) return false;
    if (syncInFlight) { pendingPublish = true; return false; }
    syncInFlight = true;
    renderHeader();
    const token = getToken();
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
    const url = `https://api.github.com/repos/${REPO}/contents/${COLLECTION_FILE}`;
    try {
      let sha = collectionSha;
      if (!sha) {
        const cur = await fetch(url, { headers, cache: 'no-store' });
        if (cur.ok) sha = (await cur.json()).sha;
        else if (cur.status !== 404) throw new Error(`GitHub ${cur.status}`);
      }
      const payload = buildCollectionPayload();
      const body = {
        message: 'Actualizar colección desde la página',
        content: utf8ToBase64(JSON.stringify(payload, null, 2) + '\n'),
        ...(sha ? { sha } : {}),
      };
      const res = await fetch(url, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 409) {
        collectionSha = null;
        syncInFlight = false;
        return publishCollection(showToast);
      }
      if (!res.ok) {
        let detail = '';
        try { detail = (await res.json()).message || ''; } catch { /* ignore */ }
        throw new Error(`GitHub ${res.status}: ${detail}`);
      }
      const saved = await res.json();
      collectionSha = saved.content?.sha || null;
      publishedState = { ...parseCollectionData(payload) };
      publishedUpdated = payload.updated;
      writeStore(SYNC_KEY, publishedUpdated);
      syncInFlight = false;
      renderHeader();
      if ($('#shareDialog').open) {
        $('#syncStateText').textContent = syncStatusText();
        $('#tokenActions').hidden = isReadOnly() || !isUnlocked() || !getToken();
      }
      if (showToast) toast('Colección publicada · ahora todos ven tus cambios');
      return true;
    } catch (err) {
      console.warn('No se pudo publicar la colección:', err);
      toast('No se pudo publicar en la web · revisá el token en Ajustes');
      syncInFlight = false;
      renderHeader();
      if ($('#shareDialog').open) $('#syncStateText').textContent = syncStatusText();
      return false;
    } finally {
      syncInFlight = false;
      if (pendingPublish) { pendingPublish = false; schedulePublish(); }
    }
  }

  function updateSyncBadge() {
    const el = $('#syncStatus');
    if (!el) return;
    if (sharedState) { el.hidden = true; return; }
    el.hidden = false;
    el.classList.remove('is-pending');
    if (syncInFlight) {
      el.textContent = 'Publicando cambios en la web…';
    } else if (hasUnpublishedChanges()) {
      el.classList.add('is-pending');
      el.textContent = 'Tenés cambios sin publicar en la web · ';
      if (getToken()) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Publicar ahora';
        btn.addEventListener('click', () => { if (requireOwner('publish')) publishCollection(true); });
        el.appendChild(btn);
      } else {
        el.appendChild(document.createTextNode('guardá un token de GitHub en Compartir / Ajustes'));
      }
    } else if (publishedState) {
      el.textContent = '✓ Colección publicada en la web · visible para todos';
    } else {
      el.textContent = 'Colección guardada en este navegador';
    }
  }

  /* ---------- Enlace compartido (todo dentro del hash, sin servidor) ---------- */
  function bytesToBase64Url(bytes) {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBytes(str) {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
    const bin = atob(padded);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }

  function encodeState(state) {
    const nameBytes = new TextEncoder().encode(state.owner.slice(0, 40));
    const bits = TOTAL + 1; // 1..116 + Wanted!
    const bitBytes = Math.ceil(bits / 8);
    const out = new Uint8Array(3 + nameBytes.length + bitBytes * 2);
    out[0] = SHARE_VERSION;
    out[1] = state.edition === 'planeta' ? 1 : 0;
    out[2] = nameBytes.length;
    out.set(nameBytes, 3);
    let offset = 3 + nameBytes.length;
    for (const set of [state.es, state.jp]) {
      for (const key of set) {
        const idx = key === EXTRA_ID ? TOTAL : key - 1;
        out[offset + (idx >> 3)] |= 1 << (idx & 7);
      }
      offset += bitBytes;
    }
    return bytesToBase64Url(out);
  }

  function decodeState(code) {
    const bytes = base64UrlToBytes(code);
    if (bytes.length < 5 || (bytes[0] !== SHARE_VERSION && bytes[0] !== 1)) return null;
    const nameLen = bytes[2];
    const bits = bytes[0] === 1 ? TOTAL : TOTAL + 1;
    const bitBytes = Math.ceil(bits / 8);
    if (bytes.length !== 3 + nameLen + bitBytes * 2) return null;
    const owner = new TextDecoder().decode(bytes.subarray(3, 3 + nameLen)).slice(0, 40);
    const state = emptyState();
    state.owner = owner || 'Alguien';
    state.edition = bytes[1] === 1 ? 'planeta' : 'ivrea';
    let offset = 3 + nameLen;
    for (const key of ['es', 'jp']) {
      for (let idx = 0; idx < bits; idx++) {
        if (bytes[offset + (idx >> 3)] & (1 << (idx & 7))) {
          state[key].add(idx === TOTAL ? EXTRA_ID : idx + 1);
        }
      }
      offset += bitBytes;
    }
    return state;
  }

  function readHash() {
    const match = location.hash.match(/^#c=([A-Za-z0-9_-]+)$/);
    if (!match) return null;
    try { return decodeState(match[1]); } catch { return null; }
  }

  function buildShareUrl() {
    const base = location.href.split('#')[0];
    return `${base}#c=${encodeState(getState())}`;
  }

  function syncSharedFromHash() {
    sharedState = readHash();
    renderAll();
  }

  function clearHash() {
    history.replaceState(null, '', location.pathname + location.search);
    sharedState = null;
  }

  /* ---------- Solo el dueño puede actualizar la colección ---------- */
  function readStore(key, scoped = false) {
    try { return (scoped ? sessionStorage : localStorage).getItem(key); } catch { return null; }
  }
  function writeStore(key, value, scoped = false) {
    try { (scoped ? sessionStorage : localStorage).setItem(key, value); return true; } catch { return false; }
  }
  function removeStore(key, scoped = false) {
    try { (scoped ? sessionStorage : localStorage).removeItem(key); } catch { /* ignore */ }
  }

  async function hashPin(pin) {
    const data = new TextEncoder().encode(`${PIN_SALT}:${pin}`);
    if (globalThis.crypto?.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Respaldo para contextos sin crypto.subtle (p. ej. abrir el archivo directo)
    let h = 2166136261;
    for (const b of data) { h ^= b; h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  const hasPin = () => !!readStore(PIN_KEY);
  const isUnlocked = () => !hasPin() || readStore(UNLOCK_KEY, true) === readStore(PIN_KEY);
  const canEdit = () => !isReadOnly() && hasOwnerAccess() && isUnlocked();

  let pinResume = null;

  function openPinDialog(resumeAction = null) {
    $('#pinError').textContent = '';
    $('#pinUnlockInput').value = '';
    pinResume = resumeAction;
    $('#pinDialog').showModal();
    $('#pinUnlockInput').focus();
  }

  function requireOwner(action) {
    if (canEdit()) return true;
    if (isReadOnly()) { toast('Esta colección es de solo lectura'); return false; }
    if (!hasOwnerAccess()) {
      toast('Solo el dueño puede actualizarla · pegá tu token de GitHub en Compartir / Ajustes');
      openShareDialog();
      return false;
    }
    openPinDialog(action);
    return false;
  }

  /* ---------- UI de filtros ---------- */
  const filters = { status: 'all', lang: 'any', q: '', showUnreleased: false, sort: 'asc' };

  function numericQuery(q) {
    const m = q.trim().match(/^(?:tomo|vol\.?|#|n[º°]?)?\s*(\d{1,3})\s*$/i);
    return m ? Number(m[1]) : null;
  }

  function visibleVolumes() {
    const state = getState();
    const limit = esMax();
    const q = filters.q.trim().toLowerCase();
    const exactNum = numericQuery(q);
    let list = allItems.filter((v) => {
      const isExtra = !!v.extra;
      const hasEs = state.es.has(v.n);
      const hasJp = state.jp.has(v.n);
      const ownsAny = hasEs || hasJp;

      if (!isExtra && filters.lang === 'es' && !filters.showUnreleased && v.n > limit) return false;

      if (filters.status === 'owned') {
        if (filters.lang === 'es' && !hasEs) return false;
        if (filters.lang === 'jp' && !hasJp) return false;
        if (filters.lang === 'any' && !ownsAny) return false;
      } else if (filters.status === 'missing') {
        if (filters.lang === 'es' && hasEs) return false;
        if (filters.lang === 'jp' && hasJp) return false;
        if (filters.lang === 'any' && ownsAny) return false;
      }

      if (q) {
        if (isExtra) {
          if (exactNum !== null) {
            if (exactNum !== EXTRA_ID) return false;
          } else {
            const hay = `00 tomo 00 ${v.title} ${v.arc} wanted oda short stories colección relatos cortos historias cortas monsters one-shot`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
        } else {
          const num = String(v.n);
          if (exactNum !== null) {
            if (v.n !== exactNum) return false;
          } else {
            const hay = `${num} tomo ${num} vol ${num} #${num} ${v.title} ${v.arc}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
        }
      }
      return true;
    });
    if (filters.sort === 'desc') {
      const numbered = list.filter((v) => !v.extra).reverse();
      const extras = list.filter((v) => v.extra);
      list = [...numbered, ...extras];
    }
    return list;
  }

  function filterHintText() {
    const parts = [];
    const limit = esMax();
    const editionName = getState().edition === 'ivrea' ? 'Ivrea' : 'Planeta Cómic';
    if (filters.status === 'owned' && filters.lang === 'any') parts.push('Tomos que tenés en cualquier idioma');
    if (filters.status === 'missing' && filters.lang === 'any') parts.push('Tomos que no tenés en ningún idioma (ideales para regalar)');
    if (filters.status === 'owned' && filters.lang === 'es') parts.push('Tomos que tenés en español');
    if (filters.status === 'missing' && filters.lang === 'es') parts.push(`Tomos que te faltan en español (aunque tengas la edición japonesa) · edición ${editionName}, publicados hasta el nº ${limit}`);
    if (filters.status === 'owned' && filters.lang === 'jp') parts.push('Tomos que tenés en edición japonesa');
    if (filters.status === 'missing' && filters.lang === 'jp') parts.push('Tomos que te faltan en edición japonesa');
    if (filters.status === 'all' && filters.lang === 'es') parts.push(`Tomos publicados en español (${editionName}, hasta el nº ${limit})`);
    if (filters.status === 'all' && filters.lang === 'jp') parts.push('Todos los tomos publicados en Japón');
    if (filters.status === 'all' && filters.lang === 'any') parts.push('Todos los tomos del 00 al 116 (incluye el tomo 00 · Wanted!, relatos cortos)');
    if (filters.showUnreleased && filters.lang === 'es') parts.push('Incluyendo tomos aún sin editar en español');
    return parts.join(' · ');
  }

  /* ---------- Render ---------- */
  function renderHeader() {
    const state = getState();
    $('#ownerNameDisplay').textContent = state.owner;
    $('#footerOwner').textContent = state.owner;
    $('#editionLabel').textContent = state.edition === 'ivrea' ? 'Ivrea' : 'Planeta Cómic';
    document.title = `One Piece · Colección de ${state.owner}`;

    const banner = $('#sharedBanner');
    if (sharedState) {
      banner.hidden = false;
      $('#sharedBannerText').textContent = `Estás viendo la colección de ${sharedState.owner} (solo lectura).`;
    } else {
      banner.hidden = true;
    }

    const owner = hasOwnerAccess();
    const pinLocked = owner && hasPin() && !isUnlocked() && !sharedState;
    $('#pinBanner').hidden = !pinLocked;
    const status = $('#editStatus');
    if (sharedState) {
      status.textContent = 'Colección compartida · solo lectura: solo su dueño puede actualizarla';
      status.classList.remove('is-locked');
    } else if (!owner) {
      status.textContent = 'Solo lectura · solo el dueño puede actualizarla';
      status.classList.remove('is-locked');
    } else if (hasPin() && !isUnlocked()) {
      status.textContent = 'Edición protegida con PIN · solo vos podés actualizarla';
      status.classList.add('is-locked');
    } else if (hasPin()) {
      status.textContent = 'Solo vos podés actualizarla · desbloqueado en esta sesión';
      status.classList.remove('is-locked');
    } else {
      status.textContent = 'Modo dueño activo · tus cambios se publican para todos';
      status.classList.remove('is-locked');
    }

    const countEs = state.es.size;
    const countJp = state.jp.size;
    const jpOnly = allItems.filter((v) => !state.es.has(v.n) && state.jp.has(v.n)).length;
    const owned = allItems.filter((v) => state.es.has(v.n) || state.jp.has(v.n)).length;
    const missing = CATALOG_SIZE - owned;

    $('#statOwned').textContent = owned;
    $('#statMissing').textContent = missing;
    $('#statEs').textContent = countEs;
    $('#statJp').textContent = countJp;

    const esPct = (countEs / CATALOG_SIZE) * 100;
    const jpOnlyPct = (jpOnly / CATALOG_SIZE) * 100;
    $('#progressEs').style.width = `${esPct}%`;
    $('#progressJp').style.width = `${jpOnlyPct}%`;
    const bar = $('#progressBar');
    bar.setAttribute('aria-valuenow', String(owned));
    bar.setAttribute('aria-valuemax', String(CATALOG_SIZE));
    $('#progressCaption').textContent = `${Math.round((owned / CATALOG_SIZE) * 100)}% de la colección · ${countEs} en español, ${countJp} en japonés (${jpOnly} solo en japonés) · ${missing} por conseguir (del tomo 00 al ${TOTAL})`;
    updateSyncBadge();
  }

  function renderCard(v) {
    const state = getState();
    const hasEs = state.es.has(v.n);
    const hasJp = state.jp.has(v.n);
    const owned = hasEs || hasJp;
    const unpublished = !v.extra && v.n > esMax();
    const editable = canEdit();
    const num = String(v.n).padStart(2, '0');
    const labelName = v.extra ? 'Tomo 00 (Wanted!)' : `Tomo ${v.n}`;
    const title = v.extra ? `Tomo 00 · ${v.title}` : (v.title || `Tomo ${v.n}`);
    const color = sagaColor(v.arc);

    const card = document.createElement('article');
    card.className = `vol-card${owned ? ' is-owned' : ''}${v.extra ? ' is-extra' : ''}`;
    card.style.setProperty('--saga', color);
    card.innerHTML = `
      <div class="vol-cover has-cover">
        <img class="vol-cover-img" src="${esc(v.cover)}" alt="Portada de ${esc(labelName)}" loading="lazy" decoding="async">
        <span class="vol-index">VOL.</span>
        <span class="vol-num">${num}</span>
        <span class="vol-arc" title="${esc(v.arc)}">${esc(v.arc)}</span>
        <span class="vol-check" aria-hidden="true">✓</span>
      </div>
      <div class="vol-body">
        <h3 class="vol-title" title="${esc(title)}">${esc(title)}</h3>
        <div class="vol-actions">
          <button type="button" class="lang-btn" data-toggle="es" data-n="${v.n}" aria-pressed="${hasEs}" ${editable ? '' : 'aria-disabled="true"'} aria-label="${esc(`${labelName} en español: ${hasEs ? 'lo tenés' : 'no lo tenés'}. Pulsá para cambiar.`)}">
            <span class="tick" aria-hidden="true">${hasEs ? '✓' : ''}</span><span class="lang-code">ES</span>
          </button>
          <button type="button" class="lang-btn" data-toggle="jp" data-n="${v.n}" aria-pressed="${hasJp}" ${editable ? '' : 'aria-disabled="true"'} aria-label="${esc(`${labelName} en japonés: ${hasJp ? 'lo tenés' : 'no lo tenés'}. Pulsá para cambiar.`)}">
            <span class="tick" aria-hidden="true">${hasJp ? '✓' : ''}</span><span class="lang-code">JP</span>
          </button>
        </div>
        ${unpublished && !filters.showUnreleased && filters.lang === 'es' ? '<p class="vol-notice">Aún no editado en ES</p>' : ''}
        <button type="button" class="buy-link" data-buy="${v.n}">${owned ? 'Ver tiendas ↗' : '¿Dónde comprar? ↗'}</button>
      </div>`;
    const img = card.querySelector('.vol-cover-img');
    img.addEventListener('error', () => {
      card.querySelector('.vol-cover').classList.remove('has-cover');
      img.remove();
    }, { once: true });
    return card;
  }

  function renderCatalog() {
    const list = visibleVolumes();
    const grid = $('#grid');
    grid.replaceChildren(...list.map(renderCard));
    $('#catalogTitle').textContent = list.length === CATALOG_SIZE
      ? `Los ${CATALOG_SIZE} tomos · del 00 al ${TOTAL}`
      : `${list.length} ${list.length === 1 ? 'tomo' : 'tomos'}`;
    $('#catalogCount').textContent = `${list.length} de ${CATALOG_SIZE} mostrados`;
    $('#emptyState').hidden = list.length > 0;
    $('#filterHint').textContent = filterHintText();
  }

  /* ---------- Tiendas ---------- */
  function storeDefinitions() {
    const state = getState();
    const editionName = state.edition === 'ivrea' ? 'Ivrea' : 'Planeta Cómic';
    return [
      {
        name: 'Crisol', tag: 'Perú · Ivrea',
        desc: 'Librerías Crisol, recojo en tienda y envíos a todo el Perú.',
        url: (q) => `https://www.crisol.com.pe/catalogsearch/result/?q=${encodeURIComponent(q)}`,
      },
      {
        name: 'La Comiquería · Ivrea', tag: 'Editorial',
        desc: 'Tienda oficial de Editorial Ivrea (Argentina, envíos a LatAm).',
        url: (q) => `https://lacomiqueria.com.ar/?s=${encodeURIComponent(q)}`,
      },
      {
        name: 'Ivrea Argentina', tag: 'Catálogo',
        desc: 'Buscador del sitio de Ivrea para consultar disponibilidad.',
        url: (q) => `https://www.ivrea.com.ar/?s=${encodeURIComponent(q)}`,
      },
      {
        name: 'Planeta Cómic', tag: 'España',
        desc: 'Edición española de Planeta Cómic, hasta el tomo 113.',
        url: (q) => `https://www.planetacomic.com/?s=${encodeURIComponent(q)}`,
      },
      {
        name: 'Mercado Libre', tag: 'LatAm',
        desc: 'Compará vendedores y stock de tomos sueltos o packs.',
        url: (q) => `https://listado.mercadolibre.com.pe/${encodeURIComponent(q.replace(/ /g, '-'))}`,
      },
      {
        name: 'Amazon', tag: 'Online',
        desc: 'Búsqueda de edición en español por número de tomo.',
        url: (q) => `https://www.amazon.com/s?k=${encodeURIComponent(q + ' ' + editionName)}`,
      },
      {
        name: 'Amazon.co.jp', tag: 'Japonés',
        desc: 'Edición original japonesa (Jump Comics / Shueisha).',
        url: (q) => `https://www.amazon.co.jp/s?k=${encodeURIComponent(`ONE PIECE ${q}`)}`,
      },
      {
        name: 'CDJapan', tag: 'Japonés',
        desc: 'Importación directa de tomos japoneses.',
        url: (q) => `https://www.cdjapan.co.jp/searches?q=${encodeURIComponent(`ONE PIECE ${q}`)}`,
      },
    ];
  }

  function focusQuery() {
    const state = getState();
    const limit = esMax();
    const missingEs = volumes.find((v) => v.n <= limit && !state.es.has(v.n));
    if (missingEs) return `One Piece ${missingEs.n}`;
    const missingAny = volumes.find((v) => !state.es.has(v.n) && !state.jp.has(v.n));
    if (missingAny) return `One Piece ${missingAny.n}`;
    return 'One Piece';
  }

  function renderStores() {
    const state = getState();
    const query = focusQuery();
    const grid = $('#storeGrid');
    grid.innerHTML = storeDefinitions().map((s) => `
      <a class="store-card" href="${esc(s.url(query))}" target="_blank" rel="noopener noreferrer">
        <span class="store-card-top"><span class="store-name">${esc(s.name)}</span><span class="store-tag">${esc(s.tag)}</span></span>
        <span class="store-desc">${esc(s.desc)}</span>
        <span class="store-arrow">Buscar «${esc(query)}» ↗</span>
      </a>`).join('');
    const editionName = state.edition === 'ivrea' ? 'Ivrea' : 'Planeta Cómic';
    $('#storesNote').textContent = `Referencia (dic. 2026): tomo 00 (Wanted! · Eiichiro Oda's Short Stories Collection) + 116 tomos en Japón · ${ES_MAX[state.edition]} publicados en español por ${editionName} · ${ES_MAX.ivrea} por Ivrea en Perú/Argentina/Chile · 113 por Planeta Cómic en España. Cada tarjeta del catálogo tiene su propio botón «¿Dónde comprar?» con enlaces directos al tomo exacto.`;
  }

  /* ---------- Modal de compra por tomo ---------- */
  let activeBuyVolume = null;

  function openBuyDialog(key) {
    const v = byId(key);
    if (!v) return;
    activeBuyVolume = v;
    const state = getState();
    const limit = esMax();
    const hasEs = state.es.has(v.n);
    const hasJp = state.jp.has(v.n);

    $('#buyDialogArc').textContent = v.arc;
    $('#buyDialogTitle').textContent = v.extra
      ? 'Tomo 00 · Wanted! · Eiichiro Oda\'s Short Stories Collection'
      : `Tomo ${v.n} · ${v.title || 'One Piece'}`;
    const statusBits = [];
    statusBits.push(hasEs ? '✓ Tenés en español' : 'Falta en español');
    statusBits.push(hasJp ? '✓ Tenés en japonés' : 'Falta en japonés');
    if (!v.extra && v.n > limit) statusBits.push(`Aún no publicado en español (${state.edition === 'ivrea' ? 'Ivrea' : 'Planeta'})`);
    if (v.jpDate) statusBits.push(`Japón: ${v.jpDate}`);
    $('#buyDialogMeta').textContent = statusBits.join(' · ');

    const qEs = v.extra ? 'Wanted Eiichiro Oda Short Stories Collection Ivrea' : `One Piece ${v.n}`;
    const qJp = v.extra ? 'WANTED 尾田栄一郎短編集' : `ONE PIECE ${v.n}`;
    const esStores = storeDefinitions().filter((s) => s.tag !== 'Japonés');
    const jpStores = storeDefinitions().filter((s) => s.tag === 'Japonés');
    const linkRow = (s, q) => `
      <a class="buy-store" href="${esc(s.url(q))}" target="_blank" rel="noopener noreferrer">
        <span>${esc(s.name)}</span><span>${esc(s.tag)} ↗</span>
      </a>`;

    $('#buyDialogLinks').innerHTML = `
      <p class="buy-group-label">Edición en español</p>
      ${esStores.map((s) => linkRow(s, qEs)).join('')}
      <p class="buy-group-label">Edición japonesa (original)</p>
      ${jpStores.map((s) => linkRow(s, qJp)).join('')}`;
    $('#buyDialog').showModal();
  }

  /* ---------- Ajustes / compartir ---------- */
  function openShareDialog() {
    const state = getState();
    const locked = isReadOnly() || !isUnlocked();
    const canSetup = !isReadOnly();
    $('#ownerInput').value = sharedState ? '' : state.owner;
    $('#ownerInput').placeholder = state.owner;
    $('#ownerInput').disabled = locked || !hasOwnerAccess();
    $('#editionSelect').value = state.edition;
    $('#editionSelect').disabled = locked || !hasOwnerAccess();
    $('#ownerPinInput').value = '';
    $('#ownerPinInput').disabled = !canSetup || (hasOwnerAccess() && hasPin() && !isUnlocked());
    $('#savePin').disabled = $('#ownerPinInput').disabled;
    $('#pinActions').hidden = !hasOwnerAccess() || isReadOnly() || !hasPin();
    $('#githubTokenInput').value = '';
    $('#githubTokenInput').disabled = !canSetup;
    $('#tokenForm button[type="submit"]').disabled = !canSetup;
    $('#tokenActions').hidden = !canSetup || !getToken();
    $('#publishNowSettings').disabled = !getToken();
    $('#shareLink').value = location.href.split('#')[0];
    $('#snapshotLink').value = buildShareUrl();
    $('#syncStateText').textContent = syncStatusText();
    $('#shareDialog').showModal();
  }

  function syncStatusText() {
    if (isReadOnly()) return 'Estás viendo una colección compartida en solo lectura.';
    if (!publishedState) return 'No se pudo leer collection.json; tus cambios quedan solo en este navegador.';
    if (!getToken()) return 'Solo lectura. Para poder marcar tomos desde esta página y publicar los cambios para todos, guardá acá tu token de GitHub (solo vos).';
    if (syncInFlight) return 'Publicando cambios en GitHub…';
    if (hasUnpublishedChanges()) {
      return 'Tenés cambios sin publicar. Tocá «Publicar cambios ahora» o esperá un instante para que se suban automáticamente.';
    }
    return `✓ Colección publicada en ${COLLECTION_FILE} (visible para todos). Última actualización: ${publishedUpdated.replace('T', ' ').slice(0, 16).replace(/\.\d+Z?/, '')} UTC.`;
  }

  function exportJson() {
    const state = getState();
    const blob = new Blob([JSON.stringify(buildCollectionPayload(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `one-piece-coleccion-${state.owner.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'mia'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Copia descargada');
  }

  function importJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || (!Array.isArray(data.es) && !Array.isArray(data.jp))) throw new Error('Formato no reconocido');
        const next = emptyState();
        next.es = normalizeSet(data.es || []);
        next.jp = normalizeSet(data.jp || []);
        if (typeof data.owner === 'string' && data.owner.trim()) next.owner = data.owner.trim().slice(0, 40);
        if (data.edition === 'planeta' || data.edition === 'ivrea') next.edition = data.edition;
        clearHash();
        localState = next;
        saveLocal();
        renderAll();
        toast('Colección importada');
      } catch {
        toast('El archivo no es una copia válida');
      }
    };
    reader.readAsText(file);
  }

  /* ---------- Toast ---------- */
  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2400);
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg);
    } catch {
      const tmp = document.createElement('textarea');
      tmp.value = text;
      tmp.style.position = 'fixed';
      tmp.style.opacity = '0';
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand('copy');
      tmp.remove();
      toast(okMsg);
    }
  }

  /* ---------- Tema ---------- */
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#141618' : '#f7f5f0';
  }

  function initTheme() {
    let stored = null;
    try { stored = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
    applyTheme(stored || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  }

  /* ---------- Eventos ---------- */
  function bindEvents() {
    $('#themeToggle').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
    });

    $('#grid').addEventListener('click', (e) => {
      const langBtn = e.target.closest('[data-toggle]');
      if (langBtn) {
        if (!requireOwner()) return;
        const key = normalizeKey(langBtn.dataset.n);
        const lang = langBtn.dataset.toggle;
        const set = getState()[lang];
        if (set.has(key)) set.delete(key); else set.add(key);
        saveLocal();
        renderAll();
        return;
      }
      const buyBtn = e.target.closest('[data-buy]');
      if (buyBtn) openBuyDialog(normalizeKey(buyBtn.dataset.buy));
    });

    $('#searchInput').addEventListener('input', (e) => { filters.q = e.target.value; renderCatalog(); });

    $$('[data-status]').forEach((btn) => btn.addEventListener('click', () => {
      filters.status = btn.dataset.status;
      $$('[data-status]').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderCatalog();
    }));

    $$('[data-lang]').forEach((btn) => btn.addEventListener('click', () => {
      filters.lang = btn.dataset.lang;
      $$('[data-lang]').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderCatalog();
    }));

    $('#unreleasedToggle').addEventListener('change', (e) => {
      filters.showUnreleased = e.target.checked;
      renderCatalog();
    });
    $('#sortSelect').addEventListener('change', (e) => { filters.sort = e.target.value; renderCatalog(); });
    $('#clearFilters').addEventListener('click', () => {
      filters.status = 'all'; filters.lang = 'any'; filters.q = ''; filters.showUnreleased = false;
      $('#searchInput').value = '';
      $('#unreleasedToggle').checked = false;
      $$('[data-status], [data-lang]').forEach((b) => {
        const active = b.dataset.status === 'all' || b.dataset.lang === 'any';
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderCatalog();
    });
    $('#goMissing').addEventListener('click', () => {
      filters.status = 'missing';
      filters.lang = 'es';
      $$('[data-status]').forEach((b) => {
        const active = b.dataset.status === 'missing';
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      $$('[data-lang]').forEach((b) => {
        const active = b.dataset.lang === 'es';
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderCatalog();
      $('#catalog').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('#shareOpen').addEventListener('click', openShareDialog);
    $$('.close-dialog').forEach((btn) => btn.addEventListener('click', () => $('#' + btn.dataset.close).close()));

    $('#ownerInput').addEventListener('input', (e) => {
      if (!canEdit()) return;
      localState.owner = e.target.value.trim().slice(0, 40) || 'Mi colección';
      saveLocal();
      renderHeader();
      renderStores();
      $('#shareLink').value = buildShareUrl();
    });
    $('#editionSelect').addEventListener('change', (e) => {
      if (!canEdit()) return;
      localState.edition = e.target.value;
      saveLocal();
      renderAll();
      $('#shareLink').value = buildShareUrl();
      toast('Edición actualizada');
    });

    $('#copyShareLink').addEventListener('click', () => copyText($('#shareLink').value, 'Enlace copiado · siempre muestra tu colección publicada'));
    $('#copySnapshotLink').addEventListener('click', () => copyText($('#snapshotLink').value, 'Enlace con copia fija copiado'));

    $('#tokenForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isReadOnly()) { toast('Esta colección es de solo lectura'); return; }
      const token = $('#githubTokenInput').value.trim();
      if (!token) { toast('Pegá tu token de GitHub'); return; }
      writeStore(TOKEN_KEY, token);
      $('#githubTokenInput').value = '';
      renderAll();
      $('#syncStateText').textContent = syncStatusText();
      $('#tokenActions').hidden = isReadOnly() || !isUnlocked();
      $('#publishNowSettings').disabled = false;
      toast('Token guardado · publicando tu colección…');
      await publishCollection(true);
    });

    $('#publishNowSettings').addEventListener('click', () => {
      if (!requireOwner('publish')) return;
      publishCollection(true);
    });

    $('#removeToken').addEventListener('click', () => {
      if (!requireOwner('removeToken')) return;
      if (!confirm('¿Quitar el token de GitHub? La colección publicada se queda como está, pero los cambios nuevos solo se guardarán en este navegador.')) return;
      removeStore(TOKEN_KEY);
      renderAll();
      $('#tokenActions').hidden = isReadOnly() || !isUnlocked() || !getToken();
      $('#publishNowSettings').disabled = true;
      $('#syncStateText').textContent = syncStatusText();
      toast('Token quitado');
    });
    $('#copySearchTerm').addEventListener('click', () => {
      if (!activeBuyVolume) return;
      const editionName = getState().edition === 'ivrea' ? 'Ivrea' : 'Planeta Cómic';
      const term = activeBuyVolume.extra
        ? 'One Piece tomo 00 Wanted Eiichiro Oda Short Stories Collection español Ivrea'
        : `One Piece tomo ${activeBuyVolume.n} español ${editionName}`;
      copyText(term, 'Texto copiado');
    });
    $('#exportJson').addEventListener('click', exportJson);
    $('#importJsonTrigger').addEventListener('click', () => {
      if (canEdit()) $('#importJsonInput').click();
      else requireOwner(() => $('#importJsonInput').click());
    });
    $('#importJsonInput').addEventListener('change', (e) => {
      if (!canEdit()) { e.target.value = ''; return; }
      if (e.target.files[0]) importJson(e.target.files[0]);
      e.target.value = '';
    });
    $('#resetCollection').addEventListener('click', () => {
      if (!requireOwner('reset')) return;
      if (!confirm('¿Borrar todos los tomos marcados? Esta acción no se puede deshacer (podés exportar una copia antes).')) return;
      clearHash();
      localState = emptyState();
      saveLocal();
      renderAll();
      $('#shareDialog').close();
      toast('Colección reiniciada');
    });

    $('#adoptShared').addEventListener('click', () => {
      if (!sharedState) return;
      if (!requireOwner('adopt')) return;
      localState = { ...sharedState, es: new Set(sharedState.es), jp: new Set(sharedState.jp) };
      saveLocal();
      clearHash();
      renderAll();
      toast('Ahora es tu colección y podés editarla');
    });

    $('#unlockOpen').addEventListener('click', () => openPinDialog());

    $('#pinForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = $('#pinUnlockInput').value.trim();
      if (!pin) return;
      const expected = readStore(PIN_KEY);
      const got = await hashPin(pin);
      if (got !== expected) {
        $('#pinError').textContent = 'PIN incorrecto. Probá de nuevo.';
        $('#pinUnlockInput').value = '';
        $('#pinUnlockInput').focus();
        return;
      }
      writeStore(UNLOCK_KEY, got, true);
      $('#pinDialog').close();
      renderAll();
      const resume = pinResume;
      pinResume = null;
      if (typeof resume === 'function') resume();
      toast('Desbloqueado · podés actualizar tu colección');
    });

    $('#savePin').addEventListener('click', async () => {
      if (isReadOnly()) { toast('Esta colección es de solo lectura'); return; }
      if (!hasOwnerAccess()) { toast('Primero guardá tu token de GitHub'); return; }
      const pin = $('#ownerPinInput').value.trim();
      if (pin.length < 4 || pin.length > 12) {
        toast('Elegí un PIN de 4 a 12 caracteres');
        return;
      }
      const hash = await hashPin(pin);
      writeStore(PIN_KEY, hash);
      writeStore(UNLOCK_KEY, hash, true);
      $('#ownerPinInput').value = '';
      renderAll();
      $('#shareDialog').close();
      toast('PIN guardado · ahora solo vos podés editar desde este navegador');
    });

    $('#lockNow').addEventListener('click', () => {
      removeStore(UNLOCK_KEY, true);
      $('#shareDialog').close();
      renderAll();
      toast('Edición bloqueada');
    });

    $('#removePin').addEventListener('click', () => {
      if (!requireOwner('removePin')) return;
      if (!confirm('¿Quitar el PIN de dueño? Cualquier persona que use este navegador podría marcar tomos.')) return;
      removeStore(PIN_KEY);
      removeStore(UNLOCK_KEY, true);
      $('#shareDialog').close();
      renderAll();
      toast('PIN quitado');
    });
    $('#dismissShared').addEventListener('click', () => {
      clearHash();
      renderAll();
    });

    addEventListener('hashchange', syncSharedFromHash);

    // Cerrar modales con Escape ya lo hace <dialog>; clic fuera:
    $$('dialog.modal').forEach((dlg) => dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    }));
  }

  function renderAll() {
    renderHeader();
    renderCatalog();
    renderStores();
  }

  async function boot() {
    initTheme();
    bindEvents();
    await loadPublished();
    loadLocal();
    syncSharedFromHash();
  }
  boot();
})();
