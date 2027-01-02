# NexGigs Android app

The Android app (`com.nexgigs.app` on Google Play) is a thin shell that shows nexgigs.com. Pages, copy and features are always the live site. No new build is needed for those.

These parts are fixed when the app is built, and only change on phones after a new build goes to Google Play:

| Part | Where it lives |
| --- | --- |
| App icon and opening (splash) picture | `app/src/main/res/mipmap-*`, `drawable-*`, drawn from `public/icons/connected-n.svg` |
| Long-press shortcuts | `app/src/main/res/xml/shortcuts.xml` and `values/strings.xml` |
| Colours of the status and navigation bars | `app/src/main/res/values/colors.xml`, `styles.xml` |
| Start page | `defaultUrl` in `app/build.gradle` |
| Version | `versionCode` and `versionName` in `app/build.gradle` |

`twa-manifest.json` describes the same things in one place. Nothing builds from it, so a change there alone does not reach a phone. `tests/android-app.test.cjs` fails when the shell and the site (`public/manifest.json`) drift apart.

## When the logo, shortcuts or colours change on the site

1. Logo: `node scripts/android-icons.cjs` redraws every Android picture from `public/icons/connected-n.svg`.
2. Shortcuts: edit `shortcuts.xml`, `strings.xml` and `twa-manifest.json` to match `public/manifest.json`.
3. Raise `versionCode` by one and `versionName` in `app/build.gradle`, and the same two numbers in `twa-manifest.json`. Google Play refuses a code it has seen before.
4. `npm test`, then make the release below.

## Check that it builds (no key needed)

```powershell
& (Resolve-Path "$HOME\.gradle\wrapper\dists\gradle-8.13-bin\*\gradle-8.13\bin\gradle.bat") --no-daemon -p android-app assembleDebug bundleRelease
```

Without the key's password the release bundle comes out unsigned, and Google Play refuses an unsigned bundle, so it can't go out by mistake. `local.properties` (not committed) must say where the Android SDK is: `sdk.dir=C:/Users/<you>/AppData/Local/Android/Sdk`.

## Make the signed bundle (owner)

The upload key (`nexgigs.keystore`) and its passwords are never committed and never pasted into a chat.

```powershell
& '.\android-app\build-release.ps1' -Keystore 'C:\path\to\nexgigs.keystore'
```

It asks for the keystore password, the key alias and the key password, builds, and then checks the bundle against the keys nexgigs.com trusts. Green "Ready to upload" means the file to upload is `android-app\app\build\outputs\bundle\release\app-release.aab`.

By hand, if the script gives trouble (same result):

```powershell
$env:NEXGIGS_KEYSTORE_FILE = 'C:\path\to\nexgigs.keystore'
$env:NEXGIGS_KEYSTORE_PASSWORD = (New-Object System.Net.NetworkCredential('', (Read-Host 'Keystore password' -AsSecureString))).Password
$env:NEXGIGS_KEY_ALIAS = Read-Host 'Key alias'
$env:NEXGIGS_KEY_PASSWORD = (New-Object System.Net.NetworkCredential('', (Read-Host 'Key password' -AsSecureString))).Password
& (Resolve-Path "$HOME\.gradle\wrapper\dists\gradle-8.13-bin\*\gradle-8.13\bin\gradle.bat") --no-daemon -p android-app clean bundleRelease
keytool -printcert -jarfile android-app\app\build\outputs\bundle\release\app-release.aab
```

The `SHA256` line `keytool` prints must be one of the two fingerprints in `public/.well-known/assetlinks.json`. Close that PowerShell window afterwards so the passwords are gone.

## Upload to the closed test (owner)

1. Open [Google Play Console](https://play.google.com/console), pick NexGigs, then **Test and release > Testing > Closed testing**.
2. On the track **Closed testing - Alpha** (its testers are the `nexgigs-testers` Google Group) choose **Manage track**, then **Create new release**.
3. Upload `app-release.aab`. The release name fills itself in with the version.
4. Paste release notes, then **Next**, **Save**, and **Send for review** (or **Start rollout**) on the review page.
5. To keep everyone on the same version, do the same on the other closed track, **Closed testing - 1.0.3 (4)** (its testers are the "Internal Team" email list): **Create new release**, **Add from library**, pick the same version, and send it for review too.
6. When Google approves it, testers get it as a normal Play Store update. Uploading a new build does not remove anyone from the test.
7. Look at **Policy status**. On Jan 1, 2027 it showed one issue, "App must target Android 16 (API level 36) or higher". This build targets API 36, so the issue should clear once no track still carries an older build. If it stays, open it and see which build it names.

## After the update reaches a phone

- The icon is the orange Connected N on off-white, not the fist.
- Press and hold the icon: Browse Jobs, Post a Job, Messages, Earnings. Each opens its page inside the app.
- Opening the app shows the N on off-white, then the home page, with no browser address bar at the top. An address bar means the link between the app and nexgigs.com broke (`assetlinks.json`), which needs fixing before more testers join.
