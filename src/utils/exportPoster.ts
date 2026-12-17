import jsPDF from 'jspdf';
import { format, addDays } from 'date-fns';
import type { Film, Show, ScreeningType } from '../types';
import { minutesToTimeString } from './time';
import { triggerDownloadOrShare } from './exportPdf';

// ── constants ────────────────────────────────────────────────────────────────

const TMDB_IMG = 'https://image.tmdb.org/t/p/w185';

const HEADER_RED: [number, number, number] = [182, 34, 34];

// Section banner colours matching the app's screeningTypes colours
const SECTION_CONFIG: Record<ScreeningType, { label: string; rgb: [number, number, number] }> = {
  'toddlervision': { label: 'TODDLER VISION',          rgb: [4,   120,  87] },
  'penguins':      { label: 'LITTLE PENGUINS KIDS CLUB', rgb: [29,  78, 216] },
  'senior':        { label: 'SENIOR SCREEN',            rgb: [180, 83,   9] },
  'film-club':     { label: 'FILM CLUB',                rgb: [185, 28,  28] },
  'cine-circle':   { label: 'CINE CIRCLE',              rgb: [109, 40, 217] },
};
const EVENT_CINEMA_RGB: [number, number, number] = [80, 30, 110];
const SECTION_ORDER: ScreeningType[] = ['toddlervision', 'penguins', 'senior', 'film-club', 'cine-circle'];

const CERT_RGB: Record<string, [number, number, number]> = {
  'U':   [60, 150,  0],
  'PG':  [210, 130,  0],
  '12':  [210,  80,  0],
  '12A': [210,  80,  0],
  '15':  [190,   0,  0],
  '18':  [120,   0, 50],
  'TBC': [110, 110, 110],
};

// A4 portrait layout (mm)
const PW = 210;      // page width
const PH = 297;      // page height
const LM = 7;        // left margin
const RM = 7;        // right margin
const AW = PW - LM - RM;  // available width = 196

const FILM_COL  = 48;             // film+poster column width
const DAY_COL   = (AW - FILM_COL) / 7;  // ≈21.1 mm

const HEADER_H  = 13;   // cinema name bar
const DATE_H    = 8;    // date + contact bar
const COL_H     = 7;    // column header row

const IMG_W     = 9;    // poster width in mm
const IMG_H     = 13.5; // poster height in mm (≈ 2:3 ratio)
const ROW_PAD   = 2;    // top / bottom padding inside a row
const TIME_H    = 4;    // mm per time line
const MIN_ROW_H = IMG_H + ROW_PAD * 2;

const DAY_SHORT = ['FRI', 'SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'];

// ── helpers ──────────────────────────────────────────────────────────────────

async function fetchBase64(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width  = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(null); return; }
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function certRgb(cert: string): [number, number, number] {
  return CERT_RGB[cert.toUpperCase()] ?? [110, 110, 110];
}

function drawCert(doc: jsPDF, cert: string, x: number, y: number) {
  const w = cert.length <= 2 ? 6 : 8;
  const h = 3.5;
  const [r, g, b] = certRgb(cert);
  doc.setFillColor(r, g, b);
  doc.roundedRect(x, y, w, h, 1, 1, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.5);
  doc.text(cert.toUpperCase(), x + w / 2, y + h - 0.9, { align: 'center' });
  doc.setTextColor(0, 0, 0);
}

