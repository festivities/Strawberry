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
  | 'square_city'
  | 'square_cafe'
  | 'square_island'
  | 'square_shibuya'
  | 'square_ocean'
  | 'treasure'
  | 'boss_lobby'
  | 'boss_play'
  | 'race';

export type GameSfx =
  | 'click'
  | 'delete'
  | 'save'
  | 'dye'
  | 'chat'
  | 'push'
  | 'heart'
  | 'visit'
  | 'gather'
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
  | 'cloud_out'
  | 'square_chat'
  | 'square_whisper'
  | 'square_hifive'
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
  square_city: ['BGM_square_global.ogg', 'BGM_square_park.ogg', 'BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  square_cafe: ['BGM_square_cafee.ogg', 'BGM_square_park.ogg', 'BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  square_island: ['BGM_square_island.ogg', 'BGM_square_park.ogg', 'BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  square_shibuya: ['BGM_square_shibuya.ogg', 'BGM_square_global.ogg', 'BGM_square_park.ogg', 'BGM_create_mono.ogg'],
  square_ocean: ['BGM_square_ocean.ogg', 'BGM_square_island.ogg', 'BGM_square_park.ogg', 'BGM_create_mono.ogg'],
  treasure: ['BGM_tw_global.ogg', 'BGM_home_mono.ogg', 'BGM_create_mono.ogg'],
  boss_lobby: ['BGM_boss_lobby.ogg', 'BGM_square_island.ogg', 'BGM_create_mono.ogg'],
  race: ['BGM_rp_racing.ogg', 'BGM_square_global.ogg', 'BGM_create_mono.ogg'],
  boss_play: ['BGM_boss_play.ogg', 'BGM_boss_lobby.ogg', 'BGM_create_mono.ogg'],
};

export function squareThemeBgm(themeId: number): SceneBgm {
  switch (themeId) {
    case 1:
      return 'square_city';
    case 3:
      return 'square_cafe';
    case 6:
      return 'square_island';
    case 8:
      return 'square_shibuya';
    case 24:
      return 'square_ocean';
    default:
      return 'square';
  }
}

export const GAME_SFX_TRACKS: Record<GameSfx, readonly string[]> = {
  click: ['FX_click_st.ogg'],
  delete: ['FX_delete_st.ogg', 'FX_click_st.ogg'],
  save: ['FX_buy_complete_st.ogg', 'FX_click_st.ogg'],
  dye: ['fx_dyeing.ogg', 'FX_buy_complete_st.ogg', 'FX_click_st.ogg'],
  chat: ['FX_chat.ogg', 'FX_click_st.ogg'],
  push: ['FX_push_online_st.ogg', 'push_aos.ogg'],
  heart: ['heart_1.ogg', 'FX_click_st.ogg'],
  visit: ['FX_visit_random_st.ogg', 'FX_open_door_st.ogg', 'FX_click_st.ogg'],
  gather: ['fx_gd_essence.ogg', 'FX_click_st.ogg'],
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
  cloud_out: ['cloud_out.ogg'],
  square_entry: ['fx_square_entry.ogg', 'FX_open_door_st.ogg', 'FX_click_st.ogg'],
  square_chat: ['fx_square_chatsend.ogg', 'FX_chat.ogg', 'FX_click_st.ogg'],
  square_whisper: ['fx_square_whispersend.ogg', 'FX_chat.ogg', 'FX_click_st.ogg'],
  square_hifive: ['fx_square_hifive.ogg', 'FX_quest_complete_st.ogg', 'FX_click_st.ogg'],
  goal: ['fx_goalsuccess.ogg', 'FX_quest_complete_st.ogg'],
  race_ready: ['fx_rp_ready.ogg', 'FX_click_st.ogg'],
  race_start: ['fx_rp_start.ogg', 'FX_click_st.ogg'],
  race_finish: ['fx_rp_finish.ogg', 'FX_quest_complete_st.ogg'],
  race_win: ['fx_rp_win.ogg', 'FX_quest_complete_st.ogg'],
  race_retire: ['fx_rp_retire.ogg', 'FX_click_st.ogg'],
};

const MUTE_STORAGE_KEY = 'strawberry.audio.muted';

export function buildSoundCandidateUrls(
  filename: string,
  soundVer: string,
  cdnHost: string,
): string[] {
  if (filename.startsWith('/')) return [resolveAssetUrl(filename, cdnHost)]; // an item's own record
  const padded = soundVer.replace(/\D/g, '').padStart(5, '0') || '00530';
  const cherryPath = `/arts_sound_en_${padded}/${encodeURIComponent(filename)}`;
  const urls: string[] = [];
  if (cdnHost) {
    urls.push(resolveAssetUrl(cherryPath, cdnHost));
  }
  urls.push(`/sound_assets/${encodeURIComponent(filename)}`);
  urls.push(cherryPath);
  return urls;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private currentBgmSource: AudioBufferSourceNode | null = null;
  private voice: AudioBufferSourceNode | null = null;
  private currentBgmScene: SceneBgm | null = null;
  private desiredBgmScene: SceneBgm | null = null;
  private bgmLoadSeq = 0;
  private gardenRecord = '';

  private readonly cache = new AssetCache(64);
  private readonly decoded = new Map<string, AudioBuffer | null>();
  private readonly inflight = new Map<string, Promise<AudioBuffer | null>>();

  private cdnHost = '';
  private soundVer = '00530';
  private muted = false;
  private unlocked = false;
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
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });

    // Pause BGM when mobile tab goes to background; resume on return.
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.visibilityState === 'hidden') {
        void this.ctx.suspend().catch(() => {});
      } else if (!this.muted && this.unlocked) {
        void this.ctx.resume().catch(() => {});
      }
    });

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
    if (!this.muted && this.desiredBgmScene && !this.currentBgmSource) {
      void this.startSceneBgm(this.desiredBgmScene);
    }
    if (!this.muted) {
      this.playSfx('click');
    }
    return this.muted;
  }

  setSceneBgm(scene: SceneBgm): void {
    this.desiredBgmScene = scene;
    if (this.muted || !this.unlocked) return;
    if (this.currentBgmScene === scene && this.currentBgmSource) return;
    void this.startSceneBgm(scene);
  }

  /** The record of the Garden's gramophone, or '' for the usual Garden music. */
  setGardenRecord(path: string): void {
    if (path === this.gardenRecord) return;
    this.gardenRecord = path;
    if (this.currentBgmScene === 'garden' && !this.muted) void this.startSceneBgm('garden');
  }

  private applyBgmGain(): void {
    if (this.bgmGain && this.ctx) this.bgmGain.gain.setTargetAtTime(this.muted ? 0 : 0.34, this.ctx.currentTime, 0.08);
  }

  playSfx(sfx: GameSfx): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.sfxGain) return;
    const candidates = GAME_SFX_TRACKS[sfx];
    if (!candidates || candidates.length === 0) return;
    void this.loadFirstAvailable(candidates).then((buf) => {
      if (!buf || this.muted || !this.ctx || !this.sfxGain) return;
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.sfxGain);
        src.start();
      } catch {
        // Ignore transient WebAudio state errors
      }
    });
  }

  /** Plays a butler's voice line; a new line cuts the one before it. */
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

  private async discoverSoundVersion(): Promise<void> {
    await loadVersions();
    this.soundVer = resourceVersion('sound', this.soundVer);
  }

  private ensureUnlocked(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.muted ? 0 : 0.34;
      this.bgmGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : 0.65;
      this.sfxGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      if (!this.muted && this.desiredBgmScene) {
        void this.startSceneBgm(this.desiredBgmScene);
      }
    }
  }

  private async startSceneBgm(scene: SceneBgm): Promise<void> {
    const seq = ++this.bgmLoadSeq;
    const tracks = scene === 'garden' && this.gardenRecord ? [this.gardenRecord, ...SCENE_BGM_TRACKS[scene]] : SCENE_BGM_TRACKS[scene];
    const buf = await this.loadFirstAvailable(tracks);
    if (seq !== this.bgmLoadSeq || !buf || !this.ctx || !this.bgmGain) return;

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
