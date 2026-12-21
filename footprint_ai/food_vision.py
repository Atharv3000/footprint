"""Food photo analysis: food/non-food gate, dish recognition, USDA nutrition.

Pipeline
1. Google AIY food classifier (2023 dishes) gives a softmax and a 1024-d embedding.
2. A logistic gate on the embedding decides food vs non-food (trained on
   Food-101 photos vs. people/gym frames/objects/scenes).
3. A trained 13-class head covers common dishes AIY lacks or confuses (steak,
   ribs, pizza, beet salad, ...). It may override AIY only when its prediction
   is confident AND the photo is close to that class's training photos
   (novelty check), so it does not steal dishes it never saw.
4. Each candidate dish maps to a USDA SR28 food or USDA-ingredient recipe with
   a typical serving; macros come from USDA values.
5. An optional text hint from the user ("2 eggs and toast") takes priority:
   it is parsed by the nutrition engine and the photo candidates stay as
   alternatives.
"""
from __future__ import annotations

import base64
import io
import json
import re
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image

from . import clip_food
from .food_model import labels, model
from .nutrition import db, dishes, estimate_meal

HERE = Path(__file__).parent
MAX_B64 = 12_000_000


class ImageError(ValueError):
    pass


def decode_image(b64: str) -> Image.Image:
    if not isinstance(b64, str) or not b64:
        raise ImageError('No image was sent.')
    if len(b64) > MAX_B64:
        raise ImageError('Image is too large; send a JPEG under ~8 MB.')
    if b64.startswith('data:'):
        b64 = b64.split(',', 1)[-1]
    try:
        raw = base64.b64decode(b64, validate=False)
        img = Image.open(io.BytesIO(raw))
        img.load()
    except Exception as exc:  # noqa: BLE001 - any decode failure is a bad image
        raise ImageError('Could not read the image.') from exc
    if img.width * img.height > 40_000_000 or min(img.size) < 64:
        raise ImageError('Unsupported image size.')
    return img


@lru_cache(maxsize=1)
def heads():
    z = np.load(HERE / 'models' / 'food_heads.npz')
    classes = [str(c) for c in z['head_classes']]
    return {
        'gate_w': z['gate_w'], 'gate_b': float(z['gate_b']),
        'head_w': z['head_w'], 'head_b': z['head_b'], 'classes': classes,
        'th_head': float(z['th_head']), 'th_aiy': float(z['th_aiy']), 'th_sim': float(z['th_sim']),
        'protos': {c: z[f'proto_{c}'].astype(np.float32) for c in classes},
        # AIY label index -> dish, for "AIY agrees with the head" (stored with the 101-dish head)
        'fam_of': {int(i): c for c in classes if f'family_{c}' in z.files for i in z[f'family_{c}']},
    }


@lru_cache(maxsize=1)
def label_map() -> dict:
    m = json.loads((HERE / 'data' / 'label_nutrition.json').read_text(encoding='utf8'))
    extra = HERE / 'data' / 'everyday_foods.json'
    if extra.exists():
        m.update(json.loads(extra.read_text(encoding='utf8')))
    return m


# Which AIY labels belong to the head's dish families (so agreement counts as support).
_FAMILY_WORDS = {'pizza': ('pizza', 'pepperoni'), 'steak': ('steak', 'roast beef', 'churrasco'), 'sushi': ('sushi', 'onigiri', 'kimbap'),
                 'apple_pie': ('apple pie',), 'baklava': ('baklava',), 'beef_tartare': ('tartare',), 'beignets': ('beignet',),
                 'bibimbap': ('bibimbap',), 'bread_pudding': ('bread pudding',), 'breakfast_burrito': ('burrito',)}


def _family_of(label: str) -> str | None:
    low = label.lower()
    for fam, words in _FAMILY_WORDS.items():
        if any(w in low for w in words):
            return fam
    return None


def _sigmoid(x: float) -> float:
    return float(1 / (1 + np.exp(-x)))


def _softmax(z: np.ndarray) -> np.ndarray:
    z = z - z.max()
    e = np.exp(z)
    return e / e.sum()


