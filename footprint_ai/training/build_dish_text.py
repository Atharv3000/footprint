"""Embed every dish and everyday-food name for the two photo models -> models/dish_text.npz.

    python -m footprint_ai.training.build_dish_text

Names come from data/label_nutrition.json (restaurant dishes) and data/everyday_foods.json (fruit, eggs, toast...).
Each is embedded with the text half of CLIP ViT-B/16 (OpenAI) and of SigLIP base-patch16-224 (Google), both run
as ONNX models with onnxruntime; they are only needed here, so they are downloaded to data_cache/ (git-ignored)
from the Hugging Face Hub (Xenova/clip-vit-base-patch16, Xenova/siglip-base-patch16-224) and never shipped.
The server only needs the two image encoders in models/ and the file this writes. Needs: tokenizers, huggingface_hub.
"""
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from huggingface_hub import hf_hub_download
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT.parent / 'data_cache' / 'siglip'
CLIP_TEMPLATES = ['a photo of {}, a type of food.', 'a close-up photo of {}.', 'a plate of {}.']
SIG_TEMPLATES = ['a photo of {}.', 'a photo of {}, a type of food.', 'a plate of {}.']


def _session(path):
    so = ort.SessionOptions()
    so.intra_op_num_threads = 4
    return ort.InferenceSession(str(path), so, providers=['CPUExecutionProvider'])


def _embed(sess, tok, names, templates, out_name, lower=False):
    outs = [o.name for o in sess.get_outputs()]
    acc = 0
    for t in templates:
        rows = []
        for i in range(0, len(names), 32):
            ids = np.array([e.ids for e in tok.encode_batch([t.format(n.lower() if lower else n) for n in names[i:i + 32]])], np.int64)
            e = sess.run(None, {'input_ids': ids})[outs.index(out_name)]
            rows.append(e / np.linalg.norm(e, axis=1, keepdims=True))
        acc = acc + np.concatenate(rows)
    return (acc / np.linalg.norm(acc, axis=1, keepdims=True)).astype(np.float16)


def vocabulary() -> dict:
    lm = json.loads((ROOT / 'data' / 'label_nutrition.json').read_text(encoding='utf8'))
    lm.update(json.loads((ROOT / 'data' / 'everyday_foods.json').read_text(encoding='utf8')))
    # a few labels are raw knowledge-graph ids ("/g/11b8_rxx4d"), not names
    return {k: v for k, v in lm.items() if not v['label'].startswith('/')}


def main():
    lm = vocabulary()
    keys = list(lm)
    out = ROOT / 'models' / 'dish_text.npz'
    # names already embedded are kept (the text models are slow); pass --all to redo everything
    import sys
    old = {}
    if out.exists() and '--all' not in sys.argv:
        z = np.load(out)
        old = {str(k): (c, g) for k, c, g in zip(z['keys'], z['clip'], z['siglip'])}
    new = [k for k in keys if k not in old]
    names = [lm[k]['label'] for k in new]
    if names:
        c = CACHE / 'clip'
        for f in ('onnx/text_model.onnx', 'tokenizer.json'):
            hf_hub_download('Xenova/clip-vit-base-patch16', f, local_dir=c)
        tok = Tokenizer.from_file(str(c / 'tokenizer.json'))
        tok.enable_padding(length=77, pad_id=49407)
        tok.enable_truncation(77)
        clip = _embed(_session(c / 'onnx' / 'text_model.onnx'), tok, names, CLIP_TEMPLATES, 'text_embeds')
        s = CACHE / 's1'
        for f in ('onnx/text_model.onnx', 'tokenizer.json'):
            hf_hub_download('Xenova/siglip-base-patch16-224', f, local_dir=s)
        tok = Tokenizer.from_file(str(s / 'tokenizer.json'))
        tok.enable_padding(length=64, pad_id=1)
        tok.enable_truncation(64)
        sig = _embed(_session(s / 'onnx' / 'text_model.onnx'), tok, names, SIG_TEMPLATES, 'pooler_output', lower=True)
        old.update({k: (clip[i], sig[i]) for i, k in enumerate(new)})
    np.savez_compressed(out, keys=np.array(keys), clip=np.array([old[k][0] for k in keys], np.float16), siglip=np.array([old[k][1] for k in keys], np.float16))
    print('wrote', len(keys), 'names,', len(new), 'new')


if __name__ == '__main__':
    main()
