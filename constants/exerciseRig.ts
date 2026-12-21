import type { VectorExercise } from './exerciseVector';

/**
 * A body rig built from an exercise's two (or few) photo poses.
 *
 * The photos give 17 points: 0-2 face, 3/4 shoulders, 5/6 elbows, 7/8 wrists, 9/10 hips,
 * 11/12 knees, 13/14 ankles, 15/16 toes (odd = the side nearest the camera). Moving those points in
 * straight lines makes limbs shrink mid-rep and slide, so instead:
 *  - each bone turns about its parent joint and changes length (for foreshortening) smoothly,
 *  - bones are scaled towards human proportions, measured against the figure's own height,
 *  - a hand or foot that stays put in every photo stays planted (two-bone IK on that limb),
 *  - extra points 17 (pelvis), 18 (between the shoulders) and 19 (head centre) hold the body together.
 */
export interface Rig {
  frames: number[][][];
  /** per frame, per bone: [angle, length, dx, dy] */
  bones: number[][][];
  /** per segment (frame i → i+1), per bone: how far, and which way, the bone turns (radians) */
  turn: number[][];
  anchors: number[];
  /** per frame, per limb [nearArm, farArm, nearLeg, farLeg]: which way the elbow or knee bends */
  bend: number[][];
  H: number;
  /** How far each point's body reaches past its joint, for finding the lowest edge. */
  rad: number[];
  /** When the body rests on the floor through the whole rep, its lowest edge is held at `lockY`. */
  lock: boolean;
  lockY: number;
  fit: { s: number; tx: number; ty: number };
  /** Per frame, how far the back bows (see VectorExercise.spine); empty when the back stays straight. */
  spine: number[];
}

const PELVIS = 17, CHEST = 18, HEAD = 19;
/** [parent, child], parents always earlier. */
const BONES: [number, number][] = [
  [PELVIS, CHEST], [CHEST, 3], [CHEST, 4], [PELVIS, 9], [PELVIS, 10], [CHEST, HEAD], [HEAD, 0], [HEAD, 1], [HEAD, 2],
  [3, 5], [5, 7], [4, 6], [6, 8], [9, 11], [11, 13], [13, 15], [10, 12], [12, 14], [14, 16],
];
/** Bone length as a share of standing height (Drillis & Contini), for the bones worth correcting. */
const CANON: Record<string, number> = {
  [`${PELVIS}-${CHEST}`]: 0.29, [`${CHEST}-${HEAD}`]: 0.12,
  '3-5': 0.186, '4-6': 0.186, '5-7': 0.146, '6-8': 0.146,
  '9-11': 0.245, '10-12': 0.245, '11-13': 0.246, '12-14': 0.246,
};
const LIMBS: [number, number, number][] = [[3, 5, 7], [4, 6, 8], [9, 11, 13], [10, 12, 14]];
/**
 * For forearms, shins and feet: the bone they hang off. Their angle is kept relative to it, so an
 * elbow or knee carries its bend through the rep instead of each bone turning on its own (which can
 * fold a joint backwards for a moment).
 */
const PARENT_BONE: number[] = BONES.map(([a]) => (a === 5 || a === 6 || a === 11 || a === 12 || a === 13 || a === 14 ? BONES.findIndex(([, ch]) => ch === a) : -1));
const wrap = (d: number) => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

const mean = (pts: number[][]) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

const cache = new WeakMap<VectorExercise, Rig>();

