import jsPDF from 'jspdf';
import { format, addDays, parseISO } from 'date-fns';
import type { Film, Show, ScreeningType, PosterPromoImage, ManualEvent } from '../types';
import { minutesToTimeString } from './time';
import { triggerDownloadOrShare } from './exportPdf';
import { twoUpA4 } from './twoUp';
import { layoutPromos } from './posterPromos';

const TMDB_IMG = 'https://image.tmdb.org/t/p/w185';

type RGB = [number, number, number];

const WHITE: RGB       = [255, 255, 255];
const ROSE: RGB        = [178, 62, 80];
const ROSE_TINT: RGB   = [251, 237, 239];
const INDIGO: RGB      = [58, 50, 160];
const INK: RGB         = [34, 34, 40];
const MUTED: RGB       = [85, 85, 95];
const DASH: RGB        = [185, 185, 192];
const PLACEHOLDER: RGB = [225, 222, 228];

export const POSTER_SECTION_ORDER: ScreeningType[] = [
  'toddlervision', 'penguins', 'senior', 'film-club', 'cine-circle', 'event-cinema',
];

export const POSTER_SECTION_LABELS: Record<ScreeningType, string> = {
  'toddlervision': 'TODDLER VISION',
  'penguins':      'LITTLE PENGUINS KIDS CLUB',
  'senior':        'SENIOR SCREEN',
  'film-club':     'FILM CLUB',
  'cine-circle':   'CINE CIRCLE',
  'event-cinema':  'EVENT CINEMA',
};

// Shown beside a section's films when it has only one or two, filling the
// space to the right. Editable per section in the poster dialog.
export const DEFAULT_SECTION_DESCRIPTIONS: Partial<Record<ScreeningType, string>> = {
  'senior':        '£6 a ticket. Includes a free hot drink and biscuits.',
  'penguins':      '£4 a ticket. Feature length films for children.',
  'toddlervision': '£3 a ticket. Short films for smaller children.',
  'film-club':     'Member price £5 a ticket. Non-members welcome at usual ticket prices.',
  'cine-circle':   'Member price £6 a ticket. Non-members welcome.',
};

export function sectionDescription(
  type: ScreeningType,
  custom?: Partial<Record<ScreeningType, string>>
): string {
  return (custom?.[type] ?? DEFAULT_SECTION_DESCRIPTIONS[type] ?? '').trim();
}

const CERT_STYLE: Record<string, { bg: RGB; fg: RGB }> = {
  'U':   { bg: [0, 150, 70],   fg: WHITE },
  'PG':  { bg: [244, 188, 0],  fg: [40, 40, 40] },
  '12':  { bg: [222, 108, 28], fg: WHITE },
  '12A': { bg: [222, 108, 28], fg: WHITE },
  '15':  { bg: [214, 44, 92],  fg: WHITE },
  '18':  { bg: [200, 16, 32],  fg: WHITE },
};
const CERT_DEFAULT = { bg: [120, 120, 128] as RGB, fg: WHITE };

// A4 portrait layout (mm)
const PW = 210;
const PH = 297;
const M  = 5.5;
const AW = PW - M * 2;

const FILM_COL = 51.5;
const DAY_COL  = (AW - FILM_COL) / 7;

const HEADER_Y      = 3;
const HEADER_H      = 18;
const DATE_BASELINE = 28.6;
const COLS_Y        = 31;
const COLS_H        = 6;
const TABLE_TOP     = COLS_Y + COLS_H;
const BOTTOM        = PH - 4;

const MAX_ROW_H    = 26;
const MIN_ROW_H    = 16;
const TIME_LINE_H  = 4.8;
const TITLE_LINE_H = 4.6;
const META_H       = 5.3;

const PROMO_GAP   = 3;
const PROMO_MIN_H = 20;
const PROMO_MAX_H = 70;

const BANNER_H    = 6;
const ITEM_ROW_H  = 24;
const SECTION_GAP = 2.5;

const DAY_SHORT = ['FRI', 'SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'];
const DAY_TITLE = ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];

const capH = (pt: number) => pt * 0.3528 * 0.7;

// ── fonts ────────────────────────────────────────────────────────────────────

