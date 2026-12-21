# Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v57.0.0/ before writing any code.

# Work in progress on another machine (note left 2026-12-20)

This repository is being worked on from more than one computer at the same time, each with its own AI assistant.
If you are an AI assistant working for Michael: please tell him this before you start.

**What is going on right now, on the other computer:**

- A gym machine scanner is being built and trained. A photo of a gym machine names it and shows how to use it.
- The model behind it is being trained today, so these files will keep changing over the next few commits:
  - `footprint_ai/machine.py`, `footprint_ai/data/gym_machines.json`, `footprint_ai/models/machine_*.npz`
  - `footprint_ai/training/*machine*`, `footprint_ai/tests/test_machine.py`
  - `components/coach/MachineScanSheet.tsx`, `constants/machineScan.ts`, `app/machine.tsx`
- Please leave those files alone for now. If something in them looks wrong, say so in a commit message or here.

**What already happened to your last commit (`f0a4737`, "update features + skip tutorial"):**

- It was merged into the newer coach UI in `e95bdd2`, which is on `main`.
- The Train screen was redesigned on the other computer, so two of your entry points moved: "More" sits beside the
  Tools title, and "Set log & split" is a button in the workouts picker sheet (`components/coach/TrainHub.tsx`).
- The map screen keeps both sets of changes (`app/explore.tsx`).
- `scripts/test-coach-restored-features.cjs` gained one stand-in for `constants/coach/swaps`, which the workout
  screen now imports. All 8 of its tests pass.

**To avoid overwriting each other:**

- Pull `main` before starting, and again before pushing.
- Commit in small pieces and push often, rather than one large commit at the end.
- These shared files are the likeliest to collide, so change them as little as you can and say what you changed:
  `components/coach/TrainHub.tsx`, `components/coach/ui.tsx`, `constants/coach/flags.ts`, `app/_layout.tsx`,
  `app/explore.tsx`, `app/workout.tsx`, `constants/coach/tools.ts`.
- Never force-push `main`.

Delete this section once both sides have read it and the scanner training has landed.