export function buildRig(demo: VectorExercise): Rig {
  const hit = cache.get(demo);
  if (hit) return hit;
  const frames = demo.frames.map(f => {
    const p = f.map(q => [q[0], q[1]]);
    p[PELVIS] = mean([f[9], f[10]]);
    p[CHEST] = mean([f[3], f[4]]);
    p[HEAD] = mean([f[0], f[1], f[2]]);
    return p;
  });

  // how tall this person is, judged from the bones seen at their longest
  const longest = BONES.map(([a, b]) => Math.max(...frames.map(f => Math.hypot(f[b][0] - f[a][0], f[b][1] - f[a][1]))));
  const H = median(BONES.map(([a, b], i) => (CANON[`${a}-${b}`] ? longest[i] / CANON[`${a}-${b}`] : NaN)).filter(x => Number.isFinite(x) && x > 0)) || 80;
  const scale = BONES.map(([a, b], i) => {
    const want = CANON[`${a}-${b}`];
    return want && longest[i] > 0.5 ? Math.min(1.3, Math.max(0.8, (want * H) / longest[i])) : 1;
  });

  const world = frames.map(f => BONES.map(([a, b], i) => {
    const dx = (f[b][0] - f[a][0]) * scale[i], dy = (f[b][1] - f[a][1]) * scale[i];
    return [Math.atan2(dy, dx), Math.hypot(dx, dy), dx, dy];
  }));
  // forearms, shins and feet as an angle off the bone above them
  const bones = world.map(fb => fb.map((b, i) => (PARENT_BONE[i] >= 0 ? [wrap(b[0] - fb[PARENT_BONE[i]][0]), b[1], b[2], b[3]] : b)));

  // which way the body faces, from where the toes point (side-on photos); 0 if it can't tell
  const facing = frames.map(f => { const t = (f[15][0] - f[13][0]) + (f[16][0] - f[14][0]); return Math.abs(t) > 2 ? Math.sign(t) : 0; });
  const turn = frames.slice(1).map((_, s) => BONES.map((_, i) => {
    const d = wrap(bones[s + 1][i][0] - bones[s][i][0]);
    // joints (relative angles) and small turns: the short way round
    if (PARENT_BONE[i] >= 0 || Math.abs(d) < (Math.PI * 3) / 4) return d;
    // a big swing (an arm overhead, a leg kicked up) goes round whichever side keeps the limb away
    // from the body, and in front of it when that's a tie, never through the body or the short way back
    const alt = d > 0 ? d - 2 * Math.PI : d + 2 * Math.PI;
    const f = frames[s];
    const par = f[BONES[i][0]];
    const cx = (f[PELVIS][0] + f[CHEST][0]) / 2, cy = (f[PELVIS][1] + f[CHEST][1]) / 2;
    const len = bones[s][i][1];
    const score = (dd: number) => {
      const mid = bones[s][i][0] + dd / 2;
      const ex = par[0] + Math.cos(mid) * len, ey = par[1] + Math.sin(mid) * len;
      return Math.hypot(ex - cx, ey - cy) + 0.35 * len * (facing[s] || facing[s + 1]) * Math.cos(mid);
    };
    return score(d) >= score(alt) ? d : alt;
  }));
  const anchors = [7, 8, 13, 14].filter(j => frames.every(f => Math.hypot(f[j][0] - frames[0][j][0], f[j][1] - frames[0][j][1]) < 2.5));
  const bend = frames.map(f => LIMBS.map(([r, m, e]) => {
    const c = cross(f[r], f[m], f[e]);
    return Math.abs(c) < 4 ? 0 : Math.sign(c);
  }));
  // a straight limb in one photo bends the same way as in the other
  for (let l = 0; l < LIMBS.length; l++) {
    const known = bend.map(b => b[l]).find(v => v !== 0) ?? (l >= 2 ? -1 : 1);
    for (const b of bend) if (b[l] === 0) b[l] = known;
  }

  const rad = [0, 0, 0, 0.05, 0.05, 0.025, 0.025, 0.03, 0.03, 0.045, 0.045, 0.03, 0.03, 0.02, 0.02, 0.014, 0.014, 0.045, 0.05, 0.07].map(r => r * H);
  const rig: Rig = { frames, bones, turn, anchors, bend, H, rad, lock: false, lockY: 0, fit: { s: 1, tx: 0, ty: 0 }, spine: demo.spine && demo.spine.length === frames.length ? demo.spine : [] };
  // The two photos rarely agree on where the floor is, so a body that is on it in both would drift
  // up and down mid-rep. If the lowest edge is about level at both ends, hold it there throughout.
  const low0 = lowest(rig, sampleRig(rig, 0)), low1 = lowest(rig, sampleRig(rig, 1));
  if (!demo.cyclic && demo.support !== 'pullup' && Math.abs(low0 - low1) < H * 0.13) { rig.lockY = Math.max(low0, low1); rig.lock = true; }

  // keep the whole movement inside the picture
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const pad = H * 0.07;
  // the floor: the lowest the body's edge gets (or what it is sitting or riding on)
  let ground = demo.support === 'bike' ? 94 : demo.support === 'bench' || demo.support === 'seat' ? 88 : -Infinity;
  for (let k = 0; k <= 12; k++) {
    const pose = sampleRig(rig, k / 12);
    ground = Math.max(ground, lowest(rig, pose));
    for (const p of pose.slice(0, 17)) {
      minX = Math.min(minX, p[0] - pad); maxX = Math.max(maxX, p[0] + pad);
      minY = Math.min(minY, p[1] - pad); maxY = Math.max(maxY, p[1] + pad);
    }
  }
  const s = Math.min(1, 96 / (maxX - minX), (GROUND - 2) / (ground - minY));
  const left = s * minX, right = s * maxX;
  const cx = (minX + maxX) / 2;
  let tx = cx - s * cx;
  if (left + tx < 2) tx = 2 - left; else if (right + tx > 98) tx = 98 - right;
  // and the floor always lands on the drawn ground line
  rig.fit = { s, tx, ty: GROUND - s * ground };
  cache.set(demo, rig);
  return rig;
}