function tryAddImage(doc: jsPDF, data: string | null | undefined, x: number, y: number, w: number, h: number) {
  if (!data) {
    doc.setFillColor(210, 210, 210);
    doc.rect(x, y, w, h, 'F');
    return;
  }
  try {
    doc.addImage(data, 'JPEG', x, y, w, h);
  } catch {
    doc.setFillColor(210, 210, 210);
    doc.rect(x, y, w, h, 'F');
  }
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
  }
): Promise<void> {
  const weekDate = new Date(weekStart);
  const dayDates = Array.from({ length: 7 }, (_, i) =>
    format(addDays(weekDate, i), 'yyyy-MM-dd')
  );

  const weekShows = shows.filter(s => dayDates.includes(s.date));
  const regularShows = weekShows.filter(s => !s.screeningType);

  // --- Categorise films -----------------------------------------------------

  // Main table: films with at least one regular (un-typed) show
  const mainFilmIds = new Set(regularShows.map(s => s.filmId));
  const mainFilms = films
    .filter(f => mainFilmIds.has(f.id))
    .sort((a, b) => a.title.localeCompare(b.title));

  // Special sections: shows grouped by screeningType
  const specialByType = new Map<ScreeningType, Show[]>();
  for (const type of SECTION_ORDER) {
    const typed = weekShows.filter(s => s.screeningType === type);
    if (typed.length > 0) specialByType.set(type, typed);
  }

  // Event Cinema: films with specialScreening set that aren't in the main table
  const eventFilms = films.filter(f =>
    f.specialScreening && !mainFilmIds.has(f.id) && weekShows.some(s => s.filmId === f.id)
  );

  // --- Fetch poster images --------------------------------------------------

  const needImages = [
    ...mainFilms,
    ...eventFilms,
    ...Array.from(specialByType.values()).flatMap(ss => {
      const ids = new Set(ss.map(s => s.filmId));
      return films.filter(f => ids.has(f.id));
    }),
  ];
  const unique = [...new Map(needImages.map(f => [f.id, f])).values()];

  const imgCache = new Map<string, string | null>();
  await Promise.all(
    unique.filter(f => f.poster).map(async f => {
      imgCache.set(f.id, await fetchBase64(`${TMDB_IMG}${f.poster}`));
    })
  );

  // --- Build PDF ------------------------------------------------------------

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = 0;

  // ── Cinema name header ────────────────────────────────────────────────────
  const [hr, hg, hb] = HEADER_RED;
  doc.setFillColor(hr, hg, hb);
  doc.rect(0, 0, PW, HEADER_H, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setCharSpace(3);
  doc.text((options.cinemaName || 'CINEMA').toUpperCase(), PW / 2, HEADER_H - 3.2, { align: 'center' });
  doc.setCharSpace(0);
  y = HEADER_H;

  // ── Date + contact bar ────────────────────────────────────────────────────
  const startD = format(weekDate, 'd');
  const endDate = addDays(weekDate, 6);
  const endD    = format(endDate, 'd');
  const month   = format(endDate, 'MMMM').toUpperCase();
  const dateStr = `FRI ${startD} – THU ${endD} ${month}`;

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(dateStr, LM, y + DATE_H - 2.5);

  const contact = [
    options.cinemaAddress,
    options.cinemaPhone  ? `Tel: ${options.cinemaPhone}` : null,
    options.cinemaWebsite,
  ].filter(Boolean).join(' · ');
  if (contact) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(contact, PW - RM, y + DATE_H - 2.5, { align: 'right' });
  }
  y += DATE_H;

  // ── Column headers ────────────────────────────────────────────────────────
  doc.setFillColor(hr, hg, hb);
  doc.rect(LM, y, AW, COL_H, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('FILM', LM + FILM_COL / 2, y + COL_H - 2.2, { align: 'center' });
  for (let i = 0; i < 7; i++) {
    const cx = LM + FILM_COL + i * DAY_COL;
    doc.text(
      `${DAY_SHORT[i]} ${format(addDays(weekDate, i), 'd')}`,
      cx + DAY_COL / 2, y + COL_H - 2.2,
      { align: 'center' }
    );
  }
  y += COL_H;

  // ── Main table rows ───────────────────────────────────────────────────────
  for (let ri = 0; ri < mainFilms.length; ri++) {
    const film = mainFilms[ri];

    // Row height driven by max shows in any day column
    let maxTimes = 0;
    for (const date of dayDates) {
      const n = regularShows.filter(s => s.filmId === film.id && s.date === date).length;
      if (n > maxTimes) maxTimes = n;
    }
    const rowH = Math.max(MIN_ROW_H, maxTimes * TIME_H + ROW_PAD * 2);

    // Page overflow
    if (y + rowH > PH - 10) { doc.addPage(); y = 5; }

    // Row background
    doc.setFillColor(...(ri % 2 === 0 ? [255, 255, 255] as [number,number,number] : [245, 245, 248] as [number,number,number]));
    doc.rect(LM, y, AW, rowH, 'F');

    // Poster
    tryAddImage(doc, imgCache.get(film.id), LM + 1, y + ROW_PAD, IMG_W, IMG_H);

    // Title
    const tx = LM + IMG_W + 2.5;
    const tw = FILM_COL - IMG_W - 4;
    doc.setTextColor(20, 20, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    const lines = doc.splitTextToSize(film.title.toUpperCase(), tw);
    const titleY = y + ROW_PAD + 3.5;
    doc.text(lines.slice(0, 3), tx, titleY);
    // Certificate badge
    if (film.certificate) {
      const badgeY = titleY + Math.min(lines.length, 3) * 3.2 + 0.5;
      drawCert(doc, film.certificate, tx, badgeY);
    }

    // Grid lines
    doc.setDrawColor(210, 210, 210);
    doc.setLineWidth(0.1);
    doc.rect(LM, y, AW, rowH);
    doc.line(LM + FILM_COL, y, LM + FILM_COL, y + rowH);
    for (let i = 1; i < 7; i++) {
      const cx = LM + FILM_COL + i * DAY_COL;
      doc.line(cx, y, cx, y + rowH);
    }

    // Times per day
    for (let di = 0; di < 7; di++) {
      const cx = LM + FILM_COL + di * DAY_COL;
      const daySh = regularShows
        .filter(s => s.filmId === film.id && s.date === dayDates[di])
        .sort((a, b) => a.startMinute - b.startMinute);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);

      if (daySh.length === 0) {
        doc.setTextColor(180, 180, 180);
        doc.text('–', cx + DAY_COL / 2, y + rowH / 2 + 1.5, { align: 'center' });
      } else {
        doc.setTextColor(20, 20, 20);
        const blockH = daySh.length * TIME_H;
        const startTY = y + (rowH - blockH) / 2 + TIME_H - 1;
        daySh.forEach((sh, i) => {
          doc.text(
            minutesToTimeString(sh.startMinute),
            cx + DAY_COL / 2,
            startTY + i * TIME_H,
            { align: 'center' }
          );
        });
      }
    }

    y += rowH;
  }

  // Bottom edge of main table
  doc.setDrawColor(210, 210, 210);
  doc.line(LM, y, LM + AW, y);

  // ── Special sections (toddlervision, penguins, etc.) ──────────────────────
  const BANNER_H = 7;
  const ITEM_H   = 20;      // height of special item area (below banner)
  const ITEM_IMG_W = 10;
  const ITEM_IMG_H = 15;

  function drawSection(
    label: string,
    rgb: [number, number, number],
    sectionFilms: Film[],
    sectionShows: Show[]
  ) {
    const totalH = BANNER_H + ITEM_H + ROW_PAD * 2;
    if (y + totalH > PH - 4) { doc.addPage(); y = 5; }

    // Banner
    doc.setFillColor(...rgb);
    doc.rect(LM, y, AW, BANNER_H, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(label, PW / 2, y + BANNER_H - 2.1, { align: 'center' });
    y += BANNER_H;

    // Item background
    doc.setFillColor(250, 250, 250);
    doc.rect(LM, y, AW, ITEM_H + ROW_PAD * 2, 'F');
    doc.setDrawColor(220, 220, 220);
    doc.rect(LM, y, AW, ITEM_H + ROW_PAD * 2);

    if (sectionFilms.length === 0) { y += ITEM_H + ROW_PAD * 2; return; }

    const itemW = AW / sectionFilms.length;

    for (let idx = 0; idx < sectionFilms.length; idx++) {
      const film = sectionFilms[idx];
      const ix = LM + idx * itemW;

      // Poster
      tryAddImage(doc, imgCache.get(film.id), ix + 2, y + ROW_PAD, ITEM_IMG_W, ITEM_IMG_H);

      // Text area
      const ftx = ix + ITEM_IMG_W + 3.5;
      const ftw = itemW - ITEM_IMG_W - 5;

      doc.setTextColor(20, 20, 20);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      const tl = doc.splitTextToSize(film.title, ftw);
      const fy = y + ROW_PAD + 4;
      doc.text(tl.slice(0, 2), ftx, fy);

      let nextY = fy + Math.min(tl.length, 2) * 3.2;

      if (film.certificate) {
        drawCert(doc, film.certificate, ftx, nextY + 0.5);
        nextY += 4.5;
      }

      // Show times
      const filmSh = sectionShows
        .filter(s => s.filmId === film.id)
        .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(40, 40, 40);
      filmSh.slice(0, 3).forEach(sh => {
        const di = dayDates.indexOf(sh.date);
        const dl = di >= 0 ? DAY_SHORT[di] : '?';
        doc.text(`${dl} ${minutesToTimeString(sh.startMinute)}`, ftx, nextY + 1);
        nextY += 3.2;
      });

      // Divider between items
      if (idx < sectionFilms.length - 1) {
        doc.setDrawColor(210, 210, 210);
        doc.line(ix + itemW, y, ix + itemW, y + ITEM_H + ROW_PAD * 2);
      }
    }

    y += ITEM_H + ROW_PAD * 2;
  }

  for (const type of SECTION_ORDER) {
    const typedShows = specialByType.get(type);
    if (!typedShows) continue;
    const cfg = SECTION_CONFIG[type];
    const filmIds = new Set(typedShows.map(s => s.filmId));
    const sectionFilms = films.filter(f => filmIds.has(f.id));
    drawSection(cfg.label, cfg.rgb, sectionFilms, typedShows);
  }

  if (eventFilms.length > 0) {
    const evShows = weekShows.filter(s => eventFilms.some(f => f.id === s.filmId));
    drawSection('EVENT CINEMA', EVENT_CINEMA_RGB, eventFilms, evShows);
  }

  // ── Output ────────────────────────────────────────────────────────────────
  const name = `showtimes-${weekStart}.pdf`;
  const title = `Showtimes ${format(weekDate, 'd MMM')}–${format(addDays(weekDate, 6), 'd MMM yyyy')}`;
  triggerDownloadOrShare(doc.output('blob'), name, title);
}
