"""Receipt reader: item rows, quantities, weights, discounts and till abbreviations."""
from footprint_ai.receipt import _glued_qty, clean_name, detail, expand, extract_items, food_query, match_food, prices


def names(items):
    return [i['name'] for i in items]


def test_quantity_formats():
    items = extract_items(['WARUNG', '2 x Nasi Goreng 30,000', 'Es Teh x2 10,000', '3 Bakso 45,000', '2 [MD] SOFT STEAMED CAKE 20,000',
                           'Subtotal 105,000'])
    assert names(items) == ['Nasi Goreng', 'Es Teh', 'Bakso', '[MD] SOFT STEAMED CAKE']
    assert [i['qty'] for i in items] == [2, 2, 3, 2]


def test_count_and_weight_rows():
    assert detail('1.24 lb @ 2.99/lb') == {'weight': 1.24, 'unit': 'lb', 'unit_price': 2.99, 'only': True}
    d = detail('3 @ 2/5.00')
    assert d['qty'] == 3 and d['unit_price'] == 2.5 and d['only']
    d = detail('2 AT 1 FOR 0.99 1.98')
    assert d['qty'] == 2 and d['unit_price'] == .99 and d['total'] == 1.98 and d['only']
    assert not detail('BANANAS 1.24')['only']
    rows = ['FRESH MARKET', 'BANANAS 0.73 F', '1.24 lb @ 0.59 /lb', '2 @ 0.99', 'YOPLAIT YGRT 1.98 F',
            'CHKN BRST 2.31 lb @ 3.99/lb 9.22 F', 'SUBTOTAL 11.93', 'TOTAL 11.93']
    items = extract_items(rows)
    assert names(items) == ['BANANAS', 'YOPLAIT YGRT', 'CHKN BRST']
    ban, yog, chk = items
    assert (ban['qty'], ban['price'], ban['weight'], ban['weightUnit'], ban['unitPrice']) == (1, .73, 1.24, 'lb', .59)
    assert (yog['qty'], yog['price']) == (2, 1.98)          # the "2 @ 0.99" row is printed above its item
    assert (chk['qty'], chk['price'], chk['weight']) == (1, 9.22, 2.31)


def test_barcodes_and_weight_row_under_the_name():
    assert prices('GV WHL MLK 007874235186 F 3.48 N') == [3.48]
    items = extract_items(['WALMART', 'GV WHL MLK 007874235186 F 3.48 N', 'BANANAS 000000004011KF', '2.30 lb @ 1 lb /0.58 1.33 N',
                           'SUBTOTAL 4.81', 'TOTAL 4.81'])
    assert names(items) == ['GV WHL MLK', 'BANANAS']
    assert items[1]['price'] == 1.33 and items[1]['weight'] == 2.3 and items[1]['unitPrice'] == .58


def test_discounts_voids_tax_and_tips_are_not_items():
    rows = ['CITY GROCER', 'MILK 3.49', 'MEMBER SAVINGS -0.50', 'BREAD 2.99', 'STORE COUPON 1.00-', 'VOID CHIPS 3.99', 'EGGS 4.29',
            'SUBTOTAL 9.27', 'TAX 0.40', 'TIP 2.00', 'TOTAL 11.67', 'VISA 11.67', 'CHANGE 0.00']
    assert names(extract_items(rows)) == ['MILK', 'BREAD', 'EGGS']


def test_column_heading_and_quantity_column():
    items = extract_items(['CORNER CAFE', 'ITEM QTY PRICE', 'Latte 2 9.00', 'Bagel 1 3.50', 'Muffin 1 3.25', 'TOTAL 15.75'])
    assert [(i['name'], i['qty']) for i in items] == [('Latte', 2), ('Bagel', 1), ('Muffin', 1)]


def test_amounts_on_their_own_row():
    below = extract_items(['Cap Cay', 'Nasi Cap Cay Porsi Besar', '65.000 65.000', 'Teh Tawar', '2 4.000 8.000', 'Subtotal Rp 73.000'])
    assert [(i['name'], i['qty'], i['price']) for i in below] == [('Nasi Cap Cay Porsi Besar', 1, 65000.0), ('Teh Tawar', 2, 8000.0)]
    above = extract_items(['1 35.000 Rp35.000', 'NASI GOR SFD TLR', '2 3.000 Rp6.000', 'ES TEH TAWAR', 'TOTAL RP41.000'])
    assert [(i['name'], i['qty'], i['price']) for i in above] == [('NASI GOR SFD TLR', 1, 35000.0), ('ES TEH TAWAR', 2, 6000.0)]
    wrapped = extract_items(['Bakery Aneka Sisir banana,Pizza', 'mer,Daging,abon', '2 7,000 14,000', 'TOTAL 14,000'])
    assert [(i['name'], i['qty']) for i in wrapped] == [('Bakery Aneka Sisir banana,Pizza mer,Daging,abon', 2)]
    assert _glued_qty([227000.0, 54000.0]) == 2            # "2 27,000 54,000" read as "227,000 54,000"


def test_free_add_ons_and_modifiers_are_skipped():
    items = extract_items(['1 [REG] BLACK SAKURA 45,455', '1 NATA DE COCO 0', ':-KAKE UDON 1 0', '+ extra cheese', 'EBI TEMPURA 1 13,636',
                           'Sub Total 59,091'])
    assert names(items) == ['[REG] BLACK SAKURA', 'EBI TEMPURA']
    assert clean_name('KITSUNE UDON (KIDS) 1 28,182') == 'KITSUNE UDON (KIDS)'


def test_item_codes_and_separate_amount_row():
    items = extract_items(['5001-Corn Flakes Cookies', 'Rp.56.000 x1 Rp.56.000', '5003-Chokoreto Cookies', 'Rp.62.000 x2 Rp.124.000',
                           'Total Item: 3', 'Total. Rp.180.000'])
    assert [(i['qty'], i['price']) for i in items] == [(1, 56000.0), (2, 124000.0)]
    assert 'Corn Flakes Cookies' in items[0]['name']


def test_store_brand_and_pack_size_are_dropped_for_matching():
    assert food_query('GV WHL MLK 1GAL') == 'whole milk'
    assert food_query('KS ORG EGGS 24CT') == 'organic eggs'
    assert food_query('KRO 2% MLK HG') == 'milk reduced fat'
    assert food_query('LG EGGS DZ') == 'large eggs'
    assert expand('BNLS SKNLS CHKN THGH') == 'boneless skinless chicken thighs'
    assert expand('SLMN FLT') == 'salmon fillet'


def test_grocery_lines_match_foods():
    def desc(line):
        m = match_food(line)
        return ((m or {}).get('usdaDescription') or (m or {}).get('name') or '').lower()
    assert 'milk, whole' in desc('GV WHL MLK 1GAL')
    assert 'reduced fat' in desc('KRO 2% MLK HG')
    assert 'egg' in desc('KS ORG EGGS 24CT') and 'egg' in desc('LG EGGS DZ')
    assert 'thigh' in desc('BNLS SKNLS CHKN THGH')
    assert 'hamburger' in desc('HMBGR BN 8CT')
    assert 'turkey' in desc('TKY BRST DLI')
    assert 'potato' in desc('RUSS POT 5LB') and 'onion' in desc('YEL ONN 3LB')
    assert match_food('TIDE DETERGENT') is None and match_food('PAPER TOWELS') is None
