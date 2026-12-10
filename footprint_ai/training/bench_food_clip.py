"""One serial benchmark on Food-101 eval (30/class): the app's current pipeline vs CLIP ViT-B/16 (OpenAI) int8 ONNX.
Step 'text': text embeddings for the 101 class names and the app's full dish vocabulary (torch, once).
Step 'img' : for each eval photo (round-robin over classes, so partial results are balanced) run both models; saves as it goes."""
import sys, os, time, json, glob, re
import numpy as np
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')); B = os.path.join(ROOT, 'data_cache', 'bench')  # working files (git-ignored)
sys.path.insert(0, ROOT)
D = os.path.join(ROOT, 'data_cache', 'food101')
step = sys.argv[1]
classes = sorted(os.listdir(os.path.join(D, 'eval')))
LM = json.load(open(os.path.join(ROOT, 'footprint_ai', 'data', 'label_nutrition.json'), encoding='utf8'))
TEMPL = ['a photo of {}, a type of food.', 'a close-up photo of {}.', 'a plate of {}.']
if step == 'text':
    import torch, open_clip
    torch.set_num_threads(4)
    model, _, _ = open_clip.create_model_and_transforms('ViT-B-16-quickgelu', pretrained='openai'); model.eval()
    tok = open_clip.get_tokenizer('ViT-B-16-quickgelu')
    def emb(names):
        out = []
        with torch.no_grad():
            for i in range(0, len(names), 64):
                chunk = names[i:i + 64]; acc = 0
                for t in TEMPL:
                    e = model.encode_text(tok([t.format(n) for n in chunk])); acc = acc + e / e.norm(dim=-1, keepdim=True)
                out.append((acc / acc.norm(dim=-1, keepdim=True)).numpy()); print('text', i, flush=True)
        return np.concatenate(out).astype(np.float32)
    keys = list(LM); names = [LM[k]['label'] for k in keys]
    np.savez(os.path.join(B, 'serial_text.npz'), f101=emb([c.replace('_', ' ') for c in classes]), vocab=emb(names), keys=np.array(keys), names=np.array(names))
    print('text done', len(keys))
else:
    from PIL import Image, ImageOps
    import onnxruntime as ort
    from footprint_ai import food_vision as fv
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else 99999
    H = fv.heads(); fam = H['fam_of']; cs = set(classes)
    norm = lambda s: re.sub(r'[^a-z]+', '_', s.lower()).strip('_')
    def cls_of_key(k, title=''):
        if k.startswith('head:'): return k[5:]
        if k.isdigit() and int(k) in fam: return fam[int(k)]
        t = norm(title); return t if t in cs else None
    MEAN = np.array([0.48145466, 0.4578275, 0.40821073], np.float32); STD = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)
    def prep(img):
        img = ImageOps.exif_transpose(img).convert('RGB'); w, h = img.size; s = 224 / min(w, h)
        img = img.resize((max(224, round(w * s)), max(224, round(h * s))), Image.BICUBIC); w, h = img.size
        l, t = (w - 224) // 2, (h - 224) // 2
        x = (np.asarray(img.crop((l, t, l + 224, t + 224)), np.float32) / 255 - MEAN) / STD
        return x.transpose(2, 0, 1)[None]
    so = ort.SessionOptions(); so.intra_op_num_threads = 3; so.inter_op_num_threads = 1
    sess = ort.InferenceSession(os.path.join(ROOT, 'footprint_ai', 'models', 'clip_b16_visual_int8.onnx'), so, providers=['CPUExecutionProvider'])
    per = [sorted(glob.glob(os.path.join(D, 'eval', c, '*.jpg'))) for c in classes]
    items = [(p[i], ci) for i in range(30) for ci, p in enumerate(per) if i < len(p)][:limit]
    E, Y, base, tb, tc = [], [], [], [], []
    out = os.path.join(B, 'serial_img.npz')
    for n, (p, ci) in enumerate(items, 1):
        im = Image.open(p); im.load()
        t = time.perf_counter(); v = fv.classify(im); tb.append(time.perf_counter() - t)
        base.append([classes.index(c) if c in cs else -1 for c in ([cls_of_key(c['key'], c['title']) for c in v['candidates']] + [None] * 5)[:5]])
        x = prep(im); t = time.perf_counter(); e = sess.run(None, {sess.get_inputs()[0].name: x})[0][0]; tc.append(time.perf_counter() - t)
        E.append(e / np.linalg.norm(e)); Y.append(ci)
        if n % 50 == 0 or n == len(items):
            np.savez(out, E=np.array(E, np.float32), Y=np.array(Y), base=np.array(base), tb=np.array(tb), tc=np.array(tc))
            print(n, 'base ms', round(np.median(tb) * 1000), 'clip ms', round(np.median(tc) * 1000), flush=True)
