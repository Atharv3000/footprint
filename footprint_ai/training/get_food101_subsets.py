"""Download Food-101 (ethz/food101 on Hugging Face) and write fixed subsets as JPEG folders:
  data_cache/food101/eval/<class>/*.jpg   30 per class from the official TEST split (3,030 photos) - final scoring only
  data_cache/food101/dev/<class>/*.jpg    10 per class from the official TEST split, disjoint from eval - for tuning thresholds
  data_cache/food101/train/<class>/*.jpg  up to 120 per class from the official TRAIN split - for fitting heads
"""
import io, os, random, sys
from collections import defaultdict
from huggingface_hub import HfApi, hf_hub_download
import pyarrow.parquet as pq
root = 'data_cache/food101'
api = HfApi(); files = [f for f in api.list_repo_files('ethz/food101', repo_type='dataset') if f.endswith('.parquet')]
val = sorted(f for f in files if 'validation' in f); trn = sorted(f for f in files if 'train' in f)
print(val, trn, flush=True)
names = None
def rows(fs):
    global names
    for f in fs:
        p = hf_hub_download('ethz/food101', f, repo_type='dataset')
        pf = pq.ParquetFile(p)
        if names is None:
            import json
            meta = json.loads(pf.schema_arrow.metadata[b'huggingface'])
            names = meta['info']['features']['label']['names']
        for b in pf.iter_batches(batch_size=256):
            for img, lab in zip(b.column('image').to_pylist(), b.column('label').to_pylist()):
                yield names[lab], img['bytes']
        print('done', f, flush=True)
def save(split, cls, k, data):
    d = f'{root}/{split}/{cls}'; os.makedirs(d, exist_ok=True)
    open(f'{d}/{k:04d}.jpg', 'wb').write(data)
by = defaultdict(list)
for c, b in rows(val): by[c].append(b)
rng = random.Random(101)
for c, lst in sorted(by.items()):
    rng.shuffle(lst)
    for k, b in enumerate(lst[:30]): save('eval', c, k, b)
    for k, b in enumerate(lst[30:40]): save('dev', c, k, b)
print('eval+dev written', flush=True)
cnt = defaultdict(int)
for c, b in rows(trn[:3]):
    if cnt[c] < 120: save('train', c, cnt[c], b); cnt[c] += 1
print('train written', min(cnt.values()), max(cnt.values()), flush=True)
open(f'{root}/READY', 'w').write('ok')
