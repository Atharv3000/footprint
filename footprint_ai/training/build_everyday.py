"""Everyday foods the dish list lacks (fruit, eggs, toast, plain meats, drinks, snacks...) -> data/everyday_foods.json.

Each name is resolved by the nutrition engine (USDA food + its default serving), the same way typed meals are,
so a photo of a banana and the text "1 banana" give the same numbers. Run from the repo root:
    python -m footprint_ai.training.build_everyday
Names the engine cannot match with confidence are skipped and printed.
"""
import json
from pathlib import Path

from footprint_ai.nutrition import estimate_meal

ROOT = Path(__file__).resolve().parents[1]

# label shown in the app | what to ask the nutrition engine (defaults to "1 <label>")
FOODS = """
Banana|1 banana
Apple|1 apple
Orange|1 orange
Strawberries|1 cup strawberries
Blueberries|1 cup blueberries
Grapes|1 cup grapes
Watermelon|1 slice watermelon
Mango|1 mango
Pineapple|1 cup pineapple
Avocado|half an avocado
Pear|1 pear
Peach|1 peach
Kiwi|1 kiwi
Raspberries|1 cup raspberries
Cherries|1 cup cherries
Cantaloupe|1 cup cantaloupe
Grapefruit|half a grapefruit
Lemon|1 lemon
Pomegranate|1 pomegranate
Fruit salad|1 cup fruit salad
Dates|3 dates
Tomato|1 tomato
Cucumber|1 cup cucumber
Carrots|1 cup carrots
Broccoli|1 cup broccoli
Spinach|1 cup spinach
Bell pepper|1 bell pepper
Sweet corn|1 ear corn
Green beans|1 cup green beans
Peas|1 cup peas
Cauliflower|1 cup cauliflower
Asparagus|6 spears asparagus
Mushrooms|1 cup mushrooms
Sweet potato|1 sweet potato
Mashed potatoes|1 cup mashed potatoes
Boiled potatoes|1 cup boiled potatoes
Roasted vegetables|1 cup roasted vegetables
Green salad|1 bowl green salad
Garden salad|1 bowl garden salad
Chicken salad|1 cup chicken salad
Coleslaw|1 cup coleslaw
Scrambled eggs|2 scrambled eggs
Fried egg|1 fried egg
Boiled egg|1 boiled egg
Poached egg|1 poached egg
Toast|2 slices toast
Buttered toast|2 slices toast with butter
Avocado toast|1 slice avocado toast
Peanut butter toast|1 slice toast with peanut butter
Bread|2 slices bread
Bagel|1 bagel
Bagel with cream cheese|1 bagel with cream cheese
Croissant|1 croissant
Muffin|1 muffin
Blueberry muffin|1 blueberry muffin
English muffin|1 english muffin
Oatmeal|1 bowl oatmeal
Cereal with milk|1 bowl cereal with milk
Granola|1 cup granola
Yogurt|1 cup yogurt
Greek yogurt|1 cup greek yogurt
Yogurt with berries|1 cup yogurt with berries
Cottage cheese|1 cup cottage cheese
Bacon|3 slices bacon
Breakfast sausage|2 sausage links
Hash browns|1 cup hash browns
French toast|2 slices french toast
Crepes|2 crepes
Smoothie|1 smoothie
Protein shake|1 protein shake
Coffee|1 cup coffee
Latte|1 latte
Cappuccino|1 cappuccino
Iced coffee|1 iced coffee
Tea|1 cup tea
Milk|1 glass milk
Orange juice|1 glass orange juice
Apple juice|1 glass apple juice
Soda|1 can cola
Beer|1 beer
Red wine|1 glass red wine
Hot chocolate|1 cup hot chocolate
Milkshake|1 milkshake
Grilled chicken breast|1 grilled chicken breast
Roast chicken|1 serving roast chicken
Chicken thigh|1 chicken thigh
Chicken drumstick|1 chicken drumstick
Chicken nuggets|6 chicken nuggets
Chicken tenders|3 chicken tenders
Fried chicken|2 pieces fried chicken
Rotisserie chicken|1 serving rotisserie chicken
Turkey breast|1 serving turkey breast
Ground beef|1 serving ground beef
Meatballs|4 meatballs
Pork chop|1 pork chop
Ham|2 slices ham
Grilled salmon|150 g cooked salmon
Baked cod|150 g cooked cod
Tuna|1 can tuna
Grilled shrimp|6 shrimp
Fish fillet|1 fish fillet
Tofu|1 serving tofu
Lentils|1 cup lentils
Black beans|1 cup black beans
Baked beans|1 cup baked beans
Chickpeas|1 cup chickpeas
Dal|1 cup cooked lentils
Brown rice|1 cup brown rice
Rice and beans|1 cup rice and beans
Chicken and rice|1 plate chicken and rice
Quinoa|1 cup quinoa
Couscous|1 cup couscous
Pasta with tomato sauce|1 plate pasta with tomato sauce
Buttered noodles|1 cup buttered noodles
Instant noodles|1 pack instant noodles
Macaroni salad|1 cup macaroni salad
Potato salad|1 cup potato salad
Pasta salad|1 cup pasta salad
Naan|1 naan
Roti|2 roti
Chapati|2 chapati
Pita bread|1 pita
Tortilla|1 tortilla
Biryani|1 plate chicken biryani
Chicken curry|1 bowl chicken curry
Butter chicken|1 bowl butter chicken
Chana masala|1 cup chickpea curry
Palak paneer|1 bowl palak paneer
Paneer tikka|1 serving paneer tikka
Dosa|1 dosa
Idli|3 steamed rice cakes
Stir-fried vegetables|1 cup stir fried vegetables
Chicken stir-fry|1 plate chicken stir fry
Beef stir-fry|1 plate beef stir fry
Chow mein|1 plate chow mein
Lo mein|1 plate lo mein
Fried noodles|1 plate fried noodles
Spring rolls|2 spring rolls
Egg roll|1 egg roll
Chicken soup|1 bowl chicken soup
Chicken noodle soup|1 bowl chicken noodle soup
Tomato soup|1 bowl tomato soup
Vegetable soup|1 bowl vegetable soup
Lentil soup|1 bowl lentil soup
Chili|1 bowl chili
Beef stew|1 bowl beef stew
Turkey sandwich|1 turkey sandwich
Ham sandwich|1 ham sandwich
Chicken sandwich|1 chicken sandwich
Tuna sandwich|1 tuna sandwich
Egg sandwich|1 egg sandwich
Peanut butter and jelly sandwich|1 peanut butter and jelly sandwich
BLT sandwich|1 blt sandwich
Sub sandwich|1 sub sandwich
Chicken wrap|1 chicken wrap
Cheeseburger|1 cheeseburger
Veggie burger|1 veggie burger
Chicken burger|1 chicken burger
Pepperoni pizza|2 slices pepperoni pizza
Cheese pizza|2 slices cheese pizza
Burrito bowl|1 burrito bowl
Chicken quesadilla|1 chicken quesadilla
Macaroni and cheese|1 cup macaroni and cheese
Meatloaf|1 slice meatloaf
Sausage roll|1 sausage roll
Corn dog|1 corn dog
Onion rings|1 serving onion rings
Sweet potato fries|1 serving sweet potato fries
Potato chips|1 bag potato chips
Tortilla chips|1 serving tortilla chips
Popcorn|3 cups popcorn
Pretzels|1 serving pretzels
Crackers|6 crackers
Cheese|2 slices cheese
Cheese cubes|1 oz cheese
String cheese|1 string cheese
Almonds|1 oz almonds
Mixed nuts|1 oz mixed nuts
Peanuts|1 oz peanuts
Cashews|1 oz cashews
Trail mix|1 oz trail mix
Peanut butter|2 tbsp peanut butter
Hummus with pita|1 serving hummus with pita
Granola bar|1 granola bar
Protein bar|1 protein bar
Chocolate bar|1 chocolate bar
Dark chocolate|1 oz dark chocolate
Chocolate chip cookie|1 chocolate chip cookie
Cookies|2 cookies
Brownie|1 brownie
Donut|1 donut
Cinnamon roll|1 cinnamon roll
Banana bread|1 slice banana bread
Pound cake|1 slice pound cake
Vanilla ice cream|1 scoop vanilla ice cream
Frozen yogurt|1 cup frozen yogurt
Candy|1 serving candy
Gummy bears|1 serving gummy bears
Jelly|1 cup jello
Pudding|1 cup pudding
Rice pudding|1 cup rice pudding
Apple sauce|1 cup applesauce
Dried fruit|1 oz dried fruit
Raisins|1 oz raisins
Olives|10 olives
Pickles|1 pickle
Edamame|1 cup edamame
Seaweed salad|1 cup seaweed salad
Kimchi|1 cup kimchi
Rice cakes|2 rice cakes
Energy drink|1 can energy drink
Sports drink|1 bottle sports drink
Water|1 glass water
Artichoke|1 artichoke
Cabbage|1 cup cabbage
Zucchini|1 cup zucchini
Radishes|1 cup radishes
Butternut squash|1 cup butternut squash
Pumpkin|1 cup pumpkin
Coconut|1 cup coconut meat
Figs|2 figs
Lettuce|1 cup lettuce
Onion|1 onion
Potato|1 potato
Eggplant|1 cup eggplant
Celery|1 cup celery
Kale|1 cup kale
Beets|1 cup beets
Corn on the cob|1 ear corn
Plum|1 plum
Nectarine|1 nectarine
Apricots|2 apricots
Lime|1 lime
Papaya|1 cup papaya
Blackberries|1 cup blackberries
Clementine|1 clementine
Honeydew melon|1 cup honeydew
White wine|1 glass white wine
Fruit juice|1 cup fruit juice
Lemonade|1 cup lemonade
Iced tea|1 cup iced tea
Slice of cake|1 slice cake
Shrimp|3 oz shrimp
Lobster|3 oz lobster
Crab|3 oz crab
Salmon fillet|1 salmon fillet
Sausages|2 sausages
Meatballs|4 meatballs
White rice|1 cup white rice
Pasta|1 cup pasta
Spaghetti|1 cup spaghetti
Salad|1 bowl salad
Eggs|2 eggs
Butter|1 tbsp butter
Jam|1 tbsp jam
Honey|1 tbsp honey
Cereal|1 cup cereal
Walnuts|1 oz walnuts
Pistachios|1 oz pistachios
Protein bar|1 protein bar
Fried chicken|1 piece fried chicken
Chicken nuggets|6 chicken nuggets
Fish sticks|4 fish sticks
Cheeseburger|1 cheeseburger
French toast sticks|4 french toast sticks
Garlic|3 cloves garlic
Banana slices|1 cup banana slices
Apple slices|1 cup apple slices
Orange slices|1 cup orange slices
Berries|1 cup mixed berries
Cherry tomatoes|1 cup cherry tomatoes
Baby carrots|1 cup baby carrots
Noodle soup|1 bowl noodle soup
Kebab|1 kebab
Steamed vegetables|1 cup steamed vegetables
Scrambled eggs on toast|scrambled eggs on toast
Bread roll|1 bread roll
Baguette|1 piece baguette
Tart|1 slice tart
Pastry|1 pastry
"""


