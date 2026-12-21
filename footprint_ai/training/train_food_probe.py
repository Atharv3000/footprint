"""Train the photo classifier that sits on top of CLIP + SigLIP -> models/food_probe.npz

    python -m footprint_ai.training.embed_photos food101_train   (and food101_dev, food101_eval, oi_train, oi_eval)
    python -m footprint_ai.training.train_food_probe

One linear layer over the two models' embeddings, for the foods we have real photos of: Food-101's 101 dishes
~70 everyday foods from Open Images (apple, egg, bread, coffee...) and ingredients cut out of real plates in
FoodSeg103 (rice, chicken, steak, avocado, nuts, berries...) and ~180 more dishes from Food500Cap, plus "not food". It is trained on the
photo as taken, a loose crop round the food, and a deliberately bad copy (dark, soft, tilted, small), so it
learns an apple from an apple pie on the kind of photo a phone takes. Names without photos are still matched
by name (zero-shot); fusion weights for mixing the two are tuned here by holding whole foods out of training.
Writes training/food_probe_results.json.
"""
import collections
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
FE = ROOT / 'data_cache' / 'feats'
OUT = ROOT / 'footprint_ai' / 'models' / 'food_probe.npz'

# Open Images class -> the name in our food list (lower case). Broad classes map to the plain name.
OI_NAME = {'Apple': 'apple', 'Artichoke': 'artichoke', 'Bagel': 'bagel', 'Banana': 'banana', 'Beer': 'beer', 'Bell pepper': 'bell pepper', 'Bread': 'bread',
           'Broccoli': 'broccoli', 'Burrito': 'burrito', 'Cabbage': 'cabbage', 'Cake': 'slice of cake', 'Candy': 'candy', 'Cantaloupe': 'cantaloupe',
           'Carrot': 'carrots', 'Cheese': 'cheese', 'Cocktail': 'cocktail', 'Coconut': 'coconut', 'Coffee': 'coffee', 'Cookie': 'cookies',
           'Croissant': 'croissant', 'Cucumber': 'cucumber', 'Doughnut': 'donuts', 'Egg (Food)': 'eggs', 'French fries': 'french fries',
           'Garden Asparagus': 'asparagus', 'Grape': 'grapes', 'Grapefruit': 'grapefruit', 'Guacamole': 'guacamole', 'Hamburger': 'hamburger',
           'Hot dog': 'hot dog', 'Ice cream': 'ice cream', 'Juice': 'fruit juice', 'Lemon': 'lemon', 'Lobster': 'lobster', 'Mango': 'mango', 'Milk': 'milk',
           'Muffin': 'muffin', 'Mushroom': 'mushrooms', 'Orange': 'orange', 'Oyster': 'oysters', 'Pancake': 'pancakes', 'Pasta': 'pasta', 'Peach': 'peach',
           'Pear': 'pear', 'Pineapple': 'pineapple', 'Pizza': 'pizza', 'Pomegranate': 'pomegranate', 'Popcorn': 'popcorn', 'Potato': 'potato',
           'Pretzel': 'pretzels', 'Pumpkin': 'pumpkin', 'Radish': 'radishes', 'Salad': 'salad', 'Sandwich': 'sandwich', 'Shrimp': 'shrimp',
           'Squash (Plant)': 'butternut squash', 'Strawberry': 'strawberries', 'Submarine sandwich': 'sub sandwich', 'Sushi': 'sushi', 'Taco': 'tacos',
           'Tart': 'tart', 'Tea': 'tea', 'Tomato': 'tomato', 'Waffle': 'waffles', 'Watermelon': 'watermelon', 'Wine': 'red wine', 'Zucchini': 'zucchini',
           'Crab': 'crab', 'Common fig': 'figs', 'not food': 'not food'}


