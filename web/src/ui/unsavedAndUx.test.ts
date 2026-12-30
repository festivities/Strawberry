import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ShopRow } from '../net/gameApi';
import { DressupController, type DressupCallbacks } from './dressupView';
import { UNSAVED_LEAVE_MESSAGE } from './closetLogic';
import { ask } from './dom';
import { formatCircleCreateDate } from './screens/circle';
import { onSearch } from './screens/shop';
import { dmStageLayout } from './socialView';

afterEach(() => vi.unstubAllGlobals());

const noopCallbacks: DressupCallbacks = {
  onBack: () => undefined,
  onPurchase: () => undefined,
  onRecycle: () => undefined,
  onOpenGacha: () => undefined,
  onOpenFaceShop: () => undefined,
  onSaved: () => undefined,
  cdnHost: () => '',
  onAppearanceChange: () => undefined,
  onBalanceChange: () => undefined,
  onAvatarCreated: () => undefined,
};

const sampleRow = (itemCode: string): ShopRow => ({
  itemCode,
  name: '',
  price: 100,
  discountedPrice: 100,
  paymentType: 'GEM',
  sellingIconType: '',
  soldout: false,
  selling: true,
});

describe('1:1 Closet & Fashion Shop unsaved changes leave prompt', () => {
  it('skips prompt when Closet outfit matches saved avatar, prompts and discards on confirm, keeps edits on cancel', async () => {
    const ctrl = new DressupController(noopCallbacks);
    ctrl.mode = 'closet';
    ctrl.avatar = {
      avatarId: '100',
      name: 'Alice',
      gender: 'FEMALE',
      skin: '0',
      items: [{ cd: 'CUHE00001' }, { cd: 'CUHA00010' }, { cd: 'CUTO00010' }],
    };
    ctrl.closetItems = [
      { itemCode: 'CUHA00010', invenSeq: '1', count: 1, price: 0, grade: '', dyeType: 0 },
      { itemCode: 'CUTO00010', invenSeq: '2', count: 1, price: 0, grade: '', dyeType: 0 },
      { itemCode: 'CUON00099', invenSeq: '3', count: 1, price: 0, grade: '', dyeType: 0 },
    ];
    ctrl.equippedCodes = ['CUHE00001', 'CUHA00010', 'CUTO00010'];

    const askSpy = vi.fn(async () => false);
    expect(ctrl.hasUnsavedChanges()).toBe(false);
    expect(await ctrl.confirmLeave(askSpy)).toBe(true);
    expect(askSpy).not.toHaveBeenCalled();

    // Change outfit -> dirty; cancel keeps changes
    ctrl.equippedCodes = ['CUHE00001', 'CUHA00010', 'CUON00099'];
    expect(ctrl.hasUnsavedChanges()).toBe(true);
    expect(await ctrl.confirmLeave(askSpy)).toBe(false);
    expect(askSpy).toHaveBeenCalledWith(UNSAVED_LEAVE_MESSAGE, 'YES', 'NO');
    expect(ctrl.equippedCodes).toEqual(['CUHE00001', 'CUHA00010', 'CUON00099']);

    // Confirm discards back to saved outfit
    const okSpy = vi.fn(async () => true);
    expect(await ctrl.confirmLeave(okSpy)).toBe(true);
    expect(okSpy).toHaveBeenCalledWith(UNSAVED_LEAVE_MESSAGE, 'YES', 'NO');
    expect(ctrl.equippedCodes).toEqual(['CUHE00001', 'CUHA00010', 'CUTO00010']);
    expect(ctrl.hasUnsavedChanges()).toBe(false);
  });

  it('prompts in Fashion Shop when try-on cart is non-empty or avatar is undressed', async () => {
    const ctrl = new DressupController(noopCallbacks);
    ctrl.mode = 'fashion';
    ctrl.avatar = {
      avatarId: '100',
      name: 'Alice',
      gender: 'FEMALE',
      skin: '0',
      items: [{ cd: 'CUHE00001' }, { cd: 'CUTO00010' }],
    };
    ctrl.equippedCodes = ['CUHE00001', 'CUTO00010'];

    expect(ctrl.hasUnsavedChanges()).toBe(false);
    ctrl.cart = [sampleRow('CUON00077')];
    expect(ctrl.hasUnsavedChanges()).toBe(true);

    const cancelSpy = vi.fn(async () => false);
    expect(await ctrl.confirmLeave(cancelSpy)).toBe(false);
    expect(cancelSpy).toHaveBeenCalledWith(UNSAVED_LEAVE_MESSAGE, 'YES', 'NO');
    expect(ctrl.cart).toHaveLength(1);

    const okSpy = vi.fn(async () => true);
    expect(await ctrl.confirmLeave(okSpy)).toBe(true);
    expect(ctrl.cart).toHaveLength(0);
    expect(ctrl.hasUnsavedChanges()).toBe(false);

    // Undressed without cart items also prompts (`NaFashionShopLayer::keyBackClicked` 0x169cf30)
    ctrl.fashionUndressed = true;
    expect(ctrl.hasUnsavedChanges()).toBe(true);
    expect(await ctrl.confirmLeave(okSpy)).toBe(true);
    expect(ctrl.fashionUndressed).toBe(false);
  });
});

