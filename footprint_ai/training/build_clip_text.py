"""Embed every dish name in data/label_nutrition.json with CLIP ViT-B/16 (OpenAI) text encoder -> models/clip_food_text.npz.

Needs torch + open_clip (training machines only; the server needs neither). Run from the repo root:
    python -m footprint_ai.training.build_clip_text
The image encoder (models/clip_b16_visual_int8.onnx) is the same model's vision tower exported to ONNX (opset 17)
and quantised with onnxruntime's dynamic int8 quantisation.
"""
import json
from pathlib import Path
import numpy as np
import torch
import open_clip

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = ['a photo of {}, a type of food.', 'a close-up photo of {}.', 'a plate of {}.']


def main():
    lm = json.loads((ROOT / 'data' / 'label_nutrition.json').read_text(encoding='utf8'))
    keys = list(lm)
    names = [lm[k]['label'] for k in keys]
    model, _, _ = open_clip.create_model_and_transforms('ViT-B-16-quickgelu', pretrained='openai')
    model.eval()
    tok = open_clip.get_tokenizer('ViT-B-16-quickgelu')
    out = []
    with torch.no_grad():
        for i in range(0, len(names), 64):
            acc = 0
            for t in TEMPLATES:
                e = model.encode_text(tok([t.format(n) for n in names[i:i + 64]]))
                acc = acc + e / e.norm(dim=-1, keepdim=True)
            out.append((acc / acc.norm(dim=-1, keepdim=True)).numpy())
    np.savez_compressed(ROOT / 'models' / 'clip_food_text.npz', keys=np.array(keys), text=np.concatenate(out).astype(np.float16))
    print('wrote', len(keys), 'dish names')


if __name__ == '__main__':
    main()
