# Builds footprint_ai/training/recipe_benchmark.json. Reference kcal per ingredient line are hand-computed
# from USDA SR standard values (grams per household measure x kcal/100 g), written before the code was scored.
import json, sys
STEPS = [
 ['Preheat oven to 375 degrees F. Combine the dry ingredients in a small bowl.', 'Beat butter and sugars in a large mixer bowl until creamy. Add eggs, one at a time, beating well after each addition.', 'Bake for 9 to 11 minutes or until golden brown. Cool on baking sheets for 2 minutes.'],
 ['1. Heat the oil in a large pot over medium heat. Add the onion and cook for 5 minutes until soft.', '2. Add the remaining ingredients and bring to a boil.', '3. Reduce heat and simmer for 30 minutes, stirring occasionally. Season to taste and serve hot.'],
 ['In a large bowl, mix everything together until just combined.', 'Cook for 2 to 3 minutes per side until golden.', 'Serve immediately.'],
 ['Step 1: Bring a large pot of salted water to a boil and cook the pasta for 10 minutes.', 'Step 2: Meanwhile, make the sauce in a large skillet over medium heat.', 'Step 3: Toss together and serve with extra cheese if you like.'],
 ['Combine all ingredients in a bowl and stir well.', 'Chill for at least 1 hour before serving.'],
]
R = []
def rec(id, split, title, serv_line, servings, style, ings, cuisine, steps=0, note=''):
    R.append(dict(id=id, split=split, title=title, serv_line=serv_line, servings=servings, style=style, ings=ings, cuisine=cuisine, steps=steps, note=note))

D, H = 'dev', 'heldout'
rec('toll_house_cookies', D, 'Original Chocolate Chip Cookies', 'Makes about 5 dozen cookies', 60, 'caps', [
 ('2 1/4 cups all-purpose flour', 1024), ('1 teaspoon baking soda', 0), ('1 teaspoon salt', 0), ('1 cup (2 sticks) butter, softened', 1628),
 ('3/4 cup granulated sugar', 581), ('3/4 cup packed brown sugar', 627), ('1 teaspoon vanilla extract', 12), ('2 large eggs', 144),
 ('2 cups (12-oz. pkg.) semi-sweet chocolate morsels', 1629), ('1 cup chopped nuts', 765)], 'American baking', 0, 'Package recipe; the pack panel says 110 kcal per cookie.')
rec('banana_bread', D, 'Banana Bread', 'Yield: 1 loaf (12 slices)', 12, 'heading', [
 ('3 ripe bananas, mashed', 315), ('1/3 cup melted butter', 543), ('3/4 cup sugar', 581), ('1 egg, beaten', 72), ('1 teaspoon vanilla extract', 12),
 ('1 teaspoon baking soda', 0), ('Pinch of salt', 0), ('1 1/2 cups all-purpose flour', 683)], 'American baking', 0)
rec('beef_chili', D, 'Classic Beef Chili', 'Serves 6-8', 7, 'bullets', [
 ('2 tbsp olive oil', 238), ('1 large onion, diced', 60), ('3 cloves garlic, minced', 13), ('2 lbs ground beef (85% lean)', 1950),
 ('2 (15 oz) cans kidney beans, drained and rinsed', 720), ('1 (28 oz) can crushed tomatoes', 254), ('2 tbsp chili powder', 46),
 ('1 tbsp ground cumin', 23), ('1 tsp salt', 0), ('1 cup beef broth', 17)], 'Tex-Mex', 1)
rec('pancakes', D, 'Good Old Fashioned Pancakes', 'Serves 4', 4, 'heading', [
 ('1 ½ cups all-purpose flour', 683), ('3 ½ teaspoons baking powder', 8), ('1 tablespoon white sugar', 48), ('¼ teaspoon salt', 0),
 ('1 ¼ cups milk', 186), ('1 egg', 72), ('3 tablespoons butter, melted', 306)], 'American breakfast', 2)
rec('guacamole', D, 'Guacamole', 'Makes 4 servings', 4, 'plain', [
 ('3 ripe avocados', 966), ('1 lime, juiced', 11), ('1/2 cup diced onion', 32), ('3 tablespoons chopped fresh cilantro', 1),
 ('2 roma tomatoes, diced', 22), ('1 teaspoon minced garlic', 4), ('1 teaspoon salt', 0)], 'Mexican', 4)