describe('1:1 Circle formation date formatting (NaCircleInfoTopCell::SetCreateDate 0x24cad30)', () => {
  it('formats epoch ms and epoch seconds with string 5398 prefix', () => {
    const ts = new Date(2026, 11, 31, 12, 0, 0).getTime();
    expect(formatCircleCreateDate(String(ts))).toBe('Circle formation date 2026/12/31');
    expect(formatCircleCreateDate(Math.floor(ts / 1000))).toBe('Circle formation date 2026/12/31');
    expect(formatCircleCreateDate('')).toBe('');
    expect(formatCircleCreateDate('0')).toBe('');
  });
});

describe('1:1 DM full-height unclipped avatar stage (AvatarChatRoom.plist & ReloadChatTableViewForChangeViewSize)', () => {
  it('places avatars at posX=45pt and posY=23pt above composer on phones with 126pt message reserve', () => {
    const phone = dmStageLayout(390, 710);
    const pt = 390 / 320;
    expect(phone.pt).toBeCloseTo(pt, 5);
    expect(phone.scale).toBeCloseTo(0.5 * pt, 5);
    expect(phone.leftX).toBeCloseTo(45 * pt, 5);
    expect(phone.rightX).toBeCloseTo(390 - 45 * pt, 5);
    expect(phone.footY).toBeCloseTo(710 - 23 * pt, 5);
    expect(phone.reserveBottom).toBe(Math.round(126 * pt));
  });

  it('caps scale on wide desktop panes with generous headroom and shrinks cleanly on short viewports', () => {
    const desk = dmStageLayout(620, 670);
    expect(desk.pt).toBe(1.25);
    expect(desk.scale).toBe(0.625);
    expect(desk.footY).toBeCloseTo(670 - 23 * 1.25, 5);
    expect(desk.leftX).toBeGreaterThan(45 * desk.pt);
    expect(desk.leftX).toBeLessThanOrEqual(96 * desk.pt);
    expect(desk.reserveBottom).toBe(Math.round(126 * 1.25));

    const short = dmStageLayout(600, 240);
    expect(short.pt).toBeCloseTo(240 / 395, 5);
    expect(short.reserveBottom).toBeLessThan(80);
  });
});

