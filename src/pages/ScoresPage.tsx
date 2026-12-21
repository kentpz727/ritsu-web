import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ScoreListItem, useConfigMap, useFullScores } from '../components/scores.tsx';
import { ScoreDetail } from '../components/detail.tsx';
import type { ScoreSort } from '../lib/calc/dates.ts';
import { SCORE_PAGE_SIZE, clampPage, pageCount, pageRange, pageSlice } from '../lib/pagination.ts';
import { chartPath } from '../lib/chartRoute.ts';
import { MaterialIcon } from '../components/Icon.tsx';
import { OopsieState } from '../components/OopsieState.tsx';

// Keep this in step with the stacked layout breakpoint in index.css.
const compactQuery = '(max-width: 1000px)';
function subscribeCompact(onChange: () => void) {
  const query = window.matchMedia(compactQuery);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const isCompact = () => window.matchMedia(compactQuery).matches;

export default function ScoresPage() {
  const all = useFullScores();
  const configMap = useConfigMap();
  const nav = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const compact = useSyncExternalStore(subscribeCompact, isCompact);
  const mobileId = location.state?.mobileScoreId;
  const rawScoreParam = searchParams.get('score');
  const scoreParamId = rawScoreParam && /^\d+$/.test(rawScoreParam) ? Number(rawScoreParam) : null;
  const openId = compact
    ? (typeof mobileId === 'number' ? mobileId : scoreParamId)
    : null;
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<ScoreSort>('PLAY');
  const [asc, setAsc] = useState(false);
  const [game, setGame] = useState<string | null>(null);
  const [filterGames, setFilterGames] = useState<string[]>([]);
  const [filterDiff, setFilterDiff] = useState('');
  const [filterRank, setFilterRank] = useState('');
  const [minAcc, setMinAcc] = useState('');
  const [selectedId, setSelectedId] = useState<number | undefined>();
  const [page, setPage] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const filterDialogRef = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<{ y: number; card: HTMLButtonElement } | null>(null);

  // A filter change makes the old page index meaningless.
  useEffect(() => setPage(0), [q, sort, asc, game, filterGames, filterDiff, filterRank, minAcc]);

  const games = useMemo(() => [null, ...new Set((all ?? []).map((f) => f.gameName))], [all]);
  const diffOptions = useMemo(() => [...new Set((all ?? []).map((f) => f.score.difficultyName).filter(Boolean))].sort(), [all]);
  const rankOptions = useMemo(() => [...new Set((all ?? []).map((f) => f.score.playRank).filter(Boolean))].sort(), [all]);
  const activeFilterCount = filterGames.length + (filterDiff ? 1 : 0) + (filterRank ? 1 : 0) + (minAcc ? 1 : 0);

  const filtered = useMemo(() => {
    const minAccNum = minAcc === '' ? null : Number(minAcc);
    let list = (all ?? []).filter(
      (f) =>
        (game === null || f.gameName === game) &&
        (filterGames.length === 0 || filterGames.includes(f.gameName)) &&
        (filterDiff === '' || f.score.difficultyName === filterDiff) &&
        (filterRank === '' || f.score.playRank === filterRank) &&
        (minAccNum === null || !Number.isFinite(minAccNum) || f.score.accuracy >= minAccNum) &&
        (q === '' ||
          f.score.songTitle.toLowerCase().includes(q.toLowerCase()) ||
          f.gameName.toLowerCase().includes(q.toLowerCase())),
    );
    list = [...list].sort((a, b) => {
      if (sort === 'SCORE') return b.score.totalScore - a.score.totalScore;
      if (sort === 'ACCURACY') return b.score.accuracy - a.score.accuracy;
      if (sort === 'COMBO') return b.score.maxCombo - a.score.maxCombo;
      if (sort === 'RANK') return (b.score.playRank || '').localeCompare(a.score.playRank || '');
      if (sort === 'IMPORT') return b.score.importTimestamp - a.score.importTimestamp;
      return b.score.playTimestamp - a.score.playTimestamp;
    });
    // Android ScoreScreen parity: every sort key runs ascending and descending.
    if (asc) list.reverse();
    return list;
  }, [all, q, sort, asc, game, filterGames, filterDiff, filterRank, minAcc]);

  // P-08: render at most one page of rows; the shared snapshot holds the rest.
  const visible = useMemo(() => pageSlice(filtered, page), [filtered, page]);
  const currentPage = clampPage(page, filtered.length);
  const [rangeFrom, rangeTo] = pageRange(currentPage, filtered.length);
  // Support deep-linking via `/?score=<id>` from graphs and other pages.
  useEffect(() => {
    if (scoreParamId === null || !all) return;
    setSelectedId(scoreParamId);
    const idx = filtered.findIndex((f) => f.score.id === scoreParamId);
    if (idx >= 0) setPage(Math.floor(idx / SCORE_PAGE_SIZE));
  }, [scoreParamId, all, filtered]);

  const selected = openId === null
    ? visible.find((f) => f.score.id === selectedId)
      ?? (selectedId != null ? all?.find((f) => f.score.id === selectedId) : undefined)
      ?? visible[0]
    : all?.find((f) => f.score.id === openId);

  // The list keeps its own scroll position; a new page or filter starts at the top.
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [currentPage, q, sort, asc, game, filterGames, filterDiff, filterRank, minAcc]);

  useLayoutEffect(() => {
    if (openId !== null) {
      window.scrollTo(0, 0);
      backRef.current?.focus({ preventScroll: true });
    } else if (returnTo.current) {
      const { y, card } = returnTo.current;
      if (compact) window.scrollTo(0, y);
      if (card.isConnected) card.focus({ preventScroll: true });
    }
  }, [openId, compact]);

  function selectScore(id: number | undefined, card: HTMLButtonElement) {
    setSelectedId(id);
    if (!compact || id == null) return;
    returnTo.current = { y: window.scrollY, card };
    nav('.', { state: { mobileScoreId: id } });
  }

  function changePage(next: number) {
    setPage(next);
    if (compact) window.scrollTo(0, 0);
  }

  // Android parity (getTrackCountForSong/Chart & getScoresForChart): plays of
  // the song across all difficulties, and plays of this exact chart.
  const chartInfo = useMemo(() => {
    if (!selected) return { trackCounts: null, chartScores: [] as typeof all };
    const s = selected.score;
    const chartScores = [];
    let song = 0;
    for (const f of all ?? []) {
      if (f.score.configId !== s.configId || f.score.songTitle !== s.songTitle) continue;
      song++;
      if (f.score.difficultyName === s.difficultyName && f.score.difficultyVal === s.difficultyVal) {
        chartScores.push(f);
      }
    }
    return { trackCounts: { chart: chartScores.length, song }, chartScores };
  }, [all, selected]);

  function handleSelectChartScore(id: number) {
    setSelectedId(id);
    if (compact) nav('.', { replace: true, state: { mobileScoreId: id } });
  }

  return (
    <div className="split">
      <section className="score-pane" hidden={openId !== null}>
        <div className="row score-heading">
          <h1 className="page-title">Scores</h1>
          <Link className="btn primary" to="/manual">
            <MaterialIcon name="add" size={16} />
            <span>Add score</span>
          </Link>
        </div>
        <div className="search-row">
          <input className="search" type="search" aria-label="Search scores" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="input" style={{ width: 130 }} value={sort} onChange={(e) => setSort(e.target.value as ScoreSort)} aria-label="Sort">
            <option value="PLAY">Played</option>
            <option value="IMPORT">Imported</option>
            <option value="SCORE">Score</option>
            <option value="ACCURACY">Accuracy</option>
            <option value="COMBO">Max Combo</option>
            <option value="RANK">Rank</option>
          </select>
          <button className="btn" title={asc ? 'Ascending' : 'Descending'} onClick={() => setAsc(!asc)} aria-label="Sort direction">
            {asc ? '↑' : '↓'}
          </button>
          <button
            className="btn"
            title="Filters"
            aria-label={activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}
            onClick={() => filterDialogRef.current?.showModal()}
          >
            <MaterialIcon name="filter_list" size={16} />
            {activeFilterCount > 0 ? <span>{activeFilterCount}</span> : null}
          </button>
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          {games.map((g) => (
            <button key={g ?? ''} className="more-link" aria-pressed={game === g} onClick={() => setGame(g)}>
              {g ?? 'All games'}
            </button>
          ))}
        </div>
        <div className="score-list-scroll" ref={listRef} role="region" aria-label="Score list" tabIndex={compact ? undefined : 0}>
          {visible.map((f) => (
            <ScoreListItem key={f.score.id} item={f} selected={compact ? undefined : selected?.score.id === f.score.id} onSelect={(e) => selectScore(f.score.id, e.currentTarget)} config={configMap?.get(f.score.configId)} />
          ))}
          {all && filtered.length === 0 && (
            <OopsieState
              compact
              message={
                all.length > 0
                  ? 'No matching scores.'
                  : configMap && configMap.size === 0
                    ? 'No game configs yet. Set up a game first to start logging scores.'
                    : 'No scores yet.'
              }
              actions={
                all.length === 0 ? (
                  configMap && configMap.size === 0 ? (
                    <Link className="btn primary" to="/configs">
                      <MaterialIcon name="games" size={16} />
                      <span>Configure games</span>
                    </Link>
                  ) : (
                    <Link className="btn primary" to="/import">
                      <MaterialIcon name="photo_library" size={16} />
                      <span>Import screenshots</span>
                    </Link>
                  )
                ) : (
                  <button
                    className="btn"
                    onClick={() => {
                      setQ('');
                      setGame(null);
                      setFilterGames([]);
                      setFilterDiff('');
                      setFilterRank('');
                      setMinAcc('');
                    }}
                  >
                    Clear filters
                  </button>
                )
              }
            />
          )}
        </div>
        {filtered.length > SCORE_PAGE_SIZE && (
          <div className="row score-pager" style={{ alignItems: 'center' }}>
            <button className="btn" onClick={() => changePage(currentPage - 1)} disabled={currentPage === 0}>
              Previous
            </button>
            <span className="muted" aria-live="polite">
              Page {currentPage + 1} of {pageCount(filtered.length)} · {rangeFrom}–{rangeTo} of {filtered.length}
            </span>
            <button
              className="btn"
              onClick={() => changePage(currentPage + 1)}
              disabled={currentPage >= pageCount(filtered.length) - 1}
            >
              Next
            </button>
          </div>
        )}
      </section>
      {(!compact || openId !== null) && (selected || openId !== null) && (
        <>
          <div className="divider" />
          <section>
            {openId !== null && (
              <button
                className="btn"
                ref={backRef}
                onClick={() => {
                  if (scoreParamId !== null && typeof mobileId !== 'number') {
                    setSearchParams({}, { replace: true });
                  } else {
                    nav(-1);
                  }
                }}
              >
                <MaterialIcon name="arrow_back" size={16} />
                <span>Back to scores</span>
              </button>
            )}
            {selected ? (
              <>
                <ScoreDetail
                  key={selected.score.id}
                  item={selected}
                  config={configMap?.get(selected.score.configId)}
                  trackCounts={chartInfo.trackCounts}
                  chartScores={chartInfo.chartScores}
                  onSelectScore={handleSelectChartScore}
                  onDeleted={() => {
                    setSelectedId(undefined);
                    if (openId !== null) nav(-1);
                  }}
                />
                <div className="row" style={{ marginTop: 16 }}>
                  <Link className="btn" to={chartPath(selected.score)}>
                    <MaterialIcon name="auto_graph" size={16} />
                    <span>Chart details</span>
                  </Link>
                  <Link className="btn" to={`/game/${selected.score.configId}`}>
                    <MaterialIcon name="games" size={16} />
                    <span>Game details</span>
                  </Link>
                </div>
              </>
            ) : (
              all ? <OopsieState compact message="Score not found." /> : <p className="muted" role="status">Loading score…</p>
            )}
          </section>
        </>
      )}
      <dialog ref={filterDialogRef} className="ritsu" aria-label="Filter scores">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Filter scores</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => filterDialogRef.current?.close()}>
            <MaterialIcon name="close" />
          </button>
        </div>
        <div style={{ marginBottom: 12 }}>
          <div className="muted" style={{ marginBottom: 6 }}>Games (none selected = all)</div>
          <div className="row" style={{ gap: 6 }}>
            {games.filter((g): g is string => g !== null).map((g) => (
              <button
                key={g}
                className="more-link"
                aria-pressed={filterGames.includes(g)}
                onClick={() =>
                  setFilterGames((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]))
                }
              >
                {g}
              </button>
            ))}
          </div>
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          <label style={{ fontSize: 12, flex: '1 1 130px' }}>
            Difficulty
            <select className="input" value={filterDiff} onChange={(e) => setFilterDiff(e.target.value)}>
              <option value="">All</option>
              {diffOptions.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12, flex: '1 1 110px' }}>
            Rank
            <select className="input" value={filterRank} onChange={(e) => setFilterRank(e.target.value)}>
              <option value="">All</option>
              {rankOptions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12, flex: '1 1 110px' }}>
            Min accuracy %
            <input
              className="input"
              type="number"
              min={0}
              max={100}
              step={0.1}
              placeholder="e.g. 95"
              value={minAcc}
              onChange={(e) => setMinAcc(e.target.value)}
            />
          </label>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button
            className="btn"
            onClick={() => {
              setFilterGames([]);
              setFilterDiff('');
              setFilterRank('');
              setMinAcc('');
            }}
          >
            Clear filters
          </button>
          <button className="btn primary" onClick={() => filterDialogRef.current?.close()}>
            Done
          </button>
        </div>
      </dialog>
    </div>
  );
}
