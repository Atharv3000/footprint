"""Photo and text scans built on the food models, returned in the app's result shape.

- analyze_food_photo: barcode -> product; several foods -> one item each; packaged snack -> product
  from the text on the pack; otherwise the single-dish answer from food_vision.
- scan_label: barcode, nutrition-facts panel, or product name on the pack.
- read_receipt_photo: purchased food items from a receipt.
- read_recipe_input: recipe photo or text -> nutrition per serving.
"""
from __future__ import annotations

import logging
import re

from PIL import Image, ImageOps

from . import products
from .barcode import read_barcodes
from .food_vision import PORTIONS, _nutrition_for, analyze_food, decode_image, dietary_tags, health_score

log = logging.getLogger('footprint_ai')
MACROS = ('calories', 'proteinG', 'carbsG', 'fatG')


def _sum(items: list[dict], k: str) -> float:
    return round(sum(i.get(k, 0) or 0 for i in items), 1)


def _totals(items: list[dict]) -> dict:
    t = {k: _sum(items, k) for k in (*MACROS, 'fiberG', 'sugarG')}
    t['calories'] = round(t['calories'])
    return t


def _result(title: str, items: list[dict], confidence: float, tips: str, source: str, **extra) -> dict:
    """The analyze_food result shape the app already reads, plus `items` (one entry per food)."""
    t = _totals(items)
    return {'isFood': True, 'dishTitle': title, 'confidence': round(confidence, 3),
            'portion': ', '.join(i['portion'] for i in items)[:120],
            'totalCalories': t['calories'], 'totalProteinG': t['proteinG'], 'totalCarbsG': t['carbsG'], 'totalFatG': t['fatG'],
            'items': [{k: v for k, v in i.items() if not k.startswith('_')} for i in items], 'candidates': [],
            'portionVariants': PORTIONS, 'servingsPerContainer': extra.pop('servingsPerContainer', 1.0),
            'healthScore': health_score(t['calories'], t['proteinG'], t['fiberG'], t['sugarG'], t['fatG']),
            'dietaryTags': dietary_tags(t), 'tips': tips, 'source': source, **extra}


def _product_result(p: products.Product, how: str, confidence: float) -> dict:
    it = p.as_item(confidence=confidence, how=how)
    servings = None
    try:
        import re
        q = re.match(r'\s*(\d+(?:[.,]\d+)?)\s*(g|ml)\b', p.quantity or '', re.I)
        if q and p.serving_g:
            servings = round(float(q[1].replace(',', '.')) / p.serving_g, 1)
    except ValueError:
        servings = None
    tip = f"Label values from Open Food Facts for one serving ({it['portion']})."
    if servings and servings > 1:
        tip += f' The pack holds about {servings:g} servings; change the amount if you ate more.'
    return _result(p.title, [{**it, 'id': f'prod_{p.code}'}], confidence, tip, f'open-food-facts ({how})',
                   barcode=p.code, brand=p.brand, packageSize=p.quantity or None, isProduct=True,
                   servingsPerContainer=servings or 1.0)


def _ocr_lines(img: Image.Image, bend: bool = False) -> list[str]:
    from . import ocr
    return [ocr.row_text(r) for r in ocr.rows(ocr.read(img), bend=bend)]


def product_from_text(lines: list[str], min_score: float = .78) -> tuple[float, products.Product] | None:
    text = ' '.join(lines)
    hits = products.search(text, 1, min_score=min_score, mode='pack') if len(products.words(text)) >= 2 else []
    return hits[0] if hits else None


def _food_item(it: dict, k: int, prefix: str = 'item') -> dict:
    c = it['candidate']
    n = _nutrition_for(c['entry'])
    return {'id': f'{prefix}_{k}', 'name': c['title'], 'portion': f"{n['portion']} (~{n['grams']} g)", 'grams': n['grams'],
            'calories': n['calories'], 'proteinG': n['proteinG'], 'carbsG': n['carbsG'], 'fatG': n['fatG'],
            'fiberG': n['fiberG'], 'sugarG': n['sugarG'], 'confidence': round(min(c['confidence'], it['p']), 3),
            'box': it['box'], 'usdaDescription': n['usdaDescription']}


