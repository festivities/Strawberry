import { describe, expect, it } from 'vitest';
import type { AssetCache } from '../net/cache';
import { decodeFootprintIcon } from '../net/gardenWs';
import { pbBytes, pbConcat, pbString, pbVarint } from '../net/proto';
import { imageMime } from '../world/interior';
import type { AnSymbol } from './aniproj';
import { EffectSet, discCropBox, listedPictures } from './effects';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeSymbolMap(imageName: string): Map<string, AnSymbol> {
  return new Map([
    [
      '61_footstamp_visitor_r',
      {
        name: '61_footstamp_visitor_r',
        totalFrames: 60,
        frameTimeMs: 30,
        layers: [
          {
            index: 0,
            procs: [
              {
                key: 0,
                props: [
                  {
                    frame: 0,
                    sym: imageName,
                    keep: 59,
                    blend: 0,
                    px: 0,
                    py: 0,
                    bx: 0,
                    by: 0,
                    rot: 0,
                    cr: 255,
                    cg: 255,
                    cb: 255,
                    ca: 255,
                    interp: null,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  ]);
}

function fakeCtx(): { ctx: CanvasRenderingContext2D; drawn: HTMLImageElement[] } {
  const drawn: HTMLImageElement[] = [];
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    save() {},
    restore() {},
    transform() {},
    drawImage(img: HTMLImageElement) {
      drawn.push(img);
    },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, drawn };
}

const makeImg = (tag: string) => ({ naturalWidth: 90, naturalHeight: 90, alt: tag } as unknown as HTMLImageElement);
const encodeTag = (tag: string) => new TextEncoder().encode(tag).buffer;

describe('pictures of an animation file', () => {
  it("are where the file says, also in the server's own folder", () => {
    const xml = '<PNGS><png path="./mainhome_button/a.png" /><png path="./-cherry/b.png" /><png path="../../x.png" /></PNGS>';
    expect([...listedPictures(xml, 'mainhome_button.aniproj')]).toEqual([['a.png', 'mainhome_button/a.png'], ['b.png', '-cherry/b.png']]);
    expect(listedPictures('<png path="./c.png" />', 'avatar_effect/c.aniproj').get('c.png')).toBe('avatar_effect/c.png');
  });

  it('prevents draw() from fetching default foot_stamp_node.png while replace() is pending', async () => {
    const requested: string[] = [];
    const pending = new Map<string, ReturnType<typeof deferred<ArrayBuffer>>>();
    const cache = {
      fetchBuffer(url: string) {
        requested.push(url);
        const d = deferred<ArrayBuffer>();
        pending.set(url, d);
        return d.promise;
      },
    } as unknown as AssetCache;

    const fx = new EffectSet(cache, () => 'cdn.example.org', 'icon_effect.aniproj', 'icon_effect/', (p) => `/${p}`, {
      parse: () => fakeSymbolMap('foot_stamp_node.png'),
      decode: async (b) => makeImg(new TextDecoder().decode(b)),
      disc: async (img, size, headCrop) => makeImg(`${img.alt}:disc${size}:${headCrop}`),
    });

    // 1. Kick off replace() for a visitor's profile picture (must stay off CDN!)
    const rep = fx.replace('foot_stamp_node.png', '/lineplay/pr/77_1798500000', 90);
    expect(requested).toEqual(['/lineplay/pr/77_1798500000']);

    // 2. draw() loads icon_effect.aniproj, then evaluates foot_stamp_node.png while replace() is still in flight.
    const { ctx, drawn } = fakeCtx();
    fx.draw(ctx, '61_footstamp_visitor_r', 0);
    pending.get('https://cdn.example.org/icon_effect.aniproj')!.resolve(encodeTag('<ANIMATIONS />'));
    await Promise.resolve();
    await Promise.resolve();

    fx.draw(ctx, '61_footstamp_visitor_r', 30);
    // Must NOT have started a competing fetch for default icon_effect/foot_stamp_node.png!
    expect(requested).toEqual(['/lineplay/pr/77_1798500000', 'https://cdn.example.org/icon_effect.aniproj']);
    expect(drawn).toHaveLength(0);

    // 3. Visitor photo finishes and draws cleanly.
    pending.get('/lineplay/pr/77_1798500000')!.resolve(encodeTag('visitor77'));
    expect(await rep).toBe(true);
    fx.draw(ctx, '61_footstamp_visitor_r', 60);
    expect(drawn.map((i) => i.alt)).toEqual(['visitor77:disc90:false']);
  });

  it('discards slower default or stale replace() completions so the newest photo always wins', async () => {
    const pending = new Map<string, ReturnType<typeof deferred<ArrayBuffer>>>();
    const cache = {
      fetchBuffer(url: string) {
        const d = deferred<ArrayBuffer>();
        pending.set(url, d);
        return d.promise;
      },
    } as unknown as AssetCache;

    const fx = new EffectSet(cache, () => '', 'icon_effect.aniproj', 'icon_effect/', (p) => `/${p}`, {
      parse: () => fakeSymbolMap('foot_stamp_node.png'),
      decode: async (b) => makeImg(new TextDecoder().decode(b)),
      disc: async (img, size, headCrop) => makeImg(`${img.alt}:disc${size}:${headCrop}`),
    });

    const { ctx, drawn } = fakeCtx();
    // Default image() fetch begins first.
    fx.draw(ctx, '61_footstamp_visitor_r', 0);
    pending.get('/icon_effect.aniproj')!.resolve(encodeTag('<ANIMATIONS />'));
    await Promise.resolve();
    await Promise.resolve();
    fx.draw(ctx, '61_footstamp_visitor_r', 30);
    expect(pending.has('/icon_effect/foot_stamp_node.png')).toBe(true);

    // Visitor A replaces, then visitor B replaces before A or default finish.
    const repA = fx.replace('foot_stamp_node.png', '/lineplay/pr/1_100', 90);
    const repB = fx.replace('foot_stamp_node.png', '/cherry/avatar/2-abc.png', 90, { headCrop: true });

    // B finishes first, then A, then default placeholder finishes last!
    pending.get('/cherry/avatar/2-abc.png')!.resolve(encodeTag('visitorB'));
    expect(await repB).toBe(true);
    pending.get('/lineplay/pr/1_100')!.resolve(encodeTag('visitorA'));
    expect(await repA).toBe(true);
    pending.get('/icon_effect/foot_stamp_node.png')!.resolve(encodeTag('blankDefault'));
    await Promise.resolve();
    await Promise.resolve();

    fx.draw(ctx, '61_footstamp_visitor_r', 60);
    expect(drawn.map((i) => i.alt)).toEqual(['visitorB:disc90:true']);

    // clear() cancels a pending replacement too.
    const repC = fx.replace('foot_stamp_node.png', '/lineplay/pr/3_300', 90);
    fx.clear('foot_stamp_node.png');
    pending.get('/lineplay/pr/3_300')!.resolve(encodeTag('visitorC'));
    await repC;
    drawn.length = 0;
    fx.draw(ctx, '61_footstamp_visitor_r', 90);
    expect(drawn).toHaveLength(0);
  });

  it('crops head circle for Cherry whole-body renders and centers cover crop otherwise', () => {
    expect(discCropBox(150, 150, false)).toEqual({ sx: 0, sy: 0, sw: 150, sh: 150 });
    expect(discCropBox(200, 100, false)).toEqual({ sx: 50, sy: 0, sw: 100, sh: 100 });
    const head = discCropBox(260, 260, true);
    expect(head.sx).toBeCloseTo(49.4, 1);
    expect(head.sy).toBeCloseTo(16.9, 1);
    expect(head.sw).toBeCloseTo(158.6, 1);
    expect(head.sh).toBeCloseTo(158.6, 1);
  });

  it('sniffs PNG, JPEG, WebP and GIF magic bytes cleanly for Safari decoding', () => {
    expect(imageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe('image/png');
    expect(imageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(imageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
    expect(imageMime(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe('image/gif');
  });

  it('decodes FootprintIconInfo lastAid along with profile field 4 or obs field 6', () => {
    const withPhoto = pbConcat(
      pbVarint(1, 1),
      pbVarint(2, 3),
      pbBytes(3, pbConcat(pbVarint(1, 9001), pbString(2, 'Alice'), pbString(4, '/lineplay/pr/9001_1798500000'))),
      pbVarint(4, 1798600000),
    );
    expect(decodeFootprintIcon(withPhoto)).toEqual({
      viewIcon: true,
      newCount: 3,
      lastAid: '9001',
      photo: '/lineplay/pr/9001_1798500000',
      resetUnix: 1798600000,
    });

    const withoutPhoto = pbConcat(
      pbVarint(1, 1),
      pbVarint(2, 1),
      pbBytes(3, pbConcat(pbVarint(1, 9002), pbString(2, 'Bob'), pbString(5, 'profilebg/12.jpg'))),
      pbVarint(4, 1798600000),
    );
    expect(decodeFootprintIcon(withoutPhoto)).toEqual({
      viewIcon: true,
      newCount: 1,
      lastAid: '9002',
      photo: '',
      resetUnix: 1798600000,
    });

    const obsOnly = pbConcat(
      pbVarint(1, 1),
      pbVarint(2, 2),
      pbBytes(3, pbConcat(pbVarint(1, 9003), pbString(6, '/lineplay/pr/9003_1798500001'))),
    );
    expect(decodeFootprintIcon(obsOnly)).toMatchObject({
      lastAid: '9003',
      photo: '/lineplay/pr/9003_1798500001',
    });
  });
});
