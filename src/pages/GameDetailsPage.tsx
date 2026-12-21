import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useFullScores } from '../components/scores.tsx';
import { GameIcon } from '../components/gameIcon.tsx';
import { MetricGraph } from '../components/detail.tsx';
import { MaterialIcon } from '../components/Icon.tsx';
import { LocalRankingsCard, SummaryCard, TopChartsCard } from '../components/SummaryCards.tsx';
import { chartPath } from '../lib/chartRoute.ts';
import type { FullScore } from '../lib/db/dexie.ts';

const EMPTY_SCORES: FullScore[] = [];

export default function GameDetailsPage() {
  const { configId } = useParams();
  const all = useFullScores() ?? EMPTY_SCORES;
  const rows = useMemo(() => all.filter((f) => String(f.score.configId) === String(configId)), [all, configId]);
  const name = rows[0]?.gameName ?? `Game ${configId}`;
  const numericConfigId = Number(configId);

  // Android GameDetailsScreen parity (default Score mode): one best record per
  // chart, sorted by score desc — not raw plays sorted by accuracy.
  const chartBest = useMemo(() => {
    const m = new Map<string, { label: string; rs: typeof rows }>();
    for (const r of rows) {
      const key = JSON.stringify([r.score.songTitle, r.score.difficultyName, r.score.difficultyVal]);
      const dn = r.score.difficultyName.trim();
      const diff = [dn && dn.toLowerCase() !== 'unknown' ? dn : '', r.score.difficultyVal.trim()].filter(Boolean).join(' ');
      const label = diff ? `${r.score.songTitle} [${diff}]` : r.score.songTitle;
      const cur = m.get(key) ?? { label, rs: [] as typeof rows };
      cur.rs.push(r);
      m.set(key, cur);
    }
    return [...m.entries()]
      .map(([key, { label, rs }]) => ({
        key,
        chart: label,
        best: rs.reduce((a, b) => (b.score.totalScore > a.score.totalScore ? b : a)),
        plays: rs.length,
      }))
      .sort((a, b) => b.best.score.totalScore - a.best.score.totalScore)
      .slice(0, 20)
      .map((c) => ({
        key: c.key,
        primary: c.chart,
        secondary: `${c.best.score.playRank} - ${c.best.score.totalScore.toLocaleString()} · ${c.best.score.accuracy.toFixed(2)}% · ${c.plays} play${c.plays === 1 ? '' : 's'}`,
        to: chartPath(c.best.score),
      }));
  }, [rows]);

  const topCharts = useMemo(() => {
    const m = new Map<string, { plays: number; label: string; to: string }>();
    for (const r of rows) {
      const key = JSON.stringify([r.score.songTitle, r.score.difficultyName, r.score.difficultyVal]);
      const dn = r.score.difficultyName.trim();
      const diff = [dn && dn.toLowerCase() !== 'unknown' ? dn : '', r.score.difficultyVal.trim()].filter(Boolean).join(' ');
      const label = diff ? `${r.score.songTitle} [${diff}]` : r.score.songTitle;
      const cur = m.get(key) ?? { plays: 0, label, to: chartPath(r.score) };
      cur.plays++;
      m.set(key, cur);
    }
    return [...m.entries()]
      .sort((a, b) => b[1].plays - a[1].plays)
      .map(([key, v]) => ({ key, label: v.label, plays: v.plays, game: name, to: v.to }));
  }, [rows, name]);

  // Same song with different difficulties must not share a line: one connected
  // series per chart (top 10 by plays).
  const chartSplit = useMemo(() => {
    const groups = new Map<string, { label: string; rs: typeof rows }>();
    for (const r of rows) {
      const key = JSON.stringify([r.score.songTitle, r.score.difficultyName, r.score.difficultyVal]);
      const dn = r.score.difficultyName.trim();
      const diff = [dn && dn.toLowerCase() !== 'unknown' ? dn : '', r.score.difficultyVal.trim()].filter(Boolean).join(' ');
      const label = diff ? `${r.score.songTitle} [${diff}]` : r.score.songTitle;
      const cur = groups.get(key) ?? { label, rs: [] as typeof rows };
      cur.rs.push(r);
      groups.set(key, cur);
    }
    const ranked = [...groups.values()].sort((a, b) => b.rs.length - a.rs.length);
    return {
      series: ranked.slice(0, 10).map(({ label, rs }) => ({ name: label, scores: rs.map((x) => x.score) })),
      hiddenCount: Math.max(0, ranked.length - 10),
    };
  }, [rows]);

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
        <TopChartsCard charts={topCharts} title="Most played charts" emptyMessage="No plays recorded yet." />
      </section>
      <div className="divider" />
      <section>
        <SummaryCard title="Local performance" icon="auto_graph">
          <MetricGraph series={chartSplit.series} label="Performance over time" />
          {chartSplit.hiddenCount > 0 && (
            <p className="muted" style={{ marginTop: 8, marginBottom: 0 }}>
              +{chartSplit.hiddenCount} more charts — top 10 by plays shown.
            </p>
          )}
        </SummaryCard>
        <LocalRankingsCard title="Local game rankings" rows={chartBest} emptyMessage="No plays recorded yet." />
      </section>
    </div>
  );
}
