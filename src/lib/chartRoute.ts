interface ChartKey {
  configId: number;
  songTitle: string;
  difficultyName: string;
  difficultyVal: string;
}

export function chartPath(chart: ChartKey): string {
  const query = new URLSearchParams({
    song: chart.songTitle,
    diff: chart.difficultyName,
    val: chart.difficultyVal,
  });
  return `/chart/${chart.configId}?${query}`;
}
