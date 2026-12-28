import { describe, expect, it } from 'vitest';
import { listedPictures } from './effects';

describe('pictures of an animation file', () => {
  it("are where the file says, also in the server's own folder", () => {
    const xml = '<PNGS><png path="./mainhome_button/a.png" /><png path="./-cherry/b.png" /><png path="../../x.png" /></PNGS>';
    expect([...listedPictures(xml, 'mainhome_button.aniproj')]).toEqual([['a.png', 'mainhome_button/a.png'], ['b.png', '-cherry/b.png']]);
    expect(listedPictures('<png path="./c.png" />', 'avatar_effect/c.aniproj').get('c.png')).toBe('avatar_effect/c.png');
  });
});
