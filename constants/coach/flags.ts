/**
 * Feature flags for the coach version of Footprint.
 *
 * The coach app keeps one job: a short daily plan for people who are new to exercise. Everything that
 * doesn't serve that job is switched off here rather than deleted, so any of it can come back by
 * flipping a flag. The files for these features are untouched.
 *
 * Back on, from Today's tools grid: the rep counter, body fat, the soreness map, muscle ranks (under
 * badges) and the receipt and label readers.
 */
export const COACH_MODE = true;

export const FEATURES = {
  /** The old seven-tab app (map, log, calorie tracker, community, profile). */
  classicTabs: false,
  /** The first-run tutorial that walks through the classic tabs. */
  classicTutorial: false,
  bodyFatScanner: true,
  cameraRepCounter: true,
  /** Photo of a gym machine: what it is and how to use it (components/coach/MachineScanSheet.tsx). */
  machineScanner: true,
  boxing: false,
  muscleRanks: true,
  sorenessMap: true,
  racePredictor: false,
  nutritionPet: false,
  countryQuests: false,
  calorieChallenges: false,
  progressPhotos: true,
  labelReceiptRecipeReaders: true,
  qrFriendSharing: false,
  /** A new account's first plan comes with two weeks of sample history (constants/coach/starter.ts). */
  starterHistory: true,
  /** Photo meal logging uses the AI server; it stays on as one of three ways to log a meal. */
  photoMealLogging: true,
} as const;

export type FeatureName = keyof typeof FEATURES;

export function isEnabled(name: FeatureName): boolean {
  return FEATURES[name];
}
