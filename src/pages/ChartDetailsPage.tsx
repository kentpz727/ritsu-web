import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useFullScores } from '../components/scores.tsx';
import { MetricGraph } from '../components/detail.tsx';
import { MaterialIcon } from '../components/Icon.tsx';
import { LocalRankingsCard, SummaryCard } from '../components/SummaryCards.tsx';
import { timeAgo } from '../lib/calc/dates.ts';
import { chartPath } from '../lib/chartRoute.ts';
import type { FullScore } from '../lib/db/dexie.ts';

const EMPTY_SCORES: FullScore[] = [];

export default function ChartDetailsPage() {
  const { configId, song, diff, val } = useParams();
  const [query] = useSearchParams();
  const all = useFullScores() ?? EMPTY_SCORES;
  const songTitle = song ?? query.get('song') ?? '';
  const diffName = diff ?? query.get('diff') ?? '';
  const diffVal = val ?? query.get('val') ?? '';
  const rows = useMemo(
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
  const others = useMemo(() => {
    const unique = new Map<string, { row: (typeof all)[number]; plays: number }>();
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
  // Android ChartDetailsScreen parity: rankings sort by metric desc (default Score).
  const [sortMode, setSortMode] = useState<'SCORE' | 'ACCURACY' | 'MAX_COMBO'>('SCORE');
  const sortedRows = useMemo(() => {
    const key = sortMode === 'SCORE' ? 'totalScore' : sortMode === 'ACCURACY' ? 'accuracy' : 'maxCombo';
    return [...rows]
      .sort((a, b) => b.score[key] - a.score[key])
      .map((r) => ({
        key: String(r.score.id),
        primary: `${r.score.playRank} - ${r.score.totalScore.toLocaleString()}`,
        secondary: `${r.score.accuracy.toFixed(2)}% · ${r.score.maxCombo}x`,
        trailing: timeAgo(r.score.playTimestamp),
      }));
  }, [rows, sortMode]);

  const series = useMemo(() => {
    const dn = diffName.trim();
    const dv = diffVal.trim();
    const diff = [
      dn && dn.toLowerCase() !== 'unknown' ? dn : '',
      dv && dv !== '0' && dv !== '0.0' ? dv : '',
    ].filter(Boolean).join(' ');
    const name = diff ? `${songTitle} [${diff}]` : songTitle;
    return [{ name, scores: rows.map((r) => r.score) }];
  }, [songTitle, diffName, diffVal, rows]);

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
              const dn = diffName.trim();
              const dv = diffVal.trim();
              const label = [dn && dn.toLowerCase() !== 'unknown' ? dn : '', dv].filter(Boolean).join(' ');
              return label ? <span className="pill">{label}</span> : null;
            })()}
            {rows[0] && <span className="muted">{rows[0].gameName}</span>}
            <span className="muted">{rows.length} {rows.length === 1 ? 'play' : 'plays'}</span>
          </div>
        </div>
        <LocalRankingsCard
          title="Local chart rankings"
          rows={sortedRows}
          emptyMessage="No records for this chart yet."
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
                const dn = r.score.difficultyName.trim();
                const hasDn = dn !== '' && dn.toLowerCase() !== 'unknown';
                const dv = r.score.difficultyVal.trim();
                const hasDv = dv !== '' && dv !== '0' && dv !== '0.0';
                const label = [hasDn ? `[${dn}]` : '', hasDv ? dv : ''].filter(Boolean).join(' ');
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
        <SummaryCard title="Accuracy over time" icon="auto_graph">
          <MetricGraph series={series} label="Accuracy over time" fixedMetric="accuracy" />
        </SummaryCard>
        <SummaryCard title="Score over time" icon="auto_graph">
          <MetricGraph series={series} label="Score over time" fixedMetric="score" />
        </SummaryCard>
      </section>
    </div>
  );
}
