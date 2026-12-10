"""Receipt reader: photo of a grocery or restaurant receipt -> purchased food items with nutrition.

1. OCR (footprint_ai.ocr) gives printed rows, deskewed.
2. Item rows are the rows above the totals block that carry a price (or whose quantity/price
   sits on the next row, as many till printers do). Store header, dates, phone numbers, tax,
   payment and change rows are dropped.
3. Each item name is cleaned (item codes, quantities, prices), common till abbreviations are
   expanded ("ORG BNLS CHKN BRST" -> "organic boneless chicken breast") and matched to a
   branded product (Open Food Facts) or a USDA food.

The item extraction was developed on CORD v2 test receipts 0-49 and scored on the held-out 50-99 (training/eval_receipts.py).
"""
from __future__ import annotations

import re

from . import products
from .nutrition import estimate_item

PRICE = re.compile(r'(?<![\w.,])[-$€£₹]?\s?(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,](\d{2}))?(?![\w%])')
TOTALS = re.compile(r'\b(sub[\s_-]*t\w{0,2}tal|sub\s*ttl|subttl|sttl|net\s*sales|total\s*sales|items?|pb[\s-]?1|grand\s*total|total|subtotal|tax|vat|gst|pb1|ppn|service|svc|cash|change|'
                    r'kembali(?:an)?|tunai|card|visa|master\s*card|mastercard|amex|debit|credit|payment|paid|balance|'
                    r'amount\s*due|tender|rounding|pembulatan|you saved|savings|discount|disc|voucher|items?\s*sold|'
                    r'qty\s*total|bayar|cc\.|tip|gratuity)\b', re.I)
HEADER = re.compile(r'\b(tel|phone|fax|www\.|http|\.com|receipt|invoice|order\s*#?|table|cashier|server|kasir|meja|'
                    r'npwp|store\s*#|st\s*#|op\s*#|te\s*#|tr\s*#|jl\.|jalan|street|avenue|ave\b|blvd|road|rd\.|'
                    r'thank|welcome|member|points|survey|return|guest|check\s*#|trans|terminal|ref\s*#?|approval|auth)\b', re.I)
