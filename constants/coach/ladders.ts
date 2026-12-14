import { imageFor, type Equipment, type Move } from './sessions';

/**
 * Easier and harder versions of a move. Each ladder is one movement for the same muscles, easiest
 * first; a rung is only offered when the person has the equipment for it.
 */
interface Rung { id: string; name: string; cue: string; timed?: boolean; perSide?: boolean; needs?: Equipment; amount?: number }

const LADDERS: Rung[][] = [
  [
    { id: 'incline_push_up', name: 'Wall push-ups', cue: 'Hands on a wall at shoulder height. Bend your elbows and lean in, then push back.' },
    { id: 'incline_push_up', name: 'Counter push-ups', cue: 'Hands on a kitchen counter or sturdy table. Lower your chest slowly, then push away.' },
    { id: 'pushups', name: 'Push-ups', cue: 'Hands under your shoulders, body in one line. Lower your chest to the floor and push up.' },
    { id: 'push_ups_with_feet_elevated', name: 'Feet-up push-ups', cue: 'Feet on a chair or step, hands on the floor. Lower slowly and push up.' },
  ],
  [
    { id: 'superman', name: 'Superman', cue: 'Lie on your front. Lift your arms and chest a little, hold for a breath, lower.' },
    { id: 'hyperextensions_with_no_hyperextension_bench', name: 'Back extensions', cue: 'Hips on a sturdy bench or sofa arm, feet held. Lower your chest, then lift until your body is straight.' },
  ],
  [
    { id: 'plank', name: 'Knee plank', timed: true, cue: 'Same as a plank, with your knees on the floor.' },
    { id: 'plank', name: 'Plank', timed: true, cue: 'Forearms on the floor, body in a straight line. Breathe normally.' },
    { id: 'side_bridge', name: 'Side plank', timed: true, perSide: true, cue: 'On one forearm, feet stacked. Lift your hips so your body is one straight line.' },
  ],
  [
    { id: 'sit_squats', name: 'Sit to stand', cue: 'Sit on a chair, stand up without using your hands, sit back down slowly.' },
    { id: 'bodyweight_squat', name: 'Squats', cue: 'Feet hip-width apart. Sit back as if into a chair, then stand tall.' },
    { id: 'split_squats', name: 'Split squats', perSide: true, cue: 'One foot a long step behind. Drop the back knee towards the floor, push up through the front heel.' },
    { id: 'freehand_jump_squat', name: 'Jump squats', cue: 'Squat down, jump straight up, land softly and go straight into the next one.' },
  ],
  [
    { id: 'butt_lift_bridge', name: 'Glute bridge', cue: 'Lie on your back, knees bent. Push through your heels to lift your hips, then lower.' },
    { id: 'single_leg_glute_bridge', name: 'Single-leg bridge', perSide: true, cue: 'Same as a bridge with one leg held straight out. Keep your hips level.' },
    { id: 'barbell_glute_bridge', name: 'Barbell glute bridge', needs: 'gym', cue: 'Bar across your hips, shoulders on the floor. Drive your hips up and squeeze at the top.' },
  ],
  [
    { id: 'dead_bug', name: 'Dead bug', cue: 'On your back, arms up. Lower the opposite arm and leg, keep your lower back on the floor.' },
    { id: 'crunches', name: 'Crunches', cue: 'Knees bent, hands by your ears. Curl your shoulders off the floor, lower slowly.' },
    { id: 'jackknife_sit_up', name: 'Jackknife sit-ups', cue: 'Lie flat, then lift your legs and reach for your toes at the same time.' },
  ],
  [
    { id: 'bent_knee_hip_raise', name: 'Knee raises', cue: 'On your back, knees bent. Curl your knees towards your chest, lower slowly.' },
    { id: 'flat_bench_lying_leg_raise', name: 'Leg raises', cue: 'On your back, legs straight. Lift them to vertical and lower without touching the floor.' },
    { id: 'hanging_leg_raise', name: 'Hanging leg raise', needs: 'gym', cue: 'Hang from a bar, lift your legs without swinging.' },
  ],
  [
    { id: 'weighted_crunches', name: 'Weighted crunch', needs: 'dumbbells', cue: 'Hold a dumbbell on your chest, curl your shoulders off the floor.' },
    { id: 'cable_crunch', name: 'Cable crunch', needs: 'gym', cue: 'Kneel, rope by your head, crunch your ribs towards your hips.' },
    { id: 'ab_roller', name: 'Ab wheel', needs: 'gym', cue: 'Roll out as far as you can keep a flat back, pull back in.' },
  ],
  [
    { id: 'dumbbell_bench_press', name: 'Dumbbell bench press', needs: 'dumbbells', cue: 'Press both dumbbells up over your chest, lower slowly.' },
    { id: 'one_arm_dumbbell_bench_press', name: 'One-arm bench press', needs: 'dumbbells', perSide: true, cue: 'One dumbbell at a time. Brace so your body doesn’t roll as you press.' },
  ],
  [
    { id: 'dumbbell_flyes', name: 'Flyes', needs: 'dumbbells', cue: 'Arms wide with a slight bend, hug the dumbbells together over your chest.' },
    { id: 'incline_dumbbell_flyes', name: 'Incline flyes', needs: 'dumbbells', cue: 'Bench tilted up. Open wide, then bring the dumbbells together over your collarbone.' },
  ],
  [
    { id: 'goblet_squat', name: 'Goblet squat', needs: 'dumbbells', cue: 'Hold one dumbbell at your chest, sit down between your heels, drive up.' },
    { id: 'split_squat_with_dumbbells', name: 'Dumbbell split squat', needs: 'dumbbells', perSide: true, cue: 'One foot a long step behind, a dumbbell in each hand. Drop the back knee, push up.' },
  ],
  [
    { id: 'dumbbell_lunges', name: 'Lunges', needs: 'dumbbells', perSide: true, cue: 'Long step forward, back knee towards the floor, push back up.' },
    { id: 'barbell_lunge', name: 'Barbell lunge', needs: 'gym', perSide: true, cue: 'Bar on your upper back. Long step forward, back knee down, push back up.' },
  ],
  [
    { id: 'leg_press', name: 'Leg press', needs: 'gym', cue: 'Feet shoulder-width, lower until your knees are bent deep, press without locking out.' },
    { id: 'barbell_squat', name: 'Back squat', needs: 'gym', cue: 'Bar on your upper back, brace, sit down to at least parallel, drive up.' },
    { id: 'front_squat_clean_grip', name: 'Front squat', needs: 'gym', cue: 'Bar on the front of your shoulders, elbows high. Stay upright all the way down.' },
  ],
  [
    { id: 'stiff_legged_dumbbell_deadlift', name: 'Romanian deadlift', needs: 'dumbbells', cue: 'Soft knees, push your hips back until you feel your hamstrings, stand tall.' },
    { id: 'romanian_deadlift', name: 'Barbell Romanian deadlift', needs: 'gym', cue: 'Bar close to your legs, hips back, flat back.' },
    { id: 'romanian_deadlift_from_deficit', name: 'Deficit Romanian deadlift', needs: 'gym', cue: 'Stand on a plate so the bar travels further. Hips back, flat back.' },
  ],
  [
    { id: 'barbell_deadlift', name: 'Deadlift', needs: 'gym', cue: 'Bar over mid-foot, brace, push the floor away, lock out with your hips.' },
    { id: 'deficit_deadlift', name: 'Deficit deadlift', needs: 'gym', cue: 'Stand on a plate. Same deadlift, a longer pull from the floor.' },
  ],
  [
    { id: 'one_arm_dumbbell_row', name: 'One-arm row', needs: 'dumbbells', perSide: true, cue: 'Hand and knee on a bench, pull the dumbbell to your hip, elbow close.' },
    { id: 'bent_over_two_dumbbell_row', name: 'Bent-over row', needs: 'dumbbells', cue: 'Hinge forward, flat back, row both dumbbells to your ribs.' },
    { id: 'barbell_row', name: 'Barbell row', needs: 'gym', cue: 'Hinge forward, flat back, pull the bar to your stomach.' },
  ],
  [
    { id: 'seated_cable_rows', name: 'Cable row', needs: 'gym', cue: 'Sit tall, pull the handle to your stomach, squeeze your shoulder blades.' },
    { id: 't_bar_row_with_handle', name: 'T-bar row', needs: 'gym', cue: 'Hinge over the bar, flat back, pull the handle to your chest.' },
  ],
  [
    { id: 'wide_grip_lat_pulldown', name: 'Lat pulldown', needs: 'gym', cue: 'Pull the bar to your upper chest, elbows down and back.' },
    { id: 'pullups', name: 'Pull-ups', needs: 'gym', cue: 'Full hang, pull your chest to the bar.' },
    { id: 'weighted_pull_ups', name: 'Weighted pull-ups', needs: 'gym', cue: 'A plate on a belt or a dumbbell between your feet. Full hang, chest to the bar.' },
  ],
  [
    { id: 'dumbbell_shoulder_press', name: 'Shoulder press', needs: 'dumbbells', cue: 'Dumbbells at your shoulders, press straight up without arching your back.' },
    { id: 'overhead_press', name: 'Overhead press', needs: 'gym', cue: 'Bar from your collarbone to overhead, squeeze your glutes.' },
  ],
  [
    { id: 'side_lateral_raise', name: 'Lateral raise', needs: 'dumbbells', cue: 'Raise the dumbbells out to the side to shoulder height, lead with the elbows.' },
    { id: 'side_laterals_to_front_raise', name: 'Side-to-front raise', needs: 'dumbbells', cue: 'Raise out to the side, sweep to the front at shoulder height, lower.' },
  ],
  [
    { id: 'dumbbell_bicep_curl', name: 'Bicep curl', needs: 'dumbbells', cue: 'Elbows by your sides, curl up, lower all the way.' },
    { id: 'incline_dumbbell_curl', name: 'Incline curl', needs: 'dumbbells', cue: 'Lean back on a tilted bench so your arms hang behind you, then curl.' },
  ],
  [
    { id: 'hammer_curls', name: 'Hammer curl', needs: 'dumbbells', cue: 'Thumbs up, curl without swinging.' },
    { id: 'zottman_curl', name: 'Zottman curl', needs: 'dumbbells', cue: 'Curl up palms up, turn your palms down at the top, lower slowly.' },
  ],
  [
    { id: 'bench_dips', name: 'Bench dips', cue: 'Hands on a chair behind you, legs out. Bend your elbows to 90°, press up.' },
    { id: 'triceps_pushdown', name: 'Triceps pushdown', needs: 'gym', cue: 'Elbows pinned, push down until your arms are straight.' },
    { id: 'dips___triceps_version', name: 'Dips', needs: 'gym', cue: 'Upright body, lower until your elbows are at 90°, press up.' },
    { id: 'ring_dips', name: 'Ring dips', needs: 'gym', cue: 'Same dip on rings. Keep them close to your sides and steady.' },
  ],
];

