export const POSTER_PROMOS = [
  { id: 'senior',    label: 'Seniors',   file: 'senior-screen.jpg' },
  { id: 'film-club', label: 'Film Club', file: 'film-club.jpg' },
  { id: 'party',     label: 'Party',     file: 'kids-parties.jpg' },
] as const;

export type PosterPromoId = (typeof POSTER_PROMOS)[number]['id'];

export interface PromoBox {
  index: number; // index into the aspects array passed to layoutPromos
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LayoutOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  gap: number;
  minH: number;
  maxH: number;
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest])
  );
}

// Every way to split an ordered list into consecutive rows
function rowSplits<T>(items: T[]): T[][][] {
  if (items.length === 0) return [[]];
  const out: T[][][] = [];
  for (let n = 1; n <= items.length; n++) {
    for (const rest of rowSplits(items.slice(n))) out.push([items.slice(0, n), ...rest]);
  }
  return out;
}

function subsetsOfSize(n: number, k: number): number[][] {
  const out: number[][] = [];
  const walk = (start: number, acc: number[]) => {
    if (acc.length === k) { out.push(acc); return; }
    for (let i = start; i < n; i++) walk(i + 1, [...acc, i]);
  };
  walk(0, []);
  return out;
}

// Lays the images out at one shared height (so they look uniform), arranged in
// whichever rows make them largest while fitting the space. Fits as many as
// possible, dropping later ones first if they can't all be shown at minH.
export function layoutPromos(aspects: number[], o: LayoutOptions): PromoBox[] {
  for (let k = aspects.length; k >= 1; k--) {
    let best = null as { score: number; rows: number[][]; h: number } | null;

    for (const subset of subsetsOfSize(aspects.length, k)) {
      for (const order of permutations(subset)) {
        for (const rows of rowSplits(order)) {
          let h = o.maxH;
          for (const row of rows) {
            const sum = row.reduce((s, i) => s + aspects[i], 0);
            h = Math.min(h, (o.width - o.gap * (row.length - 1)) / sum);
          }
          h = Math.min(h, (o.height - o.gap * (rows.length - 1)) / rows.length);
          if (h < o.minH) continue;
          const score = h * h * order.reduce((s, i) => s + aspects[i], 0);
          if (!best || score > best.score + 0.01) best = { score, rows, h };
        }
      }
      if (best) break; // earliest-listed subset that fits wins
    }

    if (!best) continue;

    const { rows, h } = best;
    const blockH = rows.length * h + (rows.length - 1) * o.gap;
    let y = o.y + (o.height - blockH) / 2;
    const boxes: PromoBox[] = [];
    for (const row of rows) {
      const rowW = row.reduce((s, i) => s + aspects[i] * h, 0) + o.gap * (row.length - 1);
      let x = o.x + (o.width - rowW) / 2;
      for (const i of row) {
        const w = aspects[i] * h;
        boxes.push({ index: i, x, y, w, h });
        x += w + o.gap;
      }
      y += h + o.gap;
    }
    return boxes;
  }
  return [];
}