HEADER_IDS = re.compile(r'\b(?:st|op|te|tr|store|check|ref|order|trans|term|reg)\s*#|www\.|\bjl\.|\brd\.', re.I)
DATE = re.compile(r'\b\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}:\d{2}(?::\d{2})?\b|\b(am|pm)\b', re.I)
QTY_LEAD = re.compile(r'^\s*(\d{1,2})\s*(?:x|X|pcs?|@)?\s+(?=[A-Za-z])|^\s*(\d{1,2})\s*[xX]\s*(?=[A-Za-z])')
QTY_ANY = re.compile(r'(?:^|\s)(?:[xX]\s*(\d{1,2})|(\d{1,2})\s*[xX])(?=\s|$)|(?:^|\s)(?:qty|jml)\.?\s*(\d{1,2})\b', re.I)
CODE = re.compile(r'^\s*(?:\d{3,}[-\s]?\d*|[A-Z]?\d{4,})\s+')
ABBREV = {
    'org': 'organic', 'orgnc': 'organic', 'bnls': 'boneless', 'sknls': 'skinless', 'chkn': 'chicken', 'chk': 'chicken',
    'brst': 'breast', 'grnd': 'ground', 'bf': 'beef', 'trky': 'turkey', 'tky': 'turkey', 'whl': 'whole', 'mlk': 'milk',
    'yog': 'yogurt', 'ygrt': 'yogurt', 'yogrt': 'yogurt', 'chs': 'cheese', 'chse': 'cheese', 'shrd': 'shredded',
    'mozz': 'mozzarella', 'ched': 'cheddar', 'brd': 'bread', 'wht': 'white', 'whw': 'whole wheat', 'ww': 'whole wheat',
    'ban': 'banana', 'bana': 'banana', 'bnna': 'banana', 'appl': 'apple', 'aple': 'apple', 'strwb': 'strawberries',
    'strwbry': 'strawberries', 'blubry': 'blueberries', 'bluebry': 'blueberries', 'tom': 'tomato', 'tomat': 'tomato',
    'pot': 'potato', 'swt': 'sweet', 'pep': 'pepper', 'grn': 'green', 'onn': 'onion', 'oni': 'onion', 'let': 'lettuce',
    'rom': 'romaine', 'spin': 'spinach', 'brocc': 'broccoli', 'broc': 'broccoli', 'carr': 'carrots', 'crt': 'carrots',
    'avoc': 'avocado', 'avo': 'avocado', 'oj': 'orange juice', 'juc': 'juice', 'jce': 'juice', 'pb': 'peanut butter',
    'pnt': 'peanut', 'btr': 'butter', 'bttr': 'butter', 'marg': 'margarine', 'crm': 'cream', 'sr': 'sour',
    'ckie': 'cookies', 'cky': 'cookies', 'ckies': 'cookies', 'crkr': 'crackers', 'crk': 'crackers', 'cer': 'cereal',
    'grnla': 'granola', 'ot': 'oat', 'oatml': 'oatmeal', 'pst': 'pasta', 'spag': 'spaghetti', 'sce': 'sauce', 'sc': 'sauce',
    'frz': 'frozen', 'froz': 'frozen', 'veg': 'vegetables', 'vgtbl': 'vegetables', 'pz': 'pizza', 'pzza': 'pizza',
    'ic': 'ice cream', 'icecrm': 'ice cream', 'chc': 'chocolate', 'choc': 'chocolate', 'van': 'vanilla', 'vnla': 'vanilla',
    'stwbry': 'strawberry', 'sftdrk': 'soft drink', 'sda': 'soda', 'wtr': 'water', 'spkl': 'sparkling', 'cof': 'coffee',
    'cff': 'coffee', 'tea': 'tea', 'egg': 'eggs', 'lg': 'large', 'med': 'medium', 'sm': 'small', 'xl': 'extra large',
    'dz': 'dozen', 'doz': 'dozen', 'pk': 'pack', 'ct': 'count', 'gal': 'gallon', 'hlf': 'half', 'hf': 'half',
    'rf': 'reduced fat', 'lf': 'low fat', 'ff': 'fat free', 'nf': 'nonfat', 'sw': 'sweet', 'unsw': 'unsweetened',
    'slcd': 'sliced', 'sl': 'sliced', 'shrmp': 'shrimp', 'slmn': 'salmon', 'tlpa': 'tilapia', 'psta': 'pasta',
    'rce': 'rice', 'brn': 'brown', 'bns': 'beans', 'blk': 'black', 'chkpea': 'chickpeas', 'hmmus': 'hummus',
    'tort': 'tortillas', 'tortla': 'tortillas', 'bgl': 'bagels', 'bgls': 'bagels', 'mfn': 'muffins', 'dnut': 'donut',
    'gv': 'great value', 'ks': 'kirkland signature', 'tj': "trader joe's", 'mm': "member's mark",
}
NON_FOOD = re.compile(r'\b(bag|bags|shopping|plastic|battery|batteries|detergent|soap|shampoo|tissue|toilet|paper towel|'
                      r'napkins?|foil|wrap|trash|bleach|cleaners?|toothpaste|razors?|lotion|deposit|crv|bottle dep|gift card|paper towels?|towels?|'
                      r'blus|shirt|kaos|celana|sock|lighter|cigarette|rokok|parking|delivery fee|service charge)\b', re.I)
# Rows that adjust an item (discounts, coupons, voids) are skipped; they do not end the item list.
ADJUST = re.compile(r'\b(disc(?:ount)?s?|diskon|disk|potongan|you\s*saved|savings?|coupons?|cpn|voucher|promo\s*(?:disc|save)|'
                    r'void(?:ed)?|refund|price\s*cut|mfr|loyalty)\b|\(\s*\d+\s*%\s*\)', re.I)
