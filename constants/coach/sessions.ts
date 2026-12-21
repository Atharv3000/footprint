import rawExercises from '@/constants/exercisesData.json';
import type { MuscleGroupKey } from '@/constants/muscleRecoveryEngine';
import type { Level } from './store';

/**
 * Strength sessions. Every move is from the app's exercise library (so the demos work). Without
 * equipment they need nothing but floor space, a wall or a chair; with dumbbells or a gym they use
 * those, and sets, reps and rest follow how long the person has been training.
 */

export type SessionId = 'upper' | 'lower' | 'core' | 'stretch' | 'push' | 'pull' | 'full';
export type Equipment = 'none' | 'dumbbells' | 'gym';
/** How long someone has been doing strength training. */
export type Experience = 'new' | 'under1' | 'oneToThree' | 'threePlus';
/** Who a session is for. A plain level still works (no equipment, no experience given). */
export interface SessionProfile { level: Level; equipment?: Equipment; experience?: Experience }

/** The ways a week of strength days can be laid out. */
export type Split = 'rotate' | 'full' | 'upperLower' | 'ppl' | 'upper' | 'lower' | 'core' | 'custom';
export const SPLITS: { value: Split; title: string; sub: string }[] = [
  { value: 'rotate', title: 'Upper, legs, core', sub: 'Takes turns' },
  { value: 'full', title: 'Full body', sub: 'Everything, every time' },
  { value: 'upperLower', title: 'Upper / lower', sub: 'Alternates' },
  { value: 'ppl', title: 'Push, pull, legs', sub: 'Classic three-way split' },
  { value: 'upper', title: 'Upper body only', sub: 'Every strength day' },
  { value: 'lower', title: 'Legs only', sub: 'Every strength day' },
  { value: 'core', title: 'Core only', sub: 'Every strength day' },
];
/** The sessions a split of your own can be built from, in the order they are offered. */
export const SPLIT_PARTS: { id: SessionId; title: string }[] = [
  { id: 'push', title: 'Push' }, { id: 'pull', title: 'Pull' }, { id: 'lower', title: 'Legs' },
  { id: 'upper', title: 'Upper body' }, { id: 'core', title: 'Core' }, { id: 'full', title: 'Full body' },
];
/** The most sessions a split of your own can hold before it starts again. */
export const MAX_SPLIT_DAYS = 7;

/** Sessions a split takes turns through. `custom` is the order for a split of your own. */
export function rotationFor(split: Split | undefined, custom?: SessionId[]): SessionId[] {
  switch (split) {
    case 'custom': return custom?.length ? custom : ['upper', 'lower', 'core'];
    case 'full': return ['full'];
    case 'upperLower': return ['upper', 'lower'];
    case 'ppl': return ['push', 'pull', 'lower'];
    case 'upper': return ['upper'];
    case 'lower': return ['lower'];
    case 'core': return ['core'];
    default: return ['upper', 'lower', 'core'];
  }
}

export const EQUIPMENT: { value: Equipment; title: string; sub: string; icon: string }[] = [
  { value: 'none', title: 'No equipment', sub: 'Bodyweight at home', icon: 'home' },
  { value: 'dumbbells', title: 'Dumbbells', sub: 'A pair at home', icon: 'barbell-outline' },
  { value: 'gym', title: 'Full gym', sub: 'Barbells, cables and machines', icon: 'business' },
];
export const EXPERIENCE: { value: Experience; title: string }[] = [
  { value: 'new', title: 'Just starting' },
  { value: 'under1', title: 'Less than a year' },
  { value: 'oneToThree', title: '1–3 years' },
  { value: 'threePlus', title: '3+ years' },
];

export interface Move {
  exerciseId: string;
  name: string;
  /** One sentence, said the way a coach would say it. */
  cue: string;
  /** Reps, or seconds when `timed`. */
  amount: number;
  timed?: boolean;
  perSide?: boolean;
  /** Warm-ups and stretches don't count as muscle work for recovery. */
  warmup?: boolean;
  imageUrl?: string;
  /** An easier version to swap in. */
  easier?: Omit<Move, 'easier'>;
}

