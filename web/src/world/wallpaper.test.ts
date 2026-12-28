import { describe, expect, it } from 'vitest';
import { parseWallpaper } from './wallpaper';

describe('Garden mood', () => {
  it('reads the colour and the rows of the pattern', () => {
    expect(parseWallpaper('0;0;4;85;80;150;1;2;200;320;180;160;0;255;255;255;0;')).toEqual({
      colour: 'rgb(85, 80, 150)',
      rows: [{ w: 320, h: 200 }, { w: 160, h: 180 }],
    });
    expect(parseWallpaper('0;0;4;85;80;150;0;0;')).toEqual({ colour: 'rgb(85, 80, 150)', rows: [] });
    expect(parseWallpaper('')).toBeNull();
  });
});
