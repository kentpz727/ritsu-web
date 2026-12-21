/**
 * Lightweight, dependency-free EXIF capture timestamp reader for JPEG, PNG, and WebP.
 * Falls back to `file.lastModified || Date.now()` when metadata is missing or unreadable.
 */

const READ_LIMIT_BYTES = 256 * 1024;
const FULL_SCAN_LIMIT_BYTES = 20 * 1024 * 1024;
const EXIF_DATETIME_RE = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const EXIF_OFFSET_RE = /^([+-])(\d{2}):(\d{2})$/;

function readAscii(view: DataView, offset: number, length: number): string {
  const end = Math.min(view.byteLength, offset + length);
  let out = '';
  for (let i = offset; i < end; i++) {
    const c = view.getUint8(i);
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

function parseExifDate(dateStr: string, offsetStr?: string): number | null {
  const m = EXIF_DATETIME_RE.exec(dateStr.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  if (year < 1970 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const calCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    calCheck.getUTCFullYear() !== year ||
    calCheck.getUTCMonth() !== month - 1 ||
    calCheck.getUTCDate() !== day
  ) {
    return null;
  }
  if (offsetStr) {
    const om = EXIF_OFFSET_RE.exec(offsetStr.trim());
    if (om) {
      const sign = om[1] === '+' ? 1 : -1;
      const offsetMs = sign * (Number(om[2]) * 60 + Number(om[3])) * 60_000;
      const ts = Date.UTC(year, month - 1, day, hour, minute, second) - offsetMs;
      return Number.isFinite(ts) ? ts : null;
    }
  }
  const ts = new Date(year, month - 1, day, hour, minute, second).getTime();
  return Number.isFinite(ts) ? ts : null;
}

function readTiffAsciiValue(view: DataView, tiffStart: number, entryOffset: number, le: boolean): string | null {
  const type = view.getUint16(entryOffset + 2, le);
  const count = view.getUint32(entryOffset + 4, le);
  if (type !== 2 || count === 0 || count > 64) return null; // 2 = ASCII
  const valueOffset = count <= 4 ? entryOffset + 8 : tiffStart + view.getUint32(entryOffset + 8, le);
  if (valueOffset < 0 || valueOffset + count > view.byteLength) return null;
  return readAscii(view, valueOffset, count);
}

function parseIfd(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  le: boolean,
): {
  dateTime?: string;
  dateTimeOriginal?: string;
  dateTimeDigitized?: string;
  offsetTime?: string;
  offsetOriginal?: string;
  offsetDigitized?: string;
  exifIfdPtr?: number;
} {
  const out: {
    dateTime?: string;
    dateTimeOriginal?: string;
    dateTimeDigitized?: string;
    offsetTime?: string;
    offsetOriginal?: string;
    offsetDigitized?: string;
    exifIfdPtr?: number;
  } = {};
  const absIfd = tiffStart + ifdOffset;
  if (absIfd + 2 > view.byteLength) return out;
  const count = view.getUint16(absIfd, le);
  for (let i = 0; i < count; i++) {
    const entry = absIfd + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, le);
    if (tag === 0x0132) out.dateTime = readTiffAsciiValue(view, tiffStart, entry, le) ?? undefined;
    else if (tag === 0x9003) out.dateTimeOriginal = readTiffAsciiValue(view, tiffStart, entry, le) ?? undefined;
    else if (tag === 0x9004) out.dateTimeDigitized = readTiffAsciiValue(view, tiffStart, entry, le) ?? undefined;
    else if (tag === 0x9010) out.offsetTime = readTiffAsciiValue(view, tiffStart, entry, le) ?? undefined;
    else if (tag === 0x9011) out.offsetOriginal = readTiffAsciiValue(view, tiffStart, entry, le) ?? undefined;
    else if (tag === 0x9012) out.offsetDigitized = readTiffAsciiValue(view, tiffStart, entry, le) ?? undefined;
    else if (tag === 0x8769) out.exifIfdPtr = view.getUint32(entry + 8, le);
  }
  return out;
}

function parseTiffExif(view: DataView, tiffStart: number): number | null {
  if (tiffStart + 8 > view.byteLength) return null;
  const order = readAscii(view, tiffStart, 2);
  const le = order === 'II' ? true : order === 'MM' ? false : null;
  if (le === null) return null;
  if (view.getUint16(tiffStart + 2, le) !== 42) return null;
  const ifd0Offset = view.getUint32(tiffStart + 4, le);
  const ifd0 = parseIfd(view, tiffStart, ifd0Offset, le);
  let exif: ReturnType<typeof parseIfd> = {};
  if (ifd0.exifIfdPtr != null) {
    exif = parseIfd(view, tiffStart, ifd0.exifIfdPtr, le);
  }
  for (const [candidate, offset] of [
    [exif.dateTimeOriginal, exif.offsetOriginal],
    [exif.dateTimeDigitized, exif.offsetDigitized],
    [ifd0.dateTime, exif.offsetTime ?? ifd0.offsetTime],
  ] as const) {
    if (candidate) {
      const ts = parseExifDate(candidate, offset);
      if (ts != null) return ts;
    }
  }
  return null;
}

function parseJpeg(view: DataView): number | null {
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) return null;
  let pos = 2;
  while (pos + 4 <= view.byteLength) {
    if (view.getUint8(pos) !== 0xff) break;
    const marker = view.getUint8(pos + 1);
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    if (marker === 0xff) {
      pos++;
      continue;
    }
    const len = view.getUint16(pos + 2, false);
    if (len < 2 || pos + 2 + len > view.byteLength) break;
    if (marker === 0xe1 && len >= 8) {
      if (readAscii(view, pos + 4, 4) === 'Exif' && view.getUint8(pos + 8) === 0 && view.getUint8(pos + 9) === 0) {
        const ts = parseTiffExif(view, pos + 10);
        if (ts != null) return ts;
      }
    }
    pos += 2 + len;
  }
  return null;
}

function parsePng(view: DataView): number | null {
  if (view.byteLength < 8) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    if (view.getUint8(i) !== sig[i]) return null;
  }
  let pos = 8;
  while (pos + 12 <= view.byteLength) {
    const len = view.getUint32(pos, false);
    const type = readAscii(view, pos + 4, 4);
    const dataStart = pos + 8;
    if (dataStart + len > view.byteLength) break;
    if (type === 'eXIf') {
      const start = readAscii(view, dataStart, 4) === 'Exif' ? dataStart + 6 : dataStart;
      const ts = parseTiffExif(view, start);
      if (ts != null) return ts;
    }
    if (type === 'tEXt' && len > 14) {
      const kw = readAscii(view, dataStart, Math.min(len, 20));
      if (kw === 'Creation Time') {
        const valStart = dataStart + kw.length + 1;
        if (valStart < dataStart + len) {
          const parsed = Date.parse(readAscii(view, valStart, dataStart + len - valStart));
          if (Number.isFinite(parsed)) return parsed;
        }
      }
    }
    if (type === 'IEND') break;
    pos = dataStart + len + 4;
  }
  return null;
}

