"""Embed labelled photos with the two shipped photo models (CLIP + SigLIP) -> data_cache/feats/<set>.npz

    python -m footprint_ai.training.embed_photos food101_train | food101_eval | food101_dev | oi_train | oi_eval | fs_train | fs_eval | f500_train | f500_eval

Each row: C (CLIP), S (SigLIP), Y (class name in the source's own words), V (view), I (photo id).
Views: 'full' the photo as taken; 'near' (Open Images only) cropped loosely round the food, the way a phone
photo of it is framed; 'rough' a worse copy of the photo (darker or blown out, soft, tilted, off-centre, small).
food101_train is 80 photos per dish from the official test split that are in neither eval nor dev.
"""
import io
import json
import random
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from footprint_ai import clip_food  # noqa: E402

OUT = ROOT / 'data_cache' / 'feats'


def rough(img: Image.Image, rnd: random.Random) -> Image.Image:
    """A worse photo of the same thing: what a phone in a kitchen at night gives you."""
    img = img.convert('RGB')
    w, h = img.size
    # off-centre crop, or the food small in a bigger frame
    if rnd.random() < .5:
        s = rnd.uniform(.6, .9)
        cw, ch = int(w * s), int(h * s)
        x, y = rnd.randint(0, w - cw), rnd.randint(0, h - ch)
        img = img.crop((x, y, x + cw, y + ch))
    else:
        s = rnd.uniform(1.25, 1.8)
        bg = img.resize((8, 8)).resize((int(w * s), int(h * s)), Image.BILINEAR).filter(ImageFilter.GaussianBlur(12))
        bg.paste(img, (rnd.randint(0, bg.width - w), rnd.randint(0, bg.height - h)))
        img = bg
    img = img.rotate(rnd.choice([0, 0, 0, 90, 270, rnd.uniform(-20, 20)]), expand=True, fillcolor=(40, 40, 40))
    img = ImageEnhance.Brightness(img).enhance(rnd.choice([rnd.uniform(.35, .7), rnd.uniform(.8, 1.1), rnd.uniform(1.2, 1.6)]))
    img = ImageEnhance.Color(img).enhance(rnd.uniform(.6, 1.25))
    r, g, b = img.split()  # warm indoor light or a cold screen
    k = rnd.uniform(-.12, .12)
    img = Image.merge('RGB', (r.point(lambda v: min(255, int(v * (1 + k)))), g, b.point(lambda v: min(255, int(v * (1 - k))))))
    if rnd.random() < .5:
        img = img.filter(ImageFilter.GaussianBlur(rnd.uniform(.8, 2.2)))
    small = rnd.choice([160, 224, 320, 480])
    img.thumbnail((small, small))
    buf = io.BytesIO()
    img.save(buf, 'JPEG', quality=rnd.randint(25, 70))
    return Image.open(io.BytesIO(buf.getvalue())).convert('RGB')


def near(img: Image.Image, box, pad: float = .35) -> Image.Image:
    w, h = img.size
    x0, x1, y0, y1 = box[0] * w, box[1] * w, box[2] * h, box[3] * h
    side = max(x1 - x0, y1 - y0) * (1 + 2 * pad)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return img.crop((max(0, int(cx - side / 2)), max(0, int(cy - side / 2)), min(w, int(cx + side / 2)), min(h, int(cy + side / 2))))


def food101(split: str):
    root = ROOT / 'data_cache' / 'food101'
    if split in ('eval', 'dev'):
        for d in sorted((root / split).iterdir()):
            for p in sorted(d.glob('*.jpg')):
                yield d.name, f'{split}/{d.name}/{p.stem}', Image.open(p), None, True
        return
    import pyarrow.parquet as pq
    from huggingface_hub import HfApi, hf_hub_download
    files = sorted(f for f in HfApi().list_repo_files('ethz/food101', repo_type='dataset') if f.endswith('.parquet') and 'validation' in f)
    by, names = defaultdict(list), None
    for f in files:
        pf = pq.ParquetFile(hf_hub_download('ethz/food101', f, repo_type='dataset'))
        names = names or json.loads(pf.schema_arrow.metadata[b'huggingface'])['info']['features']['label']['names']
        for b in pf.iter_batches(batch_size=256):
            for img, lab in zip(b.column('image').to_pylist(), b.column('label').to_pylist()):
                by[names[lab]].append(img['bytes'])
    rng = random.Random(101)  # the same shuffle data_cache/get_food101.py used: [0:30] eval, [30:40] dev
    for c, lst in sorted(by.items()):
        rng.shuffle(lst)
        for k, raw in enumerate(lst[40:120]):
            yield c, f'train/{c}/{k}', Image.open(io.BytesIO(raw)), None, True