def _nutrition_for(entry: dict, multiplier: float = 1.0) -> dict:
    if entry.get('fixed'):  # everyday foods (data/everyday_foods.json) carry their numbers
        g = entry['servingG'] * multiplier
        fx = {k: round(v * multiplier, 1) for k, v in entry['fixed'].items()}
        fx['calories'] = round(fx['calories'])
        return {'grams': round(g), 'portion': entry['portion'], 'usdaId': entry.get('usdaId'), 'usdaDescription': entry.get('usda', entry['label']), **fx}
    fid = entry['usdaId']
    food = dishes().foods[fid] if fid.startswith('F') and dishes() is not None else db().foods[fid]  # 'F…' = USDA FNDDS dish
    grams = entry['servingG'] * multiplier
    return {'grams': round(grams), 'portion': entry['portion'], 'usdaId': food.id, 'usdaDescription': food.desc, **food.per(grams)}


def health_score(cal: float, protein: float, fiber: float, sugar: float, fat: float) -> int:
    """Simple, transparent heuristic (0-100): rewards protein and fiber per 100 kcal,
    penalises sugar and very high fat share. Not a medical rating."""
    if cal <= 0:
        return 50
    per = 100.0 / cal
    score = 60 + 6 * protein * per + 8 * fiber * per - 2.5 * sugar * per
    fat_share = fat * 9 / cal
    if fat_share > .45:
        score -= (fat_share - .45) * 60
    return int(max(5, min(98, round(score))))


def dietary_tags(n: dict) -> list[str]:
    tags = []
    cal = max(n['calories'], 1)
    if n['proteinG'] * 4 / cal >= .25:
        tags.append('High protein')
    if n.get('fiberG', 0) >= 5:
        tags.append('High fiber')
    if n['carbsG'] * 4 / cal <= .1:
        tags.append('Low carb')
    if n.get('sugarG', 0) * 4 / cal >= .3:
        tags.append('High sugar')
    if n['fatG'] * 9 / cal >= .5:
        tags.append('High fat')
    return tags or ['Balanced']


PORTIONS = [{'label': 'Small', 'sublabel': '~0.7× typical serving', 'multiplier': .7},
            {'label': 'Regular', 'sublabel': 'Typical USDA serving', 'multiplier': 1.0},
            {'label': 'Large', 'sublabel': '~1.4× typical serving', 'multiplier': 1.4},
            {'label': 'Extra large', 'sublabel': '~1.8× typical serving', 'multiplier': 1.8}]


def classify(img: Image.Image) -> dict:
    """Vision-only result: food probability and ranked dish candidates (with nutrition)."""
    emb, prob = model().run_tta(img)
    v = classify_vec(emb, prob)
    if clip_food.ensemble_available() or clip_food.available():
        try:
            v = _with_ensemble(v, emb, prob, img) if clip_food.ensemble_available() else _with_clip(v, emb, prob, img)
        except Exception as e:  # never lose the photo because the extra model failed
            v['clip_error'] = str(e)[:200]
    return v


# Fusion weights (see training/eval_food_fusion.py): score = 100*cos(photo, dish name)   [CLIP]
#   + CLIP_HEAD_BONUS for the 101 dishes the trained head knows   + CLIP_SOURCE_WEIGHT * log(p from the trained models)
CLIP_HEAD_BONUS = 1.0
CLIP_SOURCE_WEIGHT = 1.0


@lru_cache(maxsize=1)
def _clip_vocab() -> dict:
    keys = clip_food.clip().keys
    H = heads()
    return {'keys': keys, 'is_head': np.array([k.startswith('head:') for k in keys]),
            'head_idx': np.array([H['classes'].index(k[5:]) if k.startswith('head:') and k[5:] in H['classes'] else 0 for k in keys]),
            'aiy_idx': np.array([int(k) if k.isdigit() else 0 for k in keys])}


def fuse_scores(clip_emb: np.ndarray, emb: np.ndarray, prob: np.ndarray) -> np.ndarray:
    """One score per dish in the CLIP vocabulary: CLIP name match + what the trained models (head, AIY) think."""
    V, H, C = _clip_vocab(), heads(), clip_food.clip()
    x = emb / (np.linalg.norm(emb) + 1e-9)
    hp = _softmax(H['head_w'] @ x + H['head_b'])
    src = np.where(V['is_head'], hp[V['head_idx']], np.asarray(prob, np.float32)[V['aiy_idx']])
    return clip_food.LOGIT_SCALE * (C.text @ clip_emb) + CLIP_HEAD_BONUS * V['is_head'] + CLIP_SOURCE_WEIGHT * np.log(src + 1e-4)


