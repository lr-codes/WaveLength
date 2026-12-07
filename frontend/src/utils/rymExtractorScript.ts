/**
 * Script autocontenido para ejecutar en la consola del navegador (F12 → Console)
 * estando logueado en https://rateyourmusic.com (preferiblemente en la pestaña
 * `tags` de tu colección, o en tu perfil `/~usuario`).
 *
 * 1. Detecta todos tus Tags personalizados (enlaces `/stag/...` en tu pestaña `tags`).
 * 2. Recorre cada tag y tu Wishlist siguiendo los enlaces reales de paginación (`a.navlinknext`).
 * 3. Descarga `rym-tags-wishlist-<usuario>.csv` listo para arrastrar a Wavelength → Ajustes.
 */
export const RYM_EXTRACTOR_SCRIPT = `(async () => {
  if (!location.hostname.includes('rateyourmusic.com')) {
    alert('Abre primero tu perfil o pestaña "tags" en rateyourmusic.com y ejecuta este script ahí.');
    return;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (v) => '"' + String(v || '').replace(/"/g, '""') + '"';
  const absUrl = (href) => new URL(href, location.origin).href;
  const parser = new DOMParser();

  // 1. Detectar usuario desde la URL (/~usuario o /collection/usuario) o cabecera
  const pathMatch = location.pathname.match(/^\\/(?:~|collection\\/)([^\\/?#]+)/i);
  const headerUser = document.querySelector('#header_profile_username, a.header_profile_link[href^="/~"]');
  let username = pathMatch ? decodeURIComponent(pathMatch[1]) : '';
  if (!username && headerUser) {
    const href = headerUser.getAttribute('href') || '';
    const m = href.match(/^\\/~([^\\/?#]+)/);
    username = m ? decodeURIComponent(m[1]) : (headerUser.textContent || '').trim();
  }
  if (!username) {
    username = prompt('Introduce tu nombre de usuario exacto de Rate Your Music:') || '';
  }
  username = username.trim();
  if (!username) {
    console.warn('[Wavelength] Cancelado: no se indicó usuario de RYM.');
    return;
  }

  console.log('[Wavelength] Usuario detectado:', username);

  const WISHLIST_TAG_RE = /^(wishlist|por[-\\s]?escuchar|para[-\\s]?escuchar|pendientes?|to[-\\s]?listen|listen[-\\s]?later|want[-\\s]?to[-\\s]?listen|backlog|queue|wl)$/i;
  const items = new Map(); // key -> { artist, title, tags: Set, wishlist: boolean }
  const addItem = (artist, title, tag, isWishlist) => {
    const a = (artist || '').replace(/\\s+/g, ' ').trim();
    const t = (title || '').replace(/\\s+/g, ' ').trim();
    if (!t) return;
    const key = (a + '||' + t).toLowerCase();
    const cur = items.get(key) || { artist: a, title: t, tags: new Set(), wishlist: false };
    if (tag) {
      const clean = String(tag).replace(/^#+/, '').trim().toLowerCase();
      if (clean) {
        cur.tags.add(clean);
        if (WISHLIST_TAG_RE.test(clean)) cur.wishlist = true;
      }
    }
    if (isWishlist) cur.wishlist = true;
    items.set(key, cur);
  };

  async function fetchDoc(url) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      console.warn('[Wavelength] HTTP', res.status, 'en', url);
      return null;
    }
    const html = await res.text();
    return parser.parseFromString(html, 'text/html');
  }

  // Extrae álbumes (artista + título) de cualquier página de colección/tag/wishlist de RYM
  function extractAlbumsFromDoc(doc, tagName, isWishlist) {
    let found = 0;
    const releaseLinks = Array.from(doc.querySelectorAll('a.album, a[href*="/release/"]'));
    const seenContainers = new Set();

    for (const albumEl of releaseLinks) {
      const href = albumEl.getAttribute('href') || '';
      if (!href.includes('/release/')) continue;
      const title = (albumEl.textContent || '').replace(/\\s+/g, ' ').trim();
      if (!title) continue;

      const row = albumEl.closest('tr') || albumEl.closest('.or_q_albumartist') || albumEl.closest('li') || albumEl.parentElement;
      if (!row || seenContainers.has(row)) continue;
      seenContainers.add(row);

      const artistLinks = Array.from(row.querySelectorAll('a.artist, a[href*="/artist/"]'));
      const artist = Array.from(
        new Set(artistLinks.map((el) => (el.textContent || '').replace(/\\s+/g, ' ').trim()).filter(Boolean))
      ).join(', ');

      addItem(artist, title, tagName, isWishlist);
      found++;
    }
    return found;
  }

  async function crawlPaginated(startUrl, tagName, isWishlist) {
    let url = startUrl;
    let page = 1;
    let total = 0;
    const visited = new Set();

    while (url && !visited.has(url) && page <= 80) {
      visited.add(url);
      console.log('[Wavelength]', isWishlist ? 'Wishlist' : 'Tag #' + tagName, 'pág.', page, '→', url);
      const doc = await fetchDoc(url);
      if (!doc) break;
      const count = extractAlbumsFromDoc(doc, tagName, isWishlist);
      total += count;

      const nextEl = doc.querySelector('a.navlinknext');
      const nextHref = nextEl && nextEl.getAttribute('href');
      if (!nextHref || count === 0) break;
      url = absUrl(nextHref);
      page++;
      await sleep(1200);
    }
    return total;
  }

  // 2. Descubrir todos los tags del usuario (desde la página actual si ya estás en "tags", o cargando /collection/<user>/tags)
  const tagMap = new Map(); // tagName -> url
  const collectTagLinks = (doc) => {
    const links = Array.from(doc.querySelectorAll('a[href*="/stag/"], a[href*="/tag/"], a[href*="/tag."]'));
    for (const a of links) {
      const href = a.getAttribute('href') || '';
      if (!href.toLowerCase().includes('/collection/' + username.toLowerCase() + '/')) continue;
      const m = href.match(/\\/(?:stag|tag)\\/([^\\/?#]+)|\\/tag\\.([^\\/?#,]+)/i);
      const rawName = (a.textContent || '').trim() || (m ? decodeURIComponent(m[1] || m[2] || '') : '');
      const name = rawName.replace(/^#+/, '').trim();
      if (!name || tagMap.has(name.toLowerCase())) continue;
      tagMap.set(name.toLowerCase(), { name, url: absUrl(href) });
    }
  };

  collectTagLinks(document);

  if (tagMap.size === 0) {
    // Buscar enlace a la pestaña "tags" en el DOM o usar URL estándar
    const tagsTab = Array.from(document.querySelectorAll('a[href]')).find((a) =>
      new RegExp('/collection/' + username + '/tags/?$', 'i').test(a.getAttribute('href') || '')
    );
    const tagsUrls = [
      tagsTab ? absUrl(tagsTab.getAttribute('href')) : null,
      'https://rateyourmusic.com/collection/' + encodeURIComponent(username) + '/tags',
      'https://rateyourmusic.com/collection/' + encodeURIComponent(username) + '/tags/',
    ].filter(Boolean);

    for (const tUrl of Array.from(new Set(tagsUrls))) {
      console.log('[Wavelength] Buscando tus tags en', tUrl);
      const tDoc = await fetchDoc(tUrl);
      if (tDoc) {
        collectTagLinks(tDoc);
        if (tagMap.size > 0) break;
      }
      await sleep(800);
    }
  }

  console.log('[Wavelength] Tags encontrados (' + tagMap.size + '):', Array.from(tagMap.values()).map((t) => t.name));

  // 3. Recorrer cada tag individualmente
  for (const { name, url } of tagMap.values()) {
    await crawlPaginated(url, name, false);
    await sleep(1000);
  }

  // 4. Recorrer Wishlist (probando enlace real en pestañas y URLs estándar de RYM)
  const wishTab = Array.from(document.querySelectorAll('a[href]')).find((a) =>
    new RegExp('/collection/' + username + '/wishlist', 'i').test(a.getAttribute('href') || '')
  );
  const wishCandidates = Array.from(
    new Set(
      [
        wishTab ? absUrl(wishTab.getAttribute('href')) : null,
        'https://rateyourmusic.com/collection/' + encodeURIComponent(username) + '/wishlist',
        'https://rateyourmusic.com/collection/' + encodeURIComponent(username) + '/r0.0-5.0,ss.rd,w',
      ].filter(Boolean)
    )
  );
  for (const wUrl of wishCandidates) {
    const foundWish = await crawlPaginated(wUrl, null, true);
    if (foundWish > 0) break;
    await sleep(600);
  }

  // 5. Generar y descargar CSV
  const lines = ['artist,title,tags,want_to_listen'];
  let withTags = 0;
  let withWish = 0;
  for (const it of items.values()) {
    const tagStr = Array.from(it.tags).join('; ');
    if (it.tags.size > 0) withTags++;
    if (it.wishlist) withWish++;
    lines.push([esc(it.artist), esc(it.title), esc(tagStr), esc(it.wishlist ? 'true' : 'false')].join(','));
  }

  const blob = new Blob([lines.join('\\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rym-tags-wishlist-' + username + '.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();

  console.log(
    '[Wavelength] ¡Listo! Descargado CSV con ' + items.size + ' álbumes (' + withTags + ' con tags, ' + withWish + ' en wishlist). Arrástralo a Wavelength → Ajustes → Importar.'
  );
})();`;
