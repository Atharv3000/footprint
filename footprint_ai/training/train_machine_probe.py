"""Train the gym machine classifier that sits on top of CLIP + SigLIP -> models/machine_probe.npz

    python -m footprint_ai.training.embed_machine_photos 0/4 ... 3/4, then join
    python -m footprint_ai.training.get_machine_test_photos
    python -m footprint_ai.training.train_machine_probe

One linear layer over the two photo models' embeddings, trained on ~95 web photos of each of 29 kinds of gym kit
(embed_machine_photos.py) plus photos that are not gym equipment (the food sets' photos, already embedded). Some
folders hold machines the app tells apart (seated and lying leg curl, hip abduction and adduction), so a class
here is a group of machine keys; within a group, and for machines with no training photos at all, the name
match (machine.py, zero-shot) decides. How much weight the classifier gets against the name match, and how much
room is left for machines it has never seen, are tuned here.

Two tests, both on photos never trained on:
  held-out  one in five of the web photos (same source as training, so the easy test)
  gym       photos of people using the machines in a gym, from a different source (get_machine_test_photos.py).
            They also train the model, so they are scored five ways round: each photo by a model that saw neither
            it nor the other photo of its exercise. Half the exercises tune the two weights, the other half only report.
Writes training/machine_probe_results.json.
"""
import json
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from footprint_ai import clip_food  # noqa: E402
from footprint_ai.training.train_food_probe import fit  # noqa: E402

AI = ROOT / 'footprint_ai'
FEATS = ROOT / 'data_cache' / 'feats'
EXDB = ROOT / 'data_cache' / 'gym_machines' / 'exdb'
OTHER = 'other'
# training folder -> the machine keys it shows
FOLDERS = {
    'ab crunch machine': ['ab_crunch'], 'back extension machine': ['back_extension'], 'barbell': ['barbell'],
    'cable crossover machine': ['cable_machine'], 'tricep pushdown machine': ['cable_machine'],
    'calf raise machine': ['standing_calf_raise'], 'chest press machine': ['chest_press'], 'dip machine': ['assisted_pullup'],
    'dumbbell': ['dumbbell_rack'], 'gym bench': ['weight_bench'], 'hack squat machine': ['hack_squat'],
    'hip abduction machine': ['hip_abductor', 'hip_adductor'], 'lat pull down machine': ['lat_pulldown'], 'lat pulldown machine': ['lat_pulldown'],
    'leg curl machine': ['seated_leg_curl', 'lying_leg_curl'], 'leg extension machine': ['leg_extension'],
    'leg press machine': ['leg_press'], 'let press machine': ['leg_press'], 'parallel bar dip': ['dip_station'],
    'pec deck machine': ['pec_deck', 'rear_delt_fly'], 'preacher curl bench': ['preacher_curl'], 'rowing machine': ['rowing_machine'],
    'seated row machine': ['seated_cable_row', 'tbar_row'], 'shoulder press machine': ['shoulder_press'], 'smith machine': ['smith_machine'],
    'stair climber': ['stair_climber'], 'stationary bike': ['exercise_bike'], 'treadmill': ['treadmill'], 'weight plates': ['weight_plates'],
}


def group_name(keys) -> str:
    return '+'.join(keys)


def exdb_feats():
    """The gym test photos, embedded once: C, S, Y (machine key), I (file name)."""
    out = FEATS / 'gym_exdb.npz'
    files = sorted(EXDB.glob('*/*.jpg'))
    if out.exists() and len(np.load(out)['Y']) == len(files):
        return np.load(out)
    E = clip_food.ensemble()
    C, S, Y, ids = [], [], [], []
    for n, p in enumerate(files):
        c, s = E.embed(Image.open(p))
        C.append(c); S.append(s); Y.append(p.parent.name); ids.append(p.name)
        if n % 40 == 0:
            print('gym test photos', n, 'of', len(files), flush=True)
    np.savez(out, C=np.array(C, np.float32), S=np.array(S, np.float32), Y=np.array(Y), I=np.array(ids))
    return np.load(out)


