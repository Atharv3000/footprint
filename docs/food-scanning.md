# Food scanning: several foods, snacks and brands, labels, receipts, recipes (Nov 2026)

What the Food logging screen can now do, how each part works, and how well it scored. All of it runs on the
Footprint AI server (`footprint_ai/`), on CPU, with no paid API.

| Feature | Where in the app | Server request | Code |
| --- | --- | --- | --- |
| Several foods in one photo, each logged separately | Food mode (automatic) | `analyze_food` | `footprint_ai/multi_food.py`, `scan.py` |
| "Also spotted?" foods to add with one tap | Food mode | `analyze_food` | `multi_food.py` (`suggestions`) |
| Barcodes on packs (snacks, drinks, branded foods) | Label mode: the camera reads the barcode live; also from any photo | `scan_label` (`barcode` or `image`) | `barcode.py`, `products.py` |
| Nutrition Facts panels (US) and per-100 g tables (EU/UK) | Label mode photo | `scan_label` | `label.py`, `ocr.py` |
| Packaged snack recognised from the text on the pack | Food mode (when the dish model is unsure) and Label mode | `analyze_food`, `scan_label` | `scan.py`, `products.py` |
| Brand names when typing ("a bag of doritos", "2 oreos") | Typing | `describe_food` | `food_vision.py` (`_with_brands`) |
| Receipt reader: food bought, with nutrition per serving | Receipt mode | `read_receipt` | `receipt.py` |
| Recipe reader: photo or pasted recipe, nutrition per serving | Recipe mode (photo) or Typing (pasted recipe) | `read_recipe` (`image` or `text`) | `recipe.py` |

The same requests work over the rep server's `/rep-api/ai` route (cloud and Expo tunnel) and as HTTP on the AI
server (`/v1/food/label`, `/v1/food/receipt`, `/v1/food/recipe`).

## Data and models added

- **Open Food Facts** (ODbL): the 250,000 most-scanned products with a barcode and plausible per-100 g
  nutrition (`data/products.sqlite.gz`, 23 MB; unpacked on first use). Built by `training/build_products.py` from
  the full 4.9 M-row export. Rows whose calories do not match their macros (kJ typed as kcal and similar errors)
  are dropped. Product results say "Label values from Open Food Facts", which is the attribution the ODbL asks for.
- **RapidOCR** (Apache-2.0): PP-OCR text detection and recognition models run with ONNX Runtime. They ship
  inside the `rapidocr` wheel, so nothing is downloaded at run time.
- **Multi-item scorer** (`models/multi_item.json`): a small logistic model trained on 1,500 composed table scenes.
- **USDA pantry aliases**: 100+ baking and pantry names (flour, baking soda, brown sugar, chocolate chips…).
  Before this, "chocolate chips" matched potato chips and "baking soda" matched cola.

## Results

### Nutrition labels (`training/eval_label_reader.py`, `training/label_reader_results.json`)

Rendered labels, degraded like phone photos, in four sets with separate seeds. OCR boxes are cached per label
(`--cache`), so the old and the new reader are scored on identical OCR output.

- **Old sets** (dev seeds 0+, held-out seeds 10000+): US panels and English EU tables, 8 fonts, tilt up to 6°,
  blur, JPEG, shading, backgrounds.
- **Hard sets** (added Dec 2026; dev seeds 20000+, held-out seeds 30000+): two-column US panels (per serving +
  per container, as packaged + as prepared); EU tables in English, German, French, Spanish and English+French
  with one or two value columns in either order; kJ and kcal on one row, in brackets or on two rows; decimal
  commas; photos with perspective, a curved pack, glare patches, noise, lower resolution and tilt up to 10°.
  They also score saturated fat and the basis (per 100 g or per serving), and check values to 0.06 g.

Dec 2026 re-score. The machine was heavily loaded, so only the first labels of each held-out set were run
(the sample sizes are in the table). "Before" is the reader as of November.

| Held-out set | Labels | | All fields right | Calories | Fat | Carbs | Protein | Sodium | Serving size |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Old (seeds 10000+) | first 33 of 150 | before | 85% | 100% | 97% | 100% | 97% | 97% | 100% |
| | | after | 85% | 100% | 97% | 100% | 97% | 97% | 100% |
| Hard (seeds 30000+) | first 30 | before | 40% | 83% | 73% | 77% | 63% | 57% | 88% |
| | | **after** | **73%** | 93% | 93% | 93% | 87% | 87% | 92% |

- **Old set: no change.** Every rate is identical before and after. The November run on all 150
  labels gave 89%; that full run was not repeated, and 85% on 33 labels is consistent with it.
- **Hard set: 40% to 73%**, on 30 labels only, so the true figure is roughly 56–86%. By kind (after): plain US
  7/8, two-column US 3/3, as-prepared 2/3, English 2/2, German 2/5, French 1/1, Spanish 4/5, English+French 1/3.