def _with_clip(v: dict, emb: np.ndarray, prob: np.ndarray, img: Image.Image) -> dict:
    """Re-rank the dish candidates with CLIP (open vocabulary) fused with the trained models."""
    s = fuse_scores(clip_food.clip().embed(img), emb, prob)
    p = _softmax(s)
    keys, LM = _clip_vocab()['keys'], label_map()
    cands, seen = [], set()
    for i in np.argsort(-p)[:12]:
        key = keys[int(i)]
        entry = LM.get(key)
        title = entry.get('label') if entry else None
        if not title or title.lower() in seen:
            continue
        seen.add(title.lower())
        cands.append({'key': key, 'title': title, 'confidence': round(float(p[i]), 3), 'source': 'clip-b16+trained', 'entry': entry})
        if len(cands) >= 5:
            break
    if not cands:
        return v
    return {**v, 'candidates': cands, 'clip': True}


# Two-model fusion (training/eval_food_ensemble.py). Per name:
#   CLIP name match + SigLIP name match
#   + COMMON_BONUS for names people actually log (the 101 trained dishes and the everyday foods),
#     so "persimmon pudding" needs a much better match than "chocolate cake" to win
#   + SOURCE_WEIGHT * log(what the trained models think): the dish head for its 101 dishes, AIY for its own
#     labels, and a flat EVERYDAY_PRIOR for everyday foods, which neither trained model knows
COMMON_BONUS = 6.0
SOURCE_WEIGHT = 1.0
EVERYDAY_PRIOR = 0.05
ENSEMBLE_TEMPERATURE = 2.0  # two scores are added, so halve them before the softmax to keep confidences honest
# "Is it food at all": the old gate only ever saw restaurant dishes, so fruit, drinks and snacks could be
# turned away. A photo that matches a non-food name clearly better than any food name is not food; one that
# matches a food name clearly better is food, whatever the old gate says.
SCENE_MARGIN = 2.0
# how sure the photo-trained classifier must be that this is food before a non-food name match is ignored
PROBE_DOUBT = 0.1


@lru_cache(maxsize=1)
def _ens_vocab() -> dict:
    keys = clip_food.ensemble().keys
    H = heads()
    is_head = np.array([k.startswith('head:') and k[5:] in H['classes'] for k in keys])
    is_x = np.array([k.startswith('x:') for k in keys])
    LM, P = label_map(), clip_food.probe()
    at = {clip_food.plain_name(c): i for i, c in enumerate(P['classes'])} if P else {}
    return {'keys': keys, 'is_head': is_head, 'is_x': is_x, 'common': (is_head | is_x).astype(np.float32),
            'head_idx': np.array([H['classes'].index(k[5:]) if h else 0 for k, h in zip(keys, is_head)]),
            'aiy_idx': np.array([int(k) if k.isdigit() else 0 for k in keys]),
            'probe_idx': np.array([at.get(clip_food.plain_name(LM.get(k, {}).get('label', '')), -1) for k in keys])}


def probe_scores(match: np.ndarray, pp: np.ndarray) -> np.ndarray:
    """Name match + what the photo-trained classifier thinks. Foods it has photos of are judged by it; every
    other name gets the same flat prior, so no group of dishes starts ahead (an apple is not an apple pie)."""
    V, P = _ens_vocab(), clip_food.probe()
    src = np.where(V['probe_idx'] >= 0, pp[np.maximum(V['probe_idx'], 0)], P['prior'])
    return match + P['bonus'] * V['common'] + P['weight'] * np.log(src + 1e-4)


def ensemble_scores(match: np.ndarray, emb: np.ndarray, prob: np.ndarray) -> np.ndarray:
    V, H = _ens_vocab(), heads()
    x = emb / (np.linalg.norm(emb) + 1e-9)
    hp = _softmax(H['head_w'] @ x + H['head_b'])
    src = np.where(V['is_head'], hp[V['head_idx']], np.where(V['is_x'], EVERYDAY_PRIOR, np.asarray(prob, np.float32)[V['aiy_idx']]))
    return match + COMMON_BONUS * V['common'] + SOURCE_WEIGHT * np.log(src + 1e-4)


