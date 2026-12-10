"""Recipe reader: recipe text or a photo of a recipe -> ingredients, servings and nutrition per serving.

1. A photo is read with OCR (footprint_ai.ocr); typed or pasted text is used as is.
2. The ingredient list is found: the lines under an "Ingredients" heading, or, without
   headings, lines that start with an amount or a bullet and are not cooking steps.
3. Each ingredient line is cleaned of preparation notes ("softened", "chopped", "to taste",
   "(2 sticks)") and costed with the USDA engine (nutrition.estimate_item).
4. Recipes list ingredients as bought: meat raw, pasta, rice and lentils dry, beans by the can.
   Those lines are costed with the raw / dry / canned USDA food (RAW_FOODS, CANNED_FOODS) unless the
   line says "cooked". The everyday aliases point at cooked foods, which is right for a typed meal
   but gave 1 lb of spaghetti 717 kcal instead of 1,683.
5. Servings come from "Serves 4", "Makes 24 cookies", "Yield: 1 loaf (12 slices)", "4 servings" etc.

Scored by training/eval_recipes.py on training/recipe_benchmark.json.
"""
from __future__ import annotations

import re

from .nutrition import FRAC, db, estimate_item

HEAD_ING = re.compile(r'^\W*(ingredients?|you(?:\'ll)? need|what you need)\b\W*$', re.I)
HEAD_STEPS = re.compile(r'^\W*(instructions?|directions?|method|steps?|preparation|how to make( it)?|to make|procedure|notes?)\b\W*$', re.I)
HEAD_OTHER = re.compile(r'^\W*(nutrition( facts| information)?|equipment|tips?|storage|serving suggestions?)\b', re.I)
_N = r'(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)'
SERVES = re.compile(r'\b(?:serves|servings?|yield(?:s)?|makes|portions?)\b\s*[:\-]?\s*(?:about\s+|approx\.?\s+|approximately\s+)?'
                    + _N + r'(?:\s*(?:-|to|–)\s*' + _N + r')?', re.I)
SERVES_AFTER = re.compile(r'\b' + _N + r'(?:\s*(?:-|to|–)\s*' + _N + r')?\s*(?:servings|portions|people)\b', re.I)
# "Yield: 1 loaf (12 slices)", "Makes about 2 cups (8 servings)", "Makes one 9-inch pie, 8 slices":
# the first number counts containers; the pieces come after it.
CONTAINER = re.compile(r'^\s*[\s\d\-x×"]*(?:-?\s*inch\b|loaf|loaves|cups?\b|quarts?|pints?|lit(?:er|re)s?|gallons?|pans?\b|batch|pies?\b|cakes?\b|'
                       r'crusts?|trays?|jars?|lbs?\b|pounds?|large\b|small\b|medium\b|round\b|square\b|deep\b)', re.I)
