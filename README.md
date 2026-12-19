# Food Scanner

Scan a product barcode with the camera to see organic status, ingredients, additives, allergens, Nutri-Score, NOVA, nutrition and origin (Open Food Facts). A second scan reads the printed expiry date on the pack and shows days left.

Version is set in `app/build.gradle` (`versionName`). The built APK is named `Food Scanner v<version>.apk` and published to the `apk` branch by the GitHub Actions workflow.

## Updating without uninstalling
Every build is signed with the same key (`app/release.keystore`). For each new release raise `versionCode` by 1 and set the new `versionName` in `app/build.gradle`. Android then installs the new APK over the old one and keeps your settings and history. Do not replace or delete the keystore.
