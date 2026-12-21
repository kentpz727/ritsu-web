import { useMemo, useRef, useState } from 'react';
import type { FullScore } from '../lib/db/dexie.ts';
import { formatFull } from '../lib/calc/dates.ts';
import { toGraphPoint, graphDomain, type GraphPoint } from '../lib/numbers.ts';
import {
  filterDetailsByConfig,
  hasSlot,
  isAccuracyEnabled,
  isRankEnabled,
  type GameConfigData,
} from '../lib/config/types.ts';
import { EditScoreDialog } from './EditScore.tsx';
import { MaterialIcon } from './Icon.tsx';

/**
 * Right-hand detail panel — mirrors Desktop-1 Figma (rank badge, accuracy, breakdowns).
 * When `config` is provided, only fields the game's config still defines are shown:
 * deleted metrics/slots never render.
 */
export function ScoreDetail({ item, config, trackCounts }: { item?: FullScore; config?: GameConfigData | null; trackCounts?: { chart: number; song: number } | null }) {
  const [editing, setEditing] = useState(false);
  if (!item) return <div className="detail card">Click on a score to display here</div>;
  const s = item.score;
  const visible = filterDetailsByConfig(config, item.details);
  const showRank = isRankEnabled(config);
  const showAccuracy = isAccuracyEnabled(config);
  const showDiffName = hasSlot(config, 'difficultyNameRect');
  const showLevel = hasSlot(config, 'difficultyValRect');
  const showScore = hasSlot(config, 'scoreRect');
  const showCombo = hasSlot(config, 'comboRect');
  const diffName = s.difficultyName.trim();
  const hasDiffName = showDiffName && diffName !== '' && diffName.toLowerCase() !== 'unknown';
  const diffVal = s.difficultyVal.trim();
  const hasDiffVal = showLevel && diffVal !== '';
  const showDiffRow = hasDiffName || hasDiffVal;
  const showScoreRow = showScore || showCombo;
  const showJudgments = !config || (config.judgments?.length ?? 0) > 0;
  const showMetrics = !config || (config.metrics?.length ?? 0) > 0;
  return (
    <div className="detail">
      <div className="row detail-heading">
        <div>
          <h2 className="song">{s.songTitle}</h2>
          <div className="game">{item.gameName}</div>
        </div>
        <button className="btn" onClick={() => setEditing(true)}>Edit score</button>
      </div>
      {editing && <EditScoreDialog item={item} config={config} onClose={() => setEditing(false)} />}
      <div className="hero-panel">
        {showRank && s.playRank !== '' && <div className="rank-badge">{s.playRank}</div>}
        <div>
          {showDiffRow && (
            <div>
              {hasDiffName && <span className="pill">{diffName}</span>}
              {hasDiffName && hasDiffVal ? ' ' : null}
              {hasDiffVal && <span>{diffVal}</span>}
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
          {visible.misc.length > 0 && (
            <div className="muted">({visible.misc.map((m) => `${m.label}: ${m.display}`).join(', ')})</div>
          )}
        </div>
      </div>
      {showJudgments && (
        <>
          <div className="section-label">Judgement Breakdown</div>
          <div className="stat-grid">
            {visible.judgments.map((j, i) => (
              <div className="stat" key={j.detailId ?? `${j.key}-${i}`}>
                <div className="k">{j.label}</div>
                <div className="v">{j.value}x</div>
              </div>
            ))}
            {visible.judgments.length === 0 && <span className="muted">No judgements recorded.</span>}
          </div>
        </>
      )}
      {showMetrics && (
        <>
          <div className="section-label">Metrics</div>
          <div className="stat-grid">
            {visible.metrics.map((m, i) => (
              <div className="stat" key={m.detailId ?? `${m.key}-${i}`}>
                <div className="k">{m.label}</div>
                <div className="v">{m.value}</div>
              </div>
            ))}
            {visible.metrics.length === 0 && <span className="muted">No metrics recorded.</span>}
          </div>
        </>
      )}
      <div className="meta-row">
        <span>Played<br />Imported</span>
        <span>
          Tracked {trackCounts ? `${trackCounts.song} time${trackCounts.song === 1 ? '' : 's'}` : '…'} (
          {trackCounts ? `${trackCounts.chart} time${trackCounts.chart === 1 ? '' : 's'}` : '…'} for this chart)
        </span>
        <span className="right">{formatFull(s.playTimestamp)}<br />{formatFull(s.importTimestamp)}</span>
      </div>
    </div>
  );
}

export function BarChart({ values, labels, caption = 'Weeks' }: { values: number[]; labels: string[]; caption?: string }) {
  const max = Math.max(...values, 1);
  return (
    <div>
      <div className="bar-chart">
        {values.map((v, i) => (
          <div key={i}>
            <div className="bar" style={{ height: `${(v / max) * 110}px` }} />
            <div className="bar-x">{labels[i]}</div>
          </div>
        ))}
      </div>
      <div className="muted" style={{ textAlign: 'center' }}>{caption}</div>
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
  scores: Array<{ accuracy: number; totalScore: number; maxCombo?: number; playTimestamp: number }>;
}

const SERIES_COLORS = [
  '#5df3ff', '#6eeb5e', '#ffb86b', '#ff9d9d', '#c792ea', '#fff176',
  '#80cbc4', '#f48fb1', '#a5d6a7', '#90caf9', '#ffcc80', '#ce93d8',
];

type GraphMetric = 'accuracy' | 'score' | 'combo';

interface ExtendedPoint extends GraphPoint {
  maxCombo: number;
}

export function MetricGraph({
  series,
  label,
  fixedMetric,
}: {
  series: MetricSeries[];
  label: string;
  /** Lock to one metric (separate graphs); omit for the Accuracy/Score/Combo toggle. */
  fixedMetric?: GraphMetric;
}) {
  const [metric, setMetric] = useState<GraphMetric>('accuracy');
  const active = fixedMetric ?? metric;
  const [normalized, setNormalized] = useState(false);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<{
    seriesName: string;
    color: string;
    ts: number;
    rawVal: number;
    normVal: number;
  } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState<1 | 2 | 3>(1);
  const expandDialogRef = useRef<HTMLDialogElement>(null);

  const hasComboData = useMemo(
    () => series.some((s) => s.scores.some((p) => Number.isFinite(p.maxCombo))),
    [series],
  );

  const prepared = useMemo(
    () =>
      series.map((s, i) => ({
        name: s.name,
        color: SERIES_COLORS[i % SERIES_COLORS.length],
        dashed: false,
        synthetic: false,
        // Corrupt rows never reach the SVG: one NaN token kills a whole polyline.
        points: s.scores
          .map((p): ExtendedPoint | null => {
            const base = toGraphPoint(p);
            if (!base) return null;
            return { ...base, maxCombo: typeof p.maxCombo === 'number' && Number.isFinite(p.maxCombo) ? p.maxCombo : 0 };
          })
          .filter((p): p is ExtendedPoint => p !== null)
          .sort((a, b) => a.playTimestamp - b.playTimestamp),
      })),
    [series],
  );
  // "All plays" trend line (dashed): guarantees a visible improvement line once
  // two total plays exist, even when every chart has a single dot. Toggleable.
  const withAll = useMemo(() => {
    if (prepared.length <= 1) return prepared;
    const pts = prepared
      .flatMap((s) => s.points)
      .sort((a, b) => a.playTimestamp - b.playTimestamp);
    if (pts.length < 2) return prepared;
    return [...prepared, { name: 'All plays', color: '#8fa3b8', dashed: true, synthetic: true, points: pts }];
  }, [prepared]);
  const visible = withAll.filter((s) => !hidden[s.name]);
  const real = visible.filter((s) => !s.synthetic);
  const synth = visible.filter((s) => s.synthetic);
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
  const iw = W - PL - PR;
  const ih = H - PT - PB;
  // Every dot gets its own slot in chronological order, so plays sharing a
  // timestamp sit next to each other instead of stacking: improvement stays visible.
  // Y rescales to the visible lines.
  const order = real
    .flatMap((s, si) => s.points.map((p, pi) => ({ si, pi, ts: p.playTimestamp })))
    .sort((a, b) => a.ts - b.ts || a.si - b.si || a.pi - b.pi);
  const slotOf = new Map<string, number>();
  order.forEach((d, k) => slotOf.set(`${d.si}:${d.pi}`, k));
  const nDots = order.length;
  const vals = visible.flatMap((s) => s.points.map((p) => plotVal(s.name, p)));
  const { min, max } = normalized
    ? { min: 0, max: 100 }
    : graphDomain(vals, active === 'accuracy' ? 'accuracy' : 'score');
  const span = max - min || 1;
  const x = (si: number, pi: number) => PL + (nDots > 1 ? (slotOf.get(`${si}:${pi}`) ?? 0) / (nDots - 1) * iw : iw / 2);
  // X position for trend-line vertices: chronological rank among real dots.
  const realTs = order.map((d) => d.ts);
  const rankX = (ts: number) => {
    let lo = 0;
    let hi = realTs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (realTs[mid] < ts) lo = mid + 1;
      else hi = mid;
    }
    return PL + (nDots > 1 ? (Math.min(lo, nDots - 1) / (nDots - 1)) * iw : iw / 2);
  };
  const y = (v: number) => PT + (1 - (v - min) / span) * ih;
  const flat = real
    .flatMap((s) => s.points.map((p) => ({ ts: p.playTimestamp, v: rawMetricOf(p) })))
    .sort((a, b) => a.ts - b.ts);
  const best = flat.length > 0 ? Math.max(...flat.map((p) => p.v)) : 0;
  const avg = flat.length > 0 ? flat.reduce((s, p) => s + p.v, 0) / flat.length : 0;
  const latest = flat.length > 0 ? flat[flat.length - 1].v : 0;
  const ticks = [0, 1, 2, 3].map((t) => min + (span * t) / 3);

  function renderSvg(zoomFactor: number) {
    return (
      <svg
        className="line-chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${label} (${active}${normalized ? ', normalized' : ''})`}
        style={zoomFactor > 1 ? { width: `${zoomFactor * 100}%`, minWidth: `${zoomFactor * 100}%`, height: 260 } : undefined}
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={PL - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">{fmtAxis(t)}</text>
          </g>
        ))}
        {real.map((s, si) => {
          const path = s.points.map((p, pi) => `${x(si, pi)},${y(plotVal(s.name, p))}`).join(' ');
          return (
            <g key={s.name}>
              {s.points.length > 1 && <polyline points={path} fill="none" stroke={s.color} strokeWidth={2} />}
              {s.points.map((p, pi) => {
                const rawVal = rawMetricOf(p);
                const normVal = plotVal(s.name, p);
                const isSel = selected?.seriesName === s.name && selected.ts === p.playTimestamp && selected.rawVal === rawVal;
                return (
                  <g
                    key={pi}
                    style={{ cursor: 'pointer' }}
                    onClick={() =>
                      setSelected(
                        isSel
                          ? null
                          : { seriesName: s.name, color: s.color, ts: p.playTimestamp, rawVal, normVal },
                      )
                    }
                  >
                    {isSel && (
                      <circle cx={x(si, pi)} cy={y(normVal)} r={9} fill="none" stroke={s.color} strokeWidth={2} opacity={0.65} />
                    )}
                    <circle cx={x(si, pi)} cy={y(normVal)} r={isSel ? 5.5 : 4.5} fill={s.color} stroke="var(--bg)" strokeWidth={1.2}>
                      <title>{`${s.name} · ${fmtDate(p.playTimestamp)}: ${fmtRaw(rawVal)}`}</title>
                    </circle>
                  </g>
                );
              })}
            </g>
          );
        })}
        {synth.map((s) => {
          const path = s.points.map((p) => `${rankX(p.playTimestamp)},${y(plotVal(s.name, p))}`).join(' ');
          return (
            <g key={s.name}>
              {s.points.length > 1 && (
                <polyline points={path} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray="6 4" />
              )}
            </g>
          );
        })}
        {order.length > 0 && (
          <text x={PL} y={H - 6} fontSize={11} fill="var(--muted)">{fmtDate(order[0].ts)}</text>
        )}
        {nDots > 1 && (
          <text x={W - PR} y={H - 6} textAnchor="end" fontSize={11} fill="var(--muted)">
            {fmtDate(order[nDots - 1].ts)}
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
          <button
            className="more-link"
            aria-pressed={metric === 'score'}
            onClick={() => { setMetric('score'); setSelected(null); }}
          >
            Score
          </button>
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
          Normalized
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

  const legend = withAll.length > 1 && (
    <div className="row" style={{ gap: 6, marginBottom: 8 }}>
      {withAll.map((s) => (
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
  );

  const readout = selected && (
    <div className="row" style={{ marginTop: 6, gap: 8, fontSize: 12 }}>
      <span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 99, background: selected.color }} />
      <strong>{selected.seriesName}</strong>
      <span>{fmtRaw(selected.rawVal)}{normalized ? ` (${Math.round(selected.normVal)}%)` : ''}</span>
      <span className="muted">{formatFull(selected.ts)}</span>
      <button
        className="more-link"
        aria-label="Deselect point"
        style={{ padding: '1px 6px', marginLeft: 'auto' }}
        onClick={() => setSelected(null)}
      >
        Dismiss
      </button>
    </div>
  );

  return (
    <div style={{ marginBottom: 16 }}>
      {controls}
      {legend}
      {vals.length === 0 ? (
        <p className="muted">No plays recorded yet.</p>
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
          style={{ maxWidth: 920 }}
          aria-label={label}
          onCancel={(e) => {
            e.preventDefault();
            closeExpanded();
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
          {legend}
          <div style={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: 8, padding: 8 }}>
            {renderSvg(zoom)}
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