# FoodSeg103 ingredient -> the name in our food list. Ingredients with no honest match there are left out.
FS_NAME = {'candy': 'candy', 'egg tart': 'tart', 'french fries': 'french fries', 'chocolate': 'chocolate bar', 'biscuit': 'cookies', 'popcorn': 'popcorn', 'pudding': 'pudding',
           'ice cream': 'ice cream', 'cake': 'slice of cake', 'wine': 'red wine', 'milkshake': 'milkshake', 'coffee': 'coffee', 'juice': 'fruit juice', 'milk': 'milk', 'tea': 'tea',
           'almond': 'almonds', 'cashew': 'cashews', 'walnut': 'walnuts', 'peanut': 'peanuts', 'egg': 'eggs', 'apple': 'apple', 'date': 'dates', 'apricot': 'apricot',
           'avocado': 'avocado', 'banana': 'banana', 'strawberry': 'strawberries', 'cherry': 'cherries', 'blueberry': 'blueberries', 'raspberry': 'raspberries', 'mango': 'mango',
           'olives': 'olives', 'peach': 'peach', 'lemon': 'lemon', 'pear': 'pear', 'fig': 'figs', 'pineapple': 'pineapple', 'grape': 'grapes', 'kiwi': 'kiwi',
           'melon': 'honeydew melon', 'orange': 'orange', 'watermelon': 'watermelon', 'steak': 'steak', 'pork': 'pork chop', 'chicken duck': 'grilled chicken breast',
           'sausage': 'sausage', 'crab': 'crab', 'fish': 'fish fillet', 'shrimp': 'shrimp', 'bread': 'bread', 'corn': 'sweet corn', 'hamburg': 'hamburger', 'pizza': 'pizza',
           'hanamaki baozi': 'baozi', 'wonton dumplings': 'dumplings', 'pasta': 'pasta', 'noodles': 'chinese noodles', 'rice': 'white rice', 'tofu': 'tofu',
           'eggplant': 'eggplant', 'potato': 'potato', 'garlic': 'garlic', 'cauliflower': 'cauliflower', 'tomato': 'tomato', 'seaweed': 'seaweed salad', 'lettuce': 'lettuce',
           'pumpkin': 'pumpkin', 'cucumber': 'cucumber', 'carrot': 'carrots', 'asparagus': 'asparagus', 'broccoli': 'broccoli', 'celery stick': 'celery', 'snow peas': 'peas',
           'cabbage': 'cabbage', 'bean sprouts': 'soybean sprout', 'onion': 'onion', 'pepper': 'bell pepper', 'green beans': 'green beans', 'French beans': 'green beans',
           'king oyster mushroom': 'mushrooms', 'shiitake': 'mushrooms', 'enoki mushroom': 'mushrooms', 'oyster mushroom': 'mushrooms', 'white button mushroom': 'mushrooms',
           'salad': 'salad'}
DROP = '(left out)'


SKIP = ['cocktail', DROP]  # no honest nutrition for "a cocktail", so it is not in the food list


def load(name):
    z = np.load(FE / f'{name}.npz')
    return {k: z[k] for k in z.files}


def class_name(src: str, y: str, LM: dict) -> str:
    if src == 'food101':
        return LM.get('head:' + y, {}).get('label', y.replace('_', ' ')).lower()
    if src == 'fs':
        return FS_NAME.get(y.strip(), DROP)
    if src in ('f500', 'f500b'):  # embed_photos.food500 already gives our own label
        return y
    return OI_NAME[y]


def rows(names, LM):
    X, Y, V, SRC, I = [], [], [], [], []
    for n in names:
        d = load(n)
        src = n.split('_')[0]
        X.append(np.concatenate([d['C'], d['S']], 1))
        Y += [class_name(src, str(y), LM) for y in d['Y']]
        V += [str(v) for v in d['V']]
        SRC += [src] * len(d['Y'])
        I += [str(i) for i in d['I']]
    Y = np.array(Y)
    keep = ~np.isin(Y, SKIP)
    return np.concatenate(X).astype(np.float32)[keep], Y[keep], np.array(V)[keep], np.array(SRC)[keep], np.array(I)[keep]


def fit(X, y, k, epochs=40, lr=2e-3, wd=2e-4, seed=0, scale=20.0):
    """Softmax regression with Adam. X rows are two unit vectors side by side."""
    rng = np.random.default_rng(seed)
    n, d = X.shape
    W = np.zeros((k, d), np.float32); b = np.zeros(k, np.float32)
    mW = np.zeros_like(W); vW = np.zeros_like(W); mb = np.zeros_like(b); vb = np.zeros_like(b)
    t = 0
    for ep in range(epochs):
        order = rng.permutation(n)
        step = lr * (0.5 * (1 + np.cos(np.pi * ep / epochs)))
        for i in range(0, n, 256):
            idx = order[i:i + 256]
            xb = X[idx] * scale
            z = xb @ W.T + b
            z -= z.max(1, keepdims=True)
            p = np.exp(z); p /= p.sum(1, keepdims=True)
            p[np.arange(len(idx)), y[idx]] -= 1
            p *= 1 - 0.1  # label smoothing, cheaply: shrink the push
            gW = p.T @ xb / len(idx) + wd * W; gb = p.mean(0)
            t += 1
            for g, m, v, prm in ((gW, mW, vW, W), (gb, mb, vb, b)):
                m *= .9; m += .1 * g; v *= .999; v += .001 * g * g
                prm -= step * (m / (1 - .9 ** t)) / (np.sqrt(v / (1 - .999 ** t)) + 1e-8)
    return W * scale, b


