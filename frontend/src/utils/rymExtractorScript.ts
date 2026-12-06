/**
 * Script autocontenido para ejecutar en la consola del navegador (F12 → Console)
 * estando logueado en https://rateyourmusic.com.
 *
 * Recorre las páginas de colección (para extraer Tags personalizados) y Wishlist
 * del propio usuario usando su sesión activa (evitando bloqueos de Cloudflare),
 * con pausas seguras entre páginas, y descarga `rym-tags-wishlist.csv` listo
 * para arrastrar a Wavelength → Ajustes → Importar CSV.
 */
export const RYM_EXTRACTOR_SCRIPT = `(async () => {
  if (!location.hostname.includes('rateyourmusic.com')) {
    alert('Abre primero tu perfil en rateyourmusic.com y ejecuta este script ahí.');
    return;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (v) => '"' + String(v || '').replace(/"/g, '""') + '"';

  // Detectar usuario desde la URL (/~usuario o /collection/usuario) o cabecera de RYM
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

  console.log('[Wavelength] Iniciando extracción de Tags y Wishlist para:', username);

  const parser = new DOMParser();
  const items = new Map(); // key -> { artist, title, tags: Set, wishlist: boolean }

  const addItem = (artist, title, tags, wishlist) => {
    const a = (artist || '').replace(/\\s+/g, ' ').trim();
    const t = (title || '').replace(/\\s+/g, ' ').trim();
    if (!t) return;
    const key = (a + '||' + t).toLowerCase();
    const cur = items.get(key) || { artist: a, title: t, tags: new Set(), wishlist: false };
    for (const tg of tags || []) {
      const clean = String(tg || '').replace(/^#+/, '').trim().toLowerCase();
      if (clean) cur.tags.add(clean);
    }
    if (wishlist) cur.wishlist = true;
    items.set(key, cur);
  };

  async function scrapeSection(basePath, isWishlist) {
    let page = 1;
    let totalRows = 0;
    while (page <= 80) {
      const url = 'https://rateyourmusic.com/collection/' + encodeURIComponent(username) + '/' + basePath + '/' + page;
      console.log('[Wavelength] Leyendo', url);
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        console.warn('[Wavelength] HTTP', res.status, 'en', url);
        break;
      }
      const html = await res.text();
      const doc = parser.parseFromString(html, 'text/html');
      const rows = Array.from(doc.querySelectorAll('table.mbgen tr'));
      let pageAdded = 0;

      for (const tr of rows) {
        const albumEl = tr.querySelector('a.album, a[href*="/release/"]');
        if (!albumEl) continue;
        const artistEls = Array.from(tr.querySelectorAll('a.artist, a[href*="/artist/"]'));
        const artist = artistEls.map((el) => el.textContent.trim()).filter(Boolean).join(', ');
        const title = (albumEl.textContent || '').trim();
        const tagEls = Array.from(tr.querySelectorAll('a[href*="/stag/"], .or_q_tag_td a, .or_q_tags a'));
        const tags = tagEls
          .map((el) => (el.textContent || '').trim())
          .filter((txt) => txt && txt.length <= 60 && !/^edit$/i.test(txt));

        if (isWishlist || tags.length > 0) {
          addItem(artist, title, tags, isWishlist);
          pageAdded++;
        }
      }

      totalRows += pageAdded;
      const hasNext = Boolean(doc.querySelector('a.navlinknext'));
      if (!hasNext || rows.length < 2) break;
      page++;
      await sleep(1300);
    }
    return totalRows;
  }

  // 1. Recorrer colección completa (250 por página) para capturar todos los Tags
  await scrapeSection('d.a,a.a,n250', false);
  await sleep(1200);
  // 2. Recorrer Wishlist (250 por página)
  await scrapeSection('wishlist,n250', true);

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
