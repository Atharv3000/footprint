"""Score the recipe reader (footprint_ai/recipe.py) on training/recipe_benchmark.json.

    python footprint_ai/training/eval_recipes.py dev            # the recipes used while fixing the code
    python footprint_ai/training/eval_recipes.py heldout        # score only at the end
    python footprint_ai/training/eval_recipes.py all --save after   # write recipe_results.json under the key "after"

Per split it reports: share of recipes whose calories per serving are within 20% / 35% of the reference,
share with the servings read correctly, share of ingredient lines matched to a food, and (stricter) the share
of ingredient lines whose calories are within 30% or 15 kcal of the hand-computed USDA reference for that line.
"""
import json, re, sys
from pathlib import Path

sys.path.insert(0, '.')
from footprint_ai.recipe import read_recipe  # noqa: E402

HERE = Path(__file__).parent


def norm(line: str) -> str:
    return re.sub(r'^\s*[\-•*]\s*', '', line).strip().lower()


def score(recipes: list[dict], verbose: bool = True) -> dict:
    n = w20 = w35 = serv = tot20 = 0
    lines = matched = line_ok = spurious = 0
    errs, rows = [], []
    for r in recipes:
        n += 1
        ref = r['ref_kcal_per_serving']
        try:
            out = read_recipe(r['text'])
        except ValueError as e:
            out = {'servings': 0, 'perServing': {'calories': 0}, 'total': {'calories': 0}, 'ingredients': []}
            if verbose:
                print(f"  ERROR {r['id']}: {e}")
        got = out['perServing']['calories']
        err = abs(got - ref) / ref
        errs.append(err)
        w20 += err <= .20; w35 += err <= .35
        s_ok = abs(out['servings'] - r['servings']) < 1e-6
        serv += s_ok
        tot20 += abs(out['total']['calories'] - r['ref_kcal_total']) / r['ref_kcal_total'] <= .20
        by_line = {norm(i['line']): i for i in out['ingredients']}
        want = {norm(i['line']) for i in r['ingredients']}
        spur = [l for l in by_line if l not in want]
        spurious += len(spur)
        bad = []
        for ing in r['ingredients']:
            lines += 1
            o = by_line.get(norm(ing['line']))
            if o is None:
                bad.append(f"      NOT READ   {ing['line']}"); continue
            if o['matched']:
                matched += 1
            ok = o['matched'] and abs(o['calories'] - ing['ref_kcal']) <= max(.30 * ing['ref_kcal'], 15)
            line_ok += ok
            if not ok:
                bad.append(f"      {'off' if o['matched'] else 'UNMATCHED':<10} {ing['line']:<52} got {o['calories']:>5} ref {ing['ref_kcal']:>5}  "
                           f"[{o['portion']} -> {o.get('usdaDescription')}]")
        rows.append({'id': r['id'], 'ref': ref, 'got': got, 'err': round(err, 3), 'servings_ok': bool(s_ok)})
        if verbose and (err > .20 or not s_ok or bad or spur):
            print(f"  {'MISS' if err > .20 else 'ok  '} {r['id']:<24} got {got:>5} ref {ref:>5} ({(got - ref) / ref:+.0%})  servings {out['servings']:g} (want {r['servings']})")
            for b in bad:
                print(b)
            for s in spur:
                print(f'      SPURIOUS   {s}')
    errs.sort()
    return {'n': n, 'within_20pct': w20, 'within_35pct': w35, 'servings_correct': serv, 'total_kcal_within_20pct': tot20,
            'median_abs_err': round(errs[len(errs) // 2], 3), 'mean_abs_err': round(sum(errs) / n, 3),
            'ingredient_lines': lines, 'lines_matched': matched, 'lines_matched_share': round(matched / lines, 3),
            'lines_kcal_ok': line_ok, 'lines_kcal_ok_share': round(line_ok / lines, 3), 'spurious_lines': spurious, 'recipes': rows}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('-')]
    which = args[0] if args else 'dev'
    bench = json.loads((HERE / 'recipe_benchmark.json').read_text(encoding='utf8'))['recipes']
    res = {}
    for split in (('dev', 'heldout') if which == 'all' else (which,)):
        print(f'--- {split}')
        s = score([r for r in bench if r['split'] == split], verbose='-q' not in sys.argv)
        res[split] = s
        print(f"{split}: {s['within_20pct']}/{s['n']} within 20%, {s['within_35pct']}/{s['n']} within 35%, servings right {s['servings_correct']}/{s['n']}, "
              f"lines matched {s['lines_matched']}/{s['ingredient_lines']} ({s['lines_matched_share']:.0%}), "
              f"line kcal ok {s['lines_kcal_ok']}/{s['ingredient_lines']} ({s['lines_kcal_ok_share']:.0%}), "
              f"spurious lines {s['spurious_lines']}, median abs err {s['median_abs_err']:.0%}")
    if '--save' in sys.argv:
        key = sys.argv[sys.argv.index('--save') + 1]
        p = HERE / 'recipe_results.json'
        allres = json.loads(p.read_text()) if p.exists() else {}
        allres.setdefault(key, {}).update(res)
        p.write_text(json.dumps(allres, indent=1))


if __name__ == '__main__':
    main()