def _with_ensemble(v: dict, emb: np.ndarray, prob: np.ndarray, img: Image.Image) -> dict:
    """Re-rank with CLIP + SigLIP over dishes and everyday foods, and say what kind of photo this is."""
    E = clip_food.ensemble()
    ce, se = E.embed(img)
    match = E.match(ce, se)
    pp = clip_food.probe_probs(ce, se) if clip_food.probe() else None
    p = _softmax((probe_scores(match, pp) if pp is not None else ensemble_scores(match, emb, prob)) / ENSEMBLE_TEMPERATURE)
    keys, LM = _ens_vocab()['keys'], label_map()
    source = 'photo-trained+clip+siglip' if pp is not None else 'clip+siglip+trained'
    cands, seen = [], set()
    for i in np.argsort(-p)[:12]:
        key = keys[int(i)]
        entry = LM.get(key)
        title = entry.get('label') if entry else None
        if not title or title.lower() in seen:
            continue
        seen.add(title.lower())
        cands.append({'key': key, 'title': title, 'confidence': round(float(p[i]), 3), 'source': source, 'entry': entry})
        if len(cands) >= 5:
            break
    if not cands:
        return v
    out = {**v, 'candidates': cands, 'clip': True}
    if pp is not None:  # the classifier has seen real photos of things that are not food, and of plain foods
        nf = float(pp[clip_food.probe()['not_food']])
        out['p_food'] = round(1 - nf, 3)
        out['probe_not_food'] = round(nf, 3)
    scenes = E.scenes(ce, se)
    if scenes:
        food = float(match.max())
        kind = max(scenes, key=scenes.get)
        lead = scenes[kind] - food  # > 0: the photo looks more like `kind` than like any food
        out['scene'] = {'kind': kind if lead > 0 else 'food', 'lead': round(lead, 2), 'scores': {k: round(s - food, 2) for k, s in scenes.items()}}
        not_food = max(scenes[k] for k in scenes if k != 'package') - food
        # A receipt, label or document overrules the classifier. "Some other thing" (a dog, a car) only does when
        # the classifier itself has some doubt: on dark, blurry photos of real food the name match alone called
        # 7% of plate photos "not food", the classifier under 1% (held-out photos, 2026-12-15).
        paper = max((scenes[k] for k in scenes if k not in ('package', 'other')), default=-1e9) - food
        doubt = pp is None or out.get('probe_not_food', 1) > PROBE_DOUBT
        if paper > SCENE_MARGIN or (not_food > SCENE_MARGIN and doubt):
            out['p_food'] = min(out['p_food'], .2)
        elif not_food < -SCENE_MARGIN and pp is None:
            out['p_food'] = max(out['p_food'], .7)
    return out


def classify_vec(emb: np.ndarray, prob: np.ndarray) -> dict:
    """classify() for an AIY embedding + softmax already computed (whole photo or one region of it)."""
    x = emb / (np.linalg.norm(emb) + 1e-9)
    H = heads()
    p_food = _sigmoid(float(x @ H['gate_w'] + H['gate_b']))
    hp = _softmax(H['head_w'] @ x + H['head_b'])
    hj = int(hp.argmax())
    head_cls, head_p = H['classes'][hj], float(hp[hj])
    sims = H['protos'][head_cls] @ x
    head_sim = float(np.sort(sims)[-5:].mean())
    L, LM = labels(), label_map()
    order = np.argsort(-prob)
    a_top = int(order[0]) if order[0] != 0 else int(order[1])
    a_p = float(prob[a_top])
    a_fam = H['fam_of'].get(a_top) if H['fam_of'] else _family_of(L[a_top])
    use_head = (head_p >= H['th_head'] and head_sim >= H['th_sim'] and a_p < H['th_aiy']) or a_fam == head_cls
    cands: list[dict] = []
    seen: set[str] = set()

    def add(key: str, title: str, conf: float, source: str):
        entry = LM.get(key)
        if not entry or title.lower() in seen:
            return
        seen.add(title.lower())
        cands.append({'key': key, 'title': title, 'confidence': round(conf, 3), 'source': source, 'entry': entry})

    head_title = LM.get('head:' + head_cls, {}).get('label', head_cls.replace('_', ' ').title())
    if use_head:
        add('head:' + head_cls, head_title, max(head_p, a_p if a_fam == head_cls else 0), 'trained-head')
    for i in order[:12]:
        if i == 0:
            continue
        add(str(int(i)), L[i], float(prob[i]), 'aiy-food-v1')
        if len(cands) >= 5:
            break
    if not use_head and head_p >= .6 and head_sim >= H['th_sim'] - .05:
        add('head:' + head_cls, head_title, head_p * .5, 'trained-head (alternative)')
    return {'p_food': p_food, 'candidates': cands[:5], 'background_p': float(prob[0]),
            'aiy_top': L[a_top], 'aiy_top_p': a_p, 'head': {'class': head_cls, 'p': head_p, 'sim': head_sim, 'used': use_head}}


