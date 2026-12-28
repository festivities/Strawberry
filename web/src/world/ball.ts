/** The ball of LINE Stadium: messages (Cherry `internal/lpn/square_soccer.go`) and flight (`NaWorldSoccerBall`). */
import { pbAllBytes, pbBytes, pbConcat, pbFirstBigInt, pbFirstBytes, pbFirstNumber, pbScan, pbVarint } from '../net/proto';
import type { Dir4, WorldPoint } from './iso';

export const NPC_BALL = 0x3010002;
/** Half the box around the ball that takes a tap [S] `NaWorldSoccer::GetTouchesState` 0x1df49d0. */
export const BALL_REACH = 102;
export const KICK_GOAL = 4;

export interface Kick {
  aid: string;
  type: number;
  /** Milliseconds the kick itself takes before the ball leaves. */
  delay: number;
  from: WorldPoint;
  path: Array<WorldPoint & { ms: number }>;
}

const at = (b: Uint8Array | null): WorldPoint => ({ px: b ? pbFirstNumber(b, 1) : 0, py: b ? pbFirstNumber(b, 2) : 0 });

export function decodeKick(b: Uint8Array): Kick {
  const ms: number[] = [];
  pbScan(b, (f) => {
    if (f.fieldNum === 9 && f.wireType === 0) ms.push(Number(f.varint));
  });
  return {
    aid: pbFirstBigInt(b, 1).toString(),
    type: pbFirstNumber(b, 7),
    delay: pbFirstNumber(b, 8),
    from: at(pbFirstBytes(b, 3)),
    path: pbAllBytes(b, 4).map((p, i) => ({ ...at(p), ms: ms[i] ?? 0 })),
  };
}

/** The kick goes somewhere within the quarter the avatar faces [S] `NaWorldManager::_SendKickBall_2_0` 0x18fcac4. */
export const kickDegrees = (dir: Dir4, chance = Math.random()): number => [270, 0, 90, 180][dir] + Math.floor(chance * 91);

export const encodeKick = (serial: number, me: WorldPoint, degrees: number): Uint8Array =>
  pbConcat(pbVarint(1, serial), pbBytes(2, pbConcat(pbVarint(1, Math.round(me.px)), pbVarint(2, Math.round(me.py)))), pbVarint(3, degrees));

export interface BallPose extends WorldPoint {
  height: number;
  /** Degrees. */
  spin: number;
  done: boolean;
}

/**
 * The ball `ms` after it left the foot. It rolls to every point but the last; there it bounces: 2/3 of the way in 0.7 of
 * the time, 8/9 of the rest in 0.45 at 0.3 of the height, and slides home in another 0.45 [S] `PattenInit` 0x1df30ac,
 * `PattenBounce` 0x1df2c14, `CallbackBounce` 0x1df35d4.
 */
export function ballAt(k: Kick, ms: number, height = 65): BallPose {
  let from = k.from;
  let spin = 0;
  const between = (a: WorldPoint, b: WorldPoint, t: number): WorldPoint => ({ px: a.px + (b.px - a.px) * t, py: a.py + (b.py - a.py) * t });
  for (const [i, to] of k.path.entries()) {
    if (i < k.path.length - 1) {
      if (ms < to.ms) return { ...between(from, to, ms / to.ms), height: 0, spin: spin + (360 * ms) / to.ms, done: false };
      ms -= to.ms;
      from = to;
      spin += 360;
      continue;
    }
    for (const [share, time, lift, turn] of [
      [2 / 3, 0.7, 1, 360],
      [8 / 9, 0.45, 0.3, 75],
      [1, 0.45, 0, 25],
    ]) {
      const end = between(from, to, share);
      const long = to.ms * time;
      if (ms < long) {
        let t = ms / long;
        if (!lift) t = 1 - 2 ** (-10 * t);
        return { ...between(from, end, t), height: height * lift * 4 * t * (1 - t), spin: spin + turn * t, done: false };
      }
      ms -= long;
      from = end;
      spin += turn;
    }
  }
  return { ...from, height: 0, spin, done: true };
}