- **Hard dev set (42 labels, used while fixing): 50% to 88%.**
- **What changed:** German, French, Spanish and Italian row names, with accents removed; every amount on a row
  is read, and one column is chosen for the whole label (the ratio between the columns against the serving
  size finds the per-100 g column; otherwise the header order); with several kcal values, the one that fits
  the chosen column's macros is used, and kJ is converted when kcal is missing; rows on angled or curved photos
  are followed along the text's own slope (`ocr.rows(..., bend=True)`, used only for labels).
- **Still wrong (seen on the hard dev set):** values OCR reads upside down or loses under glare, a "g" read as
  a digit ("3g" as "38"), and rows that still merge under strong perspective.
- **Not done:** no real label photos were scored.

The first version (Nov 2026) scored 70% on the old dev labels. Most errors came from tilted photos, where text
rows merged. Deskewing the OCR layout (`ocr.py`) fixed this, and it helps receipts and recipes too.

### Receipts (`training/eval_receipts.py`, `training/receipt_results.json`)

CORD v2 test receipts (real photos of shop and restaurant receipts, CC-BY-4.0). Receipts 0–49 were used while
writing the parser; 50–99 are held out and were scored once, after the parser was frozen.

| | Item precision | Item recall | F1 | Quantity right | Whole receipt exact |
| --- | --- | --- | --- | --- | --- |
| Held-out (50 receipts), Dec 2026 parser | 0.91 | 0.86 | **0.88** | 0.98 | 76% |
| Held-out, parser before Dec 2026 | 0.85 | 0.84 | 0.85 | 0.92 | 66% |
| Dev (receipts 0–49), Dec 2026 parser | 0.96 | 0.94 | 0.95 | 0.97 | 82% |
| Dev, parser before Dec 2026 | 0.86 | 0.89 | 0.87 | 0.88 | 70% |

The December 2026 parser reads amounts printed on their own row (above or below the name), names wrapped over two
rows, quantity columns, "2 @ 0.99" and "1.24 lb @ 2.99/lb" rows, and skips discounts, coupons, voids, free add-ons
and column headings without ending the item list. Held-out recall rose least (0.84 to 0.86): most items still
missed are rows the OCR misread or dropped, which the parser cannot repair. The dev scores are higher than
held-out because the parser was written against those receipts. Free add-ons listed under an item are not counted
as items by CORD, so keeping them would score as errors; they are skipped.

CORD receipts are Indonesian, so many item names will not match a USDA food or product. Matching is checked
on US grocery lines in the tests only, not on a benchmark (for example "ORG BNLS CHKN BRST" becomes "organic
boneless chicken breast", and "GV WHL MLK 1GAL" is matched as whole milk with the store brand and pack size
dropped). Weighed items keep their weight and unit price. Non-food lines (bags, paper towels…) are left out.

### Several foods in one photo (`training/train_multi_item.py`, `training/multi_item_results.json`)

Test scenes: 700 scenes built from Food-101 test photos of dish classes the scorer never trained on. They are
2–4 dishes on separate plates, 2–3 dishes sharing one plate, or one unmodified photo.

| | Item precision | Item recall | F1 |
| --- | --- | --- | --- |
| Before (one answer per photo) | 0.48 | 0.23 | 0.31 |
| **Now (auto-split items)** | **0.76** | **0.48** | **0.59** |
| Now, items + "also spotted" suggestions (recall) | | 0.65 | |

- **Single dishes:** a single-dish photo stays one item 93% of the time.
- **Separate plates vs a shared plate:** separate plates (dish recall 0.47) work much better than several
  foods on one plate (0.35).
- **Proposals:** besides grid windows, the detector looks at "object proposals". These are plates and bowls
  that stand out from the table, plus colour regions inside a big plate.
- **What limits it:** the dish classifier itself. In about 30% of cases, no window names the true dish.

### Dish photos: CLIP added to the dish model (Dec 2026)

The photo model now fuses three signals: CLIP ViT-B/16 (OpenAI, MIT licence) matching the photo against all 1,237
dish names the app has nutrition for, the trained 101-dish head, and the Google AIY classifier
(`footprint_ai/clip_food.py`, `food_vision.fuse_scores`). CLIP runs as an 84 MB int8 ONNX model on CPU; the dish-name
embeddings are precomputed (`training/build_clip_text.py`), so the server needs no new packages.

Food-101, 3,030 held-out test photos (30 per dish). The two fusion weights were chosen on 1,010 other photos.
Numbers are in `training/food_clip_results.json`.

| | Top-1 | Right dish in top 5 |
| --- | --- | --- |
| Before (AIY + trained head) | 75.8% | 80.4% |
| CLIP alone, choosing among all 1,237 names | 66.1% | 86.9% |
| CLIP alone, choosing among the 101 test dishes | 87.6% | 97.9% |
| **Now (fusion, shipped weights)** | **88.4%** | **97.6%** |

- **Speed:** about 0.24 s per photo end to end on this CPU (was about 0.04 s).
- **Weights:** a stronger setting scored 90.1% but leans harder on the 101 known dishes, so the milder one ships.
- **CLIP alone is worse on the big menu** because the menu holds many near-synonyms and rare names
  ("Lasagne", "Luther Burger"). The trained models pull the answer back to the common name.