class Names:
    """The name match (zero-shot), as machine.py does it: log share per machine key, and for 'not gym equipment'."""

    def __init__(self):
        z = np.load(AI / 'models' / 'machine_text.npz')
        tk = [str(k) for k in z['keys']]
        self.keys = sorted(set(k for k in tk if k))
        self.clip, self.sig = z['clip'].astype(np.float32), z['siglip'].astype(np.float32)
        cols = self.keys + ['']
        self.member = np.array([[t == k for t in tk] for k in cols])  # (keys + other, prompts)

    def log_share(self, C, S):
        z = clip_food.LOGIT_SCALE * (C @ self.clip.T + S @ self.sig.T) / 2
        best = np.stack([np.where(m, z, -1e9).max(1) for m in self.member], 1)
        best -= best.max(1, keepdims=True)
        return best - np.log(np.exp(best).sum(1, keepdims=True))  # columns: self.keys, then other


def probe_log(W, b, C, S):
    z = np.concatenate([C, S], 1) @ W.T + b
    z -= z.max(1, keepdims=True)
    return z - np.log(np.exp(z).sum(1, keepdims=True))


def fuse(names_log, probe_lp, col_of, weight, prior):
    """Name match plus `weight` x the classifier's log probability; machines it has no photos of get log(prior)."""
    add = np.full(names_log.shape, np.log(prior), np.float32)
    for j, g in enumerate(col_of):
        if g >= 0:
            add[:, j] = probe_lp[:, g]
    return names_log + weight * add


def scores(F, keys, truth_sets):
    """(top-1, top-4): the share of photos whose machine is first, or in the first four. `truth_sets` are sets of keys."""
    order = np.argsort(-F[:, :len(keys)], 1)[:, :4]
    t1 = np.mean([keys[o[0]] in t for o, t in zip(order, truth_sets)])
    t4 = np.mean([any(keys[i] in t for i in o) for o, t in zip(order, truth_sets)])
    return float(t1), float(t4)


