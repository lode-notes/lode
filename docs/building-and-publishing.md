# Building and publishing Lode

Read this guide when preparing builds, investigating packaging failures, or publishing a release. Platform commands and signing setup are in [Release builds](release-builds.md).

## Production releases

- When publishing a Lode app release, follow the [README's pending official plugins checklist](../README.md#releasing-lode) and verify the resulting plugin catalog entries.

- GitHub release descriptions should tell users which file to download. The [Release download guide workflow](../.github/workflows/release-download-guide.yml) adds platform logos and direct links for assets actually attached to the release. Run it with the published tag to refresh an older release or include a later upload. Keep release highlights and upgrade notes outside the generated download block.
- Before building any new production release for GitHub or the website, check the last published app version and bump it. Use one app version across Windows, Linux, macOS, Android, and iPhone: patch for fixes (e.g. `v1.0.1`), minor for backward-compatible features (e.g. `v1.1.0`), and major for breaking changes. Do not replace previously published binaries with a different build under the same version.
- Keep the app version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json` in sync. Use the matching `v<version>` Git tag and verify the packaged versions and increasing store build numbers before publishing. Local test builds and website-only edits do not require an app version bump. See [release builds](release-builds.md).

### Keep release builds efficient

1. Finish implementation on `main` and run the narrowest check for each changed feature. For a failing CI test, inspect its error and reproduce that test before starting another platform build.
2. Bump the app version once across the npm, Cargo, and Tauri manifests and lockfiles. Run `cargo metadata --locked --no-deps --format-version 1 --manifest-path src-tauri/Cargo.toml` and `npm run i18n:check` before committing. Wrap user-facing app text in `t(...)` and fill missing translations through Google Translate.
3. Push the candidate to `main` once. Windows, Linux, Android, and macOS preview jobs run there. Read their results before creating the release tag. Documentation-only pushes skip those package jobs.
4. Tag the final candidate once and create its draft release. The tag starts the iOS simulator build. Windows and macOS preview jobs run on branches, which avoids rebuilding them just because the tag was pushed.
5. Stage signed desktop updates through **Linux and Android packages** with `draft_tag` and `include_macos`. Dispatch this once for the final tag. These signed packages have a different build configuration from development previews. Follow the [signed update procedure](release-builds.md#signed-desktop-updates).
6. Wait for the selected jobs, inspect failures, and rerun failed jobs from the same run when the source is unchanged. Download successful artifacts from that exact commit for attachment. Publish the draft after its required assets and signatures are attached, then let the release workflows generate the remaining packages and download guide.

The iOS simulator workflow cross-compiles its ARM64 simulator app on an Intel macOS runner to avoid the Apple silicon runner capacity queue. Check the job annotations when a queued job is cancelled before it starts.

Keep the release tag fixed while its jobs run. A source correction requires a new candidate and fresh artifacts for the affected platforms. Record the commit and workflow run IDs so results from different candidates stay identifiable. Keep build caches through release verification and remove rebuildable local outputs after publication.

## iOS simulator signing

The simulator workflow sets `XCODE_XCCONFIG_FILE` to an unsigned simulator configuration so Xcode receives signing settings during both build and archive. Arguments after Tauri's `--` are Cargo arguments. Use the workflow configuration for Xcode settings.

## Failed release attempts

Inspect the failed step and annotations before dispatching another workflow. A job cancelled before any steps ran can indicate runner capacity. A compiler failure needs a source correction. Keep successful artifact run IDs with the candidate commit and avoid rebuilding identical candidates.