export interface Session {
  id: SessionId;
  title: string;
  /** Short reason shown on the plan, e.g. "Arms, chest and back". */
  focus: string;
  rounds: number;
  moves: Move[];
  minutes: number;
  muscles: MuscleGroupKey[];
}

const IMAGES: Record<string, string | undefined> = Object.fromEntries(
  (rawExercises as { id: string; imageUrl?: string }[]).map(e => [e.id, e.imageUrl]),
);

export const imageFor = (exerciseId: string) => IMAGES[exerciseId];

function move(m: Omit<Move, 'imageUrl' | 'easier'> & { easier?: Omit<Move, 'easier' | 'imageUrl'> }): Move {
  return {
    ...m,
    imageUrl: IMAGES[m.exerciseId],
    easier: m.easier && { ...m.easier, imageUrl: IMAGES[m.easier.exerciseId] },
  };
}

const LIBRARY: Record<'upper' | 'lower' | 'core' | 'stretch', { title: string; focus: string; muscles: MuscleGroupKey[]; moves: (l: Level) => Move[] }> = {
  upper: {
    title: 'Upper body',
    focus: 'Arms, chest and back',
    muscles: ['chest', 'triceps', 'shoulders', 'upper_back'],
    moves: l => [
      move({ exerciseId: 'arm_circles', name: 'Arm circles', cue: 'Small circles forward, then backward. Keep your shoulders relaxed.', amount: 30, timed: true, warmup: true }),
      move({
        exerciseId: 'incline_push_up', name: 'Counter push-ups', amount: l === 'sitting' ? 6 : l === 'some' ? 8 : 12,
        cue: 'Hands on a kitchen counter or sturdy table. Lower your chest slowly, then push away.',
        easier: { exerciseId: 'incline_push_up', name: 'Wall push-ups', amount: 10, cue: 'Hands on a wall at shoulder height. Bend your elbows and lean in, then push back.' },
      }),
      move({ exerciseId: 'superman', name: 'Superman', amount: l === 'active' ? 12 : 8, cue: 'Lie on your front. Lift your arms and chest a little, hold for a breath, lower.' }),
      move({
        exerciseId: 'plank', name: 'Plank', amount: l === 'sitting' ? 15 : l === 'some' ? 20 : 30, timed: true,
        cue: 'Forearms on the floor, body in a straight line. Breathe normally.',
        easier: { exerciseId: 'plank', name: 'Knee plank', amount: 20, timed: true, cue: 'Same as a plank, with your knees on the floor.' },
      }),
    ],
  },
  lower: {
    title: 'Legs',
    focus: 'Legs and hips',
    muscles: ['quads', 'glutes', 'hamstrings'],
    moves: l => [
      move({ exerciseId: 'standing_hip_circles', name: 'Hip circles', cue: 'Hands on hips, draw slow circles. Switch direction halfway.', amount: 30, timed: true, warmup: true }),
      l === 'sitting'
        ? move({ exerciseId: 'sit_squats', name: 'Sit to stand', amount: 8, cue: 'Sit on a chair, stand up without using your hands, sit back down slowly.' })
        : move({
          exerciseId: 'bodyweight_squat', name: 'Squats', amount: l === 'some' ? 10 : 15,
          cue: 'Feet hip-width apart. Sit back as if into a chair, then stand tall.',
          easier: { exerciseId: 'sit_squats', name: 'Sit to stand', amount: 8, cue: 'Sit on a chair, stand up without using your hands, sit back down slowly.' },
        }),
      move({ exerciseId: 'butt_lift_bridge', name: 'Glute bridge', amount: l === 'active' ? 15 : 10, cue: 'Lie on your back, knees bent. Push through your heels to lift your hips, then lower.' }),
      move({ exerciseId: 'side_leg_raises', name: 'Side leg raises', amount: l === 'active' ? 12 : 8, perSide: true, cue: 'Hold a chair for balance. Lift one leg out to the side and lower it slowly.' }),
    ],
  },
  core: {
    title: 'Core',
    focus: 'Stomach and lower back',
    muscles: ['abs'],
    moves: l => [
      move({ exerciseId: 'cat_stretch', name: 'Cat and cow', cue: 'On hands and knees. Round your back, then let it dip. Move with your breath.', amount: 30, timed: true, warmup: true }),
      move({ exerciseId: 'dead_bug', name: 'Dead bug', amount: l === 'active' ? 12 : 8, cue: 'On your back, arms up. Lower the opposite arm and leg, keep your lower back on the floor.' }),
      move({ exerciseId: 'bent_knee_hip_raise', name: 'Knee raises', amount: l === 'active' ? 12 : 8, cue: 'On your back, knees bent. Curl your knees towards your chest, lower slowly.' }),
      move({
        exerciseId: 'plank', name: 'Plank', amount: l === 'sitting' ? 15 : l === 'some' ? 20 : 30, timed: true,
        cue: 'Forearms on the floor, body in a straight line. Breathe normally.',
        easier: { exerciseId: 'plank', name: 'Knee plank', amount: 20, timed: true, cue: 'Same as a plank, with your knees on the floor.' },
      }),
    ],
  },
  stretch: {
    title: 'Stretch',
    focus: 'Loosen up',
    muscles: [],
    moves: () => [
      move({ exerciseId: 'cat_stretch', name: 'Cat and cow', cue: 'On hands and knees. Round your back, then let it dip. Move with your breath.', amount: 40, timed: true, warmup: true }),
      move({ exerciseId: 'standing_hip_flexors', name: 'Hip flexor stretch', cue: 'Step one foot back, tuck your hips under until you feel the front of the hip stretch.', amount: 30, timed: true, perSide: true, warmup: true }),
      move({ exerciseId: 'hamstring_stretch', name: 'Hamstring stretch', cue: 'Lie on your back and lift one straight leg. Hold behind the thigh, no bouncing.', amount: 30, timed: true, perSide: true, warmup: true }),
      move({ exerciseId: 'childs_pose', name: "Child's pose", cue: 'Knees wide, sit back on your heels and reach your arms forward. Let your breath slow down.', amount: 40, timed: true, warmup: true }),
    ],
  },
};

