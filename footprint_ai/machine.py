"""Name the gym machine in a photo and say how to use it.

The photo is compared with a few descriptions of each machine in data/gym_machines.json, and with things that
are not gym equipment, using the same two image models as the food scanner (clip_food.ensemble) and the text
embeddings in models/machine_text.npz (training/build_machine_text.py). That name match is then combined with a
small classifier trained on real machine photos (models/machine_probe.npz, training/train_machine_probe.py),
which is what tells look-alike machines apart. Some of its classes cover two machines (seated and lying leg
curl); the name match separates those. The answer comes with how sure it is and the next most likely machines.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import numpy as np

from . import clip_food
from .food_vision import decode_image

ROOT = Path(__file__).parent
TEXT = ROOT / 'models' / 'machine_text.npz'
PROBE = ROOT / 'models' / 'machine_probe.npz'
# below this share of the match, the top machine is offered as a guess rather than stated
SURE = 0.5


def available() -> bool:
    return TEXT.exists() and clip_food.ensemble_available()


@lru_cache(maxsize=1)
def _data():
    machines = {m['key']: m for m in json.loads((ROOT / 'data' / 'gym_machines.json').read_text(encoding='utf8'))}
    z = np.load(TEXT)
    return machines, [str(k) for k in z['keys']], z['clip'].astype(np.float32), z['siglip'].astype(np.float32)


def _public(m: dict, share: float) -> dict:
    return {'key': m['key'], 'name': m['name'], 'exerciseId': m['exerciseId'], 'muscles': m['muscles'], 'steps': m['steps'],
            'tip': m['tip'], 'reps': m['reps'], 'start': m.get('start') or f"3 sets of {m['reps']}", 'confidence': round(share, 3)}


def catalog() -> list[dict]:
    """Every machine, for picking one by hand."""
    return [_public(m, 0) for m in _data()[0].values()]


@lru_cache(maxsize=1)
def _probe():
    """(W, b, classes, weight, prior) of the trained classifier, or None when the file is not there."""
    if not PROBE.exists():
        return None
    z = np.load(PROBE)
    return z['W'].astype(np.float32), z['b'].astype(np.float32), [str(c) for c in z['classes']], float(z['weight']), float(z['prior'])


def rank(image) -> tuple[list[tuple[str, float]], float]:
    """([(machine key, share of the match)], share that went to "not gym equipment"), best first."""
    machines, keys, clip_text, sig_text = _data()
    c, s = clip_food.ensemble().embed(image)
    # two models' scores are added, so halve them back to one temperature
    z = clip_food.LOGIT_SCALE * (clip_text @ c + sig_text @ s) / 2
    best: dict[str, float] = {}
    for k, v in zip(keys, z):
        best[k] = max(best.get(k, -1e9), float(v))
    names = list(best)
    v = np.array([best[k] for k in names])
    v -= v.max()
    v -= np.log(np.exp(v).sum())  # log share by name alone
    probe = _probe()
    if probe:
        W, b, classes, weight, prior = probe
        p = W @ np.concatenate([c, s]) + b
        p -= p.max()
        p -= np.log(np.exp(p).sum())
        col = {k: i for i, cl in enumerate(classes) for k in cl.split('+')}
        col[''] = classes.index('other')
        v = v + weight * np.array([p[col[k]] if k in col else np.log(prior) for k in names])
    v = np.exp(v - v.max())
    v /= v.sum()
    order = [i for i in np.argsort(-v) if names[i]]
    return [(names[i], float(v[i])) for i in order], float(v[names.index('')]) if '' in names else 0.0


def identify(encoded_image: str) -> dict:
    if not available():
        raise ValueError('The machine scanner is not set up on this server.')
    ranked, other = rank(decode_image(encoded_image))
    machines = _data()[0]
    top_key, top = ranked[0]
    if other > top:
        return {'found': False, 'reason': "That doesn't look like gym equipment. Get the whole machine in the photo.",
                'options': [_public(machines[k], p) for k, p in ranked[:3]]}
    return {'found': True, 'sure': top >= SURE, 'machine': _public(machines[top_key], top),
            'options': [_public(machines[k], p) for k, p in ranked[1:4]]}