rec('chicken_stir_fry', D, 'Chicken and Broccoli Stir-Fry', 'Serves 4', 4, 'heading', [
 ('500 g chicken breast, thinly sliced', 600), ('30 ml soy sauce', 18), ('15 ml sesame oil', 120), ('1 tbsp cornstarch', 30),
 ('300 g broccoli florets', 102), ('1 red bell pepper, sliced', 37), ('2 cloves garlic, minced', 9), ('1 tbsp grated fresh ginger', 5),
 ('2 tbsp vegetable oil', 248), ('200 g jasmine rice, uncooked', 730)], 'Chinese-style (metric)', 1)
rec('mac_and_cheese', D, 'Stovetop Mac and Cheese', 'Servings: 6', 6, 'heading', [
 ('8 oz elbow macaroni', 841), ('1/4 cup butter', 407), ('1/4 cup all-purpose flour', 114), ('2 cups whole milk', 298),
 ('2 cups shredded sharp Cheddar cheese', 910), ('1/2 tsp salt', 0), ('1/4 tsp black pepper', 1)], 'American', 3)
rec('hummus', D, 'Easy Hummus', 'Makes about 2 cups (8 servings)', 8, 'bullets', [
 ('1 (15 oz) can chickpeas, drained', 370), ('1/4 cup tahini', 356), ('3 tbsp lemon juice', 10), ('1 clove garlic', 4),
 ('2 tbsp extra-virgin olive oil', 238), ('1/2 tsp ground cumin', 4), ('2-3 tbsp water', 0), ('Salt to taste', 0)], 'Middle Eastern', 4)
rec('oatmeal_raisin_cookies', D, 'Oatmeal Raisin Cookies', 'Makes 2 dozen', 24, 'heading', [
 ('1/2 cup butter, softened', 814), ('1/2 cup packed brown sugar', 418), ('1/4 cup granulated sugar', 194), ('1 large egg', 72),
 ('1 tsp vanilla', 12), ('3/4 cup all-purpose flour', 341), ('1/2 tsp baking soda', 0), ('1/2 tsp ground cinnamon', 3),
 ('1 1/2 cups old-fashioned rolled oats', 461), ('1/2 cup raisins', 217)], 'American baking', 0)
rec('spaghetti_bolognese', D, 'Weeknight Spaghetti with Meat Sauce', 'Serves 4 to 6', 5, 'heading', [
 ('1 lb spaghetti', 1683), ('1 tbsp olive oil', 119), ('1 lb lean ground beef', 798), ('1 medium onion, finely chopped', 44),
 ('2 carrots, diced', 50), ('2 cloves garlic, minced', 9), ('1 (24 oz) jar marinara sauce', 345), ('1/2 cup grated Parmesan cheese', 216)], 'Italian-American', 3)
rec('greek_salad', D, 'Greek Salad', 'Serves 4', 4, 'bullets', [
 ('2 large cucumbers, chopped', 90), ('4 medium tomatoes, cut into wedges', 88), ('1/2 red onion, thinly sliced', 22),
 ('1/2 cup kalamata olives, pitted', 78), ('6 oz feta cheese, crumbled', 449), ('1/4 cup extra virgin olive oil', 477),
 ('2 tbsp red wine vinegar', 6), ('1 tsp dried oregano', 3)], 'Greek', 4)
rec('brownies', D, 'Fudgy Cocoa Brownies', 'Makes 16 brownies', 16, 'caps', [
 ('1/2 cup (1 stick) unsalted butter, melted', 814), ('1 cup granulated sugar', 774), ('2 eggs', 144), ('1 teaspoon vanilla extract', 12),
 ('1/3 cup unsweetened cocoa powder', 65), ('1/2 cup all-purpose flour', 228), ('1/4 teaspoon salt', 0), ('1/4 teaspoon baking powder', 1)], 'American baking', 0)
