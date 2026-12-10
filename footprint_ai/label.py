"""Nutrition label reader: photo of a US "Nutrition Facts" panel or an EU/UK nutrition table -> numbers.

OCR (footprint_ai.ocr) gives printed rows; each nutrient row is matched by name (English, German, French,
Spanish, Italian) and its amounts read, allowing for common OCR slips ("8q", "8 9", "O g", "1Og"). Labels with
two value columns are handled: US panels list per serving first; on EU tables the per-100 g column is found
from the ratio between the columns (or the header order). A label is accepted when the calories agree with
4/4/9 kcal per gram of carbs/protein/fat (or when only calories were found).
"""
from __future__ import annotations

import math
import re
import unicodedata

NUM = r'(\d+(?:[.,]\d+)?)'
SAT = r'sat(?:urated)?\.?\s*fat|saturates|gesatt?igte|satures|saturad[ao]s|saturi'
# name pattern -> key, matched on lower-case text without accents. Order matters: the more specific names first.
# English (US and UK), German, French, Spanish and Italian names.
FIELDS = [
    ('satFatG', SAT),
    ('transFatG', r'trans\s*fat'),
    ('fatG', r'total\s*fat|^fat\b|\bfat\s*(?=\d)|\bfat\b|lipides|\bfett\b|matieres?\s*grasses|\bgrasas?\b|\bgrassi\b'),
    ('cholesterolMg', r'cholest'),
    ('sodiumMg', r'sodium|\bnatrium\b|\bsodio\b'),
    ('saltG', r'\bsalt\b|\bsalz\b|\bsel\b|\bsal\b|\bsale\b'),
    ('addedSugarG', r'added\s*sugars?|incl(?:udes)?\.?\s*\d+\s*g?\s*added'),
    ('fiberG', r'(?:dietary\s*)?fib(?:er|re|ra)s?|ballaststoffe'),
    ('sugarG', r'(?:total\s*)?sugars?|of which sugars|\bzucker\b|\bsucres?\b|azucares|zuccheri'),
    ('carbsG', r'(?:total\s*)?carb(?:ohydrate|ohydrates|s)?\.?|glucides|kohlenhydrate|hidratos|carboidrati'),
    ('proteinG', r'protein|eiwei|proteines|proteinas'),
]
MG_FIELDS = {'cholesterolMg', 'sodiumMg'}
PER100 = r'(?:per|pro|je|pour|por|par)\s*100\s*(?:g|ml)|/\s*100\s*g|100\s*g\b.*\bper\b|\d\s*kj\b|\bkj\b'
SERVING = r'serv(?:ing)?\.?\s*size|per\s*serving|portion|porcion|racion|porzione'


def _num(s: str) -> float:
    return float(s.replace(',', '.'))


def _plain(t: str) -> str:
    """Lower case without accents: "Énergie" -> "energie", "Eiweiß" -> "eiweiss"."""
    t = t.lower().replace('ß', 'ss')
    return ''.join(c for c in unicodedata.normalize('NFKD', t) if not unicodedata.combining(c))


def _fix_ocr(t: str) -> str:
    t = re.sub(r'(?<=\d)\s*[qQ](?=\b|\s|$)', 'g', t)                 # "8q" -> "8g"
    t = re.sub(r'(?<=\d)[oO](?=\s*m?g\b)', '0', t)                 # "1Og" -> "10g"
    t = re.sub(r'\b[oO](?=\s*m?g\b)', '0', t)                      # "O g" -> "0 g"
    t = re.sub(r'(?<=\d)\s+(?=g\b)', '', t)                         # "8 g" -> "8g"
    t = t.replace('Omg', '0mg').replace('mq', 'mg')
    return t


def _amount(after: str, key: str) -> float | None:
    """First amount after the nutrient name, e.g. '8g 10%' -> 8, '160mg 7%' -> 160, '<1g' -> 0.5."""
    a = _amounts(after, key)
    return a[0] if a else None