def _multi_items(img: Image.Image) -> tuple[dict | None, list[dict]]:
    """(multi-item result or None, 'also spotted' suggestions).

    The region finder proposes separate foods using the small model; each proposal is then named again from its
    own crop by the full photo models, and dropped if they are unsure or it is not food. One dish seen in
    several regions is one item, so a single plate is not split into look-alikes.
    """
    from .food_vision import classify
    from .multi_food import detect
    det = detect(img)
    if det['full']['p_food'] < .5:  # trained on food scenes only: not food overall -> no items, let the gate answer
        return None, []
    small = ImageOps.exif_transpose(img).convert('RGB').resize(det['size'], Image.BILINEAR)

    def confirm(it: dict) -> dict | None:
        v = classify(small.crop(tuple(it['box'])))
        if v['p_food'] < .5 or not v['candidates'] or v['candidates'][0]['confidence'] < .4:
            return None
        return {**it, 'candidate': v['candidates'][0]}

    found, seen = [], set()
    for it in det['items']:
        c = confirm(it)
        if c and c['candidate']['title'].lower() not in seen:
            seen.add(c['candidate']['title'].lower())
            found.append(c)
    suggestions = [_food_item(it, k, 'also') for k, it in enumerate(det['suggestions'])]
    if len(found) < 2:
        return None, []
    items = [_food_item(it, k) for k, it in enumerate(found)]
    have = {i['name'].lower() for i in items}
    suggestions = [x for x in suggestions if x['name'].lower() not in have]
    title = ' + '.join(i['name'] for i in items[:3]) + (f' + {len(items) - 3} more' if len(items) > 3 else '')
    conf = sum(i['confidence'] for i in items) / len(items)
    return _result(title, items, conf, f'Found {len(items)} separate foods. Each uses a typical USDA serving; '
                   'remove any that are wrong and adjust portions.', 'multi-item', isMultiItem=True, imageSize=list(det['size']),
                   alsoSpotted=suggestions), suggestions


LABEL_WORDS = re.compile(r'nutrition facts|nutrition information|serving size|servings per|calories|kcal|energy|total fat|saturated|trans fat|'
                         r'carbohydrate|protein|sodium|sugars?|fib(?:er|re)|daily value|per 100 ?(?:g|ml)|cholesterol|of which', re.I)
RECEIPT_WORDS = re.compile(r'\b(sub ?total|total|tax|vat|cash|change|visa|mastercard|debit|credit|card|receipt|invoice|thank you|qty|cashier|'
                           r'balance|tender|amount due|items? sold)\b', re.I)
PRICE = re.compile(r'(?<![\d.,])(?:\d{1,4}[.,]\d{2}|\d{1,3}[.,]\d{3})(?!\d)')  # 4.99 or 25,000
MULTI_BELOW = .6  # only look for several foods when the whole-photo answer is not already confident


def text_kind(lines: list[str]) -> str | None:
    """'label', 'receipt' or None, from the words read off a photo."""
    text = '\n'.join(lines)
    label = {m.group(0).lower() for m in LABEL_WORDS.finditer(text)}
    priced = sum(1 for ln in lines if PRICE.search(ln))
    words = {m.group(0).lower() for m in RECEIPT_WORDS.finditer(text)}
    if len(label) >= 4 and not (priced >= 5 and words):
        return 'label'
    if priced >= 3 and words:
        return 'receipt'
    return None


def _document(image_b64: str, img: Image.Image, v: dict) -> tuple[dict | None, list[str] | None]:
    """A receipt or nutrition label photographed in place of a meal -> (its result, the text lines read).

    The photo models say whether the picture looks like a document at all; only then is the text read, so
    ordinary meal photos do not pay for it.
    """
    scores = (v.get('scene') or {}).get('scores') or {}
    looks = max(scores.get('receipt', -99), scores.get('label', -99), scores.get('document', -99))
    if not (looks > -2.5 or (v['p_food'] < .5 and not scores)):
        return None, None
    try:
        lines = _ocr_lines(img)
    except Exception:  # noqa: BLE001 - no text reader: carry on as a food photo
        log.exception('text reading failed')
        return None, None
    kind = text_kind(lines)
    scene = v.get('scene') or {}
    if not kind and scene.get('kind') in ('receipt', 'label') and scene.get('lead', 0) > 4:
        kind = scene['kind']  # unmistakably one by sight, even if its words are not ones we look for
    try:
        if kind == 'label':
            return {**scan_label(image_b64), 'detected': 'label'}, lines
        if kind == 'receipt':
            return {**read_receipt_photo(image_b64), 'detected': 'receipt'}, lines
    except ValueError as e:
        if scene.get('kind') == kind and scene.get('lead', 0) > 4:  # say what it is, not "this is not food"
            what = 'Receipt' if kind == 'receipt' else 'Nutrition label'
            return {'isFood': False, 'detected': kind, 'detectedSubject': what, 'confidence': 90.0, 'error': str(e)}, lines
    return None, lines


