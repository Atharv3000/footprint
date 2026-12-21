"""Open-vocabulary dish recognition with CLIP ViT-B/16 (OpenAI, MIT licence).

The image encoder runs as an int8 ONNX model (onnxruntime, CPU). Dish names are not trained in: each name in
the app's dish vocabulary (data/label_nutrition.json, 1,237 dishes with USDA nutrition) was embedded once with
CLIP's text encoder (training/build_clip_text.py) and stored in models/clip_food_text.npz. A photo is matched to
the nearest names, so any dish in the vocabulary can be recognised, not only the 101 the old head was trained on.

Both files are optional: without them `available()` is False and food_vision falls back to the AIY model.
"""
from __future__ import annotations

import threading
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

MODELS = Path(__file__).parent / 'models'
ENCODER = MODELS / 'clip_b16_visual_int8.onnx'
TEXT = MODELS / 'clip_food_text.npz'
SIZE = 224
_MEAN = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
_STD = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)
LOGIT_SCALE = 100.0  # CLIP's trained temperature


def available() -> bool:
    return ENCODER.exists() and TEXT.exists()


def prepare(image: Image.Image) -> np.ndarray:
    """CLIP preprocessing without torch: short side to 224 (bicubic), centre crop, normalise. NCHW float32."""
    img = ImageOps.exif_transpose(image).convert('RGB')
    w, h = img.size
    s = SIZE / min(w, h)
    img = img.resize((max(SIZE, round(w * s)), max(SIZE, round(h * s))), Image.BICUBIC)
    w, h = img.size
    left, top = (w - SIZE) // 2, (h - SIZE) // 2
    x = (np.asarray(img.crop((left, top, left + SIZE, top + SIZE)), np.float32) / 255 - _MEAN) / _STD
    return x.transpose(2, 0, 1)[None]


class _Clip:
    def __init__(self):
        import onnxruntime as ort
        so = ort.SessionOptions()
        so.intra_op_num_threads = 2
        so.inter_op_num_threads = 1
        self.sess = ort.InferenceSession(str(ENCODER), so, providers=['CPUExecutionProvider'])
        self.inp = self.sess.get_inputs()[0].name
        z = np.load(TEXT)
        self.keys = [str(k) for k in z['keys']]
        self.text = z['text'].astype(np.float32)  # (n, 512), unit length
        self.lock = threading.Lock()

    def embed(self, image: Image.Image) -> np.ndarray:
        x = prepare(image)
        with self.lock:
            e = self.sess.run(None, {self.inp: x})[0][0]
        return e / (np.linalg.norm(e) + 1e-9)


@lru_cache(maxsize=1)
def clip() -> _Clip:
    return _Clip()


# ---- two models together -------------------------------------------------------------------------------
# SigLIP base-patch16-224 (Google, Apache-2.0) beside CLIP: the two make different mistakes, so adding their
# name-match scores is more accurate than either (training/food_ensemble_results.json). Text embeddings for
# both, over the dish list plus everyday foods, are in models/dish_text.npz (training/build_dish_text.py);
# models/scene_text.npz holds "what else could this photo be" (receipt, label, package, not food).
SIG_ENCODER = MODELS / 'siglip_b16_visual_int8.onnx'
DISH_TEXT = MODELS / 'dish_text.npz'
SCENE_TEXT = MODELS / 'scene_text.npz'


def ensemble_available() -> bool:
    return ENCODER.exists() and SIG_ENCODER.exists() and DISH_TEXT.exists()


def prepare_siglip(image: Image.Image) -> np.ndarray:
    """SigLIP preprocessing: the whole photo squashed to 224x224 (bicubic), scaled to [-1, 1]. NCHW float32."""
    img = ImageOps.exif_transpose(image).convert('RGB').resize((SIZE, SIZE), Image.BICUBIC)
    return ((np.asarray(img, np.float32) / 255 - .5) / .5).transpose(2, 0, 1)[None]


