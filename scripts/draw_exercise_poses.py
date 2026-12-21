"""Hand-drawn poses for moves whose photo-traced figure is hard to read -> constants/exerciseVectorPoses.json

    python scripts/draw_exercise_poses.py

Most figures are traced from the two photos of a move. For some (cat and cow, child's pose, a kneeling
stretch, push-ups on a counter) the trace is too muddled to tell what to do, so those are drawn here from
joint angles on a body with human proportions, side on, facing right. Angles are in degrees on screen:
0 = pointing right, 90 = down, -90 = up.
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POSES = ROOT / 'constants' / 'exerciseVectorPoses.json'
EXERCISES = ROOT / 'constants' / 'exercisesData.json'
BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/'

H = 84.0
TORSO, NECK, UPPER, FORE, THIGH, SHIN, FOOT = .29 * H, .12 * H, .186 * H, .146 * H, .245 * H, .246 * H, .08 * H


def step(p, ang, length):
    a = math.radians(ang)
    return [p[0] + math.cos(a) * length, p[1] + math.sin(a) * length]


def reach(root, target, l1, l2, bend):
    """Middle joint of a two-bone limb from root to target (stretched straight if it can't reach)."""
    dx, dy = target[0] - root[0], target[1] - root[1]
    d = max(1e-6, math.hypot(dx, dy))
    if d >= l1 + l2:
        return [root[0] + dx * l1 / (l1 + l2), root[1] + dy * l1 / (l1 + l2)]
    a = math.acos(max(-1, min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))))
    base = math.atan2(dy, dx) + bend * a
    return [root[0] + math.cos(base) * l1, root[1] + math.sin(base) * l1]


def body(pelvis, torso, head, arm, leg, far_arm=None, far_leg=None, pin=None):
    """17 photo-style points. arm = (upper, fore) angles or ('to', (x, y), bend); leg = (thigh, shin, foot)
    angles or ('to', ankle (x, y), bend, foot). pin = (joint index, (x, y)) slides the body there."""
    chest = step(pelvis, torso, TORSO)
    hd = step(chest, head, NECK)

    def an_arm(spec):
        if spec[0] == 'to':
            return [chest, reach(chest, spec[1], UPPER, FORE, spec[2]), list(spec[1])]
        e = step(chest, spec[0], UPPER)
        return [chest, e, step(e, spec[1], FORE)]

    def a_leg(spec):
        if spec[0] == 'to':
            k = reach(pelvis, spec[1], THIGH, SHIN, spec[2])
            return [pelvis, k, list(spec[1]), step(spec[1], spec[3], FOOT)]
        k = step(pelvis, spec[0], THIGH)
        a = step(k, spec[1], SHIN)
        return [pelvis, k, a, step(a, spec[2], FOOT)]

    na, fa = an_arm(arm), an_arm(far_arm or arm)
    nl, fl = a_leg(leg), a_leg(far_leg or leg)
    off = (1.6, .8) if far_arm is None else (0, 0)
    offl = (1.6, .8) if far_leg is None else (0, 0)
    f = lambda p, o=(1.6, .8): [p[0] + o[0], p[1] + o[1]]
    pts = [[hd[0] + 2, hd[1]], [hd[0] - 1, hd[1] - 1], [hd[0] - 1, hd[1] + 1],
           na[0], f(fa[0]), na[1], f(fa[1], off), na[2], f(fa[2], off),
           nl[0], f(fl[0]), nl[1], f(fl[1], offl), nl[2], f(fl[2], offl), nl[3], f(fl[3], offl)]
    if pin:
        dx, dy = pin[1][0] - pts[pin[0]][0], pin[1][1] - pts[pin[0]][1]
        pts = [[p[0] + dx, p[1] + dy] for p in pts]
    return [[round(x, 1), round(y, 1)] for x, y in pts]