def _amounts(after: str, key: str) -> list[float]:
    """Every amount after the nutrient name, one per printed column: '8g 10% 16g 20%' -> [8, 16]."""
    after = after.strip()
    if key in MG_FIELDS:
        out = [(_num(n) * (1000 if u == 'g' else 1)) / (2 if lt else 1)
               for lt, n, u in re.findall(r'(<\s*)?' + NUM + r'\s*(m?g)\b', after)]
    else:
        out = [_num(n) / (2 if lt else 1) for lt, n in re.findall(r'(<\s*)?(?<![\d.,])' + NUM + r'\s*g\b', after)]
    if out:
        return out
    if key not in MG_FIELDS:
        # OCR read the "g" as a 9: "Total Fat 89 10%" -> 8 g when a % column follows
        m = re.match(r'(\d+(?:[.,]\d)?)9\s+\d+\s*%', after)
        if m:
            return [_num(m[1])]
    m = re.match(NUM + r'(?:\s|$)', after)
    return [_num(m[1])] if m else []


def _closer(r: float, a: float, b: float) -> bool:
    """Is ratio r closer to a than to b (on a log scale)?"""
    return abs(math.log(r / a)) <= abs(math.log(r / b))


def _column(low: list[str], found: dict, serving: float | None, eu: bool) -> int:
    """Which printed value column to read: 0 or 1.

    US panels with two columns (per serving + per container, as packaged + as prepared) list the per-serving
    values first. EU tables print per 100 g and per serving in either order: the ratio between the two columns
    (serving size / 100) says which is which; without a serving size the order of the column headers does.
    """
    if not eu:
        return 0
    ratios = [v[1] / v[0] for v in found.values() if len(v) >= 2 and v[0] > 0 and v[1] > 0]
    if serving and serving != 100 and len(ratios) >= 2:
        ratios.sort()
        return 0 if _closer(ratios[len(ratios) // 2], serving / 100, 100 / serving) else 1
    for r in low:
        a, b = re.search(r'100\s*(?:g|ml)', r), re.search(SERVING, r)
        if a and b:
            return 1 if b.start() < a.start() else 0
    return 0


def parse_label(text: str) -> dict:
    """Numbers from label text (one printed row per line)."""
    rows = [_fix_ocr(r.strip()) for r in text.split('\n') if r.strip()]
    low = [_plain(r) for r in rows]
    out: dict = {}
    eu = any(re.search(PER100, r) for r in low)
    out['basis'] = 'per100g' if eu else 'perServing'
    # Serving size: "Serving size 2/3 cup (55g)" / "Serving Size 1 bar (40 g)" / "per serving (30 g)" / "pro Portion (30 g)"
    for r in low:
        k = re.search(SERVING, r)
        if k:
            tail = r[k.start():]
            m = re.search(r'\(\s*' + NUM + r'\s*(g|ml)\s*\)', tail) or re.search(NUM + r'\s*(g|ml)\b', tail)
            if m and not (eu and _num(m[1]) == 100 and not m[0].startswith('(')):  # "pro Portion / pro 100 g" is not a serving size
                out['servingSizeG'] = _num(m[1])
                hh = re.search(r'size\s*[:\-]?\s*(.+?)\s*\(', r)
                if hh:
                    out['servingSizeText'] = hh[1][:40]
                break
    for r in low:
        m = re.search(r'(?:about\s*)?' + NUM + r'\s*servings?\s*per\s*(?:container|pack(?:age)?)', r) or \
            re.search(r'servings?\s*per\s*(?:container|pack(?:age)?)\s*[:\-]?\s*(?:about\s*)?' + NUM, r)
        if m:
            out['servingsPerContainer'] = _num(m[1]); break
    # Nutrient rows: every amount printed on the row, then one column is chosen for the whole label.
    found: dict[str, list[float]] = {}
    for key, pat in FIELDS:
        for r in low:
            m = re.search(pat, r)
            if not m or key in found:
                continue
            if key == 'fatG' and re.search(r'trans|calories from|' + SAT, r):
                continue
            if key == 'sugarG' and 'added' in r:
                continue
            if key == 'carbsG' and re.search(r'sugar|fib', r[:m.start()]):
                continue
            inc = re.search(r'incl\w*\.?\s*' + NUM + r'\s*g\s*added', r) if key == 'addedSugarG' else None
            vals = [_num(inc[1])] if inc else _amounts(r[m.end():], key)  # "Includes 10g Added Sugars"
            vals = [v for v in vals if v < 5000]
            if vals:
                found[key] = vals
                break
    col = _column(low, found, out.get('servingSizeG'), eu)
    ncols = max((len(v) for v in found.values()), default=1)
    for key, vals in found.items():
        out[key] = vals[col] if col < len(vals) else vals[-1]
    # Calories: EU "Energy 1046 kJ / 250 kcal" (kJ and kcal may sit on two rows, once per column)
    kcals = [_num(x) for r in low if 'from fat' not in r for x in re.findall(NUM + r'\s*kcal', r)]
    kjs = [_num(x) for r in low for x in re.findall(NUM + r'\s*kj\b', r)]
    est = 9 * out.get('fatG', 0) + 4 * out.get('carbsG', 0) + 4 * out.get('proteinG', 0)
    if kcals:
        cand = kcals[:max(ncols, 2)] if len(kcals) > 1 else kcals
        if len(cand) > 1 and est > 20:  # several columns: the calories that fit the chosen column's macros
            out['calories'] = min(cand, key=lambda c: abs(math.log(max(c, 1) / est)))
        else:
            out['calories'] = cand[col] if col < len(cand) else cand[0]
    elif kjs and eu:
        cand = [round(k / 4.184) for k in kjs[:2]]
        out['calories'] = float(min(cand, key=lambda c: abs(math.log(max(c, 1) / est))) if len(cand) > 1 and est > 20 else cand[0])
    # US: "Calories 230", "Calories from Fat" excluded
    for i, r in enumerate(low):
        if 'calories' in out or 'from fat' in r:
            continue
        m = re.search(r'calories\s*[:\-]?\s*' + NUM, r)
        if m:
            out['calories'] = _num(m[1]); break
        if re.match(r'\W*(amount per serving\W*)?calories\b', r):
            nums = [x for x in re.findall(r'(?<![\d.%])(\d{1,4})(?![\d.%*])', r[r.index('calories'):]) if 0 <= int(x) <= 2000]
            if nums:  # "Calories % Daily Value* 220": the calorie number printed at the far right
                out['calories'] = float(nums[-1]); break
        if re.fullmatch(r'\W*calories\W*', r) and i + 1 < len(low):
            m = re.match(r'\s*' + NUM + r'\b', low[i + 1])
            if m:
                out['calories'] = _num(m[1]); break
    if 'sodiumMg' not in out and 'saltG' in out:
        out['sodiumMg'] = round(out['saltG'] * 400)  # salt = sodium x 2.5
    return out


def check(n: dict) -> tuple[bool, float]:
    """Do the macros explain the calories? (ok, ratio). Fibre and polyols make labels run a little low."""
    if 'calories' not in n:
        return False, 0.0
    if not any(k in n for k in ('fatG', 'carbsG', 'proteinG')):
        return True, 1.0
    est = 9 * n.get('fatG', 0) + 4 * n.get('carbsG', 0) + 4 * n.get('proteinG', 0)
    if n['calories'] <= 10 and est <= 20:
        return True, 1.0
    ratio = est / max(n['calories'], 1)
    return .7 <= ratio <= 1.3, ratio


def read_label_text(text: str) -> dict:
    n = parse_label(text)
    ok, ratio = check(n)
    found = [k for k in ('calories', 'fatG', 'carbsG', 'proteinG') if k in n]
    if 'calories' not in n:
        raise ValueError('Could not find the calories on this label. Hold the camera closer so the label fills the frame.')
    if n['basis'] == 'per100g' and n.get('servingSizeG'):
        f = n['servingSizeG'] / 100
        per_serving = {k: round(v * f, 1) for k, v in n.items() if isinstance(v, float) and k not in ('servingSizeG', 'servingsPerContainer')}
    else:
        per_serving = {k: v for k, v in n.items() if isinstance(v, float) and k not in ('servingSizeG', 'servingsPerContainer')}
    conf = (.55 + .1 * len(found)) * (1 if ok else .6)
    return {'fields': n, 'perServing': per_serving, 'macrosAgree': ok, 'macroRatio': round(ratio, 2), 'confidence': round(min(conf, .95), 2)}
