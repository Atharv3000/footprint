import sys, os, re, json, itertools, numpy as np
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')); B = os.path.join(ROOT, 'data_cache', 'bench')  # working files (git-ignored); sys.path.insert(0, ROOT)
from footprint_ai import food_vision as fv
H = fv.heads(); fam = H['fam_of']
classes = sorted(os.listdir(os.path.join(ROOT, 'data_cache', 'food101', 'eval'))); cs = {c: i for i, c in enumerate(classes)}
t = np.load(os.path.join(B, 'serial_text.npz')); keys = [str(k) for k in t['keys']]; names = [str(x) for x in t['names']]
norm = lambda s: re.sub(r'[^a-z]+', '_', s.lower()).strip('_')
def cls_of(k, name):
    if k.startswith('head:'): return cs[k[5:]]
    if k.isdigit() and int(k) in fam: return cs[fam[int(k)]]
    return cs.get(norm(name), -1)
vc = np.array([cls_of(k, n) for k, n in zip(keys, names)])
ishead = np.array([k.startswith('head:') for k in keys])
hidx = np.array([H['classes'].index(k[5:]) if k.startswith('head:') else 0 for k in keys])
aidx = np.array([int(k) if k.isdigit() else 0 for k in keys])
T = t['vocab']
def parts(A, P, C):
    X = A / np.linalg.norm(A, axis=1, keepdims=True)
    z = X @ H['head_w'].T + H['head_b']; z -= z.max(1, keepdims=True); hp = np.exp(z); hp /= hp.sum(1, keepdims=True)
    src = np.where(ishead[None], hp[:, hidx], P.astype(np.float32)[:, aidx])
    return 100 * (C @ T.T), np.log(src + 1e-4)
def acc(S, Y):
    o = np.argsort(-S, 1)[:, :5]; oc = vc[o]
    return float((oc[:, 0] == Y).mean()), float((oc == Y[:, None]).any(1).mean()), float(ishead[o[:, 0]].mean())
d = np.load(os.path.join(B, 'aiy_dev.npz')); L, G = parts(d['A'], d['P'], d['C']); Y = d['Y']
print('dev n', len(Y), 'clip only', acc(L, Y), 'current-signal only', acc(G, Y))
best = None
for b, g in itertools.product([0, .5, 1, 1.5, 2, 3], [0, .25, .5, .75, 1, 1.5, 2]):
    a = acc(L + b * ishead + g * G, Y)
    if best is None or a[0] > best[0][0]: best = (a, b, g)
    if b in (0, 1, 2) : print(b, g, [round(x, 3) for x in a])
print('best', best)
json.dump({'beta': best[1], 'gamma': best[2], 'dev': best[0]}, open(os.path.join(B, 'fuse_dev.json'), 'w'))
if len(sys.argv) > 1:
    e = np.load(os.path.join(B, 'aiy_eval.npz')); s = np.load(os.path.join(B, 'serial_img.npz')); n = min(len(e['Y']), len(s['Y']))
    assert (e['Y'][:n] == s['Y'][:n]).all()
    L, G = parts(e['A'][:n], e['P'][:n], s['E'][:n]); Y = e['Y'][:n]
    for nm, (b, g) in {'clip_only': (0, 0), 'fused_tuned_on_dev': (best[1], best[2])}.items(): print('EVAL', n, nm, b, g, [round(x, 4) for x in acc(L + b * ishead + g * G, Y)])
    print('EVAL current pipeline top1/top5', round(float((s['base'][:n, 0] == Y).mean()), 4), round(float((s['base'][:n] == Y[:, None]).any(1).mean()), 4))
