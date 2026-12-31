/**
 * Minimal zero-dependency Protobuf wire encoder/decoder for LINE PLAY gateway agents
 * (Garden Agent 10, My Room Party Agent 4, Square Agent 15).
 * Uses BigInt for varints so 64-bit avatar IDs never lose precision in JS.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeVarint(val: number | bigint): Uint8Array {
  let n = typeof val === 'bigint' ? val : BigInt(Math.trunc(val));
  if (n < 0n) {
    n = BigInt.asUintN(64, n);
  }
  const bytes: number[] = [];
  while (n >= 0x80n) {
    bytes.push(Number((n & 0x7fn) | 0x80n));
    n >>= 7n;
  }
  bytes.push(Number(n));
  return new Uint8Array(bytes);
}

export function pbConcat(...chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

export function pbVarint(fieldNum: number, val: number | bigint): Uint8Array {
  return pbConcat(encodeVarint((BigInt(fieldNum) << 3n) | 0n), encodeVarint(val));
}

export function pbBytes(fieldNum: number, data: Uint8Array): Uint8Array {
  return pbConcat(
    encodeVarint((BigInt(fieldNum) << 3n) | 2n),
    encodeVarint(data.length),
    data,
  );
}

export function pbString(fieldNum: number, str: string): Uint8Array {
  return pbBytes(fieldNum, textEncoder.encode(str));
}

export interface PbField {
  fieldNum: number;
  wireType: number;
  varint: bigint;
  bytes: Uint8Array;
}

function readVarint(buf: Uint8Array, pos: number): [bigint, number] | null {
  let result = 0n;
  let shift = 0n;
  let i = pos;
  while (i < buf.length && shift < 70n) {
    const b = buf[i++];
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return [result, i];
    }
    shift += 7n;
  }
  return null;
}

export function pbScan(buf: Uint8Array, cb: (field: PbField) => void): void {
  let pos = 0;
  while (pos < buf.length) {
    const tagRes = readVarint(buf, pos);
    if (!tagRes) break;
    const [tag, afterTag] = tagRes;
    pos = afterTag;
    const fieldNum = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    if (fieldNum === 0) break;

    if (wireType === 0) {
      const valRes = readVarint(buf, pos);
      if (!valRes) break;
      const [v, nextPos] = valRes;
      pos = nextPos;
      cb({ fieldNum, wireType, varint: v, bytes: new Uint8Array(0) });
    } else if (wireType === 1) {
      if (pos + 8 > buf.length) break;
      const slice = buf.subarray(pos, pos + 8);
      pos += 8;
      cb({ fieldNum, wireType, varint: 0n, bytes: slice });
    } else if (wireType === 2) {
      const lenRes = readVarint(buf, pos);
      if (!lenRes) break;
      const [lnBig, dataStart] = lenRes;
      const ln = Number(lnBig);
      if (ln < 0 || dataStart + ln > buf.length) break;
      const slice = buf.subarray(dataStart, dataStart + ln);
      pos = dataStart + ln;
      cb({ fieldNum, wireType, varint: 0n, bytes: slice });
    } else if (wireType === 5) {
      if (pos + 4 > buf.length) break;
      const slice = buf.subarray(pos, pos + 4);
      pos += 4;
      cb({ fieldNum, wireType, varint: 0n, bytes: slice });
    } else {
      break;
    }
  }
}

export function pbDecodeString(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

export function pbFirstBigInt(buf: Uint8Array, fieldNum: number, fallback = 0n): bigint {
  let found = fallback;
  let seen = false;
  pbScan(buf, (f) => {
    if (!seen && f.fieldNum === fieldNum && f.wireType === 0) {
      found = f.varint;
      seen = true;
    }
  });
  return found;
}

export function pbFirstNumber(buf: Uint8Array, fieldNum: number, fallback = 0): number {
  return Number(pbFirstBigInt(buf, fieldNum, BigInt(fallback)));
}

export function pbFirstString(buf: Uint8Array, fieldNum: number, fallback = ''): string {
  let found = fallback;
  let seen = false;
  pbScan(buf, (f) => {
    if (!seen && f.fieldNum === fieldNum && f.wireType === 2) {
      found = pbDecodeString(f.bytes);
      seen = true;
    }
  });
  return found;
}

export function pbFirstBytes(buf: Uint8Array, fieldNum: number): Uint8Array | null {
  let found: Uint8Array | null = null;
  pbScan(buf, (f) => {
    if (!found && f.fieldNum === fieldNum && f.wireType === 2) {
      found = f.bytes;
    }
  });
  return found;
}

export function pbAllBytes(buf: Uint8Array, fieldNum: number): Uint8Array[] {
  const out: Uint8Array[] = [];
  pbScan(buf, (f) => {
    if (f.fieldNum === fieldNum && f.wireType === 2) {
      out.push(f.bytes);
    }
  });
  return out;
}

export function pbAllNumbers(buf: Uint8Array, fieldNum: number): number[] {
  const out: number[] = [];
  pbScan(buf, (f) => {
    if (f.fieldNum === fieldNum && f.wireType === 0) {
      out.push(Number(f.varint));
    } else if (f.fieldNum === fieldNum && f.wireType === 2) {
      let pos = 0;
      while (pos < f.bytes.length) {
        const res = readVarint(f.bytes, pos);
        if (!res) break;
        out.push(Number(res[0]));
        pos = res[1];
      }
    }
  });
  return out;
}
