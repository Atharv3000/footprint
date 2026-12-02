import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Age gate, asked during setup (onboarding step "Your physiology").
 *
 * The age question is neutral: the picker allows any age and gives no hint of the cut-off. Someone who
 * enters an age under MIN_AGE cannot continue, and that result is remembered on the device so going back
 * and picking a higher age does not work. (This replaced an "I confirm I'm 13 or older" checkbox, which
 * regulators see as inviting children to tick it.) Not legal advice; see docs/legal-checklist.md.
 */
export const MIN_AGE = 13;
/** Lowest age the picker offers. Well under MIN_AGE on purpose, so the picker does not reveal the cut-off. */
export const AGE_PICKER_MIN = 5;
const KEY = '@footprint_age_confirmed_v1';
const BLOCK_KEY = '@footprint_age_blocked_v1';

export function isOldEnough(age: number): boolean {
  return Number.isFinite(age) && age >= MIN_AGE;
}

export async function isAgeConfirmed(): Promise<boolean> {
  try {
    return !!(await AsyncStorage.getItem(KEY));
  } catch {
    return false;
  }
}

/** Record that the user gave an age of MIN_AGE or more (stores when, not the age itself). */
export async function saveAgeConfirmation(): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify({ minAge: MIN_AGE, confirmedAt: new Date().toISOString() }));
}

/** True once an under-age answer was given on this device. */
export async function isAgeBlocked(): Promise<boolean> {
  try {
    return !!(await AsyncStorage.getItem(BLOCK_KEY));
  } catch {
    return false;
  }
}

/** Remember an under-age answer (stores when, not the age itself) and drop any earlier confirmation. */
export async function saveAgeBlock(): Promise<void> {
  await AsyncStorage.setItem(BLOCK_KEY, JSON.stringify({ blockedAt: new Date().toISOString() }));
  await AsyncStorage.removeItem(KEY).catch(() => {});
}
