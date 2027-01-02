# Building and publishing Lode

Read this guide when preparing builds, investigating packaging failures, or publishing a release. Platform commands and signing setup are in [Release builds](release-builds.md).

## Production releases

- When publishing a Lode app release, follow the [README's pending official plugins checklist](../README.md#releasing-lode) and verify the resulting plugin catalog entries.

- GitHub release descriptions should tell users which file to download. The [Release download guide workflow](../.github/workflows/release-download-guide.yml) adds platform logos and direct links for assets actually attached to the release. Run it with the published tag to refresh an older release or include a later upload. Keep release highlights and upgrade notes outside the generated download block.
- Before building any new production release for GitHub or the website, check the last published app version and bump it. Use one app version across Windows, Linux, macOS, Android, and iPhone: patch for fixes (e.g. `v1.0.1`), minor for backward-compatible features (e.g. `v1.1.0`), and major for breaking changes. Do not replace previously published binaries with a different build under the same version.
- Keep the app version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json` in sync. Use the matching `v<version>` Git tag and verify the packaged versions and increasing store build numbers before publishing. Local test builds and website-only edits do not require an app version bump. See [release builds](release-builds.md).

### Keep release builds efficient

1. Finish implementation on `main` and run the narrowest check for each changed feature. For a failing CI test, inspect its error and reproduce that test before starting another platform build.
2. Run `node scripts/set-release-version.mjs <version>` to update the npm, Cargo, and Tauri declarations together. Run `cargo metadata --locked --no-deps --format-version 1 --manifest-path src-tauri/Cargo.toml` and `npm run i18n:check` before committing. Wrap user-facing app text in `t(...)` and fill missing translations through Google Translate.
3. Push the final candidate to `main` once. Preview checks still run, but do not wait for every preview build before starting release staging. Review any failures relevant to the changed features before publishing.
4. Tag the candidate once and create an empty draft release for that tag.
5. Use the local release guide when available, or dispatch **Linux and Android packages** once with `draft_tag`. Windows and both Linux architectures build in parallel with the selected Apple and Android jobs. The tagged Windows build runs its packaging and signature checks; the broader suite runs in preview CI. Linux staging verifies RPM metadata and the packaged file list; preview CI also installs the RPM on Fedora. See the [signed update procedure](release-builds.md#signed-desktop-updates).
6. Wait for the selected jobs, inspect failures, and rerun failed jobs from the same run when the source is unchanged. Publish the draft after the automated package checks pass and its packages and signatures are attached. The release event prepares the Nix package, runs the configured Windows distribution jobs, and refreshes the download guide. For recovery, run **Nix release package** separately once both AppImages are public, then refresh the guide.

Release verification is automated. Do not ask the release owner to install builds, test on physical devices, or exercise live services. Manual troubleshooting guides are outside the release checklist. Store-specific submission rules still apply when submitting to a store.

The iOS simulator workflow accepts an existing tag so a retry can use updated workflow steps while building the original tagged source. Select `publish` on the default branch to attach the verified ZIP and refresh the guide for an already-published release. Use the Intel runner to cross-build the Apple silicon simulator app when native runners are at capacity.

Keep the release tag fixed while its jobs run. A source correction requires a new candidate and fresh artifacts for the affected platforms. Record the commit and workflow run IDs so results from different candidates stay identifiable. Keep build caches through release verification and remove rebuildable local outputs after publication.

## iOS simulator signing

Both simulator build paths skip signing and verify that the app and its embedded share extension contain ARM64 simulator executables. Physical-device and App Store builds use the [iPhone distribution procedure](release-builds.md).

## Failed release attempts

Inspect the failed step and annotations before dispatching another workflow. A job cancelled before any steps ran can indicate runner capacity. A compiler failure needs a source correction. Keep successful artifact run IDs with the candidate commit and avoid rebuilding identical candidates.
