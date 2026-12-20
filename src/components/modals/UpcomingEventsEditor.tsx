import { useState } from 'react';
import { X, Plus } from 'lucide-react';
import { useStore } from '../../store';
import { upcomingEvents, formatEventDate } from '../../utils/exportPoster';
import { posterSrc } from '../../utils/posterImage';
import { timeStringToMinutes } from '../../utils/time';
import { PosterUpload } from '../films/PosterUpload';

const MAX_MANUAL = 4;

const inputClass =
  'w-full bg-gray-700 text-white text-sm rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder-gray-600';

export function UpcomingEventsEditor() {
  const weekStart = useStore((s) => s.weekStart);
  const films = useStore((s) => s.films);
  const shows = useStore((s) => s.shows);
  const manualEvents = useStore((s) => s.manualEvents);
  const showUpcoming = useStore((s) => s.showUpcomingEvents);
  const setShowUpcoming = useStore((s) => s.setShowUpcomingEvents);
  const addManualEvent = useStore((s) => s.addManualEvent);
  const removeManualEvent = useStore((s) => s.removeManualEvent);

  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [poster, setPoster] = useState<string | undefined>();

  const upcoming = upcomingEvents(weekStart, films, shows, manualEvents);
  const shownIds = new Set(upcoming.map((e) => e.manualId).filter(Boolean));
  const hiddenManual = manualEvents.filter((m) => !shownIds.has(m.id));

  const resetForm = () => {
    setTitle('');
    setDate('');
    setTime('');
    setPoster(undefined);
    setAdding(false);
  };

  const handleAdd = () => {
    if (!title.trim() || !date) return;
    addManualEvent({
      title: title.trim(),
      date,
      ...(time ? { startMinute: timeStringToMinutes(time) } : {}),
      ...(poster ? { poster } : {}),
    });
    resetForm();
  };

  return (
    <div>
      <label className="flex items-start gap-1.5 text-gray-400 text-xs font-medium mb-1 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={showUpcoming}
          onChange={(e) => setShowUpcoming(e.target.checked)}
          className="accent-purple-600 mt-0.5"
        />
        <span>
          Upcoming Event Cinema{' '}
          <span className="text-gray-600 font-normal">(next 4 after this week, if there's room)</span>
        </span>
      </label>

      {showUpcoming && (
        <div className="space-y-2">
          {upcoming.length === 0 ? (
            <p className="text-gray-500 text-xs">
              Nothing coming up. Tag shows as Event Cinema on the timeline, or add one below.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {upcoming.map((e) => {
                const img = e.poster ?? (e.film ? posterSrc(e.film) : null);
                return (
                  <li key={e.key} className="flex items-center gap-2 bg-gray-700/50 rounded px-1.5 py-1">
                    {img ? (
                      <img src={img} alt="" className="w-6 h-9 object-cover rounded flex-shrink-0" />
                    ) : (
                      <div className="w-6 h-9 rounded bg-gray-600 flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-xs truncate">{e.title}</p>
                      <p className="text-gray-400 text-xs">
                        {formatEventDate(e)}
                        <span className="text-gray-600"> · {e.manualId ? 'added manually' : 'from schedule'}</span>
                      </p>
                    </div>
                    {e.manualId && (
                      <button
                        onClick={() => removeManualEvent(e.manualId!)}
                        className="text-gray-500 hover:text-red-400 p-1 transition-colors"
                        title="Remove"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {hiddenManual.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-xs text-gray-500">
              Not shown this week:
              {hiddenManual.map((m) => (
                <span key={m.id} className="inline-flex items-center gap-1 bg-gray-700/50 rounded px-1.5 py-0.5">
                  {m.title}
                  <button onClick={() => removeManualEvent(m.id)} className="hover:text-red-400" title="Remove">
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {adding ? (
            <div className="space-y-1.5 bg-gray-700/40 rounded p-2">
              <input
                type="text"
                placeholder="Event title, e.g. NT Live: Hamlet"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={inputClass}
              />
              <div className="flex gap-1.5">
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`${inputClass} w-28`} />
              </div>
              <div className="flex items-center gap-2">
                {poster && <img src={poster} alt="" className="w-6 h-9 object-cover rounded" />}
                <PosterUpload label={poster ? 'Replace poster' : 'Upload poster'} onImage={setPoster} />
              </div>
              <div className="flex gap-1.5 pt-1">
                <button
                  onClick={resetForm}
                  className="flex-1 bg-gray-700 hover:bg-gray-600 text-white text-xs rounded py-1.5 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAdd}
                  disabled={!title.trim() || !date}
                  className="flex-1 bg-purple-700 hover:bg-purple-600 disabled:opacity-40 text-white text-xs rounded py-1.5 transition-colors"
                >
                  Add event
                </button>
              </div>
            </div>
          ) : (
            manualEvents.length < MAX_MANUAL && (
              <button
                onClick={() => setAdding(true)}
                className="flex items-center gap-1.5 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 rounded px-2 py-1.5 transition-colors"
              >
                <Plus size={11} />
                Add event manually
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
