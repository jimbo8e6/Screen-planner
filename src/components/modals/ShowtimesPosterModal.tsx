import { useState } from 'react';
import { X, Image } from 'lucide-react';
import { useStore } from '../../store';
import { generateShowtimesPoster, posterSectionsForWeek, upcomingEvents, POSTER_SECTION_LABELS, POSTER_SECTION_ORDER, sectionDescription } from '../../utils/exportPoster';
import { fileToPromoDataUrl } from '../../utils/posterImage';
import { PosterUpload } from '../films/PosterUpload';
import { UpcomingEventsEditor } from './UpcomingEventsEditor';
import type { ScreeningType } from '../../types';

const MAX_PROMOS = 6;

interface Props {
  onClose: () => void;
  leaflet?: boolean;
}

export function ShowtimesPosterModal({ onClose, leaflet = false }: Props) {
  const weekStart   = useStore(s => s.weekStart);
  const films       = useStore(s => s.films);
  const shows       = useStore(s => s.shows);
  const storedName  = useStore(s => s.cinemaName);
  const storedAddr  = useStore(s => s.cinemaAddress);
  const storedPhone = useStore(s => s.cinemaPhone);
  const storedWeb   = useStore(s => s.cinemaWebsite);
  const setCinemaName    = useStore(s => s.setCinemaName);
  const setCinemaAddress = useStore(s => s.setCinemaAddress);
  const setCinemaPhone   = useStore(s => s.setCinemaPhone);
  const setCinemaWebsite = useStore(s => s.setCinemaWebsite);
  const storedPrices = useStore(s => s.posterSectionPrices);
  const setPosterSectionPrice = useStore(s => s.setPosterSectionPrice);
  const storedDescs = useStore(s => s.posterSectionDescriptions);
  const setPosterSectionDescription = useStore(s => s.setPosterSectionDescription);
  const promoImages = useStore(s => s.posterPromoImages);
  const addPosterPromoImage = useStore(s => s.addPosterPromoImage);
  const removePosterPromoImage = useStore(s => s.removePosterPromoImage);
  const manualEvents = useStore(s => s.manualEvents);
  const showUpcoming = useStore(s => s.showUpcomingEvents);

  const [name,    setName]    = useState(storedName  || 'Playhouse Cinema Louth');
  const [address, setAddress] = useState(storedAddr  || 'Cannon Street, Louth');
  const [phone,   setPhone]   = useState(storedPhone || '(01507) 603333');
  const [website, setWebsite] = useState(storedWeb   || 'parkwaycinemas.co.uk');
  const [prices,  setPrices]  = useState<Partial<Record<ScreeningType, string>>>(storedPrices ?? {});
  const [descs,   setDescs]   = useState<Partial<Record<ScreeningType, string>>>(() => {
    const d: Partial<Record<ScreeningType, string>> = {};
    for (const type of POSTER_SECTION_ORDER) d[type] = sectionDescription(type, storedDescs ?? {});
    return d;
  });
  const [loading, setLoading] = useState(false);
  const [twoUp,   setTwoUp]   = useState(true);
  const [notice,  setNotice]  = useState<string | null>(null);

  const sections = posterSectionsForWeek(weekStart, shows);

  const handleGenerate = async () => {
    setCinemaName(name);
    setCinemaAddress(address);
    setCinemaPhone(phone);
    setCinemaWebsite(website);
    for (const type of sections) {
      setPosterSectionPrice(type, prices[type] ?? '');
      setPosterSectionDescription(type, descs[type] ?? '');
    }
    setLoading(true);
    setNotice(null);
    try {
      const { skipped } = await generateShowtimesPoster(weekStart, films, shows, {
        cinemaName: name,
        cinemaAddress: address,
        cinemaPhone: phone,
        cinemaWebsite: website,
        sectionPrices: prices,
        sectionDescriptions: descs,
        promoImages,
        upcoming: showUpcoming ? upcomingEvents(weekStart, films, shows, manualEvents) : [],
        leaflet,
        twoUp,
      });
      if (skipped.length > 0) {
        setNotice(`Poster downloaded. Not enough room for: ${skipped.join(', ')}.`);
      } else {
        onClose();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gray-800 rounded-xl p-5 w-96 max-w-[calc(100vw-2rem)] max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Image size={16} className="text-purple-400" />
            <h2 className="text-white font-semibold">{leaflet ? 'Showtimes Leaflet' : 'Showtimes Poster'}</h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
            <X size={18} />
          </button>
        </div>

        <p className="text-gray-400 text-xs mb-4">
          {leaflet
            ? 'Generates a two-sided leaflet: the front is the showtimes poster, and the reverse has the same layout with each film\'s blurb in place of its showtimes.'
            : 'Generates a "What\'s On" poster with film posters, all showtimes for the current week, and special screening sections at the bottom.'}
        </p>

        <div className="space-y-3">
          {leaflet && (
            <div>
              <label className="text-gray-400 text-xs font-medium block mb-1">Print layout</label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  [true, '2 per A4 sheet', 'A5 leaflets, cut in half'],
                  [false, '1 per A4 sheet', 'Full-size A4 leaflet'],
                ] as const).map(([value, label, hint]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setTwoUp(value)}
                    className={`text-left rounded px-2.5 py-1.5 border text-xs transition-colors ${
                      twoUp === value
                        ? 'border-purple-500 bg-purple-700/30 text-white'
                        : 'border-gray-600 bg-gray-700/50 text-gray-300 hover:border-gray-500'
                    }`}
                  >
                    <span className="block font-medium">{label}</span>
                    <span className="block text-gray-400 text-[11px]">{hint}</span>
                  </button>
                ))}
              </div>
              {twoUp && (
                <p className="text-gray-500 text-[11px] mt-1.5 leading-snug">
                  Print double-sided at actual size (100%), flipping on the short edge, then cut each sheet down the middle.
                </p>
              )}
            </div>
          )}
          <div>
            <label className="text-gray-400 text-xs font-medium block mb-1">Cinema name</label>
            <input
              type="text"
              placeholder="e.g. Playhouse Cinema Louth"
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full bg-gray-700 text-white text-sm rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder-gray-600"
            />
          </div>
          <div>
            <label className="text-gray-400 text-xs font-medium block mb-1">Address (single line)</label>
            <input
              type="text"
              placeholder="Cannon Street, Louth"
              value={address}
              onChange={e => setAddress(e.target.value)}
              className="w-full bg-gray-700 text-white text-sm rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder-gray-600"
            />
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-gray-400 text-xs font-medium block mb-1">Phone</label>
              <input
                type="text"
                placeholder="(01507) 603333"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                className="w-full bg-gray-700 text-white text-sm rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder-gray-600"
              />
            </div>
            <div className="flex-1">
              <label className="text-gray-400 text-xs font-medium block mb-1">Website</label>
              <input
                type="text"
                placeholder="yourcinema.co.uk"
                value={website}
                onChange={e => setWebsite(e.target.value)}
                className="w-full bg-gray-700 text-white text-sm rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder-gray-600"
              />
            </div>
          </div>

          {sections.length > 0 && (
            <div>
              <label className="text-gray-400 text-xs font-medium block mb-1">Special screenings this week</label>
              <p className="text-gray-500 text-[11px] mb-2 leading-snug">
                The description fills the space beside a section's films when it has one or two.
                The price shows in the banner only when there's no room for the description.
              </p>
              <div className="space-y-3">
                {sections.map((type) => (
                  <div key={type} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="flex-1 text-gray-300 text-xs">{POSTER_SECTION_LABELS[type]}</span>
                      <input
                        type="text"
                        placeholder="Price"
                        value={prices[type] ?? ''}
                        onChange={e => setPrices(p => ({ ...p, [type]: e.target.value }))}
                        className="w-24 bg-gray-700 text-white text-sm rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder-gray-600"
                      />
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Description (leave blank for none)"
                      value={descs[type] ?? ''}
                      onChange={e => setDescs(d => ({ ...d, [type]: e.target.value }))}
                      className="w-full bg-gray-700 text-white text-xs rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder-gray-600 resize-y"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <UpcomingEventsEditor />

          <div>
            <label className="text-gray-400 text-xs font-medium block mb-1">
              Promo images <span className="text-gray-600 font-normal">(placed at the bottom if there's room)</span>
            </label>
            {promoImages.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-2">
                {promoImages.map((p) => (
                  <div key={p.id} className="relative">
                    <img src={p.dataUrl} alt={p.name} title={p.name} className="h-12 max-w-[160px] object-contain rounded border border-gray-600 bg-white" />
                    <button
                      onClick={() => removePosterPromoImage(p.id)}
                      className="absolute -top-1.5 -right-1.5 bg-gray-900 hover:bg-red-600 text-gray-300 hover:text-white rounded-full p-0.5 border border-gray-600 transition-colors"
                      title={`Remove ${p.name}`}
                    >
                      <X size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {promoImages.length < MAX_PROMOS && (
              <PosterUpload
                multiple
                process={fileToPromoDataUrl}
                onImage={(dataUrl, file) => {
                  if (useStore.getState().posterPromoImages.length >= MAX_PROMOS) return;
                  addPosterPromoImage(file.name.replace(/\.[^.]+$/, ''), dataUrl);
                }}
              />
            )}
          </div>
        </div>

        {notice && (
          <p className="text-yellow-400 text-xs mt-3">{notice}</p>
        )}

        <p className="text-gray-600 text-xs mt-3">
          Film posters are fetched from TMDB — this may take a few seconds.
        </p>

        <div className="flex gap-2 mt-4">
          <button
            onClick={onClose}
            className="flex-1 bg-gray-700 hover:bg-gray-600 text-white text-sm rounded py-2 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleGenerate}
            disabled={loading}
            className="flex-1 bg-purple-700 hover:bg-purple-600 disabled:opacity-50 text-white text-sm rounded py-2 transition-colors flex items-center justify-center gap-1.5"
          >
            {loading ? (
              <>
                <span className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                Fetching posters…
              </>
            ) : (
              <>
                <Image size={13} />
                {leaflet ? 'Generate Leaflet' : 'Generate Poster'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