rec('chicken_noodle_soup', D, 'Quick Chicken Noodle Soup', 'Yield: 8 servings', 8, 'heading', [
 ('1 tablespoon butter', 102), ('1/2 cup chopped onion', 32), ('1/2 cup chopped celery', 8), ('4 (14.5 ounce) cans chicken broth', 103),
 ('1/2 pound cooked chicken breast, chopped', 374), ('1 1/2 cups egg noodles', 219), ('1 cup sliced carrots', 50),
 ('1/2 teaspoon dried basil', 1), ('1/2 teaspoon dried oregano', 1), ('salt and pepper to taste', 0)], 'American soup', 1)
rec('fried_rice', D, 'Egg Fried Rice', 'Serves: 4', 4, 'plain', [
 ('3 cups cooked white rice', 615), ('2 tbsp vegetable oil', 248), ('2 eggs, lightly beaten', 144), ('1 cup frozen peas and carrots', 70),
 ('3 green onions, sliced', 15), ('3 tbsp soy sauce', 27), ('1 tsp sesame oil', 40)], 'Chinese-style', 2)
rec('pizza_dough', D, 'Basic Pizza Dough', 'Makes 8 servings', 8, 'heading', [
 ('3 1/2 cups bread flour', 1733), ('1 packet active dry yeast', 21), ('1 tsp sugar', 16), ('2 tsp salt', 0),
 ('1 1/3 cups warm water', 0), ('2 Tbsp olive oil', 238)], 'Italian', 2)
rec('blueberry_muffins', D, 'Blueberry Muffins', 'Yield: 12', 12, 'heading', [
 ('2 cups all-purpose flour', 910), ('1/2 cup sugar', 387), ('2 tsp baking powder', 5), ('1/2 tsp salt', 0), ('1 cup milk', 149),
 ('1/3 cup vegetable oil', 643), ('1 egg', 72), ('1 1/2 cups fresh blueberries', 126)], 'American baking', 0)
rec('lentil_soup', D, 'Lentil Soup', 'Serves 6', 6, 'heading', [
 ('2 tbsp olive oil', 238), ('1 onion, chopped', 44), ('2 carrots, chopped', 50), ('2 stalks celery, chopped', 12), ('3 garlic cloves, crushed', 13),
 ('300 g dried brown lentils', 1059), ('400 g can chopped tomatoes', 80), ('1.5 litres vegetable stock', 75), ('1 tsp ground cumin', 8),
 ('Juice of 1/2 lemon', 6)], 'British/metric', 1)
rec('meatloaf', D, 'Easy Meatloaf', 'Serves 8', 8, 'heading', [
 ('1 1/2 pounds ground beef', 1728), ('1 egg', 72), ('1 onion, chopped', 44), ('1 cup milk', 149), ('1 cup dried bread crumbs', 427),
 ('2 tablespoons brown sugar', 105), ('2 tablespoons prepared mustard', 20), ('1/3 cup ketchup', 81)], 'American', 0)
rec('fettuccine_alfredo', D, 'Fettuccine Alfredo', '4 servings', 4, 'plain', [
 ('12 oz fettuccine', 1262), ('1/2 cup butter', 814), ('1 cup heavy cream', 821), ('1 1/2 cups freshly grated Parmesan cheese', 647),
 ('2 cloves garlic, minced', 9), ('1/4 tsp ground nutmeg', 3), ('Fresh parsley, for garnish', 0)], 'Italian-American', 3)
rec('peanut_butter_cookies', D, 'Classic Peanut Butter Cookies', 'Makes 3 dozen cookies', 36, 'heading', [
 ('2 sticks (1 cup) butter, softened', 1628), ('1 cup creamy peanut butter', 1517), ('1 cup white sugar', 774), ('1 cup packed brown sugar', 836),
 ('2 eggs', 144), ('2 1/2 cups all-purpose flour', 1138), ('1 teaspoon baking powder', 2), ('1/2 teaspoon salt', 0), ('1 1/2 teaspoons baking soda', 0)], 'American baking', 0)
rec('black_bean_tacos', D, 'Black Bean Tacos', 'Serves 4 (2 tacos each)', 4, 'bullets', [
 ('1 tbsp olive oil', 119), ('1 (15 oz) can black beans, drained and rinsed', 385), ('1 cup frozen corn kernels', 130), ('1 tsp chili powder', 8),
 ('8 corn tortillas', 416), ('1 avocado, sliced', 322), ('1/2 cup salsa', 38), ('1/2 cup shredded cheddar cheese', 228)], 'Mexican', 2)
