import type { MouseEventHandler } from 'react';
import { useScoreSnapshot } from '../lib/db/scoreCache.ts';
import type { FullScore } from '../lib/db/dexie.ts';
import { timeAgo, formatPlayTime } from '../lib/calc/dates.ts';
import { GameIcon } from './gameIcon.tsx';
import {
  getAchievementLabels,
  hasSlot,
  isAccuracyEnabled,
  isRankEnabled,
  isSentinelDiffName,
  isSentinelLevel,
  type GameConfigData,
} from '../lib/config/types.ts';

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
  const hasDiffName = showDiffName && !isSentinelDiffName(s.difficultyName);
  const diffName = s.difficultyName.trim();
  const hasDiffVal = showLevel && !isSentinelLevel(s.difficultyVal);
  const diffVal = s.difficultyVal.trim();
  const achievements = getAchievementLabels(config, item.details, true);
  const segments = [
    hasDiffName ? `[${diffName}]` : null,
    hasDiffVal ? diffVal : null,
    showScore ? s.totalScore.toLocaleString() : null,
    showAccuracy ? `${s.accuracy.toFixed(2)}%` : null,
    showCombo ? `${s.maxCombo}x` : null,
  ].filter(Boolean);
  return (
    <button className={`score-card${selected ? ' selected' : ''}`} aria-pressed={selected} onClick={onSelect}>
      <GameIcon configId={item.score.configId} label={item.gameName} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'nowrap' }}>
          {showRank && s.playRank && <span className="rank-pill">{s.playRank}</span>}
          <span
            className="t1"
            style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '0 1 auto' }}
          >
            {s.songTitle}
          </span>
        </div>
        {achievements.length > 0 && (
          <div className="row" style={{ gap: 5, alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
            {achievements.map((a, i) => (
              <span key={`${a}-${i}`} className="ach-pill" style={{ flex: 'none' }}>{a}</span>
            ))}
          </div>
        )}
        <div className="t2">{item.gameName}</div>
        <div className="t2">{segments.join(' - ')}</div>
        <div className="t3">{timeAgo(s.playTimestamp)}, {formatPlayTime(s.playTimestamp)}</div>
      </span>
    </button>
  );
}
