import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useConfigMap, useFullScores } from '../components/scores.tsx';
import { GameIcon } from '../components/gameIcon.tsx';
import { BreakdownGraph, MetricGraph, type BreakdownSeries } from '../components/detail.tsx';
import { MaterialIcon } from '../components/Icon.tsx';
import { LocalRankingsCard, SummaryCard, TopChartsCard } from '../components/SummaryCards.tsx';
import { PeriodFilterBar, filterScoresByPeriod, initialDetailPeriod } from '../components/PeriodFilter.tsx';
import { chartPath } from '../lib/chartRoute.ts';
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

function formatChartLabel(f: FullScore): string {
  const diff = [
    !isSentinelDiffName(f.score.difficultyName) ? f.score.difficultyName.trim() : '',
    !isSentinelLevel(f.score.difficultyVal) ? f.score.difficultyVal.trim() : '',
  ].filter(Boolean).join(' ');
  return diff ? `${f.score.songTitle} [${diff}]` : f.score.songTitle;
}

export default function GameDetailsPage() {
  const { configId } = useParams();
  const all = useFullScores() ?? EMPTY_SCORES;
  const configMap = useConfigMap();
  const numericConfigId = Number(configId);
  const config = Number.isFinite(numericConfigId) ? configMap?.get(numericConfigId) ?? null : null;

  const [period, setPeriod] = useState(initialDetailPeriod);
  const [sortMode, setSortMode] = useState<'SCORE' | 'ACCURACY' | 'MAX_COMBO' | 'PLAYS'>('SCORE');
  const [showAllCharts, setShowAllCharts] = useState(false);

  const gameAllRows = useMemo(
    () => all.filter((f) => String(f.score.configId) === String(configId)),
    [all, configId],
  );
  const name = gameAllRows[0]?.gameName ?? config?.gameName ?? `Game ${configId}`;
  const years = useMemo(() => {
    const s = new Set(gameAllRows.map((r) => new Date(r.score.playTimestamp).getFullYear()));
    s.add(new Date().getFullYear());
    return [...s].sort((a, b) => b - a);
  }, [gameAllRows]);
  const rows = useMemo(() => filterScoresByPeriod(gameAllRows, period), [gameAllRows, period]);

  const showRank = isRankEnabled(config);
  const showAccuracy = isAccuracyEnabled(config);
  const showScore = hasSlot(config, 'scoreRect');
  const showCombo = hasSlot(config, 'comboRect');

  const chartGroups = useMemo(() => {
    const m = new Map<string, { label: string; rs: FullScore[] }>();
    for (const r of rows) {
      const key = JSON.stringify([r.score.songTitle, r.score.difficultyName, r.score.difficultyVal]);
      const cur = m.get(key) ?? { label: formatChartLabel(r), rs: [] };
      cur.rs.push(r);
      m.set(key, cur);
    }
    return [...m.entries()].map(([key, v]) => ({ key, ...v }));
  }, [rows]);

  const chartRankings = useMemo(() => {
    const entries = chartGroups.map(({ key, label, rs }) => {
      const best = rs.reduce((a, b) => {
        if (sortMode === 'ACCURACY') return b.score.accuracy > a.score.accuracy ? b : a;
        if (sortMode === 'MAX_COMBO') return b.score.maxCombo > a.score.maxCombo ? b : a;
        return b.score.totalScore > a.score.totalScore ? b : a;
      });
      return { key, label, best, plays: rs.length };
    });
    entries.sort((a, b) => {
      if (sortMode === 'ACCURACY') return b.best.score.accuracy - a.best.score.accuracy;
      if (sortMode === 'MAX_COMBO') return b.best.score.maxCombo - a.best.score.maxCombo;
      if (sortMode === 'PLAYS') return b.plays - a.plays;
      return b.best.score.totalScore - a.best.score.totalScore;
    });
    const shown = showAllCharts ? entries : entries.slice(0, 15);
    return {
      total: entries.length,
      rows: shown.map((c) => ({
        key: c.key,
        primary: c.label,
        rank: showRank && c.best.score.playRank ? c.best.score.playRank : undefined,
        badges: getAchievementLabels(config, c.best.details, true),
        secondary: [
          showScore ? c.best.score.totalScore.toLocaleString() : null,
          showAccuracy ? `${c.best.score.accuracy.toFixed(2)}%` : null,
          showCombo ? `${c.best.score.maxCombo}x` : null,
          `${c.plays} play${c.plays === 1 ? '' : 's'}`,
        ].filter(Boolean).join(' · '),
        to: chartPath(c.best.score),
      })),
    };
  }, [chartGroups, sortMode, showAllCharts, config, showRank, showScore, showAccuracy, showCombo]);

  const topCharts = useMemo(
    () =>
      [...chartGroups]
        .sort((a, b) => b.rs.length - a.rs.length)
        .map((c) => ({ key: c.key, label: c.label, plays: c.rs.length, game: name, to: chartPath(c.rs[0].score) })),
    [chartGroups, name],
  );

  // Same song with different difficulties must not share a line: top 10 charts by plays.
  const chartSplit = useMemo(() => {
    const ranked = [...chartGroups].sort((a, b) => b.rs.length - a.rs.length);
    return {
      series: ranked.slice(0, 10).map(({ label, rs }) => ({
        name: label,
        scores: rs.map((x) => ({ ...x.score, label })),
      })),
      hiddenCount: Math.max(0, ranked.length - 10),
    };
  }, [chartGroups]);

  const comboSeries = useMemo<BreakdownSeries[]>(() => {
    if (!showCombo) return [];
    const pts = rows.map((r) => {
      const total = totalNotesForScore(config, r.details);
      return {
        ts: r.score.playTimestamp,
        raw: r.score.maxCombo,
        norm: total > 0 ? (r.score.maxCombo / total) * 100 : undefined,
        label: formatChartLabel(r),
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
              label: formatChartLabel(r),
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
            return { ts: r.score.playTimestamp, raw, label: formatChartLabel(r) };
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
        </div>
        <div className="card">
          <div className="row">
            {Number.isFinite(numericConfigId) && <GameIcon configId={numericConfigId} label={name} size={56} />}
            <div>
              <h1 className="page-title" style={{ marginBottom: 2 }}>{name}</h1>
              <p className="muted" style={{ margin: 0 }}>
                {rows.length} {rows.length === 1 ? 'play' : 'plays'} · {topCharts.length} {topCharts.length === 1 ? 'chart' : 'charts'}
              </p>
            </div>
          </div>
        </div>
        <PeriodFilterBar value={period} onChange={setPeriod} years={years} />
        <TopChartsCard
          charts={topCharts}
          title="Most played charts"
          emptyMessage={period.mode === 'all' ? 'No plays recorded yet.' : 'No charts matching date filters.'}
        />
        <LocalRankingsCard
          title="Local game rankings"
          rows={chartRankings.rows}
          emptyMessage={period.mode === 'all' ? 'No plays recorded yet.' : 'No charts matching date filters.'}
          controls={
            <>
              {(['SCORE', 'ACCURACY', 'MAX_COMBO', 'PLAYS'] as const).map((m) => (
                <button
                  key={m}
                  className="more-link"
                  aria-pressed={sortMode === m}
                  onClick={() => setSortMode(m)}
                >
                  {m === 'SCORE' ? 'Score' : m === 'ACCURACY' ? 'Accuracy' : m === 'MAX_COMBO' ? 'Combo' : 'Plays'}
                </button>
              ))}
              {chartRankings.total > 15 && (
                <button
                  className="more-link"
                  aria-pressed={showAllCharts}
                  style={{ marginLeft: 'auto' }}
                  onClick={() => setShowAllCharts(!showAllCharts)}
                >
                  {showAllCharts ? 'Show less' : `See all (${chartRankings.total})`}
                </button>
              )}
            </>
          }
        />
      </section>
      <div className="divider" />
      <section>
        {showScore && (
          <SummaryCard title="Score over time" icon="auto_graph">
            <MetricGraph series={chartSplit.series} label="Score over time" fixedMetric="score" />
            {chartSplit.hiddenCount > 0 && (
              <p className="muted" style={{ marginTop: 8, marginBottom: 0 }}>
                +{chartSplit.hiddenCount} more charts — top 10 by plays shown.
              </p>
            )}
          </SummaryCard>
        )}
        {showAccuracy && (
          <SummaryCard title="Accuracy over time" icon="auto_graph">
            <MetricGraph series={chartSplit.series} label="Accuracy over time" fixedMetric="accuracy" />
          </SummaryCard>
        )}
        {comboSeries.length > 0 && (
          <SummaryCard title="Max Combo Trend" icon="auto_graph">
            <BreakdownGraph series={comboSeries} label="Max Combo Trend" unit="x" />
          </SummaryCard>
        )}
        {judgmentSeries.length > 0 && (
          <SummaryCard title="Judgement Breakdown" icon="auto_graph">
            <BreakdownGraph series={judgmentSeries} label="Judgement Breakdown" />
          </SummaryCard>
        )}
        {metricSeries.length > 0 && (
          <SummaryCard title="Metric Breakdown" icon="auto_graph">
            <BreakdownGraph series={metricSeries} label="Metric Breakdown" decimals={1} allowNormalize={false} />
          </SummaryCard>
        )}
      </section>
    </div>
  );
}