// ---------- with equipment ----------

type W = { id: string; name: string; cue: string; iso?: boolean; perSide?: boolean; timed?: number };
const W_SESSIONS: Record<'dumbbells' | 'gym', Record<Exclude<SessionId, 'stretch'>, W[]>> = {
  dumbbells: {
    upper: [
      { id: 'dumbbell_bench_press', name: 'Dumbbell bench press', cue: 'Lie on a bench or the floor, press both dumbbells up over your chest, lower slowly.' },
      { id: 'one_arm_dumbbell_row', name: 'One-arm row', perSide: true, cue: 'Hand and knee on a bench, pull the dumbbell to your hip, elbow close.' },
      { id: 'dumbbell_shoulder_press', name: 'Shoulder press', cue: 'Dumbbells at your shoulders, press straight up without arching your back.' },
      { id: 'dumbbell_bicep_curl', name: 'Bicep curl', iso: true, cue: 'Elbows by your sides, curl up, lower all the way.' },
      { id: 'side_lateral_raise', name: 'Lateral raise', iso: true, cue: 'Raise the dumbbells out to the side to shoulder height, lead with the elbows.' },
    ],
    lower: [
      { id: 'goblet_squat', name: 'Goblet squat', cue: 'Hold one dumbbell at your chest, sit down between your heels, drive up.' },
      { id: 'stiff_legged_dumbbell_deadlift', name: 'Romanian deadlift', cue: 'Soft knees, push your hips back until you feel your hamstrings, stand tall.' },
      { id: 'dumbbell_lunges', name: 'Lunges', perSide: true, cue: 'Long step forward, back knee towards the floor, push back up.' },
      { id: 'dumbbell_step_ups', name: 'Step-ups', perSide: true, iso: true, cue: 'Step onto a sturdy box or step, stand all the way up, step down slowly.' },
    ],
    core: [
      { id: 'russian_twist', name: 'Russian twist', cue: 'Lean back holding a dumbbell, turn side to side from your ribs.' },
      { id: 'dead_bug', name: 'Dead bug', cue: 'On your back, arms up. Lower the opposite arm and leg, keep your lower back down.' },
      { id: 'weighted_crunches', name: 'Weighted crunch', cue: 'Hold a dumbbell on your chest, curl your shoulders off the floor.' },
      { id: 'plank', name: 'Plank', timed: 45, cue: 'Forearms down, body in a straight line, squeeze everything.' },
    ],
    push: [
      { id: 'dumbbell_bench_press', name: 'Dumbbell bench press', cue: 'Press both dumbbells up over your chest, lower slowly.' },
      { id: 'incline_dumbbell_press', name: 'Incline press', cue: 'Bench tilted up, press up and slightly back over your face.' },
      { id: 'dumbbell_shoulder_press', name: 'Shoulder press', cue: 'Press straight up without arching your back.' },
      { id: 'side_lateral_raise', name: 'Lateral raise', iso: true, cue: 'Out to the side to shoulder height, slow on the way down.' },
      { id: 'dumbbell_flyes', name: 'Flyes', iso: true, cue: 'Arms wide with a slight bend, hug the dumbbells together over your chest.' },
    ],
    pull: [
      { id: 'bent_over_two_dumbbell_row', name: 'Bent-over row', cue: 'Hinge forward, flat back, row both dumbbells to your ribs.' },
      { id: 'one_arm_dumbbell_row', name: 'One-arm row', perSide: true, cue: 'Pull the dumbbell to your hip, elbow close.' },
      { id: 'stiff_legged_dumbbell_deadlift', name: 'Romanian deadlift', cue: 'Hips back, flat back, stand tall.' },
      { id: 'hammer_curls', name: 'Hammer curl', iso: true, cue: 'Thumbs up, curl without swinging.' },
      { id: 'dumbbell_bicep_curl', name: 'Bicep curl', iso: true, cue: 'Elbows by your sides, lower all the way.' },
    ],
    full: [
      { id: 'goblet_squat', name: 'Goblet squat', cue: 'Dumbbell at your chest, sit down between your heels, drive up.' },
      { id: 'dumbbell_bench_press', name: 'Dumbbell bench press', cue: 'Press up over your chest, lower slowly.' },
      { id: 'bent_over_two_dumbbell_row', name: 'Bent-over row', cue: 'Flat back, row to your ribs.' },
      { id: 'stiff_legged_dumbbell_deadlift', name: 'Romanian deadlift', cue: 'Hips back until your hamstrings stretch, stand tall.' },
      { id: 'dumbbell_shoulder_press', name: 'Shoulder press', cue: 'Press straight up, ribs down.' },
    ],
  },
  gym: {
    upper: [
      { id: 'bench_press', name: 'Bench press', cue: 'Feet planted, shoulder blades back, lower the bar to your chest and press.' },
      { id: 'barbell_row', name: 'Barbell row', cue: 'Hinge forward, flat back, pull the bar to your stomach.' },
      { id: 'overhead_press', name: 'Overhead press', cue: 'Bar from your collarbone to overhead, squeeze your glutes.' },
      { id: 'wide_grip_lat_pulldown', name: 'Lat pulldown', cue: 'Pull the bar to your upper chest, elbows down and back.' },
      { id: 'triceps_pushdown', name: 'Triceps pushdown', iso: true, cue: 'Elbows pinned, push down until your arms are straight.' },
      { id: 'dumbbell_bicep_curl', name: 'Bicep curl', iso: true, cue: 'No swinging, lower all the way.' },
    ],
    lower: [
      { id: 'barbell_squat', name: 'Back squat', cue: 'Bar on your upper back, brace, sit down to at least parallel, drive up.' },
      { id: 'romanian_deadlift', name: 'Romanian deadlift', cue: 'Bar close to your legs, hips back, flat back.' },
      { id: 'leg_press', name: 'Leg press', cue: 'Feet shoulder-width, lower until your knees are bent deep, press without locking out.' },
      { id: 'lying_leg_curls', name: 'Leg curl', iso: true, cue: 'Curl your heels to your glutes, lower slowly.' },
      { id: 'standing_calf_raises', name: 'Calf raise', iso: true, cue: 'Full stretch at the bottom, pause at the top.' },
    ],
    core: [
      { id: 'hanging_leg_raise', name: 'Hanging leg raise', cue: 'Hang from a bar, lift your legs without swinging.' },
      { id: 'cable_crunch', name: 'Cable crunch', cue: 'Kneel, rope by your head, crunch your ribs towards your hips.' },
      { id: 'pallof_press', name: 'Pallof press', perSide: true, cue: 'Side-on to the cable, press out and don’t let it turn you.' },
      { id: 'ab_roller', name: 'Ab wheel', cue: 'Roll out as far as you can keep a flat back, pull back in.' },
    ],
    push: [
      { id: 'bench_press', name: 'Bench press', cue: 'Shoulder blades back, bar to your chest, press.' },
      { id: 'overhead_press', name: 'Overhead press', cue: 'Collarbone to overhead, squeeze your glutes.' },
      { id: 'incline_dumbbell_press', name: 'Incline dumbbell press', cue: 'Bench tilted up, press up and slightly back.' },
      { id: 'dips___triceps_version', name: 'Dips', cue: 'Upright body, lower until your elbows are at 90°, press up.' },
      { id: 'side_lateral_raise', name: 'Lateral raise', iso: true, cue: 'Out to shoulder height, slow down.' },
      { id: 'triceps_pushdown', name: 'Triceps pushdown', iso: true, cue: 'Elbows pinned, straighten your arms.' },
    ],
    pull: [
      { id: 'barbell_deadlift', name: 'Deadlift', cue: 'Bar over mid-foot, brace, push the floor away, lock out with your hips.' },
      { id: 'pullups', name: 'Pull-ups', cue: 'Full hang, pull your chest to the bar.' },
      { id: 'seated_cable_rows', name: 'Cable row', cue: 'Sit tall, pull the handle to your stomach, squeeze your shoulder blades.' },
      { id: 'face_pull', name: 'Face pull', iso: true, cue: 'Rope to your forehead, elbows high, pull it apart.' },
      { id: 'hammer_curls', name: 'Hammer curl', iso: true, cue: 'Thumbs up, no swinging.' },
    ],
    full: [
      { id: 'barbell_squat', name: 'Back squat', cue: 'Brace, sit down to parallel, drive up.' },
      { id: 'bench_press', name: 'Bench press', cue: 'Bar to your chest, press.' },
      { id: 'barbell_row', name: 'Barbell row', cue: 'Flat back, pull to your stomach.' },
      { id: 'romanian_deadlift', name: 'Romanian deadlift', cue: 'Hips back, flat back.' },
      { id: 'overhead_press', name: 'Overhead press', cue: 'Collarbone to overhead.' },
    ],
  },
};

