import type { MouseEventHandler } from 'react';
import { useScoreSnapshot } from '../lib/db/scoreCache.ts';
import type { FullScore } from '../lib/db/dexie.ts';
import { timeAgo, formatPlayTime } from '../lib/calc/dates.ts';
import { GameIcon } from './gameIcon.tsx';
import { hasSlot, isAccuracyEnabled, isRankEnabled, type GameConfigData } from '../lib/config/types.ts';

export function useFullScores(): FullScore[] | undefined {
  return useScoreSnapshot()?.scores;
}

export function useConfigMap(): Map<number, GameConfigData> | undefined {
  return useScoreSnapshot()?.configMap;
}

export function ScoreListItem({
  item,
  selected,
  onSelect,
  config,
}: {
  item: FullScore;
  selected?: boolean;
  onSelect: MouseEventHandler<HTMLButtonElement>;
  /** Game config — hides rank/accuracy/level segments the game deleted. */
  config?: GameConfigData | null;
}) {
  const s = item.score;
  const showRank = isRankEnabled(config);
  const showAccuracy = isAccuracyEnabled(config);
  const showScore = hasSlot(config, 'scoreRect');
  const showCombo = hasSlot(config, 'comboRect');
  const showDiffName = hasSlot(config, 'difficultyNameRect');
  const showLevel = hasSlot(config, 'difficultyValRect');
  const diffName = s.difficultyName.trim();
  const hasDiffName = showDiffName && diffName !== '' && diffName.toLowerCase() !== 'unknown';
  const diffVal = s.difficultyVal.trim();
  const hasDiffVal = showLevel && diffVal !== '' && diffVal !== '0' && diffVal !== '0.0';
  const boolMisc = new Map(
    (config?.misc ?? []).filter((m) => m.type === 'boolean').map((m) => [m.key, m.shortLabel || m.label]),
  );
  const achievements = item.details
    .filter((d) => boolMisc.has(d.key) && d.value.trim().toLowerCase() === 'true')
    .map((d) => boolMisc.get(d.key)!);
  const segments = [
    hasDiffName ? `[${diffName}]` : null,
    hasDiffVal ? diffVal : null,
    showRank && s.playRank ? s.playRank : null,
    showScore ? s.totalScore.toLocaleString() : null,
    showAccuracy ? `${s.accuracy.toFixed(2)}%` : null,
    showCombo ? `${s.maxCombo}x` : null,
  ].filter(Boolean);
  return (
    <button className={`score-card${selected ? ' selected' : ''}`} aria-pressed={selected} onClick={onSelect}>
      <GameIcon configId={item.score.configId} label={s.songTitle} />
      <span>
        <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="t1">{s.songTitle}</span>
          {achievements.map((a) => (
            <span key={a} className="pill" style={{ fontSize: 10, padding: '1px 6px' }}>{a}</span>
          ))}
        </div>
        <div className="t2">{item.gameName}</div>
        <div className="t2">{segments.join(' - ')}</div>
        <div className="t3">{timeAgo(s.playTimestamp)}, {formatPlayTime(s.playTimestamp)}</div>
      </span>
    </button>
  );
}
