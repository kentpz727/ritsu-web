import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useConfigMap, useFullScores } from '../components/scores.tsx';
import { BreakdownGraph, MetricGraph, ScoreDetailDialog, type BreakdownSeries } from '../components/detail.tsx';
import { MaterialIcon } from '../components/Icon.tsx';
import { LocalRankingsCard, SummaryCard } from '../components/SummaryCards.tsx';
import { PeriodFilterBar, filterScoresByPeriod, initialDetailPeriod } from '../components/PeriodFilter.tsx';
import { chartPath } from '../lib/chartRoute.ts';
import { timeAgo } from '../lib/calc/dates.ts';
import {
  getAchievementLabels,
  hasSlot,
  isAccuracyEnabled,
  isRankEnabled,
  isSentinelDiffName,
  isSentinelLevel,
  totalNotesForScore,
} from '../lib/config/types.ts';
import type { FullScore } from '../lib/db/dexie.ts';

const EMPTY_SCORES: FullScore[] = [];

export default function ChartDetailsPage() {
  const { configId = '' } = useParams();
  const [sp] = useSearchParams();
  const songTitle = sp.get('song') ?? '';
  const diffName = sp.get('diff') ?? '';
  const diffVal = sp.get('val') ?? '';
  const all = useFullScores() ?? EMPTY_SCORES;
  const configMap = useConfigMap();
  const numericConfigId = Number(configId);
  const config = Number.isFinite(numericConfigId) ? configMap?.get(numericConfigId) ?? null : null;

  const [period, setPeriod] = useState(initialDetailPeriod);
  const [sortMode, setSortMode] = useState<'SCORE' | 'ACCURACY' | 'MAX_COMBO'>('SCORE');
  const [viewingId, setViewingId] = useState<number | null>(null);

  const chartAllRows = useMemo(
    () =>
      all.filter(
        (f) =>
          String(f.score.configId) === String(configId) &&
          f.score.songTitle === songTitle &&
          f.score.difficultyName === diffName &&
          f.score.difficultyVal === diffVal,
      ),
    [all, configId, songTitle, diffName, diffVal],
  );
  const years = useMemo(() => {
    const s = new Set(chartAllRows.map((r) => new Date(r.score.playTimestamp).getFullYear()));
    s.add(new Date().getFullYear());
    return [...s].sort((a, b) => b - a);
  }, [chartAllRows]);
  const rows = useMemo(() => filterScoresByPeriod(chartAllRows, period), [chartAllRows, period]);

  const showRank = isRankEnabled(config);
  const showAccuracy = isAccuracyEnabled(config);
  const showScore = hasSlot(config, 'scoreRect');
  const showCombo = hasSlot(config, 'comboRect');

  const others = useMemo(() => {
    const unique = new Map<string, { row: FullScore; plays: number }>();
    for (const f of all) {
      const s = f.score;
      if (String(s.configId) !== configId || s.songTitle !== songTitle) continue;
      if (s.difficultyName === diffName && s.difficultyVal === diffVal) continue;
      const p = chartPath(s);
      const cur = unique.get(p) ?? { row: f, plays: 0 };
      cur.plays++;
      unique.set(p, cur);
    }
    return [...unique.entries()].sort((a, b) => a[1].row.score.difficultySortValue - b[1].row.score.difficultySortValue);
  }, [all, configId, songTitle, diffName, diffVal]);

  const viewingItem = useMemo(
    () => (viewingId != null ? all.find((r) => r.score.id === viewingId) ?? null : null),
    [all, viewingId],
  );
  const songPlayCount = useMemo(
    () => all.filter((f) => String(f.score.configId) === String(configId) && f.score.songTitle === songTitle).length,
    [all, configId, songTitle],
  );

  const sortedRows = useMemo(() => {
    const sortKey = sortMode === 'SCORE' ? 'totalScore' : sortMode === 'ACCURACY' ? 'accuracy' : 'maxCombo';
    return [...rows]
      .sort((a, b) => b.score[sortKey] - a.score[sortKey])
      .map((r) => ({
        key: String(r.score.id),
        rank: showRank && r.score.playRank ? r.score.playRank : undefined,
        badges: getAchievementLabels(config, r.details, true),
        primary: showScore ? r.score.totalScore.toLocaleString() : showAccuracy ? `${r.score.accuracy.toFixed(2)}%` : `${r.score.maxCombo}x`,
        secondary: [
          showScore && showAccuracy ? `${r.score.accuracy.toFixed(2)}%` : null,
          showCombo ? `${r.score.maxCombo}x` : null,
        ].filter(Boolean).join(' · '),
        trailing: timeAgo(r.score.playTimestamp),
        onClick: r.score.id != null ? () => setViewingId(r.score.id!) : undefined,
      }));
  }, [rows, sortMode, config, showRank, showScore, showAccuracy, showCombo]);

  const chartLabel = useMemo(() => {
    const diff = [
      !isSentinelDiffName(diffName) ? diffName.trim() : '',
      !isSentinelLevel(diffVal) ? diffVal.trim() : '',
    ].filter(Boolean).join(' ');
    return diff ? `${songTitle} [${diff}]` : songTitle;
  }, [songTitle, diffName, diffVal]);

  const series = useMemo(
    () => [{ name: chartLabel, scores: rows.map((r) => r.score) }],
    [chartLabel, rows],
  );

  const comboSeries = useMemo<BreakdownSeries[]>(() => {
    if (!showCombo) return [];
    const pts = rows.map((r) => {
      const total = totalNotesForScore(config, r.details);
      return {
        ts: r.score.playTimestamp,
        raw: r.score.maxCombo,
        norm: total > 0 ? (r.score.maxCombo / total) * 100 : undefined,
        scoreId: r.score.id,
      };
    });
    return pts.length > 0 ? [{ name: 'Max Combo', points: pts }] : [];
  }, [rows, config, showCombo]);

  const judgmentSeries = useMemo<BreakdownSeries[]>(() => {
    const fields = (config?.judgments ?? []).filter((f) => f.type !== 'boolean' && f.type !== 'text');
    if (fields.length === 0) return [];
    return fields
      .map((f) => ({
        name: f.label,
        points: rows
          .map((r) => {
            const d = r.details.find((x) => x.key === f.key);
            const raw = d ? Number(d.value) : 0;
            if (!Number.isFinite(raw)) return null;
            const total = totalNotesForScore(config, r.details);
            return {
              ts: r.score.playTimestamp,
              raw,
              norm: total > 0 ? (raw / total) * 100 : undefined,
              scoreId: r.score.id,
            };
          })
          .filter((p): p is NonNullable<typeof p> => p !== null),
      }))
      .filter((s) => s.points.length > 0);
  }, [rows, config]);

  const metricSeries = useMemo<BreakdownSeries[]>(() => {
    const fields = (config?.metrics ?? []).filter((f) => f.type !== 'boolean' && f.type !== 'text');
    if (fields.length === 0) return [];
    return fields
      .map((f) => ({
        name: f.label,
        points: rows
          .map((r) => {
            const d = r.details.find((x) => x.key === f.key);
            if (!d) return null;
            const raw = Number(d.value);
            if (!Number.isFinite(raw)) return null;
            return { ts: r.score.playTimestamp, raw, scoreId: r.score.id };
          })
          .filter((p): p is NonNullable<typeof p> => p !== null),
      }))
      .filter((s) => s.points.length > 0);
  }, [rows, config]);

  return (
    <div className="split">
      <section>
        <div className="row" style={{ marginBottom: 12 }}>
          <Link className="btn" to="/">
            <MaterialIcon name="arrow_back" size={16} />
            <span>Back to scores</span>
          </Link>
          {configId && (
            <Link className="btn" to={`/game/${configId}`}>
              <MaterialIcon name="games" size={16} />
              <span>Game details</span>
            </Link>
          )}
        </div>
        <div className="card">
          <h1 className="page-title" style={{ marginBottom: 4 }}>{songTitle}</h1>
          <div className="row">
            {(() => {
              const label = [
                !isSentinelDiffName(diffName) ? diffName.trim() : '',
                !isSentinelLevel(diffVal) ? diffVal.trim() : '',
              ].filter(Boolean).join(' ');
              return label ? <span className="pill">{label}</span> : null;
            })()}
            {chartAllRows[0] && <span className="muted">{chartAllRows[0].gameName}</span>}
            <span className="muted">{rows.length} {rows.length === 1 ? 'play' : 'plays'}</span>
          </div>
        </div>
        <PeriodFilterBar value={period} onChange={setPeriod} years={years} />
        <LocalRankingsCard
          title="Chart leaderboard"
          rows={sortedRows}
          emptyMessage={period.mode === 'all' ? 'No records for this chart yet.' : 'No scores matching date filters.'}
          controls={(['SCORE', 'ACCURACY', 'MAX_COMBO'] as const).map((m) => (
            <button
              key={m}
              className="more-link"
              aria-pressed={sortMode === m}
              onClick={() => setSortMode(m)}
            >
              {m === 'SCORE' ? 'Score' : m === 'ACCURACY' ? 'Accuracy' : 'Combo'}
            </button>
          ))}
        />
        {others.length > 0 && (
          <SummaryCard title="Other difficulties" icon="library_music">
            <div className="row">
              {others.map(([path, { row: r, plays }]) => {
                const hasDn = !isSentinelDiffName(r.score.difficultyName);
                const hasDv = !isSentinelLevel(r.score.difficultyVal);
                const label = [
                  hasDn ? `[${r.score.difficultyName.trim()}]` : '',
                  hasDv ? r.score.difficultyVal.trim() : '',
                ].filter(Boolean).join(' ');
                return (
                  <Link className="btn" key={path} to={path}>
                    {label || 'Other chart'} <span className="muted">({plays})</span>
                  </Link>
                );
              })}
            </div>
          </SummaryCard>
        )}
      </section>
      <div className="divider" />
      <section>
        {showScore && (
          <SummaryCard title="Score over time" icon="auto_graph">
            <MetricGraph series={series} label="Score over time" fixedMetric="score" showTrendLine onOpenScore={setViewingId} />
          </SummaryCard>
        )}
        {showAccuracy && (
          <SummaryCard title="Accuracy over time" icon="auto_graph">
            <MetricGraph series={series} label="Accuracy over time" fixedMetric="accuracy" showTrendLine onOpenScore={setViewingId} />
          </SummaryCard>
        )}
        {comboSeries.length > 0 && (
          <SummaryCard title="Max Combo over time" icon="auto_graph">
            <BreakdownGraph series={comboSeries} label="Max Combo over time" unit="x" showTrendLine onOpenScore={setViewingId} />
          </SummaryCard>
        )}
        {judgmentSeries.length > 0 && (
          <SummaryCard title="Judgement Breakdown" icon="auto_graph">
            <BreakdownGraph series={judgmentSeries} label="Judgement Breakdown" showTrendLine="dialog" onOpenScore={setViewingId} />
          </SummaryCard>
        )}
        {metricSeries.length > 0 && (
          <SummaryCard title="Metric Breakdown" icon="auto_graph">
            <BreakdownGraph series={metricSeries} label="Metric Breakdown" decimals={1} allowNormalize={false} showTrendLine="dialog" onOpenScore={setViewingId} />
          </SummaryCard>
        )}
      </section>
      {viewingItem && (
        <ScoreDetailDialog
          item={viewingItem}
          config={config}
          trackCounts={{ chart: chartAllRows.length, song: songPlayCount }}
          chartScores={chartAllRows}
          onSelectScore={setViewingId}
          onDeleted={() => setViewingId(null)}
          onClose={() => setViewingId(null)}
        />
      )}
    </div>
  );
}
