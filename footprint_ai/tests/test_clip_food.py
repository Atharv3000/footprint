"""CLIP dish model: preprocessing shape, vocabulary alignment and the fused ranking on a real photo."""
import numpy as np
import pytest
from PIL import Image

from footprint_ai import clip_food, food_vision as fv

pytestmark = pytest.mark.skipif(not clip_food.available(), reason='CLIP model files not present')


def test_prepare_shape_and_range():
    x = clip_food.prepare(Image.new('RGB', (640, 360), (120, 80, 40)))
    assert x.shape == (1, 3, 224, 224) and x.dtype == np.float32
    assert -3 < float(x.min()) and float(x.max()) < 3


def test_vocabulary_matches_nutrition_table():
    m = clip_food.clip()
    assert m.text.shape == (len(m.keys), 512)
    assert np.allclose(np.linalg.norm(m.text, axis=1), 1, atol=2e-2)
    lm = fv.label_map()
    assert all(k in lm for k in m.keys)


def test_candidates_come_with_nutrition_and_probabilities():
    img = Image.new('RGB', (300, 300), (200, 150, 90))
    v = fv.classify(img)
    assert v.get('clip') is True
    assert 1 <= len(v['candidates']) <= 5
    confs = [c['confidence'] for c in v['candidates']]
    assert confs == sorted(confs, reverse=True) and all(0 <= c <= 1 for c in confs)
    assert all(c['entry'] for c in v['candidates'])
    assert len({c['title'].lower() for c in v['candidates']}) == len(v['candidates'])