class _Ensemble:
    def __init__(self):
        import onnxruntime as ort
        so = ort.SessionOptions()
        so.intra_op_num_threads = 2
        so.inter_op_num_threads = 1
        self.sig = ort.InferenceSession(str(SIG_ENCODER), so, providers=['CPUExecutionProvider'])
        self.out = [o.name for o in self.sig.get_outputs()].index('pooler_output')
        z = np.load(DISH_TEXT)
        self.keys = [str(k) for k in z['keys']]
        self.clip_text = z['clip'].astype(np.float32)
        self.sig_text = z['siglip'].astype(np.float32)
        self.scene = None
        if SCENE_TEXT.exists():
            s = np.load(SCENE_TEXT)
            self.scene = {'kinds': [str(k) for k in s['kinds']], 'names': [str(k) for k in s['names']],
                          'clip': s['clip'].astype(np.float32), 'siglip': s['siglip'].astype(np.float32)}
        self.lock = threading.Lock()

    def embed(self, image: Image.Image) -> tuple[np.ndarray, np.ndarray]:
        """(CLIP embedding, SigLIP embedding), each unit length."""
        c = clip().embed(image)
        x = prepare_siglip(image)
        with self.lock:
            e = self.sig.run(None, {'pixel_values': x})[self.out][0]
        return c, e / (np.linalg.norm(e) + 1e-9)

    def match(self, c: np.ndarray, s: np.ndarray) -> np.ndarray:
        """Name-match score per dish key (both models, CLIP's temperature)."""
        return LOGIT_SCALE * (self.clip_text @ c) + LOGIT_SCALE * (self.sig_text @ s)

    def scenes(self, c: np.ndarray, s: np.ndarray) -> dict[str, float]:
        """Best name-match score per kind of non-dish photo ('receipt', 'label', 'package', 'document', 'other')."""
        if not self.scene:
            return {}
        z = LOGIT_SCALE * (self.scene['clip'] @ c) + LOGIT_SCALE * (self.scene['siglip'] @ s)
        out: dict[str, float] = {}
        for k, v in zip(self.scene['kinds'], z):
            out[k] = max(out.get(k, -1e9), float(v))
        return out


@lru_cache(maxsize=1)
def ensemble() -> _Ensemble:
    return _Ensemble()


# ---- trained on real photos ----------------------------------------------------------------------------
# models/food_probe.npz (training/train_food_probe.py): one linear layer over the two embeddings, trained on
# real and deliberately rough photos of ~325 foods (dishes, everyday foods, ingredients on real plates) plus "not food". It tells an apple from an apple pie far
# better than name matching; names it has no photos of are still matched by name.
PROBE = MODELS / 'food_probe.npz'


def plain_name(label: str) -> str:
    """'Pancakes' and 'pancake' are the same food."""
    out = []
    for w in label.lower().replace('-', ' ').split():
        if w.endswith('ies') and len(w) > 4:
            w = w[:-3] + 'y'
        elif w.endswith(('oes', 'ches', 'shes', 'sses')):
            w = w[:-2]
        elif w.endswith('s') and not w.endswith(('ss', 'us', 'is')) and len(w) > 3:
            w = w[:-1]
        out.append(w)
    return ' '.join(out)


@lru_cache(maxsize=1)
def probe() -> dict | None:
    if not PROBE.exists():
        return None
    z = np.load(PROBE)
    classes = [str(c) for c in z['classes']]
    return {'W': z['W'].astype(np.float32), 'b': z['b'].astype(np.float32), 'classes': classes,
            'not_food': classes.index('not food') if 'not food' in classes else -1,
            'prior': float(z['prior']), 'weight': float(z['weight']), 'bonus': float(z['bonus'])}


def probe_probs(c: np.ndarray, s: np.ndarray) -> np.ndarray:
    """Probability per probe class for one photo's (CLIP, SigLIP) embeddings."""
    P = probe()
    z = P['W'] @ np.concatenate([c, s]).astype(np.float32) + P['b']
    z -= z.max()
    e = np.exp(z)
    return e / e.sum()


def rank(image: Image.Image, top: int = 8) -> list[tuple[str, float]]:
    """[(label_nutrition key, probability)] for the best-matching dish names, best first."""
    m = clip()
    logits = LOGIT_SCALE * (m.text @ m.embed(image))
    logits -= logits.max()
    p = np.exp(logits)
    p /= p.sum()
    order = np.argsort(-p)[:top]
    return [(m.keys[i], float(p[i])) for i in order]