def main():
    N = Names()
    g = np.load(FEATS / 'gym.npz')
    known = [f in FOLDERS for f in g['Y'].tolist()]
    assert all(known), sorted(set(f for f, k in zip(g['Y'].tolist(), known) if not k))
    groups = sorted({group_name(v) for v in FOLDERS.values()})
    gy = np.array([groups.index(group_name(FOLDERS[f])) for f in g['Y'].tolist()])
    X = np.concatenate([g['C'], g['S']], 1)
    tr, te = g['T'] == 0, g['T'] == 1

    # photos that are not gym equipment: the food sets' "not food" photos, and some food
    oi, f101 = np.load(FEATS / 'oi_train.npz'), np.load(FEATS / 'food101_train.npz')
    rng = np.random.default_rng(7)
    neg = np.concatenate([np.concatenate([oi['C'], oi['S']], 1)[oi['Y'] == 'not food'],
                          np.concatenate([f101['C'], f101['S']], 1)[rng.choice(len(f101['Y']), 700, replace=False)]])
    oe = np.load(FEATS / 'oi_eval.npz')
    neg_eval = (oe['C'][oe['Y'] == 'not food'], oe['S'][oe['Y'] == 'not food'])

    # the gym photos are few (two per exercise) but they are the real thing: people on the machines, in a gym.
    # They join the training set too, and are scored five ways round so no photo is scored by a model that saw
    # it or the other photo of the same exercise. Machines the web set lacks get a class of their own from them.
    e = exdb_feats()
    Xe = np.concatenate([e['C'], e['S']], 1)
    extra = sorted(set(e['Y'].tolist()) - {k for gr in groups for k in gr.split('+')})
    classes = groups + extra + [OTHER]
    col_of = [next((i for i, gr in enumerate(classes[:-1]) if k in gr.split('+')), -1) for k in N.keys] + [len(classes) - 1]
    covered = [k for k, c in zip(N.keys, col_of) if c >= 0]
    ye = np.array([col_of[N.keys.index(k)] for k in e['Y'].tolist()])
    fold = np.array([zlib.crc32(i.rsplit('_', 1)[0].encode()) // 2 % 5 for i in e['I'].tolist()])
    half = np.array([zlib.crc32(i.rsplit('_', 1)[0].encode()) % 2 == 0 for i in e['I'].tolist()])
    REPEAT = 4  # each gym photo counts as four web photos

    def train(keep):
        Xtr = np.concatenate([X[tr], neg] + [Xe[keep]] * REPEAT).astype(np.float32)
        ytr = np.concatenate([gy[tr], np.full(len(neg), len(classes) - 1)] + [ye[keep]] * REPEAT)
        return fit(Xtr, ytr, len(classes), epochs=60)

    ex_lp = np.zeros((len(ye), len(classes)), np.float32)
    for f in range(5):
        Wf, bf = train(fold != f)
        ex_lp[fold == f] = probe_log(Wf, bf, e['C'][fold == f], e['S'][fold == f])
    W, b = train(np.ones(len(ye), bool))

    ex_truth = [{k} for k in e['Y'].tolist()]
    ex_names = N.log_share(e['C'], e['S'])
    te_truth = [set(classes[y].split('+')) for y in gy[te]]
    sets = {
        'held-out': (N.log_share(g['C'][te], g['S'][te]), probe_log(W, b, g['C'][te], g['S'][te]), te_truth),
        'gym-tune': (ex_names[half], ex_lp[half], [t for t, h in zip(ex_truth, half) if h]),
        'gym-report': (ex_names[~half], ex_lp[~half], [t for t, h in zip(ex_truth, half) if not h]),
    }
    res = {'photos': {'train': int(tr.sum()), 'not_gym_train': int(len(neg)), 'gym_train': int(len(ye)), **{k: len(v[2]) for k, v in sets.items()}},
           'classes': len(classes), 'machines_with_photos': len(covered), 'machines_by_name_only': [k for k in N.keys if k not in covered]}

    res['names_only'] = {k: scores(v[0], N.keys, v[2]) for k, v in sets.items()}
    best = None
    grid = []
    for weight in (0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0):
        for prior in (0.01, 0.03, 0.1, 0.2, 0.4):
            s = {k: scores(fuse(v[0], v[1], col_of, weight, prior), N.keys, v[2]) for k, v in sets.items()}
            aim = (s['held-out'][0] + 2 * s['gym-tune'][0] + s['gym-tune'][1]) / 4
            grid.append({'weight': weight, 'prior': prior, **{k: [round(x, 3) for x in v] for k, v in s.items()}})
            if best is None or aim > best[0]:
                best = (aim, weight, prior, s)
    _, weight, prior, s = best
    res['fused'] = {'weight': weight, 'prior': prior, **s}
    res['grid'] = grid

    # telling "not gym equipment": how often a non-gym photo is turned away, and a gym photo wrongly turned away
    def turned_away(C, S, lp=None):
        F = fuse(N.log_share(C, S), probe_log(W, b, C, S) if lp is None else lp, col_of, weight, prior)
        return float(np.mean(F[:, -1] > F[:, :-1].max(1)))
    res['not_gym'] = {'non_gym_photos_turned_away': turned_away(*neg_eval), 'held_out_wrongly_turned_away': turned_away(g['C'][te], g['S'][te]),
                      'gym_photos_wrongly_turned_away': turned_away(e['C'], e['S'], ex_lp)}

    # per-machine on the report half, so weak spots are visible
    F = fuse(sets['gym-report'][0], sets['gym-report'][1], col_of, weight, prior)
    top = [N.keys[i] for i in np.argmax(F[:, :len(N.keys)], 1)]
    res['gym_report_misses'] = sorted({f'{next(iter(t))} -> {p}' for t, p in zip(sets['gym-report'][2], top) if p not in t})

    np.savez_compressed(AI / 'models' / 'machine_probe.npz', W=W.astype(np.float16), b=b.astype(np.float32), classes=np.array(classes),
                        weight=np.float32(weight), prior=np.float32(prior))
    (AI / 'training' / 'machine_probe_results.json').write_text(json.dumps(res, indent=1))
    show = {k: v for k, v in res.items() if k != 'grid'}
    print(json.dumps(show, indent=1))


if __name__ == '__main__':
    main()
