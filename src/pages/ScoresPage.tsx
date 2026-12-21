import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ScoreListItem, useConfigMap, useFullScores } from '../components/scores.tsx';
import { ScoreDetail } from '../components/detail.tsx';
import type { ScoreSort } from '../lib/calc/dates.ts';
import { SCORE_PAGE_SIZE, clampPage, pageCount, pageRange, pageSlice } from '../lib/pagination.ts';
import { chartPath } from '../lib/chartRoute.ts';
import { MaterialIcon } from '../components/Icon.tsx';
import { OopsieState } from '../components/OopsieState.tsx';

const SORT_OPTIONS: ReadonlyArray<{ value: ScoreSort; label: string }> = [
  { value: 'PLAY', label: 'Played' },
  { value: 'IMPORT', label: 'Imported' },
  { value: 'SCORE', label: 'Score' },
  { value: 'ACCURACY', label: 'Accuracy' },
  { value: 'COMBO', label: 'Max Combo' },
  { value: 'RANK', label: 'Rank' },
];

function sortLabel(s: ScoreSort): string {
  return SORT_OPTIONS.find((o) => o.value === s)?.label ?? s;
}

const RANK_ORDER = ['SSS+', 'SSS', 'SS+', 'SS', 'S+', 'S', 'AAA+', 'AAA', 'AA+', 'AA', 'A+', 'A', 'B+', 'B', 'C', 'D', 'E', 'F'];
function rankWeight(r: string | undefined): number {
  if (!r) return -1;
  const idx = RANK_ORDER.indexOf(r.trim().toUpperCase());
  return idx >= 0 ? RANK_ORDER.length - idx : 0;
}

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
  const [filterGames, setFilterGames] = useState<string[]>([]);
  const [filterDiff, setFilterDiff] = useState('');
  const [filterRank, setFilterRank] = useState('');
  const [minAcc, setMinAcc] = useState('');
  // Staged Filter & Sort modal state (FilterSortDialog parity — applied on "Apply").
  const [draftSort, setDraftSort] = useState<ScoreSort>('PLAY');
  const [draftAsc, setDraftAsc] = useState(false);
  const [draftGames, setDraftGames] = useState<string[]>([]);
  const [draftDiff, setDraftDiff] = useState('');
  const [draftRank, setDraftRank] = useState('');
  const [draftMinAcc, setDraftMinAcc] = useState('');
  const [selectedId, setSelectedId] = useState<number | undefined>();
  const [missingDeepLinkId, setMissingDeepLinkId] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const filterDialogRef = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<{ y: number; card: HTMLButtonElement } | null>(null);
  const handledParamRef = useRef<number | null>(null);

  // A filter change makes the old page index and saved return scroll meaningless.
  useEffect(() => {
    setPage(0);
    returnTo.current = null;
  }, [q, sort, asc, filterGames, filterDiff, filterRank, minAcc]);

  const gameOptions = useMemo(() => [...new Set((all ?? []).map((f) => f.gameName))].sort(), [all]);
  const diffOptions = useMemo(() => [...new Set((all ?? []).map((f) => f.score.difficultyName).filter(Boolean))].sort(), [all]);
  const rankOptions = useMemo(() => [...new Set((all ?? []).map((f) => f.score.playRank).filter(Boolean))].sort(), [all]);
  const activeDiff = diffOptions.includes(filterDiff) ? filterDiff : '';
  const activeRank = rankOptions.includes(filterRank) ? filterRank : '';
  const hasCustomSort = sort !== 'PLAY' || asc;
  const activeFilterCount =
    filterGames.length + (activeDiff ? 1 : 0) + (activeRank ? 1 : 0) + (minAcc ? 1 : 0) + (hasCustomSort ? 1 : 0);

  function openFilterDialog() {
    setDraftSort(sort);
    setDraftAsc(asc);
    setDraftGames(filterGames);
    setDraftDiff(activeDiff);
    setDraftRank(activeRank);
    setDraftMinAcc(minAcc);
    filterDialogRef.current?.showModal();
  }

  function applyFilterDialog() {
    const trimmedAcc = draftMinAcc.trim();
    const accNum = trimmedAcc === '' ? NaN : Number(trimmedAcc);
    const cleanMinAcc = Number.isFinite(accNum) ? String(Math.max(0, Math.min(100, accNum))) : '';
    setSort(draftSort);
    setAsc(draftAsc);
    setFilterGames(draftGames);
    setFilterDiff(draftDiff);
    setFilterRank(draftRank);
    setMinAcc(cleanMinAcc);
    filterDialogRef.current?.close();
  }

  function resetSortAndFilters(clearQuery = false) {
    if (clearQuery) setQ('');
    setSort('PLAY');
    setAsc(false);
    setFilterGames([]);
    setFilterDiff('');
    setFilterRank('');
    setMinAcc('');
  }

  const filtered = useMemo(() => {
    const minAccNum = minAcc === '' ? null : Number(minAcc);
    const dir = asc ? -1 : 1;
    return (all ?? [])
      .filter(
        (f) =>
          (filterGames.length === 0 || filterGames.includes(f.gameName)) &&
          (activeDiff === '' || f.score.difficultyName === activeDiff) &&
          (activeRank === '' || f.score.playRank === activeRank) &&
          (minAccNum === null || !Number.isFinite(minAccNum) || f.score.accuracy >= minAccNum) &&
          (q === '' ||
            f.score.songTitle.toLowerCase().includes(q.toLowerCase()) ||
            f.gameName.toLowerCase().includes(q.toLowerCase())),
      )
      .sort((a, b) => {
        let cmp: number;
        if (sort === 'SCORE') cmp = b.score.totalScore - a.score.totalScore;
        else if (sort === 'ACCURACY') cmp = b.score.accuracy - a.score.accuracy;
        else if (sort === 'COMBO') cmp = b.score.maxCombo - a.score.maxCombo;
        else if (sort === 'RANK') {
          const wa = rankWeight(a.score.playRank);
          const wb = rankWeight(b.score.playRank);
          cmp = wb !== wa ? wb - wa : (a.score.playRank || '').localeCompare(b.score.playRank || '');
        } else if (sort === 'IMPORT') cmp = b.score.importTimestamp - a.score.importTimestamp;
        else cmp = b.score.playTimestamp - a.score.playTimestamp;
        if (cmp !== 0) return cmp * dir;
        return b.score.playTimestamp - a.score.playTimestamp;
      });
  }, [all, q, sort, asc, filterGames, activeDiff, activeRank, minAcc]);

  // P-08: render at most one page of rows; the shared snapshot holds the rest.
  const visible = useMemo(() => pageSlice(filtered, page), [filtered, page]);
  const currentPage = clampPage(page, filtered.length);
  const [rangeFrom, rangeTo] = pageRange(currentPage, filtered.length);

  // Consume deep-link `/?score=<id>` once when it arrives instead of hijacking later clicks/filters.
  useEffect(() => {
    if (scoreParamId === null) {
      handledParamRef.current = null;
      return;
    }
    if (!all || handledParamRef.current === scoreParamId) return;
    handledParamRef.current = scoreParamId;
    const exists = all.some((f) => f.score.id === scoreParamId);
    if (!exists) {
      setMissingDeepLinkId(scoreParamId);
      setSelectedId(undefined);
      if (!compact) setSearchParams({}, { replace: true });
      return;
    }
    setMissingDeepLinkId(null);
    setSelectedId(scoreParamId);
    const idx = filtered.findIndex((f) => f.score.id === scoreParamId);
    if (idx >= 0) setPage(Math.floor(idx / SCORE_PAGE_SIZE));
    if (!compact) setSearchParams({}, { replace: true });
  }, [scoreParamId, all, filtered, compact, setSearchParams]);

  const selected = openId === null
    ? missingDeepLinkId !== null
      ? undefined
      : visible.find((f) => f.score.id === selectedId)
        ?? (selectedId != null && filtered.length > 0 ? all?.find((f) => f.score.id === selectedId) : undefined)
        ?? visible[0]
    : all?.find((f) => f.score.id === openId);

  // The list keeps its own scroll position; a new page or filter starts at the top.
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [currentPage, q, sort, asc, filterGames, activeDiff, activeRank, minAcc]);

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

  function closeMobileDetail() {
    if (scoreParamId !== null && typeof mobileId !== 'number') {
      setSearchParams({}, { replace: true });
    } else {
      nav(-1);
    }
  }

  function selectScore(id: number | undefined, card: HTMLButtonElement) {
    setMissingDeepLinkId(null);
    setSelectedId(id);
    if (scoreParamId !== null) setSearchParams({}, { replace: true });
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
    setMissingDeepLinkId(null);
    setSelectedId(id);
    if (!compact) return;
    if (scoreParamId !== null && typeof mobileId !== 'number') {
      handledParamRef.current = id;
      setSearchParams({ score: String(id) }, { replace: true });
    } else {
      nav('.', { replace: true, state: { mobileScoreId: id } });
    }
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
        <div className="search-row" style={{ marginBottom: activeFilterCount > 0 ? 8 : 12 }}>
          <input className="search" type="search" aria-label="Search scores" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          <button
            className="btn"
            title="Filter & Sort"
            aria-label={activeFilterCount > 0 ? `Filter & Sort (${activeFilterCount} active)` : 'Filter & Sort'}
            onClick={openFilterDialog}
          >
            <MaterialIcon name="filter_list" size={16} />
            <span>Filter &amp; Sort</span>
            {activeFilterCount > 0 ? <span>({activeFilterCount})</span> : null}
          </button>
        </div>
        {activeFilterCount > 0 && (
          <div className="row" style={{ gap: 6, marginBottom: 10, fontSize: 12, flexWrap: 'wrap' }}>
            {hasCustomSort && <span className="pill" style={{ fontSize: 11, padding: '1px 8px' }}>{sortLabel(sort)} {asc ? '↑' : '↓'}</span>}
            {filterGames.map((g) => (
              <span key={g} className="ach-pill" style={{ fontSize: 11, padding: '1px 8px' }}>{g}</span>
            ))}
            {activeDiff && <span className="ach-pill" style={{ fontSize: 11, padding: '1px 8px' }}>{activeDiff}</span>}
            {activeRank && <span className="rank-pill">{activeRank}</span>}
            {minAcc && <span className="ach-pill" style={{ fontSize: 11, padding: '1px 8px' }}>≥ {minAcc}%</span>}
            <button className="more-link" style={{ padding: '1px 8px', marginLeft: 'auto' }} onClick={() => resetSortAndFilters(false)}>
              Reset
            </button>
          </div>
        )}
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
                  <button className="btn" onClick={() => resetSortAndFilters(true)}>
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
      {(!compact || openId !== null) && (selected || openId !== null || missingDeepLinkId !== null) && (
        <>
          <div className="divider" />
          <section>
            {openId !== null && (
              <button className="btn" ref={backRef} onClick={closeMobileDetail}>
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
                    setMissingDeepLinkId(null);
                    if (openId !== null) closeMobileDetail();
                    else if (scoreParamId !== null) setSearchParams({}, { replace: true });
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
      <dialog
        ref={filterDialogRef}
        className="ritsu"
        aria-label="Filter & Sort"
        onClick={(e) => {
          if (e.target === e.currentTarget) filterDialogRef.current?.close();
        }}
      >
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 style={{ margin: 0 }}>Filter &amp; Sort</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => filterDialogRef.current?.close()}>
            <MaterialIcon name="close" />
          </button>
        </div>
        <div style={{ marginBottom: 14 }}>
          <div className="muted" style={{ marginBottom: 6 }}>Sort By</div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {SORT_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                className="more-link"
                aria-pressed={draftSort === o.value}
                onClick={() => setDraftSort(o.value)}
              >
                {o.label}
              </button>
            ))}
            <button
              type="button"
              className="more-link"
              aria-pressed={draftAsc}
              onClick={() => setDraftAsc(!draftAsc)}
              style={{ marginLeft: 'auto' }}
            >
              {draftAsc ? 'Ascending ↑' : 'Descending ↓'}
            </button>
          </div>
        </div>
        <div style={{ marginBottom: 14 }}>
          <div className="muted" style={{ marginBottom: 6 }}>Filter Games</div>
          {gameOptions.length === 0 ? (
            <div className="muted" style={{ fontSize: 13 }}>No games found.</div>
          ) : (
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {gameOptions.map((g) => (
                <button
                  key={g}
                  type="button"
                  className="more-link"
                  aria-pressed={draftGames.includes(g)}
                  onClick={() =>
                    setDraftGames((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]))
                  }
                >
                  {g}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="row" style={{ marginBottom: 14 }}>
          <label style={{ fontSize: 12, flex: '1 1 130px' }}>
            Difficulty
            <select className="input" value={draftDiff} onChange={(e) => setDraftDiff(e.target.value)}>
              <option value="">All</option>
              {diffOptions.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12, flex: '1 1 110px' }}>
            Rank
            <select className="input" value={draftRank} onChange={(e) => setDraftRank(e.target.value)}>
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
              value={draftMinAcc}
              onChange={(e) => setDraftMinAcc(e.target.value)}
            />
          </label>
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setDraftSort('PLAY');
              setDraftAsc(false);
              setDraftGames([]);
              setDraftDiff('');
              setDraftRank('');
              setDraftMinAcc('');
            }}
          >
            Reset
          </button>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn" onClick={() => filterDialogRef.current?.close()}>
              Cancel
            </button>
            <button type="button" className="btn primary" onClick={applyFilterDialog}>
              Apply
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