ITEM_COUNT = re.compile(r'\d\s*x?\s*ite[mh]s?\b|\bite[mh]s?\s*(?:sold|count|:)', re.I)          # "1.00xITEMs", "Total Item: 3"
NEGATIVE = re.compile(r'(?<![\w.,])-\s?[$]?\d+[.,]\d{2}\s*[A-Z]{0,2}\s*$|\d[.,]\d{2}\s?-\s*[A-Z]{0,2}\s*$')   # "-0.50", "0.50-"
MODIFIER = re.compile(r'^\s*(?::\s*-|[-+>]|\*{2})\s*[A-Za-z]')                                # ":-KAKE UDON", "+ extra cheese"
CURRENCY = re.compile(r"\b(?:Rp|RP|Rr|IDR|USD)\s?\.?\s*(?=\d)")
QTY_LEAD = re.compile(r"^\s*(\d{1,2})\s*(?:x|X|pcs?|@)?\s+(?=[A-Za-z\[(])|^\s*(\d{1,2})\s*[xX]\s*(?=[A-Za-z\[(])")
NUM = r'\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|\d+(?:[.,]\d{1,3})?'
BARCODE = re.compile(r"(?<![\d.,])\d{8,14}[A-Z]{0,2}\b(?:\s+[A-Z]{1,2}(?=\s+[$]?\d))?")   # UPC beside the name, with its tax letter
LEAD_CODE = re.compile(r'^\s*\d{3,}\s*-\s*(?=[A-Za-z])')                       # "5001-Corn Flakes Cookies"
TAX_FLAG = re.compile(r'(?<=\d[.,]\d\d)\s*-?\s*\b[A-Z]{1,2}\s*$')              # "3.49 F", "9.87 N", "6.97 TX"
FLAG_BEFORE_PRICE = re.compile(r'\s(?:FN|NF|FT|TF|FS)(?=\s+\$?\d+\.\d\d\s*$)')  # "GG WHL MILK FN $3.59"
WEIGHT = re.compile(r'(?<![\w.,])(\d+(?:[.,]\d+)?)\s*(lbs?|kgs?|oz|g)\b', re.I)
UNIT_PRICE = re.compile(r'(?:@|\bat\b)\s*(?:(\d{1,2})\s*(?:/|for)\s*|1\s*(?:lbs?|kgs?)\s*/\s*)?[$]?\s*(' + NUM + r')'
                        r'(?:\s*(?:/|per)\s*(?:lbs?|kgs?|oz|ea|each)\b)?'
                        r'|[$]?(' + NUM + r')\s*(?:/|per)\s*(?:lbs?|kgs?|oz)\b', re.I)
COUNT_AT = re.compile(r'^\s*(\d{1,2})\s*(?:pcs?\s*)?(?:@|at\b|[xX*](?=\s*[\d$@]))', re.I)        # "2 @ 0.99", "3 AT 1 FOR", "2 x 15,000"
DETAIL_WORDS = re.compile(r"\b(?:lbs?|kgs?|oz|net|wt|tare|at|for|ea|each|per|qty|pcs?|x)\b|[@/$*]", re.I)
COLUMN_WORDS = re.compile(r'\b(qty|price|description|amount|harga|jumlah|items?|unit|total)\b', re.I)
TRAIL_QTY = re.compile(r'[A-Za-z)\]]\s+(\d{1,2})\s+[$]?(?:' + NUM + r')\s*$')                    # "COLD OCHA 1 10,909"
STORE_BRAND = re.compile(r"^\s*(?:gv|great\s+value|ks|kirkland(?:\s+signature)?|mm|member'?s\s+mark|tj|trader\s+joe'?s|kro|kroger|"
                         r"365|sb|mp|market\s+pantry|gg|good\s*(?:&|and)\s*gather|pc|wf|heb|h-e-b|pub|publix|sig|signature\s+select|"
                         r"sfwy|safeway|luc|lucerne|fc|food\s+club|ee|hyv|wm|wegmans|smpl\s+trth|simple\s+truth|ps|private\s+selection|"
                         r"o\s+organics|aldi|sams?|bettergoods|fresh\s+thyme)\b[\s.:-]*", re.I)
