"""Embed the gym machine names for the two photo models -> models/machine_text.npz.

    python -m footprint_ai.training.build_machine_text

Each machine in data/gym_machines.json has a few ways of describing it ("a lat pulldown machine", ...). Every
description is embedded with the text half of CLIP and of SigLIP, the same way the dish names are
(build_dish_text.py, same cached text models), and so are things a photo might be instead of a machine. The
server then names a machine by comparing a photo with these, using the image encoders it already has.
"""
import json

import numpy as np
from tokenizers import Tokenizer

from .build_dish_text import CACHE, ROOT, _embed, _session

TEMPLATES = ['a photo of {}.', 'a photo of {} in a gym.', '{}, a piece of gym equipment.', 'a person exercising on {}.']
# what a photo might be when it is not gym equipment at all
OTHER = ['a person', 'a selfie', 'a person posing in a mirror', 'food on a plate', 'a dog', 'a cat', 'a car', 'a living room', 'a bedroom',
         'a kitchen', 'a street', 'a landscape', 'a laptop', 'a mobile phone', 'a page of text', 'a screenshot of a phone app', 'a desk',
         'a television', 'a tree', 'a building', 'the sky', 'a floor', 'a wall', 'a locker room', 'a water bottle', 'shoes',
         'an office chair', 'a sofa', 'a bicycle on a road', 'a staircase in a building', 'a blurry photo of nothing']


def main():
    machines = json.loads((ROOT / 'data' / 'gym_machines.json').read_text(encoding='utf8'))
    keys = [m['key'] for m in machines for _ in m['prompts']] + [''] * len(OTHER)
    names = [p for m in machines for p in m['prompts']] + OTHER
    c, s = CACHE / 'clip', CACHE / 's1'
    tok = Tokenizer.from_file(str(c / 'tokenizer.json'))
    tok.enable_padding(length=77, pad_id=49407)
    tok.enable_truncation(77)
    clip = _embed(_session(c / 'onnx' / 'text_model.onnx'), tok, names, TEMPLATES, 'text_embeds')
    tok = Tokenizer.from_file(str(s / 'tokenizer.json'))
    tok.enable_padding(length=64, pad_id=1)
    tok.enable_truncation(64)
    sig = _embed(_session(s / 'onnx' / 'text_model.onnx'), tok, names, TEMPLATES, 'pooler_output', lower=True)
    np.savez_compressed(ROOT / 'models' / 'machine_text.npz', keys=np.array(keys), names=np.array(names), clip=clip, siglip=sig)
    print('wrote', len(names), 'descriptions of', len(machines), 'machines')


if __name__ == '__main__':
    main()
