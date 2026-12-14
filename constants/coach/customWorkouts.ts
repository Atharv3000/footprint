import { DeviceEventEmitter } from 'react-native';
import rawExercises from '@/constants/exercisesData.json';
import { loadCustomRoutines, saveCustomRoutines, type CustomRoutine } from '@/constants/workoutStorage';
import type { Move, Session } from './sessions';

/** Workouts people build themselves. Stored with the app's routines, plus how many rounds to do. */
export type CustomWorkout = CustomRoutine & { rounds?: number };
export const CUSTOM_WORKOUTS_CHANGED = 'footprint:custom-workouts-changed';

export interface LibraryExercise { id: string; name: string; category: string; equipment?: string; imageUrl?: string; defaultReps?: number }
export const EXERCISES = rawExercises as LibraryExercise[];
const BY_ID = new Map(EXERCISES.map(e => [e.id, e]));
export const exerciseById = (id: string) => BY_ID.get(id);

export const CATEGORIES: { value: string; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'chest', label: 'Chest' }, { value: 'back', label: 'Back' }, { value: 'legs', label: 'Legs' },
  { value: 'shoulders', label: 'Shoulders' }, { value: 'arms', label: 'Arms' }, { value: 'core', label: 'Core' }, { value: 'cardio', label: 'Cardio' },
];

export const loadCustomWorkouts = (userId: string) => loadCustomRoutines(userId) as Promise<CustomWorkout[]>;

export async function saveCustomWorkout(userId: string, w: CustomWorkout) {
  const all = await loadCustomWorkouts(userId);
  const i = all.findIndex(x => x.id === w.id);
  if (i >= 0) all[i] = w; else all.unshift(w);
  await saveCustomRoutines(userId, all);
  DeviceEventEmitter.emit(CUSTOM_WORKOUTS_CHANGED);
}

export async function removeCustomWorkout(userId: string, id: string) {
  const all = await loadCustomWorkouts(userId);
  await saveCustomRoutines(userId, all.filter(x => x.id !== id));
  DeviceEventEmitter.emit(CUSTOM_WORKOUTS_CHANGED);
}

/** Minutes a workout takes: about 3 seconds a rep and 30 seconds of rest after each set. */
export function customMinutes(w: Pick<CustomWorkout, 'exercises' | 'rounds'>) {
  const rounds = w.rounds ?? 3;
  const secs = w.exercises.reduce((s, e) => s + (e.reps * 3 + 30) * rounds, 0);
  return Math.max(5, Math.round(secs / 60 / 5) * 5);
}

/** A custom workout in the shape the workout screen runs. */
export function customSession(w: CustomWorkout): Session {
  const moves: Move[] = w.exercises.map(e => {
    const ex = BY_ID.get(e.exerciseId);
    return { exerciseId: e.exerciseId, name: ex?.name ?? e.exerciseId, cue: '', amount: Math.max(1, e.reps), imageUrl: ex?.imageUrl };
  });
  return { id: 'full', title: w.title, focus: '', rounds: w.rounds ?? 3, moves, minutes: customMinutes(w), muscles: [] };
}