PACK_SIZE = re.compile(r'\b\d+(?:[.,]\d+)?\s?(?:gal|oz|floz|fl\s?oz|lbs?|ct|cnt|pk|pck|pack|l|lt|ltr|ml|g|kg|qt|pt|dz|doz|pc|pcs|ea)\b|\b\d+\s?x\s?\d+\b|\b(?:dz|doz|dozen|hg|hgal|gal|1\/2\s?gal)\b', re.I)
ABBREV.update({
    'flt': 'fillet', 'fil': 'fillet', 'filet': 'fillet', 'crsp': 'crisp', 'hnycrsp': 'honeycrisp',
    'bnless': 'boneless', 'bl': 'boneless', 'skls': 'skinless', 'sl': 'sliced', 'thgh': 'thighs', 'thghs': 'thighs',
    'drmstk': 'drumsticks', 'drum': 'drumsticks', 'wng': 'wings', 'wngs': 'wings', 'tndr': 'tenders', 'tndrs': 'tenders',
    'chix': 'chicken', 'ckn': 'chicken', 'bcn': 'bacon', 'ssg': 'sausage', 'saus': 'sausage', 'sausg': 'sausage', 'prk': 'pork',
    'chps': 'chips', 'stk': 'steak', 'rst': 'roast', 'sirl': 'sirloin', 'grd': 'ground', 'gnd': 'ground', 'hmbgr': 'hamburger',
    'frnk': 'frankfurter', 'frnks': 'frankfurter', 'htdg': 'hot dog', 'dli': 'deli', 'slc': 'sliced', 'swss': 'swiss',
    'amer': 'american', 'prov': 'provolone', 'parm': 'parmesan', 'cott': 'cottage', 'ctg': 'cottage', 'hvy': 'heavy',
    'whp': 'whipping', 'whpd': 'whipped', 'bttrmlk': 'buttermilk', 'btrmlk': 'buttermilk', 'alm': 'almond', 'almd': 'almond',
    'almnd': 'almond', 'cshw': 'cashew', 'wlnt': 'walnuts', 'pcn': 'pecans', 'pnut': 'peanut', 'pnuts': 'peanuts',
    'rais': 'raisins', 'cran': 'cranberry', 'blkbry': 'blackberries', 'rasp': 'raspberries', 'raspb': 'raspberries',
    'strawb': 'strawberries', 'straw': 'strawberry', 'blueb': 'blueberries', 'grp': 'grapes', 'grps': 'grapes', 'lmn': 'lemon',
    'lem': 'lemon', 'orng': 'orange', 'pch': 'peach', 'wtrmln': 'watermelon', 'cant': 'cantaloupe', 'pnapl': 'pineapple',
    'pineap': 'pineapple', 'mng': 'mango', 'cuke': 'cucumber', 'cuc': 'cucumber', 'cucmbr': 'cucumber', 'zuc': 'zucchini',
    'zucc': 'zucchini', 'sqsh': 'squash', 'mush': 'mushrooms', 'mshrm': 'mushrooms', 'mushrm': 'mushrooms', 'grlc': 'garlic',
    'cel': 'celery', 'clry': 'celery', 'cab': 'cabbage', 'cabb': 'cabbage', 'caul': 'cauliflower', 'cauli': 'cauliflower',
    'cilan': 'cilantro', 'jal': 'jalapeno', 'jalap': 'jalapeno', 'rd': 'red', 'ylw': 'yellow', 'yel': 'yellow',
    'russ': 'russet', 'pto': 'potato', 'potat': 'potato', 'pots': 'potatoes', 'tomt': 'tomato', 'toms': 'tomatoes',
    'rma': 'roma', 'chry': 'cherry', 'bby': 'baby', 'lttc': 'lettuce', 'icbg': 'iceberg', 'drsg': 'dressing',
    'mayo': 'mayonnaise', 'must': 'mustard', 'ktchp': 'ketchup', 'kchp': 'ketchup', 'vngr': 'vinegar', 'evoo': 'extra virgin olive oil',
    'olv': 'olive', 'sug': 'sugar', 'sgr': 'sugar', 'flr': 'flour', 'slt': 'salt', 'ppr': 'pepper', 'cinn': 'cinnamon',
    'hny': 'honey', 'syr': 'syrup', 'syrp': 'syrup', 'jly': 'jelly', 'nood': 'noodles', 'ndl': 'noodles', 'ndls': 'noodles',
    'mac': 'macaroni', 'tna': 'tuna', 'cnd': 'canned', 'bkd': 'baked', 'rfrd': 'refried', 'kdny': 'kidney', 'lntl': 'lentils',
    'crn': 'corn', 'frt': 'fruit', 'frsh': 'fresh', 'rstd': 'roasted', 'smkd': 'smoked', 'unslt': 'unsalted', 'sltd': 'salted',
    'lt': 'light', 'dcf': 'decaf', 'bn': 'bun', 'engl': 'english', 'wfl': 'waffles', 'wffl': 'waffles', 'pncke': 'pancake',
    'brkfst': 'breakfast', 'sndwch': 'sandwich', 'sand': 'sandwich', 'brto': 'burrito', 'prtzl': 'pretzels', 'popcrn': 'popcorn',
    'cndy': 'candy', 'drk': 'drink', 'lmnd': 'lemonade', 'grk': 'greek', 'pln': 'plain', 'lrg': 'large', 'jmbo': 'jumbo',
    'orig': 'original', 'shrp': 'sharp', 'mld': 'mild', 'crmy': 'creamy', 'crnchy': 'crunchy', 'chnk': 'chunk', 'hlf': 'half',
    'bfst': 'breakfast', 'veg': 'vegetable', 'tky': 'turkey', 'trk': 'turkey', 'brgr': 'burger', 'pty': 'patties',
    'fz': 'frozen', 'fzn': 'frozen', 'swt': 'sweet', 'spnch': 'spinach', 'brc': 'broccoli', 'crts': 'carrots', 'onion': 'onion',
    'onin': 'onion', 'onns': 'onions', 'aspar': 'asparagus', 'grnbn': 'green beans', 'tilap': 'tilapia',
    'ex': 'extra', 'xtra': 'extra', 'vrgn': 'virgin', 'ol': 'olive', 'cocnt': 'coconut',
    'coco': 'coconut', 'ras': 'raspberry', 'mrgrn': 'margarine', 'gldn': 'golden',
})


