import AsyncStorage from '@react-native-async-storage/async-storage';
import { swapsFor } from './ladders';
import type { Equipment, Move } from './sessions';

/**
 * What the person picked when a move was too hard or too easy. The pick is remembered against the move
 * the plan gave them, so the next session starts on the version they chose, and every pick is logged
 * (which way, from what, to what, when) so the plan can see which moves were too much or too little.
 */
export type SwapDir = 'easier' | 'harder';
export interface SwapPick { exerciseId: string; name: string; dir: SwapDir; at: string }
export interface SwapEvent { at: string; session: string; from: string; to: string; dir: SwapDir }
export interface SwapData { picks: Record<string, SwapPick>; log: SwapEvent[] }

const KEY = (uid: string) => `@footprint_coach_swaps_v1_${uid}`;
const LOG_LIMIT = 200;
const same = (a: Pick<Move, 'exerciseId' | 'name'>, b: Pick<Move, 'exerciseId' | 'name'>) => a.exerciseId === b.exerciseId && a.name === b.name;
export const swapKey = (m: Pick<Move, 'exerciseId' | 'name'>) => `${m.exerciseId}|${m.name}`;

export async function loadSwaps(uid: string): Promise<SwapData> {
  try {
    const raw = await AsyncStorage.getItem(KEY(uid));
    const d = raw ? JSON.parse(raw) : null;
    return { picks: d?.picks ?? {}, log: Array.isArray(d?.log) ? d.log : [] };
  } catch {
    return { picks: {}, log: [] };
  }
}

/** Walk the ladder from the plan's move to the picked one, so reps and holds are worked out the usual way. */
function walk(original: Move, target: Pick<Move, 'exerciseId' | 'name'>, dir: SwapDir, equipment: Equipment): Move | null {
  let m = original;
  for (let i = 0; i < 6; i++) {
    const next = swapsFor(m, equipment)[dir];
    if (!next) return null;
    if (same(next, target)) return next;
    m = next;
  }
  return null;
}

/** The plan's moves with the person's remembered picks swapped in. */
export function applySwaps(moves: Move[], picks: Record<string, SwapPick>, equipment: Equipment = 'none'): Move[] {
  return moves.map(m => {
    const pick = picks[swapKey(m)];
    return (pick && walk(m, pick, pick.dir, equipment)) || m;
  });
}

/** Which way a move is from the one the plan gave, or null when it is the plan's own move. */
export function pickedDir(original: Move, now: Move, equipment: Equipment = 'none'): SwapDir | null {
  if (same(original, now)) return null;
  return walk(original, now, 'easier', equipment) ? 'easier' : walk(original, now, 'harder', equipment) ? 'harder' : null;
}

/** Remember a swap. `pressed` is the button they tapped; the pick is stored relative to the plan's move. */
export async function recordSwap(uid: string, session: string, original: Move, from: Move, to: Move, pressed: SwapDir, equipment: Equipment = 'none'): Promise<SwapData> {
  const data = await loadSwaps(uid);
  const at = new Date().toISOString();
  const dir = pickedDir(original, to, equipment);
  if (dir) data.picks[swapKey(original)] = { exerciseId: to.exerciseId, name: to.name, dir, at };
  else delete data.picks[swapKey(original)];
  data.log = [...data.log, { at, session, from: from.name, to: to.name, dir: pressed }].slice(-LOG_LIMIT);
  await AsyncStorage.setItem(KEY(uid), JSON.stringify(data));
  return data;
}