const EXTRA_TITLES: Record<'push' | 'pull' | 'full', { title: string; focus: string; muscles: MuscleGroupKey[] }> = {
  push: { title: 'Push', focus: 'Chest, shoulders and triceps', muscles: ['chest', 'shoulders', 'triceps'] },
  pull: { title: 'Pull', focus: 'Back and biceps', muscles: ['lats', 'upper_back', 'biceps', 'hamstrings'] },
  full: { title: 'Full body', focus: 'Legs, chest, back and shoulders', muscles: ['quads', 'glutes', 'hamstrings', 'chest', 'upper_back', 'shoulders'] },
};

/** Without equipment, push, pull and full body are made from the bodyweight sessions. */
function bodyweightMoves(id: SessionId, l: Level): Move[] {
  if (id === 'upper' || id === 'lower' || id === 'core' || id === 'stretch') return LIBRARY[id].moves(l);
  const up = LIBRARY.upper.moves(l), lo = LIBRARY.lower.moves(l), co = LIBRARY.core.moves(l);
  if (id === 'push') return up.filter(m => m.exerciseId !== 'superman');
  if (id === 'pull') return [up[0], up.find(m => m.exerciseId === 'superman')!, lo.find(m => m.exerciseId === 'butt_lift_bridge')!, co.find(m => m.exerciseId === 'dead_bug')!].filter(Boolean);
  return [up[0], lo[0], ...up.filter(m => !m.warmup).slice(0, 1), ...lo.filter(m => !m.warmup).slice(0, 2), ...co.filter(m => !m.warmup).slice(0, 1)];
}