rec('berry_smoothie', D, 'Strawberry Banana Smoothie', 'Serves 2', 2, 'plain', [
 ('1 banana', 105), ('1 cup frozen strawberries', 52), ('1 cup nonfat plain Greek yogurt', 145), ('1/2 cup orange juice', 56), ('1 tbsp honey', 64)], 'Drinks', 4)

rec('sugar_cookies', H, 'Easy Sugar Cookies', 'Makes 4 dozen', 48, 'heading', [
 ('2 3/4 cups all-purpose flour', 1251), ('1 teaspoon baking soda', 0), ('1/2 teaspoon baking powder', 1), ('2 sticks unsalted butter, softened', 1628),
 ('1 1/2 cups white sugar', 1161), ('1 egg', 72), ('1 teaspoon vanilla extract', 12)], 'American baking', 0)
rec('cornbread', H, 'Golden Cornbread', 'Yield: 9 squares', 9, 'caps', [
 ('1 cup yellow cornmeal', 442), ('1 cup all-purpose flour', 455), ('1/4 cup sugar', 194), ('1 tablespoon baking powder', 7), ('1 teaspoon salt', 0),
 ('1 cup milk', 149), ('1/3 cup vegetable oil', 643), ('1 large egg', 72)], 'Southern US', 0)
rec('chicken_tikka_masala', H, 'Chicken Tikka Masala', 'Serves 4-6', 5, 'heading', [
 ('1.5 lbs boneless skinless chicken thighs, cut into bite-size pieces', 823), ('1 cup plain yogurt', 149), ('2 tbsp butter', 204),
 ('1 large onion, finely diced', 60), ('4 cloves garlic, minced', 18), ('1 tbsp garam masala', 20), ('1 (15 oz) can tomato sauce', 102),
 ('1 cup heavy cream', 821), ('1 tsp salt', 0)], 'Indian', 1)
rec('waffles', H, 'Classic Waffles', 'Makes 6 waffles', 6, 'heading', [
 ('2 cups all-purpose flour', 910), ('1 tablespoon baking powder', 7), ('2 tablespoons sugar', 97), ('½ teaspoon salt', 0), ('2 eggs', 144),
 ('1 ¾ cups milk', 261), ('½ cup vegetable oil', 964), ('1 teaspoon vanilla extract', 12)], 'American breakfast', 2)
rec('pesto', H, 'Basil Pesto', 'Makes about 1 cup (8 servings)', 8, 'bullets', [
 ('2 cups fresh basil leaves, packed', 11), ('1/2 cup freshly grated Parmesan cheese', 216), ('1/2 cup extra virgin olive oil', 955),
 ('1/3 cup pine nuts', 303), ('3-4 cloves garlic', 15), ('Salt and pepper to taste', 0)], 'Italian', 4)
rec('shrimp_scampi', H, 'Shrimp Scampi with Linguine', 'Serves 4', 4, 'heading', [
 ('8 oz linguine', 841), ('2 tbsp butter', 204), ('2 tbsp olive oil', 238), ('4 cloves garlic, minced', 18),
 ('1 lb large shrimp, peeled and deveined', 386), ('1/4 cup lemon juice', 13), ('1/4 cup chopped fresh parsley', 5), ('1/2 tsp red pepper flakes', 3)], 'Italian-American', 3)
rec('lasagna', H, 'Classic Lasagna', 'Serves 12', 12, 'heading', [
 ('1 lb lean ground beef', 798), ('12 oz lasagna noodles', 1262), ('1 (24 oz) jar marinara sauce', 345), ('15 oz ricotta cheese', 740),
 ('1 egg', 72), ('3 cups shredded mozzarella cheese', 1008), ('1/2 cup grated Parmesan cheese', 216)], 'Italian-American', 3)
rec('potato_salad', H, 'Classic Potato Salad', '8 servings', 8, 'plain', [
 ('2 lbs russet potatoes, peeled and cubed', 717), ('3 hard-boiled eggs, chopped', 233), ('1 cup mayonnaise', 1496), ('2 tbsp yellow mustard', 20),
 ('2 stalks celery, diced', 12), ('1/4 cup chopped red onion', 16), ('1 tsp salt', 0)], 'American', 4)
