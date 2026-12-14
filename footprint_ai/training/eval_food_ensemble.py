"""End-to-end check of the photo scanner on held-out photos -> training/food_ensemble_results.json.

    python -m footprint_ai.training.eval_food_ensemble [photos per Food-101 dish] [snack photos] [receipts]

- Food-101 test photos (data_cache/food101/eval): is the first item the right dish; how often a single dish
  is wrongly split into several, or turned away as "not food".
- Snacks (Matthijs/snacks test split, 20 everyday foods from Open Images; data_cache/snacks): everyday foods
  the dish list did not have. A hit is the class word appearing in the first item's name (or a listed synonym).
- CORD receipts (data_cache/cord/test.parquet): is a receipt sent to the receipt reader, not called a dish.
"""
import base64
import glob
import io
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from footprint_ai import food_vision as fv, scan  # noqa: E402

SNACKS = ['apple', 'banana', 'cake', 'candy', 'carrot', 'cookie', 'doughnut', 'grape', 'hot dog', 'ice cream', 'juice', 'muffin', 'orange',
          'pineapple', 'popcorn', 'pretzel', 'salad', 'strawberry', 'waffle', 'watermelon']
ALSO = {'doughnut': ['donut'], 'strawberry': ['strawberr'], 'grape': ['grape'], 'candy': ['gummy', 'chocolate', 'candy', 'lollipop', 'jelly'],
        'cake': ['cake', 'torte', 'gateau'], 'carrot': ['carrot'], 'cookie': ['cookie', 'biscuit', 'macaron'], 'juice': ['juice', 'smoothie', 'drink', 'soda', 'lemonade']}


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def main():
    per = int(sys.argv[1]) if len(sys.argv) > 1 else 2
    n_snack = int(sys.argv[2]) if len(sys.argv) > 2 else 200
    n_rcpt = int(sys.argv[3]) if len(sys.argv) > 3 else 20
    out = {}
    LM = fv.label_map()
    root = ROOT / 'data_cache' / 'food101' / 'eval'
    n = ok = top_any = multi = notfood = doc = 0
    ts, misses = [], []
    for c in sorted(os.listdir(root)):
        want = LM.get('head:' + c, {}).get('label', c).lower().replace('_', ' ')
        for p in sorted(glob.glob(str(root / c / '*.jpg')))[10:10 + per]:
            t = time.time()
            r = scan.analyze_food_photo(b64(open(p, 'rb').read()))
            ts.append(time.time() - t)
            n += 1
            names = [i['name'].lower() for i in r.get('items', [])]
            notfood += not r.get('isFood')
            multi += bool(r.get('isMultiItem'))
            doc += bool(r.get('detected'))
            hit = bool(names) and names[0] == want
            ok += hit
            top_any += want in names
            if not hit:
                misses.append([c, r.get('source'), names[:3]])
    out['food101'] = {'photos': n, 'first_item_right': round(ok / n, 4), 'right_dish_among_items': round(top_any / n, 4), 'split_into_several': multi,
                      'called_not_food': notfood, 'called_a_document': doc, 'median_seconds': round(sorted(ts)[len(ts) // 2], 2)}
    print(json.dumps(out['food101']), flush=True)
    print(misses[:60], flush=True)

    snack = ROOT / 'data_cache' / 'snacks' / 'default' / 'test' / '0000.parquet'
    if snack.exists() and n_snack:
        import pyarrow.parquet as pq
        t = pq.read_table(snack).to_pylist()
        step = max(1, len(t) // n_snack)
        rows = t[::step][:n_snack]
        n = ok = notfood = multi = 0
        miss = []
        for row in rows:
            cls = SNACKS[row['label']]
            r = scan.analyze_food_photo(b64(row['image']['bytes']))
            n += 1
            notfood += not r.get('isFood')
            multi += bool(r.get('isMultiItem'))
            names = [i['name'].lower() for i in r.get('items', [])]
            words = [cls] + ALSO.get(cls, [])
            hit = bool(names) and any(w in names[0] for w in words)
            ok += hit
            if not hit:
                miss.append([cls, r.get('source') or r.get('detectedSubject'), names[:3]])
        out['snacks'] = {'photos': n, 'first_item_right': round(ok / n, 4), 'called_not_food': notfood, 'split_into_several': multi}
        print(json.dumps(out['snacks']), flush=True)
        print(miss[:80], flush=True)

    cord = ROOT / 'data_cache' / 'cord' / 'test.parquet'
    if cord.exists() and n_rcpt:
        import pyarrow.parquet as pq
        from PIL import Image
        rows = pq.ParquetFile(cord).read_row_group(0).to_pylist()[:n_rcpt]
        n = asr = dish = nf = 0
        for row in rows:
            raw = row['image']['bytes']
            img = Image.open(io.BytesIO(raw)).convert('RGB')
            img.thumbnail((1280, 1280))
            buf = io.BytesIO()
            img.save(buf, 'JPEG', quality=85)
            try:
                r = scan.analyze_food_photo(b64(buf.getvalue()))
            except Exception as e:  # noqa: BLE001
                r = {'error': str(e)}
            n += 1
            asr += r.get('detected') == 'receipt'
            nf += r.get('isFood') is False
            dish += bool(r.get('isFood')) and not r.get('detected')
        out['receipts_cord'] = {'photos': n, 'read_as_receipt': asr, 'not_food_no_items_matched': nf, 'wrongly_called_a_dish': dish}
        print(json.dumps(out['receipts_cord']), flush=True)
    (Path(__file__).parent / 'food_ensemble_results.json').write_text(json.dumps(out, indent=1))


if __name__ == '__main__':
    main()