def probs(W, b, X):
    z = X @ W.T + b
    z -= z.max(1, keepdims=True)
    p = np.exp(z)
    return p / p.sum(1, keepdims=True)


from footprint_ai.clip_food import plain_name as norm  # noqa: E402  ('Pancakes' and 'pancake' are the same food)


# For Open Images' broad classes any food of that family is a right answer ("greek salad" for Salad).
FAMILY = {'bread': ['bread', 'toast', 'baguette', 'roll', 'bun', 'loaf', 'naan', 'pita', 'focaccia', 'ciabatta', 'bagel'], 'slice of cake': ['cake', 'gateau', 'torte', 'tiramisu'],
          'cheese': ['cheese'], 'pasta': ['pasta', 'spaghetti', 'noodle', 'macaroni', 'lasagna', 'ravioli', 'penne', 'gnocchi', 'fettuccine', 'linguine', 'carbonara', 'bolognese'],
          'salad': ['salad', 'slaw'], 'sandwich': ['sandwich', 'panini', 'blt', 'sub', 'burger', 'toast'], 'candy': ['candy', 'gummy', 'chocolate', 'lollipop', 'jelly', 'fudge', 'toffee', 'caramel'],
          'cookies': ['cookie', 'biscuit', 'macaron'], 'fruit juice': ['juice', 'smoothie', 'lemonade'], 'tea': ['tea'], 'red wine': ['wine'], 'eggs': ['egg', 'omelet'],
          'coffee': ['coffee', 'latte', 'cappuccino', 'espresso'], 'cocktail': ['cocktail', 'margarita', 'mojito', 'martini', 'lemonade', 'juice'], 'beer': ['beer'],
          'ice cream': ['ice cream', 'gelato', 'sundae', 'frozen yogurt'], 'pizza': ['pizza'], 'hamburger': ['burger'], 'tacos': ['taco'], 'sushi': ['sushi', 'sashimi', 'nigiri', 'maki', 'onigiri', 'kimbap'],
          'muffin': ['muffin', 'cupcake', 'cup cake'], 'potato': ['potato'], 'shrimp': ['shrimp', 'prawn'], 'crab': ['crab'], 'lobster': ['lobster'], 'mushrooms': ['mushroom'],
          'tomato': ['tomato'], 'carrots': ['carrot'], 'grapes': ['grape'], 'strawberries': ['strawberr'], 'tart': ['tart', 'pie', 'quiche'], 'donuts': ['doughnut', 'donut'],
          'butternut squash': ['squash', 'pumpkin', 'zucchini'], 'pumpkin': ['pumpkin', 'squash'], 'sub sandwich': ['sub', 'sandwich', 'hoagie', 'roll'], 'hot dog': ['hot dog'],
          'grilled chicken breast': ['chicken', 'duck', 'turkey', 'poultry'], 'white rice': ['rice', 'risotto', 'pilaf', 'biryani'], 'steak': ['steak', 'beef', 'brisket', 'ribs'],
          'pork chop': ['pork', 'ham', 'bacon', 'ribs'], 'fish fillet': ['fish', 'salmon', 'cod', 'tuna', 'trout', 'tilapia'], 'chinese noodles': ['noodle', 'ramen', 'mein', 'udon', 'soba', 'pho', 'pad thai', 'spaghetti'],
          'sweet corn': ['corn'], 'chocolate bar': ['chocolate', 'brownie', 'truffle'], 'dumplings': ['dumpling', 'wonton', 'gyoza', 'jiaozi', 'bao', 'momo'], 'baozi': ['bao', 'bun', 'dumpling'],
          'peas': ['pea', 'edamame', 'bean'], 'green beans': ['bean'], 'sausage': ['sausage', 'hot dog', 'chorizo', 'bratwurst'], 'lettuce': ['lettuce', 'salad'], 'olives': ['olive'],
          'almonds': ['almond', 'nuts'], 'cashews': ['cashew', 'nuts'], 'walnuts': ['walnut', 'nuts'], 'peanuts': ['peanut', 'nuts'], 'honeydew melon': ['melon', 'cantaloupe'],
          'soybean sprout': ['sprout'], 'seaweed salad': ['seaweed', 'nori'], 'tofu': ['tofu'], 'onion': ['onion'], 'cherries': ['cherr'], 'blueberries': ['blueberr'], 'raspberries': ['raspberr'],
          'burrito': ['burrito', 'wrap'], 'waffles': ['waffle'], 'pancakes': ['pancake', 'crepe'], 'oysters': ['oyster'], 'french fries': ['fries'], 'milk': ['milk'], 'pretzels': ['pretzel']}