def analyze_food(image_b64: str, hint: str = '', img: Image.Image | None = None, v: dict | None = None) -> dict:
    """Response `data` for the app's analyze_food WebSocket message. `img`/`v`: already decoded/classified."""
    img = img or decode_image(image_b64)
    v = v or classify(img)
    hint = (hint or '').strip()
    if v['p_food'] < .5 and not hint:
        return {'isFood': False, 'confidence': round((1 - v['p_food']) * 100, 1), 'detectedSubject': 'Not food',
                'error': 'This does not look like food. Point the camera at the meal, filling most of the frame.',
                'debug': {'foodProbability': round(v['p_food'], 3)}}
    cands = []
    for c in v['candidates']:
        n = _nutrition_for(c['entry'])
        cands.append({'id': c['key'], 'title': c['title'], 'confidence': c['confidence'], 'calories': n['calories'],
                      'proteinG': n['proteinG'], 'carbsG': n['carbsG'], 'fatG': n['fatG'], 'portion': n['portion'],
                      'grams': n['grams'], 'usdaDescription': n['usdaDescription'], 'source': c['source'],
                      'tags': dietary_tags(n), '_n': n})
    if hint:
        meal = estimate_meal(hint)
        if meal['items'] and any(i['matched'] for i in meal['items']):
            t = meal['totals']
            fiber = sum(i.get('fiberG', 0) for i in meal['items'] if i['matched'])
            sugar = sum(i.get('sugarG', 0) for i in meal['items'] if i['matched'])
            return {'isFood': True, 'dishTitle': hint[:1].upper() + hint[1:], 'confidence': meal['confidence'],
                    'portion': ', '.join(i['portion'] for i in meal['items'] if i['matched']),
                    'totalCalories': t['calories'], 'totalProteinG': t['proteinG'], 'totalCarbsG': t['carbsG'], 'totalFatG': t['fatG'],
                    'candidates': [{k: c[k] for k in c if k != '_n'} for c in cands], 'portionVariants': PORTIONS,
                    'healthScore': health_score(t['calories'], t['proteinG'], fiber, sugar, t['fatG']),
                    'dietaryTags': dietary_tags({**t, 'fiberG': fiber, 'sugarG': sugar}) + ['From your description'],
                    'scannedIngredients': [{'name': i['name'], 'portion': i['portion'], 'calories': i['calories'], 'proteinG': i['proteinG'],
                                            'carbsG': i['carbsG'], 'fatG': i['fatG'], 'confidence': i['confidence']} for i in meal['items'] if i['matched']],
                    'isLabel': True, 'source': 'text-hint+usda'}
    if not cands:
        return {'isFood': False, 'confidence': 0, 'detectedSubject': 'Unrecognized dish',
                'error': 'Could not identify this dish. Describe it in words instead (e.g. "chicken curry with rice").'}
    top = cands[0]
    n = top['_n']
    conf = top['confidence']
    if conf < .25:
        tip = 'Low confidence: check the suggestions or describe the meal in words.'
    else:
        tip = f'Estimated with USDA values for a typical serving ({n["portion"]}). Adjust the portion if yours is bigger or smaller.'
    return {'isFood': True, 'dishTitle': top['title'], 'confidence': conf, 'portion': f"{n['portion']} (~{n['grams']} g)",
            'totalCalories': n['calories'], 'totalProteinG': n['proteinG'], 'totalCarbsG': n['carbsG'], 'totalFatG': n['fatG'],
            'candidates': [{k: c[k] for k in c if k != '_n'} for c in cands], 'portionVariants': PORTIONS,
            'servingsPerContainer': 1.0, 'healthScore': health_score(n['calories'], n['proteinG'], n['fiberG'], n['sugarG'], n['fatG']),
            'dietaryTags': dietary_tags(n), 'tips': tip, 'usdaDescription': n['usdaDescription'], 'source': top['source']}