/** Where the ground line is drawn in the 100-unit picture. */
export const GROUND = 91;

/** The lowest edge of the body in a pose. */
function lowest(rig: Rig, p: number[][]): number {
  'worklet';
  let low = -1e9;
  for (let k = 3; k < 20; k++) { const v = p[k][1] + rig.rad[k]; if (v > low) low = v; }
  return low;
}

/** Where every joint is at a point in the rep (0 = first photo, 1 = last). Runs on the UI thread. */
export function sampleRig(rig: Rig, progress: number): number[][] {
  'worklet';
  const n = rig.frames.length;
  const pos = Math.max(0, Math.min(1, progress)) * (n - 1);
  const i = Math.min(n - 2, Math.floor(pos));
  const f = pos - i;
  const A = rig.frames[i], B = rig.frames[i + 1];
  const ba = rig.bones[i], bb = rig.bones[i + 1];
  const turn = rig.turn[i];
  const p: number[][] = [];
  for (let k = 0; k < 20; k++) p.push([0, 0]);
  const worldAng: number[] = [];
  p[17] = [A[17][0] + (B[17][0] - A[17][0]) * f, A[17][1] + (B[17][1] - A[17][1]) * f];
  for (let k = 0; k < BONES.length; k++) {
    const par = BONES[k][0], ch = BONES[k][1];
    let ang = ba[k][0] + turn[k] * f;
    const pb = PARENT_BONE[k];
    if (pb >= 0) ang += worldAng[pb];
    worldAng.push(ang);
    const len = ba[k][1] + (bb[k][1] - ba[k][1]) * f;
    p[ch] = [p[par][0] + Math.cos(ang) * len, p[par][1] + Math.sin(ang) * len];
  }

  if (rig.anchors.length) {
    // slide the body so planted hands and feet sit where the photos have them…
    let sx = 0, sy = 0;
    for (const j of rig.anchors) { sx += A[j][0] - p[j][0]; sy += A[j][1] - p[j][1]; }
    sx /= rig.anchors.length; sy /= rig.anchors.length;
    for (const q of p) { q[0] += sx; q[1] += sy; }
    // …then bend each planted limb to reach exactly. If the photos have the elbow or knee bent opposite
    // ways, it passes smoothly through straight instead of jumping to the other side halfway.
    const ease = f * f * (3 - 2 * f);
    for (let l = 0; l < LIMBS.length; l++) {
      const r = LIMBS[l][0], m = LIMBS[l][1], e = LIMBS[l][2];
      if (rig.anchors.indexOf(e) < 0) continue;
      const side = rig.bend[i][l] + (rig.bend[i + 1][l] - rig.bend[i][l]) * ease;
      const tx = A[e][0], ty = A[e][1];
      let l1 = Math.hypot(p[m][0] - p[r][0], p[m][1] - p[r][1]);
      let l2 = Math.hypot(p[e][0] - p[m][0], p[e][1] - p[m][1]);
      const dx = tx - p[r][0], dy = ty - p[r][1];
      const d = Math.max(1e-3, Math.hypot(dx, dy));
      if (d > l1 + l2) { const k = d / (l1 + l2) * 1.0005; l1 *= k; l2 *= k; }
      const dd = Math.max(Math.abs(l1 - l2) + 1e-3, d);
      const cosA = Math.max(-1, Math.min(1, (l1 * l1 + dd * dd - l2 * l2) / (2 * l1 * dd)));
      const base = Math.atan2(dy, dx), half = Math.acos(cosA);
      // along the reach, then out to the side by how bent it is
      const along = Math.cos(half) * l1, out = -side * Math.sin(half) * l1;
      const ox = tx - p[e][0], oy = ty - p[e][1];
      p[m] = [p[r][0] + Math.cos(base) * along - Math.sin(base) * out, p[r][1] + Math.sin(base) * along + Math.cos(base) * out];
      p[e] = [tx, ty];
      if (e >= 13) { const toe = e + 2; p[toe] = [p[toe][0] + ox, p[toe][1] + oy]; }
    }
  }
  if (rig.lock) {
    const dy = rig.lockY - lowest(rig, p);
    for (let k = 0; k < 20; k++) p[k][1] += dy;
  }
  // point 20 carries the bow of the back at this moment
  if (rig.spine.length) { const e = f * f * (3 - 2 * f); p.push([rig.spine[i] + (rig.spine[i + 1] - rig.spine[i]) * e, 0]); }
  return p;
}

