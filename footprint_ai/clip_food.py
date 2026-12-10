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


def rank(image: Image.Image, top: int = 8) -> list[tuple[str, float]]:
    """[(label_nutrition key, probability)] for the best-matching dish names, best first."""
    m = clip()
    logits = LOGIT_SCALE * (m.text @ m.embed(image))
    logits -= logits.max()
    p = np.exp(logits)
    p /= p.sum()
    order = np.argsort(-p)[:top]
    return [(m.keys[i], float(p[i])) for i in order]