describe('1:1 NaMessageBox / Common_popup.plist dialog (ask)', () => {
  it('renders Common_popup chrome (X, message, yellow NO, red YES) and settles cleanly for OK, cancel, X, and Esc', async () => {
    const dialogs: FakeAskDialog[] = [];
    class FakeBtn {
      listeners = new Map<string, Array<(e: unknown) => void>>();
      constructor(public value: string) {}
      addEventListener(type: string, fn: (e: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      click() {
        for (const fn of this.listeners.get('click') ?? []) fn({});
      }
    }
    class FakeAskDialog {
      className = '';
      innerHTML = '';
      open = false;
      removed = false;
      listeners = new Map<string, Array<(e: unknown) => void>>();
      xBtn = new FakeBtn('x');
      cancelBtn = new FakeBtn('');
      showModal() {
        this.open = true;
      }
      close() {
        this.open = false;
      }
      remove() {
        this.removed = true;
      }
      querySelector(sel: string) {
        if (sel === '.lp-ask-x') return this.xBtn;
        if (sel === '.lp-ask-btn-cancel') return this.cancelBtn;
        return null;
      }
      addEventListener(type: string, fn: (e: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      emit(type: string, e: Record<string, unknown> = {}) {
        for (const fn of this.listeners.get(type) ?? []) fn({ preventDefault: () => undefined, ...e });
      }
    }
    vi.stubGlobal('HTMLButtonElement', FakeBtn);
    vi.stubGlobal('document', {
      body: { append: (d: FakeAskDialog) => dialogs.push(d) },
      createElement: () => new FakeAskDialog(),
    });

    const p1 = ask(UNSAVED_LEAVE_MESSAGE, 'YES', 'NO');
    const d1 = dialogs.at(-1)!;
    expect(d1.className).toBe('lp-popup lp-ask');
    expect(d1.innerHTML).toContain('lp-ask-x');
    expect(d1.innerHTML).toContain('lp-ask-msg');
    expect(d1.innerHTML).toContain('lp-ask-btn-cancel');
    expect(d1.innerHTML).toContain('lp-ask-btn-ok');
    expect(d1.innerHTML).toContain('>NO<');
    expect(d1.innerHTML).toContain('>YES<');
    d1.emit('submit', { submitter: new FakeBtn('ok') });
    await expect(p1).resolves.toBe(true);
    expect(d1.removed).toBe(true);

    const p2 = ask(UNSAVED_LEAVE_MESSAGE, 'YES', 'NO');
    dialogs.at(-1)!.cancelBtn.click();
    await expect(p2).resolves.toBe(false);

    const p3 = ask(UNSAVED_LEAVE_MESSAGE, 'YES', 'NO');
    dialogs.at(-1)!.xBtn.click();
    await expect(p3).resolves.toBe(false);

    const p4 = ask(UNSAVED_LEAVE_MESSAGE, 'YES', 'NO');
    dialogs.at(-1)!.emit('cancel');
    await expect(p4).resolves.toBe(false);
  });
});

describe('Mobile search input handling (onSearch: Gboard IME Enter & native clear)', () => {
  it('submits immediately on Enter while composing without double-firing on blur compositionend, and clears on search event', () => {
    vi.useFakeTimers();
    try {
      const queries: string[] = [];
      let blurred = false;
      const listeners = new Map<string, Array<(e: unknown) => void>>();
      const fakeInput = {
        value: '',
        addEventListener(type: string, fn: (e: unknown) => void) {
          const list = listeners.get(type) ?? [];
          list.push(fn);
          listeners.set(type, list);
        },
        blur() {
          blurred = true;
        },
        emit(type: string, e: Record<string, unknown> = {}) {
          for (const fn of listeners.get(type) ?? []) fn({ preventDefault: () => undefined, ...e });
        },
      };
      vi.stubGlobal('window', {
        setTimeout,
        clearTimeout,
        matchMedia: () => ({ matches: true }),
      });

      onSearch(fakeInput as unknown as HTMLInputElement, (q) => queries.push(q));

      // Android Gboard composing "ribbon", then user taps Search (Enter) before compositionend:
      fakeInput.emit('compositionstart');
      fakeInput.value = 'ribbon';
      fakeInput.emit('input', { isComposing: true });
      vi.advanceTimersByTime(400);
      expect(queries).toEqual([]); // waited while composing

      fakeInput.emit('keydown', { key: 'Enter' });
      expect(queries).toEqual(['ribbon']);
      expect(blurred).toBe(true);

      // Gboard fires compositionend on blur with the same committed word -> must not duplicate search.
      fakeInput.emit('compositionend');
      vi.advanceTimersByTime(400);
      expect(queries).toEqual(['ribbon']);

      // Native clear `×` button clears value and fires `search` event -> clears immediately.
      fakeInput.value = '';
      fakeInput.emit('search');
      expect(queries).toEqual(['ribbon', '']);
    } finally {
      vi.useRealTimers();
    }
  });
});
