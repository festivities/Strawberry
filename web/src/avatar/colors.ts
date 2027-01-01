/**
 * 1:1 clean-room avatar body colors, node z-orders, base clothes, and two-tone dye shader.
 * Static-confirmed against libgame.so (`g_akHBC` 0x3c11950, `g_mapABC` 0x3c11920,
 * `byte_30062F8`, `AvAvatar::_SetDressItemRes` 0x29b05cc, `cc2ToneShader_Dye_frag` 0x30ea460)
 * and Cherry `internal/thumbs/{avatar,avatar_colors}.go`.
 */

export type RGB = readonly [number, number, number];

export interface DyeTone {
  colorCode: string; // "#RRGGBB" or ""
  transparency: number; // 0..100 (0 = fully opaque dye, 100 = fully transparent)
}

export const NODE_NAMES = [
  'none_body',
  'pelvis',
  'chest',
  'none_chest',
  'head',
  'none_head',
  'r_arm_0',
  'r_arm_1',
  'l_arm_0',
  'l_arm_1',
  'r_leg_0',
  'r_leg_1',
  'l_leg_0',
  'l_leg_1',
  'ear',
] as const;

export const TAG_NONE_BODY = 0;
export const TAG_CHEST = 2;
export const TAG_NONE_CHEST = 3;
export const TAG_HEAD = 4;
export const TAG_NONE_HEAD = 5;
export const TAG_EAR = 14;
export const TAG_SPECIAL = 17;

// byte_30062F8: body nodes' own z by tag 1..14, human and animal front views.
export const NODE_Z: Record<'h' | 'a', readonly number[]> = {
  h: [145, 163, 2, 183, 1, 109, 115, 229, 238, 125, 131, 149, 155, 180],
  a: [160, 178, 2, 194, 1, 123, 129, 231, 239, 140, 146, 164, 170, 193],
};

// The same table's back-view rows (0x3006308, 0x3006328); the back rig has no ear node.
export const NODE_Z_BACK: Record<'h' | 'a', readonly number[]> = {
  h: [181, 199, 2, 234, 1, 223, 216, 153, 147, 185, 191, 161, 167, 0],
  a: [188, 206, 2, 241, 1, 228, 221, 160, 154, 192, 198, 168, 174, 0],
};

/** Animation clip by actor state id, for the states players can trigger ([S] record order of `ct_actor.awd`). */
export const ACTION_CLIPS: Readonly<Record<number, string>> = {
  10: 'away_sleep',
  11: 'away_sleep_idle',
  12: 'away_look',
  13: 'away_stretching',
  14: 'away_joy',
  15: 'away_sneeze',
  16: 'heart_get',
  17: 'welcome',
  18: 'desire_eat',
  19: 'desire_shower',
  20: 'desire_sleep',
  21: 'desire_sit',
  22: 'work_cleaning',
  23: 'work_water',
  24: 'work_eat',
  26: 'ct_question',
  27: 'ct_tumbling',
  28: 'ct_surprise',
  29: 'ct_attack',
  30: 'ct_love',
  31: 'ct_smile',
  32: 'ct_angry',
  33: 'ct_cry',
  35: 'idle_joy',
  43: 'away_wave',
  44: 'away_gym',
  53: 'away_dance_01',
  54: 'away_dance_02',
  55: 'away_dance_03',
  56: 'away_dance_04',
  57: 'away_dance_05',
  58: 'away_situp',
  59: 'away_situp_idle',
  68: 'hello',
  69: 'sulk',
  70: 'good',
  71: 'thanks',
  72: 'goodnight',
  73: 'iloveu',
  74: 'yes',
  75: 'no',
  76: 'goodbye',
  77: 'congratu',
  78: 'sorry',
  79: 'nonsense',
  80: 'gloom',
  81: 'fighting',
  82: 'failure',
  83: 'soul',
  84: 'pride',
  87: 'idle_balloon',
  88: 'idle_newspaper',
  89: 'highfive',
  105: 'idle_soul',
  116: 'idle_paperplane',
  146: 'pet_pat',
  210: 'room_hi',
  289: 'action_preview',
  // LINE Stadium [S] `NaWorldManager::_ReceiveKickBall_2_0` 0x18dafbc.
  125: 'w_pass_r',
  127: 'w_shoot_r',
  130: 'w_s_shoot_r',
  132: 'w_pass_miss',
  133: 'w_goal_ceremony_1',
  134: 'w_goal_ceremony_2',
  135: 'w_goal_ceremony_3',
  // Poses of the Avatar Pic.
  159: 'photo_01',
  161: 'photo_03',
  162: 'photo_04',
  163: 'photo_05',
  166: 'photo_08',
  167: 'photo_21',
  198: 'photo_13',
  199: 'photo_14',
  200: 'photo_15',
  201: 'photo_16',
  202: 'photo_17',
  203: 'photo_18',
  204: 'photo_19',
  205: 'photo_20',
  233: 'mm_photo_01',
  234: 'mm_photo_02',
  235: 'mm_photo_03',
  236: 'dd_photo_01',
  237: 'dd_photo_02',
  238: 'dd_photo_03',
  353: 'photo_25',
  354: 'photo_26',
  355: 'photo_27',
  356: 'photo_28',
  357: 'photo_29',
  358: 'photo_30',
  359: 'photo_31',
  360: 'photo_32',
  361: 'photo_33',
  362: 'photo_34',
};