const RANK: Record<Equipment, number> = { none: 0, dumbbells: 1, gym: 2 };

function toMove(from: Move, r: Rung, harder: boolean): Move {
  let amount = from.amount;
  if (!!r.timed !== !!from.timed) amount = r.amount ?? (r.timed ? 20 : 8);
  else if (!r.timed) {
    // a harder version starts with fewer reps; one side at a time, fewer again
    if (harder) amount = Math.max(4, Math.round(amount * (r.perSide && !from.perSide ? 0.6 : 0.75)));
    else if (from.perSide && !r.perSide) amount = Math.round(amount * 1.4);
  } else if (r.perSide && !from.perSide) amount = Math.max(10, Math.round((amount * 0.6) / 5) * 5);
  return { exerciseId: r.id, name: r.name, cue: r.cue, amount, timed: r.timed, perSide: r.perSide, imageUrl: imageFor(r.id) };
}

/** The next version down and up from a move, if there is one this person can do. */
export function swapsFor(m: Move, equipment: Equipment = 'none'): { easier?: Move; harder?: Move } {
  if (m.warmup) return {};
  for (const ladder of LADDERS) {
    let i = ladder.findIndex(r => r.id === m.exerciseId && r.name === m.name);
    if (i < 0) for (let k = ladder.length - 1; k >= 0; k--) if (ladder[k].id === m.exerciseId) { i = k; break; }
    if (i < 0) continue;
    const ok = (r?: Rung) => !!r && RANK[r.needs ?? 'none'] <= RANK[equipment];
    const down = ladder[i - 1], up = ladder[i + 1];
    return { easier: ok(down) ? toMove(m, down, false) : undefined, harder: ok(up) ? toMove(m, up, true) : undefined };
  }
  return {};
}