function parseWebp(view: DataView): number | null {
  if (view.byteLength < 12) return null;
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WEBP') return null;
  let pos = 12;
  while (pos + 8 <= view.byteLength) {
    const id = readAscii(view, pos, 4);
    const len = view.getUint32(pos + 4, true);
    const dataStart = pos + 8;
    if (dataStart + len > view.byteLength) break;
    if (id === 'EXIF') {
      const start = readAscii(view, dataStart, 4) === 'Exif' ? dataStart + 6 : dataStart;
      const ts = parseTiffExif(view, start);
      if (ts != null) return ts;
    }
    pos = dataStart + len + (len & 1);
  }
  return null;
}

/** Extract capture timestamp from JPEG/PNG/WebP EXIF bytes, or `null` if unavailable. */
export function extractExifTimestamp(buffer: ArrayBuffer): number | null {
  const view = new DataView(buffer);
  if (view.byteLength < 8) return null;
  if (view.getUint16(0, false) === 0xffd8) return parseJpeg(view);
  if (view.getUint8(0) === 0x89 && view.getUint8(1) === 0x50) return parsePng(view);
  if (readAscii(view, 0, 4) === 'RIFF') return parseWebp(view);
  return null;
}

/** Resolve the best play timestamp for an imported image file: EXIF capture time, then `lastModified`, then `Date.now()`. */
export async function getImagePlayTimestamp(file: File): Promise<number> {
  try {
    const slice = file.size > READ_LIMIT_BYTES ? file.slice(0, READ_LIMIT_BYTES) : file;
    const buf = await slice.arrayBuffer();
    const exif = extractExifTimestamp(buf);
    if (exif != null) return exif;
    // PNG/WebP can store eXIf/EXIF/tEXt chunks after image data past 256 KB.
    if (file.size > READ_LIMIT_BYTES && file.size <= FULL_SCAN_LIMIT_BYTES) {
      const fullBuf = await file.arrayBuffer();
      const fullExif = extractExifTimestamp(fullBuf);
      if (fullExif != null) return fullExif;
    }
  } catch {
    // Fall back to file timestamp on any read error.
  }
  return file.lastModified || Date.now();
}