rec('granola', H, 'Honey Almond Granola', 'Makes 10 servings', 10, 'heading', [
 ('3 cups old-fashioned oats', 921), ('1 cup sliced almonds', 533), ('1/2 cup honey', 515), ('1/4 cup coconut oil', 486), ('1 tsp vanilla extract', 12),
 ('1/2 tsp cinnamon', 3), ('1/2 cup dried cranberries', 185)], 'Breakfast', 0)
rec('chicken_curry', H, 'Coconut Chicken Curry', 'Serves 4', 4, 'bullets', [
 ('1 lb boneless skinless chicken breast, cubed', 544), ('1 tbsp vegetable oil', 124), ('1 onion, chopped', 44), ('2 tbsp curry powder', 41),
 ('1 (13.5 oz) can coconut milk', 755), ('1 cup chicken broth', 15), ('2 medium potatoes, peeled and diced', 336), ('1 tsp salt', 0)], 'South Asian-style', 1)
rec('coleslaw', H, 'Creamy Coleslaw', 'Serves 8', 8, 'plain', [
 ('1 (14 oz) bag coleslaw mix', 99), ('1/2 cup mayonnaise', 748), ('2 tbsp apple cider vinegar', 6), ('2 tbsp sugar', 97), ('1/2 tsp celery seed', 4)], 'American', 4)
rec('french_toast', H, 'French Toast', 'Serves 4', 4, 'heading', [
 ('4 eggs', 288), ('2/3 cup milk', 99), ('2 teaspoons ground cinnamon', 13), ('8 slices white bread', 576), ('2 tablespoons butter', 204),
 ('1/4 cup maple syrup', 208)], 'American breakfast', 2)
rec('tomato_soup', H, 'Roasted Tomato Soup', 'Serves 4', 4, 'heading', [
 ('1 kg ripe tomatoes, halved', 180), ('1 onion, quartered', 44), ('2 garlic cloves', 9), ('2 tbsp olive oil', 238), ('500 ml vegetable stock', 25),
 ('100 ml heavy cream', 340), ('1 tsp sugar', 16)], 'British/metric', 1)
rec('turkey_burgers', H, 'Turkey Burgers', 'Makes 4 burgers', 4, 'heading', [
 ('1 lb ground turkey', 671), ('1/4 cup dry bread crumbs', 107), ('1 egg', 72), ('1 tsp Worcestershire sauce', 4), ('1/2 tsp garlic powder', 5),
 ('4 hamburger buns', 480), ('4 oz cheddar cheese, sliced', 457)], 'American', 2)
rec('quinoa_salad', H, 'Mediterranean Quinoa Salad', 'Serves 6', 6, 'bullets', [
 ('1 cup quinoa, rinsed', 626), ('2 cups water', 0), ('1 (15 oz) can chickpeas, drained', 370), ('1 cucumber, diced', 45),
 ('1 pint cherry tomatoes, halved', 54), ('1/2 cup crumbled feta cheese', 198), ('1/4 cup olive oil', 477), ('2 tbsp lemon juice', 7)], 'Mediterranean', 4)
rec('chocolate_cake', H, 'One-Bowl Chocolate Cake', 'Makes 12 servings', 12, 'caps', [
 ('2 cups sugar', 1548), ('1 3/4 cups all-purpose flour', 796), ('3/4 cup unsweetened cocoa powder', 147), ('1 1/2 teaspoons baking powder', 4),
 ('1 1/2 teaspoons baking soda', 0), ('1 teaspoon salt', 0), ('2 eggs', 144), ('1 cup milk', 149), ('1/2 cup vegetable oil', 964),
 ('2 teaspoons vanilla extract', 24), ('1 cup boiling water', 0)], 'American baking', 0)
rec('honey_garlic_salmon', H, 'Honey Garlic Salmon', 'Serves 4', 4, 'heading', [
 ('4 (6 oz) salmon fillets', 1415), ('2 tbsp honey', 128), ('2 tbsp soy sauce', 18), ('1 tbsp olive oil', 119), ('2 cloves garlic, minced', 9),
 ('1 tbsp lemon juice', 3)], 'American', 2)
