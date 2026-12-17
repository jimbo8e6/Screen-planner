import type { Film } from '../types';
import { IMG_BASE } from './tmdb';

const OUT_W = 300;
const OUT_H = 450;

export function posterSrc(film: Pick<Film, 'poster' | 'customPoster'>, base = IMG_BASE): string | null {
  if (film.customPoster) return film.customPoster;
  return film.poster ? `${base}${film.poster}` : null;
}

// Centre-crops to 2:3 and downsizes so the image stays small enough for local storage and cloud sync
export function fileToPosterDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const target = OUT_W / OUT_H;
      const srcRatio = img.naturalWidth / img.naturalHeight;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      if (srcRatio > target) sw = sh * target;
      else sh = sw / target;
      const sx = (img.naturalWidth - sw) / 2;
      const sy = (img.naturalHeight - sh) / 2;

      const canvas = document.createElement('canvas');
      canvas.width = OUT_W;
      canvas.height = OUT_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('Canvas not supported')); return; }
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, OUT_W, OUT_H);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, OUT_W, OUT_H);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image'));
    };
    img.src = url;
  });
}
