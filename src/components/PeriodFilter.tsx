import type { FullScore } from '../lib/db/dexie.ts';

export type DetailPeriodMode = 'all' | 'day' | 'week' | 'month' | 'year' | 'custom';

export interface DetailPeriodState {
  mode: DetailPeriodMode;
  day: string;
  week: string;
  month: string;
  year: number;
  from: string;
  to: string;
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function currentWeekStr() {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const jan4 = new Date(target.getFullYear(), 0, 4);
  const weekNo = 1 + Math.round(((target.getTime() - jan4.getTime()) / 864e5 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  return `${target.getFullYear()}-W${pad2(weekNo)}`;
}

function parseLocalDay(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(y, mo, day);
  if (d.getFullYear() !== y || d.getMonth() !== mo || d.getDate() !== day) return null;
  return d;
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

export function initialDetailPeriod(): DetailPeriodState {
  const d = new Date();
  return {
    mode: 'all',
    day: todayStr(),
    week: currentWeekStr(),
    month: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`,
    year: d.getFullYear(),
    from: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`,
    to: todayStr(),
  };
}

function weekStartDate(weekStr: string): Date | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekStr);
  if (!m) return null;
  const year = Number(m[1]);
  const week = Number(m[2]);
  if (week < 1 || week > 53) return null;
  const jan4 = new Date(year, 0, 4);
  const jan4Day = (jan4.getDay() + 6) % 7;
  return new Date(year, 0, 4 - jan4Day + (week - 1) * 7);
}

export function filterScoresByPeriod(rows: FullScore[], state: DetailPeriodState): FullScore[] {
  if (state.mode === 'all') return rows;
  if (state.mode === 'day') {
    const start = parseLocalDay(state.day);
    if (!start) return [];
    const startMs = start.getTime();
    const endMs = addDays(start, 1).getTime();
    return rows.filter((f) => f.score.playTimestamp >= startMs && f.score.playTimestamp < endMs);
  }
  if (state.mode === 'week') {
    const start = weekStartDate(state.week);
    if (!start) return [];
    const startMs = start.getTime();
    const endMs = addDays(start, 7).getTime();
    return rows.filter((f) => f.score.playTimestamp >= startMs && f.score.playTimestamp < endMs);
  }
  if (state.mode === 'month') {
    const key = state.month;
    if (!/^\d{4}-\d{2}$/.test(key)) return [];
    return rows.filter((f) => {
      const d = new Date(f.score.playTimestamp);
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}` === key;
    });
  }
  if (state.mode === 'year') {
    return rows.filter((f) => new Date(f.score.playTimestamp).getFullYear() === state.year);
  }
  const a = parseLocalDay(state.from);
  const b = parseLocalDay(state.to);
  if (!a || !b) return [];
  const lo = a.getTime() <= b.getTime() ? a : b;
  const hi = a.getTime() <= b.getTime() ? b : a;
  const startMs = lo.getTime();
  const endMs = addDays(hi, 1).getTime();
  return rows.filter((f) => f.score.playTimestamp >= startMs && f.score.playTimestamp < endMs);
}

export function PeriodFilterBar({
  value,
  onChange,
  years,
}: {
  value: DetailPeriodState;
  onChange: (next: DetailPeriodState) => void;
  years: number[];
}) {
  return (
    <div className="row" style={{ marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
      <select
        className="input"
        style={{ maxWidth: 130 }}
        aria-label="Date filter"
        value={value.mode}
        onChange={(e) => onChange({ ...value, mode: e.target.value as DetailPeriodMode })}
      >
        <option value="all">All Time</option>
        <option value="day">Day</option>
        <option value="week">Week</option>
        <option value="month">Month</option>
        <option value="year">Year</option>
        <option value="custom">Custom</option>
      </select>
      {value.mode === 'day' && (
        <input
          className="input"
          type="date"
          style={{ maxWidth: 170 }}
          aria-label="Day"
          value={value.day}
          onChange={(e) => onChange({ ...value, day: e.target.value })}
        />
      )}
      {value.mode === 'week' && (
        <input
          className="input"
          type="week"
          style={{ maxWidth: 170 }}
          aria-label="Week"
          value={value.week}
          onChange={(e) => onChange({ ...value, week: e.target.value })}
        />
      )}
      {value.mode === 'month' && (
        <input
          className="input"
          type="month"
          style={{ maxWidth: 170 }}
          aria-label="Month"
          value={value.month}
          onChange={(e) => onChange({ ...value, month: e.target.value })}
        />
      )}
      {value.mode === 'year' && (
        <select
          className="input"
          style={{ maxWidth: 110 }}
          aria-label="Year"
          value={value.year}
          onChange={(e) => onChange({ ...value, year: Number(e.target.value) })}
        >
          {years.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      )}
      {value.mode === 'custom' && (
        <>
          <input
            className="input"
            type="date"
            style={{ maxWidth: 160 }}
            aria-label="From date"
            value={value.from}
            onChange={(e) => onChange({ ...value, from: e.target.value })}
          />
          <span className="muted">→</span>
          <input
            className="input"
            type="date"
            style={{ maxWidth: 160 }}
            aria-label="To date"
            value={value.to}
            onChange={(e) => onChange({ ...value, to: e.target.value })}
          />
        </>
      )}
    </div>
  );
}
