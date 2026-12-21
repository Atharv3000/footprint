export interface CompletedSet {
  exerciseId: string;
  exerciseName: string;
  reps: number;
  weight: number;
  weightUnit: 'kg' | 'lb';
  notes?: string;
}

/** A snapshot per completed round. Later swaps and edits cannot rewrite earlier sets. */
export function completedSet(move: { exerciseId: string; name: string; timed?: boolean; amount: number }, reps: number, weight: number, unit: 'kg' | 'lb'): CompletedSet {
  if (!Number.isFinite(reps) || reps < 1 || !Number.isFinite(weight) || weight < 0) throw new Error('Enter valid reps and a non-negative weight.');
  return { exerciseId: move.exerciseId, exerciseName: move.name, reps: move.timed ? 1 : Math.round(reps), weight, weightUnit: unit,
    ...(move.timed ? { notes: `${move.amount} sec hold` } : {}) };
}
