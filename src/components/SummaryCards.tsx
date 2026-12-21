import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { MaterialIcon, type MaterialIconName } from './Icon.tsx';
import { GameIcon } from './gameIcon.tsx';
import { BarChart } from './detail.tsx';
import { OopsieState } from './OopsieState.tsx';
import { chartPath } from '../lib/chartRoute.ts';
import {
  getAchievementLabels,
  hasSlot,
  isAccuracyEnabled,
  isRankEnabled,
  isSentinelDiffName,
  isSentinelLevel,
  type GameConfigData,
} from '../lib/config/types.ts';
import type { FullScore } from '../lib/db/dexie.ts';

interface SummaryCardProps {
  title: string;
  icon: MaterialIconName;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}

/**
 * Shared Material-style summary card shell used across Data, GameDetails, and
 * ChartDetails screens.
 */
export function SummaryCard({ title, icon, subtitle, action, children }: SummaryCardProps) {
  return (
    <section className="card summary-card">
      <div className="row summary-card-head">
        <span className="summary-card-title">
          <MaterialIcon name={icon} />
          <h2>{title}</h2>
          {subtitle ? <span className="muted">{subtitle}</span> : null}
        </span>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ActivityCard({
  values,
  labels,
  caption,
  playCount,
  clamped,
}: {
  values: number[];
  labels: string[];
  caption: string;
  playCount: number;
  clamped?: boolean;
}) {
  return (
    <SummaryCard
      title="Activity"
      icon="assessment"
      subtitle={playCount > 0 ? `${playCount} ${playCount === 1 ? 'play' : 'plays'}` : undefined}
    >
      <BarChart values={values} labels={labels} caption={caption} />
      {clamped && <p className="muted" style={{ marginTop: 8, marginBottom: 0 }}>Showing the first 370 days.</p>}
    </SummaryCard>
  );
}

export interface TopGameEntry {
  name: string;
  configId: number;
  plays: number;
  achievements?: Record<string, number>;
}

export function TopGamesCard({ games, limit = 5 }: { games: TopGameEntry[]; limit?: number }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? games : games.slice(0, limit);
  const remaining = Math.max(0, games.length - limit);
  return (
    <SummaryCard
      title="Top games"
      icon="games"
      subtitle={games.length > 0 ? `${games.length}` : undefined}
    >
      {shown.map((g, i) => (
        <Link className="board-row board-row-link" key={`${g.configId}-${g.name}`} to={`/game/${g.configId}`}>
          <strong style={{ minWidth: 24, textAlign: 'right' }}>#{i + 1}</strong>
          <GameIcon configId={g.configId} label={g.name} size={44} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <div className="mini">{g.name}</div>
            {g.achievements && Object.keys(g.achievements).length > 0 && (
              <div className="row" style={{ gap: 4, marginTop: 2, flexWrap: 'wrap' }}>
                {Object.entries(g.achievements).map(([k, v]) => (
                  <span key={k} className="ach-pill">
                    {v} {k}
                  </span>
                ))}
              </div>
            )}
          </span>
          <span className="mini-sub" style={{ whiteSpace: 'nowrap' }}>
            {g.plays} {g.plays === 1 ? 'play' : 'plays'}
          </span>
        </Link>
      ))}
      {games.length === 0 && <OopsieState compact message="No plays in this period." />}
      {remaining > 0 && (
        <div className="row" style={{ justifyContent: 'center', marginTop: 8 }}>
          <button
            type="button"
            className="more-link"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show less' : `${remaining} More`}
          </button>
        </div>
      )}
    </SummaryCard>
  );
}

export interface TopChartEntry {
  key: string;
  label: string;
  title?: string;
  diffPill?: string;
  diffVal?: string;
  plays: number;
  game: string;
  configId?: number;
  to: string;
}

export function TopChartsCard({
  charts,
  title = 'Top charts',
  limit = 5,
  emptyMessage = 'No charts in this period.',
}: {
  charts: TopChartEntry[];
  title?: string;
  limit?: number;
  emptyMessage?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? charts : charts.slice(0, limit);
  const remaining = Math.max(0, charts.length - limit);
  return (
    <SummaryCard
      title={title}
      icon="library_music"
      subtitle={charts.length > 0 ? `${charts.length}` : undefined}
    >
      {shown.map((c, i) => (
        <Link className="board-row board-row-link" key={c.key} to={c.to}>
          <strong style={{ minWidth: 24, textAlign: 'right' }}>#{i + 1}</strong>
          {c.configId != null && <GameIcon configId={c.configId} label={c.game} size={40} />}
          <span style={{ flex: 1, minWidth: 0 }}>
            <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="mini">{c.title ?? c.label}</span>
              {c.diffPill && (
                <span className="pill" style={{ fontSize: 10, padding: '1px 6px' }}>{c.diffPill}</span>
              )}
            </div>
            <div className="mini-sub">
              {[c.diffVal, `${c.plays} ${c.plays === 1 ? 'play' : 'plays'}`, c.game].filter(Boolean).join(' · ')}
            </div>
          </span>
        </Link>
      ))}
      {charts.length === 0 && <OopsieState compact message={emptyMessage} />}
      {remaining > 0 && (
        <div className="row" style={{ justifyContent: 'center', marginTop: 8 }}>
          <button
            type="button"
            className="more-link"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show less' : `${remaining} More`}
          </button>
        </div>
      )}
    </SummaryCard>
  );
}

function interleaveByGame(scores: FullScore[]): FullScore[] {
  const byGame = new Map<number, FullScore[]>();
  for (const f of scores) {
    const id = f.score.configId;
    const list = byGame.get(id);
    if (list) list.push(f);
    else byGame.set(id, [f]);
  }
  const queues = [...byGame.values()];
  if (queues.length <= 1) return scores;
  const out: FullScore[] = [];
  for (let round = 0; ; round++) {
    let added = false;
    for (const q of queues) {
      if (round < q.length) {
        out.push(q[round]);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}

export function TopScoresCard({
  scores,
  configMap,
  limit = 5,
  sortMode = 'ACCURACY',
  onSortChange,
  onScoreClick,
}: {
  scores: FullScore[];
  configMap?: Map<number, GameConfigData>;
  limit?: number;
  sortMode?: 'ACCURACY' | 'COMBO';
  onSortChange?: (mode: 'ACCURACY' | 'COMBO') => void;
  onScoreClick?: (item: FullScore) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [gameFilter, setGameFilter] = useState<string>('ALL');

  const gameOptions = [...new Set(scores.map((f) => f.gameName))].sort();
  const activeGame = gameFilter !== 'ALL' && gameOptions.includes(gameFilter) ? gameFilter : 'ALL';
  const filteredScores = activeGame === 'ALL'
    ? interleaveByGame(scores)
    : scores.filter((f) => f.gameName === activeGame);
  const shown = expanded ? filteredScores : filteredScores.slice(0, limit);
  const remaining = Math.max(0, filteredScores.length - limit);

  const selectStyle = { minHeight: 30, height: 30, fontSize: 12, padding: '2px 8px', width: 'auto', maxWidth: 140 };
  const headerAction = (onSortChange || gameOptions.length > 1) ? (
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {onSortChange && (
        <select
          className="input"
          aria-label="Sort top scores"
          style={selectStyle}
          value={sortMode}
          onChange={(e) => onSortChange(e.target.value as 'ACCURACY' | 'COMBO')}
        >
          <option value="ACCURACY">Accuracy</option>
          <option value="COMBO">Max Combo</option>
        </select>
      )}
      {gameOptions.length > 1 && (
        <select
          className="input"
          aria-label="Filter top scores by game"
          style={selectStyle}
          value={activeGame}
          onChange={(e) => {
            setGameFilter(e.target.value);
            setExpanded(false);
          }}
        >
          <option value="ALL">All</option>
          {gameOptions.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      )}
    </div>
  ) : undefined;

  return (
    <SummaryCard title="Top scores" icon="emoji_events" action={headerAction}>
      {shown.map((f, i) => {
        const cfg = configMap?.get(f.score.configId);
        const showRank = isRankEnabled(cfg);
        const showAccuracy = isAccuracyEnabled(cfg);
        const showDiffName = hasSlot(cfg, 'difficultyNameRect');
        const showLevel = hasSlot(cfg, 'difficultyValRect');
        const hasDiffName = showDiffName && !isSentinelDiffName(f.score.difficultyName);
        const diffName = f.score.difficultyName.trim();
        const hasDiffVal = showLevel && !isSentinelLevel(f.score.difficultyVal);
        const diffVal = f.score.difficultyVal.trim();
        const diffPill = hasDiffName ? diffName : hasDiffVal ? diffVal : undefined;
        const rankText = showRank && f.score.playRank ? f.score.playRank : undefined;
        const achs = getAchievementLabels(cfg, f.details, true);
        const hasBadges = Boolean(diffPill || rankText || achs.length > 0);
        const metricLine = [
          hasDiffName && hasDiffVal ? diffVal : null,
          sortMode === 'COMBO' ? `${f.score.maxCombo}x Max Combo` : null,
          showAccuracy ? `${f.score.accuracy.toFixed(2)}% Accuracy` : null,
        ].filter(Boolean).join(' - ');
        const inner = (
          <>
            <strong style={{ minWidth: 24, textAlign: 'right' }}>#{i + 1}</strong>
            <GameIcon configId={f.score.configId} label={f.gameName} size={44} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <div className="mini" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {f.score.songTitle}
              </div>
              {hasBadges && (
                <div className="row" style={{ gap: 5, alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
                  {diffPill && (
                    <span className="pill" style={{ fontSize: 10, padding: '1px 6px' }}>{diffPill}</span>
                  )}
                  {rankText && <span className="rank-pill">{rankText}</span>}
                  {achs.map((a) => (
                    <span key={a} className="ach-pill">{a}</span>
                  ))}
                </div>
              )}
              {metricLine && <div className="mini-sub" style={{ marginTop: 2 }}>{metricLine}</div>}
              <div className="mini-sub">{f.gameName}</div>
            </span>
          </>
        );
        if (onScoreClick) {
          return (
            <button
              type="button"
              key={f.score.id}
              className="board-row board-row-link"
              style={{ width: '100%', textAlign: 'left', background: 'none', borderLeft: 0, borderRight: 0, borderTop: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }}
              onClick={() => onScoreClick(f)}
            >
              {inner}
            </button>
          );
        }
        return (
          <Link className="board-row board-row-link" key={f.score.id} to={chartPath(f.score)}>
            {inner}
          </Link>
        );
      })}
      {filteredScores.length === 0 && <OopsieState compact message="No scores in this period." />}
      {remaining > 0 && (
        <button
          type="button"
          className="btn"
          style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : `${remaining} More`}
        </button>
      )}
    </SummaryCard>
  );
}

export interface LocalRankingRow {
  key: string;
  primary: string;
  secondary: string;
  rank?: string;
  badges?: string[];
  trailing?: string;
  to?: string;
  onClick?: () => void;
}

export function LocalRankingsCard({
  title,
  rows,
  controls,
  emptyMessage = 'No records yet.',
}: {
  title: string;
  rows: LocalRankingRow[];
  controls?: ReactNode;
  emptyMessage?: string;
}) {
  return (
    <SummaryCard title={title} icon="emoji_events" subtitle={rows.length > 0 ? `${rows.length}` : undefined}>
      {controls ? <div className="row" style={{ marginBottom: 8 }}>{controls}</div> : null}
      {rows.map((r, i) => {
        const inner = (
          <>
            <strong style={{ minWidth: 24, textAlign: 'right' }}>#{i + 1}</strong>
            {r.rank ? <span className="rank-pill">{r.rank}</span> : null}
            <span style={{ flex: 1, minWidth: 0 }}>
              <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="mini">{r.primary}</span>
                {r.badges?.map((b) => (
                  <span key={b} className="ach-pill">{b}</span>
                ))}
              </div>
              <div className="mini-sub">{r.secondary}</div>
            </span>
            {r.trailing ? <span className="mini-sub" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{r.trailing}</span> : null}
          </>
        );
        if (r.to) {
          return (
            <Link className="board-row board-row-link" key={r.key} to={r.to}>
              {inner}
            </Link>
          );
        }
        if (r.onClick) {
          return (
            <button
              className="board-row board-row-link"
              key={r.key}
              style={{ width: '100%', textAlign: 'left', background: 'none', border: 0, cursor: 'pointer', color: 'inherit', font: 'inherit' }}
              onClick={r.onClick}
            >
              {inner}
            </button>
          );
        }
        return (
          <div className="board-row" key={r.key}>
            {inner}
          </div>
        );
      })}
      {rows.length === 0 && <OopsieState compact message={emptyMessage} />}
    </SummaryCard>
  );
}
