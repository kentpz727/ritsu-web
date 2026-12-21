import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFullScores, useConfigMap } from '../components/scores.tsx';
import { FileButton } from '../components/FileButton.tsx';
import { MetricGraph } from '../components/detail.tsx';
import { monthKey, monthLabel } from '../lib/calc/dates.ts';
import { rankingValue } from '../lib/calc/scoring.ts';
import { chartPath } from '../lib/chartRoute.ts';
import { hasSlot, isAccuracyEnabled, isRankEnabled } from '../lib/config/types.ts';
import { clearAllData, downloadFile, exportToCsv, exportToJson, importFromJson } from '../lib/db/dexie.ts';
import { errorMessage, logError } from '../lib/errors.ts';
import type { FullScore } from '../lib/db/dexie.ts';
import { renderSummaryPng } from '../lib/summaryExport.ts';
import { MaterialIcon } from '../components/Icon.tsx';
import { ActivityCard, SummaryCard, TopChartsCard, TopGamesCard, TopScoresCard } from '../components/SummaryCards.tsx';

type PeriodMode = 'all' | 'day' | 'week' | 'month' | 'year' | 'range';
const EMPTY_SCORES: FullScore[] = [];

function toDateInputValue(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseDateInput(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function isoWeekOf(d: Date): { year: number; week: number } {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (date.getDay() + 6) % 7; // Monday-first
  date.setDate(date.getDate() - day + 3); // Thursday of this week
  const first = new Date(date.getFullYear(), 0, 4);
  const fday = (first.getDay() + 6) % 7;
  first.setDate(first.getDate() - fday + 3);
  return { year: date.getFullYear(), week: 1 + Math.round((date.getTime() - first.getTime()) / 6048e5) };
}

function toWeekInputValue(d: Date): string {
  const { year, week } = isoWeekOf(d);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

function mondayOfWeekInput(s: string): Date | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(s);
  if (!m) return null;
  const jan4 = new Date(Number(m[1]), 0, 4);
  const day = (jan4.getDay() + 6) % 7;
  const monday = new Date(jan4);
  monday.setDate(jan4.getDate() - day + (Number(m[2]) - 1) * 7);
  return monday;
}

function startOfWeekMonday(d: Date): Date {
  const day = (d.getDay() + 6) % 7;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  monday.setDate(monday.getDate() - day);
  return monday;
}

export default function DataPage() {
  const all = useFullScores() ?? EMPTY_SCORES;
  const configMap = useConfigMap();
  const [mode, setMode] = useState<PeriodMode>('month');
  const [month, setMonth] = useState(monthKey(Date.now()));
  const [dayStr, setDayStr] = useState(() => toDateInputValue(Date.now()));
  const [weekStr, setWeekStr] = useState(() => toWeekInputValue(new Date()));
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [fromStr, setFromStr] = useState(() => toDateInputValue(Date.now() - 29 * 864e5));
  const [toStr, setToStr] = useState(() => toDateInputValue(Date.now()));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [scoreSort, setScoreSort] = useState<'ACCURACY' | 'COMBO'>('ACCURACY');
  const [selectedGames, setSelectedGames] = useState<string[]>([]);
  const [diffFilter, setDiffFilter] = useState('');
  const [summaryPreview, setSummaryPreview] = useState<{ url: string; blob: Blob } | null>(null);
  const summaryDialogRef = useRef<HTMLDialogElement>(null);
  const filterDialogRef = useRef<HTMLDialogElement>(null);

  const gameOptions = useMemo(() => [...new Set(all.map((f) => f.gameName))].sort(), [all]);
  const diffOptions = useMemo(() => [...new Set(all.map((f) => f.score.difficultyName).filter(Boolean))].sort(), [all]);
  const filteredAll = useMemo(() => {
    return all.filter(
      (f) =>
        (selectedGames.length === 0 || selectedGames.includes(f.gameName)) &&
        (diffFilter === '' || f.score.difficultyName === diffFilter),
    );
  }, [all, selectedGames, diffFilter]);
  const activeFilterCount = selectedGames.length + (diffFilter ? 1 : 0);

  function toggleGame(name: string) {
    setSelectedGames((prev) => (prev.includes(name) ? prev.filter((g) => g !== name) : [...prev, name]));
  }

  useEffect(() => {
    return () => {
      if (summaryPreview) URL.revokeObjectURL(summaryPreview.url);
    };
  }, [summaryPreview]);

  // Scores + graph buckets for the selected granularity. Every branch uses the
  // user's local calendar days, so the graph always matches what the picker shows.
  const period = useMemo(() => {
    if (mode === 'all') {
      if (filteredAll.length === 0) return { list: filteredAll, labels: [], values: [], caption: 'Months' };
      const counts = new Map<string, number>();
      for (const f of filteredAll) {
        const k = monthKey(f.score.playTimestamp);
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      const keys = [...counts.keys()].sort();
      return {
        list: filteredAll,
        labels: keys.map((k) => {
          const [y, m] = k.split('-');
          return `${y.slice(2)}/${m}`;
        }),
        values: keys.map((k) => counts.get(k) ?? 0),
        caption: 'Months (All time)',
      };
    }
    if (mode === 'day') {
      const p = parseDateInput(dayStr) ?? new Date();
      const start = new Date(p.getFullYear(), p.getMonth(), p.getDate()).getTime();
      const list = filteredAll.filter((f) => f.score.playTimestamp >= start && f.score.playTimestamp < start + 864e5);
      const values = new Array<number>(8).fill(0);
      for (const f of list) values[Math.min(7, Math.floor(new Date(f.score.playTimestamp).getHours() / 3))]++;
      return {
        list,
        labels: ['12a', '3a', '6a', '9a', '12p', '3p', '6p', '9p'],
        values,
        caption: 'Hours (3h blocks)',
      };
    }
    if (mode === 'week') {
      const mon = mondayOfWeekInput(weekStr) ?? startOfWeekMonday(new Date());
      const start = mon.getTime();
      const list = filteredAll.filter((f) => f.score.playTimestamp >= start && f.score.playTimestamp < start + 7 * 864e5);
      const values = new Array<number>(7).fill(0);
      const labels: string[] = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(start + i * 864e5);
        labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
      }
      for (const f of list) {
        values[Math.min(6, Math.max(0, Math.floor((f.score.playTimestamp - start) / 864e5)))]++;
      }
      return {
        list, labels, values, caption: 'Days',
      };
    }
    if (mode === 'year') {
      const list = filteredAll.filter((f) => new Date(f.score.playTimestamp).getFullYear() === year);
      const values = new Array<number>(12).fill(0);
      const labels: string[] = [];
      for (let i = 0; i < 12; i++) labels.push(new Date(year, i, 1).toLocaleDateString([], { month: 'short' }));
      for (const f of list) values[new Date(f.score.playTimestamp).getMonth()]++;
      return { list, labels, values, caption: 'Months' };
    }
    if (mode === 'range') {
      const a = parseDateInput(fromStr) ?? new Date();
      const b = parseDateInput(toStr) ?? new Date();
      const dayA = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
      const dayB = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
      const sa = Math.min(dayA, dayB);
      const sb = Math.max(dayA, dayB);
      // Clamp absurd spans to a year; long spans bucket weekly so bars stay readable.
      let spanDays = Math.round((sb - sa) / 864e5) + 1;
      let clamped = false;
      if (spanDays > 370) {
        spanDays = 370;
        clamped = true;
      }
      const end = sa + spanDays * 864e5;
      const list = filteredAll.filter((f) => f.score.playTimestamp >= sa && f.score.playTimestamp < end);
      let labels: string[];
      let values: number[];
      let caption: string;
      if (spanDays <= 62) {
        labels = [];
        values = new Array<number>(spanDays).fill(0);
        for (let i = 0; i < spanDays; i++) {
          const d = new Date(sa + i * 864e5);
          labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
        }
        for (const f of list) {
          values[Math.min(spanDays - 1, Math.max(0, Math.floor((f.score.playTimestamp - sa) / 864e5)))]++;
        }
        caption = 'Days';
      } else {
        const n = Math.ceil(spanDays / 7);
        labels = [];
        values = new Array<number>(n).fill(0);
        for (let i = 0; i < n; i++) {
          const d = new Date(sa + i * 7 * 864e5);
          labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
        }
        for (const f of list) {
          values[Math.min(n - 1, Math.max(0, Math.floor((f.score.playTimestamp - sa) / (7 * 864e5))))]++;
        }
        caption = 'Weeks';
      }
      return { list, labels, values, caption, clamped };
    }
    // month: quarter-month buckets over the month's actual day count.
    const [y, m] = month.split('-').map(Number);
    const mon = Number.isFinite(m) && m >= 1 && m <= 12 ? m : new Date().getMonth() + 1;
    const dys = new Date(Number.isFinite(y) ? y : new Date().getFullYear(), mon, 0).getDate();
    const size = Math.ceil(dys / 4);
    const labels: string[] = [];
    for (let i = 0; i < 4; i++) {
      labels.push(`${mon}/${i * size + 1}-${mon}/${Math.min((i + 1) * size, dys)}`);
    }
    const list = filteredAll.filter((f) => monthKey(f.score.playTimestamp) === month);
    // True zeros: brand-new users see an empty graph, not placeholder bars.
    const values = [0, 0, 0, 0];
    for (const f of list) {
      const d = new Date(f.score.playTimestamp).getDate();
      const day = Math.min(Math.max(d, 1), dys);
      values[Math.min(3, Math.floor((day - 1) / size))]++;
    }
    return { list, labels, values, caption: 'Weeks' };
  }, [filteredAll, mode, dayStr, weekStr, month, year, fromStr, toStr]);
  const months = useMemo(() => [...new Set(all.map((f) => monthKey(f.score.playTimestamp)))].sort().reverse(), [all]);
  const years = useMemo(() => {
    const set = new Set(all.map((f) => new Date(f.score.playTimestamp).getFullYear()));
    set.add(new Date().getFullYear());
    return [...set].sort((a, b) => b - a);
  }, [all]);

  const games = useMemo(() => {
    const m = new Map<string, { plays: number; configId: number }>();
    for (const f of period.list) {
      const e = m.get(f.gameName) ?? { plays: 0, configId: f.score.configId };
      e.plays++;
      m.set(f.gameName, e);
    }
    return [...m.entries()]
      .sort((a, b) => b[1].plays - a[1].plays)
      .map(([name, info]) => ({ name, configId: info.configId, plays: info.plays }));
  }, [period]);

  const charts = useMemo(() => {
    const m = new Map<string, { plays: number; game: string; label: string; to: string }>();
    for (const f of period.list) {
      const k = JSON.stringify([f.score.configId, f.score.songTitle, f.score.difficultyName, f.score.difficultyVal]);
      const e = m.get(k) ?? {
        plays: 0,
        game: f.gameName,
        label: `${f.score.songTitle} [${f.score.difficultyName} ${f.score.difficultyVal}]`,
        to: chartPath(f.score),
      };
      e.plays++;
      m.set(k, e);
    }
    return [...m.entries()]
      .sort((a, b) => b[1].plays - a[1].plays)
      .slice(0, 20)
      .map(([key, v]) => ({ key, ...v }));
  }, [period]);

  // Android DataScreen parity (default Accuracy mode): rank value weights the
  // metric by note count, so a full-length chart outranks a short one.
  const topScores = useMemo(() => {
    const scored = period.list.map((f) => {
      const cfg = configMap?.get(f.score.configId) ?? { gameName: f.gameName };
      const counts: Record<string, number> = {};
      for (const d of f.details) {
        const n = Number(d.value);
        if (Number.isFinite(n)) counts[d.key] = (counts[d.key] ?? 0) + n;
      }
      return { f, v: rankingValue(counts, cfg, f.score, scoreSort) };
    });
    return scored.sort((a, b) => b.v - a.v).slice(0, 20).map((s) => s.f);
  }, [period, configMap, scoreSort]);

  // Same split-series treatment as game details: one connected line per game.
  const gameSeries = useMemo(() => {
    const m = new Map<string, typeof period.list>();
    for (const f of period.list) {
      const arr = m.get(f.gameName) ?? [];
      arr.push(f);
      m.set(f.gameName, arr);
    }
    return [...m.entries()].map(([name, rs]) => ({ name, scores: rs.map((r) => r.score) }));
  }, [period]);

  async function runDataAction(label: string, action: () => Promise<string>) {
    setBusy(true);
    setMsg(`${label}…`);
    try {
      setMsg(await action());
    } catch (e) {
      logError(label, e);
      setMsg(`${label} failed: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const periodLabel = useMemo(() => {
    if (mode === 'all') return 'All time';
    if (mode === 'day') return dayStr;
    if (mode === 'week') return weekStr;
    if (mode === 'month') return monthLabel(new Date(`${month}-02T12:00:00`).getTime());
    if (mode === 'year') return String(year);
    return `${fromStr} → ${toStr}`;
  }, [mode, dayStr, weekStr, month, year, fromStr, toStr]);

  async function openSummaryPreview() {
    setBusy(true);
    try {
      const blob = await renderSummaryPng({
        periodLabel,
        totalPlays: period.list.length,
        scoreSortLabel: scoreSort === 'COMBO' ? 'by combo' : 'by accuracy',
        topGames: games.map((g) => ({ name: g.name, plays: g.plays })),
        topScores: topScores.slice(0, 4).map((f) => {
          const cfg = configMap?.get(f.score.configId);
          const showRank = isRankEnabled(cfg);
          const showAccuracy = isAccuracyEnabled(cfg);
          const showLevel = hasSlot(cfg, 'difficultyValRect');
          const subtitle = [
            f.gameName,
            showLevel ? f.score.difficultyVal : null,
            scoreSort === 'COMBO' ? `${f.score.maxCombo}x Combo` : null,
            showAccuracy ? `${f.score.accuracy.toFixed(2)}%` : null,
            showRank ? f.score.playRank : null,
          ].filter(Boolean).join(' · ');
          return { title: `${f.score.songTitle} [${f.score.difficultyName}]`, subtitle };
        }),
        topCharts: charts.slice(0, 4).map((c) => ({
          label: c.label,
          subtitle: `${c.plays} ${c.plays === 1 ? 'play' : 'plays'} · ${c.game}`,
        })),
        activityValues: period.values,
        activityLabels: period.labels,
      });
      setSummaryPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url: URL.createObjectURL(blob), blob };
      });
      summaryDialogRef.current?.showModal();
    } catch (e) {
      logError('summary png', e);
      setMsg(`Summary PNG failed: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  }

  function closeSummaryPreview() {
    summaryDialogRef.current?.close();
    setSummaryPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  }

  function downloadSummaryPng() {
    if (!summaryPreview) return;
    const a = document.createElement('a');
    a.href = summaryPreview.url;
    a.download = `ritsu-summary-${Date.now()}.png`;
    a.click();
    setMsg('Summary PNG download started.');
  }

  async function shareSummaryPng() {
    if (!summaryPreview) return;
    const file = new File([summaryPreview.blob], `ritsu-summary-${Date.now()}.png`, { type: 'image/png' });
    if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ title: `Ritsu Web — ${periodLabel}`, files: [file] });
        setMsg('Summary PNG shared.');
        return;
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return;
      }
    }
    downloadSummaryPng();
  }

  function onImportFile(file: File) {
    return runDataAction('Import', async () => {
      const text = await file.text();
      const r = await importFromJson(text);
      return (
        `Imported ${r.imported} scores and ${r.configsImported} configs from ${file.name}` +
          (r.duplicates > 0 ? ` (duplicates skipped: ${r.duplicates})` : '') +
          (r.skippedGames.length > 0 ? ` (skipped unknown games: ${r.skippedGames.join(', ')}) — import their configs first.` : '')
      );
    });
  }

  return (
    <div>
      <h1 className="page-title">Data</h1>
      <div className="row" style={{ marginBottom: 12 }}>
        <select className="input" style={{ maxWidth: 130 }} value={mode} onChange={(e) => setMode(e.target.value as PeriodMode)} aria-label="Granularity">
          <option value="day">Day</option>
          <option value="week">Week</option>
          <option value="month">Month</option>
          <option value="year">Year</option>
          <option value="range">Range</option>
          <option value="all">All time</option>
        </select>
        {mode === 'day' && (
          <input className="input" style={{ maxWidth: 200 }} type="date" value={dayStr} onChange={(e) => setDayStr(e.target.value)} aria-label="Day" />
        )}
        {mode === 'week' && (
          <input className="input" style={{ maxWidth: 200 }} type="week" value={weekStr} onChange={(e) => setWeekStr(e.target.value)} aria-label="Week" />
        )}
        {mode === 'month' && (
          <select className="input" style={{ maxWidth: 264 }} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
            {[monthKey(Date.now()), ...months.filter((m) => m !== monthKey(Date.now()))].map((m) => (
              <option key={m} value={m}>{monthLabel(new Date(`${m}-02T12:00:00`).getTime())}</option>
            ))}
          </select>
        )}
        {mode === 'year' && (
          <select className="input" style={{ maxWidth: 130 }} value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        )}
        {mode === 'range' && (
          <>
            <input className="input" style={{ maxWidth: 170 }} type="date" value={fromStr} onChange={(e) => setFromStr(e.target.value)} aria-label="From" />
            <span className="muted">→</span>
            <input className="input" style={{ maxWidth: 170 }} type="date" value={toStr} onChange={(e) => setToStr(e.target.value)} aria-label="To" />
          </>
        )}
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={() => filterDialogRef.current?.showModal()}>
          <MaterialIcon name="filter_list" size={16} />
          <span>{activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}</span>
        </button>
        <button className="btn primary" disabled={busy} onClick={() => void openSummaryPreview()}>
          <MaterialIcon name="share" size={16} />
          <span>Share summary PNG</span>
        </button>
      </div>

      <div className="split split-even">
        <section>
          <TopGamesCard games={games} />
          <TopScoresCard
            scores={topScores}
            configMap={configMap}
            sortMode={scoreSort}
            onSortChange={setScoreSort}
          />
          <TopChartsCard charts={charts} />
        </section>
        <div className="divider" />
        <section>
          <ActivityCard
            values={period.values}
            labels={period.labels}
            caption={period.caption}
            playCount={period.list.length}
            clamped={period.clamped}
          />
          {gameSeries.length > 0 && (
            <SummaryCard title="Local performance" icon="auto_graph">
              <MetricGraph series={gameSeries} label="Performance over time" />
            </SummaryCard>
          )}
          <div className="card">
            <h2>Backups</h2>
            <p className="muted">Restore deleted configs before exporting their scores. Backups don’t include logos.</p>
            <div className="row">
              <button className="btn" disabled={busy} onClick={() => runDataAction('JSON export', async () => {
                downloadFile(`ritsu-${Date.now()}.json`, await exportToJson());
                return 'JSON download started.';
              })}>
                <MaterialIcon name="download" size={16} />
                <span>Export JSON</span>
              </button>
              <button className="btn" disabled={busy} onClick={() => runDataAction('CSV export', async () => {
                downloadFile(`ritsu-${Date.now()}.csv`, await exportToCsv(), 'text/csv');
                return 'CSV download started.';
              })}>
                <MaterialIcon name="download" size={16} />
                <span>Export CSV</span>
              </button>
              <FileButton disabled={busy} accept=".json" onChange={(e) => e.target.files?.[0] && onImportFile(e.target.files[0])}>
                <MaterialIcon name="upload" size={16} />
                <span>Import JSON</span>
              </FileButton>
              <button className="btn danger" disabled={busy} onClick={() => {
                if (confirm('Delete all scores? Export a JSON backup first if you want to keep them.')) {
                  void runDataAction('Delete', async () => {
                    await clearAllData();
                    return 'All scores deleted.';
                  });
                }
              }}>
                <MaterialIcon name="delete" size={16} />
                <span>Delete all scores</span>
              </button>
              <Link className="btn" to="/configs">
                <MaterialIcon name="games" size={16} />
                <span>Manage configs</span>
              </Link>
            </div>
            {msg && <p className="muted" role="status">{msg}</p>}
          </div>
        </section>
      </div>

      <dialog ref={filterDialogRef} className="ritsu" aria-label="Filter data">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Filter data</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => filterDialogRef.current?.close()}>
            <MaterialIcon name="close" />
          </button>
        </div>
        <div style={{ marginBottom: 14 }}>
          <div className="muted" style={{ marginBottom: 6 }}>Games (none selected = all)</div>
          <div className="row" style={{ gap: 6 }}>
            {gameOptions.map((g) => (
              <button
                key={g}
                className="more-link"
                aria-pressed={selectedGames.includes(g)}
                onClick={() => toggleGame(g)}
              >
                {g}
              </button>
            ))}
            {gameOptions.length === 0 && <span className="muted">No games yet.</span>}
          </div>
        </div>
        <label style={{ fontSize: 12, display: 'block', marginBottom: 14 }}>
          Difficulty
          <select className="input" value={diffFilter} onChange={(e) => setDiffFilter(e.target.value)}>
            <option value="">All difficulties</option>
            {diffOptions.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => { setSelectedGames([]); setDiffFilter(''); }}>
            Clear filters
          </button>
          <button className="btn primary" onClick={() => filterDialogRef.current?.close()}>
            Done
          </button>
        </div>
      </dialog>

      <dialog ref={summaryDialogRef} className="ritsu" aria-label="Data Summary PNG" onCancel={(e) => { e.preventDefault(); closeSummaryPreview(); }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Share Data Summary</h2>
          <button className="icon-btn" aria-label="Close" onClick={closeSummaryPreview}>
            <MaterialIcon name="close" />
          </button>
        </div>
        {summaryPreview && (
          <img
            src={summaryPreview.url}
            alt={`Ritsu Web summary for ${periodLabel}`}
            style={{ width: '100%', height: 'auto', borderRadius: 10, border: '1px solid var(--line)', display: 'block', marginBottom: 14 }}
          />
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={closeSummaryPreview}>Close</button>
          <button className="btn" onClick={downloadSummaryPng}>
            <MaterialIcon name="download" size={16} />
            <span>Download PNG</span>
          </button>
          <button className="btn primary" onClick={() => void shareSummaryPng()}>
            <MaterialIcon name="share" size={16} />
            <span>Share</span>
          </button>
        </div>
      </dialog>
    </div>
  );
}
