"""Gym machine scanner: the machine list is usable by the app, and a photo gets an answer in the agreed shape."""
import base64
import io
import json
from pathlib import Path

import pytest
from PIL import Image

from footprint_ai import machine

ROOT = Path(__file__).resolve().parents[2]
pytestmark = pytest.mark.skipif(not machine.available(), reason='machine text embeddings or photo models not present')


def _b64(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, 'JPEG')
    return base64.b64encode(buf.getvalue()).decode()


def test_every_machine_points_at_a_library_exercise():
    ids = {e['id'] for e in json.loads((ROOT / 'constants' / 'exercisesData.json').read_text(encoding='utf8'))}
    cat = machine.catalog()
    assert len(cat) >= 30 and len({m['key'] for m in cat}) == len(cat)
    for m in cat:
        assert m['exerciseId'] in ids, m['key']
        assert len(m['steps']) == 3 and m['tip'] and m['muscles'] and m['start']


def test_every_machine_has_descriptions_embedded():
    machines, keys, clip_text, sig_text = machine._data()
    assert set(machines) <= set(keys) and '' in keys
    assert clip_text.shape == (len(keys), 512) and sig_text.shape[0] == len(keys)


def test_answer_shape_and_shares():
    r = machine.identify(_b64(Image.new('RGB', (640, 480), (90, 90, 95))))
    assert isinstance(r['found'], bool) and len(r['options']) == 3
    ranked, other = machine.rank(Image.new('RGB', (640, 480), (90, 90, 95)))
    assert abs(sum(p for _, p in ranked) + other - 1) < 1e-4
    assert [p for _, p in ranked] == sorted((p for _, p in ranked), reverse=True)


def test_trained_classifier_covers_known_machines_only():
    probe = machine._probe()
    if probe is None:
        pytest.skip('trained classifier not present')
    W, b, classes, weight, prior = probe
    machines = machine._data()[0]
    assert W.shape == (len(classes), 512 + 768) and classes[-1] == 'other' and weight > 0
    assert {k for c in classes[:-1] for k in c.split('+')} <= set(machines)


def test_server_routes_the_request():
    from footprint_ai.server import RESULT_TYPE, handle
    assert RESULT_TYPE['identify_machine'] == 'machine_result'
    assert len(handle({'type': 'list_machines'})['machines']) == len(machine.catalog())