def analyze_food_photo(image_b64: str, hint: str = '') -> dict:
    """Any photo from the food camera: a barcode, a receipt, a nutrition label, a packaged product, or a meal."""
    from .food_vision import classify
    img = decode_image(image_b64)
    hinted = bool((hint or '').strip())
    if not hinted:
        for code in read_barcodes(img):
            p = products.by_barcode(code)
            if p:
                return _product_result(p, 'barcode', .97)
    v = classify(img)
    lines: list[str] | None = None
    if not hinted:
        doc, lines = _document(image_b64, img, v)
        if doc:
            return doc
    single = analyze_food(image_b64, hint, img=img, v=v)
    also: list[dict] = []
    if not hinted and single.get('isFood') and single.get('confidence', 0) < MULTI_BELOW:
        try:
            multi, also = _multi_items(img)
            if multi:
                return multi
        except Exception:  # noqa: BLE001 - multi-item is an extra; fall back to the single-dish answer
            log.exception('multi-item detection failed')
    if single.get('isFood') and also:
        top = single.get('dishTitle', '').lower()
        seen = {top}
        single['alsoSpotted'] = [a for a in also if not (a['name'].lower() in seen or seen.add(a['name'].lower()))]
    weak = not single.get('isFood') or single.get('confidence', 0) < .35
    packaged = (v.get('scene') or {}).get('kind') == 'package'
    if (weak or packaged) and not hinted and products.available():
        try:
            lines = lines if lines is not None else _ocr_lines(img)
            hit = product_from_text(lines, min_score=.78 if weak else .86)
            if hit:
                return _product_result(hit[1], 'text on the pack', hit[0] * .9)
        except Exception:  # noqa: BLE001 - OCR is optional
            log.exception('pack text lookup failed')
    if single.get('isFood') and 'items' not in single:
        single['items'] = [{'id': 'item_0', 'name': single['dishTitle'], 'portion': single.get('portion', ''),
                            'calories': single['totalCalories'], 'proteinG': single['totalProteinG'],
                            'carbsG': single['totalCarbsG'], 'fatG': single['totalFatG'], 'confidence': single['confidence']}]
    return single


def scan_any(image_b64: str, asked: str) -> dict:
    """The person picked "label" or "receipt" but the photo may be something else: read it as asked, and if
    that finds nothing, work out what it is."""
    try:
        return scan_label(image_b64) if asked == 'label' else read_receipt_photo(image_b64)
    except ValueError as first:
        try:
            other = analyze_food_photo(image_b64)
        except Exception:  # noqa: BLE001
            raise first from None
        if other.get('isFood'):
            return other
        raise first from None


def scan_label(image_b64: str = '', barcode: str = '') -> dict:
    """Barcode, nutrition label or pack text -> one product's nutrition per serving.

    `barcode` is a code the phone's camera already read (expo-camera); then no photo is needed.
    """
    from .label import read_label_text
    if barcode:
        p = products.by_barcode(barcode)
        if p:
            return _product_result(p, 'barcode', .97)
        if not image_b64:
            raise ValueError(f'Barcode {barcode} is not in the product database yet. Take a photo of the nutrition label instead.')
    img = decode_image(image_b64)
    for code in read_barcodes(img):
        p = products.by_barcode(code)
        if p:
            return _product_result(p, 'barcode', .97)
    lines = _ocr_lines(img, bend=True)  # label tables on angled or curved packs
    label = None
    try:
        label = read_label_text('\n'.join(lines))
    except ValueError:
        pass
    # the product's name is on the pack, not in the table: "Nutrition", "Protein" must not be read as a brand
    named = [ln for ln in lines if not LABEL_WORDS.search(ln)]
    prod = product_from_text(named) if products.available() else None
    if label and label['macrosAgree']:
        f, ps = label['fields'], label['perServing']
        size = f.get('servingSizeG')
        name = prod[1].title if prod else 'Scanned nutrition label'
        item = {'id': 'label_0', 'name': name, 'portion': f"1 serving ({f.get('servingSizeText') or ''} {size:g} g)".replace('( ', '(')
                if size else '1 serving (as printed)', 'grams': round(size) if size else None,
                'calories': round(ps.get('calories', 0)), 'proteinG': ps.get('proteinG', 0), 'carbsG': ps.get('carbsG', 0),
                'fatG': ps.get('fatG', 0), 'fiberG': ps.get('fiberG', 0), 'sugarG': ps.get('sugarG', 0),
                'sodiumMg': ps.get('sodiumMg'), 'confidence': label['confidence']}
        basis = 'per 100 g, scaled to one serving' if f['basis'] == 'per100g' and size else ('per 100 g' if f['basis'] == 'per100g' else 'per serving')
        return _result(name, [item], label['confidence'], f'Read from the label ({basis}). Check the numbers before saving.',
                       'label-ocr', isLabel=True, label=f, servingsPerContainer=f.get('servingsPerContainer') or 1.0)
    if prod:
        return _product_result(prod[1], 'text on the pack', prod[0] * .9)
    if label:  # numbers found but they do not add up: still show them, flagged
        f, ps = label['fields'], label['perServing']
        item = {'id': 'label_0', 'name': 'Scanned nutrition label', 'portion': '1 serving (as printed)', 'calories': round(ps.get('calories', 0)),
                'proteinG': ps.get('proteinG', 0), 'carbsG': ps.get('carbsG', 0), 'fatG': ps.get('fatG', 0), 'confidence': label['confidence']}
        return _result('Scanned nutrition label', [item], label['confidence'],
                       'Some numbers may be misread (the calories and macros do not add up). Check them before saving.',
                       'label-ocr', isLabel=True, label=f)
    raise ValueError('No barcode, nutrition label or known product was found. Fill the frame with the label or barcode, in good light.')


