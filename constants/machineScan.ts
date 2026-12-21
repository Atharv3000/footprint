import { aiRequest } from './aiServer';
import { exerciseById, loadCustomWorkouts, saveCustomWorkout, type CustomWorkout } from './coach/customWorkouts';

/** A gym machine as the scanner describes it (footprint_ai/data/gym_machines.json). */
export interface GymMachine {
  key: string;
  name: string;
  /** The library exercise whose animated figure shows the move. */
  exerciseId: string;
  muscles: string[];
  /** Three short steps, in order. */
  steps: string[];
  tip: string;
  /** Reps in a set; 0 for cardio machines, which are done for time. */
  reps: number;
  /** What to do the first time: "3 sets of 10", "10 minutes at a brisk walk". */
  start: string;
  /** Share of the match this machine got, 0 to 1. */
  confidence: number;
}

export interface MachineScan {
  /** False when the photo doesn't look like gym equipment. */
  found: boolean;
  /** True when the match is strong enough to state; otherwise it is offered as a guess. */
  sure?: boolean;
  machine?: GymMachine;
  /** The next most likely machines, for "not this one". */
  options: GymMachine[];
  reason?: string;
}

export type MachineScanResult = { ok: true; scan: MachineScan } | { ok: false; error: string; offline?: boolean };

/** Name the machine in a photo (base64 JPEG). Never throws. */
export async function identifyMachineAsync(base64: string): Promise<MachineScanResult> {
  const r = await aiRequest<MachineScan>('identify_machine', { image: base64 }, 25000);
  if (r.ok && r.data) return { ok: true, scan: r.data };
  return { ok: false, offline: r.offline, error: r.offline ? 'The scanner could not be reached. Check your connection and try again.' : r.error || 'That photo could not be read.' };
}

let all: GymMachine[] | null = null;
/** Every machine the scanner knows, for picking one by hand. */
export async function listMachinesAsync(): Promise<GymMachine[]> {
  if (all) return all;
  const r = await aiRequest<{ machines: GymMachine[] }>('list_machines', {}, 10000);
  if (r.ok && r.data?.machines?.length) all = r.data.machines;
  return all ?? [];
}

export const machineImage = (m: Pick<GymMachine, 'exerciseId'>) => exerciseById(m.exerciseId)?.imageUrl;

/** The workout that scanned machines collect in. */
export const MACHINE_WORKOUT_ID = 'routine_gym_machines';

/** Add a machine's move to the "Gym machines" workout (made the first time). Returns the workout and whether it was already there. */
export async function addMachineToWorkout(userId: string, m: GymMachine): Promise<{ workout: CustomWorkout; already: boolean }> {
  const mine = await loadCustomWorkouts(userId);
  const workout: CustomWorkout = mine.find(w => w.id === MACHINE_WORKOUT_ID)
    ?? { id: MACHINE_WORKOUT_ID, title: 'Gym machines', color: '#65a30d', category: 'legs', exercises: [], rounds: 3 };
  const already = workout.exercises.some(e => e.exerciseId === m.exerciseId);
  if (!already) {
    workout.exercises = [...workout.exercises, { exerciseId: m.exerciseId, reps: Math.max(1, m.reps), weight: 0 }];
    await saveCustomWorkout(userId, workout);
  }
  return { workout, already };
}
