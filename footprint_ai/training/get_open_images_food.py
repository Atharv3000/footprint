"""Real-world photos of everyday foods from Open Images V5 (Flickr photos with object boxes).

    python -m footprint_ai.training.get_open_images_food

Writes data_cache/oi/{train,eval}/<class>/<id>.jpg (longest side 640) and data_cache/oi/index.json with the box of
the food in each photo. `train` comes from the official TEST split (up to 120 per class), `eval` from the official
VALIDATION split (up to 40 per class), so the two never share a photo. The food must not be a drawing and its box
must cover at least 3% of the frame (6% when the photo also shows another listed food; those are marked solo=false
and only the crop round the box is used).
Needs data_cache/oi/{class-descriptions-boxable,validation-annotations-bbox,test-annotations-bbox}.csv from
https://storage.googleapis.com/openimages/v5/ .
"""
import csv
import io
import json
import random
import sys
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2] / 'data_cache' / 'oi'
FOODS = ['Apple', 'Artichoke', 'Bagel', 'Banana', 'Beer', 'Bell pepper', 'Bread', 'Broccoli', 'Burrito', 'Cabbage', 'Cake', 'Candy', 'Cantaloupe',
         'Carrot', 'Cheese', 'Cocktail', 'Coconut', 'Coffee', 'Cookie', 'Croissant', 'Cucumber', 'Doughnut', 'Egg (Food)', 'French fries',
         'Garden Asparagus', 'Grape', 'Grapefruit', 'Guacamole', 'Hamburger', 'Hot dog', 'Ice cream', 'Juice', 'Lemon', 'Lobster', 'Mango', 'Milk',
         'Muffin', 'Mushroom', 'Orange', 'Oyster', 'Pancake', 'Pasta', 'Peach', 'Pear', 'Pineapple', 'Pizza', 'Pomegranate', 'Popcorn', 'Potato',
         'Pretzel', 'Pumpkin', 'Radish', 'Salad', 'Sandwich', 'Shrimp', 'Squash (Plant)', 'Strawberry', 'Submarine sandwich', 'Sushi', 'Taco', 'Tart',
         'Tea', 'Tomato', 'Waffle', 'Watermelon', 'Wine', 'Zucchini', 'Crab', 'Common fig']
# things that are plainly not food, for the "is this food" check
OTHER = ['Dog', 'Cat', 'Car', 'Laptop', 'Mobile phone', 'Book', 'Chair', 'Flower', 'Shoe', 'Building', 'Tree', 'Human face', 'Computer keyboard', 'Toy', 'Bottle', 'Houseplant']
GENERIC = {'Food', 'Fruit', 'Vegetable', 'Snack', 'Fast food', 'Baked goods', 'Dessert', 'Drink', 'Dairy Product', 'Seafood', 'Shellfish', 'Pastry'}


def pick(split: str, per: int, per_other: int):
    names = dict(csv.reader(open(ROOT / 'class-descriptions-boxable.csv', encoding='utf8')))
    by_img = defaultdict(list)
    for r in csv.DictReader(open(ROOT / f'{split}-annotations-bbox.csv')):
        by_img[r['ImageID']].append((names[r['LabelName']], float(r['XMin']), float(r['XMax']), float(r['YMin']), float(r['YMax']), r['IsDepiction'] == '1'))
    food, other = defaultdict(list), defaultdict(list)
    for iid, boxes in by_img.items():
        kinds = {b[0] for b in boxes}
        fk = kinds & set(FOODS)
        # one row per kind of listed food in the photo; `solo` says it is the only kind there, so the whole
        # photo can be labelled with it (otherwise only the crop round its box is used)
        for k in sorted(fk):
            mine = [b for b in boxes if b[0] == k and not b[5]]
            if not mine:
                continue
            b = max(mine, key=lambda t: (t[2] - t[1]) * (t[4] - t[3]))
            area = (b[2] - b[1]) * (b[4] - b[3])
            if area >= (.03 if len(fk) == 1 else .06):
                food[k].append((iid, [round(v, 4) for v in b[1:5]], len(fk) == 1))
        if fk:
            continue
        if not (kinds & GENERIC):
            ok = kinds & set(OTHER)
            if ok:
                other[sorted(ok)[0]].append((iid, [0, 1, 0, 1], True))
    rnd = random.Random(7)
    out = []
    for group, n, tag in ((food, per, 'food'), (other, per_other, 'other')):
        for k in sorted(group):
            items = sorted(group[k], key=lambda t: (not t[2], t[0]))  # photos showing only this food first
            solo = [t for t in items if t[2]]
            rest = [t for t in items if not t[2]]
            rnd.shuffle(solo); rnd.shuffle(rest)
            out += [{'id': i, 'class': k, 'box': b, 'kind': tag, 'solo': so} for i, b, so in (solo + rest)[:n]]
    return out


def fetch(job):
    split, src, row = job
    dest = ROOT / split / row['class'].replace(' ', '_').replace('(', '').replace(')', '') / f"{row['id']}.jpg"
    if dest.exists():
        return True
    try:
        raw = urllib.request.urlopen(f"https://s3.amazonaws.com/open-images-dataset/{src}/{row['id']}.jpg", timeout=40).read()
        img = Image.open(io.BytesIO(raw)).convert('RGB')
        img.thumbnail((640, 640))
        dest.parent.mkdir(parents=True, exist_ok=True)
        img.save(dest, 'JPEG', quality=88)
        return True
    except Exception as e:  # noqa: BLE001
        print('skip', row['id'], str(e)[:60], flush=True)
        return False


def main():
    index = {}
    for split, src, per, per_other in (('eval', 'validation', 40, 12), ('train', 'test', 150, 25)):
        rows = pick(src, per, per_other)
        print(split, len(rows), 'photos', flush=True)
        with ThreadPoolExecutor(12) as ex:
            ok = list(ex.map(fetch, [(split, src, r) for r in rows]))
        index[split] = [r for r, good in zip(rows, ok) if good]
        print(split, 'saved', len(index[split]), flush=True)
    (ROOT / 'index.json').write_text(json.dumps(index))


if __name__ == '__main__':
    sys.exit(main())
