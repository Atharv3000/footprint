"""Fetch real-gym test photos for the machine scanner -> data_cache/gym_machines/exdb/<machine key>/

    python -m footprint_ai.training.get_machine_test_photos

The photos the app already shows for its exercises (free-exercise-db, public domain) are of people using the
machines in a busy gym, shot wide: much harder than catalogue pictures, and from a different source than the
training photos, so they make an honest test. Each exercise named here is filed under the machine it is done on.
"""
import json
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'data_cache' / 'gym_machines' / 'exdb'
BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/'
# machine key -> the library exercises (by name, as a pattern) that are done on it
WANT = {
    'pullup_bar': r'^(Pullups|Chin-Up|Wide-Grip Rear Pull-Up|V-Bar Pullup|Scapular Pull-Up)$',
    'squat_rack': r'^(Barbell Squat|Barbell Full Squat|Barbell Squat To A Bench|Front Barbell Squat|Box Squat)$',
    'bench_press': r'^(Barbell Bench Press - Medium Grip|Close-Grip Barbell Bench Press|Wide-Grip Barbell Bench Press|Barbell Incline Bench Press - Medium Grip|Barbell Guillotine Bench Press)$',
    'kettlebell': r'^(One-Arm Kettlebell Swings|Kettlebell Dead Clean|Kettlebell Figure 8|Kettlebell One-Legged Deadlift|Kettlebell Pass Between The Legs|Alternating Kettlebell Row)$',
    'sled': r'^(Sled Push|Sled Drag - Harness|Sled Row)$',
    'battle_ropes': r'^Battling Ropes$',
    'ab_wheel': r'^Ab Roller$',
    'elliptical': r'^Elliptical Trainer$',
    'leg_press': r'^(Leg Press|Narrow Stance Leg Press|Calf Press On The Leg Press Machine)$',
    'lat_pulldown': r'^(Wide-Grip Lat Pulldown|V-Bar Pulldown|Close-Grip Front Lat Pulldown|Full Range-Of-Motion Lat Pulldown|Underhand Cable Pulldowns)$',
    'seated_cable_row': r'^(Seated Cable Rows|Seated One-arm Cable Pulley Rows|Low Pulley Row To Neck)$',
    'leg_extension': r'^(Leg Extensions|Single-Leg Leg Extension)$',
    'lying_leg_curl': r'^Lying Leg Curls$',
    'seated_leg_curl': r'^Seated Leg Curl$',
    'pec_deck': r'^Butterfly$',
    'rear_delt_fly': r'^Reverse Machine Flyes$',
    'shoulder_press': r'^(Machine Shoulder \(Military\) Press|Leverage Shoulder Press)$',
    'chest_press': r'^(Machine Bench Press|Leverage Chest Press|Leverage Incline Chest Press)$',
    'smith_machine': r'^(Smith Machine Squat|Smith Machine Bench Press|Smith Machine Overhead Shoulder Press|Smith Machine Calf Raise|Smith Machine Bent Over Row)$',
    'hack_squat': r'^(Hack Squat|Narrow Stance Hack Squats)$',
    'hip_abductor': r'^Thigh Abductor$',
    'hip_adductor': r'^Thigh Adductor$',
    'standing_calf_raise': r'^(Standing Calf Raises|Seated Calf Raise)$',
    'treadmill': r'^(Walking, Treadmill|Running, Treadmill|Jogging, Treadmill)$',
    'exercise_bike': r'^(Bicycling, Stationary|Recumbent Bike)$',
    'rowing_machine': r'^Rowing, Stationary$',
    'stair_climber': r'^(Stairmaster|Step Mill)$',
    'cable_machine': r'^(Triceps Pushdown|Triceps Pushdown - Rope Attachment|Cable Crossover|Standing Biceps Cable Curl|Face Pull|Standing Cable Wood Chop)$',
    'preacher_curl': r'^(Preacher Curl|Machine Preacher Curls)$',
    'back_extension': r'^Hyperextensions \(Back Extensions\)$',
    'ab_crunch': r'^Ab Crunch Machine$',
    'dip_station': r'^(Dips - Triceps Version|Dips - Chest Version)$',
    'assisted_pullup': r'^Dip Machine$',
    'tbar_row': r'^(Lying T-Bar Row|Leverage Iso Row)$',
    'dumbbell_rack': r'^(Dumbbell Bench Press|Dumbbell Bicep Curl|Dumbbell Shoulder Press)$',
}


def main():
    lib = json.loads((ROOT / 'constants' / 'exercisesData.json').read_text(encoding='utf8'))
    got, seen = 0, set()
    for key, pat in WANT.items():
        for e in lib:
            url = e.get('imageUrl') or ''
            if not re.search(pat, e['name']) or not url.startswith(BASE):
                continue
            folder = url[len(BASE):].rsplit('/', 1)[0]
            if folder in seen:
                continue
            seen.add(folder)
            (OUT / key).mkdir(parents=True, exist_ok=True)
            for i in (0, 1):
                dest = OUT / key / f'{folder}_{i}.jpg'
                if not dest.exists():
                    try:
                        dest.write_bytes(urllib.request.urlopen(f'{BASE}{folder}/{i}.jpg', timeout=30).read())
                    except Exception as exc:  # noqa: BLE001
                        print('missing', folder, i, exc)
                        continue
                got += 1
    print(got, 'photos of', len(seen), 'exercises in', len(WANT), 'machines')


if __name__ == '__main__':
    main()