def read_receipt_photo(image_b64: str) -> dict:
    from .receipt import read_receipt_rows
    img = decode_image(image_b64)
    r = read_receipt_rows(_ocr_lines(img))
    foods = [i for i in r['items'] if i['isFood']]
    items = [{'id': i['id'], 'name': i['food'] or i['name'], 'receiptLine': i['name'], 'quantity': i['quantity'], 'price': i['price'],
              'portion': i['portion'], 'grams': i['grams'], 'calories': i['calories'], 'proteinG': i['proteinG'], 'carbsG': i['carbsG'],
              'fatG': i['fatG'], 'confidence': i['confidence'], 'source': i['source'], 'barcode': i.get('barcode')} for i in foods]
    if not items:
        raise ValueError(f"Read {len(r['items'])} receipt line(s), but none matched a food. Try a clearer photo or add the items by name.")
    res = _result(f'Receipt: {len(items)} food item(s)', items, sum(i['confidence'] for i in items) / len(items),
                  r['note'] + (f" Skipped {r['otherItems']} non-food or unknown line(s)." if r['otherItems'] else ''),
                  'receipt-ocr', isReceipt=True, receiptLines=r['items'], receiptTotal=r['itemsTotal'])
    return res


def read_recipe_input(image_b64: str = '', text: str = '') -> dict:
    from .recipe import read_recipe
    if (text or '').strip():
        source = text
    else:
        source = '\n'.join(_ocr_lines(decode_image(image_b64)))
    r = read_recipe(source)
    n = r['servings']
    items = [{'id': f'ing_{k}', 'name': i['name'], 'recipeLine': i['line'], 'portion': i['portion'], 'grams': i['grams'],
              'calories': i['calories'], 'proteinG': i['proteinG'], 'carbsG': i['carbsG'], 'fatG': i['fatG'],
              'confidence': i['confidence'], 'matched': i['matched']} for k, i in enumerate(r['ingredients'])]
    per = r['perServing']
    serving = {'id': 'recipe_serving', 'name': f"{r['title']} (1 serving)", 'portion': f"1 of {n:g} servings (~{r['servingGrams']} g)",
               'grams': r['servingGrams'], 'calories': per['calories'], 'proteinG': per['proteinG'], 'carbsG': per['carbsG'],
               'fatG': per['fatG'], 'fiberG': per['fiberG'], 'sugarG': per['sugarG'], 'confidence': r['confidence']}
    tips = (f"Whole recipe: {r['total']['calories']} kcal over {n:g} servings." if r['servingsFound']
            else f"No serving count found, so this is the whole recipe ({r['total']['calories']} kcal). Set the servings to split it.")
    if r['unmatched']:
        tips += f" Not recognised: {', '.join(r['unmatched'][:4])}."
    return _result(r['title'], [serving], r['confidence'], tips, 'recipe-reader', isRecipe=True, servings=n,
                   servingsFound=r['servingsFound'], ingredients=items, recipeTotal=r['total'])
