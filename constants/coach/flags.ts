/**
 * Feature flags for the coach version of Footprint.
 *
 * Today stays focused on a short daily plan. Advanced features are reached through grouped tools,
 * Progress details, Friends' Challenges entry and the map's route-options sheet.
 *
 * These flags describe available features; entry points are registered in constants/coach/tools.ts.
 * Coach mode keeps the classic tabs and their tutorial hidden. Real accounts start with empty history.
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
  boxing: true,
  muscleRanks: true,
  sorenessMap: true,
  racePredictor: true,
  nutritionPet: true,
  countryQuests: true,
  calorieChallenges: true,
  progressPhotos: true,
  labelReceiptRecipeReaders: true,
  qrFriendSharing: true,
  /** Sample history is reserved for explicit development previews, never real accounts. */
  starterHistory: false,
  /** Photo meal logging uses the AI server; it stays on as one of three ways to log a meal. */
  photoMealLogging: true,
} as const;

export type FeatureName = keyof typeof FEATURES;

export function isEnabled(name: FeatureName): boolean {
  return FEATURES[name];
}
