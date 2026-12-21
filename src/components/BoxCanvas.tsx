import { useState, type KeyboardEventHandler, type PointerEventHandler, type RefObject } from 'react';
import type { OcrRect } from '../lib/config/types.ts';

interface BoxCanvasProps {
  img: HTMLImageElement | null;
  sel: string;
  rect: OcrRect;
  cursor: string;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  canEyedrop?: boolean;
  onSampleColor?: PointerEventHandler<HTMLCanvasElement>;
  onKeyDown: KeyboardEventHandler<HTMLCanvasElement>;
  onPointerDown: PointerEventHandler<HTMLCanvasElement>;
  onPointerMove: PointerEventHandler<HTMLCanvasElement>;
  onEndDrag: PointerEventHandler<HTMLCanvasElement>;
}

/** The screenshot overlay canvas plus its keyboard/pointer wiring (P-10). */
export function BoxCanvas({
  img,
  sel,
  rect,
  cursor,
  canvasRef,
  canEyedrop = false,
  onSampleColor,
  onKeyDown,
  onPointerDown,
  onPointerMove,
  onEndDrag,
}: BoxCanvasProps) {
  const [zoom, setZoom] = useState(1);
  const [mode, setMode] = useState<'pan' | 'edit' | 'eyedrop'>(() =>
    window.matchMedia('(pointer: coarse)').matches ? 'pan' : 'edit',
  );
  const activeMode = mode === 'eyedrop' && !canEyedrop ? 'edit' : mode;
  const editing = activeMode === 'edit';
  const eyedropping = activeMode === 'eyedrop';

  return (
    <div style={{ marginTop: 12 }}>
      {img ? (
        <>
          <div className="row canvas-toolbar">
            <label>
              Zoom
              <select className="input" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
                <option value={1}>Fit width</option>
                <option value={1.5}>150%</option>
                <option value={2}>200%</option>
                <option value={3}>300%</option>
              </select>
            </label>
            <div className="row canvas-modes" role="group" aria-label="Canvas mode">
              <button className="btn" aria-pressed={activeMode === 'pan'} onClick={() => setMode('pan')}>Pan</button>
              <button className="btn" aria-pressed={editing} onClick={() => setMode('edit')}>Edit boxes</button>
              {canEyedrop && (
                <button
                  className="btn"
                  aria-pressed={eyedropping}
                  title="Tap the screenshot to sample the target color for this boolean field"
                  onClick={() => setMode('eyedrop')}
                >
                  Eyedrop
                </button>
              )}
            </div>
          </div>
          <div className="canvas-viewport" role="region" aria-label="Screenshot preview" tabIndex={editing ? undefined : 0}>
            <canvas
              ref={canvasRef}
              className="editor-canvas"
              width={img.naturalWidth}
              height={img.naturalHeight}
              style={{
                width: `${zoom * 100}%`,
                cursor: eyedropping ? 'crosshair' : editing ? cursor : undefined,
                touchAction: editing || eyedropping ? 'none' : 'auto',
              }}
              tabIndex={editing ? 0 : undefined}
              role={editing ? 'application' : 'img'}
              aria-label={editing
                ? `OCR box editor. Selected box ${sel}, x ${rect.x.toFixed(3)}, y ${rect.y.toFixed(3)}, width ${rect.w.toFixed(3)}, height ${rect.h.toFixed(3)}.`
                : eyedropping
                  ? 'Eyedropper active. Click screenshot to sample target color.'
                  : 'Screenshot with OCR boxes'}
              aria-describedby={editing ? 'editor-keyboard-help editor-selected-status' : undefined}
              aria-keyshortcuts={editing ? 'ArrowUp ArrowDown ArrowLeft ArrowRight Control+ArrowUp Control+ArrowDown Control+ArrowLeft Control+ArrowRight' : undefined}
              onKeyDown={editing ? onKeyDown : undefined}
              onPointerDown={eyedropping ? onSampleColor : editing ? onPointerDown : undefined}
              onPointerMove={editing ? onPointerMove : undefined}
              onPointerUp={editing ? onEndDrag : undefined}
              onPointerCancel={editing ? onEndDrag : undefined}
              onLostPointerCapture={editing ? onEndDrag : undefined}
            />
          </div>
        </>
      ) : (
        <p className="muted">No screenshot selected.</p>
      )}
    </div>
  );
}