PIECES = re.compile(_N + r'(?:\s*(?:-|to|–)\s*' + _N + r')?\s*(?:servings|portions|slices|pieces|wedges|squares|bars|people)\b', re.I)
_WORDS = {'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10, 'twelve': 12}
VERBS = ('preheat', 'heat', 'bake', 'mix', 'stir', 'add', 'combine', 'whisk', 'beat', 'pour', 'place', 'cook', 'bring',
         'remove', 'let', 'serve', 'cover', 'transfer', 'drain', 'season', 'spread', 'fold', 'cut', 'roll', 'chill',
         'cream', 'sift', 'in a', 'using', 'meanwhile', 'once', 'when', 'repeat', 'top', 'garnish', 'line', 'grease',
         'simmer', 'boil', 'fry', 'saute', 'sauté', 'blend', 'process', 'knead', 'divide', 'shape', 'store', 'enjoy', 'set',
         'reduce', 'toss', 'melt', 'turn', 'return', 'sprinkle', 'drizzle', 'make', 'put', 'allow', 'refrigerate', 'freeze',
         'brush', 'arrange', 'layer', 'scoop', 'drop', 'press', 'cool', 'rinse', 'chop', 'slice', 'mash', 'puree', 'working')
AMOUNT = re.compile(r'^\s*(?:[\-•*▢☐◦·–]\s*)?(?:\d|[½¼¾⅓⅔⅛]|(?:a|an|one|two|three|four|five|six|half|pinch|dash)\b)', re.I)
BULLET = re.compile(r'^\s*[\-•*▢☐◦·–]\s*')
# Preparation words after the ingredient name (they do not change what is eaten).
PREP = re.compile(r'\b(softened|melted|room temperature|at room temperature|chopped|finely|roughly|coarsely|minced|diced|sliced|'
                  r'thinly|grated|shredded|beaten|lightly|packed|firmly|loosely|sifted|divided|separated|peeled|seeded|cored|'
                  r'drained|rinsed|and drained|cubed|halved|quartered|trimmed|toasted|optional|plus more|for serving|'
                  r'for garnish|for dusting|to taste|as needed|if needed|or more|or to taste|at least|about|approximately|heaping|'
                  r'level|scant|fresh(?:ly)? ground|freshly|cold|warm|hot|large egg yolk)\b', re.I)
UNIT_FIX = [(re.compile(r'(?<=\d)\s*T\b'), ' tbsp'), (re.compile(r'(?<=\d)\s*t\b'), ' tsp'), (re.compile(r'\bTbsp\b|\bTBSP\b|\bTbs\b'), 'tbsp'),
            (re.compile(r'(?<=\d)\s*c\.?(?=\s)'), ' cup'), (re.compile(r'\blbs?\.'), 'lb'), (re.compile(r'\boz\.'), 'oz')]
TO_TASTE = re.compile(r'\b(to taste|as needed|for garnish|for serving|optional)\b', re.I)
ZERO_ONLY = re.compile(r'^(salt|pepper|salt and pepper|black pepper|water|ice|cooking spray|nonstick spray|ice cubes?)$', re.I)


# Recipes name ingredients as bought. (pattern on the cleaned line, USDA SR28 id), first match wins.
RAW_FOODS = [(re.compile(p, re.I), i) for p, i in [
    (r'\b(sauce|salad|soup|water|flour|vinegar|wine|paper|cake|pudding|krispies|cereal|milk|syrup|broth|stock|seasoning)\b', None),  # not the plain food
    (r'\begg noodles?\b', '20109'),
    (r'\b(spaghetti|linguine|fettuccine|penne|macaroni|rigatoni|fusilli|rotini|lasagna noodles?|lasagne|pasta|ziti|orzo|ditalini|'
     r'angel hair|farfalle|bucatini|tagliatelle|pappardelle|elbows|vermicelli)\b', '20120'),
    (r'\bbrown rice\b', '20036'), (r'\b(rice|arborio)\b', '20044'),
    (r'\blentils?\b', '16069'), (r'\bquinoa\b', '20035'), (r'\bcouscous\b', '20028'), (r'\bpearl(ed)? barley\b', '20005'),
    (r'\b(extra[- ]lean|lean) ground beef\b|\bground sirloin\b', '23562'), (r'\bground chuck\b', '23572'),
    (r'\b(ground beef|minced beef|beef mince)\b', '23567'),
    (r'\bground turkey\b', '05305'), (r'\bground pork\b', '10219'), (r'\bground lamb\b', '17224'),
    (r'\bchicken breasts?\b', '05062'), (r'\bchicken thighs?\b', '05096'),
    (r'\bshrimp\b|\bprawns\b', '15270'), (r'\bsalmon\b', '15236'), (r'\bcod\b', '15015'), (r'\btilapia\b', '15261'),
]]
# "1 (15 oz) can black beans": the can weight includes the liquid, so use the canned (solids and liquid) food.
CANNED_FOODS = [(re.compile(p, re.I), i) for p, i in [
    (r'\bkidney beans?\b', '16034'), (r'\bblack beans?\b', '16018'), (r'\b(chickpeas?|garbanzo)', '16058'), (r'\bpinto beans?\b', '16044'),
    (r'\b(cannellini|white|great northern|navy) beans?\b', '16051'),
]]
NOT_RAW = re.compile(r'\b(cooked|leftover|rotisserie|canned|smoked|roasted|grilled|baked|boiled|steamed|fried|breaded|frozen cooked|day[- ]old)\b', re.I)
LEAN_PCT = re.compile(r'\b(\d\d)\s*(?:%\s*lean|/\s*\d\d\b)', re.I)
IS_CAN = re.compile(r'\bcans?\b|\btins?\b', re.I)


def recipe_food(line: str, cleaned: str):
    """The raw / dry / canned USDA food for an ingredient line, or None to use the everyday lookup."""
    foods = db().foods
    if IS_CAN.search(line) and re.search(r'\d', cleaned):
        for pat, fid in CANNED_FOODS:
            if pat.search(cleaned):
                return foods.get(fid)
    if NOT_RAW.search(line) or IS_CAN.search(line):
        return None
    for pat, fid in RAW_FOODS:
        if pat.search(cleaned):
            if fid in ('23567', '23562', '23572'):
                m = LEAN_PCT.search(line)
                if m:
                    fid = '23562' if int(m[1]) >= 88 else '23567' if int(m[1]) >= 83 else '23572'
            return foods.get(fid) if fid else None
    return None


def _num(s: str) -> float:
    return float(_WORDS.get(s.lower(), s))


def _span(m: re.Match) -> float:
    a = _num(m[1])
    return (a + (_num(m[2]) if m[2] else a)) / 2


def find_servings(lines: list[str]) -> tuple[float | None, str | None]:
    for ln in lines:
        if len(ln.split()) > 14:  # a cooking step, not a "Serves 4" line
            continue
        m = SERVES.search(ln) or SERVES_AFTER.search(ln)
        if m:
            n = _span(m)
            if re.match(r'\s*dozen', ln[m.end():], re.I):
                n *= 12
            elif CONTAINER.match(ln[m.end():]):
                pieces = PIECES.search(ln, m.end())
                if pieces:
                    n = _span(pieces)
            if 0 < n <= 200:
                return n, ln.strip()
    return None, None


def is_step(line: str) -> bool:
    s = BULLET.sub('', line).strip().lower()
    s = re.sub(r'^(step\s*)?\d+[.)]\s+', '', s)
    if len(s.split()) > 16:
        return True
    return s.startswith(VERBS) and not AMOUNT.match(s)


def looks_like_ingredient(line: str) -> bool:
    s = line.strip()
    if not s or len(s) > 140 or HEAD_ING.match(s) or HEAD_STEPS.match(s) or HEAD_OTHER.match(s):
        return False
    if (SERVES.search(s) or SERVES_AFTER.search(s)) and len(s.split()) < 6:
        return False
    if re.match(r'^(prep|cook|total|active|chill|rest)(ing)?\s*(time)?\s*:', s, re.I):
        return False
    if re.match(r'^\s*(step\s*\d+\s*[.):]|\d+[.)])\s+[A-Za-z]', s):  # "3. Reduce heat ...", "Step 2: ..."
        return False
    if is_step(s):
        return False
    return bool(AMOUNT.match(s) or BULLET.match(s))


def ingredient_lines(text: str) -> tuple[list[str], str]:
    """(ingredient lines, how they were found)."""
    lines = [l.rstrip() for l in text.replace('\r', '').split('\n')]
    out, mode = [], None
    found_heading = any(HEAD_ING.match(l) for l in lines)
    if found_heading:
        for l in lines:
            if HEAD_ING.match(l):
                mode = 'ing'; continue
            if HEAD_STEPS.match(l) or HEAD_OTHER.match(l):
                mode = None; continue
            if mode == 'ing' and l.strip() and not is_step(l) and not re.match(r'^\s*for the\b.*:?\s*$', l, re.I):
                if l.strip().endswith(':') and not AMOUNT.match(l):
                    continue  # sub-heading such as "Frosting:"
                out.append(l.strip())
        if out:
            return out, 'heading'
    prev = False
    for l in lines:
        ok = looks_like_ingredient(l)
        # "Fresh parsley, for garnish" / "Salt to taste" right under the amount lines has no amount of its own
        if not ok and prev and l.strip() and len(l.split()) <= 7 and not is_step(l) and not HEAD_STEPS.match(l) \
                and not HEAD_OTHER.match(l) and not SERVES.search(l) and not SERVES_AFTER.search(l) and not l.strip().endswith((':', '.')):
            ok = True
        if ok:
            out.append(l.strip())
        prev = ok
    return out, 'amount lines'


def clean_line(line: str) -> str:
    s = BULLET.sub('', line).strip()
    s = re.sub(r'\bsemi-sweet\b', 'semisweet', s, flags=re.I)
    s = re.sub(r'\bmorsels?\b', 'chips', s, flags=re.I)
    s = re.sub(r'\blit(?:re|er)s?\b', 'l', s, flags=re.I)
    for pat, rep in UNIT_FIX:
        s = pat.sub(rep, s)
    for k, v in FRAC.items():
        s = s.replace(k, f' {v:g} ')
    s = s.replace('⅛', ' 0.125 ')
    # "1 (15 oz) can black beans" / "2 (14.5-ounce) cans tomatoes" -> "30 oz black beans"
    m = re.match(r'^\s*(\d+(?:\.\d+)?)\s*\(\s*(\d+(?:\.\d+)?)[\s-]*(oz|ounces?|g|grams?|ml)\.?\s*\)\s*(?:cans?|jars?|packages?|pkgs?|boxes|box|bags?|containers?|cartons?)?\s+(.*)$', s, re.I)
    if m:
        s = f'{float(m[1]) * float(m[2]):g} {m[3]} {m[4]}'
    s = re.sub(r'\([^)]*\)', ' ', s)                # other notes in brackets: "(2 sticks)", "(optional)"
    s = re.split(r',|;|\bor\b(?!\s+(?:more|less|to taste))', s, maxsplit=1)[0] if not re.match(r'^\s*salt\s+and\s+pepper', s, re.I) else s
    s = PREP.sub(' ', s)
    s = re.sub(r'\b(of|for|the)\s*$', '', s.strip())
    s = re.sub(r'\s+', ' ', s).strip(' -.:')
    return s


def read_recipe(text: str) -> dict:
    text = (text or '').strip()[:20_000]
    if not text:
        raise ValueError('No recipe text was found.')
    lines = [l for l in text.split('\n')]
    raw, how = ingredient_lines(text)
    servings, serving_line = find_servings(lines)
    title = next((l.strip(' #*') for l in lines if l.strip() and not HEAD_ING.match(l) and not looks_like_ingredient(l)
                  and not SERVES.search(l) and len(l.split()) <= 10 and not is_step(l)), 'Recipe')
    items, unmatched = [], []
    for ln in raw[:80]:
        c = clean_line(ln)
        if not c or not re.search(r'[a-z]{2}', c, re.I):
            continue
        r = estimate_item(c, food=recipe_food(ln, c))
        to_taste = bool(TO_TASTE.search(ln)) and not AMOUNT.match(BULLET.sub('', ln))
        if not r['matched']:
            unmatched.append(ln)
        elif to_taste or ZERO_ONLY.match(re.sub(r'^[\d.\s]*(?:tsp|tbsp|cup|pinch|dash)?\s*', '', c, flags=re.I).strip()):
            r = {**r, 'confidence': max(r['confidence'], .9)}
            if to_taste:  # "salt and pepper to taste": no amount given, too little to count
                r.update(grams=0, portion='to taste', calories=0, proteinG=0, carbsG=0, fatG=0, fiberG=0, sugarG=0, sodiumMg=0)
        items.append({'line': ln, 'cleaned': c, **r})
    if not items:
        raise ValueError('No ingredient lines were found. Paste the ingredient list, one ingredient per line.')
    matched = [i for i in items if i['matched']]
    keys = ('calories', 'proteinG', 'carbsG', 'fatG', 'fiberG', 'sugarG', 'sodiumMg')
    total = {k: round(sum(i.get(k, 0) for i in matched), 1) for k in keys}
    n = servings or 1.0
    per = {k: round(v / n, 1) for k, v in total.items()}
    total['calories'], per['calories'] = round(total['calories']), round(per['calories'])
    grams = sum(i['grams'] for i in matched)
    conf = round(sum(i['confidence'] for i in items) / len(items) * (len(matched) / len(items)), 2)
    return {'title': title[:80], 'servings': n, 'servingsFound': servings is not None, 'servingsText': serving_line,
            'ingredientsFoundBy': how, 'ingredients': [
                {'line': i['line'], 'name': i['name'], 'matched': i['matched'], 'portion': i['portion'], 'grams': i['grams'],
                 'calories': i['calories'], 'proteinG': i['proteinG'], 'carbsG': i['carbsG'], 'fatG': i['fatG'],
                 'usdaDescription': i.get('usdaDescription'), 'confidence': i['confidence']} for i in items],
            'total': total, 'perServing': per, 'servingGrams': round(grams / n), 'unmatched': unmatched, 'confidence': conf}