rec('biscuits', H, 'Buttermilk Biscuits', 'Yield: 10 biscuits', 10, 'heading', [
 ('2 cups all-purpose flour', 910), ('1 tablespoon baking powder', 7), ('1/2 teaspoon salt', 0), ('6 tablespoons cold butter, cubed', 611),
 ('3/4 cup buttermilk', 74)], 'Southern US', 0)
rec('egg_salad', H, 'Egg Salad', 'Serves 4', 4, 'plain', [
 ('8 hard-boiled eggs, peeled and chopped', 620), ('1/2 cup mayonnaise', 748), ('1 tsp Dijon mustard', 5), ('1/4 cup chopped green onion', 8),
 ('Salt and pepper to taste', 0), ('1/4 tsp paprika', 2)], 'American', 4)
rec('minestrone', H, 'Minestrone', 'Serves 6-8', 7, 'heading', [
 ('2 tbsp olive oil', 238), ('1 onion, chopped', 44), ('2 carrots, peeled and diced', 50), ('2 celery stalks, diced', 12), ('1 zucchini, diced', 33),
 ('1 (14.5 oz) can diced tomatoes', 80), ('1 (15 oz) can cannellini beans, drained and rinsed', 400), ('6 cups vegetable broth', 72),
 ('4 oz small shell pasta', 421), ('2 cups fresh spinach', 14)], 'Italian', 1)
rec('energy_bites', H, 'No-Bake Energy Bites', 'Makes 20 balls', 20, 'bullets', [
 ('1 cup old-fashioned oats', 307), ('1/2 cup peanut butter', 759), ('1/3 cup honey', 344), ('1/2 cup semisweet chocolate chips', 403),
 ('2 tbsp ground flaxseed', 75), ('1 tsp vanilla', 12)], 'Snacks', 4)
rec('overnight_oats', H, 'Blueberry Overnight Oats', 'Serves 1', 1, 'plain', [
 ('1/2 cup rolled oats', 154), ('1/2 cup milk', 75), ('1/4 cup nonfat plain Greek yogurt', 36), ('1 tbsp chia seeds', 58),
 ('1 tbsp maple syrup', 52), ('1/2 cup blueberries', 42)], 'Breakfast', 4)

out = []
for r in R:
    lines, steps = [l for l, _ in r['ings']], STEPS[r['steps']]
    if r['style'] == 'heading':
        text = [r['title'], r['serv_line'], '', 'Ingredients'] + lines + ['', 'Instructions'] + steps
    elif r['style'] == 'caps':
        text = [r['title'].upper(), '', 'INGREDIENTS:'] + lines + ['', 'DIRECTIONS:'] + steps + ['', r['serv_line'] + '.']
    elif r['style'] == 'bullets':
        text = [r['title'], 'Prep time: 15 minutes', r['serv_line'], ''] + ['- ' + l for l in lines] + [''] + steps
    else:  # plain: no headings, servings at the end
        text = [r['title'], ''] + lines + [''] + steps + ['', r['serv_line']]
    total = sum(k for _, k in r['ings'])
    out.append({'id': r['id'], 'split': r['split'], 'cuisine': r['cuisine'], 'text': '\n'.join(text), 'servings': r['servings'],
                'servings_line': r['serv_line'], 'ref_kcal_total': total, 'ref_kcal_per_serving': round(total / r['servings']),
                'ingredients': [{'line': l, 'ref_kcal': k} for l, k in r['ings']],
                'source': 'Classic published recipe (ingredient list written from memory); reference = sum of hand-computed USDA SR '
                          'values per ingredient (grams per household measure x kcal/100 g), not a published nutrition panel.' + (' ' + r['note'] if r['note'] else '')})
json.dump({'_about': 'Recipe reader benchmark. dev = looked at while fixing the code; heldout = scored only at the end. '
           'Reference calories are per-ingredient USDA sums computed by hand, raw/as-purchased ingredients, no cooking losses, '
           'canned beans counted on the label basis. "Serves 4-6" counts as 5.', 'recipes': out},
          open(sys.argv[1], 'w', encoding='utf8'), indent=1, ensure_ascii=False)
print(len(out), sum(r['split'] == 'dev' for r in out), 'dev')