def _norm_row(text: str) -> str:
    s = text.replace('（', '(').replace('）', ')').replace('，', ',')
    return CURRENCY.sub('', s)


def _price_val(m: re.Match) -> float:
    whole = re.sub(r'[.,]', '', m[1])
    return float(whole + ('.' + m[2] if m[2] else ''))


def prices(text: str) -> list[float]:
    text = LEAD_CODE.sub(' ', BARCODE.sub(' ', text))
    out = []
    for m in PRICE.finditer(text):
        raw = m.group(0)
        if not (m[2] or re.search(r'[.,]\d{3}', m[1]) or len(m[1]) >= 3 or raw.strip().startswith(('$', '€', '£', '₹'))):
            if not (m[1] == '0' and not text[m.end():].strip() and m.start() > 0):  # a free item: "Plastik Putih 0"
                continue  # a bare "2" or "12" is a quantity or code, not a price
        out.append(_price_val(m))
    return out


def _num(s: str) -> float:
    """'15,000' -> 15000, '0.99' -> 0.99, '1,24' -> 1.24, '1.234,50' -> 1234.5."""
    m = re.fullmatch(r'(\d{1,3}(?:[.,]\d{3})+)(?:[.,](\d{2}))?', s)
    if m:
        return float(re.sub(r'[.,]', '', m[1]) + ('.' + m[2] if m[2] else ''))
    return float(s.replace(',', '.'))


def detail(text: str) -> dict:
    """Count, weight and unit price printed on a row: '2 @ 0.99', '1.24 lb @ 2.99/lb 3.71', '2 x 15,000 30,000'.

    Returns the fields found, plus 'only': True when the row carries nothing else (no item name).
    """
    s = TAX_FLAG.sub('', BARCODE.sub(' ', _norm_row(text)))
    out: dict = {}
    u = UNIT_PRICE.search(s)
    w = WEIGHT.search(s)
    if w and (u or not re.search(r'[A-Za-z]{2}', PRICE.sub(' ', WEIGHT.sub(' ', DETAIL_WORDS.sub(' ', s))))):
        out['weight'] = float(w[1].replace(',', '.'))
        out['unit'] = {'lbs': 'lb', 'kgs': 'kg'}.get(w[2].lower(), w[2].lower())
        s = s[:w.start()] + ' ' + s[w.end():]
        u = UNIT_PRICE.search(s)
    else:
        c = COUNT_AT.match(s)
        if c and 0 < int(c[1]) <= 50:
            out['qty'] = int(c[1])
    if u:
        try:
            out['unit_price'] = _num(u[2] or u[3]) / (int(u[1]) if u[1] else 1)
        except (ValueError, ZeroDivisionError):
            pass
        s = s[:u.start()] + ' ' + s[u.end():]
    elif 'qty' in out:  # "2 x 15,000 30,000": the first amount is the unit price
        s = COUNT_AT.sub(' ', s, 1)
        rest = prices(s)
        if rest:
            out['unit_price'] = rest[0]
            s = PRICE.sub(' ', s, 1) if len(rest) > 1 else s
    if out:
        left = prices(s)
        if left and not ('unit_price' in out and 'weight' not in out and not u and len(left) == 1 and left[0] == out['unit_price']):
            out['total'] = left[-1]
    out['only'] = bool(out) and len(re.findall(r'[A-Za-z]', PRICE.sub(' ', DETAIL_WORDS.sub(' ', COUNT_AT.sub(' ', s))))) < 2
    return out


