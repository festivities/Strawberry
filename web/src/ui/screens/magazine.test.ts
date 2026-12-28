import { describe, expect, it } from 'vitest';
import { styleItems } from './magazine';

describe('Style Magazine', () => {
  it('keeps the own face only where the style brings no part of that kind', () => {
    const item = (itemCode: string) => ({ itemCode, inventorySeq: '1', dyeType: 0 });
    const style = { slotId: 1, bookmarkYn: false, styleName: '', itemDeleteYn: false, styleSlotItems: [item('CUEY000CB'), item('CUHA00004')] };
    const faces = [{ itemCode: 'CUEY0000Q' }, { itemCode: 'CUNO00006' }];
    expect(styleItems(style, faces).map((i) => i.itemCode)).toEqual(['CUNO00006', 'CUEY000CB', 'CUHA00004']);
  });
});
