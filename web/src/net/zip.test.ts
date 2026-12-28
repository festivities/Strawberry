import { expect, it } from 'vitest';
import { unzipStored } from './zip';

it('reads stored files past their extra fields', () => {
  const zip = Uint8Array.from(atob('UEsDBBQAAAAAAAAAIVw3JKA3BQAAAAUAAAANAAYAdm9pY2VfMDAxLm9nZwECAgBhYk9nZ1MxUEsDBBQAAAAAAAAAIVwt0x8NCAAAAAgAAAANAAYAdm9pY2VfMDAyLm9nZwECAgBhYk9nZ1MtdHdvUEsBAhQAFAAAAAAAAAAhXDckoDcFAAAABQAAAA0ABgAAAAAAAAAAAIABAAAAAHZvaWNlXzAwMS5vZ2cBAgIAYWJQSwECFAAUAAAAAAAAACFcLdMfDQgAAAAIAAAADQAGAAAAAAAAAAAAgAE2AAAAdm9pY2VfMDAyLm9nZwECAgBhYlBLBQYAAAAAAgACAIIAAABvAAAAAAA='), (c) => c.charCodeAt(0)).buffer;
  const text = [...unzipStored(zip)].map(([name, data]) => [name, new TextDecoder().decode(data)]);
  expect(text).toEqual([
    ['voice_001.ogg', 'OggS1'],
    ['voice_002.ogg', 'OggS-two'],
  ]);
  expect(unzipStored(new ArrayBuffer(4)).size).toBe(0);
});
