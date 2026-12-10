"""Per photo: AIY softmax + embedding (current model) and, for splits without CLIP embeddings yet, the CLIP int8 embedding."""
import sys, os, glob, numpy as np
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')); B = os.path.join(ROOT, 'data_cache', 'bench')  # working files (git-ignored); sys.path.insert(0, ROOT)
from PIL import Image
from footprint_ai import food_vision as fv, clip_food
split, per_class, want_clip = sys.argv[1], int(sys.argv[2]), sys.argv[3] == 'clip'
classes = sorted(os.listdir(os.path.join(ROOT, 'data_cache', 'food101', 'eval')))
per = [sorted(glob.glob(os.path.join(ROOT, 'data_cache', 'food101', split, c, '*.jpg'))) for c in classes]
items = [(p[i], ci) for i in range(per_class) for ci, p in enumerate(per) if i < len(p)]
m = fv.model(); A, P, C, Y = [], [], [], []
for n, (p, ci) in enumerate(items, 1):
    im = Image.open(p); im.load()
    emb, prob = m.run_tta(im); A.append(emb.astype(np.float32)); P.append(prob.astype(np.float16)); Y.append(ci)
    if want_clip: C.append(clip_food.clip().embed(im).astype(np.float32))
    if n % 100 == 0 or n == len(items):
        np.savez(os.path.join(B, f'aiy_{split}.npz'), A=np.array(A), P=np.array(P), C=np.array(C), Y=np.array(Y)); print(split, n, flush=True)