- **Not measured:** dishes outside Food-101 (no labelled photos), real phone photos, and the other candidate
  models (SigLIP, MobileCLIP, fine-tuned Food-101 checkpoints), whose runs did not finish on this machine.
- **Several foods in one photo** still use the AIY model per region; only the whole-photo answer uses CLIP.

### Branded products from typed text

- "2 oreos" is counted as two cookies (the label's per-cookie weight), not two packs.
- "a bag of …" uses the pack size.
- Plain foods ("banana", "greek yogurt") stay with USDA. A product is used only when the text names its brand.
- The three USDA meal-text benchmarks are unchanged: 69/69, 37/40 and 26/30 within 25%.

### Recipes (`training/eval_recipes.py`, `training/recipe_benchmark.json`, `training/recipe_results.json`)

44 classic recipes (cookies, breads, soups, pasta, salads, curries; cups, tbsp, oz, lb, g, ml, "1 (15 oz) can",
"2 sticks", ½-style fractions, ranges; with and without an "Ingredients" heading). 22 dev recipes were used
while fixing the reader; 22 held-out recipes were scored before and after and not used for fixes.

| | Calories per serving within 20% | within 35% | Servings read right | Ingredient lines matched | Line calories right* |
| --- | --- | --- | --- | --- | --- |
| Dev (22), before | 16/22 | 17/22 | 20/22 | 178/179 | 157/179 (88%) |
| Dev (22), now | 22/22 | 22/22 | 22/22 | 179/179 | 174/179 (97%) |
| Held-out (22), before | 17/22 | 19/22 | 21/22 | 156/158 | 130/158 (82%) |
| **Held-out (22), now** | **20/22** | **21/22** | **22/22** | **158/158** | **146/158 (92%)** |

\* within 30% or 15 kcal of the reference for that line. "Matched" only means some USDA food was found.

- **What the reference is:** each ingredient's calories were worked out by hand from USDA values (raw meat, dry
  pasta, no cooking losses). They are not published nutrition panels. The reader uses the same USDA tables, so a
  right match scores close to 0% error; real published panels would differ more (brands, trimming, rounding).
  The same person wrote both halves of the benchmark, so the held-out half is not fully independent.
- **Raw and dry by default:** "1 lb spaghetti", "200 g rice", "300 g lentils", "2 lbs ground beef", "500 g chicken
  breast" are now costed as dry pasta/rice/lentils and raw meat (before: cooked, so 1 lb spaghetti was 717 kcal
  instead of 1,683). Lines that say "cooked" keep the cooked food. Canned beans by can size use the canned food.
- **Servings:** "Yield: 1 loaf (12 slices)" and "Makes about 2 cups (8 servings)" now give 12 and 8 (before: 1 and 2).
  Also "Serves four", "Serves 4–6" (5), "Makes 5 dozen", "Yield: 12".
- **Parsing:** "2 lbs" is now a unit (it was read as 2 single servings). "1 cup heavy cream" is the liquid (821 kcal),
  not whipped. Numbered steps and "4 servings" are no longer read as ingredients. "Fresh parsley, for garnish"
  under the amount lines is kept and counts as nothing.
- **New names:** feta cheese (was cheddar), fettuccine/linguine (was a frozen entree or unmatched), vegetable stock,
  dried bread crumbs, kalamata olives.
- **Where it did not improve:** two held-out recipes still miss. Lasagna got worse (+25% to +35%): ricotta and
  mozzarella both match cheddar, and before the fix that error was partly hidden by the cooked-pasta error.
  Coleslaw is unchanged (+55%): "coleslaw mix" matches dressed restaurant coleslaw. Also still off: plain "milk"
  is costed as 1% milk, "1/2 cup olives" has no cup weight, "sliced almonds" use the whole-almond cup.
- **Typed-meal benchmarks** are unchanged after the nutrition.py changes: 69/69, 37/40 and 26/30 within 25%.
- **Not measured:** recipe photos. The benchmark is typed text; photo recipes add OCR errors on top.
- **Cleanup (as before):** preparation notes are removed ("softened", "(2 sticks)", "drained and rinsed"). Can sizes
  are multiplied out ("2 (15 oz) cans" = 30 oz). "Salt and pepper to taste" counts as nothing.

## Limits

- **Labels:** the label and pack-text results come from rendered images (the hard set imitates glare, curved packs,
  two-column and non-English tables, but it is still drawn in code). Real packaging adds crumpled bags, small print
  and unusual layouts. Barcodes are the most reliable route; the camera reads them natively in Label mode.
- **Product database:** it holds the 250,000 most-scanned products worldwide. Regional or new products may be
  missing; then the app asks for a photo of the label.
- **Photo snacks without a barcode:** packs are found from their printed text. Loose snacks (chips in a bowl)
  are named by the dish model, which knows some snacks (cookies, doughnuts, protein bars…) but not all.
- **Multi-item numbers:** these come from composed scenes. Real meals overlap, have sauces and mixed dishes,
  so expect lower numbers. The app shows each found food with a remove button, plus "also spotted" suggestions.
- **Portions:** every found food uses a typical USDA serving. The quantity stepper and item list are there to fix it.