def right(pred: str, truth: str, family: bool) -> bool:
    if norm(pred) == norm(truth):
        return True
    return family and any(w in pred.lower() for w in FAMILY.get(truth, ()))


class Vocab:
    def __init__(self, LM):
        z = np.load(ROOT / 'footprint_ai' / 'models' / 'dish_text.npz')
        self.keys = [str(k) for k in z['keys']]
        self.labels = [LM[k]['label'].lower() for k in self.keys]
        self.norm = [norm(l) for l in self.labels]
        self.Tc, self.Ts = z['clip'].astype(np.float32), z['siglip'].astype(np.float32)
        self.common = np.array([k.startswith(('head:', 'x:')) for k in self.keys], np.float32)

    def probe_index(self, classes):
        at = {norm(c): i for i, c in enumerate(classes)}
        return np.array([at.get(n, -1) for n in self.norm])

    def fused(self, X, P, pidx, prior, pw, bonus):
        match = 100 * (X[:, :512] @ self.Tc.T + X[:, 512:] @ self.Ts.T)
        src = np.where(pidx >= 0, P[:, np.maximum(pidx, 0)], prior)
        return match + bonus * self.common + pw * np.log(src + 1e-4)


def score(V, Z, Y, S):
    top = [V.labels[i] for i in Z.argmax(1)]
    return np.array([right(p, t, s != 'food101') for p, t, s in zip(top, Y, S)]), top


TRAIN = ['food101_train', 'oi_train', 'fs_train', 'f500_train', 'f500b_train']
EVAL = ['food101_eval', 'oi_eval', 'fs_eval', 'f500_eval']
GRID = [(prior, pw, bonus) for prior in (.003, .01, .03, .1) for pw in (.5, 1, 2, 3) for bonus in (0, 3, 6)]


def tune(V, Xtr, Ytr, Xdv, Ydv, Sdv, folds=3):
    """Hold whole foods out of the classifier, so the weights also suit foods it has never seen photos of."""
    rng = np.random.default_rng(3)
    classes = sorted(set(Ytr) - {'not food'})
    perm = rng.permutation(len(classes))
    food = Ydv != 'not food'
    total = {g: [0.0, 0.0] for g in GRID}
    for f in range(folds):
        out = {classes[i] for i in perm[f::4]} if folds > 1 else set()  # a quarter of the foods
        keep = np.array([y not in out for y in Ytr])
        cl = sorted(set(Ytr[keep]))
        at = {c: i for i, c in enumerate(cl)}
        W, b = fit(Xtr[keep], np.array([at[c] for c in Ytr[keep]]), len(cl), epochs=25, seed=f)
        P = probs(W, b, Xdv)
        pidx = V.probe_index(cl)
        unseen = np.array([y in out for y in Ydv])
        for g in GRID:
            ok, _ = score(V, V.fused(Xdv, P, pidx, *g), Ydv, Sdv)
            total[g][0] += ok[food & ~unseen].mean() / folds
            total[g][1] += ok[food & unseen].mean() / folds
        print('fold', f, 'done', flush=True)
    ranked = sorted(GRID, key=lambda g: -(0.7 * total[g][0] + 0.3 * total[g][1]))
    return ranked, total


