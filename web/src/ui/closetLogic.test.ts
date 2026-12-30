import { describe, expect, it } from 'vitest';
import type { Places } from '../avatar/equip';
import type { ClosetInventoryItem, StyleSlot } from '../net/avatarApi';
import {
  buildStylingAvatarItems,
  buildWearingClosetList,
  buildWearingMakeupList,
  CLOSET_DEFAULT_DESCRIPT,
  CLOSET_RESET_OPTIONS,
  closetEquipPriority,
  closetFillerCount,
  closetSubTabs,
  FASHION_DEFAULT_DESCRIPT,
  FASHION_RESET_OPTIONS,
  fashionSubTabs,
  fashionUndressedCodes,
  filterClosetItems,
  filterMakeupItems,
  isClosetDirty,
  isFashionShopDirty,
  makeupEquipPriority,
  makeupSubTabs,
  outfitsDiffer,
  restoreOriginalFace,
  restoreSavedCloset,
  sortStyleSlots,
  stripUnownedBaseCodes,
  stylingGridCells,
  toggleClosetEquip,
  UNSAVED_LEAVE_MESSAGE,
  withPreviewBase,
} from './closetLogic';

const inv = (code: string, seq: number, dyeType = 0): ClosetInventoryItem => ({
  itemCode: code,
  invenSeq: String(seq),
  count: 1,
  price: 100,
  grade: 'NORMAL',
  dyeType,
});