// g_akHBC (0x3c11950): 17 human skin tones by index 0..16.
export const HUMAN_SKIN_COLORS: readonly RGB[] = [
  [255, 232, 203],
  [255, 255, 255],
  [255, 243, 227],
  [249, 211, 174],
  [232, 179, 132],
  [206, 154, 110],
  [191, 143, 102],
  [163, 128, 104],
  [109, 85, 84],
  [136, 253, 255],
  [193, 243, 216],
  [181, 219, 255],
  [255, 252, 170],
  [255, 214, 252],
  [227, 207, 254],
  [255, 142, 142],
  [127, 143, 160],
];

// g_mapABC (0x3c11920): animal body tint by numeric FA item ID.
export const ANIMAL_BODY_COLORS: Readonly<Record<number, RGB>> = {
  233900018: [177, 220, 224],
  233900019: [244, 189, 49],
  233900020: [14, 168, 164],
  233900026: [115, 180, 21],
  233900027: [176, 178, 186],
  233900028: [255, 255, 255],
  233900029: [255, 220, 225],
  233900030: [255, 236, 141],
  233900031: [209, 132, 54],
  233900032: [70, 63, 57],
  233900033: [255, 255, 255],
  233900034: [149, 151, 150],
  233900035: [255, 218, 138],
  233900036: [45, 45, 45],
  233900037: [255, 219, 138],
  233900038: [45, 45, 45],
  233900039: [160, 160, 158],
  233900040: [176, 178, 186],
  233900041: [255, 255, 255],
  233900042: [255, 255, 233],
  233900043: [252, 205, 99],
  233900044: [224, 140, 63],
  233900047: [226, 177, 125],
  233900049: [191, 188, 220],
  233900050: [253, 236, 219],
  233900051: [119, 77, 37],
  233900052: [240, 216, 176],
  233900053: [255, 212, 217],
  233900054: [246, 158, 125],
  233900055: [166, 168, 171],
  233900056: [255, 212, 0],
  233900058: [188, 105, 49],
  233900060: [218, 75, 139],
  233900068: [208, 208, 244],
  233900069: [221, 142, 55],
  233900070: [153, 95, 48],
  233900071: [255, 255, 255],
  233900162: [207, 58, 62],
  233900163: [94, 104, 104],
  233900165: [146, 109, 198],
  233900170: [167, 167, 211],
  233900171: [153, 153, 153],
  233900172: [219, 219, 219],
  233900173: [242, 135, 47],
  233900174: [219, 219, 219],
  233900175: [221, 101, 18],
  233900176: [122, 206, 182],
  233900177: [239, 239, 239],
  233900178: [255, 235, 235],
  233900179: [242, 191, 190],
  233900180: [135, 112, 96],
  233900181: [209, 132, 55],
  233900184: [227, 211, 204],
  233900185: [248, 236, 219],
  233900186: [252, 217, 211],
  233900187: [217, 174, 131],
  233900190: [252, 198, 195],
  233900191: [254, 213, 36],
  233900194: [76, 76, 76],
  233900195: [255, 255, 255],
  233900197: [255, 255, 255],
  233900198: [115, 180, 21],
  233900199: [250, 247, 242],
  233900201: [255, 230, 232],
  233900202: [252, 206, 167],
  233900203: [255, 255, 255],
  233900204: [206, 139, 93],
  233900206: [241, 176, 121],
  233900207: [253, 198, 144],
  233900209: [252, 221, 177],
  233900214: [31, 34, 40],
  233900215: [95, 75, 78],
  233900216: [190, 230, 248],
};

