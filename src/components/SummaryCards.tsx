import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { MaterialIcon, type MaterialIconName } from './Icon.tsx';
import { GameIcon } from './gameIcon.tsx';
import { BarChart } from './detail.tsx';
import { OopsieState } from './OopsieState.tsx';
import { chartPath } from '../lib/chartRoute.ts';
import { hasSlot, isAccuracyEnabled, isRankEnabled, type GameConfigData } from '../lib/config/types.ts';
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
}

export function TopGamesCard({ games, limit = 5 }: { games: TopGameEntry[]; limit?: number }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? games : games.slice(0, limit);
  return (
    <SummaryCard
      title="Top games"
      icon="games"
      subtitle={games.length > 0 ? `${games.length}` : undefined}
      action={
        games.length > limit ? (
          <button className="more-link" aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show less' : `See all (${games.length})`}
          </button>
        ) : undefined
      }
    >
      {shown.map((g, i) => (
        <Link className="board-row board-row-link" key={g.name} to={`/game/${g.configId}`}>
          <GameIcon configId={g.configId} label={g.name} size={52} />
          <span>
            <div className="mini">{i + 1}. {g.name}</div>
            <div className="mini-sub">{g.plays} {g.plays === 1 ? 'play' : 'plays'}</div>
          </span>
        </Link>
      ))}
      {games.length === 0 && <OopsieState compact message="No plays in this period." />}
    </SummaryCard>
  );
}

export interface TopChartEntry {
  key: string;
  label: string;
  plays: number;
  game: string;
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
  return (
    <SummaryCard
      title={title}
      icon="library_music"
      subtitle={charts.length > 0 ? `${charts.length}` : undefined}
      action={
        charts.length > limit ? (
          <button className="more-link" aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show less' : `See all (${charts.length})`}
          </button>
        ) : undefined
      }
    >
      {shown.map((c, i) => (
        <Link className="board-row board-row-link" key={c.key} to={c.to}>
          <strong>#{i + 1}</strong>
          <span>
            <div className="mini">{c.label}</div>
            <div className="mini-sub">
              {c.plays} {c.plays === 1 ? 'play' : 'plays'} · {c.game}
            </div>
          </span>
        </Link>
      ))}
      {charts.length === 0 && <OopsieState compact message={emptyMessage} />}
    </SummaryCard>
  );
}

export function TopScoresCard({
  scores,
  configMap,
  limit = 5,
  sortMode = 'ACCURACY',
  onSortChange,
}: {
  scores: FullScore[];
  configMap?: Map<number, GameConfigData>;
  limit?: number;
  sortMode?: 'ACCURACY' | 'COMBO';
  onSortChange?: (mode: 'ACCURACY' | 'COMBO') => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? scores : scores.slice(0, limit);
  return (
    <SummaryCard
      title="Top scores"
      icon="emoji_events"
      subtitle={sortMode === 'COMBO' ? 'by combo' : 'by accuracy'}
      action={
        scores.length > limit ? (
          <button className="more-link" aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show less' : `See all (${scores.length})`}
          </button>
        ) : undefined
      }
    >
      {onSortChange && (
        <div className="row" style={{ marginBottom: 8 }}>
          {(['ACCURACY', 'COMBO'] as const).map((m) => (
            <button
              key={m}
              className="more-link"
              aria-pressed={sortMode === m}
              onClick={() => onSortChange(m)}
            >
              {m === 'ACCURACY' ? 'Accuracy' : 'Combo'}
            </button>
          ))}
        </div>
      )}
      {shown.map((f) => {
        const cfg = configMap?.get(f.score.configId);
        const showRank = isRankEnabled(cfg);
        const showAccuracy = isAccuracyEnabled(cfg);
        const showDiffName = hasSlot(cfg, 'difficultyNameRect');
        const showLevel = hasSlot(cfg, 'difficultyValRect');
        const diffName = f.score.difficultyName.trim();
        const hasDiffName = showDiffName && diffName !== '' && diffName.toLowerCase() !== 'unknown';
        const diffVal = f.score.difficultyVal.trim();
        const sub = [
          showLevel && diffVal ? diffVal : null,
          sortMode === 'COMBO' ? `${f.score.maxCombo}x Combo` : null,
          showAccuracy ? `${f.score.accuracy.toFixed(2)}% Accuracy` : null,
          showRank ? `${f.score.playRank} Rank` : null,
        ].filter(Boolean).join(', ');
        return (
          <Link className="board-row board-row-link" key={f.score.id} to={chartPath(f.score)}>
            <span className="thumb">{(f.score.songTitle[0] ?? '?').toUpperCase()}</span>
            <span>
              <div className="mini">{hasDiffName ? `${f.score.songTitle} [${diffName}]` : f.score.songTitle}</div>
              <div className="mini-sub">{f.gameName}</div>
              {sub && <div className="mini-sub">{sub}</div>}
            </span>
          </Link>
        );
      })}
      {scores.length === 0 && <OopsieState compact message="No scores in this period." />}
    </SummaryCard>
  );
}

export interface LocalRankingRow {
  key: string;
  primary: string;
  secondary: string;
  trailing?: string;
  to?: string;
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
            <strong>#{i + 1}</strong>
            <span>
              <div className="mini">{r.primary}</div>
              <div className="mini-sub">{r.secondary}</div>
            </span>
            {r.trailing ? <span className="mini-sub" style={{ marginLeft: 'auto' }}>{r.trailing}</span> : null}
          </>
        );
        return r.to ? (
          <Link className="board-row board-row-link" key={r.key} to={r.to}>
            {inner}
          </Link>
        ) : (
          <div className="board-row" key={r.key}>
            {inner}
          </div>
        );
      })}
      {rows.length === 0 && <OopsieState compact message={emptyMessage} />}
    </SummaryCard>
  );
}
