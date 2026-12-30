import { describe, expect, it } from 'vitest';
import { parseArtsItem } from './artsitem';
import { anInterp, evaluateAniprojSymbol, type AnSymbol } from './aniproj';
import { applyTwoToneDyePixels } from './colors';

describe('artsitem & two-tone dye math', () => {
  it('parses a dress v3 dyed item with parts and sAniParts', () => {
    // id;hasAnim;slot;hairMask;ver=3;dyed=1;def1;def2;partCount=1;
    // anchor=2;z=170;c=0;d=0;x=12.5;y=30.5;name=0_0.png;flip=2;partSlot=0;aniCnt=1;
    // symIdx=3;unused=0;aniZ=5;angle=15;scale=1;alpha=255;dx=4;dy=-2
    const raw = '225001650;1;50;5;3;1;0;0;1;2;170;0;0;12.5;30.5;0_0.png;2;0;1;3;0;5;15;1;255;4;-2';
    const item = parseArtsItem(225001650, raw);
    expect(item).not.toBeNull();
    expect(item?.kind).toBe('dress');
    expect(item?.slot).toBe(50);
    expect(item?.hairMask).toBe(5);
    expect(item?.dyed).toBe(true);
    expect(item?.parts.length).toBe(1);
    expect(item?.parts[0].anchor).toBe(2);
    expect(item?.parts[0].flip).toBe(2);
    expect(item?.parts[0].anis[0]).toEqual({
      symbol: 'IA_3',
      aniZ: 5,
      angle: 15,
      dx: 4,
      dy: -2,
    });
    expect(item?.actions).toEqual([]);
    expect(item?.actionFiles).toEqual([]);
  });

  it('parses dress v1, v2, and v3 custom action states (appending 289) and actionFiles after hasAnim PNGs', () => {
    // V3 dress item with hasAnim=1, 1 front part, 1 back part, 2 hasAnim PNGs, actions=[1, 2], 3 action files
    const v3 =
      '225304416;1;2;0;3;0;0;0;' +
      '1;2;170;0;0;0;0;0_0.png;0;0;0;' +
      '1;2;170;0;0;0;0;b0_0.png;0;0;0;' +
      '2;s_01.png;s_02.png;' +
      '2;1;2;' +
      '3;h_f_idle_action.avb;h_f_idle_action.avc;225304416_fx.aniproj;';
    const parsedV3 = parseArtsItem(225304416, v3);
    expect(parsedV3?.actions).toEqual([1, 2, 289]);
    expect(parsedV3?.actionFiles).toEqual(['h_f_idle_action.avb', 'h_f_idle_action.avc', '225304416_fx.aniproj']);

    // V2 dress item (wide=1) with hasAnim=0, actions=[1] -> implicitly appends 289
    const v2 =
      '225200001;0;50;0;2;' +
      '1;2;170;0;0;0;0;0_0.png;0;0;' +
      '0;' +
      '1;1;' +
      '2;h_f_idle_action.avb;h_f_action_preview_action.avb;';
    const parsedV2 = parseArtsItem(225200001, v2);
    expect(parsedV2?.actions).toEqual([1, 289]);
    expect(parsedV2?.actionFiles).toEqual(['h_f_idle_action.avb', 'h_f_action_preview_action.avb']);

    // V1 dress item (wide=0) with actions=[1, 2, 289] (must not duplicate 289)
    const v1 =
      '225100001;0;2;0;1;' +
      '0;0;' +
      '3;1;2;289;' +
      '1;h_f_idle_action.avb;';
    const parsedV1 = parseArtsItem(225100001, v1);
    expect(parsedV1?.actions).toEqual([1, 2, 289]);
    expect(parsedV1?.actionFiles).toEqual(['h_f_idle_action.avb']);
  });

  it('evaluates cc2ToneShader_Dye_frag pixel shader cleanly', () => {
    // 2x1 white sprite: pixel 0 has pure red mask (tone 0), pixel 1 has pure blue mask (original art)
    const src = new Uint8ClampedArray([255, 255, 255, 255, 200, 100, 50, 255]);
    const mask = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]);
    const out = applyTwoToneDyePixels(src, mask, 2, 1, 2, 1, [
      { colorCode: '#FF8000', transparency: 0 },
      { colorCode: '#00FF00', transparency: 0 },
    ]);
    expect(Array.from(out.slice(0, 4))).toEqual([255, 128, 0, 255]);
    expect(Array.from(out.slice(4, 8))).toEqual([200, 100, 50, 255]);
  });

  it('interpolates ArtsSb easing curves accurately', () => {
    expect(anInterp(0, 10, 30, 0.5)).toBeCloseTo(20);
    expect(anInterp(3, 0, 100, 0.5)).toBeCloseTo(25);
    expect(anInterp(4, 0, 100, 0.5)).toBeCloseTo(75);
  });
});

describe('.aniproj frames', () => {
  it('keeps a one-frame picture visible between whole frames', () => {
    const prop = { frame: 0, sym: 'rod.png', keep: 0, blend: 0, px: 0, py: 0, bx: 0, by: 0, rot: 0, cr: 255, cg: 255, cb: 255, ca: 255, interp: null };
    const still: AnSymbol = { name: 'hold', totalFrames: 1, frameTimeMs: 30, layers: [{ index: 0, procs: [{ key: 0, props: [prop] }] }] };
    for (const ms of [0, 10, 29, 31, 1000.5]) {
      expect(evaluateAniprojSymbol(new Map([['hold', still]]), 'hold', ms).map((d) => d.imageName)).toEqual(['rod.png']);
    }
  });
});
