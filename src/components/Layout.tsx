import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { filesFromClipboard, publishPastedFiles } from '../lib/pasteBus.ts';
import { RouteErrorBoundary } from './ErrorBoundary.tsx';
import { MaterialIcon } from './Icon.tsx';

const HelpDialog = lazy(() => import('./HelpDialog.tsx'));

function opensKeyboard(t: EventTarget | null) {
  if (t instanceof HTMLInputElement) {
    return !t.readOnly && /^(text|search|number|email|tel|url|password|date|datetime-local|week)$/.test(t.type);
  }
  return t instanceof HTMLTextAreaElement ? !t.readOnly : t instanceof HTMLElement && t.isContentEditable;
}

export function Layout() {
  const nav = useNavigate();
  const { key } = useLocation();
  const [fieldLocation, setFieldLocation] = useState<string>();
  const [helpOpen, setHelpOpen] = useState(false);
  // Global screenshot paste: Print Screen -> Ctrl+V anywhere (outside text
  // inputs) sends clipboard images straight to Import — no file needed.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const files = filesFromClipboard(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      publishPastedFiles(files);
      nav('/import');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [nav]);
  return (
    <>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" to="/">
            <span className="kanji" aria-hidden="true">律</span>
            Ritsu Web
          </Link>
          <nav className="tools-nav" aria-label="Tools">
            <NavLink to="/configs">
              <MaterialIcon name="games" />Game configs
            </NavLink>
            <NavLink to="/options">
              <MaterialIcon name="settings" />Options
            </NavLink>
            <button type="button" onClick={() => setHelpOpen(true)}>
              <MaterialIcon name="help" />Help
            </button>
          </nav>
        </div>
      </header>
      <main
        className="layout"
        id="main-content"
        tabIndex={-1}
        onFocusCapture={(e) => setFieldLocation(opensKeyboard(e.target) ? key : undefined)}
        onBlurCapture={() => setFieldLocation(undefined)}
      >
        <RouteErrorBoundary>
          <Suspense fallback={<p className="muted" role="status">Loading…</p>}>
            <Outlet />
          </Suspense>
          {helpOpen && (
            <Suspense fallback={null}>
              <HelpDialog onClose={() => setHelpOpen(false)} />
            </Suspense>
          )}
        </RouteErrorBoundary>
      </main>
      <nav className={fieldLocation === key ? 'bottomnav field-focused' : 'bottomnav'} aria-label="Primary">
        <NavLink to="/" end><MaterialIcon name="music_note" />Scores</NavLink>
        <NavLink to="/import" className="import-nav"><MaterialIcon name="photo_library" />Import</NavLink>
        <NavLink to="/data"><MaterialIcon name="assessment" />Data</NavLink>
      </nav>
    </>
  );
}
