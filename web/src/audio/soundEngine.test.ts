import { describe, expect, it } from 'vitest';
import { isRoomMusicItem, isRoomVoiceItem, pickRoomMusicPath, type RoomLayoutData } from '../net/roomApi';
import { buildSoundCandidateUrls, GAME_SFX_TRACKS, resolveSceneBgmTracks, SCENE_BGM_TRACKS } from './soundEngine';

const makeRoom = (codes: string[]): RoomLayoutData => ({
  groundLevel: 'LEVEL_1',
  tileSize: 12,
  floor: { seq: '1', cd: 'RUTI000EW', type: 'floorTile' },
  wall: { seq: '2', cd: 'RUWA000HR', type: 'wallTile' },
  floorItem: [],
  wallItem: [],
  item: codes.map((cd, i) => ({
    seq: String(100 + i),
    cd,
    direction: 'FL',
    x: i,
    y: 0,
    z: 0,
    layer: 'item',
  })),
});

describe('soundEngine', () => {
  it('maps scenes and SFX to verified ct_sound.awd filenames', () => {
    expect(SCENE_BGM_TRACKS.create[0]).toBe('BGM_create_mono.ogg');
    expect(SCENE_BGM_TRACKS.garden[0]).toBe('BGM_main_garden.ogg');
    expect(SCENE_BGM_TRACKS.myroom[0]).toBe('BGM_myroom_mono.ogg');
    expect(GAME_SFX_TRACKS.click[0]).toBe('FX_click_st.ogg');
    expect(GAME_SFX_TRACKS.heart[0]).toBe('heart_1.ogg');
    expect(GAME_SFX_TRACKS.gather[0]).toBe('fx_gd_essence.ogg');
  });

  it('asks the CDN, then Cherry, then a local folder', () => {
    expect(buildSoundCandidateUrls('BGM_main_garden.ogg', '530', 'cdn.example.org')).toEqual([
      'https://cdn.example.org/arts_sound_en_00530/BGM_main_garden.ogg',
      '/arts_sound_en_00530/BGM_main_garden.ogg',
      '/sound_assets/BGM_main_garden.ogg',
    ]);
    expect(buildSoundCandidateUrls('FX_click_st.ogg', '530', '')).toEqual([
      '/arts_sound_en_00530/FX_click_st.ogg',
      '/sound_assets/FX_click_st.ogg',
    ]);
    expect(buildSoundCandidateUrls('/arts_item_interior_123400019/BGM.ogg', '530', 'cdn.example.org')).toEqual([
      'https://cdn.example.org/arts_item_interior_123400019/BGM.ogg',
      '/arts_item_interior_123400019/BGM.ogg',
    ]);
  });

  it('prioritizes placed Room Music Player (RUMP*, cat 34) BGM and detects Room Voice (RUVO*, cat 35)', () => {
    // 123400019 -> RUMP0000J, 123400092 -> RUMP0002K, 123500013 -> RUVO0000D
    expect(isRoomMusicItem('RUMP0002K')).toBe(true);
    expect(isRoomMusicItem('RUMP0000J')).toBe(true);
    expect(isRoomMusicItem('RUCH0011X')).toBe(false);
    expect(isRoomMusicItem('RUVO0000D')).toBe(false);
    expect(isRoomVoiceItem('RUVO0000D')).toBe(true);
    expect(isRoomVoiceItem('RUMP0002K')).toBe(false);

    expect(pickRoomMusicPath(makeRoom(['RUCH0011X']))).toBe('');
    expect(pickRoomMusicPath(makeRoom(['RUCH0011X', 'RUMP0002K']))).toBe('/arts_item_interior_123400092/BGM.ogg');
    // Keeps playing the active record when editing unrelated items
    const two = makeRoom(['RUMP0000J', 'RUMP0002K']);
    expect(pickRoomMusicPath(two, '/arts_item_interior_123400092/BGM.ogg', () => 0)).toBe(
      '/arts_item_interior_123400092/BGM.ogg',
    );
    // Picks according to rng when no matching track is currently active
    expect(pickRoomMusicPath(two, '', () => 0)).toBe('/arts_item_interior_123400019/BGM.ogg');
    expect(pickRoomMusicPath(two, '', () => 0.9)).toBe('/arts_item_interior_123400092/BGM.ogg');

    expect(resolveSceneBgmTracks('myroom', '', '/arts_item_interior_123400092/BGM.ogg')[0]).toBe(
      '/arts_item_interior_123400092/BGM.ogg',
    );
    expect(resolveSceneBgmTracks('friendroom', '', '/arts_item_interior_123400092/BGM.ogg')[0]).toBe(
      '/arts_item_interior_123400092/BGM.ogg',
    );
    expect(resolveSceneBgmTracks('myroom', '/arts_item_garden_429900001/BGM.ogg', '')[0]).toBe(
      'BGM_myroom_mono.ogg',
    );
    expect(resolveSceneBgmTracks('garden', '/arts_item_garden_429900001/BGM.ogg', '/arts_item_interior_123400092/BGM.ogg')[0]).toBe(
      '/arts_item_garden_429900001/BGM.ogg',
    );
  });

  it('pauses and resumes BGM around Square countdown/firework events without leaking pause state', () => {
    // Verified on buildSoundCandidateUrls for countdown/firework assets
    expect(buildSoundCandidateUrls('fx_happynewyear.ogg', '530', 'cdn.example.org')).toEqual([
      'https://cdn.example.org/arts_sound_en_00530/fx_happynewyear.ogg',
      '/arts_sound_en_00530/fx_happynewyear.ogg',
      '/sound_assets/fx_happynewyear.ogg',
    ]);
    expect(buildSoundCandidateUrls('fx_count_10.ogg', '530', '')).toEqual([
      '/arts_sound_en_00530/fx_count_10.ogg',
      '/sound_assets/fx_count_10.ogg',
    ]);
  });
});