/** Skin tone index from the wire (`"000"`..`"016"`); anything else is tone 0, as in the original's colour lookup. */
export function skinNumber(s: string | undefined): number {
  const n = Number.parseInt(s ?? '', 10);
  return n >= 0 && n < HUMAN_SKIN_COLORS.length ? n : 0;
}

export function getHumanSkinColor(index: number): RGB {
  if (index >= 0 && index < HUMAN_SKIN_COLORS.length) {
    return HUMAN_SKIN_COLORS[index];
  }
  return HUMAN_SKIN_COLORS[0];
}

export function getAnimalBodyColor(faItemId: number): RGB {
  return ANIMAL_BODY_COLORS[faItemId] ?? [224, 140, 63];
}

export const BASE_CLOTHES: Record<'h' | 'a', readonly [string, string, string]> = {
  h: ['CUTO0011X', 'CUPA000LO', 'CUSH0009Q'],
  a: ['CATO000L8', 'CAPA000BP', 'CASH00001'],
};

/** [S] `InitAvatarBaseItem` (0x29a7f84) & `AvAvatar::_FillEquipBaseSlot` (0x29b0728): default hair / fur when unequipped. */
export const BASE_HEAD_ITEM: Readonly<Record<'MALE' | 'FEMALE' | 'ANIMAL', string>> = {
  MALE: 'CUHA00001',
  FEMALE: 'CUHA00004',
  ANIMAL: 'CAFA0005O',
};

/** All 9 native base items stripped before `/v4/avatar/save/v2` (`NaFashionShopLayer::RequestSaveAvatar` 0x1739438). */
export const NATIVE_BASE_CODES: ReadonlySet<string> = new Set([
  ...BASE_CLOTHES.h,
  ...BASE_CLOTHES.a,
  BASE_HEAD_ITEM.MALE,
  BASE_HEAD_ITEM.FEMALE,
  BASE_HEAD_ITEM.ANIMAL,
]);

// AvAvatar::_SetDressItemRes (0x29b05cc): [top, bottom, shoes] filled by dress slot type.
export function dressSlotsTaken(slot: number): [boolean, boolean, boolean] {
  switch (slot) {
    case 0:
    case 53:
    case 58:
      return [true, false, false];
    case 1:
    case 59:
      return [false, true, false];
    case 2:
      return [false, false, true];
    case 50:
    case 55:
    case 56:
      return [true, true, false];
    case 60:
    case 61:
    case 62:
      return [true, true, true];
    default:
      return [false, false, false];
  }
}

export function parseHexRgb(hex: string): RGB | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/**
 * 1:1 port of cc2ToneShader_Dye_frag (0x30ea460):
 * Mask red takes tone 0, green takes tone 1, blue preserves original sprite art.
 */
export function applyTwoToneDyePixels(
  src: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  maskWidth: number,
  maskHeight: number,
  dyes: readonly DyeTone[],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const tones: Array<[number, number, number, number]> = [
    [1, 1, 1, 1],
    [1, 1, 1, 1],
  ];
  for (let i = 0; i < 2; i++) {
    const d = dyes[i];
    if (!d || !d.colorCode) continue;
    const rgb = parseHexRgb(d.colorCode);
    if (!rgb) continue;
    const alpha = Math.max(0, Math.min(1, 1 - (d.transparency || 0) / 100));
    tones[i] = [(rgb[0] / 255) * alpha, (rgb[1] / 255) * alpha, (rgb[2] / 255) * alpha, alpha];
  }

  for (let y = 0; y < height; y++) {
    const my = Math.min(y, maskHeight - 1);
    for (let x = 0; x < width; x++) {
      const mx = Math.min(x, maskWidth - 1);
      const mo = (my * maskWidth + mx) * 4;
      const r = mask[mo] / 255;
      const g = mask[mo + 1] / 255;
      const b = mask[mo + 2] / 255;
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) {
        const f = r * (1 + b) * tones[0][c] + g * (1 + b) * tones[1][c] + b * (1 - r - g);
        out[o + c] = Math.max(0, Math.min(255, Math.round(src[o + c] * f)));
      }
    }
  }
  return out;
}