def clean_name(text: str) -> str:
    s = DATE.sub(' ', _norm_row(text))
    s = BARCODE.sub(' ', s)
    s = TAX_FLAG.sub('', s)
    s = FLAG_BEFORE_PRICE.sub(' ', s)
    s = CODE.sub('', s)
    if UNIT_PRICE.search(s):
        s = WEIGHT.sub(' ', s)                                    # "BANANAS 1.24 lb @ 0.59/lb 0.73"
        s = UNIT_PRICE.sub(' ', s)
    s = re.sub(r'@\s*[\d.,]+', ' ', s)
    s = PRICE.sub(' ', s)
    s = re.sub(r'\b\d+\s*%', ' ', s)
    s = QTY_LEAD.sub('', s)
    s = re.sub(r'(?:^|\s)[xX](?=\s|$)', ' ', s)
    s = re.sub(r'(?:^|\s)[xX]\s?\d{1,2}(?=\s|$)', ' ', s)   # "Es Teh x2"
    s = re.sub(r'\s+[A-Z]$', '', s.strip())  # trailing tax flag: "MILK 3.49 F"
    s = re.sub(r'^[^\w(\[]+|[^\w)\]]+$', '', s)
    while s and s[-1] in ')]' and s.count(s[-1]) > s.count('(['[')]'.index(s[-1])]):
        s = s[:-1].rstrip()                                       # keep "(KIDS)", drop a stray ")"
    while s and s[0] in '([' and s.count(s[0]) > s.count(')]'['(['.index(s[0])]):
        s = s[1:].lstrip()
    return re.sub(r'\s+', ' ', s).strip()


def quantity(text: str) -> int | None:
    m = QTY_LEAD.match(text)
    if m:
        return int(m[1] or m[2])
    m = QTY_ANY.search(text)
    if m:
        v = int(next(g for g in m.groups() if g))
        return v if 0 < v <= 50 else None
    m = COUNT_AT.match(text)
    if m and 0 < int(m[1]) <= 50:
        return int(m[1])
    return None


def expand(name: str) -> str:
    out = []
    for w in re.findall(r"[A-Za-z']+|\d+(?:\.\d+)?%?", name):
        lw = w.lower()
        out.append(ABBREV.get(lw, lw))
    return ' '.join(out)


def food_query(name: str) -> str:
    """The food a till line names, without the store brand or pack size: "GV WHL MLK 1GAL" -> "whole milk"."""
    s = STORE_BRAND.sub('', name, 1)
    s = PACK_SIZE.sub(' ', s)
    if re.search(r'(?<!\d)2\s?%', s):
        s = re.sub(r'(?<!\d)2\s?%', ' ', s) + ' reduced fat'   # the food list files it as "milk, reduced fat"
    s = re.sub(r'(?<!\d)1\s?%', ' lowfat ', s)
    s = re.sub(r'(?<![\w%])\d+(?:[.,]\d+)?(?![\w%])', ' ', s)   # stray numbers; "2%" stays
    return expand(s) or expand(name)


def _columns(row: str) -> bool:
    """A column heading such as "ITEM  QTY  PRICE" (no figures on it)."""
    return not re.search(r'\d', row) and len(COLUMN_WORDS.findall(row)) >= 2 and not re.search(r'sub|grand|total\s*$', row, re.I)


def _glued_qty(pr: list[float]) -> int | None:
    """Quantity that OCR glued to the unit price: "2 27,000 54,000" read as "227,000 54,000"."""
    if len(pr) < 2 or pr[-1] <= 0:
        return None
    a, total = pr[-2], pr[-1]
    if a > 0 and abs(total / a - round(total / a)) < .02 and 1 <= round(total / a) <= 50:
        return int(round(total / a))
    digits = f'{a:.2f}'.rstrip('0').rstrip('.')
    for k in (1, 2):
        head, tail = digits[:k], digits[k:]
        if head.isdigit() and tail and tail[0] != '.' and 0 < int(head) <= 50:
            try:
                if abs(int(head) * float(tail) - total) < .011:
                    return int(head)
            except ValueError:
                pass
    return None


def _fits(it: dict, d: dict) -> bool:
    """Does a count/weight row ("2 @ 0.99", "1.24 lb @ 2.99/lb") describe this priced item?"""
    if it.get('price') is None or 'weight' in it:
        return False
    n = d.get('qty') or d.get('weight')
    want = d.get('total')
    if want is None and n and d.get('unit_price') is not None:
        want = n * d['unit_price']
    if want is None:
        return False
    return abs(want - it['price']) <= max(.011, .011 * it['price'])


def _apply(it: dict, d: dict) -> None:
    if d.get('qty'):
        it['qty'] = d['qty']
    if d.get('weight'):
        it['weight'], it['weightUnit'] = d['weight'], d['unit']
    if d.get('unit_price') is not None:
        it['unitPrice'] = round(d['unit_price'], 4)


