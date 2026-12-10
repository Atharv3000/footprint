"""Nutrition label parser and the OCR row layout it relies on (text and geometry only: no OCR model is run)."""
from __future__ import annotations

from footprint_ai import ocr
from footprint_ai.label import parse_label, read_label_text

US_DUAL = """Nutrition Facts
8 servings per container
Serving size 1 cup (40g)
Per serving Per container
Calories 70 560
% DV* % DV*
Total Fat 0g 0% 0g 0%
Saturated Fat 0g 0% 0g 0%
Sodium 210mg 9% 1680mg 73%
Total Carbohydrate 15g 5% 120g 44%
Dietary Fiber 6g 21% 48g 171%
Total Sugars 2g 16g
Protein 3g 24g"""

DE_100_FIRST = """Nährwerte
Durchschnittliche Nährwerte pro 100 g pro Portion (30 g)
Brennwert 2029 kJ 609 kJ
485 kcal 146 kcal
Fett 22,1 g 6,6 g
davon gesättigte Fettsäuren 10,6 g 3,2 g
Kohlenhydrate 67,1 g 20,1 g
davon Zucker 1,6 g 0,5 g
Ballaststoffe 4,8 g 1,4 g
Eiweiß 1,6 g 0,5 g
Salz 1,67 g 0,5 g"""

DE_SERVING_FIRST = """Nährwerte
Durchschnittliche Nährwerte pro Portion (125 g) pro 100 g
Brennwert 1318 kJ 1054 kJ
315 kcal 252 kcal
Fett 24,8 g 19,8 g
davon gesättigte Fettsäuren 11,5 g 9,2g
Kohlenhydrate 6,6 g 5,3g
davon Zucker 6,6 g 5,3g
Ballaststoffe 0g 0g
Eiweiß 17,4g 13,9g
Salz 1,06 g 0,85 g"""


def test_us_two_column_panel_reads_the_per_serving_column():
    n = parse_label(US_DUAL)
    assert n['basis'] == 'perServing' and n['servingSizeG'] == 40 and n['servingsPerContainer'] == 8
    assert (n['calories'], n['fatG'], n['carbsG'], n['proteinG']) == (70, 0, 15, 3)
    assert n['sodiumMg'] == 210 and n['fiberG'] == 6 and n['sugarG'] == 2
    assert read_label_text(US_DUAL)['macrosAgree']


def test_as_prepared_column_is_ignored():
    n = parse_label('Nutrition Facts\nServing size 1 cup (30g)\nAs packaged As prepared\nCalories 110 150\n'
                    'Total Fat 1g 2% 1.5g 2%\nTotal Carbohydrate 24g 9% 30g 11%\nProtein 2g 6g')
    assert (n['calories'], n['fatG'], n['carbsG'], n['proteinG']) == (110, 1, 24, 2)


def test_german_table_with_two_columns_and_energy_on_two_rows():
    n = parse_label(DE_100_FIRST)
    assert n['basis'] == 'per100g' and n['servingSizeG'] == 30
    assert (n['calories'], n['fatG'], n['satFatG'], n['carbsG'], n['sugarG']) == (485, 22.1, 10.6, 67.1, 1.6)
    assert (n['fiberG'], n['proteinG'], n['saltG'], n['sodiumMg']) == (4.8, 1.6, 1.67, 668)
    r = read_label_text(DE_100_FIRST)
    assert r['macrosAgree'] and r['perServing']['calories'] == 145.5


def test_serving_column_printed_first_is_told_apart_by_the_serving_size():
    n = parse_label(DE_SERVING_FIRST)
    assert n['basis'] == 'per100g' and n['servingSizeG'] == 125
    assert (n['calories'], n['fatG'], n['satFatG'], n['carbsG'], n['proteinG'], n['sodiumMg']) == (252, 19.8, 9.2, 5.3, 13.9, 340)