describe('1:1 Closet / Makeup / Wearing / Styling logic', () => {
  it('exposes the exact 8 Closet.plist sub-tabs including the Wearing hanger icon', () => {
    const human = closetSubTabs(false);
    expect(human.map((t) => t.id)).toEqual(['ALL', 'HAIR', 'DRESS', 'TOP', 'BOTTOM', 'SHOES', 'ACC', 'WEARING']);
    expect(human[0].off).toBe('shop_imgtxt_all.png');
    expect(human[1].off).toBe('fashion_deco_02.png');
    expect(human[6].off).toBe('fashion_deco_07.png');
    expect(human[7]).toMatchObject({ id: 'WEARING', off: 'fashion_deco_08.png', on: 'fashion_deco_08_on.png' });

    const animal = closetSubTabs(true);
    expect(animal[1]).toMatchObject({
      id: 'HAIR',
      off: 'fashion_deco_02_deco_animal.png',
      on: 'fashion_deco_02_deco_anima_on.png',
    });

    const fHuman = fashionSubTabs(false);
    expect(fHuman.map((t) => t.id)).toEqual(['HAIR', 'DRESS', 'TOPS', 'BTTM', 'SHOE', 'ACC']);
    expect(fHuman[0]).toMatchObject({ off: 'fashion_deco_02.png', on: 'fashion_deco_02_on.png' });
    expect(fHuman[5]).toMatchObject({ off: 'fashion_deco_07.png', on: 'fashion_deco_07_on.png' });
    expect(fashionSubTabs(true)[0]).toMatchObject({
      id: 'HAIR',
      off: 'fashion_deco_02_deco_animal.png',
      on: 'fashion_deco_02_deco_anima_on.png',
    });
    expect(FASHION_DEFAULT_DESCRIPT).toBe('Dress yourself in all new styles');
  });

  it('exposes the exact Makeup sub-tabs (7 human / 5 animal) including Wearing', () => {
    const human = makeupSubTabs(false);
    expect(human.map((t) => t.id)).toEqual(['ALL', 'HE', 'EB', 'EY', 'NO', 'MO', 'WEARING']);
    expect(human[6]).toMatchObject({ off: 'closet_menutab_mface06_off.png', on: 'closet_menutab_mface06_on.png' });

    const animal = makeupSubTabs(true);
    expect(animal.map((t) => t.id)).toEqual(['ALL', 'EY', 'NO', 'MO', 'WEARING']);
    expect(animal[4]).toMatchObject({ off: 'closet_menutab_aface04_off.png', on: 'closet_menutab_aface04_on.png' });
  });

  it('filters Closet categories without leaking Makeup parts and merges AH+AE into Accessories', () => {
    const items = [
      inv('CUHE00001', 1), // face (Makeup)
      inv('CUEY00001', 2), // eyes (Makeup)
      inv('CUHA00001', 3), // hair
      inv('CUFE00001', 4), // hair/face effect (cat 56)
      inv('CUON00001', 5), // dress
      inv('CUTO00001', 6), // top
      inv('CUPA00001', 7), // bottom
      inv('CUSH00001', 8), // shoes
      inv('CAAH00001', 9), // hat/acc
      inv('CAAE00001', 10), // acc
    ];
    expect(filterClosetItems(items, 'ALL', false).map((i) => i.itemCode)).toEqual([
      'CUHA00001',
      'CUFE00001',
      'CUON00001',
      'CUTO00001',
      'CUPA00001',
      'CUSH00001',
      'CAAH00001',
      'CAAE00001',
    ]);
    expect(filterClosetItems(items, 'HAIR', false).map((i) => i.itemCode)).toEqual(['CUHA00001', 'CUFE00001']);
    expect(filterClosetItems(items, 'ACC', false).map((i) => i.itemCode)).toEqual(['CAAH00001', 'CAAE00001']);
    expect(filterMakeupItems(items, 'ALL', false).map((i) => i.itemCode)).toEqual(['CUHE00001', 'CUEY00001']);
    expect(filterMakeupItems(items, 'EY', false).map((i) => i.itemCode)).toEqual(['CUEY00001']);
  });

  it('sorts Wearing Closet items in exact NaClosetLayer::SetEquipList order (Hair -> Dress -> Top -> Bottom -> Shoes -> Acc)', () => {
    const inventory = [
      inv('CAAE00001', 1),
      inv('CUSH00001', 2),
      inv('CUPA00001', 3),
      inv('CUTO00001', 4),
      inv('CUON00001', 5),
      inv('CUHA00001', 6, 1),
      inv('CAAH00001', 7),
      inv('CUEY00001', 8), // Makeup item excluded from Closet Wearing
    ];
    const worn = ['CAAE00001', 'CUSH00001', 'CUPA00001', 'CUTO00001', 'CUON00001', 'CUHA00001', 'CAAH00001', 'CUEY00001'];
    const result = buildWearingClosetList(worn, inventory);
    expect(result.map((r) => r.itemCode)).toEqual([
      'CUHA00001',
      'CUON00001',
      'CUTO00001',
      'CUPA00001',
      'CUSH00001',
      'CAAE00001',
      'CAAH00001',
    ]);
    expect(result[0].dyeType).toBe(1);
    expect(closetEquipPriority('CUHA00001')).toBe(0);
    expect(closetEquipPriority('CUON00001')).toBe(1);
    expect(closetEquipPriority('CUTO00001')).toBe(2);
    expect(closetEquipPriority('CUPA00001')).toBe(3);
    expect(closetEquipPriority('CUSH00001')).toBe(4);
    expect(closetEquipPriority('CAAH00001')).toBe(5);
    expect(closetEquipPriority('CAAE00001')).toBe(5);
  });

  it('sorts Wearing Makeup items in exact NaClosetLayer::SetFaceEquipList order and excludes unowned basic face items', () => {
    const inventory = [inv('CUMO00099', 1), inv('CUEY00099', 2), inv('CUHE00099', 3)];
    const worn = ['CUMO00099', 'CUNO00001', 'CUEY00099', 'CUHE00099', 'CUHA00001'];
    const result = buildWearingMakeupList(worn, inventory, false);
    expect(result.map((r) => r.itemCode)).toEqual(['CUHE00099', 'CUEY00099', 'CUMO00099']);
    expect(makeupEquipPriority('CUHE00099')).toBe(0);
    expect(makeupEquipPriority('CUEB00099')).toBe(1);
    expect(makeupEquipPriority('CUEY00099')).toBe(2);
    expect(makeupEquipPriority('CUNO00099')).toBe(3);
    expect(makeupEquipPriority('CUMO00099')).toBe(4);
  });

  it('pads Closet grid to 8 cells minimum (4x2) and completes partial rows of 4', () => {
    expect(closetFillerCount(0)).toBe(8);
    expect(closetFillerCount(6)).toBe(2);
    expect(closetFillerCount(8)).toBe(0);
    expect(closetFillerCount(9)).toBe(3);
    expect(closetFillerCount(12)).toBe(0);
  });

  it('unequips Closet pieces and reverts Makeup parts back to basicFaceCodes on second tap', () => {
    const places: Places = new Map([
      ['CUON00001', 50],
      ['CAAE00001', 30],
    ]);
    const basic = ['CUHE00001', 'CUEB00001', 'CUEY00001', 'CUNO00001', 'CUMO00001'];
    const worn = ['CUHE00001', 'CUEY00099', 'CUHA00001', 'CUON00001', 'CAAE00001'];

    // Unequipping special eyes restores basic eyes
    expect(toggleClosetEquip('CUEY00099', worn, places, basic)).toEqual([
      'CUHE00001',
      'CUEY00001',
      'CUHA00001',
      'CUON00001',
      'CAAE00001',
    ]);
    // Unequipping hair or dress removes it
    expect(toggleClosetEquip('CUHA00001', worn, places, basic)).not.toContain('CUHA00001');
    expect(toggleClosetEquip('CUON00001', worn, places, basic)).not.toContain('CUON00001');
    // Resetting face restores original basic face while keeping clothes
    expect(restoreOriginalFace(worn, basic)).toContain('CUEY00001');
    expect(restoreOriginalFace(worn, basic)).toContain('CUON00001');
    expect(restoreOriginalFace(worn, basic)).not.toContain('CUEY00099');
  });

  it('matches exact original Closet default descriptions, reset prompts, and Styling sort modes', () => {
    expect(CLOSET_DEFAULT_DESCRIPT.closet).toBe('Dress yourself in all new styles');
    expect(CLOSET_DEFAULT_DESCRIPT.makeup).toBe('Special makeup for a special day!');
    expect(CLOSET_DEFAULT_DESCRIPT.styling).toBe('Show off your best styling!');
    expect(CLOSET_RESET_OPTIONS.closet[1]).toBe('Remove all hair and clothes');
    expect(CLOSET_RESET_OPTIONS.makeup[1]).toBe("your avatar's original face");
    expect(CLOSET_RESET_OPTIONS.styling[1]).toBe('Take off all items');

    const slots: StyleSlot[] = [
      { slotId: 1, bookmarkYn: false, styleName: 'First', styleSlotItems: [], itemDeleteYn: false },
      { slotId: 2, bookmarkYn: true, styleName: 'Fav', styleSlotItems: [], itemDeleteYn: false },
      { slotId: 3, bookmarkYn: false, styleName: 'Newest', styleSlotItems: [], itemDeleteYn: false },
    ];
    expect(sortStyleSlots(slots, 'newest').map((s) => s.slotId)).toEqual([3, 2, 1]);
    expect(sortStyleSlots(slots, 'oldest').map((s) => s.slotId)).toEqual([1, 2, 3]);
    expect(sortStyleSlots(slots, 'favorite').map((s) => s.slotId)).toEqual([2, 3, 1]);
  });

  it('implements 1:1 Fashion Shop reset options, undressed baselines, preview base hair/fur, and tab-scoped Closet restore', () => {
    expect(FASHION_RESET_OPTIONS).toEqual(['Restore last saved version', 'Remove all hair and clothes']);

    // Fashion Shop DefaultAvatarSet (0x170ada0): human keeps HE/EB/EY/NO/MO, animal keeps EY/NO/MO only.
    const humanOutfit = ['CUHE00001', 'CUEB00001', 'CUEY00001', 'CUNO00001', 'CUMO00001', 'CUHA00099', 'CUTO00099', 'CUON00001'];
    expect(fashionUndressedCodes(humanOutfit, false)).toEqual(['CUHE00001', 'CUEB00001', 'CUEY00001', 'CUNO00001', 'CUMO00001']);

    const animalOutfit = ['CAFA00099', 'CAEA00001', 'CATL00001', 'CAEY00001', 'CANO00001', 'CAMO00001', 'CATO00099'];
    expect(fashionUndressedCodes(animalOutfit, true)).toEqual(['CAEY00001', 'CANO00001', 'CAMO00001']);

    // Base hair / fur preview fallback (InitAvatarBaseItem 0x29a7f84 / _FillEquipBaseSlot 0x29b0728).
    expect(withPreviewBase(['CUHE00001'], 'FEMALE')).toEqual(['CUHE00001', 'CUHA00004']);
    expect(withPreviewBase(['CUHE00001'], 'MALE')).toEqual(['CUHE00001', 'CUHA00001']);
    expect(withPreviewBase(['CAEY00001'], 'ANIMAL')).toEqual(['CAEY00001', 'CAFA0005O']);
    // Does not duplicate when hair or animal head is already worn.
    expect(withPreviewBase(['CUHE00001', 'CUHA00099'], 'FEMALE')).toEqual(['CUHE00001', 'CUHA00099']);
    expect(withPreviewBase(['CAEY00001', 'CAFA00099'], 'ANIMAL')).toEqual(['CAEY00001', 'CAFA00099']);

    // Synthetic unowned base codes injected by Cherry AppearanceItemCodes are stripped from inventory/Wearing.
    const withSynth = ['CUHE00001', 'CUTO0011X', 'CUPA000LO', 'CUSH0009Q', 'CUHA00004', 'CUTO00099'];
    expect(stripUnownedBaseCodes(withSynth, [inv('CUTO00099', 1)])).toEqual(['CUHE00001', 'CUTO00099']);
    expect(buildWearingClosetList(withSynth, [inv('CUTO00099', 1)]).map((r) => r.itemCode)).toEqual(['CUTO00099']);

    // Tab-scoped Closet Restore last saved version (NaClosetLayer::ResetAvatar 0x2046d2c).
    const saved = ['CUHE00001', 'CUEY00001', 'CUHA00010', 'CUTO00010'];
    const edited = ['CUHE00001', 'CUEY00099', 'CUHA00020', 'CUON00020'];
    expect(restoreSavedCloset(edited, saved, 'closet')).toEqual(['CUHE00001', 'CUEY00099', 'CUHA00010', 'CUTO00010']);
    expect(restoreSavedCloset(edited, saved, 'makeup')).toEqual(['CUHA00020', 'CUON00020', 'CUHE00001', 'CUEY00001']);
    expect(restoreSavedCloset(edited, saved, 'styling')).toEqual(saved);
  });

  it('builds 1:1 Closets_StylingCell grid cells and full-avatar items with basic face fallback and dyes', () => {
    const slot: StyleSlot = {
      slotId: 7,
      bookmarkYn: true,
      styleName: 'Street',
      itemDeleteYn: false,
      styleSlotItems: [
        { itemCode: 'CUEY00099', inventorySeq: '1', dyeType: 0 },
        {
          itemCode: 'CUTO00055',
          inventorySeq: '2',
          dyeType: 1,
          colorAndTransparencies: [{ colorCode: '#FF0066', transparency: 10 }],
        },
      ],
    };
    const basicFace = ['CUHE00001', 'CUEB00001', 'CUEY00001', 'CUNO00001', 'CUMO00001'];
    const items = buildStylingAvatarItems(slot, basicFace, 'FEMALE');
    // Keeps basic face parts except EY (overridden by CUEY00099), adds base hair CUHA00004, preserves dyes.
    expect(items.map((i) => i.code)).toEqual([
      'CUHE00001',
      'CUEB00001',
      'CUNO00001',
      'CUMO00001',
      'CUEY00099',
      'CUTO00055',
      'CUHA00004',
    ]);
    expect(items.find((i) => i.code === 'CUTO00055')?.dyes).toEqual([{ colorCode: '#FF0066', transparency: 10 }]);

    // Grid padding to multiples of 4: 1 saved, 2 blank (total 3), 1 unlock (max 6), 2 locked -> 6 -> padded to 8.
    const cells = stylingGridCells([slot], 3, 6);
    expect(cells.map((c) => c.kind)).toEqual(['saved', 'blank', 'blank', 'unlock', 'locked', 'locked', 'locked', 'locked']);
    // Empty styling list still pads to 4 cells minimum.
    expect(stylingGridCells([], 3, 3).map((c) => c.kind)).toEqual(['blank', 'blank', 'blank', 'locked']);
  });

  it('detects unsaved changes in Closet and Fashion Shop (string 10056)', () => {
    expect(UNSAVED_LEAVE_MESSAGE).toBe('Changes have not been\nsaved. Continue?');
    const saved = ['CUHE00001', 'CUHA00010', 'CUTO00010'];
    expect(isClosetDirty(['CUTO00010', 'CUHE00001', 'CUHA00010'], saved)).toBe(false);
    // Synthetic unowned base codes do not trigger false dirty state
    expect(isClosetDirty([...saved, 'CUTO0011X'], saved)).toBe(false);
    expect(isClosetDirty(['CUHE00001', 'CUHA00010', 'CUON00020'], saved)).toBe(true);
    expect(outfitsDiffer(['CUTO00010'], ['CUTO00010', 'CUSH00020'])).toBe(true);

    expect(isFashionShopDirty(0, false)).toBe(false);
    expect(isFashionShopDirty(1, false)).toBe(true);
    expect(isFashionShopDirty(0, true)).toBe(true);
  });
});
