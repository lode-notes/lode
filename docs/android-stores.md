# Android stores: Lode 1.6.3

Package `app.lode.mobile`, code `1006003`, Android 8+, arm64 and x86_64. The [candidate workflow](../.github/workflows/android-stores.yml) checks out the exact public `v1.6.3` commit separately from the store tooling. Both candidates omit the hosted Sync variables. The F-Droid recipe additionally patches the online opt-in. Do not use the unpatched workflow APK as the F-Droid binary.

## Signing and installed projects

The GitHub `v1.6.2` APK has code `1006002` and signer SHA-256 `8d80b0cc3100c669e367b7ca1f330c49a94b8a3d8087ab1a6019d2b800e2c0a5`. Match this with `keytool -list -v -keystore <release-keystore>` before choosing Play App Signing. To support updates from GitHub, import that existing **app signing key** using Play Console's instructions. Keep the private key backed up outside Git. The **upload key** signs the AAB and can be separate. Do not use another app's signing key or an Android debug key.

By default F-Droid signs its own build, so users cannot switch between that build and the GitHub/Play build in place. Export local projects before switching. Verify restoring a ZIP on a second device before removing an installation. If compatible updates are required, arrange a reproducible build of the patched variant with F-Droid before submission.

## Play Console

1. Run **Android store candidate** on the default branch. For signed output, configure repository secrets `PLAY_UPLOAD_KEYSTORE_BASE64`, `PLAY_UPLOAD_STORE_PASSWORD`, optionally `PLAY_UPLOAD_KEY_PASSWORD`, and variables `PLAY_UPLOAD_ALIAS`, `PLAY_UPLOAD_CERT_SHA256`. Select **Sign the AAB**. The workflow only builds and checks artifacts.
2. Alternatively sign locally with JDK 21 and [bundletool 1.18.3](https://github.com/google/bundletool/releases/tag/1.18.3). Set `JAVA_HOME`, put its `bin` on PATH and run from the tooling checkout. Let jarsigner prompt for passwords.

   ```sh
   jarsigner -keystore /path/to/upload.jks -signedjar Lode-play.aab Lode-unsigned.aab YOUR_ALIAS
   python scripts/check-play-bundle.py Lode-play.aab bundletool-all-1.18.3.jar --upload-cert YOUR_UPLOAD_SHA256
   ```

3. In [Play Console](https://play.google.com/console/) create a free app, default English (US), Productivity. Use the [listing and graphics](../fastlane/metadata/android/en-US/). Screenshots use the tagged UI with sample notes and a simulated Android bridge. Compare with a release install on a phone. Set the support address and public privacy policy URL.
4. Upload **Lode-play.aab** to internal testing. Confirm package, signer, version, target SDK 36, device support and 16 KB compatibility in App Bundle Explorer. Install from Play over a disposable 1.6.2 project and check data, capture, recording, import, export and printing.
5. Review App content, data safety, audience, content rating, ads, app access and distribution countries. Local projects require no login. Verify network behavior with Offline mode on and off, including external media, plugin permissions, downloadable engines and third-party services. Review downloaded code against [Play policy](https://support.google.com/googleplay/android-developer/answer/9888379) before submission. Do not infer data declarations from permissions alone. Follow any testing requirements shown for this account.

## F-Droid

Copy the **contents** of [packaging/fdroid/metadata](../packaging/fdroid/metadata/) to `metadata/` in a fork of [fdroiddata](https://gitlab.com/fdroid/fdroiddata). Include the adjacent patch directory. The tag predates the Fastlane listing, so keep the recipe description and supply graphics separately if requested.

```sh
fdroid rewritemeta app.lode.mobile
fdroid lint app.lode.mobile
fdroid build -v app.lode.mobile:1006003
```

Inspect scanner findings and test the resulting APK. Check declining the online prompt from both Settings and the plugin catalog leaves downloads blocked. Verify optional downloads are opt-in. Submit the recipe and patches by merge request with build logs and the [public releases](https://github.com/lode-notes/lode/releases). Public history starts December 2026: document actual users for the [early inclusion exception](https://f-droid.org/en/docs/Inclusion_Policy/) or wait for six months of active public development. Download counts alone are not unique users.

For subsequent releases update the commit pin, version, code, changelog and validator default together. Recheck the patches against the new source before enabling automated updates.
