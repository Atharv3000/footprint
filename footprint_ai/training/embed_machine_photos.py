"""Embed labelled gym machine photos with the two shipped photo models -> data_cache/feats/gym.<k>.npz

    python -m footprint_ai.training.embed_machine_photos k/n      (every n-th photo starting at k; run n of them)
    python -m footprint_ai.training.embed_machine_photos join     (-> data_cache/feats/gym.npz)

Photos: data_cache/gym_machines/image_dataset.zip, the Hugging Face dataset suc1dalspinach/Gym_machines_Image_dataset
(MIT licence, ~95 web photos in each of 29 folders). Only the embeddings are kept; no photo is shipped.
Each row: C (CLIP), S (SigLIP), Y (the folder name), V (view), I (file name), T (1 = held out for testing).
Views: 'full' the photo as it is, and for half the training photos 'rough', a worse copy (dark, soft, tilted,
off-centre, small: embed_photos.rough), which is closer to a phone photo taken across a gym than a catalogue shot.
A part saves as it goes and carries on from its last save when started again.
"""
import io
import random
import sys
import zipfile
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from footprint_ai import clip_food  # noqa: E402
from footprint_ai.training.embed_photos import rough  # noqa: E402

ZIP = ROOT / 'data_cache' / 'gym_machines' / 'image_dataset.zip'
OUT = ROOT / 'data_cache' / 'feats'


def held_out(name: str) -> bool:
    """One photo in five is kept for testing, chosen by its file name so the choice never changes."""
    return zlib.crc32(name.encode()) % 5 == 0


def join():
    parts = sorted(p for p in OUT.glob('gym.[0-9]*.npz') if '.tmp' not in p.name)
    zs = [np.load(p) for p in parts]
    np.savez(OUT / 'gym.npz', **{k: np.concatenate([z[k] for z in zs]) for k in zs[0].files if k != 'N'})
    print('joined', len(parts), 'parts,', sum(len(z['Y']) for z in zs), 'rows', flush=True)


def main():
    if sys.argv[1] == 'join':
        return join()
    k, n_parts = (int(x) for x in sys.argv[1].split('/'))
    z = zipfile.ZipFile(ZIP)
    names = sorted(i.filename for i in z.infolist() if not i.is_dir() and i.filename.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')))
    mine = names[k::n_parts]
    final = OUT / f'gym.{k}.npz'
    OUT.mkdir(parents=True, exist_ok=True)
    C, S, Y, V, ids, T = [], [], [], [], [], []
    done = 0
    if final.exists():
        old = np.load(final)
        done = int(old['N'])
        C, S, Y, V, ids, T = list(old['C']), list(old['S']), old['Y'].tolist(), old['V'].tolist(), old['I'].tolist(), old['T'].tolist()
        print('part', k, 'resuming after', done, flush=True)

    def save(n_done):
        tmp = final.with_suffix('.tmp.npz')
        np.savez(tmp, C=np.array(C, np.float32), S=np.array(S, np.float32), Y=np.array(Y), V=np.array(V), I=np.array(ids), T=np.array(T, np.int8), N=np.int64(n_done))
        tmp.replace(final)

    E = clip_food.ensemble()
    rnd = random.Random(zlib.crc32(f'gym{k}'.encode()))
    for n, name in enumerate(mine):
        if n < done:
            continue
        try:
            img = ImageOps.exif_transpose(Image.open(io.BytesIO(z.read(name)))).convert('RGB')
        except Exception as exc:  # noqa: BLE001 - a broken download in the set is skipped, not fatal
            print('skipped', name, exc, flush=True)
            continue
        test = held_out(name)
        views = [('full', img)]
        if not test and zlib.crc32(name.encode()) % 2:
            views.append(('rough', rough(img, rnd)))
        for v, im in views:
            c, s = E.embed(im)
            C.append(c); S.append(s); Y.append(name.split('/')[-2]); V.append(v); ids.append(name); T.append(int(test))
        if n % 40 == 0:
            print('part', k, n, 'of', len(mine), flush=True)
            if n:
                save(n + 1)
    save(len(mine))
    print('part', k, 'wrote', len(Y), flush=True)


if __name__ == '__main__':
    main()
