"""Recipe reader fixes found with training/eval_recipes.py (dev recipes of training/recipe_benchmark.json)."""
import pytest

from footprint_ai.nutrition import estimate_item, parse_item
from footprint_ai.recipe import find_servings, ingredient_lines, read_recipe, recipe_food


@pytest.mark.parametrize('line,n', [('Yield: 1 loaf (12 slices)', 12), ('Makes about 2 cups (8 servings)', 8),
                                    ('Makes one 9-inch pie, 8 slices', 8), ('Serves 4 to 6', 5), ('4 servings', 4),
                                    ('Serves four', 4), ('Makes 3 dozen cookies', 36), ('Serves 4 (2 tacos each)', 4),
                                    ('Makes 2 cups', 2)])
def test_servings_formats(line, n):
    assert find_servings([line])[0] == n


def test_long_step_is_not_a_servings_line():
    assert find_servings(['Divide the dough in half; this makes 2 thin crusts that you can top however you like at home.'])[0] is None


@pytest.mark.parametrize('text,unit', [('2 lbs ground beef', 'lb'), ('1.5 lbs chicken thighs', 'lb')])
def test_lbs_is_a_unit(text, unit):
    p = parse_item(text)
    assert p.unit == unit and 'lbs' not in p.food_phrase


def test_heavy_cream_cup_is_fluid_not_whipped():
    assert 780 <= estimate_item('1 cup heavy cream')['calories'] <= 850


@pytest.mark.parametrize('line,lo,hi', [('1 lb spaghetti', 1600, 1750), ('200 g jasmine rice, uncooked', 700, 760),
                                        ('300 g dried brown lentils', 1000, 1100), ('2 lbs ground beef (85% lean)', 1850, 2050),
                                        ('1 lb lean ground beef', 760, 840), ('500 g chicken breast, thinly sliced', 570, 630),
                                        ('1 (15 oz) can chickpeas, drained', 330, 420), ('12 oz fettuccine', 1200, 1320),
                                        ('1 cup dried bread crumbs', 400, 450), ('6 oz feta cheese, crumbled', 420, 480),
                                        ('1.5 litres vegetable stock', 40, 110), ('3 cups cooked white rice', 580, 650),
                                        ('1/2 pound cooked chicken breast, chopped', 350, 400)])
def test_ingredients_are_costed_as_bought(line, lo, hi):
    r = read_recipe('Test\nServes 1\nIngredients\n' + line)
    assert lo <= r['total']['calories'] <= hi, (line, r['total']['calories'], r['ingredients'][0]['usdaDescription'])


def test_recipe_food_leaves_cooked_and_sauces_alone():
    assert recipe_food('2 cups cooked rice', '2 cups cooked rice') is None
    assert recipe_food('1 jar pasta sauce', '1 jar pasta sauce') is None
    assert recipe_food('1 cup rice vinegar', '1 cup rice vinegar') is None
    assert 'raw' in recipe_food('1 lb ground turkey', '1 lb ground turkey').desc.lower()


def test_lines_without_headings():
    text = ('Fettuccine Alfredo\n\n12 oz fettuccine\n1/2 cup butter\nFresh parsley, for garnish\n\n'
            '1. Heat the oil in a large pot over medium heat.\n3. Reduce heat and simmer for 30 minutes, stirring occasionally.\n'
            'Step 2: Meanwhile, make the sauce.\n\n4 servings')
    lines, how = ingredient_lines(text)
    assert how == 'amount lines' and lines == ['12 oz fettuccine', '1/2 cup butter', 'Fresh parsley, for garnish']
    r = read_recipe(text)
    assert r['servings'] == 4 and r['ingredients'][-1]['calories'] == 0  # the garnish adds nothing
