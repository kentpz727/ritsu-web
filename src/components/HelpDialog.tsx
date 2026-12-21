import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { MaterialIcon } from './Icon.tsx';

interface HelpTopic {
  title: string;
  intro: string;
  items: { heading: string; body: string }[];
}

function topicForPath(pathname: string): HelpTopic {
  if (pathname.startsWith('/editor')) {
    return {
      title: 'Box Editor Guide',
      intro: 'Define where each field sits on a result screenshot so OCR can read it.',
      items: [
        {
          heading: '1. Reference Screenshot',
          body: 'Upload a sample result screenshot for this game, then use Pan or scroll to position it.',
        },
        {
          heading: '2. Draw & Adjust Boxes',
          body: 'Select a field (song title, difficulty, score, accuracy, combo, or judgment) and drag on the canvas. Use arrow keys to nudge and Ctrl/Cmd + arrows to resize (hold Shift for larger steps).',
        },
        {
          heading: '3. Define Fields & Weights',
          body: 'Add Judgments, Metrics, or Misc fields below the canvas. Judgment weights (1.0 → 0.0) compute accuracy automatically when Accuracy OCR is off.',
        },
        {
          heading: '4. Save Box',
          body: 'Click Save box after positioning a region. Enable "Lock other boxes" to avoid accidentally dragging nearby boxes.',
        },
      ],
    };
  }
  if (pathname.startsWith('/configs')) {
    return {
      title: 'Game Configs Help',
      intro: 'Each game needs a configuration mapping its screenshot layout and OCR options.',
      items: [
        {
          heading: 'Create or Import',
          body: 'Use Add config to create a new game template (and toggle Rank/Accuracy OCR), or Import JSON to load an existing config file.',
        },
        {
          heading: 'Edit Details & Logo',
          body: 'Click Edit on a config card to rename it, bump its version, change OCR toggles, upload/remove a custom logo, or edit raw JSON.',
        },
        {
          heading: 'Edit Boxes',
          body: 'Open Edit boxes to upload a reference screenshot and draw OCR bounding boxes for that game.',
        },
      ],
    };
  }
  if (pathname.startsWith('/import')) {
    return {
      title: 'Import Screenshots Help',
      intro: 'Scan rhythm game result screenshots locally in your browser using on-device OCR.',
      items: [
        {
          heading: 'Fast Clipboard Paste',
          body: 'Press Ctrl+V (or Cmd+V) anywhere outside a text input to jump straight here with your copied screenshot, or click Paste screenshot.',
        },
        {
          heading: 'OCR Engines & Review',
          body: 'Choose Tesseract or PaddleOCR (with language selector). When “Review & edit fields before saving” is checked, complete reads pause so you can click any field chip to edit before using Save score or Save all ready.',
        },
      ],
    };
  }
  if (pathname.startsWith('/manual')) {
    return {
      title: 'Manual Entry Help',
      intro: 'Record a play directly without scanning a screenshot.',
      items: [
        {
          heading: 'Select a Game Config',
          body: 'Choose a game to load its configured score, accuracy, combo, and judgment fields. Accuracy and combo can be computed from judgments when omitted.',
        },
      ],
    };
  }
  if (pathname.startsWith('/data')) {
    return {
      title: 'Data & Analytics Help',
      intro: 'Explore local play activity, top records, and backups stored in your browser.',
      items: [
        {
          heading: 'Period & Sorting',
          body: 'Switch between Day, Week, Month, Year, or custom Date Range. Toggle Top scores between Accuracy and Combo sorting.',
        },
        {
          heading: 'Share Summary',
          body: 'Click Share to render and download either a 1080×1080 combined summary or individual 1080×720 cards (Top Games, Top Scores, Top Charts, Activity).',
        },
        {
          heading: 'Backups & Imports',
          body: 'Export/import JSON backups, CSV exports, and game configs under Options → Import & Export.',
        },
      ],
    };
  }
  if (pathname.startsWith('/game/')) {
    return {
      title: 'Game Details Help',
      intro: 'Inspect per-game performance trends, most played charts, and local rankings.',
      items: [
        {
          heading: 'Drill-Downs',
          body: 'Click any chart in Most played charts or Local game rankings to jump straight to that chart’s history.',
        },
      ],
    };
  }
  if (pathname.startsWith('/chart/')) {
    return {
      title: 'Chart Details Help',
      intro: 'Review accuracy and score progression over time for a specific chart.',
      items: [
        {
          heading: 'Chart Rankings',
          body: 'Sort local plays by Score, Accuracy, or Combo, click any row to open its score popup, or switch between other recorded difficulties for the same song.',
        },
      ],
    };
  }
  if (pathname.startsWith('/options')) {
    return {
      title: 'Options Help',
      intro: 'Customize appearance, set a custom tab icon, or access developer tools.',
      items: [
        {
          heading: 'Theme & Colors',
          body: 'Switch between Dark, Light, and System modes, choose Default Ritsu, curated Presets, or Custom dark/light seed colors, and toggle surface tint.',
        },
        {
          heading: 'Import & Export',
          body: 'Export or restore Play Data (JSON backups, CSV export, Delete all scores) and Configurations (single or bundled game config JSON files).',
        },
        {
          heading: 'Custom App Icon',
          body: 'Upload an image to use as your local browser tab/bookmark icon.',
        },
      ],
    };
  }
  if (pathname.startsWith('/debug')) {
    return {
      title: 'Debug Tools Help',
      intro: 'Developer utilities for inspecting IndexedDB tables, repairing score rows, and benchmarking OCR.',
      items: [
        {
          heading: 'Local Only',
          body: 'Changes made here affect only your browser’s local IndexedDB storage. Export a JSON backup under Options → Import & Export before testing destructive actions.',
        },
      ],
    };
  }
  return {
    title: 'Scores Help',
    intro: 'Browse, search, edit, and analyze your rhythm game scores stored locally in IndexedDB.',
    items: [
      {
        heading: 'Search, Sort & Filter',
        body: 'Search by song or game name, then open Filter & Sort to pick sort order, direction, games, difficulty, rank, or minimum accuracy.',
      },
      {
        heading: 'Master-Detail Layout',
        body: 'On desktop, selecting a score shows its full breakdown inline on the right. On mobile, tapping a card opens its detail view.',
      },
      {
        heading: 'Quick Import',
        body: 'Use Import in the bottom bar (or press Ctrl+V anywhere) to OCR new screenshots, or click Add score for manual entry.',
      },
    ],
  };
}

export default function HelpDialog({ onClose }: { onClose: () => void }) {
  const { pathname } = useLocation();
  const ref = useRef<HTMLDialogElement>(null);
  const topic = topicForPath(pathname);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="ritsu"
      aria-label={topic.title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <h2 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <MaterialIcon name="help" />
          <span>{topic.title}</span>
        </h2>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <MaterialIcon name="close" />
        </button>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>{topic.intro}</p>
      {topic.items.map((item) => (
        <div key={item.heading} style={{ marginBottom: 12 }}>
          <strong style={{ display: 'block', marginBottom: 2 }}>{item.heading}</strong>
          <p className="muted" style={{ margin: 0 }}>{item.body}</p>
        </div>
      ))}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn primary" onClick={onClose}>Got it</button>
      </div>
    </dialog>
  );
}
