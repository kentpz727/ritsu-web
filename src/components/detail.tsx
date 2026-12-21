import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteScore, type FullScore } from '../lib/db/dexie.ts';
import { formatFull } from '../lib/calc/dates.ts';
import { errorMessage, logError } from '../lib/errors.ts';
import { toGraphPoint, graphDomain, type GraphPoint } from '../lib/numbers.ts';
import {
  booleanFieldKeys,
  filterDetailsByConfig,
  getAchievementLabels,
  hasSlot,
  isAccuracyEnabled,
  isRankEnabled,
  isSentinelDiffName,
  isSentinelLevel,
  type GameConfigData,
} from '../lib/config/types.ts';
import { EditScoreDialog } from './EditScore.tsx';
import { MaterialIcon } from './Icon.tsx';
import { useToast } from './toast.ts';

/**
 * Right-hand detail panel — mirrors Desktop-1 Figma (rank badge, accuracy, breakdowns).
 * When `config` is provided, only fields the game's config still defines are shown:
 * deleted metrics/slots never render.
 */
export function ScoreDetail({
  item,
  config,
  trackCounts,
  chartScores,
  onSelectScore,
  onDeleted,
}: {
  item?: FullScore;
  config?: GameConfigData | null;
  trackCounts?: { chart: number; song: number } | null;
  chartScores?: FullScore[];
  onSelectScore?: (id: number) => void;
  onDeleted?: (id: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [topSort, setTopSort] = useState<'SCORE' | 'ACCURACY' | 'MAX_COMBO'>('SCORE');
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const toast = useToast();
  useEffect(() => {
    if (!confirmDelete) return;
    const d = deleteDialogRef.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
    };
  }, [confirmDelete]);
  const sortedChartScores = useMemo(() => {
    if (!chartScores || chartScores.length === 0) return [];
    const copy = [...chartScores];
    copy.sort((a, b) => {
      if (topSort === 'ACCURACY') return b.score.accuracy - a.score.accuracy;
      if (topSort === 'MAX_COMBO') return b.score.maxCombo - a.score.maxCombo;
      return b.score.totalScore - a.score.totalScore;
    });
    return copy;
  }, [chartScores, topSort]);
  if (!item) return <div className="detail card">Click on a score to display here</div>;
  const s = item.score;
  const visible = filterDetailsByConfig(config, item.details);
  const showRank = isRankEnabled(config);
  const showAccuracy = isAccuracyEnabled(config);
  const showDiffName = hasSlot(config, 'difficultyNameRect');
  const showLevel = hasSlot(config, 'difficultyValRect');
  const showScore = hasSlot(config, 'scoreRect');
  const showCombo = hasSlot(config, 'comboRect');
  const hasDiffName = showDiffName && !isSentinelDiffName(s.difficultyName);
  const diffName = s.difficultyName.trim();
  const hasDiffVal = showLevel && !isSentinelLevel(s.difficultyVal);
  const diffVal = s.difficultyVal.trim();
  const showDiffRow = hasDiffName || hasDiffVal;
  const showScoreRow = showScore || showCombo;
  const nonBoolJudgmentConfigs = (config?.judgments ?? []).filter((f) => f.type !== 'boolean');
  const nonBoolMetricConfigs = (config?.metrics ?? []).filter((f) => f.type !== 'boolean');
  const showJudgments = !config || nonBoolJudgmentConfigs.length > 0;
  const showMetrics = !config || nonBoolMetricConfigs.length > 0;
  const boolKeys = booleanFieldKeys(config);
  const allVisible = [...visible.judgments, ...visible.metrics, ...visible.misc];
  const nonBoolMetrics = visible.metrics.filter((m) => !boolKeys.has(m.key));
  const nonBoolJudgments = visible.judgments.filter((j) => !boolKeys.has(j.key));
  const achievements = allVisible.filter(
    (m) => (boolKeys.has(m.key) || m.display === 'Yes' || m.display === 'No') && m.value.trim().toLowerCase() === 'true',
  );
  const otherMisc = visible.misc.filter(
    (m) => !boolKeys.has(m.key) && m.display !== 'Yes' && m.display !== 'No' && m.display !== '—' && m.display.trim() !== '',
  );
  const byJudgmentKey = new Map(nonBoolJudgments.map((j) => [j.key, j]));
  const judgmentRows =
    nonBoolJudgmentConfigs.length > 0
      ? nonBoolJudgmentConfigs.map((f) => {
          const found = byJudgmentKey.get(f.key);
          return { key: f.key, label: f.label, value: found?.value ?? '0', detailId: found?.detailId };
        })
      : nonBoolJudgments;
  async function handleConfirmDelete() {
    if (s.id == null) return;
    setDeleting(true);
    try {
      await deleteScore(s.id);
      setConfirmDelete(false);
      onDeleted?.(s.id);
    } catch (e) {
      logError('score delete', e, { scoreId: s.id });
      toast(`Could not delete score: ${errorMessage(e)}`, 'error');
    } finally {
      setDeleting(false);
    }
  }
  return (
    <div className="detail">
      <div className="row detail-heading">
        <div>
          <h2 className="song">{s.songTitle}</h2>
          <div className="game">{item.gameName}</div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn" onClick={() => setEditing(true)}>Edit score</button>
          {s.id != null && (
            <button className="btn danger" aria-label="Delete score" title="Delete score" onClick={() => setConfirmDelete(true)}>
              <MaterialIcon name="delete" size={16} />
            </button>
          )}
        </div>
      </div>
      {editing && <EditScoreDialog item={item} config={config} onClose={() => setEditing(false)} />}
      {confirmDelete && (
        <dialog
          ref={deleteDialogRef}
          className="ritsu"
          aria-label="Delete score?"
          onCancel={(e) => {
            e.preventDefault();
            if (!deleting) setConfirmDelete(false);
          }}
          onClick={(e) => {
            if (!deleting && e.target === e.currentTarget) setConfirmDelete(false);
          }}
        >
          <h2 style={{ marginTop: 0 }}>Delete score?</h2>
          <p className="muted">
            Remove <strong>{s.songTitle}</strong> from {item.gameName}? This cannot be undone.
          </p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" disabled={deleting} onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button className="btn danger" disabled={deleting} onClick={() => void handleConfirmDelete()}>
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </dialog>
      )}
      <div className="hero-panel">
        {showRank && s.playRank !== '' && <div className="rank-badge">{s.playRank}</div>}
        <div>
          {showDiffRow && (
            <div className="row" style={{ gap: 6, alignItems: 'center' }}>
              {hasDiffName ? (
                <>
                  <span className="pill">{diffName}</span>
                  {hasDiffVal && <span>{diffVal}</span>}
                </>
              ) : (
                <span className="pill">{diffVal}</span>
              )}
            </div>
          )}
          {showAccuracy && <div style={{ fontSize: 16, marginTop: 6 }}>{s.accuracy.toFixed(2)}% Accuracy</div>}
          {showScoreRow && (
            <div style={{ color: 'var(--muted)', fontSize: 14 }}>
              {showScore ? s.totalScore.toLocaleString() : null}
              {showScore && showCombo ? ' - ' : null}
              {showCombo ? `${s.maxCombo}x Combo` : null}
            </div>
          )}
          {otherMisc.length > 0 && (
            <div className="muted">({otherMisc.map((m) => `${m.label}: ${m.display}`).join(', ')})</div>
          )}
        </div>
      </div>
      {showJudgments && (
        <>
          <div className="section-label">Judgement Breakdown</div>
          <div className="stat-grid">
            {judgmentRows.map((j, i) => (
              <div className="stat" key={j.detailId ?? `${j.key}-${i}`}>
                <div className="k">{j.label}</div>
                <div className="v">{j.value}x</div>
              </div>
            ))}
            {judgmentRows.length === 0 && <span className="muted">No judgements recorded.</span>}
          </div>
        </>
      )}
      {showMetrics && (
        <>
          <div className="section-label">Metrics</div>
          <div className="stat-grid">
            {nonBoolMetrics.map((m, i) => (
              <div className="stat" key={m.detailId ?? `${m.key}-${i}`}>
                <div className="k">{m.label}</div>
                <div className="v">{m.value}</div>
              </div>
            ))}
            {nonBoolMetrics.length === 0 && <span className="muted">No metrics recorded.</span>}
          </div>
        </>
      )}
      {achievements.length > 0 && (
        <>
          <div className="section-label">Achievements</div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {achievements.map((a, i) => (
              <span className="ach-pill" style={{ fontSize: 12, padding: '3px 10px' }} key={a.detailId ?? `${a.key}-${i}`}>
                {a.label}
              </span>
            ))}
          </div>
        </>
      )}
      <div className="card" style={{ marginTop: 14, padding: '10px 14px', display: 'grid', gap: 6, fontSize: 13 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="muted">Played</span>
          <span>{formatFull(s.playTimestamp)}</span>
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="muted">Imported</span>
          <span>{formatFull(s.importTimestamp)}</span>
        </div>
        <div className="muted" style={{ fontSize: 12, paddingTop: 2 }}>
          Tracked {trackCounts ? `${trackCounts.song} time${trackCounts.song === 1 ? '' : 's'}` : '…'} (
          {trackCounts ? `${trackCounts.chart} time${trackCounts.chart === 1 ? '' : 's'}` : '…'} for this chart)
        </div>
      </div>
      {sortedChartScores.length > 0 && (
        <>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 14, marginBottom: 6 }}>
            <div className="section-label" style={{ margin: 0 }}>Top Scores</div>
            <div className="row" style={{ gap: 4 }}>
              {(['SCORE', 'ACCURACY', 'MAX_COMBO'] as const).map((m) => (
                <button
                  key={m}
                  className="more-link"
                  aria-pressed={topSort === m}
                  onClick={() => setTopSort(m)}
                >
                  {m === 'SCORE' ? 'Score' : m === 'ACCURACY' ? 'Accuracy' : 'Combo'}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            {sortedChartScores.map((entry, idx) => {
              const es = entry.score;
              const isCurrent = es.id === s.id;
              const meta = [
                showScore ? es.totalScore.toLocaleString() : null,
                showAccuracy ? `${es.accuracy.toFixed(2)}%` : null,
                showCombo ? `${es.maxCombo}x` : null,
              ].filter(Boolean).join(' - ');
              const rowAchs = getAchievementLabels(config, entry.details, true);
              const content = (
                <>
                  <span className="muted" style={{ minWidth: 24, textAlign: 'right' }}>#{idx + 1}</span>
                  {showRank && es.playRank ? <span className="rank-pill">{es.playRank}</span> : null}
                  <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 13, fontWeight: isCurrent ? 700 : 500 }}>{meta}</span>
                      {rowAchs.map((a, ai) => (
                        <span key={`${a}-${ai}`} className="ach-pill">{a}</span>
                      ))}
                    </div>
                    <div className="muted" style={{ fontSize: 11 }}>{formatFull(es.playTimestamp)}</div>
                  </span>
                </>
              );
              if (onSelectScore && es.id != null) {
                return (
                  <button
                    key={es.id}
                    className="btn"
                    aria-current={isCurrent ? 'true' : undefined}
                    style={{
                      width: '100%',
                      justifyContent: 'flex-start',
                      gap: 10,
                      padding: '8px 12px',
                      borderColor: isCurrent ? 'var(--accent)' : undefined,
                    }}
                    onClick={() => onSelectScore(es.id!)}
                  >
                    {content}
                  </button>
                );
              }
              return (
                <div key={es.id ?? idx} className="row" style={{ gap: 10, padding: '8px 12px' }}>
                  {content}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * APK-style ScoreDetailsDialog popup wrapping `ScoreDetail` for ChartDetails
 * and GameDetails without leaving the page.
 */
export function ScoreDetailDialog({
  item,
  config,
  trackCounts,
  chartScores,
  chartTo,
  onSelectScore,
  onDeleted,
  onClose,
}: {
  item: FullScore;
  config?: GameConfigData | null;
  trackCounts?: { chart: number; song: number } | null;
  chartScores?: FullScore[];
  chartTo?: string;
  onSelectScore?: (id: number) => void;
  onDeleted?: (id: number) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="ritsu"
      aria-label="Score details"
      style={{ width: 'min(680px, calc(100vw - 32px))', maxWidth: 680, maxHeight: '88vh', overflowY: 'auto' }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>Score details</h2>
          {chartTo && (
            <Link className="more-link" to={chartTo} onClick={onClose}>
              View chart
            </Link>
          )}
        </div>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <MaterialIcon name="close" />
        </button>
      </div>
      <ScoreDetail
        key={item.score.id}
        item={item}
        config={config}
        trackCounts={trackCounts}
        chartScores={chartScores}
        onSelectScore={onSelectScore}
        onDeleted={(id) => {
          onDeleted?.(id);
          onClose();
        }}
      />
    </dialog>
  );
}

export function BarChart({ values, labels, caption = 'Weeks' }: { values: number[]; labels: string[]; caption?: string }) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  useEffect(() => setSelectedIdx(null), [values, labels]);
  const rawMax = Math.max(...values, 0);
  const step = rawMax <= 4 ? 1 : Math.ceil(rawMax / 4);
  const yMax = Math.max(step, Math.ceil(rawMax / step) * step);
  const yTicks: number[] = [];
  for (let v = 0; v <= yMax; v += step) yTicks.push(v);

  const W = 560;
  const H = 190;
  const padL = 34;
  const padR = 12;
  const padT = 12;
  const padB = 28;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const n = Math.max(values.length, 1);
  const slotW = innerW / n;
  const barW = Math.max(3, Math.min(38, slotW * 0.68));
  const maxXLabels = 12;
  const xStep = n <= maxXLabels ? 1 : Math.ceil(n / maxXLabels);

  const yPos = (v: number) => padT + innerH - (v / yMax) * innerH;
  const activeIdx = selectedIdx != null && selectedIdx < values.length ? selectedIdx : null;

  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Activity bar chart (${caption})`}
        style={{ width: '100%', height: 'auto', display: 'block', background: 'var(--panel)', borderRadius: 8 }}
      >
        {yTicks.map((t) => {
          const y = yPos(t);
          return (
            <g key={t}>
              <line
                x1={padL}
                x2={W - padR}
                y1={y}
                y2={y}
                stroke={t === 0 ? 'var(--muted)' : 'var(--line)'}
                strokeDasharray={t === 0 ? undefined : '3 3'}
                strokeWidth={1}
              />
              <text
                x={padL - 6}
                y={y + 4}
                textAnchor="end"
                fontSize={10}
                fill="var(--muted)"
              >
                {t}
              </text>
            </g>
          );
        })}
        {values.map((v, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const x = cx - barW / 2;
          const h = v > 0 ? Math.max(2, (v / yMax) * innerH) : 0;
          const y = padT + innerH - h;
          const isSelected = activeIdx === i;
          const showLabel = i % xStep === 0 || i === values.length - 1;
          return (
            <g
              key={i}
              style={{ cursor: 'pointer' }}
              onClick={() => setSelectedIdx(isSelected ? null : i)}
            >
              <rect
                x={padL + i * slotW}
                y={padT}
                width={slotW}
                height={innerH}
                fill="transparent"
              />
              {v > 0 && (
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={Math.min(4, barW / 2)}
                  fill="var(--accent)"
                  opacity={activeIdx == null || isSelected ? 1 : 0.45}
                  stroke={isSelected ? 'var(--text)' : undefined}
                  strokeWidth={isSelected ? 1.5 : 0}
                />
              )}
              <title>{`${labels[i]}: ${v} ${v === 1 ? 'play' : 'plays'}`}</title>
              {showLabel && (
                <text
                  x={cx}
                  y={H - 9}
                  textAnchor="middle"
                  fontSize={10}
                  fill={isSelected ? 'var(--text)' : 'var(--muted)'}
                >
                  {labels[i]}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {activeIdx != null && (
        <div className="row" style={{ marginTop: 6, gap: 8, fontSize: 12 }}>
          <strong>{labels[activeIdx]}</strong>
          <span>{values[activeIdx]} {values[activeIdx] === 1 ? 'play' : 'plays'}</span>
          <button
            className="more-link"
            aria-label="Deselect bar"
            style={{ padding: '1px 6px', marginLeft: 'auto' }}
            onClick={() => setSelectedIdx(null)}
          >
            Dismiss
          </button>
        </div>
      )}
      <div className="muted" style={{ textAlign: 'center', marginTop: 6, fontSize: 12 }}>{caption}</div>
    </div>
  );
}

/**
 * Connected performance graph with switchable Y metric (accuracy | score).
 * One connected line per series (e.g. per chart or per game), time-ordered,
 * with axis labels, a toggleable legend, and best/avg/latest stats.
 */
export interface MetricSeries {
  name: string;
  scores: Array<{ id?: number; accuracy: number; totalScore: number; maxCombo?: number; playTimestamp: number; label?: string }>;
}

const SERIES_COLORS = [
  '#5df3ff', '#6eeb5e', '#ffb86b', '#ff9d9d', '#c792ea', '#fff176',
  '#80cbc4', '#f48fb1', '#a5d6a7', '#90caf9', '#ffcc80', '#ce93d8',
];

/**
 * OLS linear regression over the plotted X coordinates (or indices 0..n-1),
 * returning fitted Y values at the first and last X. Returns null when fewer
 * than 2 distinct X positions exist (avoiding vertical dashed lines).
 */
function trendEndpoints(xs: number[], ys: number[]): { start: number; end: number } | null {
  const n = ys.length;
  if (n < 2 || xs.length !== n) return null;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;
  for (let i = 0; i < n; i++) {
    const x = xs[i];
    const y = ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumX2 += x * x;
  }
  const denom = n * sumX2 - sumX * sumX;
  if (denom === 0 || xs[0] === xs[n - 1]) return null;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return { start: slope * xs[0] + intercept, end: slope * xs[n - 1] + intercept };
}

/** Clip a line segment vertically to [yMin, yMax] without altering its slope. */
function clipLineY(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  yMin: number,
  yMax: number,
): [number, number, number, number] | null {
  const dy = y2 - y1;
  if (dy === 0) {
    return y1 < yMin || y1 > yMax ? null : [x1, y1, x2, y2];
  }
  const ta = (yMin - y1) / dy;
  const tb = (yMax - y1) / dy;
  const t0 = Math.max(0, Math.min(ta, tb));
  const t1 = Math.min(1, Math.max(ta, tb));
  if (t0 > t1) return null;
  return [x1 + (x2 - x1) * t0, y1 + dy * t0, x1 + (x2 - x1) * t1, y1 + dy * t1];
}

type GraphMetric = 'accuracy' | 'score' | 'combo';

interface ExtendedPoint extends GraphPoint {
  maxCombo: number;
  label?: string;
  scoreId?: number;
}

export function MetricGraph({
  series,
  label,
  fixedMetric,
  defaultNormalized = false,
  hideScore = false,
  showTrendLine = false,
  onOpenScore,
}: {
  series: MetricSeries[];
  label: string;
  /** Lock to one metric (separate graphs); omit for the Accuracy/Score/Combo toggle. */
  fixedMetric?: GraphMetric;
  /** Start with per-series 0–100% normalization when multiple series exist. */
  defaultNormalized?: boolean;
  /** Hide the Score toggle (e.g. when comparing across different games). */
  hideScore?: boolean;
  /** Draw the APK's dashed OLS linear-regression line for a single visible series. */
  showTrendLine?: boolean;
  /** Optional handler to view a selected score in place (defaults to `/?score=<id>` link). */
  onOpenScore?: (scoreId: number) => void;
}) {
  const [metric, setMetric] = useState<GraphMetric>('accuracy');
  const active = fixedMetric ?? metric;
  const [normalized, setNormalized] = useState(defaultNormalized);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<{
    seriesName: string;
    pointLabel?: string;
    color: string;
    ts: number;
    rawVal: number;
    normVal: number;
    scoreId?: number;
  } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState<1 | 2 | 3>(1);
  const expandDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => setSelected(null), [series]);
  const hasComboData = useMemo(
    () => series.some((s) => s.scores.some((p) => Number.isFinite(p.maxCombo))),
    [series],
  );

  const prepared = useMemo(
    () =>
      series.map((s, i) => ({
        name: s.name,
        color: SERIES_COLORS[i % SERIES_COLORS.length],
        // Corrupt rows never reach the SVG: one NaN token kills a whole polyline.
        points: s.scores
          .map((p): ExtendedPoint | null => {
            const base = toGraphPoint(p);
            if (!base) return null;
            return {
              ...base,
              maxCombo: typeof p.maxCombo === 'number' && Number.isFinite(p.maxCombo) ? p.maxCombo : 0,
              label: p.label,
              scoreId: p.id,
            };
          })
          .filter((p): p is ExtendedPoint => p !== null)
          .sort((a, b) => a.playTimestamp - b.playTimestamp),
      })),
    [series],
  );
  const visible = prepared.filter((s) => !hidden[s.name]);
  const rawMetricOf = (p: ExtendedPoint) =>
    active === 'accuracy' ? p.accuracy : active === 'combo' ? p.maxCombo : p.totalScore;
  const fmtRaw = (v: number) =>
    active === 'accuracy'
      ? `${v.toFixed(2)}%`
      : active === 'combo'
        ? `${Math.round(v).toLocaleString()}x`
        : Math.round(v).toLocaleString();
  const fmtAxis = (v: number) => (normalized ? `${Math.round(v)}%` : fmtRaw(v));
  const fmtDate = (ts: number) => {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };

  const seriesBounds = useMemo(() => {
    const map = new Map<string, { min: number; max: number }>();
    for (const s of visible) {
      const sVals = s.points.map((p) => (active === 'accuracy' ? p.accuracy : active === 'combo' ? p.maxCombo : p.totalScore));
      if (sVals.length === 0) continue;
      map.set(s.name, { min: Math.min(...sVals), max: Math.max(...sVals) });
    }
    return map;
  }, [visible, active]);

  const plotVal = (seriesName: string, p: ExtendedPoint) => {
    const raw = rawMetricOf(p);
    if (!normalized) return raw;
    const b = seriesBounds.get(seriesName);
    if (!b || b.max === b.min) return 50;
    return ((raw - b.min) / (b.max - b.min)) * 100;
  };

  const W = 600;
  const H = 180;
  const PL = 58;
  const PB = 24;
  const PT = 12;
  const PR = 12;
  const ih = H - PT - PB;
  // Group X positions by unique chronological timestamp so points sharing the
  // same play timestamp align vertically instead of smearing horizontally.
  const uniqueTs = [...new Set(visible.flatMap((s) => s.points.map((p) => p.playTimestamp)))].sort((a, b) => a - b);
  const tsIndex = new Map<number, number>();
  uniqueTs.forEach((ts, k) => tsIndex.set(ts, k));
  const nSlots = uniqueTs.length;
  const vals = visible.flatMap((s) => s.points.map((p) => plotVal(s.name, p)));
  const { min, max } = normalized
    ? { min: 0, max: 100 }
    : graphDomain(vals, active === 'accuracy' ? 'accuracy' : 'score');
  const span = max - min || 1;
  const y = (v: number) => PT + (1 - (v - min) / span) * ih;
  const flat = visible
    .flatMap((s) => s.points.map((p) => ({ ts: p.playTimestamp, v: rawMetricOf(p) })))
    .sort((a, b) => a.ts - b.ts);
  const best = flat.length > 0 ? Math.max(...flat.map((p) => p.v)) : 0;
  const avg = flat.length > 0 ? flat.reduce((s, p) => s + p.v, 0) / flat.length : 0;
  const latest = flat.length > 0 ? flat[flat.length - 1].v : 0;
  const ticks = [0, 1, 2, 3].map((t) => min + (span * t) / 3);

  function renderSvg(zoomFactor: number, inDialog = false) {
    const plotW = Math.round(W * zoomFactor);
    const curIW = plotW - PL - PR;
    const curX = (ts: number) =>
      PL + (nSlots > 1 ? ((tsIndex.get(ts) ?? 0) / (nSlots - 1)) * curIW : curIW / 2);
    return (
      <svg
        className="line-chart"
        viewBox={`0 0 ${plotW} ${H}`}
        role="img"
        aria-label={`${label} (${active}${normalized ? ', normalized' : ''})`}
        style={
          zoomFactor > 1
            ? { width: plotW, minWidth: plotW, height: inDialog ? 240 : 'auto', display: 'block' }
            : { width: '100%', height: inDialog ? 240 : 'auto', display: 'block' }
        }
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={PL} x2={plotW - PR} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={PL - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">{fmtAxis(t)}</text>
          </g>
        ))}
        {showTrendLine && visible.length === 1 && (() => {
          const s = visible[0];
          const tr = trendEndpoints(
            s.points.map((p) => tsIndex.get(p.playTimestamp) ?? 0),
            s.points.map((p) => plotVal(s.name, p)),
          );
          if (!tr) return null;
          const clip = clipLineY(
            curX(s.points[0].playTimestamp),
            y(tr.start),
            curX(s.points[s.points.length - 1].playTimestamp),
            y(tr.end),
            PT,
            H - PB,
          );
          return clip ? (
            <line
              x1={clip[0]}
              y1={clip[1]}
              x2={clip[2]}
              y2={clip[3]}
              stroke={s.color}
              strokeOpacity={0.45}
              strokeWidth={1.5}
              strokeDasharray="6 6"
            />
          ) : null;
        })()}
        {visible.map((s) => {
          const path = s.points.map((p) => `${curX(p.playTimestamp)},${y(plotVal(s.name, p))}`).join(' ');
          return (
            <g key={s.name}>
              {s.points.length > 1 && <polyline points={path} fill="none" stroke={s.color} strokeWidth={1.5} />}
              {s.points.map((p, pi) => {
                const rawVal = rawMetricOf(p);
                const normVal = plotVal(s.name, p);
                const cx = curX(p.playTimestamp);
                const isSel =
                  selected?.seriesName === s.name &&
                  (p.scoreId != null && selected.scoreId != null
                    ? selected.scoreId === p.scoreId
                    : selected.ts === p.playTimestamp && selected.rawVal === rawVal);
                return (
                  <g
                    key={pi}
                    style={{ cursor: 'pointer' }}
                    onClick={() =>
                      setSelected(
                        isSel
                          ? null
                          : { seriesName: s.name, pointLabel: p.label, color: s.color, ts: p.playTimestamp, rawVal, normVal, scoreId: p.scoreId },
                      )
                    }
                  >
                    <circle cx={cx} cy={y(normVal)} r={8} fill="transparent" />
                    {isSel && (
                      <circle cx={cx} cy={y(normVal)} r={6.5} fill="none" stroke={s.color} strokeWidth={1.5} opacity={0.7} />
                    )}
                    <circle cx={cx} cy={y(normVal)} r={isSel ? 4 : 2.8} fill={s.color} stroke="var(--bg)" strokeWidth={0.8}>
                      <title>{`${s.name}${p.label ? ` · ${p.label}` : ''} · ${fmtDate(p.playTimestamp)}: ${fmtRaw(rawVal)}`}</title>
                    </circle>
                  </g>
                );
              })}
            </g>
          );
        })}
        {nSlots > 0 && (
          <text x={PL} y={H - 6} fontSize={11} fill="var(--muted)">{fmtDate(uniqueTs[0])}</text>
        )}
        {nSlots > 1 && (
          <text x={plotW - PR} y={H - 6} textAnchor="end" fontSize={11} fill="var(--muted)">
            {fmtDate(uniqueTs[nSlots - 1])}
          </text>
        )}
      </svg>
    );
  }

  function openExpanded() {
    setExpanded(true);
    requestAnimationFrame(() => expandDialogRef.current?.showModal());
  }

  function closeExpanded() {
    expandDialogRef.current?.close();
    setExpanded(false);
    setZoom(1);
  }

  const controls = (
    <div className="row" style={{ marginBottom: 8, gap: 6 }}>
      {fixedMetric == null && (
        <>
          <button
            className="more-link"
            aria-pressed={metric === 'accuracy'}
            onClick={() => { setMetric('accuracy'); setSelected(null); }}
          >
            Accuracy
          </button>
          {!hideScore && (
            <button
              className="more-link"
              aria-pressed={metric === 'score'}
              onClick={() => { setMetric('score'); setSelected(null); }}
            >
              Score
            </button>
          )}
          {hasComboData && (
            <button
              className="more-link"
              aria-pressed={metric === 'combo'}
              onClick={() => { setMetric('combo'); setSelected(null); }}
            >
              Combo
            </button>
          )}
        </>
      )}
      {prepared.length > 1 && (
        <button
          className="more-link"
          aria-pressed={normalized}
          title="Scale each series independently from 0% to 100%"
          onClick={() => setNormalized((n) => !n)}
        >
          {normalized ? 'Normalized' : 'Raw'}
        </button>
      )}
      <span className="muted" style={{ marginLeft: 'auto' }}>{label}</span>
      {vals.length > 0 && (
        <button className="more-link" aria-label="Expand graph" title="Expand & zoom" onClick={openExpanded}>
          <MaterialIcon name="zoom_in" size={14} />
        </button>
      )}
    </div>
  );

  const legend = prepared.length > 1 && (
    <details style={{ marginBottom: 6 }}>
      <summary className="muted" style={{ fontSize: 11, cursor: 'pointer', userSelect: 'none' }}>
        Series ({prepared.length - Object.values(hidden).filter(Boolean).length}/{prepared.length})
      </summary>
      <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
        {prepared.map((s) => (
          <button
            key={s.name}
            className="more-link"
            title={s.name}
            style={{
              opacity: hidden[s.name] ? 0.4 : 1,
              borderColor: hidden[s.name] ? undefined : s.color,
              maxWidth: 220,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            onClick={() => setHidden((h) => ({ ...h, [s.name]: !h[s.name] }))}
          >
            <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: s.color, marginRight: 6 }} />
            {s.name}
          </button>
        ))}
      </div>
    </details>
  );

  const readout = selected && (
    <div className="row" style={{ marginTop: 6, gap: 8, fontSize: 12 }}>
      <span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 99, background: selected.color }} />
      <strong>{selected.seriesName}</strong>
      {selected.pointLabel && <span>{selected.pointLabel}</span>}
      <span>{fmtRaw(selected.rawVal)}{normalized ? ` (${Math.round(selected.normVal)}%)` : ''}</span>
      <span className="muted">{formatFull(selected.ts)}</span>
      <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
        {selected.scoreId != null && (
          onOpenScore ? (
            <button
              className="more-link"
              style={{ padding: '1px 6px' }}
              onClick={() => {
                const id = selected.scoreId!;
                closeExpanded();
                onOpenScore(id);
              }}
            >
              View score
            </button>
          ) : (
            <Link className="more-link" style={{ padding: '1px 6px', textDecoration: 'none' }} to={`/?score=${selected.scoreId}`} onClick={closeExpanded}>
              View score
            </Link>
          )
        )}
        <button
          className="more-link"
          aria-label="Deselect point"
          style={{ padding: '1px 6px' }}
          onClick={() => setSelected(null)}
        >
          Dismiss
        </button>
      </div>
    </div>
  );

  return (
    <div style={{ marginBottom: 16 }}>
      {controls}
      {legend}
      {vals.length === 0 ? (
        <p className="muted">
          {prepared.some((s) => s.points.length > 0)
            ? 'No series visible — toggle a legend item above.'
            : 'No plays recorded yet.'}
        </p>
      ) : (
        <>
          {renderSvg(1)}
          {readout}
          <div className="row" style={{ marginTop: 6 }}>
            <span className="mini-sub">Best {fmtRaw(best)}</span>
            <span className="mini-sub">Avg {fmtRaw(avg)}</span>
            <span className="mini-sub">Latest {fmtRaw(latest)}</span>
          </div>
        </>
      )}

      {expanded && (
        <dialog
          ref={expandDialogRef}
          className="ritsu"
          style={{ width: 'min(920px, calc(100vw - 32px))', maxWidth: 920 }}
          aria-label={label}
          onCancel={(e) => {
            e.preventDefault();
            closeExpanded();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeExpanded();
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>{label}</h2>
            <div className="row" style={{ gap: 6 }}>
              {([1, 2, 3] as const).map((z) => (
                <button key={z} className="more-link" aria-pressed={zoom === z} onClick={() => setZoom(z)}>
                  {z}×
                </button>
              ))}
              <button className="icon-btn" aria-label="Close" onClick={closeExpanded}>
                <MaterialIcon name="close" />
              </button>
            </div>
          </div>
          {controls}
          {legend}
          <div style={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: 8, padding: 8 }}>
            {renderSvg(zoom, true)}
          </div>
          {readout}
          <div className="row" style={{ marginTop: 8 }}>
            <span className="mini-sub">Best {fmtRaw(best)}</span>
            <span className="mini-sub">Avg {fmtRaw(avg)}</span>
            <span className="mini-sub">Latest {fmtRaw(latest)}</span>
          </div>
        </dialog>
      )}
    </div>
  );
}

export interface BreakdownSeriesPoint {
  ts: number;
  raw: number;
  /** Optional explicit normalized value (0–100), e.g. `% of totalNotes`. */
  norm?: number;
  label?: string;
  scoreId?: number;
}

export interface BreakdownSeries {
  name: string;
  points: BreakdownSeriesPoint[];
}

/**
 * Multi-series numeric breakdown graph (Combo Trend, Judgement Breakdown, Metric Breakdown)
 * with Raw / Normalized toggle, clickable point readout, legend toggles, and zoom dialog.
 */
export function BreakdownGraph({
  series,
  label,
  unit = '',
  decimals = 0,
  defaultNormalized = false,
  allowNormalize = true,
  showTrendLine = false,
  onOpenScore,
}: {
  series: BreakdownSeries[];
  label: string;
  unit?: string;
  decimals?: number;
  defaultNormalized?: boolean;
  allowNormalize?: boolean;
  /** Draw the APK's dashed OLS linear-regression line for a single visible series (`'dialog'` = expanded view only). */
  showTrendLine?: boolean | 'dialog';
  /** Optional handler to view a selected score in place (defaults to `/?score=<id>` link). */
  onOpenScore?: (scoreId: number) => void;
}) {
  const [normalizedState, setNormalized] = useState(defaultNormalized);
  const normalized = allowNormalize && normalizedState;
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<{
    seriesName: string;
    pointLabel?: string;
    color: string;
    ts: number;
    rawVal: number;
    normVal: number;
    scoreId?: number;
  } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState<1 | 2 | 3>(1);
  const expandDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => setSelected(null), [series]);

  const prepared = useMemo(
    () =>
      series
        .map((s, i) => {
          const clean = s.points
            .filter((p) => Number.isFinite(p.ts) && Number.isFinite(p.raw))
            .sort((a, b) => a.ts - b.ts);
          const usesExplicitNorm = clean.some((p) => typeof p.norm === 'number' && Number.isFinite(p.norm));
          const points = normalized && usesExplicitNorm
            ? clean.filter((p) => typeof p.norm === 'number' && Number.isFinite(p.norm))
            : clean;
          return {
            name: s.name,
            color: SERIES_COLORS[i % SERIES_COLORS.length],
            points,
          };
        })
        .filter((s) => s.points.length > 0),
    [series, normalized],
  );
  const visible = prepared.filter((s) => !hidden[s.name]);
  const hasExplicitNorm = series.some((s) => s.points.some((p) => typeof p.norm === 'number' && Number.isFinite(p.norm)));

  const bounds = useMemo(() => {
    const map = new Map<string, { min: number; max: number }>();
    for (const s of visible) {
      const vals = s.points.map((p) => p.raw);
      map.set(s.name, { min: Math.min(...vals), max: Math.max(...vals) });
    }
    return map;
  }, [visible]);

  const plotVal = (seriesName: string, p: BreakdownSeriesPoint) => {
    if (!normalized) return p.raw;
    if (typeof p.norm === 'number' && Number.isFinite(p.norm)) return Math.max(0, p.norm);
    const b = bounds.get(seriesName);
    if (!b || b.max === b.min) return 50;
    return ((p.raw - b.min) / (b.max - b.min)) * 100;
  };

  const fmtRaw = (v: number) =>
    `${decimals > 0 ? v.toFixed(decimals) : Math.round(v).toLocaleString()}${unit}`;
  const fmtAxis = (v: number) => (normalized ? `${Math.round(v)}%` : fmtRaw(v));
  const fmtDate = (ts: number) => {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };

  const flat = visible.flatMap((s) => s.points);
  const vals = flat.map((p) => p.raw);
  const plotted = visible.flatMap((s) => s.points.map((p) => plotVal(s.name, p)));
  const rawMin = plotted.length > 0 ? Math.min(...plotted) : 0;
  const rawMax = plotted.length > 0 ? Math.max(...plotted) : 1;
  const allNonNeg = rawMin >= 0;
  let lo: number;
  let hi: number;
  let ticks: number[];
  if (normalized) {
    lo = 0;
    hi = Math.max(100, Math.ceil(rawMax));
    ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(hi * t));
  } else if (decimals === 0 && allNonNeg) {
    lo = 0;
    const step = rawMax <= 4 ? 1 : Math.ceil(rawMax / 4);
    hi = Math.max(step, Math.ceil(rawMax / step) * step);
    ticks = [];
    for (let v = 0; v <= hi; v += step) ticks.push(v);
  } else {
    lo = allNonNeg ? 0 : rawMin;
    hi = rawMax === lo ? lo + 1 : rawMax;
    ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => lo + (hi - lo) * t);
  }
  const singleSeries = visible.length === 1;
  const best = vals.length > 0 ? Math.max(...vals) : 0;
  const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  const latest = flat.length > 0 ? [...flat].sort((a, b) => a.ts - b.ts)[flat.length - 1].raw : 0;

  const W = 560;
  const H = 180;
  const PL = 52;
  const PR = 14;
  const PT = 12;
  const PB = 26;
  const IH = H - PT - PB;
  const y = (v: number) => PT + IH - ((v - lo) / (hi - lo || 1)) * IH;

  // Group X positions by unique play timestamp so judgments/metrics from the
  // same play stack cleanly on one vertical column instead of drifting diagonally.
  const uniqueTs = [...new Set(visible.flatMap((s) => s.points.map((p) => p.ts)))].sort((a, b) => a - b);
  const tsIndex = new Map<number, number>();
  uniqueTs.forEach((ts, i) => tsIndex.set(ts, i));
  const nSlots = uniqueTs.length;

  function renderSvg(zoomFactor: number, inDialog = false) {
    const plotW = Math.round(W * zoomFactor);
    const curIW = plotW - PL - PR;
    const curX = (ts: number) =>
      nSlots <= 1 ? PL + curIW / 2 : PL + ((tsIndex.get(ts) ?? 0) / (nSlots - 1)) * curIW;
    return (
      <svg
        className="line-chart"
        viewBox={`0 0 ${plotW} ${H}`}
        role="img"
        aria-label={`${label}${normalized ? ' (normalized)' : ''}`}
        style={
          zoomFactor > 1
            ? { width: plotW, minWidth: plotW, height: inDialog ? 240 : 'auto', display: 'block' }
            : { width: '100%', height: inDialog ? 240 : 'auto', display: 'block' }
        }
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={PL} x2={plotW - PR} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === lo ? undefined : '3 3'} />
            <text x={PL - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">{fmtAxis(t)}</text>
          </g>
        ))}
        {(showTrendLine === true || (showTrendLine === 'dialog' && inDialog)) && visible.length === 1 && (() => {
          const s = visible[0];
          const tr = trendEndpoints(
            s.points.map((p) => tsIndex.get(p.ts) ?? 0),
            s.points.map((p) => plotVal(s.name, p)),
          );
          if (!tr) return null;
          const clip = clipLineY(
            curX(s.points[0].ts),
            y(tr.start),
            curX(s.points[s.points.length - 1].ts),
            y(tr.end),
            PT,
            H - PB,
          );
          return clip ? (
            <line
              x1={clip[0]}
              y1={clip[1]}
              x2={clip[2]}
              y2={clip[3]}
              stroke={s.color}
              strokeOpacity={0.45}
              strokeWidth={1.5}
              strokeDasharray="6 6"
            />
          ) : null;
        })()}
        {visible.map((s) => {
          const path = s.points.map((p) => `${curX(p.ts)},${y(plotVal(s.name, p))}`).join(' ');
          return (
            <g key={s.name}>
              {s.points.length > 1 && <polyline points={path} fill="none" stroke={s.color} strokeWidth={1.5} />}
              {s.points.map((p, pi) => {
                const pv = plotVal(s.name, p);
                const cx = curX(p.ts);
                const isSel =
                  selected?.seriesName === s.name &&
                  (p.scoreId != null && selected.scoreId != null
                    ? selected.scoreId === p.scoreId
                    : selected.ts === p.ts && selected.rawVal === p.raw);
                return (
                  <g
                    key={pi}
                    style={{ cursor: 'pointer' }}
                    onClick={() =>
                      setSelected(
                        isSel
                          ? null
                          : { seriesName: s.name, pointLabel: p.label, color: s.color, ts: p.ts, rawVal: p.raw, normVal: pv, scoreId: p.scoreId },
                      )
                    }
                  >
                    <circle cx={cx} cy={y(pv)} r={8} fill="transparent" />
                    {isSel && (
                      <circle cx={cx} cy={y(pv)} r={6.5} fill="none" stroke={s.color} strokeWidth={1.5} opacity={0.7} />
                    )}
                    <circle cx={cx} cy={y(pv)} r={isSel ? 4 : 2.8} fill={s.color} stroke="var(--bg)" strokeWidth={0.8}>
                      <title>{`${s.name}${p.label ? ` · ${p.label}` : ''} · ${fmtDate(p.ts)}: ${fmtRaw(p.raw)}${normalized ? ` (${pv.toFixed(1)}%)` : ''}`}</title>
                    </circle>
                  </g>
                );
              })}
            </g>
          );
        })}
        {nSlots > 0 && (
          <text x={PL} y={H - 6} fontSize={11} fill="var(--muted)">{fmtDate(uniqueTs[0])}</text>
        )}
        {nSlots > 1 && (
          <text x={plotW - PR} y={H - 6} textAnchor="end" fontSize={11} fill="var(--muted)">
            {fmtDate(uniqueTs[nSlots - 1])}
          </text>
        )}
      </svg>
    );
  }

  function openExpanded() {
    setExpanded(true);
    requestAnimationFrame(() => expandDialogRef.current?.showModal());
  }

  function closeExpanded() {
    expandDialogRef.current?.close();
    setExpanded(false);
    setZoom(1);
  }

  const controls = (
    <div className="row" style={{ marginBottom: 8, gap: 6 }}>
      {allowNormalize && prepared.length > 0 && (
        <button
          className="more-link"
          aria-pressed={normalized}
          title={hasExplicitNorm ? 'Toggle raw values vs % of total notes' : 'Scale each series independently from 0% to 100%'}
          onClick={() => setNormalized((n) => !n)}
        >
          {normalized ? 'Normalized' : 'Raw'}
        </button>
      )}
      <span className="muted" style={{ marginLeft: 'auto' }}>{label}</span>
      {vals.length > 0 && (
        <button className="more-link" aria-label="Expand graph" title="Expand & zoom" onClick={openExpanded}>
          <MaterialIcon name="zoom_in" size={14} />
        </button>
      )}
    </div>
  );

  const legend = prepared.length > 1 && (
    <details style={{ marginBottom: 6 }}>
      <summary className="muted" style={{ fontSize: 11, cursor: 'pointer', userSelect: 'none' }}>
        Series ({prepared.length - Object.values(hidden).filter(Boolean).length}/{prepared.length})
      </summary>
      <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
        {prepared.map((s) => (
          <button
            key={s.name}
            className="more-link"
            title={s.name}
            style={{
              opacity: hidden[s.name] ? 0.4 : 1,
              borderColor: hidden[s.name] ? undefined : s.color,
              maxWidth: 220,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            onClick={() => setHidden((h) => ({ ...h, [s.name]: !h[s.name] }))}
          >
            <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: s.color, marginRight: 6 }} />
            {s.name}
          </button>
        ))}
      </div>
    </details>
  );

  const readout = selected && (
    <div className="row" style={{ marginTop: 6, gap: 8, fontSize: 12 }}>
      <span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 99, background: selected.color }} />
      <strong>{selected.seriesName}</strong>
      {selected.pointLabel && <span>{selected.pointLabel}</span>}
      <span>{fmtRaw(selected.rawVal)}{normalized ? ` (${selected.normVal.toFixed(1)}%)` : ''}</span>
      <span className="muted">{formatFull(selected.ts)}</span>
      <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
        {selected.scoreId != null && (
          onOpenScore ? (
            <button
              className="more-link"
              style={{ padding: '1px 6px' }}
              onClick={() => {
                const id = selected.scoreId!;
                closeExpanded();
                onOpenScore(id);
              }}
            >
              View score
            </button>
          ) : (
            <Link className="more-link" style={{ padding: '1px 6px', textDecoration: 'none' }} to={`/?score=${selected.scoreId}`} onClick={closeExpanded}>
              View score
            </Link>
          )
        )}
        <button
          className="more-link"
          aria-label="Deselect point"
          style={{ padding: '1px 6px' }}
          onClick={() => setSelected(null)}
        >
          Dismiss
        </button>
      </div>
    </div>
  );

  return (
    <div style={{ marginBottom: 16 }}>
      {controls}
      {legend}
      {vals.length === 0 ? (
        <p className="muted">
          {prepared.length > 0 ? 'No series visible — toggle a legend item above.' : 'No data recorded yet.'}
        </p>
      ) : (
        <>
          {renderSvg(1)}
          {readout}
          {singleSeries && (
            <div className="row" style={{ marginTop: 6 }}>
              <span className="mini-sub">Best {fmtRaw(best)}</span>
              <span className="mini-sub">Avg {fmtRaw(avg)}</span>
              <span className="mini-sub">Latest {fmtRaw(latest)}</span>
            </div>
          )}
        </>
      )}
      {expanded && (
        <dialog
          ref={expandDialogRef}
          className="ritsu"
          style={{ width: 'min(920px, calc(100vw - 32px))', maxWidth: 920 }}
          aria-label={label}
          onCancel={(e) => {
            e.preventDefault();
            closeExpanded();
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeExpanded();
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>{label}</h2>
            <div className="row" style={{ gap: 6 }}>
              {([1, 2, 3] as const).map((z) => (
                <button key={z} className="more-link" aria-pressed={zoom === z} onClick={() => setZoom(z)}>
                  {z}×
                </button>
              ))}
              <button className="icon-btn" aria-label="Close" onClick={closeExpanded}>
                <MaterialIcon name="close" />
              </button>
            </div>
          </div>
          {controls}
          {legend}
          <div style={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: 8, padding: 8 }}>
            {renderSvg(zoom, true)}
          </div>
          {readout}
          {singleSeries && (
            <div className="row" style={{ marginTop: 8 }}>
              <span className="mini-sub">Best {fmtRaw(best)}</span>
              <span className="mini-sub">Avg {fmtRaw(avg)}</span>
              <span className="mini-sub">Latest {fmtRaw(latest)}</span>
            </div>
          )}
        </dialog>
      )}
    </div>
  );
}

