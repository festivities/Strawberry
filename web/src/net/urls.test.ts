import { describe, expect, it } from 'vitest';
import { resolveAssetUrl } from './urls';

describe('resolveAssetUrl', () => {
  it('routes immutable LINE static assets to configured CDN host', () => {
    expect(
      resolveAssetUrl('https://play-static.line-scdn.net/arts_item_dress_1/dp.png', 'cdn.example.org'),
    ).toBe('https://cdn.example.org/arts_item_dress_1/dp.png');
  });

  it('keeps /notice/ off the CDN per CONTRACT §1.3', () => {
    expect(
      resolveAssetUrl(
        'https://play-static.line-scdn.net/notice/adr/checkresource2.json',
        'cdn.example.org',
      ),
    ).toBe('/notice/adr/checkresource2.json');
  });

  it('falls back to same-origin bridge path when no CDN host is configured', () => {
    expect(resolveAssetUrl('https://obs.line-scdn.net/arts_item_custom_42/dp.png', '')).toBe(
      '/arts_item_custom_42/dp.png',
    );
  });

  it('handles relative cherry menu icon paths cleanly', () => {
    expect(resolveAssetUrl('cherry/menu/closet.png', 'cdn.example.org')).toBe(
      'https://cdn.example.org/cherry/menu/closet.png',
    );
  });
});
