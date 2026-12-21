import { useEffect, useMemo, useRef, useState } from 'react';
import { useFullScores, useConfigMap } from '../components/scores.tsx';
import { BreakdownGraph, ScoreDetailDialog, type BreakdownSeries } from '../components/detail.tsx';
import { monthKey, monthLabel } from '../lib/calc/dates.ts';
import { rankingValue } from '../lib/calc/scoring.ts';
import { chartPath } from '../lib/chartRoute.ts';
import { getAchievementLabels, hasSlot, isAccuracyEnabled, isRankEnabled, isSentinelDiffName, isSentinelLevel, totalNotesForScore } from '../lib/config/types.ts';
import { errorMessage, logError } from '../lib/errors.ts';
import type { FullScore } from '../lib/db/dexie.ts';
import { useScoreSnapshot } from '../lib/db/scoreCache.ts';
import { renderSummaryPng, type SummaryExportMode } from '../lib/summaryExport.ts';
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
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(y, mo, day);
  return d.getFullYear() === y && d.getMonth() === mo && d.getDate() === day ? d : null;
}

function addLocalDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

function dayDiffFromStart(start: Date, ts: number): number {
  const d = new Date(ts);
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((midnight.getTime() - start.getTime()) / 864e5);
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
  const snapshot = useScoreSnapshot();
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
  const [trendMetric, setTrendMetric] = useState<'ACCURACY' | 'COMBO'>('ACCURACY');
  const [exportMode, setExportMode] = useState<SummaryExportMode>('combined');
  const [selectedGames, setSelectedGames] = useState<string[]>([]);
  const [diffFilter, setDiffFilter] = useState('');
  const [summaryPreview, setSummaryPreview] = useState<{ url: string; blob: Blob } | null>(null);
  const [viewingId, setViewingId] = useState<number | null>(null);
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
      const startDay = new Date(p.getFullYear(), p.getMonth(), p.getDate());
      const start = startDay.getTime();
      const end = addLocalDays(startDay, 1).getTime();
      const list = filteredAll.filter((f) => f.score.playTimestamp >= start && f.score.playTimestamp < end);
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
      const end = addLocalDays(mon, 7).getTime();
      const list = filteredAll.filter((f) => f.score.playTimestamp >= start && f.score.playTimestamp < end);
      const values = new Array<number>(7).fill(0);
      const labels: string[] = [];
      for (let i = 0; i < 7; i++) {
        const d = addLocalDays(mon, i);
        labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
      }
      for (const f of list) {
        values[Math.min(6, Math.max(0, dayDiffFromStart(mon, f.score.playTimestamp)))]++;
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
      const dayA = new Date(a.getFullYear(), a.getMonth(), a.getDate());
      const dayB = new Date(b.getFullYear(), b.getMonth(), b.getDate());
      const startDay = dayA.getTime() <= dayB.getTime() ? dayA : dayB;
      const endDay = dayA.getTime() <= dayB.getTime() ? dayB : dayA;
      const sa = startDay.getTime();
      // Clamp absurd spans to a year; long spans bucket weekly so bars stay readable.
      let spanDays = Math.round((endDay.getTime() - sa) / 864e5) + 1;
      let clamped = false;
      if (spanDays > 370) {
        spanDays = 370;
        clamped = true;
      }
      const end = addLocalDays(startDay, spanDays).getTime();
      const list = filteredAll.filter((f) => f.score.playTimestamp >= sa && f.score.playTimestamp < end);
      let labels: string[];
      let values: number[];
      let caption: string;
      if (spanDays <= 62) {
        labels = [];
        values = new Array<number>(spanDays).fill(0);
        for (let i = 0; i < spanDays; i++) {
          const d = addLocalDays(startDay, i);
          labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
        }
        for (const f of list) {
          values[Math.min(spanDays - 1, Math.max(0, dayDiffFromStart(startDay, f.score.playTimestamp)))]++;
        }
        caption = 'Days';
      } else {
        const n = Math.ceil(spanDays / 7);
        labels = [];
        values = new Array<number>(n).fill(0);
        for (let i = 0; i < n; i++) {
          const d = addLocalDays(startDay, i * 7);
          labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
        }
        for (const f of list) {
          values[Math.min(n - 1, Math.max(0, Math.floor(dayDiffFromStart(startDay, f.score.playTimestamp) / 7)))]++;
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
    const m = new Map<string, { plays: number; configId: number; achievements: Record<string, number> }>();
    for (const f of period.list) {
      const e = m.get(f.gameName) ?? { plays: 0, configId: f.score.configId, achievements: {} };
      e.plays++;
      const cfg = configMap?.get(f.score.configId);
      for (const lbl of getAchievementLabels(cfg, f.details, true)) {
        e.achievements[lbl] = (e.achievements[lbl] ?? 0) + 1;
      }
      m.set(f.gameName, e);
    }
    return [...m.entries()]
      .sort((a, b) => b[1].plays - a[1].plays)
      .map(([name, info]) => ({ name, configId: info.configId, plays: info.plays, achievements: info.achievements }));
  }, [period, configMap]);

  const charts = useMemo(() => {
    const m = new Map<
      string,
      {
        plays: number;
        game: string;
        configId: number;
        label: string;
        title: string;
        diffPill?: string;
        diffVal?: string;
        to: string;
      }
    >();
    for (const f of period.list) {
      const k = JSON.stringify([f.score.configId, f.score.songTitle, f.score.difficultyName, f.score.difficultyVal]);
      const cfg = configMap?.get(f.score.configId);
      const showDiffName = hasSlot(cfg, 'difficultyNameRect');
      const showLevel = hasSlot(cfg, 'difficultyValRect');
      const hasDiffName = showDiffName && !isSentinelDiffName(f.score.difficultyName);
      const diffName = f.score.difficultyName.trim();
      const hasDiffVal = showLevel && !isSentinelLevel(f.score.difficultyVal);
      const diffVal = f.score.difficultyVal.trim();
      const diff = [hasDiffName ? diffName : '', hasDiffVal ? diffVal : ''].filter(Boolean).join(' ');
      const e = m.get(k) ?? {
        plays: 0,
        game: f.gameName,
        configId: f.score.configId,
        label: diff ? `${f.score.songTitle} [${diff}]` : f.score.songTitle,
        title: f.score.songTitle,
        diffPill: hasDiffName ? diffName : hasDiffVal ? diffVal : undefined,
        diffVal: hasDiffName && hasDiffVal ? diffVal : undefined,
        to: chartPath(f.score),
      };
      e.plays++;
      m.set(k, e);
    }
    return [...m.entries()]
      .sort((a, b) => b[1].plays - a[1].plays)
      .map(([key, v]) => ({ key, ...v }));
  }, [period, configMap]);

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
    return scored.sort((a, b) => b.v - a.v).map((s) => s.f);
  }, [period, configMap, scoreSort]);

  const hasTrendAccuracy = useMemo(
    () =>
      period.list.some((f) => {
        const cfg = configMap?.get(f.score.configId);
        return cfg ? isAccuracyEnabled(cfg) : true;
      }),
    [period, configMap],
  );
  const hasTrendCombo = useMemo(
    () =>
      period.list.some((f) => {
        const cfg = configMap?.get(f.score.configId);
        const hasJudgments = (cfg?.judgments ?? []).some((j) => j.type !== 'boolean' && j.type !== 'text');
        return cfg ? hasSlot(cfg, 'comboRect') || hasJudgments : f.score.maxCombo > 0;
      }),
    [period, configMap],
  );
  const activeTrend =
    trendMetric === 'COMBO' && hasTrendCombo
      ? 'COMBO'
      : hasTrendAccuracy || !hasTrendCombo
        ? 'ACCURACY'
        : 'COMBO';

  // Single chronological series across all plays (same behavior as Max Combo Trend).
  const trendSeries = useMemo<BreakdownSeries[]>(() => {
    const pts = period.list.flatMap((f) => {
      const cfg = configMap?.get(f.score.configId);
      const dn = !isSentinelDiffName(f.score.difficultyName) ? f.score.difficultyName.trim() : '';
      const dv = !isSentinelLevel(f.score.difficultyVal) ? f.score.difficultyVal.trim() : '';
      const diff = [dn, dv].filter(Boolean).join(' ');
      const label = `${f.gameName} · ${diff ? `${f.score.songTitle} [${diff}]` : f.score.songTitle}`;
      if (activeTrend === 'COMBO') {
        const hasJudgments = (cfg?.judgments ?? []).some((j) => j.type !== 'boolean' && j.type !== 'text');
        if (cfg && !hasSlot(cfg, 'comboRect') && !hasJudgments) return [];
        const total = totalNotesForScore(cfg, f.details);
        return [
          {
            ts: f.score.playTimestamp,
            raw: f.score.maxCombo,
            norm: total > 0 ? (f.score.maxCombo / total) * 100 : undefined,
            label,
            scoreId: f.score.id,
          },
        ];
      }
      if (cfg && !isAccuracyEnabled(cfg)) return [];
      return [{ ts: f.score.playTimestamp, raw: f.score.accuracy, label, scoreId: f.score.id }];
    });
    return pts.length > 0 ? [{ name: activeTrend === 'COMBO' ? 'Max Combo' : 'Accuracy', points: pts }] : [];
  }, [period, configMap, activeTrend]);

  const viewingItem = useMemo(
    () => (viewingId != null ? all.find((r) => r.score.id === viewingId) ?? null : null),
    [all, viewingId],
  );
  const viewingChartInfo = useMemo(() => {
    if (!viewingItem) return { trackCounts: null, chartScores: [] as FullScore[] };
    const s = viewingItem.score;
    const chartScores: FullScore[] = [];
    let song = 0;
    for (const f of all) {
      if (f.score.configId !== s.configId || f.score.songTitle !== s.songTitle) continue;
      song++;
      if (f.score.difficultyName === s.difficultyName && f.score.difficultyVal === s.difficultyVal) {
        chartScores.push(f);
      }
    }
    return { trackCounts: { chart: chartScores.length, song }, chartScores };
  }, [all, viewingItem]);

  const periodLabel = useMemo(() => {
    if (mode === 'all') return 'All time';
    if (mode === 'day') {
      const p = parseDateInput(dayStr) ?? new Date();
      return toDateInputValue(p.getTime());
    }
    if (mode === 'week') {
      const mon = mondayOfWeekInput(weekStr);
      return mon ? toWeekInputValue(mon) : toWeekInputValue(new Date());
    }
    if (mode === 'month') return monthLabel(new Date(`${month}-02T12:00:00`).getTime());
    if (mode === 'year') return String(year);
    const a = parseDateInput(fromStr) ?? new Date();
    const b = parseDateInput(toStr) ?? new Date();
    const lo = a.getTime() <= b.getTime() ? a : b;
    const hi = a.getTime() <= b.getTime() ? b : a;
    return `${toDateInputValue(lo.getTime())} → ${toDateInputValue(hi.getTime())}`;
  }, [mode, dayStr, weekStr, month, year, fromStr, toStr]);

  async function openSummaryPreview(nextMode: SummaryExportMode = exportMode) {
    setExportMode(nextMode);
    setBusy(true);
    try {
      const gameIcons = new Map<number, Blob | null>();
      for (const c of snapshot?.configs ?? []) {
        if (c.id != null) gameIcons.set(c.id, c.displayIcon ?? null);
      }
      const blob = await renderSummaryPng({
        mode: nextMode,
        periodLabel,
        totalPlays: period.list.length,
        scoreSortLabel: scoreSort === 'COMBO' ? 'by combo' : 'by accuracy',
        topGames: games.map((g) => ({ name: g.name, plays: g.plays, configId: g.configId })),
        topScores: topScores.slice(0, 6).map((f) => {
          const cfg = configMap?.get(f.score.configId);
          const showRank = isRankEnabled(cfg);
          const showAccuracy = isAccuracyEnabled(cfg);
          const showDiffName = hasSlot(cfg, 'difficultyNameRect');
          const showLevel = hasSlot(cfg, 'difficultyValRect');
          const diffName = f.score.difficultyName.trim();
          const hasDiffName = showDiffName && !isSentinelDiffName(f.score.difficultyName);
          const diffVal = !isSentinelLevel(f.score.difficultyVal) ? f.score.difficultyVal.trim() : '';
          const subtitle = [
            f.gameName,
            showLevel && diffVal ? diffVal : null,
            scoreSort === 'COMBO' ? `${f.score.maxCombo}x Combo` : null,
            showAccuracy ? `${f.score.accuracy.toFixed(2)}%` : null,
            showRank ? f.score.playRank : null,
          ].filter(Boolean).join(' · ');
          return {
            title: hasDiffName ? `${f.score.songTitle} [${diffName}]` : f.score.songTitle,
            subtitle,
            configId: f.score.configId,
          };
        }),
        topCharts: charts.slice(0, 6).map((c) => ({
          label: c.label,
          subtitle: `${c.plays} ${c.plays === 1 ? 'play' : 'plays'} · ${c.game}`,
          configId: c.configId,
        })),
        gameIcons,
        activityValues: period.values,
        activityLabels: period.labels,
      });
      setSummaryPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url: URL.createObjectURL(blob), blob };
      });
      if (!summaryDialogRef.current?.open) summaryDialogRef.current?.showModal();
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

  function summaryFilename() {
    const slug = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'all-time';
    return `ritsu-${exportMode}-${slug}.png`;
  }

  function downloadSummaryPng() {
    if (!summaryPreview) return;
    const a = document.createElement('a');
    a.href = summaryPreview.url;
    a.download = summaryFilename();
    a.click();
    setMsg('Summary PNG download started.');
  }

  async function shareSummaryPng() {
    if (!summaryPreview) return;
    const file = new File([summaryPreview.blob], summaryFilename(), { type: 'image/png' });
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
            {[...new Set([monthKey(Date.now()), month, ...months])].map((m) => (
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
          <span>Share</span>
        </button>
      </div>
      {period.clamped && (
        <p className="muted" role="status" style={{ marginTop: -4, marginBottom: 12, fontSize: 12 }}>
          Range clamped to the first 370 days across all Data cards and graphs.
        </p>
      )}

      <div className="split split-even">
        <section>
          <TopGamesCard games={games} />
          <TopChartsCard charts={charts} />
          <TopScoresCard
            scores={topScores}
            configMap={configMap}
            sortMode={scoreSort}
            onSortChange={setScoreSort}
            onScoreClick={(item) => {
              if (item.score.id != null) setViewingId(item.score.id);
            }}
          />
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
          {(trendSeries.length > 0 || hasTrendCombo) && (
            <SummaryCard title="Game trends" icon="auto_graph" subtitle="accuracy & combo over time">
              <div className="row" style={{ marginBottom: 8, gap: 6 }}>
                <button
                  className="more-link"
                  aria-pressed={activeTrend === 'ACCURACY'}
                  onClick={() => setTrendMetric('ACCURACY')}
                >
                  Accuracy
                </button>
                {hasTrendCombo && (
                  <button
                    className="more-link"
                    aria-pressed={activeTrend === 'COMBO'}
                    onClick={() => setTrendMetric('COMBO')}
                  >
                    Combo
                  </button>
                )}
              </div>
              {trendSeries.length > 0 ? (
                <BreakdownGraph
                  key={activeTrend}
                  series={trendSeries}
                  label={activeTrend === 'COMBO' ? 'Max Combo over time' : 'Accuracy over time'}
                  unit={activeTrend === 'COMBO' ? 'x' : '%'}
                  decimals={activeTrend === 'COMBO' ? 0 : 2}
                  allowNormalize={activeTrend === 'COMBO'}
                  onOpenScore={setViewingId}
                />
              ) : (
                <p className="muted">No accuracy data in this period.</p>
              )}
            </SummaryCard>
          )}
          {msg && <p className="muted" role="status">{msg}</p>}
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

      <dialog ref={summaryDialogRef} className="ritsu" style={{ maxWidth: 640 }} aria-label="Share Data Summary" onCancel={(e) => { e.preventDefault(); closeSummaryPreview(); }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>Share Data Summary</h2>
          <button className="icon-btn" aria-label="Close" onClick={closeSummaryPreview}>
            <MaterialIcon name="close" />
          </button>
        </div>
        <div className="row" style={{ gap: 6, marginBottom: 12 }}>
          {(
            [
              ['combined', 'Combined'],
              ['topGames', 'Top Games'],
              ['topScores', 'Top Scores'],
              ['topCharts', 'Top Charts'],
              ['activity', 'Activity'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              className="more-link"
              aria-pressed={exportMode === id}
              disabled={busy}
              onClick={() => void openSummaryPreview(id)}
            >
              {label}
            </button>
          ))}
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
      {viewingItem && (
        <ScoreDetailDialog
          item={viewingItem}
          config={configMap?.get(viewingItem.score.configId)}
          trackCounts={viewingChartInfo.trackCounts}
          chartScores={viewingChartInfo.chartScores}
          chartTo={chartPath(viewingItem.score)}
          onSelectScore={setViewingId}
          onDeleted={() => setViewingId(null)}
          onClose={() => setViewingId(null)}
        />
      )}
    </div>
  );
}