function r2(n: number): number {
  'worklet';
  return Math.round(n * 100) / 100;
}

/** A limb segment: a capsule that narrows from r1 at a to r2 at b. */
function capsule(a: number[], b: number[], ra: number, rb: number): string {
  'worklet';
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 1e-4;
  const nx = -dy / L, ny = dx / L;
  return `M${r2(a[0] + nx * ra)} ${r2(a[1] + ny * ra)}L${r2(b[0] + nx * rb)} ${r2(b[1] + ny * rb)}A${r2(rb)} ${r2(rb)} 0 0 0 ${r2(b[0] - nx * rb)} ${r2(b[1] - ny * rb)}`
    + `L${r2(a[0] - nx * ra)} ${r2(a[1] - ny * ra)}A${r2(ra)} ${r2(ra)} 0 0 0 ${r2(a[0] + nx * ra)} ${r2(a[1] + ny * ra)}Z`;
}

function disc(c: number[], r: number): string {
  'worklet';
  return `M${r2(c[0] + r)} ${r2(c[1])}A${r2(r)} ${r2(r)} 0 1 0 ${r2(c[0] - r)} ${r2(c[1])}A${r2(r)} ${r2(r)} 0 1 0 ${r2(c[0] + r)} ${r2(c[1])}Z`;
}

function arm(p: number[][], s: number, e: number, w: number, H: number): string {
  'worklet';
  const fx = p[w][0] - p[e][0], fy = p[w][1] - p[e][1];
  const fl = Math.hypot(fx, fy) || 1;
  const hand = [p[w][0] + (fx / fl) * H * 0.035, p[w][1] + (fy / fl) * H * 0.035];
  return capsule(p[s], p[e], H * 0.03, H * 0.023) + capsule(p[e], p[w], H * 0.022, H * 0.016) + disc(hand, H * 0.022);
}

function leg(p: number[][], h: number, k: number, a: number, t: number, H: number): string {
  'worklet';
  return capsule(p[h], p[k], H * 0.042, H * 0.028) + capsule(p[k], p[a], H * 0.027, H * 0.018) + capsule(p[a], p[t], H * 0.019, H * 0.013);
}