def main():
    out, skipped = {}, []
    # a dish the list already has (the trained ones especially) must not get a second, competing entry
    have = {v['label'].lower() for v in json.loads((ROOT / 'data' / 'label_nutrition.json').read_text(encoding='utf8')).values()}
    have |= {h + 's' for h in have} | {h[:-1] for h in have if h.endswith('s')}
    for line in FOODS.strip().splitlines():
        label, _, ask = line.partition('|')
        if label.lower() in have:
            continue
        meal = estimate_meal(ask or f'1 {label}')
        items = [i for i in meal['items'] if i['matched']]
        if not items or any(not i['matched'] for i in meal['items']) or min(i['confidence'] for i in items) < .6:
            skipped.append(label)
            continue
        key = 'x:' + label.lower().replace(' ', '_')
        out[key] = {'label': label, 'usdaId': items[0]['usdaId'] if len(items) == 1 else None, 'portion': items[0]['portion'] if len(items) == 1 else ask,
                    'servingG': round(sum(i['grams'] for i in items)), 'usda': ' + '.join(i['usdaDescription'] for i in items),
                    # the numbers are stored, so recipes and combinations ("toast with butter") need no lookup later
                    'fixed': {k: round(sum(i.get(k, 0) for i in items), 1) for k in ('calories', 'proteinG', 'carbsG', 'fatG', 'fiberG', 'sugarG')}}
    (ROOT / 'data' / 'everyday_foods.json').write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding='utf8')
    print('wrote', len(out), 'foods; skipped', len(skipped), skipped)


if __name__ == '__main__':
    main()