def _row_info(raw: str) -> dict:
    r = _norm_row(raw)
    d = detail(r)
    name = '' if d['only'] else clean_name(r)
    letters = len(re.findall(r'[A-Za-z]', name))
    pr = prices(TAX_FLAG.sub('', r))
    if d['only'] and d.get('total') is None and d.get('unit_price') is not None and (d.get('qty') or d.get('weight')):
        pr = [round((d.get('qty') or d['weight']) * d['unit_price'], 2)]   # "2 @ 0.99": the line total is 1.98
    if d['only'] or d.get('weight'):
        qty = d.get('qty')
    else:
        qty = quantity(r)
    if letters < 2 and qty is None and not d.get('weight'):
        m = re.match(r'^\s*(\d{1,2})\s+(?=\d)', r)                         # "2 4.000 8.000" under the name
        qty = int(m[1]) if m and 0 < int(m[1]) <= 50 and len(pr) >= 1 else _glued_qty(pr)
    return {'raw': raw, 'name': name, 'letters': letters, 'prices': pr, 'd': d, 'qty': qty}


def extract_items(rows: list[str]) -> list[dict]:
    """Item rows (name, quantity, price, and weight when sold by weight) from the printed rows of a receipt."""
    end = len(rows)
    for i, r in enumerate(rows):
        hard = ADJUST.sub(' ', r)  # a discount row does not end the list, "TOTAL DISCOUNT" does
        if i > 0 and (TOTALS.search(hard) or ITEM_COUNT.search(hard)) and not _columns(r):
            end = i
            break
    body = [r for r in rows[:end] if not (HEADER.search(r) or HEADER_IDS.search(r) or _columns(r) or ADJUST.search(r)
                                          or NEGATIVE.search(r) or MODIFIER.search(r)
                                          or (DATE.search(r) and len(re.findall(r'[A-Za-z]', r)) < 12))]
    info = [_row_info(r) for r in body]
    info = [x for x in info if x['letters'] >= 2 or x['prices'] or x['qty'] or x['d'].get('weight')]
    any_price = any(x['prices'] and x['letters'] >= 2 for x in info)
    no_prices = not any_price and not any(x['prices'] for x in info)
    price_rows = [k for k, x in enumerate(info) if x['letters'] < 2 and x['prices']]
    if not any_price and price_rows:
        any_price = True  # names and amounts are on separate rows
        if price_rows[0] == 0 and info[-1]['letters'] >= 2:
            k = 0         # amounts are printed above each name: put every name first
            while k + 1 < len(info):
                if info[k]['letters'] < 2 and info[k + 1]['letters'] >= 2:
                    info[k], info[k + 1] = info[k + 1], info[k]
                    k += 2
                else:
                    k += 1
    priced = [x for x in info if x['letters'] >= 2 and x['prices']]
    trail = [TRAIL_QTY.search(TAX_FLAG.sub('', _norm_row(x['raw']))) for x in priced]
    if len(priced) >= 3 and sum(m is not None for m in trail) >= .6 * len(priced):
        for x, m in zip(priced, trail):   # a quantity column between the name and the amount
            if m and x['qty'] is None and 0 < int(m[1]) <= 50:
                x['qty'] = int(m[1])
    items: list[dict] = []
    pending: dict | None = None  # name row waiting for a quantity/price-only row below it
    wrapping = False             # the pending name continues on the next row
    lead: tuple[int, dict] | None = None  # count/weight row that may belong to the item printed under it

    def new(x, i):
        it = {'raw': x['raw'], 'name': x['name'], 'qty': x['qty'] or 1, 'price': x['prices'][-1] if x['prices'] else None, '_row': i}
        pr, d = x['prices'], x['d']
        if d.get('weight'):
            _apply(it, {k: v for k, v in d.items() if k != 'qty'})
        elif len(pr) >= 2 and pr[0] > 0 and x['qty'] is None:
            ratio = pr[-1] / pr[0]
            if abs(ratio - round(ratio)) < .02 and 1 < round(ratio) <= 50:
                it['qty'] = int(round(ratio))  # "2 @ 1.50  3.00"
        return it

    def name_only(x):
        return x is not None and x['letters'] >= 2 and not x['prices']

    def amount_only(x):
        return x is not None and x['letters'] < 2 and bool(x['prices'] or x['qty'])

    for i, x in enumerate(info):
        nxt = info[i + 1] if i + 1 < len(info) else None
        nxt2 = info[i + 2] if i + 2 < len(info) else None
        if x['letters'] >= 2 and x['prices'] == [0.0]:
            pending, wrapping = None, False   # a free add-on or option under an item ("1 NATA DE COCO 0")
            continue
        if x['letters'] < 2:
            d = x['d']
            belongs_below = (d['only'] and nxt is not None and nxt['letters'] >= 2 and nxt['prices']
                             and _fits({'price': nxt['prices'][-1]}, d))
            if pending and not belongs_below and (x['prices'] or x['qty'] or d.get('weight')):
                if x['prices']:
                    pending['price'] = x['prices'][-1]
                _apply(pending, {**d, 'qty': x['qty']})
                items.append(pending)
            elif d['only'] and not belongs_below and items and items[-1]['_row'] == i - 1 and items[-1]['qty'] == 1 and _fits(items[-1], d):
                _apply(items[-1], d)               # "BANANAS 0.73" then "1.24 lb @ 0.59/lb"
            elif d['only'] and (d.get('qty') or d.get('weight')):
                lead = (i, d)                      # "2 @ 0.99" printed above "YOGURT 1.98"
            pending, wrapping = None, False
            continue
        if x['prices'] or not any_price:
            it = new(x, i)
            if lead and lead[0] == i - 1 and _fits(it, lead[1]):
                _apply(it, lead[1])
            items.append(it)
            pending, wrapping = None, False
            continue
        # A name row without a price.
        if pending is not None and wrapping:
            pending['name'] += ' ' + x['name']     # second row of a long name, amount row comes next
            pending['raw'] += ' / ' + x['raw']
            wrapping = False
        elif amount_only(nxt):
            pending = new(x, i)                    # its quantity/price is on the next row
        elif name_only(nxt) and amount_only(nxt2) and len(x['name']) >= 15 and len(nxt['name']) <= len(x['name']):
            pending, wrapping = new(x, i), True    # long name on two rows, then the amount row
        elif items and items[-1]['_row'] == i - 1 and len(x['name'].split()) <= 3:
            items[-1]['name'] += ' ' + x['name']   # long item name wrapped onto a second row
            items[-1]['raw'] += ' / ' + x['raw']
            pending = None
        else:
            pending = None
    if no_prices and len(items) > 2:
        items = items[1:]  # first row of a price-less list is usually the store name
    for it in items:
        it.pop('_row', None)
    return [it for it in items if len(it['name']) >= 2]