/** Two points no closer than `min`, spread about their middle (a side-on chest still has depth). */
function spread(a: number[], b: number[], min: number, axis: number[]): number[][] {
  'worklet';
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  let wx = a[0] - b[0], wy = a[1] - b[1];
  const len = Math.hypot(wx, wy);
  if (len >= min) return [a, b];
  if (len > min * 0.2) { wx /= len; wy /= len; } else { wx = -axis[1]; wy = axis[0]; }
  return [[mx + (wx * min) / 2, my + (wy * min) / 2], [mx - (wx * min) / 2, my - (wy * min) / 2]];
}

export interface BodyShapes { farArm: string; farLeg: string; torso: string; neck: string; head: string; nearArm: string; nearLeg: string }

/** The drawable body for a pose: tapered limbs, a torso with chest and waist, neck and head. */
export function bodyShapes(rig: Rig, p: number[][]): BodyShapes {
  'worklet';
  const H = rig.H;
  const ax = p[18][0] - p[17][0], ay = p[18][1] - p[17][1];
  const al = Math.hypot(ax, ay) || 1;
  const axis = [ax / al, ay / al];
  const sh = spread(p[3], p[4], H * 0.1, axis);
  const hp = spread(p[9], p[10], H * 0.085, axis);
  const waist = (s: number[], h: number[], toward: number[]) => {
    'worklet';
    const x = s[0] + (h[0] - s[0]) * 0.62, y = s[1] + (h[1] - s[1]) * 0.62;
    return [x + (toward[0] - x) * 0.12, y + (toward[1] - y) * 0.12];
  };
  const mid = [(p[17][0] + p[18][0]) / 2, (p[17][1] + p[18][1]) / 2];
  const wa = waist(sh[0], hp[0], mid), wb = waist(sh[1], hp[1], mid);
  const bow = p.length > 20 ? p[20][0] : 0;
  if (bow) {
    // a back that rounds or arches: both edges of the trunk curve the same way. For a body on all fours or
    // lying face down the back is the upper side, so + bows upwards on screen.
    const nx = -axis[1], ny = axis[0];
    const side = ny > 0 ? -1 : 1;
    const off = [nx * side * bow * al * 2, ny * side * bow * al * 2];
    const ctl = (a: number[], b: number[]) => {
      'worklet';
      return `${r2((a[0] + b[0]) / 2 + off[0])} ${r2((a[1] + b[1]) / 2 + off[1])}`;
    };
    const curved = `M${r2(sh[0][0])} ${r2(sh[0][1])}L${r2(sh[1][0])} ${r2(sh[1][1])}Q${ctl(sh[1], hp[1])} ${r2(hp[1][0])} ${r2(hp[1][1])}L${r2(hp[0][0])} ${r2(hp[0][1])}Q${ctl(hp[0], sh[0])} ${r2(sh[0][0])} ${r2(sh[0][1])}Z`;
    const top = [p[18][0] + (p[19][0] - p[18][0]) * 0.7, p[18][1] + (p[19][1] - p[18][1]) * 0.7];
    return {
      farArm: arm(p, 4, 6, 8, H), farLeg: leg(p, 10, 12, 14, 16, H), torso: curved,
      neck: capsule(p[18], top, H * 0.03, H * 0.024), head: disc(p[19], H * 0.07),
      nearArm: arm(p, 3, 5, 7, H), nearLeg: leg(p, 9, 11, 13, 15, H),
    };
  }
  const torso = `M${r2(sh[0][0])} ${r2(sh[0][1])}L${r2(sh[1][0])} ${r2(sh[1][1])}L${r2(wb[0])} ${r2(wb[1])}L${r2(hp[1][0])} ${r2(hp[1][1])}L${r2(hp[0][0])} ${r2(hp[0][1])}L${r2(wa[0])} ${r2(wa[1])}Z`;
  const neckTop = [p[18][0] + (p[19][0] - p[18][0]) * 0.7, p[18][1] + (p[19][1] - p[18][1]) * 0.7];
  return {
    farArm: arm(p, 4, 6, 8, H),
    farLeg: leg(p, 10, 12, 14, 16, H),
    torso,
    neck: capsule(p[18], neckTop, H * 0.03, H * 0.024),
    head: disc(p[19], H * 0.07),
    nearArm: arm(p, 3, 5, 7, H),
    nearLeg: leg(p, 9, 11, 13, 15, H),
  };
}
