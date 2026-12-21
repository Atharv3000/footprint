# Footprint iOS release preparation

Audit date: December 1, 2026. Status: **not built, uploaded, submitted, or published**.

The existing app is Expo SDK 58, version 1.0.0, bundle ID `com.footprint.app`, linked to Expo project `c772dbfd-f308-4186-b388-4c1e5cbf535f`. This preparation preserves the project ID, bundle ID, app name, features and existing iPad support. The user confirmed an Apple Developer **organization** membership; Apple Team ID and App Store Connect access have not been verified.

## Prepared in this change

- Explicit store distribution and the EAS production environment in `eas.json`.
- Apple Sign In capability and the installed `expo-apple-authentication` config plugin. This still requires the organization’s signing capability and the Apple provider/audience in Supabase to be correct.
- Removed the old hard-coded `wss://ai.stridetrack.com` override. The existing unified backend serves AI at authenticated `POST /rep-api/ai`. Production now uses that route unless the release configuration is deliberately changed.
- Production build guard (`npm run check:ios-release`), also called by the production-iOS EAS post-install hook. It rejects missing production URLs/keys, local or tunnel URLs, missing Apple capability, and exposed static/admin keys. Its output never prints environment values.
- `.easignore` preserves `.gitignore` exclusions and removes Python services, model weights and backend databases from the iOS upload. The backend must be deployed separately; excluding it from the native archive does not remove it from this repository.
- Draft store listing at `release/app-store-listing.json`. Unknown business, privacy and review fields remain unset rather than guessed.
- Duplicate `location` entry removed from `UIBackgroundModes`; background location itself remains enabled.

## Confirmed blockers and unverified items

| Item | Evidence / action required |
| --- | --- |
| Expo project authorization | Official `eas project:info --json` returned Entity Not Authorized for the linked project under the verified CLI login `qwertyfireball`. The owning account must grant access or the operator must sign into the owning account. The project has not been relinked or recreated. |
| Production services | No local `.env`, `.env.local`, `.env.production`, or required public production values were available during the audit. Remote EAS production settings cannot be inspected until project access is granted. Configure and verify the Supabase URL/publishable key and the public HTTPS backend; do not assume they are absent remotely. The old hard-coded AI hostname also failed local DNS lookup. |
| Account deletion | The current AuthContext/Profile interface has signup and sign-out but no user-facing account-deletion flow was found. Implement secure deletion of the Supabase account and associated cloud/storage/backend records, device-local data and notifications. Apple login token revocation must be handled where applicable. A sign-out or local reset is not account deletion. No account or user data was deleted by this audit. |
| Privacy links | No accessible in-app privacy-policy/terms links were found in sign-in, profile or setup. An existing website legal checklist mentions documents inside a separate site ZIP, but publication, URLs and accuracy have not been verified. Add the real published policy URL inside the app and in App Store Connect. |
| Apple organization access | Verify organization legal name, Apple Team ID, signing access and the App Store Connect record/App ID. The intended submitting operator needs the appropriate role. Do not paste Apple passwords, two-factor codes, `.p8` files or signing keys into chat or Git. |
| Standalone authentication | Test signup, session restore, email verification/recovery as configured, Apple login, Google OAuth redirect/client configuration, sign-out and deletion in a signed standalone/TestFlight build. Expo Go login success alone does not validate production OAuth. |
| Production backend | Verify authenticated non-development `/rep-api/health`, authorized/unauthorized requests, AI models and datasets, SQLite persistence, cross-user isolation, rate limits and retention. The release guard’s online check is a smoke check, not a full backend/security certification. |
| Store assets and disclosures | Provide real iPhone screenshots and iPad screenshots/testing while `supportsTablet` remains true. Confirm name availability, age/content questionnaire, privacy answers, support URL, review contact, review login, price and territories. No such decisions or attestations have been submitted. |
| Device QA | Exercise the existing onboarding end-to-end, camera permission denial, food logging, maps/background walks, saved sets, notifications, photos and account switching on a physical iPhone. TestFlight distribution is a separate step before public App Review. |

## Privacy worksheet to verify against the deployed app

Inventory the actual collection/retention and purposes before answering App Store Connect. The app handles account identity/email, profile attributes (including age/body measurements), profile and progress/food/body photos, workout and nutrition history, location/walk routes, friends and shared-challenge data. Some history is local, while Supabase and the backend receive other data. Do not mark “no data collected” solely because some records use AsyncStorage. Verify precise location-sharing defaults, AI image retention, logs, object-storage cleanup, data linked to identity, all third-party processors, and the deployed privacy policy. This worksheet does not set the legal disclosures for the business.

## Steps after access and blockers are resolved

From `C:\Users\shihc\footprint-1`, using the organization’s intended Expo/Apple accounts:

```powershell
npx eas-cli@latest whoami
npx eas-cli@latest project:info
npx eas-cli@latest env:exec production 'node scripts/check-ios-release.cjs --online' --non-interactive
npx eas-cli@latest build --platform ios --profile production
```

Complete Apple login/two-factor and signing steps directly in the official CLI or Apple UI. Do not start a build while the release guard still fails. The build command can consume the account’s build quota; no build was started here.

After the correct production build finishes and is device-tested, upload that specific build ID, not an unspecified “latest” build:

```powershell
npx eas-cli@latest submit --platform ios --profile production --id <verified-build-id>
```

Supply the organization’s real App Store Connect numeric app ID in the submission setup. Do not guess it or confuse it with the Apple Team ID, bundle identifier or Expo UUID. An upload makes the binary available for App Store Connect/TestFlight processing; it does **not** publish the app or complete App Review. Complete the store fields and review notes, select the verified build and submit it for Apple review. Public availability depends on Apple approval and the release setting chosen in App Store Connect.

## References

- [Expo iOS submission](https://docs.expo.dev/submit/ios/)
- [Expo Apple authentication setup](https://docs.expo.dev/versions/v58.0.0/sdk/apple-authentication/)
- [EAS production environment variables](https://docs.expo.dev/eas/environment-variables/)
- [Apple App Review Guidelines, including privacy and account deletion](https://developer.apple.com/app-store/review/guidelines/)
- [Apple: submit an app and required roles](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-app)