def match_food(name: str) -> dict | None:
    if NON_FOOD.search(name):
        return None
    hits = products.search(name, 1, min_score=.8)
    if hits:
        score, p = hits[0]
        return p.as_item(confidence=score * .9, how='product name')
    full = expand(name)
    short = food_query(name)
    for q in dict.fromkeys((short, full)):  # first without the store brand and pack size
        r = estimate_item(q)
        if r['matched'] and r['confidence'] >= .6:
            return {**r, 'source': 'usda', 'expanded': q}
    hits = products.search(full, 1, min_score=.8)
    if hits:
        score, p = hits[0]
        return p.as_item(confidence=score * .85, how='product name (expanded)')
    if len(short.split()) >= 3:  # "turkey breast deli": the last word is often a cut, form or flavour the food list lacks
        q = short.rsplit(' ', 1)[0]
        r = estimate_item(q)
        if r['matched'] and r['confidence'] >= .6:
            return {**r, 'confidence': round(r['confidence'] * .85, 2), 'source': 'usda', 'expanded': q}
    return None


def read_receipt_rows(rows: list[str]) -> dict:
    items = extract_items(rows)
    if not items:
        raise ValueError('No items were found on this receipt. Flatten it, fill the frame and avoid glare.')
    out, total = [], 0.0
    for k, it in enumerate(items):
        food = match_food(it['name'])
        entry = {'id': f'rcpt_{k}', 'line': it['raw'], 'name': it['name'], 'quantity': it['qty'], 'price': it['price'],
                 'isFood': food is not None}
        if it.get('weight'):
            entry.update(weight=it['weight'], weightUnit=it['weightUnit'], unitPrice=it.get('unitPrice'))
        if food:
            entry.update(food=food['name'], portion=food['portion'], grams=food['grams'], calories=food['calories'],
                         proteinG=food['proteinG'], carbsG=food['carbsG'], fatG=food['fatG'], confidence=food['confidence'],
                         source=food.get('source', 'usda'), usdaDescription=food.get('usdaDescription'), barcode=food.get('barcode'))
        out.append(entry)
        total += it['price'] or 0
    foods = [e for e in out if e['isFood']]
    return {'items': out, 'foodItems': len(foods), 'otherItems': len(out) - len(foods),
            'itemsTotal': round(total, 2) if total else None,
            'note': 'Nutrition is per typical serving of each item (not the whole package). Tick what you ate.'}
