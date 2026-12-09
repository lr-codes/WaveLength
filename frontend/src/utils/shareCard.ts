import { FALLBACK_COVER, yearOf } from './helpers';

export interface ShareCardInput {
  title: string;
  artist: string;
  coverImage?: string;
  releaseDate?: string;
  rating?: number | null;
  username?: string;
  note?: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    let last = lines[maxLines - 1];
    while (ctx.measureText(`${last}…`).width > maxWidth && last.length > 1) {
      last = last.slice(0, -1);
    }
    if (words.join(' ').length > lines.join(' ').length) {
      lines[maxLines - 1] = `${last.trimEnd()}…`;
    }
  }
  return lines;
}

/**
 * Genera una tarjeta vertical 1080x1920 (formato Stories / WhatsApp) con la portada,
 * fondo ambiental difuminado, título, artista, valoración en estrellas y firma Wavelength.
 */
export async function generateAlbumShareCardBlob(input: ShareCardInput): Promise<Blob> {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');

  // Fondo base oscuro Wavelength
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#08101a');
  bgGrad.addColorStop(0.5, '#0f1c2e');
  bgGrad.addColorStop(1, '#070c14');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const coverSrc = input.coverImage || FALLBACK_COVER;
  const coverImg = (await loadImage(coverSrc)) || (await loadImage(FALLBACK_COVER));

  // Fondo ambiental difuminado a partir de la portada
  if (coverImg) {
    ctx.save();
    ctx.filter = 'blur(72px) saturate(1.35) brightness(0.42)';
    const scale = Math.max(W / coverImg.width, H / coverImg.height) * 1.15;
    const dw = coverImg.width * scale;
    const dh = coverImg.height * scale;
    ctx.drawImage(coverImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.restore();
  }

  // Viñeta oscura para asegurar contraste
  const vignette = ctx.createLinearGradient(0, 0, 0, H);
  vignette.addColorStop(0, 'rgba(7, 12, 20, 0.55)');
  vignette.addColorStop(0.45, 'rgba(7, 12, 20, 0.25)');
  vignette.addColorStop(1, 'rgba(7, 12, 20, 0.88)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  // Tarjeta central glass
  const cardX = 96;
  const cardY = 240;
  const cardW = W - 192;
  const cardH = 1360;
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 46);
  ctx.fillStyle = 'rgba(13, 21, 33, 0.68)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.stroke();
  ctx.restore();

  // Portada cuadrada con sombra
  const artSize = 740;
  const artX = (W - artSize) / 2;
  const artY = cardY + 78;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 55;
  ctx.shadowOffsetY = 24;
  drawRoundedRect(ctx, artX, artY, artSize, artSize, 28);
  ctx.fillStyle = '#121b26';
  ctx.fill();
  ctx.restore();

  if (coverImg) {
    ctx.save();
    drawRoundedRect(ctx, artX, artY, artSize, artSize, 28);
    ctx.clip();
    ctx.drawImage(coverImg, artX, artY, artSize, artSize);
    ctx.restore();
  }

  // Borde sutil sobre la portada
  ctx.save();
  drawRoundedRect(ctx, artX, artY, artSize, artSize, 28);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.stroke();
  ctx.restore();

  // Título
  let cursorY = artY + artSize + 88;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '800 54px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const titleLines = wrapText(ctx, input.title, artSize, 2);
  for (const line of titleLines) {
    ctx.fillText(line, W / 2, cursorY);
    cursorY += 66;
  }

  // Artista y año
  cursorY += 6;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 36px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const sub = input.releaseDate ? `${input.artist} · ${yearOf(input.releaseDate)}` : input.artist;
  const subLines = wrapText(ctx, sub, artSize, 1);
  ctx.fillText(subLines[0] || sub, W / 2, cursorY);
  cursorY += 78;

  // Valoración en estrellas si existe
  if (input.rating != null && input.rating > 0) {
    const fullStars = Math.floor(input.rating);
    const hasHalf = input.rating % 1 >= 0.5;
    const starStr = `${'★'.repeat(fullStars)}${hasHalf ? '½' : ''}`;
    ctx.fillStyle = '#f59e0b';
    ctx.font = '700 54px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(`${starStr}  ${input.rating.toFixed(1)}`, W / 2, cursorY);
    cursorY += 66;
  }

  // Usuario o nota opcional
  if (input.username) {
    ctx.fillStyle = '#38bdf8';
    ctx.font = '600 30px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(`@${input.username}`, W / 2, cardY + cardH - 56);
  }

  // Branding inferior Wavelength
  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.font = '800 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('WAVELENGTH', W / 2, H - 135);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
  ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('Tu diario musical', W / 2, H - 94);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('No se pudo exportar la imagen'));
      },
      'image/png',
      0.95
    );
  });
}

export async function shareOrDownloadAlbumCard(input: ShareCardInput): Promise<'shared' | 'downloaded'> {
  const blob = await generateAlbumShareCardBlob(input);
  const safeName = `${input.artist}-${input.title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const filename = `wavelength-${safeName || 'album'}.png`;
  const file = new File([blob], filename, { type: 'image/png' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({
      title: `${input.title} · ${input.artist}`,
      text:
        input.rating != null
          ? `${input.title} de ${input.artist} — ${input.rating.toFixed(1)}★ en Wavelength`
          : `${input.title} de ${input.artist} en Wavelength`,
      files: [file],
    });
    return 'shared';
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
