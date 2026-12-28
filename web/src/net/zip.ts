/** Files of a ZIP that stores them uncompressed (the butler voice packs), by name. */
export function unzipStored(zip: ArrayBuffer): Map<string, ArrayBuffer> {
  const v = new DataView(zip);
  const files = new Map<string, ArrayBuffer>();
  let end = zip.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return files;
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0 && at + 46 <= zip.byteLength && v.getUint32(at, true) === 0x02014b50; n--) {
    const stored = v.getUint16(at + 10, true) === 0;
    const size = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(zip, at + 46, nameLen));
    // The local header has its own extra field, so the data start is read from there.
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    if (stored) files.set(name, zip.slice(start, start + size));
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files;
}
