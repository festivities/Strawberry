/**
 * Clean-room WebAudio BGM & SFX engine reproducing original LINE PLAY 10.1.0 audio cues
 * (static-confirmed against APK `assets/asset/awd/ct_sound.awd` + Cherry `/arts_sound_en_<ver>/`).
 *
 * Cross-platform Safari / iOS WebKit support (REFERENCE.md §3):
 * - Chrome/Edge/Firefox decode `.ogg` natively via `AudioContext.decodeAudioData`.
 * - iOS/macOS Safari do not decode Ogg Vorbis natively; on native decode failure we
 *   lazily dynamic-import `@wasm-audio-decoders/ogg-vorbis` (MIT) client-side so
 *   zero transcoding ever hits the VPS and non-Safari browsers load 0 extra bytes.
 */

import { AssetCache } from '../net/cache';
import { resolveAssetUrl } from '../net/urls';
import { loadVersions, resourceVersion } from '../net/versions';

export type SceneBgm =
  | 'login'
  | 'create'
  | 'home'
  | 'closet'
  | 'faceshop'
  | 'garden'
  | 'myroom'
  | 'friendroom'
  | 'square'
  | 'square_map'
  | 'circle'
  | 'treasure'
  | 'boss_lobby'
  | 'boss_play'
  | 'race';

export type GameSfx =
  | 'click'
  | 'cell'
  | 'turn'
  | 'delete'
  | 'save'
  | 'dye'
  | 'chat'
  | 'push'
  | 'heart'
  | 'visit'
  | 'gather'
  | 'gather_stage'
  | 'gather_done'
  | 'pond_reel'
  | 'fish_hit'
  | 'fish_get'
  | 'fish_cast'
  | 'fish_miss'
  | 'boss_ready'
  | 'boss_tap'
  | 'boss_get'
  | 'boss_result'
  | 'reward'
  | 'dice'
  | 'square_entry'
  | 'move_point'
  | 'move_npc'
  | 'gem'
  | 'door'
  | 'bell'
  | 'loading_open'
  | 'loading_close'
  | 'loading_bell'
  | 'cloud_in'
  | 'cloud_out'
  | 'square_chat'
  | 'square_whisper'
  | 'goal'
  | 'race_ready'
  | 'race_start'
  | 'race_finish'
  | 'race_win'
  | 'race_retire';