def test_serving_column_first_without_a_serving_size_uses_the_header_order():
    n = parse_label('Per serving Per 100g\nEnergy 300 kJ 1000 kJ\n72 kcal 239 kcal\nFat 3g 10g\nCarbohydrate 6g 20g\nProtein 1.5g 5g')
    assert 'servingSizeG' not in n
    assert (n['calories'], n['fatG'], n['carbsG'], n['proteinG']) == (239, 10, 20, 5)


def test_french_and_spanish_names():
    fr = parse_label('Valeurs nutritionnelles\nValeurs moyennes pour 100 g\nÉnergie 2423 kJ (579 kcal)\nMatières grasses 34,3 g\n'
                     'dont acides gras saturés 19,2 g\nGlucides 53,9 g\ndont sucres 38,2 g\nFibres alimentaires 2,2 g\nProtéines 10,2 g\nSel 1,55 g')
    assert fr['basis'] == 'per100g'
    assert (fr['calories'], fr['fatG'], fr['satFatG'], fr['carbsG'], fr['sugarG'], fr['fiberG'], fr['proteinG'], fr['sodiumMg']) == \
        (579, 34.3, 19.2, 53.9, 38.2, 2.2, 10.2, 620)
    es = parse_label('Información nutricional\nValores medios por 100 g\nValor energético 1979 kJ / 473 kcal\nGrasas 32,4 g\n'
                     'de las cuales saturadas 17,3 g\nHidratos de carbono 38,6 g\nde los cuales azúcares 9,1 g\nFibra alimentaria 6 g\n'
                     'Proteinas 5,4 g\nSal 1,76 g')
    assert (es['calories'], es['fatG'], es['satFatG'], es['carbsG'], es['sugarG'], es['fiberG'], es['proteinG'], es['sodiumMg']) == \
        (473, 32.4, 17.3, 38.6, 9.1, 6, 5.4, 704)


def test_ocr_without_accents_and_with_b_for_sharp_s():
    n = parse_label('pro 100 g\nBrennwert 598kJ (143kcal)\nFett 0,1 g\ndavon gesattigte Fettsauren 0g\nKohlenhydrate 28,2 g\nEiweiB 6,4 g')
    assert (n['calories'], n['fatG'], n['satFatG'], n['carbsG'], n['proteinG']) == (143, .1, 0, 28.2, 6.4)


def test_kilojoules_alone_give_the_calories():
    n = parse_label('Per 100g\nEnergy 1046 kJ\nFat 12g\nCarbohydrate 30g\nProtein 5g')
    assert n['basis'] == 'per100g' and n['calories'] == 250


def _slanted_table() -> list[ocr.Line]:
    """Five rows of name + value on a photo taken at an angle: every row climbs 0.1 px per px."""
    lines = []
    for i in range(5):
        cy = 100 + 40 * i
        lines.append(ocr.Line(f'name{i}', .9, 0, cy - 10, 200, cy + 10, .1))
        lines.append(ocr.Line(f'{i}g', .9, 400, cy + 22, 440, cy + 42))  # 320 px to the right: 32 px lower
    return lines


def test_rows_follow_slanted_lines_when_asked():
    lines = _slanted_table()
    flat = [ocr.row_text(r) for r in ocr.rows(lines)]
    assert 'name0 0g' not in flat  # the default layout pairs each value with the next row's name
    bent = [ocr.row_text(r) for r in ocr.rows(lines, bend=True)]
    assert bent == [f'name{i} {i}g' for i in range(5)]


def test_rows_default_is_unchanged_for_flat_text():
    lines = [ocr.Line(t, .9, x, y, x + 80, y + 20) for t, x, y in [('a', 0, 0), ('1', 300, 2), ('b', 0, 40), ('2', 300, 41)]]
    assert [ocr.row_text(r) for r in ocr.rows(lines)] == ['a 1', 'b 2']
    assert [ocr.row_text(r) for r in ocr.rows(lines, bend=True)] == ['a 1', 'b 2']
