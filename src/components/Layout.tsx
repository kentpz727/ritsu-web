import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { filesFromClipboard, publishPastedFiles } from '../lib/pasteBus.ts';
import { RouteErrorBoundary } from './ErrorBoundary.tsx';
import { MaterialIcon } from './Icon.tsx';

export function TopBar() {
  return (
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
          <NavLink to="/debug">
            <MaterialIcon name="bug_report" />Debug
          </NavLink>
        </nav>
      </div>
    </header>
  );
}

export function BottomNav({ fieldFocused }: { fieldFocused: boolean }) {
  return (
    <nav className={fieldFocused ? 'bottomnav field-focused' : 'bottomnav'} aria-label="Primary">
      <NavLink to="/" end>
        <MaterialIcon name="music_note" />
        <span>Scores</span>
      </NavLink>
      <NavLink to="/import" className="import-nav">
        <MaterialIcon name="photo_library" />
        <span>Import</span>
      </NavLink>
      <NavLink to="/data">
        <MaterialIcon name="assessment" />
        <span>Data</span>
      </NavLink>
    </nav>
  );
}

function opensKeyboard(target: EventTarget | null) {
  if (target instanceof HTMLInputElement) {
    return !target.readOnly && ['text', 'search', 'number', 'email', 'tel', 'url', 'password', 'date', 'datetime-local', 'week'].includes(target.type);
  }
  if (target instanceof HTMLTextAreaElement) return !target.readOnly;
  return target instanceof HTMLElement && target.isContentEditable;
}

export function Layout() {
  const nav = useNavigate();
  const { key } = useLocation();
  const [fieldLocation, setFieldLocation] = useState<string>();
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
    <React.Fragment>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to content
      </a>
      <TopBar />
      <main
        className="layout"
        id="main-content"
        tabIndex={-1}
        onFocusCapture={(e) => setFieldLocation(opensKeyboard(e.target) ? key : undefined)}
        onBlurCapture={() => setFieldLocation(undefined)}
      >
        <RouteErrorBoundary>
          <React.Suspense fallback={<p className="muted" role="status">Loading…</p>}>
            <Outlet />
          </React.Suspense>
        </RouteErrorBoundary>
      </main>
      <BottomNav fieldFocused={fieldLocation === key} />
    </React.Fragment>
  );
}
