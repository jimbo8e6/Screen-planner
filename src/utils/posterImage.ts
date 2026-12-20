import type { Film } from '../types';
import { IMG_BASE } from './tmdb';

const OUT_W = 300;
const OUT_H = 450;
const PROMO_MAX_SIDE = 1400;

export function posterSrc(film: Pick<Film, 'poster' | 'customPoster'>, base = IMG_BASE): string | null {
  if (film.customPoster) return film.customPoster;
  return film.poster ? `${base}${film.poster}` : null;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image')); };
    img.src = url;
  });
}

function toJpeg(img: HTMLImageElement, w: number, h: number, sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.82);
}

// Centre-crops to 2:3 and downsizes so the image stays small enough for local storage and cloud sync
export async function fileToPosterDataUrl(file: File): Promise<string> {
  const img = await loadImage(file);
  const target = OUT_W / OUT_H;
  const srcRatio = img.naturalWidth / img.naturalHeight;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (srcRatio > target) sw = sh * target;
  else sh = sw / target;
  return toJpeg(img, OUT_W, OUT_H, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh);
}

// Keeps the whole image (no crop), longest side capped so it stays small enough to save and sync
export async function fileToPromoDataUrl(file: File): Promise<string> {
  const img = await loadImage(file);
  const scale = Math.min(1, PROMO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  return toJpeg(img, Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale));
}
