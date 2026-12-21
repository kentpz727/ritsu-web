import { describe, expect, it } from 'vitest';
import { extractExifTimestamp, getImagePlayTimestamp } from '../../src/lib/imageTimestamp.ts';

function buildTiff(dateTimeOriginal: string, offset?: string): Uint8Array {
  const dtBytes = new TextEncoder().encode(`${dateTimeOriginal}\0`);
  const offBytes = offset ? new TextEncoder().encode(`${offset}\0`) : new Uint8Array(0);
  // Header (8) + IFD0 (2 + 12 + 4 = 18) + ExifIFD (2 + N*12 + 4) + strings
  const exifEntries = offset ? 2 : 1;
  const ifd0Offset = 8;
  const exifIfdOffset = ifd0Offset + 18;
  const strOffset = exifIfdOffset + 2 + exifEntries * 12 + 4;
  const total = strOffset + dtBytes.length + offBytes.length;
  const buf = new Uint8Array(total);
  const v = new DataView(buf.buffer);

  // Little-endian TIFF header
  buf[0] = 0x49; buf[1] = 0x49;
  v.setUint16(2, 42, true);
  v.setUint32(4, ifd0Offset, true);

  // IFD0: 1 entry pointing to ExifIFD (0x8769)
  v.setUint16(ifd0Offset, 1, true);
  v.setUint16(ifd0Offset + 2, 0x8769, true);
  v.setUint16(ifd0Offset + 4, 4, true); // LONG
  v.setUint32(ifd0Offset + 6, 1, true);
  v.setUint32(ifd0Offset + 10, exifIfdOffset, true);

  // ExifIFD
  v.setUint16(exifIfdOffset, exifEntries, true);
  let e = exifIfdOffset + 2;
  v.setUint16(e, 0x9003, true); // DateTimeOriginal
  v.setUint16(e + 2, 2, true); // ASCII
  v.setUint32(e + 4, dtBytes.length, true);
  v.setUint32(e + 8, strOffset, true);
  buf.set(dtBytes, strOffset);
  e += 12;

  if (offset) {
    const offPtr = strOffset + dtBytes.length;
    v.setUint16(e, 0x9011, true); // OffsetTimeOriginal
    v.setUint16(e + 2, 2, true);
    v.setUint32(e + 4, offBytes.length, true);
    v.setUint32(e + 8, offPtr, true);
    buf.set(offBytes, offPtr);
  }
  return buf;
}

function wrapJpegExif(tiff: Uint8Array): ArrayBuffer {
  const payloadLen = 6 + tiff.length;
  const segLen = 2 + payloadLen;
  const out = new Uint8Array(2 + 2 + segLen + 2);
  const v = new DataView(out.buffer);
  out[0] = 0xff; out[1] = 0xd8; // SOI
  out[2] = 0xff; out[3] = 0xe1; // APP1
  v.setUint16(4, segLen, false);
  out.set(new TextEncoder().encode('Exif\0\0'), 6);
  out.set(tiff, 12);
  out[out.length - 2] = 0xff; out[out.length - 1] = 0xd9; // EOI
  return out.buffer;
}

function wrapPngChunk(type: string, data: Uint8Array): ArrayBuffer {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const out = new Uint8Array(sig.length + 12 + data.length);
  const v = new DataView(out.buffer);
  out.set(sig, 0);
  v.setUint32(8, data.length, false);
  out.set(new TextEncoder().encode(type), 12);
  out.set(data, 16);
  return out.buffer;
}

function wrapWebpExif(tiff: Uint8Array): ArrayBuffer {
  const pad = tiff.length & 1;
  const out = new Uint8Array(12 + 8 + tiff.length + pad);
  const v = new DataView(out.buffer);
  out.set(new TextEncoder().encode('RIFF'), 0);
  v.setUint32(4, out.length - 8, true);
  out.set(new TextEncoder().encode('WEBP'), 8);
  out.set(new TextEncoder().encode('EXIF'), 12);
  v.setUint32(16, tiff.length, true);
  out.set(tiff, 20);
  return out.buffer;
}

describe('imageTimestamp', () => {
  it('reads JPEG DateTimeOriginal with timezone offset', () => {
    const buf = wrapJpegExif(buildTiff('2026:12:20 14:30:45', '+08:00'));
    expect(extractExifTimestamp(buf)).toBe(Date.UTC(2026, 11, 20, 6, 30, 45));
  });

  it('reads JPEG DateTimeOriginal as local time when no offset is present', () => {
    const buf = wrapJpegExif(buildTiff('2026:12:20 14:30:45'));
    expect(extractExifTimestamp(buf)).toBe(new Date(2026, 11, 20, 14, 30, 45).getTime());
  });

  it('reads PNG eXIf chunk', () => {
    const buf = wrapPngChunk('eXIf', buildTiff('2026:11:05 09:15:00', '+00:00'));
    expect(extractExifTimestamp(buf)).toBe(Date.UTC(2026, 10, 5, 9, 15, 0));
  });

  it('reads WebP EXIF chunk', () => {
    const buf = wrapWebpExif(buildTiff('2026:10:01 01:02:03', '+00:00'));
    expect(extractExifTimestamp(buf)).toBe(Date.UTC(2026, 9, 1, 1, 2, 3));
  });

  it('returns null for images without EXIF metadata', () => {
    const empty = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer;
    expect(extractExifTimestamp(empty)).toBeNull();
  });

  it('falls back to file.lastModified when EXIF is absent', async () => {
    const lastModified = 1_700_000_000_000;
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'shot.jpg', {
      type: 'image/jpeg',
      lastModified,
    });
    expect(await getImagePlayTimestamp(file)).toBe(lastModified);
  });
});
