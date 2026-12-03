import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useFullScores } from '../components/scores.tsx';
import { MetricGraph } from '../components/detail.tsx';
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
  const others = useMemo(
    () => {
      const unique = new Map<string, (typeof all)[number]>();
      for (const f of all) {
        const s = f.score;
        if (String(s.configId) !== configId || s.songTitle !== songTitle) continue;
        if (s.difficultyName === diffName && s.difficultyVal === diffVal) continue;
        unique.set(chartPath(s), f);
      }
      return [...unique.entries()];
    },
    [all, configId, songTitle, diffName, diffVal],
  );
  // Android ChartDetailsScreen parity: rankings sort by metric desc (default Score).
  const [sortMode, setSortMode] = useState<'SCORE' | 'ACCURACY' | 'MAX_COMBO'>('SCORE');
  const sortedRows = useMemo(() => {
    const key = sortMode === 'SCORE' ? 'totalScore' : sortMode === 'ACCURACY' ? 'accuracy' : 'maxCombo';
    return [...rows].sort((a, b) => b.score[key] - a.score[key]);
  }, [rows, sortMode]);

  return (
    <div style={{ maxWidth: 640 }}>
      <Link to="/">Back to scores</Link>
      <h1 className="page-title">Chart Details</h1>
      <h2>{songTitle} [{diffName}]</h2>
      {rows[0] && <p className="muted">{rows[0].gameName}</p>}
      <h3>Graphs</h3>
      <MetricGraph
        series={[{ name: `${songTitle} [${diffName} ${diffVal}]`, scores: rows.map((r) => r.score) }]}
        label="Accuracy over time"
        fixedMetric="accuracy"
      />
      <MetricGraph
        series={[{ name: `${songTitle} [${diffName} ${diffVal}]`, scores: rows.map((r) => r.score) }]}
        label="Score over time"
        fixedMetric="score"
      />
      <h3>Local chart rankings</h3>
      <div className="row" style={{ marginBottom: 8 }}>
        {(['SCORE', 'ACCURACY', 'MAX_COMBO'] as const).map((m) => (
          <button
            key={m}
            className="more-link"
            style={sortMode === m ? { borderColor: '#5df3ff', color: '#5df3ff' } : undefined}
            onClick={() => setSortMode(m)}
          >
            {m === 'SCORE' ? 'Score' : m === 'ACCURACY' ? 'Accuracy' : 'Combo'}
          </button>
        ))}
      </div>
      {sortedRows.map((r, i) => (
        <div className="board-row" key={r.score.id}>
          <strong>#{i + 1}</strong>
          <span className="mini">
            {r.score.playRank} - {r.score.totalScore.toLocaleString()} · {r.score.accuracy.toFixed(2)}% · {r.score.maxCombo}x
          </span>
          <span className="mini-sub" style={{ marginLeft: 'auto' }}>{timeAgo(r.score.playTimestamp)}</span>
        </div>
      ))}
      {rows.length === 0 && <p className="muted">No records for this chart yet.</p>}
      {others.length > 0 && <h3>Other difficulties</h3>}
      {others.map(([path, r]) => (
        <div key={path}><Link to={path}>
          [{r.score.difficultyName}] - {r.score.difficultyVal}*
        </Link></div>
      ))}
    </div>
  );
}