def plank_line(ankle, angle, wrist, bend):
    """A straight body (ankle to shoulder at `angle`) held up on hands at `wrist`."""
    pelvis = step(ankle, angle, THIGH + SHIN)
    return body(pelvis, angle, angle + 12, ('to', wrist, bend), ('to', ankle, 1, 75))


FLOOR = 88.0
DRAWN = {
    # on all fours: the back rounds up and the head drops (cat), then the back dips and the head lifts (cow)
    'cat_stretch': dict(frames=[
        body([40, 63], -10, 42, ('to', [72, 86], -1), (90, 178, 165)),
        body([40, 63], -10, -32, ('to', [72, 86], -1), (90, 178, 165)),
    ], spine=[.2, -.15], muscles=['lower back']),
    # from all fours, sit back onto the heels and reach the arms forward along the floor
    'childs_pose': dict(frames=[
        body([40, 63], -10, 20, ('to', [72, 86], -1), (90, 178, 165), pin=(13, [17, 86])),
        body([24, 76], 14, 28, (8, 12), (24, 178, 170), pin=(13, [17, 86])),
    ], spine=[.04, .16], muscles=['lower back']),
    # half kneeling: back knee down, then the hips sink forward to stretch the front of the back hip
    'standing_hip_flexors': dict(frames=[
        body([46, 56], -88, -88, (78, 40), ('to', [68, 86], -1, 0), far_leg=(118, 176, 170), pin=(13, [68, 86])),
        body([52, 61], -84, -86, (72, 36), ('to', [68, 86], -1, 0), far_leg=(146, 178, 170), pin=(13, [68, 86])),
    ], muscles=['quadriceps']),
    # hands on a counter, body in one line, chest lowers to the edge and pushes away
    'incline_push_up': dict(frames=[
        plank_line([14, 86], -33, [70, 54], 1),
        plank_line([14, 86], -26, [70, 54], 1),
    ], support='counter', muscles=['chest', 'triceps']),
    # feet up on a step, hands on the floor
    'push_ups_with_feet_elevated': dict(frames=[
        plank_line([14, 66], -8, [70, 86], 1),
        plank_line([14, 66], 7, [70, 86], 1),
    ], support='footStep', muscles=['chest', 'shoulders']),
    # hands under the shoulders, body in one line, chest to the floor and back up
    'pushups': dict(frames=[
        plank_line([12, 86], -25, [71, 86], 1),
        plank_line([12, 86], -8, [71, 86], 1),
    ], muscles=['chest', 'triceps']),
    # sit on a chair, stand up without using the hands
    'sit_squats': dict(frames=[
        body([41, 60], -78, -80, (62, -8), ('to', [63, 85], -1, 0)),
        body([58, 43.5], -90, -90, (86, 92), ('to', [63, 85], -1, 0)),
    ], support='seat', muscles=['quadriceps', 'glutes']),
    # a hold: forearms down, body in one straight line
    'plank': dict(frames=[
        body(step([12, 84], -9, THIGH + SHIN), -9, 6, (92, 0), ('to', [12, 84], 1, 80)),
        body(step([12, 84], -10, THIGH + SHIN), -10, 6, (92, 0), ('to', [12, 84], 1, 80)),
    ], muscles=['abdominals']),
}


def main():
    folder = {e['id']: e['imageUrl'][len(BASE):].rsplit('/', 1)[0] for e in json.loads(EXERCISES.read_text(encoding='utf8'))
              if (e.get('imageUrl') or '').startswith(BASE)}
    poses = json.loads(POSES.read_text(encoding='utf8'))
    for ex, d in DRAWN.items():
        entry = {'frames': d['frames'], 'equipment': 'body only', 'muscles': d['muscles'], 'source': 'drawn'}
        for k in ('spine', 'support'):
            if k in d:
                entry[k] = d[k]
        poses[folder[ex]] = entry
        print(ex, '->', folder[ex])
    POSES.write_text(json.dumps(poses, separators=(',', ':')), encoding='utf8')


if __name__ == '__main__':
    main()
