import { useEffect, useState, type ReactNode } from 'react';
import { useScoreSnapshot } from '../lib/db/scoreCache.ts';
import { MaterialIcon } from './Icon.tsx';

/** Object URL for a blob, revoked when it changes or unmounts. */
function useBlobUrl(icon: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!icon) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(icon);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [icon]);
  return url;
}

function IconView({
  icon,
  label,
  size,
  fallback,
}: {
  icon: Blob | null;
  label: string;
  size: number;
  fallback?: ReactNode;
}) {
  const url = useBlobUrl(icon);
  if (url) {
    return (
      <img
        src={url}
        alt={label}
        width={size}
        height={size}
        style={{ width: size, height: size, borderRadius: 8, border: '1px solid var(--line)', objectFit: 'cover', flex: 'none' }}
      />
    );
  }
  return (
    <span className="thumb" aria-hidden style={size !== 73 ? { width: size, height: size } : undefined}>
      {fallback ?? <MaterialIcon name="videogame_asset" size={Math.round(size * 0.52)} />}
    </span>
  );
}

/**
 * Game logo thumbnail with initials fallback (same 73px card look).
 * Pass `icon` when the caller already has the config row (ConfigsPage); otherwise
 * the shared score snapshot supplies it (P-08) — no per-card IndexedDB query.
 */
export function GameIcon({
  configId,
  label,
  size = 73,
  fallback,
  icon,
}: {
  configId: number;
  label: string;
  size?: number;
  fallback?: ReactNode;
  icon?: Blob | null;
}) {
  if (icon !== undefined) return <IconView icon={icon} label={label} size={size} fallback={fallback} />;
  return <CachedGameIcon configId={configId} label={label} size={size} fallback={fallback} />;
}

function CachedGameIcon({
  configId,
  label,
  size,
  fallback,
}: {
  configId: number;
  label: string;
  size: number;
  fallback?: ReactNode;
}) {
  const snapshot = useScoreSnapshot();
  const icon = snapshot?.configs.find((config) => config.id === configId)?.displayIcon ?? null;
  return <IconView icon={icon} label={label} size={size} fallback={fallback} />;
}

/** Downscale an uploaded image to a small PNG blob for IndexedDB storage. */
export async function fileToIconBlob(f: File, max = 256): Promise<Blob> {
  const bmp = await createImageBitmap(f);
  try {
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
    if (!blob) throw new Error('Could not process image');
    return blob;
  } finally {
    bmp.close();
  }
}