PACK_WORDS = re.compile(r'\b(bag|bags|pack|packs|packet|packets|package|box|boxes|can|cans|bottle|bottles|tub|pouch|carton|sleeve)\b', re.I)


def _with_brands(text: str, meal: dict) -> dict:
    """Use branded products for the parts of the text that name a brand ("a bag of doritos", "2 oreos").

    Works per comma-separated part so a brand name that contains "and" ("KIND dark chocolate nuts and
    sea salt") stays one product. Text without a brand keeps the USDA answer unchanged.
    """
    from . import products
    from .nutrition import estimate_meal, parse_item, plan_items
    if not products.available():
        return meal
    segs = [s.strip(' .') for s in re.split(r'[,;\n]', text) if s.strip(' .')]
    def find(p):
        return products.branded(re.sub(PACK_WORDS, ' ', p.food_phrase), pieces=p.unit is None and p.counted)

    hits = []
    for seg in segs:
        p = parse_item(seg)
        hits.append((p, find(p)))
    if not any(h for _, h in hits) and not any(find(parse_item(part)) for seg in segs for part in plan_items(seg)):
        return meal
    def product_item(text_part, p, hit):
        score, prod = hit
        unit = 'packet' if PACK_WORDS.search(text_part) and p.unit not in ('g', 'oz', 'ml') else p.unit
        grams, label = products.grams_for(prod, p.quantity, unit)
        return {**prod.as_item(grams, confidence=score * .95, how='brand name'), 'portion': label}

    items = []
    for seg, (p, hit) in zip(segs, hits):
        if hit:
            items.append(product_item(seg, p, hit))
            continue
        for part in plan_items(seg):  # "toast and a bag of lays": check each food in the part
            pp = parse_item(part)
            h = find(pp)
            items.extend([product_item(part, pp, h)] if h else estimate_meal(part)['items'])
    matched = [i for i in items if i['matched']]
    tot = {k: round(sum(i[k] for i in matched), 1) for k in ('calories', 'proteinG', 'carbsG', 'fatG')}
    tot['calories'] = round(tot['calories'])
    return {'items': items, 'totals': tot, 'confidence': round(sum(i['confidence'] for i in items) / len(items), 2),
            'unmatched': [i['name'] for i in items if not i['matched']]}


def describe_food(text: str) -> dict:
    """Response `data` for the app's describe_food message."""
    text = (text or '').strip()[:500]
    meal = estimate_meal(text) if text else {'items': [], 'totals': {}, 'confidence': 0, 'unmatched': []}
    if text:
        meal = _with_brands(text, meal)
    items = [{'id': f'desc_{k}', 'name': i['name'], 'portion': i['portion'], 'calories': i['calories'], 'proteinG': i['proteinG'],
              'carbsG': i['carbsG'], 'fatG': i['fatG'], 'confidence': i['confidence'], 'usdaDescription': i.get('usdaDescription')}
             for k, i in enumerate(meal['items']) if i['matched']]
    t = meal.get('totals') or {'calories': 0, 'proteinG': 0, 'carbsG': 0, 'fatG': 0}
    fiber = sum(i.get('fiberG', 0) for i in meal['items'] if i['matched'])
    sugar = sum(i.get('sugarG', 0) for i in meal['items'] if i['matched'])
    tips = f'USDA-based estimate for {len(items)} item(s).'
    if meal.get('unmatched'):
        tips += ' Not recognised: ' + ', '.join(meal['unmatched'][:5]) + '.'
    return {'dishTitle': text[:1].upper() + text[1:] if text else 'Meal', 'confidence': meal['confidence'], 'items': items,
            'totalCalories': round(t.get('calories', 0)), 'totalProteinG': t.get('proteinG', 0), 'totalCarbsG': t.get('carbsG', 0),
            'totalFatG': t.get('fatG', 0), 'healthScore': health_score(t.get('calories', 0), t.get('proteinG', 0), fiber, sugar, t.get('fatG', 0)),
            'dietaryTags': dietary_tags({'calories': t.get('calories', 0), 'proteinG': t.get('proteinG', 0), 'carbsG': t.get('carbsG', 0),
                                         'fatG': t.get('fatG', 0), 'fiberG': fiber, 'sugarG': sugar}),
            'tips': tips, 'unmatched': meal.get('unmatched', [])}
