# Restored features in Coach mode

Keep the Today / Progress / Map / Friends / You navigation. Extra features belong in details and sheets, not an expanded dashboard.

| Entry | Contents |
| --- | --- |
| Today → Tools → More; You → More tools | Searchable grouped tools |
| Friends → Challenges | Country quests, calorie challenges, daily/weekly/squad goals, friend QR passes |
| Progress → … | Progress photos and comparison, race predictions, exercise charts and BMI |
| Today → Workouts → Set log & split | Completed-set table, editable weights and reps, rest settings, custom rotation, one-off exercise logging |
| Guided workout → Rest | Saved rest interval; guided sets retain their actual reps and entered weights per round |
| Meal sheet → Food library & more | Food catalog, UPC/EAN lookup, recipe reader and nutrition-driven Pip |
| Pip → food icon | Nutrition-driven hunger/fullness, dialogue, head rub and existing species animations |
| Map → options | Walk/run/cycle, route preferences and ordered stops; selected routes support maneuver/voice guidance and rerouting |
| You → Edit profile | Name, username and body/profile details |
| You → App guide | Replay the Coach tour; eligible new accounts see it once after setup |

Feature modules mount on demand. The classic tab layout remains off. Existing App Store configuration edits are separate and were preserved.

New accounts no longer receive generated starter history. Existing records are not deleted. Legacy water values are read only for the active account and merged into the new charts without overwriting newer Coach entries.

Regression coverage: `node scripts/test-coach-restored-features.cjs` exercises actual guided-screen callbacks, independent set results, write retries, hydration isolation, activity type, cycling steps, repeated Finish, account switches and failed activity persistence. Existing account-isolation, workout-logging, community-goal, country-quest, calorie-challenge, Pip rhythm and release-guard checks also pass.

Browser checks use an isolated test profile with mocked authentication/database HTTP responses. They cover restored screens, single headers, friend-link confirmation, route controls, and every forced-action tutorial target. No real account or database records are used. Device GPS, spoken rerouting, camera barcode scanning and two-account challenges still need physical-device/integration checks.

The repository already has TypeScript errors; compare against the pre-change baseline rather than claiming a clean typecheck. Two older UI test harnesses (`test-rest-interval.cjs`, `test-workout-routine-session.cjs`) fail before exercising assertions because their mocks do not include `InteractiveScaleRuler`, which was already imported by the incoming redesign. The new behavior tests cover actual guided-session persistence and existing pure workout-logging checks cover checked sets and failed writes.