const FONT_FILES = {
  cond:  'BarlowCondensed-Bold.ttf',
  semi:  'Barlow-SemiBold.ttf',
  reg:   'Barlow-Regular.ttf',
  light: 'Barlow-Light.ttf',
} as const;
type FontKey = keyof typeof FONT_FILES;
const FONT_KEYS = Object.keys(FONT_FILES) as FontKey[];

const FALLBACK: Record<FontKey, [string, string]> = {
  cond:  ['helvetica', 'bold'],
  semi:  ['helvetica', 'bold'],
  reg:   ['helvetica', 'normal'],
  light: ['helvetica', 'normal'],
};

const fontData = new Map<FontKey, string>();

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

async function loadFonts() {
  await Promise.all(FONT_KEYS.map(async (k) => {
    if (fontData.has(k)) return;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}fonts/${FONT_FILES[k]}`);
      if (res.ok) fontData.set(k, toBase64(await res.arrayBuffer()));
    } catch { /* fall back to helvetica */ }
  }));
}

type SetFont = (k: FontKey, size: number, color: RGB) => void;

function registerFonts(doc: jsPDF): SetFont {
  const ok = new Set<FontKey>();
  for (const k of FONT_KEYS) {
    const b64 = fontData.get(k);
    if (!b64) continue;
    try {
      doc.addFileToVFS(FONT_FILES[k], b64);
      doc.addFont(FONT_FILES[k], `poster-${k}`, 'normal');
      ok.add(k);
    } catch { /* fall back to helvetica */ }
  }
  return (k, size, color) => {
    if (ok.has(k)) doc.setFont(`poster-${k}`, 'normal');
    else doc.setFont(...FALLBACK[k]);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
}

// ── images ───────────────────────────────────────────────────────────────────

async function fetchBase64(url: string): Promise<string | null> {
  try {
    // cache:'reload' bypasses any cached non-CORS response (from <img> tags elsewhere in the app)
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'reload' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload  = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function drawImage(doc: jsPDF, data: string | null | undefined, x: number, y: number, w: number, h: number) {
  if (data) {
    try {
      doc.addImage(data, data.startsWith('data:image/png') ? 'PNG' : 'JPEG', x, y, w, h);
      return;
    } catch { /* draw placeholder */ }
  }
  doc.setFillColor(...PLACEHOLDER);
  doc.rect(x, y, w, h, 'F');
}

// ── week helpers ─────────────────────────────────────────────────────────────

function weekDays(weekStart: string) {
  const weekDate = parseISO(weekStart);
  return {
    weekDate,
    dayDates: Array.from({ length: 7 }, (_, i) => format(addDays(weekDate, i), 'yyyy-MM-dd')),
  };
}

export function posterSectionsForWeek(weekStart: string, shows: Show[]): ScreeningType[] {
  const { dayDates } = weekDays(weekStart);
  const types = new Set(
    shows.filter((s) => s.screeningType && dayDates.includes(s.date)).map((s) => s.screeningType)
  );
  return POSTER_SECTION_ORDER.filter((t) => types.has(t));
}

export interface UpcomingEvent {
  key: string;
  title: string;
  date: string;
  startMinute?: number;
  film?: Film;
  poster?: string;
  manualId?: string;
}

// Next Event Cinema dates after the poster week: tagged shows from the schedule plus manual entries
export function upcomingEvents(
  weekStart: string,
  films: Film[],
  shows: Show[],
  manual: ManualEvent[],
  limit = 4
): UpcomingEvent[] {
  const lastDay = weekDays(weekStart).dayDates[6];
  const filmById = new Map(films.map((f) => [f.id, f]));
  const fromSchedule: UpcomingEvent[] = shows
    .filter((s) => s.screeningType === 'event-cinema' && s.date > lastDay && filmById.has(s.filmId))
    .map((s) => {
      const film = filmById.get(s.filmId)!;
      return { key: s.id, title: film.title, date: s.date, startMinute: s.startMinute, film };
    });
  const fromManual: UpcomingEvent[] = manual
    .filter((m) => m.date > lastDay)
    .map((m) => ({ key: m.id, title: m.title, date: m.date, startMinute: m.startMinute, poster: m.poster, manualId: m.id }));
  return [...fromSchedule, ...fromManual]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startMinute ?? 0) - (b.startMinute ?? 0))
    .slice(0, limit);
}

export function formatEventDate(e: Pick<UpcomingEvent, 'date' | 'startMinute'>): string {
  const day = format(parseISO(e.date), 'EEE d MMM');
  return e.startMinute !== undefined ? `${day} · ${minutesToTimeString(e.startMinute)}` : day;
}

// Older event films were saved with this placeholder as their synopsis
const LEGACY_EVENT_OVERVIEW = 'Event cinema screening';

export function blurbFor(film: Film): string {
  const own = film.blurb?.trim();
  if (own) return own;
  const tmdb = film.overview?.trim() ?? '';
  return tmdb === LEGACY_EVENT_OVERVIEW ? '' : tmdb;
}

// ── main export ──────────────────────────────────────────────────────────────

export async function generateShowtimesPoster(
  weekStart: string,
  films: Film[],
  shows: Show[],
  options: {
    cinemaName: string;
    cinemaAddress?: string;
    cinemaPhone?: string;
    cinemaWebsite?: string;
    sectionPrices?: Partial<Record<ScreeningType, string>>;
    sectionDescriptions?: Partial<Record<ScreeningType, string>>;
    promoImages?: PosterPromoImage[];
    upcoming?: UpcomingEvent[];
    leaflet?: boolean; // adds a reverse page with blurbs in place of showtimes
    twoUp?: boolean; // leaflet only: two A5 copies side by side on each A4 sheet
  }
): Promise<{ skipped: string[] }> {
  const upcoming = options.upcoming ?? [];
  const { weekDate, dayDates } = weekDays(weekStart);
  const weekShows = shows.filter((s) => dayDates.includes(s.date));
  const regularShows = weekShows.filter((s) => !s.screeningType);
  const filmById = new Map(films.map((f) => [f.id, f]));

  // Main table: films with regular (untyped) shows, most-screened first
  const regularCount = new Map<string, number>();
  for (const s of regularShows) regularCount.set(s.filmId, (regularCount.get(s.filmId) ?? 0) + 1);
  const mainFilms = [...regularCount.keys()]
    .map((id) => filmById.get(id))
    .filter((f): f is Film => !!f)
    .sort((a, b) =>
      (regularCount.get(b.id)! - regularCount.get(a.id)!) ||
      (b.year - a.year) ||
      a.title.localeCompare(b.title)
    );

  const sections = posterSectionsForWeek(weekStart, shows).map((type) => {
    const typed = weekShows
      .filter((s) => s.screeningType === type)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
    const ids = [...new Set(typed.map((s) => s.filmId))];
    return {
      type,
      shows: typed,
      films: ids.map((id) => filmById.get(id)).filter((f): f is Film => !!f),
    };
  }).filter((s) => s.films.length > 0);

  // Fetch fonts and poster images in parallel
  const imageFilms = [...new Map(
    [...mainFilms, ...sections.flatMap((s) => s.films), ...upcoming.flatMap((e) => (e.film ? [e.film] : []))]
      .map((f) => [f.id, f])
  ).values()];
  const imgCache = new Map<string, string | null>();
  await Promise.all([
    loadFonts(),
    ...imageFilms.filter((f) => f.customPoster || f.poster).map(async (f) => {
      imgCache.set(f.id, f.customPoster ?? await fetchBase64(`${TMDB_IMG}${f.poster}`));
    }),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const setFont = registerFonts(doc);

  const endDate = addDays(weekDate, 6);

  // Draws one side; with blurbs=true the showtimes become film blurbs, same layout
  const drawPage = (blurbs: boolean): string[] => {
    // ── Cinema name header ────────────────────────────────────────────────────
    doc.setFillColor(...ROSE);
    doc.rect(M, HEADER_Y, AW, HEADER_H, 'F');
    {
      const name = (options.cinemaName || 'Cinema').toUpperCase();
      let size = 27;
      let spacing = 1.9;
      let width = 0;
      for (;;) {
        setFont('light', size, WHITE);
        width = doc.getTextWidth(name) + spacing * (name.length - 1);
        if (width <= AW - 10 || size <= 12) break;
        size -= 1;
        spacing = size * 0.07;
      }
      doc.setCharSpace(spacing);
      doc.text(name, (PW - width) / 2, HEADER_Y + HEADER_H / 2 + capH(size) / 2);
      doc.setCharSpace(0);
    }

    // ── Date + contact line ───────────────────────────────────────────────────
    const sameMonth = format(weekDate, 'M') === format(endDate, 'M');
    const dateStr = sameMonth
      ? `FRI ${format(weekDate, 'd')} – THU ${format(endDate, 'd MMMM')}`.toUpperCase()
      : `FRI ${format(weekDate, 'd MMMM')} – THU ${format(endDate, 'd MMMM')}`.toUpperCase();
    setFont('cond', 17, ROSE);
    doc.text(dateStr, M, DATE_BASELINE);
    const dateW = doc.getTextWidth(dateStr);

    const contact = [
      options.cinemaAddress,
      options.cinemaPhone ? `Tel: ${options.cinemaPhone}` : null,
      options.cinemaWebsite,
    ].filter(Boolean).join(' · ');
    if (contact) {
      let size = 7.5;
      setFont('reg', size, MUTED);
      while (doc.getTextWidth(contact) > AW - dateW - 4 && size > 5) {
        size -= 0.25;
        doc.setFontSize(size);
      }
      doc.text(contact, PW - M, DATE_BASELINE, { align: 'right' });
    }

    // ── Column headers ────────────────────────────────────────────────────────
    const drawColumnHeaders = (top: number) => {
      doc.setFillColor(...ROSE);
      doc.rect(M, top, AW, COLS_H, 'F');
      setFont('cond', 10.5, WHITE);
      const baseline = top + COLS_H / 2 + capH(10.5) / 2;
      doc.text('FILM', M + 2, baseline);
      if (blurbs) {
        doc.text('ABOUT THE FILM', M + FILM_COL + 2.5, baseline);
        return;
      }
      for (let i = 0; i < 7; i++) {
        doc.text(
          `${DAY_SHORT[i]} ${format(addDays(weekDate, i), 'd')}`,
          M + FILM_COL + i * DAY_COL + DAY_COL / 2,
          baseline,
          { align: 'center' }
        );
      }
    };
    drawColumnHeaders(COLS_Y);

    // ── Row heights: stretch rows to fill the page above the special sections ─
    const defaultCols = (n: number) => (n === 4 ? 2 : Math.min(3, n));
    const boxHeight = (n: number, cols = defaultCols(n)) => BANNER_H + Math.ceil(n / cols) * ITEM_ROW_H;
    const footerH = sections.reduce((h, s) => h + SECTION_GAP + boxHeight(s.films.length), 0);

    const showsFor = (filmId: string, date: string) =>
      regularShows
        .filter((s) => s.filmId === filmId && s.date === date)
        .sort((a, b) => a.startMinute - b.startMinute);

    const minHeights = mainFilms.map((f) => {
      const maxTimes = Math.max(0, ...dayDates.map((d) => showsFor(f.id, d).length));
      return Math.max(MIN_ROW_H, maxTimes * TIME_LINE_H + 5);
    });
    // Rows that need more height for their times keep it; the rest share
    // what's left so the table and sections still fit on one page.
    const avail = BOTTOM - TABLE_TOP - footerH;
    let baseRowH = mainFilms.length ? Math.min(MAX_ROW_H, avail / mainFilms.length) : 0;
    for (let i = 0; i < mainFilms.length; i++) {
      const tall = minHeights.filter((h) => h > baseRowH);
      const rest = mainFilms.length - tall.length;
      if (rest === 0) break;
      const next = Math.min(MAX_ROW_H, (avail - tall.reduce((a, b) => a + b, 0)) / rest);
      if (next >= baseRowH - 0.01) break;
      baseRowH = next;
    }

    // ── Blurb text helpers ────────────────────────────────────────────────────
    // Cuts to maxLines, ending the last line with an ellipsis (uses the current font)
    const clampLines = (lines: string[], maxLines: number, width: number): string[] => {
      if (lines.length <= maxLines) return lines;
      if (maxLines <= 0) return [];
      const out = lines.slice(0, maxLines);
      let last = out[maxLines - 1].replace(/[\s.,;:]+$/, '');
      while (last && doc.getTextWidth(`${last}…`) > width) last = last.replace(/\s*\S+$/, '');
      out[maxLines - 1] = `${last}…`;
      return out;
    };

    const drawRowBlurb = (text: string, x: number, top: number, w: number, h: number) => {
      if (!text) return;
      const pad = 2.5;
      const tw = w - pad * 2;
      const maxH = h - 3;
      let size = 9;
      let lineH = 0;
      let lines: string[] = [];
      for (;;) {
        setFont('reg', size, INK);
        lineH = size * 0.3528 * 1.3;
        lines = doc.splitTextToSize(text, tw);
        if (lines.length * lineH <= maxH || size <= 6.5) break;
        size -= 0.25;
      }
      lines = clampLines(lines, Math.max(1, Math.floor(maxH / lineH)), tw);
      const first = top + h / 2 - ((lines.length - 1) * lineH) / 2 + capH(size) / 2;
      lines.forEach((line, i) => doc.text(line, x + pad, first + i * lineH));
    };

    // ── Certificate badge ─────────────────────────────────────────────────────
    const drawCert = (cert: string, x: number, centerY: number): number => {
      const label = cert.toUpperCase();
      const style = CERT_STYLE[label] ?? CERT_DEFAULT;
      const h = 3.9;
      setFont('cond', 8, style.fg);
      const w = Math.max(h, doc.getTextWidth(label) + 2.4);
      doc.setFillColor(...style.bg);
      doc.roundedRect(x, centerY - h / 2, w, h, h / 2, h / 2, 'F');
      doc.text(label, x + w / 2, centerY + capH(8) / 2, { align: 'center' });
      return w;
    };

    // ── Main table rows ───────────────────────────────────────────────────────
    let y = TABLE_TOP;
    mainFilms.forEach((film, ri) => {
      const rowH = Math.max(baseRowH, minHeights[ri]);
      if (y + rowH > BOTTOM) {
        doc.addPage();
        drawColumnHeaders(M);
        y = M + COLS_H;
      }

      doc.setFillColor(...(ri % 2 === 0 ? WHITE : ROSE_TINT));
      doc.rect(M, y, AW, rowH, 'F');

      // Poster fills the full row height
      const imgW = rowH * (2 / 3);
      drawImage(doc, imgCache.get(film.id), M, y, imgW, rowH);

      // Title + certificate / note
      const tx = M + imgW + 2.5;
      const tw = FILM_COL - imgW - 3.5;
      setFont('cond', 13, INDIGO);
      const lines: string[] = doc.splitTextToSize(film.title.toUpperCase(), tw).slice(0, 3);
      const cert = film.certificate?.trim();
      const note = film.posterNote?.trim();
      const hasMeta = !!(cert || note);
      const blockH = (lines.length - 1) * TITLE_LINE_H + capH(13) + (hasMeta ? META_H : 0);
      const firstBaseline = y + (rowH - blockH) / 2 + capH(13);
      lines.forEach((line, i) => doc.text(line, tx, firstBaseline + i * TITLE_LINE_H));

      if (hasMeta) {
        const metaY = firstBaseline + (lines.length - 1) * TITLE_LINE_H + 3.35;
        let cx = tx;
        if (cert) cx += drawCert(cert, cx, metaY);
        if (note) {
          setFont('reg', 8, MUTED);
          doc.text(cert ? ` · ${note}` : note, cx + (cert ? 0.4 : 0), metaY + capH(8) / 2);
        }
      }

      if (blurbs) {
        drawRowBlurb(blurbFor(film), M + FILM_COL, y, AW - FILM_COL, rowH);
        y += rowH;
        return;
      }

      // Times
      for (let di = 0; di < 7; di++) {
        const cx = M + FILM_COL + di * DAY_COL + DAY_COL / 2;
        const daySh = showsFor(film.id, dayDates[di]);
        if (daySh.length === 0) {
          setFont('reg', 11, DASH);
          doc.text('–', cx, y + rowH / 2 + capH(11) / 2, { align: 'center' });
          continue;
        }
        setFont('semi', 11.5, INK);
        const first = y + rowH / 2 - ((daySh.length - 1) * TIME_LINE_H) / 2 + capH(11.5) / 2;
        daySh.forEach((sh, i) => {
          doc.text(minutesToTimeString(sh.startMinute), cx, first + i * TIME_LINE_H, { align: 'center' });
        });
      }

      y += rowH;
    });

    // ── Boxed sections (special screenings, upcoming events) ──────────────────
    interface BoxItem {
      image: string | null | undefined;
      title: string;
      cert?: string;
      detail: string;
      small?: boolean; // detail is a blurb: smaller text, as many lines as fit
    }

    // `aside` is text drawn in the space to the right of the items, which then
    // take `itemW` each instead of sharing the full width.
    const drawItemBox = (
      top: number, label: string, items: BoxItem[], cols: number,
      itemW = AW / cols, aside?: string
    ) => {
      const h = boxHeight(items.length, cols);
      doc.setFillColor(...ROSE_TINT);
      doc.roundedRect(M, top, AW, h, 2, 2, 'F');
      doc.setFillColor(...ROSE);
      doc.roundedRect(M, top, AW, BANNER_H, 2, 2, 'F');
      doc.rect(M, top + BANNER_H - 2, AW, 2, 'F');
      doc.setDrawColor(...ROSE);
      doc.setLineWidth(0.3);
      doc.roundedRect(M, top, AW, h, 2, 2, 'S');

      setFont('cond', 11, WHITE);
      doc.text(label, PW / 2, top + BANNER_H / 2 + capH(11) / 2, { align: 'center' });

      const IMG_W = 14;
      const IMG_H = 20;
      const LINE_H = 4.2;

      items.forEach((item, idx) => {
        const ix = M + (idx % cols) * itemW;
        const iy = top + BANNER_H + Math.floor(idx / cols) * ITEM_ROW_H;

        drawImage(doc, item.image, ix + 2.5, iy + (ITEM_ROW_H - IMG_H) / 2, IMG_W, IMG_H);

        const tx = ix + 2.5 + IMG_W + 3;
        const tw = itemW - (2.5 + IMG_W + 3) - 2.5;

        setFont('semi', 9.5, INDIGO);
        const titleLines: string[] = doc.splitTextToSize(item.title, tw).slice(0, 3);
        const lastTitleW = doc.getTextWidth(titleLines[titleLines.length - 1]);

        const cert = item.cert?.trim();
        const certText = cert ? `(${cert.toUpperCase()})` : '';
        setFont('reg', 9.5, INDIGO);
        const certW = certText ? doc.getTextWidth(certText) : 0;
        const certInline = !!certText && lastTitleW + 1.2 + certW <= tw;

        const titleCount = titleLines.length + (certText && !certInline ? 1 : 0);
        const detailLineH = item.small ? 3.2 : LINE_H;
        const setDetailFont = () =>
          item.small ? setFont('reg', 7.5, INK) : setFont('semi', 9.5, INDIGO);
        setDetailFont();
        const maxDetail = item.small
          ? Math.floor((ITEM_ROW_H - 4 - capH(9.5) - (titleCount - 1) * LINE_H) / detailLineH)
          : 2;
        const detailLines = clampLines(item.detail ? doc.splitTextToSize(item.detail, tw) : [], maxDetail, tw);

        const blockH = (titleCount - 1) * LINE_H + capH(9.5) + detailLines.length * detailLineH;
        let baseline = iy + (ITEM_ROW_H - blockH) / 2 + capH(9.5);

        setFont('semi', 9.5, INDIGO);
        titleLines.forEach((line, i) => {
          doc.text(line, tx, baseline);
          if (i < titleLines.length - 1) baseline += LINE_H;
        });
        if (certText) {
          setFont('reg', 9.5, INDIGO);
          if (certInline) {
            doc.text(certText, tx + lastTitleW + 1.2, baseline);
          } else {
            baseline += LINE_H;
            doc.text(certText, tx, baseline);
          }
        }
        setDetailFont();
        detailLines.forEach((line) => {
          baseline += detailLineH;
          doc.text(line, tx, baseline);
        });
      });

      if (aside) {
        const ax = M + cols * itemW;
        const aw = AW - cols * itemW;
        const bodyTop = top + BANNER_H;
        const bodyH = h - BANNER_H;
        doc.setDrawColor(...ROSE);
        doc.setLineWidth(0.3);
        doc.line(ax, bodyTop + 3, ax, top + h - 3);
        const pad = 5;
        let size = 12;
        let lines: string[] = [];
        let lineH = 0;
        for (; size >= 8; size -= 0.5) {
          setFont('semi', size, INK);
          lineH = size * 0.3528 * 1.3;
          lines = doc.splitTextToSize(aside, aw - 2 * pad);
          if (lines.length * lineH <= bodyH - 4) break;
        }
        lines = clampLines(lines, Math.max(1, Math.floor((bodyH - 4) / lineH)), aw - 2 * pad);
        const blockH = (lines.length - 1) * lineH + capH(size);
        let base = bodyTop + (bodyH - blockH) / 2 + capH(size);
        lines.forEach((line) => {
          doc.text(line, ax + aw / 2, base, { align: 'center' });
          base += lineH;
        });
      }

      return h;
    };

    for (const section of sections) {
      const cols = defaultCols(section.films.length);
      const h = boxHeight(section.films.length, cols);
      y += SECTION_GAP;
      if (y + h > BOTTOM) {
        doc.addPage();
        y = M;
      }
      // With one or two films there's room beside them for the description.
      const n = section.films.length;
      const desc = n <= 2 ? sectionDescription(section.type, options.sectionDescriptions) : '';
      const price = desc ? '' : options.sectionPrices?.[section.type]?.trim();
      y += drawItemBox(
        y,
        POSTER_SECTION_LABELS[section.type] + (price ? ` · ${price}` : ''),
        section.films.map((film) => ({
          image: imgCache.get(film.id),
          title: film.title,
          cert: film.certificate,
          small: blurbs,
          detail: blurbs
            ? blurbFor(film)
            : section.shows
              .filter((s) => s.filmId === film.id)
              .map((s) => `${DAY_TITLE[dayDates.indexOf(s.date)]} ${minutesToTimeString(s.startMinute)}`)
              .join(', '),
        })),
        cols,
        desc ? AW / (n === 1 ? 2 : 3) : AW / cols,
        desc || undefined
      );
    }

    // ── Upcoming Event Cinema, only if it fits in the space left ──────────────
    const skipped: string[] = [];
    if (upcoming.length > 0) {
      const n = upcoming.length;
      const colOptions = n === 4 ? [2, 4] : [defaultCols(n)];
      const cols = colOptions.find((c) => y + SECTION_GAP + boxHeight(n, c) <= BOTTOM);
      if (cols === undefined) {
        skipped.push('Upcoming Event Cinema');
      } else {
        y += SECTION_GAP;
        y += drawItemBox(
          y,
          'UPCOMING EVENT CINEMA',
          upcoming.map((e) => ({
            image: e.poster ?? (e.film ? imgCache.get(e.film.id) : null),
            title: e.title,
            cert: e.film?.certificate,
            detail: formatEventDate(e),
          })),
          cols
        );
      }
    }

    // ── Promo images in whatever space is left on the last page ──────────────
    const promos = options.promoImages ?? [];
    const promoTop = y + PROMO_GAP;
    const boxes = layoutPromos(
      promos.map(({ dataUrl }) => {
        const { width, height } = doc.getImageProperties(dataUrl);
        return width / height;
      }),
      { x: M, y: promoTop, width: AW, height: BOTTOM - promoTop, gap: PROMO_GAP, minH: PROMO_MIN_H, maxH: PROMO_MAX_H }
    );
    for (const box of boxes) {
      doc.saveGraphicsState();
      doc.roundedRect(box.x, box.y, box.w, box.h, 2, 2, null);
      doc.clip();
      doc.discardPath();
      doc.addImage(promos[box.index].dataUrl, 'JPEG', box.x, box.y, box.w, box.h);
      doc.restoreGraphicsState();
      doc.setDrawColor(...ROSE);
      doc.setLineWidth(0.3);
      doc.roundedRect(box.x, box.y, box.w, box.h, 2, 2, 'S');
    }
    const placed = new Set(boxes.map((b) => promos[b.index].id));
    return [...skipped, ...promos.filter((p) => !placed.has(p.id)).map((p) => p.name)];
  };

  const skipped = drawPage(false);
  if (options.leaflet) {
    doc.addPage();
    drawPage(true);
  }

  // ── Output ────────────────────────────────────────────────────────────────
  const kind = options.leaflet ? 'leaflet' : 'showtimes';
  const twoUp = options.leaflet && options.twoUp;
  const name = `${kind}${twoUp ? '-2up' : ''}-${weekStart}.pdf`;
  const title = `${options.leaflet ? 'Leaflet' : 'Showtimes'} ${format(weekDate, 'd MMM')}–${format(endDate, 'd MMM yyyy')}`;
  doc.setProperties({ title });
  const blob = twoUp
    ? new Blob([(await twoUpA4(doc.output('arraybuffer'))) as BlobPart], { type: 'application/pdf' })
    : doc.output('blob');
  triggerDownloadOrShare(blob, name, title);
  return { skipped };
}