const EXP_REPS: Record<Experience, number> = { new: 12, under1: 10, oneToThree: 8, threePlus: 6 };
const EXP_SETS: Record<Experience, number> = { new: 2, under1: 3, oneToThree: 4, threePlus: 5 };
const EXP_REST: Record<Experience, number> = { new: 60, under1: 75, oneToThree: 90, threePlus: 120 };
const EXP_HARD: Record<Experience, number> = { new: 1, under1: 1, oneToThree: 1.3, threePlus: 1.6 };

export function buildSession(id: SessionId, who: Level | SessionProfile, roundsOverride?: number): Session {
  const p: SessionProfile = typeof who === 'string' ? { level: who } : who;
  const level = p.level;
  const exp = p.experience;
  const equipment = p.equipment ?? 'none';
  const meta = id === 'push' || id === 'pull' || id === 'full' ? EXTRA_TITLES[id] : LIBRARY[id];

  // with equipment: sets and reps follow training experience
  if (equipment !== 'none' && id !== 'stretch') {
    const e = exp ?? (level === 'athlete' ? 'threePlus' : level === 'trained' ? 'oneToThree' : level === 'active' ? 'under1' : 'new');
    const warm = bodyweightMoves(id, level).filter(m => m.warmup).slice(0, 1);
    const main = W_SESSIONS[equipment][id].map(w => move({
      exerciseId: w.id, name: w.name, cue: w.cue, perSide: w.perSide,
      amount: w.timed ?? EXP_REPS[e] + (w.iso ? 4 : 0), timed: !!w.timed,
    }));
    const rounds = roundsOverride ?? EXP_SETS[e];
    const moves = [...warm, ...main];
    const work = moves.reduce((sum, m) => {
      const secs = (m.timed ? m.amount : m.amount * 3) * (m.perSide ? 2 : 1);
      return sum + (m.warmup ? secs : (secs + EXP_REST[e]) * rounds);
    }, 0);
    return { id, title: meta.title, focus: meta.focus, rounds, moves, minutes: Math.max(10, Math.round(work / 60 / 5) * 5), muscles: meta.muscles };
  }

  // bodyweight: the two top levels (or years of training) start from the 'active' amounts and add on top
  const hard = Math.max(level === 'trained' ? 1.4 : level === 'athlete' ? 1.8 : 1, exp ? EXP_HARD[exp] : 1);
  const moves = bodyweightMoves(id, hard > 1 ? 'active' : level).map(m => (hard > 1 && !m.warmup ? { ...m, amount: Math.round((m.amount * hard) / (m.timed ? 5 : 1)) * (m.timed ? 5 : 1) } : m));
  const levelRounds = level === 'athlete' ? 5 : level === 'trained' ? 4 : level === 'active' ? 3 : 2;
  const rounds = roundsOverride ?? (id === 'stretch' ? 1 : Math.max(levelRounds, exp ? EXP_SETS[exp] - 1 : 0));
  // warm-up runs once; the rest repeats. ~3 s per rep, 30 s rest between moves.
  const work = moves.reduce((sum, m) => {
    const secs = (m.timed ? m.amount : m.amount * 3) * (m.perSide ? 2 : 1);
    return sum + (m.warmup && id !== 'stretch' ? secs : (secs + (id === 'stretch' ? 10 : 30)) * rounds);
  }, 0);
  return { id, title: meta.title, focus: meta.focus, rounds, moves, minutes: Math.max(5, Math.round(work / 60 / 5) * 5), muscles: meta.muscles };
}

export const SESSION_IDS: SessionId[] = ['upper', 'lower', 'core'];
