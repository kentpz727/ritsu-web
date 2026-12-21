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
  const d = new Date();
  const target = new Date(d.getTime());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const jan4 = new Date(target.getFullYear(), 0, 4);
  const weekNo = 1 + Math.round(((target.getTime() - jan4.getTime()) / 864e5 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  return `${target.getFullYear()}-W${pad2(weekNo)}`;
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

function weekStartMs(weekStr: string): number {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekStr);
  if (!m) return Date.now();
  const jan4 = new Date(Number(m[1]), 0, 4);
  const jan4Day = (jan4.getDay() + 6) % 7;
  const mon1 = new Date(Number(m[1]), 0, 4 - jan4Day);
  return mon1.getTime() + (Number(m[2]) - 1) * 7 * 864e5;
}

export function filterScoresByPeriod(rows: FullScore[], state: DetailPeriodState): FullScore[] {
  if (state.mode === 'all') return rows;
  if (state.mode === 'day') {
    const start = new Date(`${state.day}T00:00:00`).getTime();
    return rows.filter((f) => f.score.playTimestamp >= start && f.score.playTimestamp < start + 864e5);
  }
  if (state.mode === 'week') {
    const start = weekStartMs(state.week);
    return rows.filter((f) => f.score.playTimestamp >= start && f.score.playTimestamp < start + 7 * 864e5);
  }
  if (state.mode === 'month') {
    const key = state.month;
    return rows.filter((f) => {
      const d = new Date(f.score.playTimestamp);
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}` === key;
    });
  }
  if (state.mode === 'year') {
    return rows.filter((f) => new Date(f.score.playTimestamp).getFullYear() === state.year);
  }
  const sa = new Date(`${state.from}T00:00:00`).getTime();
  const end = new Date(`${state.to}T00:00:00`).getTime() + 864e5;
  return rows.filter((f) => f.score.playTimestamp >= sa && f.score.playTimestamp < end);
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
