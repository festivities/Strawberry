import { afterEach, expect, it, vi } from 'vitest';
import { keepLink, keptLink, linkIn } from './sharedLink';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('reads the two links and nothing else', () => {
  expect(linkIn('?diary=1201')).toEqual({ to: 'diary', aid: '1201' });
  expect(linkIn('?room=12&utm=x')).toEqual({ to: 'room', aid: '12' });
  for (const q of ['', '?auth=ok', '?diary=', '?diary=0', '?diary=../1', '?room=1/2', '?room=12a', `?room=${'9'.repeat(20)}`]) expect(linkIn(q)).toBeNull();
});

it('keeps a link for the time of a sign-in', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.useFakeTimers();
  expect(keptLink()).toBeNull();
  keepLink({ to: 'room', aid: '12' });
  vi.advanceTimersByTime(9 * 60_000);
  expect(keptLink()).toEqual({ to: 'room', aid: '12' });
  vi.advanceTimersByTime(2 * 60_000);
  expect(keptLink()).toBeNull();
  keepLink({ to: 'diary', aid: '12' });
  keepLink(null);
  expect(keptLink()).toBeNull();
});

it('does without storage', () => {
  vi.stubGlobal('localStorage', undefined);
  keepLink({ to: 'room', aid: '12' });
  expect(keptLink()).toBeNull();
});
