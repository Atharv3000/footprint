"""Embed the things a food photo might be instead of a dish -> models/scene_text.npz.

    python -m footprint_ai.training.build_scene_text

A receipt, a nutrition label, a packaged product, or not food at all. The photo models compare a photo with
these names as well as with the dish names, which is how a receipt or label photo is recognised without the
person saying what it is, and how "not food" is decided for foods the old food/non-food gate never saw.
Same text encoders and cache as build_dish_text.py.
"""
import numpy as np
from tokenizers import Tokenizer

from .build_dish_text import CACHE, ROOT, _embed, _session

SCENES = {
    'receipt': ['a receipt', 'a paper receipt from a store', 'a grocery store receipt', 'a restaurant bill', 'a long printed till receipt'],
    'label': ['a nutrition facts label', 'the nutrition information table on a food package', 'a nutrition facts panel on the back of a package',
              'an ingredients list on food packaging'],
    'package': ['a packaged food product', 'a bag of snacks', 'a cereal box', 'a can of food', 'a bottle of drink', 'a chocolate bar in its wrapper',
                'a carton of milk', 'a jar of food', 'a box of food from a supermarket'],
    'document': ['a restaurant menu', 'a page of printed text', 'a screenshot of a phone app', 'a handwritten note', 'a recipe page in a cookbook',
                 'a barcode', 'a computer screen'],
    'other': ['a person', 'a selfie', "a man's face", "a woman's face", 'a person exercising in a gym', 'a dog', 'a cat', 'a car', 'a living room',
              'a bedroom', 'a street', 'a landscape', 'a computer keyboard', 'a laptop', 'a mobile phone', 'a hand', 'shoes', 'clothes', 'a tree',
              'a building', 'the sky', 'an empty plate', 'an empty table', 'a floor', 'a wall', 'a book', 'a toy', 'a bottle of shampoo',
              'an empty kitchen', 'cutlery', 'a bathroom', 'a desk', 'a television', 'a flower', 'a blurry photo of nothing'],
}


def main():
    kinds = [k for k, names in SCENES.items() for _ in names]
    names = [n for names in SCENES.values() for n in names]
    c, s = CACHE / 'clip', CACHE / 's1'
    tok = Tokenizer.from_file(str(c / 'tokenizer.json'))
    tok.enable_padding(length=77, pad_id=49407)
    tok.enable_truncation(77)
    clip = _embed(_session(c / 'onnx' / 'text_model.onnx'), tok, names, ['a photo of {}.'], 'text_embeds')
    tok = Tokenizer.from_file(str(s / 'tokenizer.json'))
    tok.enable_padding(length=64, pad_id=1)
    tok.enable_truncation(64)
    sig = _embed(_session(s / 'onnx' / 'text_model.onnx'), tok, names, ['a photo of {}.'], 'pooler_output', lower=True)
    np.savez_compressed(ROOT / 'models' / 'scene_text.npz', kinds=np.array(kinds), names=np.array(names), clip=clip, siglip=sig)
    print('wrote', len(names), 'scene names')


if __name__ == '__main__':
    main()