/** Exact 1:1 `ct_sound.awd` filenames (with graceful fallback to APK-bundled OGGs). */
export const SCENE_BGM_TRACKS: Record<SceneBgm, readonly string[]> = {
  login: ['BGM_intro.ogg', 'BGM_create_mono.ogg'],
  create: ['BGM_create_mono.ogg'],
  home: ['BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  closet: ['BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  faceshop: ['BGM_plasticshop.ogg', 'BGM_shop_mono.ogg', 'BGM_create_mono.ogg'],
  garden: ['BGM_main_garden.ogg', 'BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  myroom: ['BGM_myroom_mono.ogg', 'BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  friendroom: ['BGM_youroom_mono.ogg', 'BGM_myroom_mono.ogg', 'BGM_create_mono.ogg'],
  square: ['BGM_square_park.ogg', 'BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  /** A Square's map brings its own; this is for one without [S] `NaLogicWorldMap::OnPlaySquareBGM` 0x18869d0. */
  square_map: ['BGM_square_park.ogg'],
  circle: ['BGM_fam.ogg', 'BGM_youroom_mono.ogg'], // `NaLayerCircleRoom::ChangeBGM` 0x25cef6c
  treasure: ['BGM_tw_global.ogg', 'BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  boss_lobby: ['BGM_boss_lobby.ogg', 'BGM_square_island.ogg', 'BGM_create_mono.ogg'],
  race: ['BGM_rp_racing.ogg', 'BGM_square_global.ogg', 'BGM_create_mono.ogg'],
  boss_play: ['BGM_boss_play.ogg', 'BGM_boss_lobby.ogg', 'BGM_create_mono.ogg'],
};

export const GAME_SFX_TRACKS: Record<GameSfx, readonly string[]> = {
  click: ['FX_click_st.ogg'],
  cell: ['fx_cell.ogg'],
  turn: ['fx_av_move_4.ogg'],
  delete: ['FX_delete_st.ogg', 'FX_click_st.ogg'],
  save: ['FX_buy_complete_st.ogg', 'FX_click_st.ogg'],
  dye: ['fx_dyeing.ogg', 'FX_buy_complete_st.ogg', 'FX_click_st.ogg'],
  chat: ['FX_chat.ogg', 'FX_click_st.ogg'],
  push: ['push.ogg'], // number 31, for every banner [S] `ShowPushBannerPopup` 0x2121450
  heart: ['heart_1.ogg', 'FX_click_st.ogg'],
  visit: ['FX_visit_random_st.ogg', 'FX_open_door_st.ogg', 'FX_click_st.ogg'],
  gather: ['fx_gd_essence.ogg', 'FX_click_st.ogg'],
  gather_stage: ['fx_gd_surprise.ogg'],
  gather_done: ['fx_gd_success.ogg', 'FX_quest_complete_st.ogg'],
  pond_reel: ['fx_gd_fishingreel.ogg'],
  fish_hit: ['fx_gd_fishinghit.ogg', 'fx_fish_hit.ogg', 'FX_click_st.ogg'],
  fish_cast: ['fx_fish_casting.ogg', 'FX_click_st.ogg'],
  fish_miss: ['fx_fish_miss.ogg', 'fx_fish_fail.ogg', 'FX_click_st.ogg'],
  boss_ready: ['fx_boss_readygo.ogg', 'FX_click_st.ogg'],
  boss_tap: ['fx_boss_tab.ogg', 'FX_click_st.ogg'],
  boss_get: ['fx_boss_get.ogg', 'fx_fish_get.ogg', 'FX_quest_complete_st.ogg'],
  boss_result: ['fx_boss_result.ogg', 'FX_quest_complete_st.ogg'],
  fish_get: ['fx_fish_get.ogg', 'FX_quest_complete_st.ogg'],
  reward: ['FX_quest_complete_st.ogg', 'FX_buy_complete_st.ogg'],
  dice: ['fx_tw_diceplay.ogg', 'FX_click_st.ogg'],
  move_point: ['move_point.ogg'],
  move_npc: ['move_ex_point.ogg'],
  gem: ['fx_square_backstone.ogg'],
  door: ['FX_open_door_st.ogg'],
  bell: ['fx_quest_bellhit.ogg'],
  loading_open: ['fx_loading_open.ogg'],
  loading_close: ['fx_loading_close.ogg'],
  loading_bell: ['fx_loading_bell.ogg'],
  cloud_in: ['potal_turn_cloud.ogg'],
  cloud_out: ['cloud_out.ogg'],
  square_entry: ['fx_square_entry.ogg', 'FX_open_door_st.ogg', 'FX_click_st.ogg'],
  square_chat: ['fx_square_chatsend.ogg', 'FX_chat.ogg', 'FX_click_st.ogg'],
  square_whisper: ['fx_square_whispersend.ogg', 'FX_chat.ogg', 'FX_click_st.ogg'],
  goal: ['fx_goalsuccess.ogg', 'FX_quest_complete_st.ogg'],
  race_ready: ['fx_rp_ready.ogg', 'FX_click_st.ogg'],
  race_start: ['fx_rp_start.ogg', 'FX_click_st.ogg'],
  race_finish: ['fx_rp_finish.ogg', 'FX_quest_complete_st.ogg'],
  race_win: ['fx_rp_win.ogg', 'FX_quest_complete_st.ogg'],
  race_retire: ['fx_rp_retire.ogg', 'FX_click_st.ogg'],
};

/** Files of the numbers used by avatar clips (`.avc`) [S] `ct_sound.awd`. */
const CLIP_SOUNDS: Readonly<Record<number, string>> = {
  25: 'FX_quest_complete_st', 35: 'sticker_effect_angry', 47: 'fx_av_angry_2', 49: 'fx_av_bee_1', 56:
  'fx_balloon', 57: 'fx_okay', 58: 'sticker_effect_good', 59: 'fx_av_eye_1', 61: 'fx_av_hunger', 62: 'fx_av_jump',
  63: 'fx_av_love', 64: 'fx_av_move_1', 65: 'fx_av_move_2', 66: 'fx_biggempop', 67: 'fx_av_move_4', 68:
  'fx_av_move_5', 69: 'fx_av_move_6', 70: 'fx_av_move_7', 72: 'fx_av_move_9', 73: 'fx_av_move_10', 74:
  'fx_av_move_11', 75: 'fx_av_move_12', 76: 'fx_av_move_13', 77: 'fx_gempop', 78: 'fx_box', 79: 'fx_av_move_16',
  80: 'fx_av_move_17', 82: 'sticker_effect_attack', 83: 'fx_failure', 84: 'fx_soul', 85: 'fx_impact', 86:
  'fx_av_scratch_1', 88: 'fx_av_shower_1', 92: 'fx_av_sleep_1', 94: 'fx_av_sleep_3', 98: 'fx_square_npctap3', 99:
  'fx_av_tumbling_2', 102: 'fx_av_water', 103: 'fx_av_whi', 104: 'fx_av_cry', 105: 'fx_av_1', 106: 'fx_av_2', 107:
  'fx_av_3', 108: 'fx_square_npctap5', 109: 'fx_square_npctap6', 110: 'fx_av_6', 111: 'fx_av_7', 112:
  'fx_square_npctap7', 114: 'fx_av_10', 115: 'fx_square_hifive', 116: 'fx_av_12', 117: 'fx_square_bigman', 118:
  'fx_square_smallman', 133: 'fx_npc_charo_1', 134: 'fx_npc_charo_2', 135: 'fx_npc_charo_3', 136:
  'fx_npc_clean_1', 137: 'fx_npc_clean_2', 138: 'fx_npc_fred_1', 139: 'fx_npc_fred_2', 140: 'fx_npc_fred_3', 141:
  'fx_npc_moka_1', 142: 'fx_npc_moka_2', 144: 'fx_npc_popo_1', 145: 'fx_npc_popo_2', 146: 'fx_npc_popo_3', 147:
  'fx_npc_serverm_1', 148: 'fx_npc_serverm_2', 149: 'fx_npc_serverw_1', 150: 'fx_npc_serverw_2', 151:
  'fx_npc_serverw_3', 152: 'fx_run', 154: 'fx_welcome', 167: 'fx_npc_maron_3', 168: 'fx_npc_maron_4', 169:
  'fx_npc_worldcup_1', 172: 'fx_npc_worldcup_4', 175: 'fx_npc_worldcup_7', 178: 'fx_pass', 179: 'fx_shoot', 180:
  'fx_shootpotion', 181: 'fx_whistle_1', 182: 'fx_whistle_2', 185: 'fx_whistle_3', 186: 'fx_keeper_1', 191:
  'fx_fish_casting', 192: 'fx_fish_fail', 193: 'fx_fish_get', 195: 'fx_fish_pop', 196: 'fx_fish_waterpop', 198:
  'fx_fish_can', 214: 'fx_pet_cat', 215: 'fx_pet_dog', 254: 'fx_cari_krakenattack', 269: 'fx_hallo_kissmotion', 374: 'fx_gd_fishing', 376:
  'fx_gd_mining',
};

const MUTE_STORAGE_KEY = 'strawberry.audio.muted';

export function buildSoundCandidateUrls(
  filename: string,
  soundVer: string,
  cdnHost: string,
): string[] {
  if (filename.startsWith('/')) {
    const primary = resolveAssetUrl(filename, cdnHost);
    return primary !== filename ? [primary, filename] : [filename];
  } // an item's own record
  const padded = soundVer.replace(/\D/g, '').padStart(5, '0') || '00530';
  const cherryPath = `/arts_sound_en_${padded}/${encodeURIComponent(filename)}`;
  const urls: string[] = [];
  if (cdnHost) {
    urls.push(resolveAssetUrl(cherryPath, cdnHost));
  }
  urls.push(cherryPath, `/sound_assets/${encodeURIComponent(filename)}`);
  return urls;
}

export function resolveSceneBgmTracks(
  scene: SceneBgm,
  gardenRecord: string,
  roomRecord: string,
): readonly string[] {
  if (scene === 'garden' && gardenRecord) {
    return [gardenRecord, ...SCENE_BGM_TRACKS[scene]];
  }
  if ((scene === 'myroom' || scene === 'friendroom') && roomRecord) {
    return [roomRecord, ...SCENE_BGM_TRACKS[scene]];
  }
  return SCENE_BGM_TRACKS[scene];
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private currentBgmSource: AudioBufferSourceNode | null = null;
  private voice: AudioBufferSourceNode | null = null;
  private eventSound: AudioBufferSourceNode | null = null;
  private eventSoundSeq = 0;
  private bgmPausedByEvent = false;
  private currentBgmScene: SceneBgm | null = null;
  private desiredBgmScene: SceneBgm | null = null;
  private bgmLoadSeq = 0;
  private gardenRecord = '';
  private roomRecord = '';

  private readonly cache = new AssetCache(64);
  private readonly decoded = new Map<string, AudioBuffer | null>();
  private readonly inflight = new Map<string, Promise<AudioBuffer | null>>();

  private cdnHost = '';
  private mapTrack: { map: string; ogg: Uint8Array | null } | null = null;
  private soundVer = '00530';
  private muted = false;
  private unlocked = false;
  /** The context no longer plays although it was asked to; only a new one, made during a tap, brings the sound back. */
  private dead = false;
  private nativeOggFailed = false;
  private oggDecoderMod: Promise<{ OggVorbisDecoder: new () => { ready: Promise<void>; decodeFile(data: Uint8Array): Promise<{ channelData: Float32Array[]; sampleRate: number }>; free(): void } }> | null =
    null;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  installGlobalHooks(): void {
    const unlock = () => {
      this.ensureUnlocked();
    };
    // iOS counts the end of a touch as the player's action, not its start.
    for (const type of ['pointerdown', 'pointerup', 'click']) window.addEventListener(type, unlock, { passive: true, capture: true });
    window.addEventListener('keydown', unlock, { passive: true });

    // Pause BGM when mobile tab goes to background; resume on return.
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.visibilityState === 'hidden') {
        void this.ctx.suspend().catch(() => {});
      } else this.wake();
    });
    window.addEventListener('pageshow', () => this.wake());

    // Global authentic UI tap SFX (`FX_click_st.ogg`) on interactive buttons/tabs.
    document.addEventListener(
      'click',
      (e) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        const btn = target.closest('button');
        if (!btn || btn.disabled) return;
        // Skip mute button itself when muting
        if (btn.id === 'hud-btn-sound') return;
        this.playSfx('click');
      },
      { passive: true },
    );

    void this.discoverSoundVersion();
  }

  setCdnHost(cdnHost: string): void {
    this.cdnHost = cdnHost;
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, this.muted ? '1' : '0');
    } catch {
      // Ignore private-mode storage errors
    }
    this.ensureUnlocked();
    this.applyBgmGain();
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.muted ? 0 : 0.65, this.ctx.currentTime, 0.02);
    }
    if (!this.muted && !this.bgmPausedByEvent && this.desiredBgmScene && !this.currentBgmSource) {
      void this.startSceneBgm(this.desiredBgmScene);
    }
    if (!this.muted) {
      this.playSfx('click');
    }
    return this.muted;
  }

  setSceneBgm(scene: SceneBgm): void {
    this.desiredBgmScene = scene;
    if (this.muted || !this.unlocked || this.bgmPausedByEvent) return;
    if (this.currentBgmScene === scene && this.currentBgmSource) return;
    void this.startSceneBgm(scene);
  }

  /** Pauses scene BGM during a Square-wide sound event (`NaLogicWorldMap::OnPlaySquareSound(..., 1)` 0x18867d8 [S]). */
  pauseBgm(): void {
    this.bgmPausedByEvent = true;
    this.bgmLoadSeq++;
    if (this.currentBgmSource) {
      try {
        this.currentBgmSource.stop();
        this.currentBgmSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.currentBgmSource = null;
    }
  }

  /** Resumes scene BGM after a Square-wide sound event (`NaLogicWorldMap::OnPlaySquareSound(..., 0)` 0x18867d8 [S]). */
  resumeBgm(): void {
    if (!this.bgmPausedByEvent) return;
    this.bgmPausedByEvent = false;
    if (!this.muted && this.unlocked && this.desiredBgmScene && !this.currentBgmSource) {
      void this.startSceneBgm(this.desiredBgmScene);
    }
  }

  /** The music that a Square's map brings along, or null when it has none. */
  setMapBgm(map: string, ogg: Uint8Array | null): void {
    if (map !== this.mapTrack?.map) {
      this.mapTrack = { map, ogg };
      if (this.currentBgmScene === 'square_map') this.currentBgmScene = null;
    }
    this.setSceneBgm('square_map');
  }

  /** The record of the Garden's gramophone, or '' for the usual Garden music. */
  setGardenRecord(path: string): void {
    if (path === this.gardenRecord) return;
    this.gardenRecord = path;
    if (this.desiredBgmScene === 'garden' && !this.muted && this.unlocked && !this.bgmPausedByEvent) {
      void this.startSceneBgm('garden');
    }
  }

  /** The custom BGM of a placed Room Music Player (`RUMP*`, cat 34), or '' for default room BGM. */
  setRoomRecord(path: string): void {
    if (path === this.roomRecord) return;
    this.roomRecord = path;
    const active = this.desiredBgmScene;
    if ((active === 'myroom' || active === 'friendroom') && !this.muted && this.unlocked && !this.bgmPausedByEvent) {
      void this.startSceneBgm(active);
    }
  }

  private applyBgmGain(): void {
    if (this.bgmGain && this.ctx) this.bgmGain.gain.setTargetAtTime(this.muted ? 0 : 0.34, this.ctx.currentTime, 0.08);
  }

  playSfx(sfx: GameSfx): void {
    this.playFirst(GAME_SFX_TRACKS[sfx]);
  }

  /** Plays a named sound file from the sound archive (e.g. `fx_count_10.ogg`). Fails silently if blocked or muted. */
  playNamedSfx(filename: string): void {
    const clean = filename.trim();
    if (!clean) return;
    const file = clean.endsWith('.ogg') ? clean : `${clean}.ogg`;
    this.playFirst([file]);
  }

  /** Plays a stoppable Square event sound (e.g. `fx_happynewyear.ogg`). Cancels any previous event sound. */
  playEventSound(filename: string): void {
    const clean = filename.trim();
    if (!clean) return;
    const file = clean.endsWith('.ogg') ? clean : `${clean}.ogg`;
    this.stopEventSound();
    if (this.muted || !this.unlocked || !this.ctx || !this.sfxGain) return;
    const seq = ++this.eventSoundSeq;
    void this.loadBuffer(file).then((buf) => {
      if (seq !== this.eventSoundSeq || !buf || this.muted || !this.ctx || !this.sfxGain) return;
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.sfxGain);
        src.onended = () => {
          if (this.eventSound === src) this.eventSound = null;
        };
        src.start();
        this.eventSound = src;
      } catch {
        // Fail gracefully if browser autoplay blocks audio
      }
    });
  }

  /** Stops any active or in-flight Square event sound (`NaFireworkLayer::StopFireWorkAnimaion` 0x1df53d0 [S]). */
  stopEventSound(): void {
    this.eventSoundSeq++;
    if (this.eventSound) {
      try {
        this.eventSound.stop();
        this.eventSound.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.eventSound = null;
    }
  }

  /** A sound of an avatar clip, by its number. */
  playClipSound(id: number): void {
    if (CLIP_SOUNDS[id]) this.playFirst([`${CLIP_SOUNDS[id]}.ogg`]);
  }

  private playFirst(candidates: readonly string[]): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.sfxGain || candidates.length === 0) return;
    void this.loadFirstAvailable(candidates).then((buf) => this.sound(buf));
  }

  /** A sound that is not of the archive, such as a pet's own. */
  async playOgg(ogg: ArrayBuffer): Promise<void> {
    if (!this.muted && this.unlocked) this.sound(await this.decodeOggBuffer(ogg));
  }

  private sound(buf: AudioBuffer | null): void {
    if (!buf || this.muted || !this.ctx || !this.sfxGain) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.sfxGain);
      src.start();
    } catch {
      // Ignore transient WebAudio state errors
    }
  }

  /** Plays a butler's voice line or Room Voice item (`RUVO*` `INTER_SOUND.ogg`); a new line cuts the one before it. */
  async playVoice(ogg: ArrayBuffer): Promise<void> {
    this.ensureUnlocked();
    const buf = await this.decodeOggBuffer(ogg);
    if (!buf || this.muted || !this.ctx || !this.sfxGain) return;
    this.voice?.stop();
    this.voice = this.ctx.createBufferSource();
    this.voice.buffer = buf;
    this.voice.connect(this.sfxGain);
    this.voice.start();
  }

  /** Fetches and plays an item's interaction voice clip (e.g., `/arts_item_interior_1235xxxxx/INTER_SOUND.ogg`). */
  async playVoiceUrl(path: string): Promise<void> {
    if (!path || this.muted) return;
    this.ensureUnlocked();
    const primary = resolveAssetUrl(path, this.cdnHost);
    const urls = primary !== path ? [primary, path] : [path];
    for (const url of urls) {
      try {
        const raw = await this.cache.fetchBuffer(url);
        await this.playVoice(raw);
        return;
      } catch {
        // Try next candidate URL
      }
    }
  }

  private async discoverSoundVersion(): Promise<void> {
    await loadVersions();
    this.soundVer = resourceVersion('sound', this.soundVer);
  }

  /**
   * Goes on playing after the page was away. iOS leaves a context 'interrupted' after the lock screen or another app,
   * and sometimes one that says 'running' while its clock stands still.
   */
  private wake(): void {
    const { ctx } = this;
    if (!ctx || !this.unlocked || this.dead) return;
    void ctx.resume().catch(() => {});
    setTimeout(() => {
      const was = ctx.currentTime;
      setTimeout(() => {
        if (ctx === this.ctx && document.visibilityState === 'visible') this.dead = ctx.state !== 'running' || ctx.currentTime === was;
      }, 200);
    }, 300);
  }

  private ensureUnlocked(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (this.dead) {
      void this.ctx?.close().catch(() => {});
      this.ctx = this.currentBgmSource = this.voice = this.eventSound = null;
      this.dead = this.unlocked = false; // the music starts again below
    }
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.muted ? 0 : 0.34;
      this.bgmGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : 0.65;
      this.sfxGain.connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') {
      if (this.unlocked) this.wake();
      else void this.ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      if (!this.muted && !this.bgmPausedByEvent && this.desiredBgmScene) {
        void this.startSceneBgm(this.desiredBgmScene);
      }
    }
  }

  private async startSceneBgm(scene: SceneBgm): Promise<void> {
    const seq = ++this.bgmLoadSeq;
    const tracks = resolveSceneBgmTracks(scene, this.gardenRecord, this.roomRecord);
    const own = scene === 'square_map' ? this.mapTrack?.ogg : null;
    // A copy: decoding takes the bytes away, and they are needed again after muting.
    const buf = (own && (await this.decodeOggBuffer(own.slice().buffer).catch(() => null))) || (await this.loadFirstAvailable(tracks));
    if (seq !== this.bgmLoadSeq || this.bgmPausedByEvent || !buf || !this.ctx || !this.bgmGain) return;

    if (this.currentBgmSource) {
      try {
        this.currentBgmSource.stop();
        this.currentBgmSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.currentBgmSource = null;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.bgmGain);
    src.start();
    this.currentBgmSource = src;
    this.currentBgmScene = scene;
  }

  private async loadFirstAvailable(filenames: readonly string[]): Promise<AudioBuffer | null> {
    for (const name of filenames) {
      const buf = await this.loadBuffer(name);
      if (buf) return buf;
    }
    return null;
  }

  private async loadBuffer(filename: string): Promise<AudioBuffer | null> {
    if (this.decoded.has(filename)) {
      return this.decoded.get(filename) ?? null;
    }
    const existing = this.inflight.get(filename);
    if (existing) return existing;

    const task = (async (): Promise<AudioBuffer | null> => {
      if (!this.ctx) return null;
      await this.discoverSoundVersion();
      const urls = buildSoundCandidateUrls(filename, this.soundVer, this.cdnHost);
      for (const url of urls) {
        try {
          const raw = await this.cache.fetchBuffer(url);
          const audioBuf = await this.decodeOggBuffer(raw);
          if (audioBuf) {
            this.decoded.set(filename, audioBuf);
            return audioBuf;
          }
        } catch {
          // Try next candidate URL
        }
      }
      this.decoded.set(filename, null);
      return null;
    })();

    this.inflight.set(filename, task);
    const res = await task;
    this.inflight.delete(filename);
    return res;
  }

  private async decodeOggBuffer(raw: ArrayBuffer): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    if (!this.nativeOggFailed) {
      try {
        // Copy buffer because decodeAudioData detaches its input ArrayBuffer.
        return await this.ctx.decodeAudioData(raw.slice(0));
      } catch {
        this.nativeOggFailed = true;
      }
    }
    // Safari / iOS WebKit fallback: decode Ogg Vorbis in client-side WASM.
    try {
      if (!this.oggDecoderMod) {
        this.oggDecoderMod = import('@wasm-audio-decoders/ogg-vorbis') as unknown as typeof this.oggDecoderMod;
      }
      const mod = await this.oggDecoderMod!;
      const decoder = new mod.OggVorbisDecoder();
      await decoder.ready;
      try {
        const decoded = await decoder.decodeFile(new Uint8Array(raw));
        if (!decoded.channelData.length || !decoded.sampleRate) return null;
        const frames = decoded.channelData[0].length;
        const audioBuf = this.ctx.createBuffer(
          decoded.channelData.length,
          frames,
          decoded.sampleRate,
        );
        for (let ch = 0; ch < decoded.channelData.length; ch++) {
          audioBuf.copyToChannel(new Float32Array(decoded.channelData[ch]), ch);
        }
        return audioBuf;
      } finally {
        decoder.free();
      }
    } catch {
      return null;
    }
  }
}

export const soundEngine = new SoundEngine();
