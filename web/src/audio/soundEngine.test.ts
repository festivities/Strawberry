import { describe, expect, it } from 'vitest';
import { buildSoundCandidateUrls, GAME_SFX_TRACKS, SCENE_BGM_TRACKS } from './soundEngine';

describe('soundEngine', () => {
  it('maps scenes and SFX to verified ct_sound.awd filenames', () => {
    expect(SCENE_BGM_TRACKS.create[0]).toBe('BGM_create_mono.ogg');
    expect(SCENE_BGM_TRACKS.garden[0]).toBe('BGM_main_garden.ogg');
    expect(SCENE_BGM_TRACKS.myroom[0]).toBe('BGM_myroom_mono.ogg');
    expect(GAME_SFX_TRACKS.click[0]).toBe('FX_click_st.ogg');
    expect(GAME_SFX_TRACKS.heart[0]).toBe('heart_1.ogg');
    expect(GAME_SFX_TRACKS.gather[0]).toBe('fx_gd_essence.ogg');
  });

  it('builds CDN-first then local /sound_assets candidate URLs', () => {
    expect(buildSoundCandidateUrls('BGM_main_garden.ogg', '530', 'cdn.example.org')).toEqual([
      'https://cdn.example.org/arts_sound_en_00530/BGM_main_garden.ogg',
      '/sound_assets/BGM_main_garden.ogg',
      '/arts_sound_en_00530/BGM_main_garden.ogg',
    ]);
    expect(buildSoundCandidateUrls('FX_click_st.ogg', '530', '')).toEqual([
      '/sound_assets/FX_click_st.ogg',
      '/arts_sound_en_00530/FX_click_st.ogg',
    ]);
  });
});