def open_images(split: str):
    root = ROOT / 'data_cache' / 'oi'
    for r in json.loads((root / 'index.json').read_text())[split]:
        cls = r['class'] if r['kind'] == 'food' else 'not food'
        p = root / split / r['class'].replace(' ', '_').replace('(', '').replace(')', '') / f"{r['id']}.jpg"
        if p.exists():
            yield cls, r['id'], Image.open(p), (r['box'] if r['kind'] == 'food' else None), r.get('solo', True)


# Food500Cap category -> our name, where the spelling differs. Categories with no name in our list are skipped.
F500_ALIAS = {'Steamed_rice': 'white rice', 'Milk_Shake': 'milkshake', 'Calamari': 'fried calamari', 'Quiche_Lorraine': 'quiche', 'Tonkotsu_ramen': 'ramen',
              'Mapo_doufu': 'mapo tofu', 'Pork_ribs': 'baby back ribs', 'Lemon_meringue_pie': 'lemon meringue pie', 'Tuna_salad': 'tuna salad', 'Goulash': 'goulash',
              'Laksa': 'laksa', 'Nasi_goreng': 'nasi goreng', 'Soba': 'soba', 'kebab': 'kebab', 'Pulled_pork': 'pulled pork', 'Smoked_salmon': 'smoked salmon',
              'Refried_beans': 'refried beans', 'Tabbouleh': 'tabbouleh', 'Pot_roast': 'pot roast', 'Fondue': 'fondue', 'Bacon_and_eggs': 'bacon and eggs',
              'Carrot_soup': 'carrot soup', 'Spinach_salad': 'spinach salad', 'Strawberry_ice_cream': 'strawberry ice cream', 'Tonkatsu': 'tonkatsu',
              'Pakora': 'pakora', 'Profiterole': 'profiteroles', 'Raita': 'raita', 'Natto': 'natto', 'Rendang': 'rendang', 'Vindaloo': 'vindaloo'}


def food500(split: str, per: int = 36):
    """Food500Cap (ISIA Food-500 photos, ~40 a dish to train on and ~10 to test): only the dishes whose name is in
    our food list. train -> its train split, eval -> its test split. The class is given as our own label."""
    import pyarrow.parquet as pq
    from huggingface_hub import HfApi, hf_hub_download
    from footprint_ai import food_vision as fv
    names = {clip_food.plain_name(v['label'].lower()): v['label'].lower() for k, v in fv.label_map().items() if not v['label'].startswith('/')}
    repo = 'advancedcv/Food500Cap'
    want = 'train' if split == 'train' else 'test'
    n = 0
    seen = defaultdict(int)
    for f in sorted(x for x in HfApi().list_repo_files(repo, repo_type='dataset') if x.endswith('.parquet') and f'/{want}-' in x):
        pf = pq.ParquetFile(hf_hub_download(repo, f, repo_type='dataset'))
        for b in pf.iter_batches(batch_size=64):
            cols = b.to_pydict()
            for img, cat in zip(cols['image'], cols['cat']):
                n += 1
                label = names.get(clip_food.plain_name(F500_ALIAS.get(cat, cat.replace('_', ' ')).lower()))
                if label and seen[label] < per:
                    seen[label] += 1
                    yield label, f'{want}/{n}', Image.open(io.BytesIO(img['bytes'])), None, True


PAD_FS = .08


def foodseg(split: str, per: int = 0):
    """FoodSeg103 (real plates with every ingredient outlined): one row per ingredient that fills at least 3% of
    the photo, with the box round it. Only clean cases are kept: the ingredient covers at least 45% of its box and
    other foods at most 20% of it, so a crop of "blueberries" is not mostly the pancake under them. The box is
    used tight (PAD_FS). `solo` when it is most of the food on the plate, so the whole photo counts too.
    train -> the train split, eval -> validation. At most `per` rows per ingredient (100 train, 30 eval)."""
    import pyarrow.parquet as pq
    from huggingface_hub import HfApi, hf_hub_download
    repo = 'EduardoPacheco/FoodSeg103'
    names = json.loads(Path(hf_hub_download(repo, 'id2label.json', repo_type='dataset')).read_text())
    want = 'train' if split == 'train' else 'validation'
    per = per or (120 if split == 'train' else 30)
    seen = defaultdict(int)
    for f in sorted(x for x in HfApi().list_repo_files(repo, repo_type='dataset') if x.endswith('.parquet') and f'/{want}-' in x):
        pf = pq.ParquetFile(hf_hub_download(repo, f, repo_type='dataset'))
        for b in pf.iter_batches(batch_size=32):
            cols = b.to_pydict()
            for img, lab, pid in zip(cols['image'], cols['label'], cols['id']):
                mask = np.asarray(Image.open(io.BytesIO(lab['bytes'])))
                if mask.ndim == 3:
                    mask = mask[..., 0]
                food = (mask > 0).sum()
                if not food:
                    continue
                photo = None
                for k in np.unique(mask):
                    cls = names.get(str(int(k)), '').strip()
                    m = mask == k
                    if k == 0 or cls in ('other ingredients', 'sauce') or m.mean() < .03 or seen[cls] >= per:
                        continue
                    ys, xs = np.where(m)
                    h, w = mask.shape
                    inside = mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
                    if (inside == k).mean() < .45 or ((inside != k) & (inside > 0)).mean() > .2:
                        continue
                    box = [xs.min() / w, (xs.max() + 1) / w, ys.min() / h, (ys.max() + 1) / h]
                    photo = photo or Image.open(io.BytesIO(img['bytes']))
                    seen[cls] += 1
                    yield cls, f'{want}/{pid}/{int(k)}', photo, box, bool(m.sum() / food > .6)


