import { describe, expect, it } from 'vitest';
import { computeHScrollMetrics, computeVScrollMetrics, roomEditFillerCount } from './hscroll';

describe('1:1 CTableViewScrollBar & RoomEdit horizontal strip math', () => {
  it('hides scrollbar when all items fit within clientWidth', () => {
    expect(computeHScrollMetrics(0, 640, 640, 624)).toEqual({
      visible: false,
      thumbWidth: 0,
      thumbLeft: 0,
      canLeft: false,
      canRight: false,
    });
    expect(computeHScrollMetrics(0, 640, 384, 624).visible).toBe(false);
  });

  it('computes proportional thumb width and offset matching CTableViewScrollBar (7 wallpapers in 640px)', () => {
    // 7 tiles * 128px = 896px in 640px viewport, 624px track
    const atStart = computeHScrollMetrics(0, 640, 896, 624);
    expect(atStart.visible).toBe(true);
    expect(atStart.thumbWidth).toBe(Math.round(624 * (640 / 896)));
    expect(atStart.thumbLeft).toBe(0);
    expect(atStart.canLeft).toBe(false);
    expect(atStart.canRight).toBe(true);

    const atMid = computeHScrollMetrics(128, 640, 896, 624);
    expect(atMid.canLeft).toBe(true);
    expect(atMid.canRight).toBe(true);
    expect(atMid.thumbLeft).toBe(Math.round((624 - atMid.thumbWidth) * 0.5));

    const atEnd = computeHScrollMetrics(256, 640, 896, 624);
    expect(atEnd.canLeft).toBe(true);
    expect(atEnd.canRight).toBe(false);
    expect(atEnd.thumbLeft).toBe(624 - atEnd.thumbWidth);
  });

  it('clamps thumb width to minThumb on very long lists', () => {
    const m = computeHScrollMetrics(0, 390, 39000, 374, 28);
    expect(m.visible).toBe(true);
    expect(m.thumbWidth).toBe(28);
    expect(m.thumbLeft).toBe(0);
  });

  it('pads RoomEditCell pages to a multiple of 3 (numberOfCellsInTableView 0x209f090)', () => {
    expect(roomEditFillerCount(0)).toBe(3);
    expect(roomEditFillerCount(1)).toBe(2);
    expect(roomEditFillerCount(3)).toBe(0);
    expect(roomEditFillerCount(5)).toBe(1);
    expect(roomEditFillerCount(7)).toBe(2);
    expect(roomEditFillerCount(9)).toBe(0);
  });

  it('computes proportional QoL vertical scrollbar thumb height and offset', () => {
    expect(computeVScrollMetrics(0, 400, 400, 388)).toEqual({
      visible: false,
      thumbHeight: 0,
      thumbTop: 0,
    });

    const start = computeVScrollMetrics(0, 400, 1600, 388);
    expect(start.visible).toBe(true);
    expect(start.thumbHeight).toBe(97);
    expect(start.thumbTop).toBe(0);

    const mid = computeVScrollMetrics(600, 400, 1600, 388);
    expect(mid.thumbTop).toBe(Math.round((388 - 97) * 0.5));

    const end = computeVScrollMetrics(1200, 400, 1600, 388);
    expect(end.thumbTop).toBe(388 - 97);

    // Very tall catalog clamps thumb to minThumb
    const huge = computeVScrollMetrics(0, 360, 40000, 348, 34);
    expect(huge.thumbHeight).toBe(34);
  });
});