def main():
    global TRAIN, EVAL
    if '--without' in sys.argv:  # e.g. --without f500: the model without that source, measured on the same photos
        drop = tuple(x + '_' for x in sys.argv[sys.argv.index('--without') + 1].split(','))
        TRAIN = [t for t in TRAIN if not t.startswith(drop)]
    from footprint_ai import food_vision as fv
    LM = fv.label_map()
    V = Vocab(LM)
    Xtr, Ytr, Vtr, Str, ids = rows(TRAIN, LM)
    Xev, Yev, Vev, Sev, _ = rows(EVAL, LM)
    # tuning set: Food-101 dev photos, plus a fifth of the Open Images training photos kept out of training
    Xd, Yd, Vd, Sd, _ = rows(['food101_dev'], LM)
    held = np.array([(s == 'oi') and (zlib_hash(i) % 5 == 0) for i, s in zip(ids, Str)])
    Xdv = np.concatenate([Xd, Xtr[held]]); Ydv = np.concatenate([Yd, Ytr[held]]); Sdv = np.concatenate([Sd, Str[held]])
    missing = sorted({y for y in set(Ytr) if y != 'not food' and norm(y) not in set(V.norm)})
    print('classes with no name in the food list:', missing, flush=True)
    if '--no-tune' in sys.argv:  # with --fusion: skip the slow search and just measure that setting
        ranked, total = [], collections.defaultdict(lambda: [0.0, 0.0])
    else:
        ranked, total = tune(V, Xtr[~held], Ytr[~held], Xdv, Ydv, Sdv)
    # Only ~160 of the 1,400 names have photos, so foods never trained on matter as much as the trained ones:
    # --fusion picks a setting from the printed table by hand when the automatic pick leans too far one way.
    if '--fusion' in sys.argv:
        pick = tuple(float(x) for x in sys.argv[sys.argv.index('--fusion') + 1].split(','))
        ranked = [g for g in GRID if tuple(map(float, g)) == pick] + ranked
    for g in ranked[:6]:
        print('prior, weight, bonus', g, 'seen', round(total[g][0], 4), 'unseen', round(total[g][1], 4), flush=True)
    prior, pw, bonus = ranked[0]

    classes = sorted(set(Ytr))
    idx = {c: i for i, c in enumerate(classes)}
    W, b = fit(Xtr, np.array([idx[c] for c in Ytr]), len(classes))
    P = probs(W, b, Xev)
    pidx = V.probe_index(classes)
    res = {'classes': len(classes), 'training_rows': int(len(Ytr)), 'fusion': {'prior': prior, 'weight': pw, 'common_bonus': bonus},
           'tuning_seen_foods': round(total[ranked[0]][0], 4), 'tuning_foods_never_trained_on': round(total[ranked[0]][1], 4), 'eval': {}}
    nf = idx['not food']
    food = Yev != 'not food'
    ok_f, top_f = score(V, V.fused(Xev, P, pidx, prior, pw, bonus), Yev, Sev)
    ok_z, _ = score(V, V.fused(Xev, P, np.full_like(pidx, -1), 1.0, 0.0, bonus), Yev, Sev)
    ptop = np.array(classes)[P.argmax(1)]
    for src in ('food101', 'oi', 'fs', 'f500'):
        for v in sorted(set(Vev[Sev == src])):
            m = (Sev == src) & (Vev == v) & food
            res['eval'][f'{src}_{v}'] = {'photos': int(m.sum()), 'right': round(float(ok_f[m].mean()), 4), 'by_name_only': round(float(ok_z[m].mean()), 4),
                                         'classifier_alone': round(float(np.mean([right(p, t, src != 'food101') for p, t in zip(ptop[m], Yev[m])])), 4)}
    m = ~food
    res['eval']['not_food'] = {'photos': int(m.sum()), 'called_not_food_at_0.5': round(float((P[m, nf] > .5).mean()), 4),
                               'real_food_called_not_food_at_0.5': round(float((P[food, nf] > .5).mean()), 4)}
    print(json.dumps(res, indent=1), flush=True)
    if '--without' in sys.argv:
        return
    np.savez_compressed(OUT, W=W.astype(np.float16), b=b.astype(np.float32), classes=np.array(classes),
                        prior=np.float32(prior), weight=np.float32(pw), bonus=np.float32(bonus))
    (Path(__file__).parent / 'food_probe_results.json').write_text(json.dumps(res, indent=1))
    for src, v in (('oi', 'near'), ('oi', 'full'), ('food101', 'full'), ('fs', 'near')):
        m = (Sev == src) & (Vev == v) & food
        print(src, v, collections.Counter((t, p) for t, p, o in zip(Yev[m], np.array(top_f)[m], ok_f[m]) if not o).most_common(30), flush=True)


def zlib_hash(s) -> int:
    import zlib
    return zlib.crc32(str(s).encode())


if __name__ == '__main__':
    main()