def join(name: str):
    parts = sorted(p for p in OUT.glob(f'{name}.[0-9]*.npz') if '.tmp' not in p.name)
    zs = [np.load(p) for p in parts]
    np.savez(OUT / f'{name}.npz', **{k: np.concatenate([z[k] for z in zs]) for k in zs[0].files if k != 'N'})
    print('joined', name, len(parts), 'parts', flush=True)


def main():
    if sys.argv[1] == 'join':
        return join(sys.argv[2])
    name = sys.argv[1]
    src, split = name.rsplit('_', 1)
    rows = food101(split) if src == 'food101' else foodseg(split) if src == 'fs' else food500(split) if src in ('f500', 'f500b') else open_images(split)
    # optional second argument "k/n": do only every n-th photo starting at k, writing <set>.k.npz, so a big
    # set can be split across processes (join the parts with `embed_photos join <set>`)
    part = sys.argv[2] if len(sys.argv) > 2 else ''
    k, n_parts = (int(x) for x in part.split('/')) if part else (0, 1)
    if src == 'f500b':
        # the Food500Cap dishes the first run (f500_train) did not reach. The photos come dish by dish, so they are
        # taken one photo per dish at a time: a run that is cut short then has every dish, not just the early ones.
        # Two passes, so a process only ever holds its own share of the photos.
        have = set(np.load(OUT / 'f500_train.npz')['Y'].tolist())
        turn, keys = defaultdict(int), []
        for i, r in enumerate(rows):
            if r[0] not in have:
                keys.append((turn[r[0]], r[0], i)); turn[r[0]] += 1
        rank = {i: at for at, (_, _, i) in enumerate(sorted(keys)) if at % n_parts == k}
        mine = sorted(((rank[i], r) for i, r in enumerate(food500(split)) if i in rank), key=lambda t: t[0])
        rows = (r for _, r in mine)
        print(name, part, len(mine), 'photos of', len(keys), 'in', len(turn), 'dishes', flush=True)
    elif part:
        rows = (r for i, r in enumerate(rows) if i % n_parts == k)
    E = clip_food.ensemble()
    import zlib
    rnd = random.Random(zlib.crc32((name + part).encode()))
    C, S, Y, V, ids = [], [], [], [], []
    OUT.mkdir(parents=True, exist_ok=True)
    final = OUT / (f'{name}.{part.split("/")[0]}.npz' if part else f'{name}.npz')
    done = 0
    if part and final.exists():  # carry on where an earlier run of this part stopped
        z = np.load(final)
        if 'N' in z.files:
            done = int(z['N'])
            C, S, Y, V, ids = list(z['C']), list(z['S']), z['Y'].tolist(), z['V'].tolist(), z['I'].tolist()
            print(name, 'resuming after', done, 'photos', flush=True)

    def save(n_done):
        tmp = final.with_suffix('.tmp.npz')
        np.savez(tmp, C=np.array(C, np.float32), S=np.array(S, np.float32), Y=np.array(Y), V=np.array(V), I=np.array(ids), N=np.int64(n_done))
        tmp.replace(final)

    n = -1
    for n, (cls, pid, img, box, solo) in enumerate(rows):
        if n < done:
            continue
        img = ImageOps.exif_transpose(img).convert('RGB')
        views = [('full', img), ('rough', rough(img, rnd))] if solo else []
        if box:
            nb = near(img, box, PAD_FS) if src == 'fs' else near(img, box)
            views += [('near', nb), ('rough', rough(nb, rnd))]
        for v, im in views:
            c, s = E.embed(im)
            C.append(c); S.append(s); Y.append(cls); V.append(v); ids.append(pid)
        if n % 50 == 0:
            print(name, n, flush=True)
            if part and n:  # a part saves as it goes, so what is done can be used if the run is cut short
                save(n + 1)
    save(n + 1)
    print('wrote', name, len(Y), flush=True)


if __name__ == '__main__':
    main()
