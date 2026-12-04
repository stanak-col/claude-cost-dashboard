/**
 * Sélecteur de période, commun à tous les écrans.
 *
 * Forme retenue : une liste de préréglages, la sélection marquée d'une coche, et
 * la période libre derrière un filet en pied — le mini calendrier ne s'ouvre
 * que si on la demande, pour que le cas courant reste à un clic.
 */
import { useEffect, useRef, useState } from 'react';
import {
  addDays, addMonths, formatMonth, formatRange, formatWeekday, monthGrid,
  startOfMonth, todayKey, type DayKey,
} from './dates.js';

export interface Range {
  from: DayKey | null;
  to: DayKey | null;
  /** Identifiant du préréglage actif, ou `null` si la période est libre. */
  preset: string | null;
}

export const PRESETS: { id: string; label: string; build: (last: DayKey) => Range }[] = [
  { id: '7', label: '7 derniers jours', build: (last) => ({ from: addDays(last, -6), to: last, preset: '7' }) },
  { id: '30', label: '30 derniers jours', build: (last) => ({ from: addDays(last, -29), to: last, preset: '30' }) },
  { id: '90', label: '90 derniers jours', build: (last) => ({ from: addDays(last, -89), to: last, preset: '90' }) },
  { id: 'month', label: 'Mois en cours', build: (last) => ({ from: startOfMonth(last), to: last, preset: 'month' }) },
  { id: 'all', label: 'Tout l’historique', build: () => ({ from: null, to: null, preset: 'all' }) },
];

export function defaultRange(): Range {
  return { from: null, to: null, preset: 'all' };
}

interface Props {
  range: Range;
  onChange: (range: Range) => void;
  /** Jours porteurs d'activité, pour les signaler dans le calendrier. */
  activeDays: Set<DayKey>;
  firstDay: DayKey | null;
  lastDay: DayKey | null;
}

export function RangePicker({ range, onChange, activeDays, firstDay, lastDay }: Props): JSX.Element {
  const [open, setOpen] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [month, setMonth] = useState<DayKey>(startOfMonth(range.to ?? lastDay ?? todayKey()));
  const [pendingStart, setPendingStart] = useState<DayKey | null>(null);
  const container = useRef<HTMLDivElement>(null);

  // Fermeture au clic extérieur et à Échap : un popover qui reste ouvert
  // derrière un changement d'onglet est déroutant.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: MouseEvent): void => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const reference = lastDay ?? todayKey();

  const choose = (preset: (typeof PRESETS)[number]): void => {
    onChange(preset.build(reference));
    setPendingStart(null);
    setOpen(false);
  };

  const pickDay = (day: DayKey): void => {
    if (pendingStart === null) {
      setPendingStart(day);
      return;
    }
    const [from, to] = day < pendingStart ? [day, pendingStart] : [pendingStart, day];
    onChange({ from, to, preset: null });
    setPendingStart(null);
    setOpen(false);
  };

  const label = range.preset !== null && range.preset !== 'all'
    ? PRESETS.find((p) => p.id === range.preset)?.label ?? formatRange(range.from, range.to)
    : formatRange(range.from, range.to);

  const grid = monthGrid(month);
  const monthHasData = firstDay !== null && lastDay !== null;

  return (
    <div className="range" ref={container}>
      <button
        type="button"
        className="range-trigger"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="range-icon" aria-hidden="true">▾</span>
        {label}
      </button>

      {open && (
        <div className="range-pop" role="dialog" aria-label="Choisir la période">
          <ul className="range-presets">
            {PRESETS.map((preset) => (
              <li key={preset.id}>
                <button type="button" onClick={() => choose(preset)}>
                  <span className="check" aria-hidden="true">
                    {range.preset === preset.id ? '✓' : ''}
                  </span>
                  {preset.label}
                </button>
              </li>
            ))}
          </ul>

          <div className="range-footer">
            {!showCalendar ? (
              <button type="button" className="range-link" onClick={() => setShowCalendar(true)}>
                Période personnalisée…
              </button>
            ) : (
              <div className="calendar">
                <div className="calendar-head">
                  <button type="button" aria-label="Mois précédent" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
                  <span>{formatMonth(month)}</span>
                  <button type="button" aria-label="Mois suivant" onClick={() => setMonth(addMonths(month, 1))}>›</button>
                </div>
                <div className="calendar-grid">
                  {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((initial, index) => (
                    <span className="weekday" key={`${initial}-${index}`}>{initial}</span>
                  ))}
                  {grid.map((day, index) => {
                    if (day === null) return <span key={`empty-${index}`} />;
                    const outside = monthHasData && (day < firstDay! || day > lastDay!);
                    const selected = pendingStart === day
                      || (range.from !== null && range.to !== null && day >= range.from && day <= range.to);
                    const edge = day === range.from || day === range.to || day === pendingStart;
                    return (
                      <button
                        type="button"
                        key={day}
                        className={[
                          'day',
                          selected ? 'day-selected' : '',
                          edge ? 'day-edge' : '',
                          activeDays.has(day) ? 'day-active' : '',
                          outside ? 'day-outside' : '',
                        ].join(' ').trim()}
                        title={formatWeekday(day)}
                        onClick={() => pickDay(day)}
                      >
                        {Number(day.slice(8))}
                      </button>
                    );
                  })}
                </div>
                <p className="calendar-hint">
                  {pendingStart === null
                    ? 'Cliquer le premier jour de la période.'
                    : `Depuis le ${formatWeekday(pendingStart)} — cliquer le dernier jour.`}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
