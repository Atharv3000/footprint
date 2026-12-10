"""End-to-end test of the nutrition label reader (OCR + parser) on rendered label photos.

Draws US "Nutrition Facts" panels and EU/UK per-100 g tables with random but consistent values,
in several fonts, then degrades them like phone photos (tilt, blur, JPEG, shadow, noise, background)
and checks each field the reader returns. Four sets, each with its own seeds:
  dev (0+) and test (10000+): the original US panels and EU tables; test was never looked at.
  hard-dev (20000+) and hard-test (30000+): two-column US panels (per serving + per container, as packaged +
  as prepared), EU tables in English, German, French, Spanish and English+French with one or two value columns
  in either order, kJ + kcal in three styles, decimal commas, and worse photos (perspective, curved pack, glare,
  noise, lower resolution, tilt up to 10 degrees). hard-test was never looked at while fixing the reader.

Usage: python -m footprint_ai.training.eval_label_reader [--set dev|test|hard-dev|hard-test] [--n 120] [--show 5]
       [--cache DIR]   (--test still means --set test; FOOTPRINT_OCR_THREADS=2 limits OCR threads)
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
FONTS = [f for f in ['arial.ttf', 'arialbd.ttf', 'verdana.ttf', 'tahoma.ttf', 'calibri.ttf', 'segoeui.ttf', 'ARIALN.TTF',
                     'trebuc.ttf'] if (Path('C:/Windows/Fonts') / f).exists()]
BOLD = [f for f in ['arialbd.ttf', 'verdanab.ttf', 'tahomabd.ttf', 'calibrib.ttf', 'segoeuib.ttf', 'ariblk.ttf']
        if (Path('C:/Windows/Fonts') / f).exists()]


def font(name, size):
    return ImageFont.truetype(str(Path('C:/Windows/Fonts') / name), size)


def values(rng: random.Random) -> dict:
    fat = rng.choice([0, .5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 22])
    carbs = rng.choice([0, 1, 2, 4, 6, 8, 10, 12, 15, 17, 19, 22, 24, 27, 30, 33, 37, 41, 45])
    protein = rng.choice([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 24])
    cal = round((9 * fat + 4 * carbs + 4 * protein) * rng.uniform(.95, 1.03) / 10) * 10 if fat + carbs + protein else 0
    sugar = min(carbs, rng.choice([0, 1, 2, 3, 5, 8, 10, 12, 15, 20]))
    fiber = min(carbs - sugar, rng.choice([0, 0, 1, 2, 3, 4, 6]))
    return {'calories': cal, 'fatG': fat, 'satFatG': round(fat * rng.uniform(.1, .5)), 'carbsG': carbs, 'sugarG': sugar,
            'fiberG': fiber, 'proteinG': protein, 'sodiumMg': rng.choice([0, 5, 35, 95, 140, 160, 210, 320, 480, 650]),
            'servingSizeG': rng.choice([28, 30, 40, 52, 55, 85, 113, 150, 240]), 'servingsPerContainer': rng.choice([1, 2, 4, 6, 8, 10, 12])}


def g(v):
    return f'{v:g}g'


def us_panel(v: dict, rng: random.Random) -> Image.Image:
    W = 420
    img = Image.new('RGB', (W, 760), 'white')
    d = ImageDraw.Draw(img)
    reg, bold = rng.choice(FONTS), rng.choice(BOLD)
    y = 12
    d.text((14, y), 'Nutrition Facts', font=font(bold, 38), fill='black'); y += 50
    d.text((14, y), f"{v['servingsPerContainer']} servings per container", font=font(reg, 18), fill='black'); y += 26
    d.text((14, y), 'Serving size', font=font(bold, 20), fill='black')
    d.text((250, y), f"1 cup ({v['servingSizeG']}g)", font=font(bold, 20), fill='black'); y += 30
    d.rectangle((14, y, W - 14, y + 8), fill='black'); y += 14
    d.text((14, y), 'Amount per serving', font=font(bold, 15), fill='black'); y += 18
    d.text((14, y), 'Calories', font=font(bold, 34), fill='black')
    d.text((W - 110, y - 4), str(v['calories']), font=font(bold, 40), fill='black'); y += 50
    d.rectangle((14, y, W - 14, y + 4), fill='black'); y += 10
    d.text((W - 130, y), '% Daily Value*', font=font(bold, 15), fill='black'); y += 22
    rows = [('Total Fat', g(v['fatG']), True, 0), ('Saturated Fat', g(v['satFatG']), False, 20), ('Trans Fat', '0g', False, 20),
            ('Cholesterol', '0mg', True, 0), ('Sodium', f"{v['sodiumMg']}mg", True, 0), ('Total Carbohydrate', g(v['carbsG']), True, 0),
            ('Dietary Fiber', g(v['fiberG']), False, 20), ('Total Sugars', g(v['sugarG']), False, 20), ('Protein', g(v['proteinG']), True, 0)]
    for name, amt, b, ind in rows:
        f1 = font(bold if b else reg, 19)
        d.text((14 + ind, y), name, font=f1, fill='black')
        x = 14 + ind + d.textlength(name + ' ', font=f1)
        d.text((x, y), amt, font=font(reg, 19), fill='black')
        if name != 'Protein':
            d.text((W - 60, y), f"{rng.randint(0, 30)}%", font=font(bold, 19), fill='black')
        y += 28
        d.line((14, y - 4, W - 14, y - 4), fill='black', width=1)
    d.rectangle((6, 6, W - 6, y + 6), outline='black', width=2)
    return img.crop((0, 0, W, y + 14))


def eu_table(v: dict, rng: random.Random) -> Image.Image:
    W = 520
    img = Image.new('RGB', (W, 420), 'white')
    d = ImageDraw.Draw(img)
    reg, bold = rng.choice(FONTS), rng.choice(BOLD)
    f = font(reg, 19)
    y = 12
    d.text((14, y), 'Nutrition', font=font(bold, 24), fill='black'); y += 34
    d.text((14, y), 'Typical values', font=font(bold, 17), fill='black')
    d.text((230, y), 'Per 100g', font=font(bold, 17), fill='black')
    d.text((360, y), f"Per serving ({v['servingSizeG']}g)", font=font(bold, 15), fill='black'); y += 30
    kcal = v['calories']
    rows = [('Energy', f'{round(kcal * 4.184)}kJ / {kcal}kcal'), ('Fat', g(v['fatG'])), ('of which saturates', g(v['satFatG'])),
            ('Carbohydrate', g(v['carbsG'])), ('of which sugars', g(v['sugarG'])), ('Fibre', g(v['fiberG'])),
            ('Protein', g(v['proteinG'])), ('Salt', f"{round(v['sodiumMg'] * 2.5 / 1000, 2):g}g")]
    for name, amt in rows:
        d.text((14, y), name, font=f, fill='black')
        d.text((230, y), amt, font=f, fill='black')
        d.text((380, y), '-', font=f, fill='black')
        y += 30
        d.line((14, y - 5, W - 14, y - 5), fill='gray', width=1)
    return img.crop((0, 0, W, y + 10))


def photo(img: Image.Image, rng: random.Random) -> Image.Image:
    """Make a clean render look like a phone photo of a package."""
    bg = tuple(rng.randint(90, 230) for _ in range(3))
    pad = rng.randint(30, 140)
    canvas = Image.new('RGB', (img.width + 2 * pad, img.height + 2 * pad), bg)
    tint = tuple(rng.randint(225, 255) for _ in range(3))
    tinted = Image.blend(img, Image.new('RGB', img.size, tint), .25) if rng.random() < .6 else img
    canvas.paste(tinted, (pad, pad))
    canvas = canvas.rotate(rng.uniform(-6, 6), resample=Image.BICUBIC, expand=True, fillcolor=bg)
    s = rng.uniform(1.2, 2.6)
    canvas = canvas.resize((int(canvas.width * s), int(canvas.height * s)), Image.BICUBIC)
    if rng.random() < .7:
        canvas = canvas.filter(ImageFilter.GaussianBlur(rng.uniform(.4, 1.6)))
    if rng.random() < .5:  # uneven light
        shade = Image.linear_gradient('L').resize(canvas.size).rotate(rng.choice([0, 90, 180, 270]))
        canvas = Image.composite(canvas, Image.eval(canvas, lambda p: int(p * .7)), shade.point(lambda p: 128 + p // 2))
    import io
    buf = io.BytesIO()
    canvas.save(buf, 'JPEG', quality=rng.randint(45, 85))
    return Image.open(buf).convert('RGB')


# ---------------------------------------------------------------- harder, more realistic labels
# Separate seeds: hard-dev 20000+ (looked at while fixing the reader), hard-test 30000+ (never looked at).
# The old sets (seeds 0+ and 10000+) are untouched: nothing above this line may change.

LANGS = {
    'en': dict(title='Nutrition', typical='Typical values', per100='Per 100g', serving='Per serving ({}g)', energy='Energy',
               fat='Fat', sat='of which saturates', carbs='Carbohydrate', sugar='of which sugars', fiber='Fibre',
               protein='Protein', salt='Salt', comma=False),
    'de': dict(title='Nährwerte', typical='Durchschnittliche Nährwerte', per100='pro 100 g', serving='pro Portion ({} g)',
               energy='Brennwert', fat='Fett', sat='davon gesättigte Fettsäuren', carbs='Kohlenhydrate', sugar='davon Zucker',
               fiber='Ballaststoffe', protein='Eiweiß', salt='Salz', comma=True),
    'fr': dict(title='Valeurs nutritionnelles', typical='Valeurs moyennes', per100='pour 100 g', serving='par portion ({} g)',
               energy='Énergie', fat='Matières grasses', sat='dont acides gras saturés', carbs='Glucides', sugar='dont sucres',
               fiber='Fibres alimentaires', protein='Protéines', salt='Sel', comma=True),
    'es': dict(title='Información nutricional', typical='Valores medios', per100='por 100 g', serving='por porción ({} g)',
               energy='Valor energético', fat='Grasas', sat='de las cuales saturadas', carbs='Hidratos de carbono',
               sugar='de los cuales azúcares', fiber='Fibra alimentaria', protein='Proteínas', salt='Sal', comma=True),
    'en+fr': dict(title='Nutrition / Valeurs nutritionnelles', typical='Typical values', per100='Per 100g', serving='Per serving ({}g)',
                  energy='Energy / Énergie', fat='Fat / Matières grasses', sat='of which saturates / dont saturés',
                  carbs='Carbohydrate / Glucides', sugar='of which sugars / dont sucres', fiber='Fibre / Fibres',
                  protein='Protein / Protéines', salt='Salt / Sel', comma=False),
}


def values_eu(rng: random.Random) -> dict:
    """Per-100 g values with one decimal, as EU tables print them."""
    fat = round(rng.uniform(0, 35), 1) if rng.random() < .85 else rng.choice([0, .1, .5])
    carbs = round(rng.uniform(0, 75), 1)
    protein = round(rng.uniform(0, 26), 1)
    sugar = round(min(carbs, rng.uniform(0, 40)), 1)
    fiber = round(min(carbs - sugar, rng.uniform(0, 9)), 1)
    cal = round((9 * fat + 4 * carbs + 4 * protein + 2 * fiber) * rng.uniform(.97, 1.03))
    salt = round(rng.uniform(0, 2.5), 2)
    return {'calories': cal, 'fatG': fat, 'satFatG': round(fat * rng.uniform(.1, .6), 1), 'carbsG': carbs, 'sugarG': sugar,
            'fiberG': fiber, 'proteinG': protein, 'saltG': salt, 'sodiumMg': salt * 400,
            'servingSizeG': rng.choice([25, 30, 40, 45, 50, 60, 125, 150, 200, 250])}


def us_panel_hard(v: dict, rng: random.Random, kind: str) -> Image.Image:
    """US panel with two value columns: per serving + per container, or as packaged + as prepared."""
    W = 600
    img = Image.new('RGB', (W, 820), 'white')
    d = ImageDraw.Draw(img)
    reg, bold = rng.choice(FONTS), rng.choice(BOLD)
    n = v['servingsPerContainer'] if kind == 'us_dual' else 1
    add = {'calories': 0, 'fatG': 0, 'carbsG': 0, 'proteinG': 0, 'sugarG': 0, 'sodiumMg': 0}
    if kind == 'us_prepared':  # e.g. cereal with 1/2 cup skim milk
        add = {'calories': 40, 'fatG': rng.choice([0, .5, 2.5]), 'carbsG': 6, 'proteinG': 4, 'sugarG': 6, 'sodiumMg': 65}
    c2 = {k: (v[k] * n + add.get(k, 0)) for k in ('calories', 'fatG', 'satFatG', 'carbsG', 'fiberG', 'sugarG', 'proteinG', 'sodiumMg')}
    h1, h2 = ('Per serving', 'Per container') if kind == 'us_dual' else ('As packaged', 'As prepared')
    xa, xb = 300, 455  # the two value columns
    y = 12
    d.text((14, y), 'Nutrition Facts', font=font(bold, 38), fill='black'); y += 50
    d.text((14, y), f"{v['servingsPerContainer']} servings per container", font=font(reg, 18), fill='black'); y += 26
    d.text((14, y), 'Serving size', font=font(bold, 20), fill='black')
    d.text((250, y), f"{rng.choice(['1 cup', '2/3 cup', '1 bar', '3 pieces', '1 pouch'])} ({v['servingSizeG']}g)", font=font(bold, 20), fill='black'); y += 30
    d.rectangle((14, y, W - 14, y + 8), fill='black'); y += 14
    d.text((xa, y), h1, font=font(bold, 16), fill='black')
    d.text((xb, y), h2, font=font(bold, 16), fill='black'); y += 24
    d.text((14, y), 'Calories', font=font(bold, 34), fill='black')
    d.text((xa, y - 2), str(v['calories']), font=font(bold, 38), fill='black')
    d.text((xb, y - 2), f"{c2['calories']:g}", font=font(bold, 38), fill='black'); y += 50
    d.rectangle((14, y, W - 14, y + 4), fill='black'); y += 10
    d.text((xa + 60, y), '% DV*', font=font(bold, 15), fill='black')
    d.text((xb + 60, y), '% DV*', font=font(bold, 15), fill='black'); y += 22
    rows = [('Total Fat', 'fatG', 'g', True, 0), ('Saturated Fat', 'satFatG', 'g', False, 20), ('Trans Fat', None, 'g', False, 20),
            ('Cholesterol', None, 'mg', True, 0), ('Sodium', 'sodiumMg', 'mg', True, 0), ('Total Carbohydrate', 'carbsG', 'g', True, 0),
            ('Dietary Fiber', 'fiberG', 'g', False, 20), ('Total Sugars', 'sugarG', 'g', False, 20), ('Protein', 'proteinG', 'g', True, 0)]
    for name, key, unit, b, ind in rows:
        f1 = font(bold if b else reg, 19)
        d.text((14 + ind, y), name, font=f1, fill='black')
        a1 = f'{v[key]:g}{unit}' if key else '0' + unit
        a2 = f'{c2[key]:g}{unit}' if key else '0' + unit
        d.text((xa, y), a1, font=font(reg, 19), fill='black')
        d.text((xb, y), a2, font=font(reg, 19), fill='black')
        if name not in ('Protein', 'Trans Fat', 'Total Sugars'):
            d.text((xa + 75, y), f"{rng.randint(0, 30)}%", font=font(bold, 19), fill='black')
            d.text((xb + 75, y), f"{rng.randint(0, 60)}%", font=font(bold, 19), fill='black')
        y += 28
        d.line((14, y - 4, W - 14, y - 4), fill='black', width=1)
    d.line((xa - 8, 150, xa - 8, y - 4), fill='black', width=1)
    d.line((xb - 8, 150, xb - 8, y - 4), fill='black', width=1)
    d.rectangle((6, 6, W - 6, y + 6), outline='black', width=2)
    return img.crop((0, 0, W, y + 14))


def eu_table_hard(v: dict, rng: random.Random, lang: str) -> tuple[Image.Image, dict]:
    """EU table: any of 5 languages, one or two value columns (either order), kJ and kcal in 3 styles."""
    L_ = LANGS[lang]
    W = 640
    img = Image.new('RGB', (W, 520), 'white')
    d = ImageDraw.Draw(img)
    reg, bold = rng.choice(FONTS), rng.choice(BOLD)
    f = font(reg, 19)
    size = v['servingSizeG']
    cols = rng.choice(['100', '100', '100+serving', '100+serving', '100+serving', 'serving+100'])
    energy_style = rng.choice(['slash', 'paren', 'two_rows'])
    sp = rng.choice(['', ' '])

    def num(x, nd=1):
        s = f'{round(x, nd):g}'
        return s.replace('.', ',') if L_['comma'] else s

    def cell(key, factor):
        if key == 'saltG':
            return num(v[key] * factor, 2) + sp + 'g'
        return num(v[key] * factor) + sp + 'g'

    factors = {'100': [1], '100+serving': [1, size / 100], 'serving+100': [size / 100, 1]}[cols]
    heads = [L_['per100'] if fc == 1 else L_['serving'].format(size) for fc in factors]
    xs = [330, 480] if len(factors) == 2 else [360]
    y = 12
    d.text((14, y), L_['title'], font=font(bold, 24), fill='black'); y += 34
    d.text((14, y), L_['typical'], font=font(bold, 17), fill='black')
    for x, hd in zip(xs, heads):
        d.text((x, y), hd, font=font(bold, 15 if len(hd) > 12 else 17), fill='black')
    y += 30
    kcal = v['calories']

    def energy_cells(fc):
        kj, kc = f'{round(kcal * 4.184 * fc)}{sp}kJ', f'{round(kcal * fc)}{sp}kcal'
        return {'slash': [f'{kj} / {kc}'], 'paren': [f'{kj} ({kc})'], 'two_rows': [kj, kc]}[energy_style]
    if len(factors) == 2 and energy_style != 'two_rows':
        energy_style = 'two_rows'  # two cells of "1046 kJ / 250 kcal" do not fit side by side
    for line in range(2 if energy_style == 'two_rows' else 1):
        if line == 0:
            d.text((14, y), L_['energy'], font=f, fill='black')
        for x, fc in zip(xs, factors):
            d.text((x, y), energy_cells(fc)[line], font=f, fill='black')
        y += 30 if line == (1 if energy_style == 'two_rows' else 0) else 24
    d.line((14, y - 5, W - 14, y - 5), fill='gray', width=1)
    for name, key in [('fat', 'fatG'), ('sat', 'satFatG'), ('carbs', 'carbsG'), ('sugar', 'sugarG'), ('fiber', 'fiberG'),
                      ('protein', 'proteinG'), ('salt', 'saltG')]:
        d.text((14 + (12 if name in ('sat', 'sugar') else 0), y), L_[name], font=f, fill='black')
        for x, fc in zip(xs, factors):
            d.text((x, y), cell(key, fc), font=f, fill='black')
        y += 30
        d.line((14, y - 5, W - 14, y - 5), fill='gray', width=1)
    return img.crop((0, 0, W, y + 10)), {'has_serving': len(factors) == 2, 'cols': cols, 'energy': energy_style}


def _perspective(img: Image.Image, rng: random.Random, amount: float, bg) -> Image.Image:
    import numpy as np
    w, h = img.size
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    dst = [(x + rng.uniform(-amount, amount) * w, y + rng.uniform(-amount, amount) * h) for x, y in src]
    A, b = [], []
    for (xs_, ys_), (xd, yd) in zip(src, dst):  # coefficients map output (dst) -> input (src)
        A.append([xd, yd, 1, 0, 0, 0, -xs_ * xd, -xs_ * yd]); b.append(xs_)
        A.append([0, 0, 0, xd, yd, 1, -ys_ * xd, -ys_ * yd]); b.append(ys_)
    co = np.linalg.solve(np.array(A, dtype=float), np.array(b, dtype=float))
    return img.transform((w, h), Image.PERSPECTIVE, tuple(co), Image.BICUBIC, fillcolor=bg)


def _curve(img: Image.Image, rng: random.Random, bg) -> Image.Image:
    """Bend like a bag or a can: text rows bow (up to ~5% of the width) and the sides are squeezed."""
    import math
    w, h = img.size
    bow = rng.uniform(.015, .05) * w * rng.choice([-1, 1])
    squeeze = rng.uniform(.0, .5)  # 0 = flat, larger = more cylinder-like
    n = 24
    mesh = []
    u = lambda t: .5 + math.asin((2 * t - 1) * math.sin(squeeze * math.pi / 2)) / (squeeze * math.pi) if squeeze > 1e-3 else t  # noqa: E731
    dy = lambda t: bow * (1 - (2 * t - 1) ** 2)  # noqa: E731
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        x0, x1 = int(t0 * w), int(t1 * w)
        s0, s1 = u(t0) * w, u(t1) * w
        mesh.append(((x0, 0, x1, h), (s0, dy(t0), s0, h + dy(t0), s1, h + dy(t1), s1, dy(t1))))
    return img.transform((w, h), Image.MESH, mesh, Image.BICUBIC, fillcolor=bg)


def photo_hard(img: Image.Image, rng: random.Random) -> Image.Image:
    """A worse phone photo: more tilt, perspective, a curved surface, glare, low resolution, noise."""
    import io
    bg = tuple(rng.randint(60, 235) for _ in range(3))
    pad = rng.randint(40, 150)
    canvas = Image.new('RGB', (img.width + 2 * pad, img.height + 2 * pad), bg)
    tint = tuple(rng.randint(215, 255) for _ in range(3))
    tinted = Image.blend(img, Image.new('RGB', img.size, tint), .3) if rng.random() < .7 else img
    canvas.paste(tinted, (pad, pad))
    if rng.random() < .5:
        canvas = _curve(canvas, rng, bg)
    if rng.random() < .6:
        canvas = _perspective(canvas, rng, rng.uniform(.02, .07), bg)
    canvas = canvas.rotate(rng.uniform(-10, 10), resample=Image.BICUBIC, expand=True, fillcolor=bg)
    s = rng.uniform(.8, 2.0)  # the old set used 1.2-2.6
    canvas = canvas.resize((int(canvas.width * s), int(canvas.height * s)), Image.BICUBIC)
    if rng.random() < .7:
        canvas = canvas.filter(ImageFilter.GaussianBlur(rng.uniform(.4, 1.5)))
    if rng.random() < .5:  # uneven light
        shade = Image.linear_gradient('L').resize(canvas.size).rotate(rng.choice([0, 90, 180, 270]))
        canvas = Image.composite(canvas, Image.eval(canvas, lambda p: int(p * .65)), shade.point(lambda p: 128 + p // 2))
    if rng.random() < .45:  # glare patch from a shiny wrapper
        gw, gh = int(canvas.width * rng.uniform(.12, .35)), int(canvas.height * rng.uniform(.08, .25))
        mask = Image.new('L', canvas.size, 0)
        cx, cy = rng.randint(0, canvas.width), rng.randint(0, canvas.height)
        ImageDraw.Draw(mask).ellipse((cx - gw, cy - gh, cx + gw, cy + gh), fill=int(255 * rng.uniform(.45, .85)))
        mask = mask.filter(ImageFilter.GaussianBlur(max(gw, gh) * .45))
        canvas = Image.composite(Image.new('RGB', canvas.size, 'white'), canvas, mask)
    if rng.random() < .4:  # sensor noise
        noise = Image.effect_noise(canvas.size, rng.uniform(6, 18)).convert('RGB')
        canvas = Image.blend(canvas, noise, .12)
    buf = io.BytesIO()
    canvas.save(buf, 'JPEG', quality=rng.randint(35, 80))
    return Image.open(buf).convert('RGB')


HARD_KINDS = ['us', 'us_dual', 'us_dual', 'us_prepared', 'eu_en', 'eu_de', 'eu_fr', 'eu_es', 'eu_en+fr', 'eu_de']


def hard_label(seed: int) -> tuple[Image.Image, dict, str]:
    """One hard label: (photo, wanted fields, kind). The wanted values are the per-serving column on US panels
    and the per-100 g column on EU tables (with the serving size when the table prints one)."""
    rng = random.Random(seed)
    kind = rng.choice(HARD_KINDS)
    if kind.startswith('us'):
        v = values(rng)
        img = us_panel(v, rng) if kind == 'us' else us_panel_hard(v, rng, kind)
        want = {k: v[k] for k in ('calories', 'fatG', 'satFatG', 'carbsG', 'sugarG', 'fiberG', 'proteinG', 'sodiumMg', 'servingSizeG')}
        want['basis'] = 'perServing'
    else:
        v = values_eu(rng)
        img, info = eu_table_hard(v, rng, kind[3:])
        want = {k: v[k] for k in ('calories', 'fatG', 'satFatG', 'carbsG', 'sugarG', 'fiberG', 'proteinG', 'sodiumMg')}
        if info['has_serving']:
            want['servingSizeG'] = v['servingSizeG']
        want['basis'] = 'per100g'
        kind += ':' + info['cols']
    return photo_hard(img, rng), want, kind


SETS = {'dev': (0, 'old'), 'test': (10000, 'old'), 'hard-dev': (20000, 'hard'), 'hard-test': (30000, 'hard')}
KEYS = ['calories', 'fatG', 'carbsG', 'proteinG', 'sugarG', 'fiberG', 'sodiumMg', 'servingSizeG']
HARD_KEYS = KEYS + ['satFatG', 'basis']


def make(set_name: str, i: int) -> tuple[Image.Image, dict, str]:
    """Label number i of a set: (photo, wanted fields, kind)."""
    base, style = SETS[set_name]
    if style == 'hard':
        return hard_label(base + i)
    rng = random.Random(base + i)
    v = values(rng)
    eu = rng.random() < .35
    img = photo((eu_table if eu else us_panel)(v, rng), rng)
    want = {k: v[k] for k in KEYS}
    if eu:
        want['sodiumMg'] = round(v['sodiumMg'] * 2.5 / 1000, 2) * 400
    return img, want, 'EU' if eu else 'US'


def right(k: str, got: dict, want: dict, hard: bool) -> bool:
    if k not in got:
        return False
    if k == 'basis':
        return got[k] == want[k]
    # the old sets print whole grams; the hard EU tables print one decimal, so they need a tighter check
    return abs(got[k] - want[k]) <= max(.06 if hard else .51, .02 * want[k])


def ocr_raw(set_name: str, i: int, cache: Path | None):
    """(raw OCR boxes, wanted fields, kind) for one label, cached on disk so that parsers can be compared
    on identical OCR output and re-scored without running OCR again."""
    import pickle
    from footprint_ai import ocr
    f = cache / f'{set_name}_{i}.pkl' if cache else None
    if f and f.exists():
        return pickle.loads(f.read_bytes())
    img, want, kind = make(set_name, i)
    out = (ocr.detect(img), want, kind)
    if f:
        cache.mkdir(parents=True, exist_ok=True)
        f.write_bytes(pickle.dumps(out))
    return out


def run(n: int, set_name: str, show: int, cache: Path | None = None, text_fn=None, reader=None, only: str = '') -> dict:
    """Score one set. `text_fn(raw) -> str` and `reader(text) -> dict` default to the current code;
    passing older versions scores them on the same OCR boxes."""
    from footprint_ai import ocr
    from footprint_ai.label import read_label_text
    text_fn = text_fn or (lambda raw: '\n'.join(ocr.row_text(r) for r in ocr.rows(ocr.layout(raw), bend=True)))
    reader = reader or read_label_text
    base, style = SETS[set_name]
    hard = style == 'hard'
    keys = HARD_KEYS if hard else KEYS
    hit = {k: 0 for k in keys}
    tot = {k: 0 for k in keys}
    by_kind: dict = {}
    all_ok = macros = errors = count = 0
    for i in range(n):
        raw, want, kind = ocr_raw(set_name, i, cache)
        if only and only not in kind:
            continue
        count += 1
        text = text_fn(raw)
        try:
            r = reader(text)
            got = r['fields']
        except ValueError:
            got, r = {}, {'macrosAgree': False}
            errors += 1
        good = True
        for k in keys:
            if k not in want:
                continue
            tot[k] += 1
            ok = right(k, got, want, hard)
            hit[k] += ok
            good &= ok
        all_ok += good
        kk = kind.split(':')[0]
        by_kind.setdefault(kk, [0, 0])
        by_kind[kk][0] += good
        by_kind[kk][1] += 1
        macros += bool(r.get('macrosAgree'))
        if not good and show > 0:
            show -= 1
            bad = [k for k in keys if k in want and not right(k, got, want, hard)]
            print(f'--- seed {base + i} ({kind}) WRONG {bad}\n want', want, '\n got', got, '\n' + text[:900])
    res = {'set': set_name, 'labels': count, 'all_fields_right': round(all_ok / max(count, 1), 3),
           'per_field': {k: round(hit[k] / max(tot[k], 1), 3) for k in keys}, 'macros_agree': round(macros / max(count, 1), 3),
           'no_calories_found': errors}
    if hard:
        res['by_kind'] = {k: f'{a}/{b}' for k, (a, b) in sorted(by_kind.items())}
    return res


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--n', type=int, default=120)
    ap.add_argument('--test', action='store_true', help='old held-out set (same as --set test)')
    ap.add_argument('--set', default='', choices=[''] + list(SETS))
    ap.add_argument('--show', type=int, default=0)
    ap.add_argument('--only', default='', help='only labels whose kind contains this text (hard sets)')
    ap.add_argument('--cache', default='', help='folder for cached OCR boxes (re-scoring then needs no OCR)')
    a = ap.parse_args()
    name = a.set or ('test' if a.test else 'dev')
    print(json.dumps(run(a.n, name, a.show, Path(a.cache) if a.cache else None, only=a.only), indent=1, ensure_ascii=False))
