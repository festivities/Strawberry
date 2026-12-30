/**
 * What happens during a clip besides the limbs: faces, sounds and things attached to the avatar, by frame of 1/30 s
 * [S] `AvActorManager::OpenAVCFile` 0x29a3084, `AvActor::CustomizeAction` 0x29dabf0.
 */

export interface AvcAttachment {
  /** `<file>/<symbol>` under `animation/avatar_effect/`, or under the dress item folder when `itemResource` is true. */
  symbol: string;
  /** Body node (1..14) or static/cloned slot (0, 15..21). */
  node: number;
  x: number;
  y: number;
  z: number;
  times: number;
  /** True for item-owned `.aniproj` attachments (`SetAnimationInfo` `eResourceType=1`, `0x29a2be0`). */
  itemResource?: boolean;
}

export interface AvcFrame {
  /** Seconds since the clip began. */
  at: number;
  /** Which picture of the eyes, brows and mouth; -1 leaves it. */
  eye: number;
  brow: number;
  mouth: number;
  sounds: number[];
  attached: AvcAttachment[];
}

export interface AvcClip {
  frames: AvcFrame[];
  /** Total sequence duration in seconds (`AvActorManager::OpenAVCFile` 0x29a3084). */
  duration: number;
}

const FPS = 30;

/**
 * Parses an `.avc` animation extra-track file (`AvActorManager::OpenAVCFile` 0x29a3084).
 * When `itemAction` is true (`a5 != 0` in `OpenAVCFile`), each active frame also carries item-owned
 * sound strings (`SetSoundInfo` `a4=1`) and item-owned `.aniproj` attachments (`SetAnimationInfo` `eResourceType=1`).
 */
export function parseAvcClip(buffer: ArrayBuffer, itemAction = false): AvcClip {
  const v = new DataView(buffer);
  const text = new TextDecoder();
  const frames: AvcFrame[] = [];
  let count = 0;
  let lastActive = false;
  let o = 0;
  const u8 = () => v.getUint8(o++);
  const i8 = () => v.getInt8(o++);
  const u16 = () => v.getUint16((o += 2) - 2, true);
  const f32 = () => v.getFloat32((o += 4) - 4, true);
  const readAttached = (itemResource: boolean): AvcAttachment[] =>
    Array.from({ length: u16() }, () => {
      const n = u16();
      const symbol = text.decode(new Uint8Array(buffer, (o += n) - n, n));
      const [node, x, y] = [u8(), f32(), f32()];
      o += 2;
      const entry: AvcAttachment = { symbol, node, x, y, z: v.getInt16(o - 2, true), times: u8() };
      if (itemResource) entry.itemResource = true;
      return entry;
    });
  try {
    count = u16();
    for (let i = 0; i < count; i++) {
      if (!u8()) continue;
      const [eye, brow, mouth] = [i8(), i8(), i8()];
      const sounds = Array.from({ length: u16() }, u16);
      const particles = u16(); // none of the clips has any
      o += particles * 13;
      const attached = readAttached(false);
      if (itemAction) {
        const itemSounds = u16();
        for (let s = 0; s < itemSounds; s++) {
          const n = u16();
          o += n;
        }
        attached.push(...readAttached(true));
      }
      frames.push({ at: i / FPS, eye, brow, mouth, sounds, attached });
      if (i === count - 1) lastActive = true;
    }
  } catch {
    // Cut short: what was read still counts.
  }
  // `OpenAVCFile` appends a trailing empty customize node when the last frame is inactive,
  // making the `MakeCustomizeIntervalSequence` loop length `count / 30` (or `(count - 1) / 30` if active).
  const duration = count > 0 ? (lastActive ? (count - 1) / FPS : count / FPS) : 0;
  return { frames, duration };
}

export function parseAvc(buffer: ArrayBuffer, itemAction = false): AvcFrame[] {
  return parseAvcClip(buffer, itemAction).frames;
}

/** The face at `t` seconds into the clip. */
export function faceAt(frames: readonly AvcFrame[], t: number): { eye: number; brow: number; mouth: number } {
  const face = { eye: 0, brow: 0, mouth: 0 };
  for (const f of frames) {
    if (f.at > t) break;
    for (const k of ['eye', 'brow', 'mouth'] as const) if (f[k] >= 0) face[k] = f[k];
  }
  return face;
}
