# Lode Sync: roadmap, clients, and protocol

Lode Sync is an optional paid hosted service in production on Windows, Linux, and Android. The client, encryption code, and protocol are public; the official server implementation is private. The default Lode build edits, saves, searches, and exports local files without a Sync account or any backend checkout.

## Product scope

- **Scope:** Desktop syncs selected notes and folders. Configured mobile builds support offline Markdown creation, editing, renames, deletions, and Inbox capture. Both can upload attachments and open synced attachments on demand. Settings and plugin data stay local.
- **Local state:** Saves write to disk first. The client queues changes durably, waits about 2.5 seconds for edits to settle, and retries after disconnects. Stable IDs, revisions, and tombstones preserve identity across edits, renames, and deletions.
- **Peer updates:** After the service accepts a change, a private project signal wakes open desktops and foreground phones. Lode also pulls when it rejoins and continues periodic polling if signals are delayed or unavailable.
- **Encryption:** The client encrypts names, paths, and contents with a project key. A passphrase and a separate recovery key can each unlock that key. Account sign-in and project unlock are separate.
- **Hosted service:** Supabase Auth, Postgres, private Storage, and Stripe enforce account access, quotas, and billing. See [Lode Sync](https://lodenotes.com/sync/) for current availability.

Use a single sync service per project. Hosted deployment, billing, and recovery evidence live in the private backend runbooks. The public client and its local unit tests run without that checkout.

For a release candidate, run the [Sync release check](lode-sync-release-check.md) with Windows and a physical Android phone on the same disposable stack.

[Project Git](site/src/content/docs/workflows/git.md#schedule-free-git-backups) is a free desktop plugin for scheduled backups of commits to a remote you configure. Its schedule runs locally while the project is open. Use a separate project for Lode Sync.

## Desktop Sync

Sync-enabled builds also offer password sign-in under **Password** for accounts with an operator-assigned password (such as store review accounts). Password sign-in uses the normal hosted authentication and saved-session flow; it does not create an account or set a password.

Sync-enabled desktop builds support six-digit email sign-in, subscription status and usage, Stripe Checkout and the billing portal, and opt-in encrypted project enrollment. **Turn on Sync** confirms recovery-key setup and the reviewed upload selection together. The client persists the approval and project envelope before contacting the service and activates the worker once enrollment is confirmed. Individual attachments can be queued for upload. **Pause Sync on this device** stops the project worker and clears upload approval for that folder on this device. Local notes and attachments stay in place. Cloud access and syncing on other devices continue. Uploads require a fresh review on resume.

The upload review shows which files will sync and why others stay on this device. Notes can contain up to 360 KiB (368,640 UTF-8 bytes), and attachments can be up to 26,214,367 bytes before encryption. Files blocked by these limits appear in **Sync activity**. Attachment upload progress reports confirmed encrypted bytes.

First-upload approval is bound to the paths, kinds, file metadata, and SHA-256 hashes of selected files eligible for upload. If eligible bytes change while preserving their size and timestamp, the approval still becomes stale. Builds with earlier metadata-only approvals require a new review. Content hashes are used locally and aren't sent to the service as part of the preview.

To set up a second desktop, sign in and choose **Set up Sync → Open my project on this device**. Unlock the project, name the new folder, and choose where to create it.

Choose **Connect a folder that already has notes** to use an existing folder. Select a local folder and a synced project, then choose **Preview connection** to see how many notes match, will download, or need review. Matching notes share a file. When the local and cloud text differ at the same path, Lode keeps the local note and saves the cloud version under a separate name. Connect the folder, then review and approve uploads after the first download finishes.

In **Sync activity**, open the saved copy and choose **Sync at separate paths**. The review shows both filenames. Lode queues the cloud copy under its separate name, then releases the local note at the original path for upload once the cloud rename is confirmed.

In **Review upload selection**, search for folders and files, select folders in the tree, and use **Excluded notes** to see which individual notes will stay on this device. If files change before approval, Lode lists the affected paths and keeps your choices for the next preview.

Choose **Notes only**, **Notes and new attachments**, or **Also sync attachment moves and deletions**. To send only specific attachments, choose **Choose attachments one at a time**, then select a file under **Attachment uploads**. Lode verifies the downloaded version before sending changes to known attachments. Moves between selected folders reuse the cloud blob. **Review attachment changes** shows missing files and moves across the upload selection. Keep both sides or, when the source is approved for upload and still missing, queue deletion of the cloud copy.

Downloaded desktop attachments follow later cloud moves, replacements, and deletions when Lode can verify the local version. Lode saves displaced bytes in `.lode-sync-recovery`. A destination collision or local edit appears in **Review attachment changes**. Use **List cloud attachments** to retrieve the current version into a vacant path.

When devices edit separate lines of the same Markdown revision, Lode can combine their changes under the original note. Overlapping edits and edits without a known merge base keep recovery copies. Renames and deletions still use the recovery path when they conflict with edits.

On desktop and mobile, open the original note and select **Resolve conflict** to preview a saved copy or compare it with the original. **Keep this version** puts the selected text at the original path, **Keep both** leaves the versions as separate notes, and **Save a merged version** writes your edited Markdown to the original. With more than one saved copy, **Keep all versions** preserves them all. Discarded content goes to Lode Trash on the device where you resolved the conflict. If the downloaded revision or a saved version has changed, reload the review before applying a choice. Drafts without an available original still use the saved-copy recovery workflow. Separate synced items that collided at the same desktop path can be kept at separate paths through the existing upload approval flow.

Conflict review, comparisons, and device Trash use no new hosted endpoint or background job. Normal Sync sends any retained copies, note updates, or deletions. At launch volumes the added hosting usage should be small and depends mainly on how often conflicts are kept as extra synced notes.

Project settings use a single UTF-8 `.lode` file at the project root. Sync includes it when the root is selected and the file passes the upload review. It uses the existing small-file revisions and recovery copies, without Markdown line merging. Update every device that opens a project before enabling its `.lode` file.

Each note, folder, and attachment name can use up to 255 UTF-8 bytes, including the extension. Older cloud revisions with longer names are available under shortened recovery names on desktop. Choose **Review filenames** in Lode Sync to rename a recovered note or folder. For an attachment, download its recovered copy from **List cloud attachments**. On mobile, open the saved item and choose **Rename** to shorten its path.

On another device, choose **List cloud attachments**, then **Download** beside a file. Lode checks the current revision, authenticates the bytes, verifies size and SHA-256, and writes only if the destination is vacant. In version history, choose **Restore a file version** to review the contents and destination. Desktop writes a new cloud revision with the historical path and contents. Mobile restores an earlier note’s text to the existing path and queues it for upload.

Sync keeps the current copy of each file and up to 15 previous revisions after cleanup. It keeps the five most recent previous revisions and one additional revision per UTC day for today and the previous nine days, when those days contain older changes. Previous revisions expire 30 days after replacement at the latest. Versions already stored when this policy takes effect keep their existing retention window. File history restores individual files.

**Recover a project from a date** opens a point-in-time copy in a new, local project. Pick a backup date and review its file counts and destination before confirming. The service captures one backup per UTC day during the existing maintenance cycle while the account can write, with up to seven days of retention. The recovery picker shows when each backup expires. A backup pins the encrypted revisions and attachment blobs that were current at capture. These bytes continue to count against the account quota until they can be reclaimed. Per-file history applies its own retention rules.

**Download the current cloud copy** saves the cloud project’s notes, folders, and attachments to a ZIP at the location you choose, including attachments not yet downloaded to the device. The review for each action shows which local edits are still queued; the dated backup and cloud ZIP leave those edits in the original project. The ZIP download shows files and bytes copied. Cancel to pause it, then choose **Resume ZIP download** on the same device to continue from the saved files, even after restarting Lode. The cloud snapshot remains available for 24 hours after it was created or last renewed by the download. Both actions require an unlocked project and a network connection.

In **Settings → Lode Sync → Account and subscription**, cloud usage shows current files, file history, project backups, pending attachment reservations, and any bytes awaiting cleanup. Each attachment blob is counted once. Desktop keeps an upload that hits the storage limit queued while continuing to sync eligible writes, including deletions. Deleting a file moves its previous cloud copy into history. Space becomes available when maintenance removes the data after its last retained reference expires.

Keys are separate from account sign-in. Only the device gets the passphrase and recovery key. Local files remain readable on disk, and Lode's private local journal can contain copies of pending note edits, interrupted writes, and shared revisions used for merging. The service sees account information, opaque IDs, item kinds, sizes, and timing. Paths, titles, and contents are encrypted before upload. Keep access to an unlocked device, the passphrase, or the separate recovery key for account recovery.

Use **Share project name** in desktop Sync settings or **Name this project** on mobile. Other unlocked devices read the encrypted name when they refresh their Sync project list. Locked projects show their short ID so you can match the project on both devices.

The emailed code signs you in to Sync. Your project passphrase and the recovery key can each unlock the project. During setup, use **Copy recovery key**, save the key outside the project, and paste your saved copy into **Verify recovery key** before turning on Sync.

On the new device, sign into the same Sync account, select the project, and open **Unlock with another device**. On the unlocked device, open **Approve a new device** for the same project. Use **Scan a QR code** (with the camera or a photo) or **Copy and paste** to send the request and return the approval. In either mode, read the short verification code directly from the other device for each transfer. The request lasts ten minutes. If it expires, choose **Restart device setup** on the new device to generate a fresh one.

Under **Cloud projects**, unlock the project and choose **Download the current cloud copy** to save its current notes, folders, and attachments. **Delete cloud project…** immediately revokes access to that cloud project, its history, and its backups on every device. Confirm with the selected project ID. Files already saved on each device stay there while the server queues cloud cleanup. To remove the local link to a missing cloud project, refresh the cloud project list and choose **Disconnect this project on this device**. Disconnecting keeps local files, saved keys, and recovery journals. Set up Sync and approve a fresh upload review to sync the folder again.

### Account writing defaults

Turn on **Sync writing defaults on this device** in Lode Sync settings on each device that should participate. This shares two settings: the view for new note tabs and whether Markdown linting is enabled. The first device supplies initial values; later devices use the values already on the account. Changing these settings offline queues the latest edit on that device. The next refresh sends each field against the revision it was edited from. If another device already changed the same field, the saved account value wins and you can apply your preference again. Other fields can still sync independently.

Turning this off or signing out restores this device’s defaults and discards its pending preference edits. Saved account values remain available to other opted-in devices. The two settings are account metadata readable by the service and removed from the live database when the auth account is deleted. Project behavior still travels through `.lode`; window geometry, local paths, shortcuts stored on this device, and plugin permissions are outside account preference sync.

The feature uses the existing Supabase database and authentication: one small row per opted-in account, no file storage or realtime subscription, and a refresh at most every five minutes while the app is focused during ordinary use. An edit or reconnect can also trigger a refresh. For example, 100 opted-in accounts active for two hours every day on two devices would make about 144,000 routine calls per 30-day month, plus retries and edits; at 1 KB of response data per call that is about 144 MB. This is an illustrative estimate, excluding headers, and should fit existing low-traffic capacity without a new service or a plan upgrade just for this feature.

### Cancellation and cloud retention

If you cancel in the billing portal, renewal stops for the whole account. Sync stays writable on all devices until the end of your current trial or paid period. After that, cloud projects become read-only. You can still pull notes, browse retained history, and download attachments. Local editing, saving, and export continue.

Cloud copies remain read-only for **15 days after a trial ends without payment** or **60 days after paid access ends**. The Sync account shows the exact export deadline. At the deadline, cloud access ends on every device and Lode queues removal from live storage. Notes and attachments already saved on your devices stay there. Resubscribing before the deadline preserves the remaining cloud copies and lets previously approved folders upload again. After the deadline, set up Sync and review uploads again. Individual revisions continue to expire on their own schedule. [Cloud retention policy](https://lodenotes.com/sync/retention/)

### Build and test the client

Windows, macOS, and Linux builds include the Lode Sync client. The unit tests, including the [independent encryption test vectors](../src-tauri/src/lode_sync/windows_beta/crypto/tests.rs), run without an account, network service, or backend checkout:

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml lode_sync
```

To enable hosted sign-in from the Lode Sync button, set `LODE_SYNC_URL` and `LODE_SYNC_PUBLISHABLE_KEY` to the HTTPS API URL and public key of an authorized test environment before running `npm run tauri -- dev`. Loopback HTTP on `127.0.0.1` is accepted only in debug builds. Never supply a service-role key to the desktop build. The environment must implement the contract below for network operations to work.

With the disposable Supabase and Mailpit stack on loopback, use the local test configuration from the backend runbook, including `LODE_SYNC_TEST_BACKEND_DIR` (absolute path to that checkout) and `LODE_SYNC_TEST_SERVICE_ROLE_KEY` (loopback fixture only). Run the native smoke and optional Windows competing-service check separately:

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml lode_sync_local_windows_account -- --ignored
cargo test --locked --manifest-path src-tauri/Cargo.toml lode_sync_windows_competing_services -- --ignored
```

The native smoke uses disposable vaults with separate persisted worker state. It covers offline retry after reopening the worker, an atomic editor-style save and rename with the original item ID and both decrypted versions, lost acknowledgments, edit/edit and both edit/delete orderings, an expired cursor with a pending edit and retained tombstone, pause and scope changes, local email codes, credential rotation, enrollment, and linking. It also checks attachment replay, verified download, collision refusal, history, the encrypted attachment cap, the pilot quota boundary, and that cloud expiration does not delete local notes or attachments. The separate competing-service check requires Git and a configured OneDrive root. Hosted staging passed the public baseline and rollback-only cursor fixture. The private runbook records an isolated Postgres and private Storage restore with successful decryption.

### Windows staging validation

Set the staging API URL and publishable key as described above, then build once on Windows:

```powershell
& .\node_modules\.bin\tauri.cmd build --no-bundle -- --locked
Get-FileHash -Algorithm SHA256 .\src-tauri\target\release\lode.exe
```

For a clean portable profile, copy only the executable to a fresh writable folder and run it with `--portable` (or name the copy `Lode-portable.exe`). Keep `Lode-data` and the disposable vault separate for each profile.

Use two independent profiles and projects. Enroll with a narrow selection and link an empty project in download-only mode.

1. Edit and rename a selected note offline, restart offline, then reconnect. The peer should get one file with the exact new name and bytes. Both versions should decrypt under the original item ID. The excluded note should stay local.
2. Repeat with an external edit and rename. Verify that an expired cursor resumes with pending edits and retained tombstones intact.
3. Download and verify an attachment, then check filename collisions and version history. Test deletion cancellation and confirmation, then confirm history and attachment requests fail for the deleted project. Disconnect the stale local link and verify local files.
4. Check that a Git worktree and a configured OneDrive root reject enrollment and linking.

Same-host staging checks passed on Windows 11 with independent profiles. Use the distribution build for email sign-in, browser billing, and the final smoke check.

### Billing and quota checks

Staging covered email codes, Stripe sandbox Checkout and the portal, first payment, payment failure, renewal, webhook redelivery, and period-end cancellation. At entitlement expiry, uploads stop while local saves, pulls, history, and attachment downloads continue.

Check both attachment boundaries. A 26,214,367-byte file produces exactly 25 MiB of ciphertext. One extra byte exceeds the cap. An account without room for a full reservation must keep the attachment queued and continue saving locally. The quota smoke used a usage fixture. Track storage, payment fees, and support time in production.

## macOS preview validation

The macOS preview uses the same encrypted protocol as Windows. Use macOS 13.3 or later and a local project on APFS outside iCloud Drive and other managed cloud folders. Refresh tokens and project keys use the local macOS Keychain. A linked empty project may contain Finder's `.DS_Store` file. Keep note names portable; for example, avoid two names that differ only by case. macOS keeps the original file displaced by a remote update, rename, or deletion in `.lode-sync-recovery` inside the project. That hidden folder never syncs. It has no automatic retention limit during the preview; after checking that you're not missing an edit, use Finder's **Go to Folder** to inspect or clear old recovery files.

The [macOS Sync workflow](../.github/workflows/macos-sync.yml) archives a `.app` for both architectures. On pushes and pull requests, it runs the case-sensitive APFS, disposable Keychain, and launch checks on Intel and verifies the architecture of the cross-built Apple silicon app. Manually dispatch **macOS Sync preview** to run those checks natively on both architectures. The default artifacts have no backend configuration. To get staging artifacts without building on a Mac, set the GitHub repository variables `LODE_SYNC_STAGING_URL` and `LODE_SYNC_STAGING_PUBLISHABLE_KEY` to the authorized staging URL and publishable key, then dispatch the workflow with **Build a staging-configured test app** checked. The CI archives are for testing; sign and notarize the distribution build with a stable signing identity before sending it to beta users.

Keep the macOS beta closed until a manually dispatched workflow passes the native checks on both architectures and a tester verifies the following with the staging bundle intended for distribution:

1. Install and launch the app on Apple silicon and Intel. Use a fresh local macOS profile and disposable vaults on APFS. Open a vault through the folder picker, quit, reopen from **Open project**, and reselect the folder if prompted.
2. Request and redeem a real six-digit staging email. Open Stripe sandbox Checkout in the default browser, complete a sandbox payment, and switch back to Lode. Check that Lode refreshes automatically and **Continue setup** appears once write access is granted. Open the billing portal, schedule a cancellation, and check the cancellation date and cloud export deadline after returning. Quit and reopen, check that the saved session and unlocked project key still work, then confirm sign-out clears the session and offline editing still works.
3. Use a Sync-enabled Windows build as the peer. Enroll and approve a selected folder on one device, then link a new vault on the other with the same account and the recovery key. Check both directions after each device has its own upload approval. Save and rename an accented note with spaces while offline, quit and reopen offline, then reconnect. Check exact bytes, no duplicate, no excluded note, and both versions under the original item ID. Repeat with a case-only rename. Check that competing edits produce a recovery copy.
4. Queue an attachment, reconnect and download it on the peer, compare the original bytes, and confirm that a second download cannot overwrite an existing file. Pause and narrow scope; local files must remain intact. After staging entitlement expiry, verify that uploads are blocked while pulls, attachment downloads, history, and local saves still work.

For a worker-only staging check on a macOS runner you control, set the staging build variables from [Build and test the client](#build-and-test-the-client) and supply `LODE_SYNC_STAGING_TEST_TOKEN` for a **fresh, disposable** paid staging smoke account. Run `cargo test --locked --manifest-path src-tauri/Cargo.toml lode_sync_staging_macos_two_vaults -- --ignored`. This checks the real service with two native vaults on one host; it does not verify the bundle, folder picker, Keychain across launches, email delivery, or browser checkout.

Production Auth uses a verified Lode sender. Six-digit signup and returning sign-in passed against the hosted Auth service with two external mail providers. To investigate hosted sign-in, use the Windows distribution build.

## Linux Sync

Build with the [Sync service variables](#build-and-test-the-client) and use a desktop session with an unlocked default Secret Service keyring, such as GNOME Keyring. Sync stores the refresh token and unlocked project keys there. If the keyring is missing or locked, set it up or unlock it and retry. Ordinary local editing still works.

Use a local project on a current Linux kernel (5.6 or later), outside Git and other synced folders, with no nested mounts. Sync uses exact local folder names for upload selection. For projects shared across operating systems, avoid names that differ only by case or Unicode normalization. On Linux, Sync preserves files displaced by remote edits in the hidden `.lode-sync-recovery` folder inside the project. These copies don't sync and aren't pruned automatically.

For a first staging check, open **Settings → Lode Sync**, sign in with an emailed code, and link a new empty vault to a Windows test project using its passphrase or recovery key. Approve a limited upload selection, save and rename a note offline, restart and reconnect, and verify exact bytes and history on Windows. Check an attachment download and restart once more to verify session and keyring access. The optional native keyring test uses an unlocked keyring and writes disposable entries:

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib lode_sync_linux_keyring_round_trip -- --ignored
```

## Mobile Sync

In **Files**, open a synced note or folder’s menu and choose **Keep attachments offline**. Lode saves the current versions of linked and embedded project files. For folders it includes subfolders, files stored there, and attachments linked from those notes even if stored elsewhere. Run it again after adding or replacing files, or to retry interrupted downloads. Files already available offline are skipped.

In a configured Android or iPhone build, tap **Lode Sync**, sign in, and unlock with another device, the Sync passphrase, or the recovery key. Open the project from the Projects picker or choose **Open in workspace** in Sync. The file tree supports creating, renaming, and deleting empty folders.

Project-wide Markdown changes, including note moves and link updates, use an encrypted local undo history. Use **Undo last project change** or **Redo project change** from the command palette. Lode checks the current notes before changing them again. Each change can include up to 1,000 notes or 4 MiB of text changes.

Use **Export notes saved on this device** in the Projects picker or **Export project archive** from the command palette. This works offline and includes saved notes, queued edits, conflict drafts, folders, attachments kept offline, and any attachment waiting to upload whose bytes are still on the device. The ZIP includes a report listing known attachments that could not be included.

Choose **Download the current cloud copy** in the Projects picker or in **Lode Sync**. This requires a connection and includes the attachments saved to Lode Sync. Tap **Recover a project from a date** in Lode Sync to open a daily cloud backup as a separate local project in **Projects**.

On Android, saving Sync changes schedules a one-off job that can send them with the editor closed when Android grants runtime and network access. The job checks for local writes before contacting the service. On iPhone, an upload already in progress can briefly continue when you switch apps if iOS grants time. Opening Lode still wakes Sync promptly.

Open attachments from a note link or the attachment list. To upload from mobile, use **Attachments → Add attachment** or attach a file in the workspace editor. Use the attachment’s **Manage** controls in the Sync view to move it, replace its bytes, or queue a cloud deletion. Each mobile project can queue one blob upload at a time. The attachment list lets you discard a queued blob upload. Moves keep the same item and cloud blob, and replacements create a new version against the revision you selected.

Before disconnecting, open **Attachments** and choose **Keep offline** for each file you’ll need. Files marked **Available offline** open without internet, including after restarting Lode. Files marked **Needs internet** can be opened or saved for offline use when you reconnect. A move keeps the offline copy; if the file is replaced, download the new version with **Keep offline**. Use **Remove offline copy** to free phone storage without deleting the file from Sync. **Sync activity** shows the queued attachment’s path, confirmed upload bytes, and why it is waiting. After a connection drop or app restart, Lode resumes at the offset reported by Storage. If the transfer or reservation expires, Lode starts the upload again from the saved attachment.

Use **Quick capture to Inbox → Save to Inbox** for a quick note. If devices edit separate lines of the same Markdown revision, Lode can merge the edits. Overlapping edits stay available as saved drafts under **Resolve conflict** on the original note. If the original is unavailable, Lode can queue a recovered copy as a new note. Receiving desktops need the corresponding folder in scope. Subscription and quota checks still apply. Blocked saves stay queued. Use desktop to enroll projects or manage billing.

Android Keystore and iPhone Keychain protect the refresh token and project keys. The phone stores downloaded ciphertext and newly saved drafts in app-private storage excluded from backups. If the refresh token expires, you can still save locally and then sign out and sign back in to resume uploading. Before you confirm sign-out, Lode shows how many items have changes that are still only on this phone and offers **Export local ZIP** for each project. Signing out hides that account’s offline data until you sign back in. Uninstalling or clearing app storage removes any saves that haven’t uploaded.

Before distributing a mobile Sync build, build with the authorized [Sync service variables](#build-and-test-the-client) and check against a disposable desktop project:

1. Edit a downloaded note twice in airplane mode, then force-stop and reopen Lode. Verify the latest exact text is queued. Reconnect and check the existing desktop note and its history, then edit the note on desktop and check that it refreshes on mobile.
2. Edit overlapping lines of the same note on two offline devices and reconnect in both orders. On desktop and mobile, open the original and verify the preview and diff. Try keeping one version, keeping both, and saving a merge. Verify discarded text can be restored from Lode Trash. Change the note on a peer while the review is open, let Sync download it, and verify the old review is rejected. Repeat with a remote rename or deletion and verify the draft is still recoverable.
3. Cut connectivity during an upload and reconnect. Verify the edit and two same-title Inbox captures arrive without duplicates. Block subscription writes and verify that downloads continue and saves remain queued.
4. Keep one attachment offline and leave another cloud-only. Restart in airplane mode and check that only the saved attachment opens from the workspace and Sync. Queue a note and an attachment while offline and check **Sync activity**. Review the local change count before signing out and save a ZIP offline. Switch accounts and verify the second account can’t see the first account’s notes, attachments, or queue, then sign back in and confirm access returns.
5. On Android, save with the network disabled and put Lode in the background without force-stopping it. Restore connectivity and exercise the OS job from a test device. Verify the change appears once in cloud history before reopening Lode.

## Sync API contract

Use a signed-in Supabase user's JWT with these PostgREST RPCs (`POST /rest/v1/rpc/<name>`). IDs are UUIDs. Cursors and revisions in JSON responses are decimal strings; send back those strings for `bigint` RPC inputs. Ciphertext is unwrapped standard base64 at the transport layer (raw bytes for Storage objects).

`lode_sync_preferences` reads the signed-in account’s `noteView` and `markdownLint` as `{value, revision}` fields. Omit all arguments for a read. Send `p_note_view` with `p_note_view_revision` and/or `p_markdown_lint` with `p_markdown_lint_revision` to conditionally update those fields. These preference revisions are JSON integers; an unset field has value `null` and revision `0`. Writes with an old revision return the current values and cannot overwrite a newer edit.

| RPC | Inputs and behavior |
| --- | --- |
| `lode_sync_status` | Returns `can_write`, `paid_until`, `trial_until`, `retain_until`, `bytes_used`, `bytes_limit`, `attachment_bytes_limit`, and `storage_breakdown` with `current_bytes`, `history_bytes`, `backup_bytes`, `pending_upload_bytes`, and `cleanup_bytes`. Shared attachment bytes go to current files first, then history, then backups. |
| `lode_sync_list_projects` | Returns project IDs, key envelopes and versions, and cursor head/floor. |
| `lode_sync_create_project` | `p_project_id`, `p_key_envelope`. Retries return the existing canonical envelope; confirm it can be opened before writing. |
| `lode_sync_rewrap_key` | `p_project_id`, `p_key_version`, `p_key_envelope`. Replace wrappers around the **same** project key. Returns `updated` or `conflict` and the current project. |
| `lode_sync_name_project` | `p_project_id`, `p_previous`, `p_operation`, `p_ciphertext`. Changes the encrypted project name against the previously read name operation. The project list provides the optional `name_operation` and `name_ciphertext` fields. |
| `lode_sync_grant_file_encryption` | `p_project_id`. Consumes one lifetime file-encryption grant for a paid project. Returns `granted` and `project_id`, or `exhausted`. This call is intentionally not idempotent. |
| `lode_sync_push` | `p_project_id`, `p_item_id`, `p_operation_id`, `p_base_revision` (`0` for new), `p_kind` (`note`, `folder`, `attachment`), `p_ciphertext`, optional `p_attachment_id`. A null ciphertext and no attachment ID is a deletion. Returns `accepted` with the assigned revision, or `conflict` with the current version. |
| `lode_sync_push_batch` | `p_project_id` and `p_operations`, an array of 1–8 single-push argument objects without `p_project_id` or `p_attachment_id`. Supports notes and folders, including explicit `p_ciphertext: null` for deletions. The operations array is limited to 2 MiB in its Postgres JSON representation. Returns an array in request order; each result echoes `operation_id` and contains the single-push `accepted` or `conflict` outcome, or `rejected` with `code: invalid_mutation` or `storage_quota_exceeded`. |
| `lode_sync_pull` | `p_project_id`, `p_after`, optional `p_limit`. Returns ordered `changes`, `next_cursor` and `has_more`, or `snapshot_required`. |
| `lode_sync_snapshot` | `p_project_id`, optional `p_limit`. On each subsequent page also pass `p_watermark` and `p_after_item` using the previous response's `watermark` and `next_item`. Stage results, including any retained tombstones, and replay pull from the first page's watermark. Missing rows do not imply deletion. |
| `lode_sync_verify_index` | `p_project_id`, optional `p_after_item`. Returns up to 256 current item IDs and revisions (including retained tombstones); pass back `next_item` until it is null. |
| `lode_sync_verify_records` | `p_project_id`, `p_items` (1–16 item IDs). Returns current records for those IDs using the normal pull row format. |
| `lode_sync_history` | `p_project_id`, `p_item_id`, optional `p_before` (exclusive revision) and `p_limit`. Restore by decrypting a historical version and pushing it against the current base revision with a new operation ID. |
| `lode_sync_reserve_attachment` | `p_project_id`, `p_item_id`, `p_attachment_id`, `p_encrypted_bytes`. See upload sequence below. |
| `lode_sync_delete_project` | `p_project_id`. Explicit cloud deletion: hides the project, revokes new history and attachment requests, and queues physical cleanup. Do not use for pause, exclusion, or disconnect. |

- **Push/pull:** Reuse the exact operation ID and request on retry. Keep pending data until ACK; a conflict needs a deliberate revision or a new conflict-copy ID. Preserve both sides of edit/edit and edit/delete conflicts. Apply and persist each pull page before advancing its cursor. If the cursor has expired, resnapshot without discarding local edits or queued operations. The snapshot is a live scan: replay changes newer than its watermark, ignoring a change if a snapshot item already has that revision or a later one. Restart a snapshot if its watermark expires mid-scan.
- **Verify Sync:** Run this on demand from a synced project's status card on desktop or mobile. It compares the current cloud index with the durable local sync index and re-fetches newer or missing records through normal download and conflict handling. It leaves the pull checkpoint and unlisted local records in place. Normal sync still handles concurrent updates and queued work. This checks the index, not the bytes of files whose indexed revision already matches.
- **Realtime wake:** After a new file revision commits, the service may send a `changes_available` Broadcast on the private `lode-sync:<project UUID>` topic. Joining uses the same signed-in user's JWT and project read access. The signal carries no file metadata or content. Treat it and a successful subscription as requests to run the existing cursor loop. The signal may be missed, duplicated, or delivered to the writing device; keep periodic polling and never advance the cursor from a signal.
- **Desktop batches:** The worker journals each operation before sending it and checks each source against the current upload selection and, on first upload, the approved preview. The server applies the same revision and quota checks as a single push; a rejected or conflicting item does not undo its neighbors. The desktop worker caps batches at eight operations and 1.5 MiB of base64 ciphertext. A lost response leaves the exact operation IDs, base revisions, and ciphertext available for retry. The worker uses single pushes for a lone operation and when PostgREST reports the batch RPC is absent. Pull and per-encryption grants remain separate.
- **Attachments:** Encrypt first and reserve with the exact ciphertext byte count. Create an authenticated [Supabase Storage TUS](https://supabase.com/docs/guides/storage/uploads/resumable-uploads) transfer at `POST /storage/v1/upload/resumable`, with the `lode-sync` bucket and the reserved UUID as its object name. Persist the transfer ID before sending `PATCH` requests in 6 MiB chunks (the last can be smaller), and persist each confirmed byte offset. On retry, use `HEAD` to recover Storage's offset and send only the remaining bytes. Older clients can still use `POST /storage/v1/object/lode-sync/<object_name>`. No upsert. Push the encrypted attachment metadata and reservation ID to link the complete blob. The push verifies the uploaded size and is safe to replay if either acknowledgment is lost. If the TUS URL expires, try the push before starting a new transfer. If the reservation expires, use a fresh UUID. Live and historical versions of the **same** item may reuse the same immutable blob.
- **Attachment downloads:** Download linked blobs with the user's token via `POST /functions/v1/sync-download` with `{"attachment_id":"<attachment_uuid>"}`. Success streams raw ciphertext with `Cache-Control: private, no-store`; direct Storage reads and signed Storage URLs are unavailable to clients. Before writing a file, verify its authentication tag and compare its length and SHA-256 against the values in the decrypted attachment record.
- **Limits and retention:** The account limits are 250 MB (250,000,000 bytes) per account, 25 MiB per encrypted attachment, 512 KiB per encrypted record, and 4 KiB per project envelope. A pending upload temporarily reserves the full 25 MiB until linked or cleaned up; reserve immediately before upload and avoid long queues of simultaneous reservations. The account limit includes synced notes, retained history, and blobs. See [cancellation and cloud retention](#cancellation-and-cloud-retention) for the retention policy.
- **Billing:** `POST /functions/v1/sync-billing` with `{"action":"status"}` and the user's bearer token returns Stripe's subscription state, the available Checkout offer (`trial`, `paid`, or `null`), an `annual_checkout` flag, and `next_charge_at` and `cancellation_at` as ISO timestamps or `null`. Use it for billing controls and dates. `lode_sync_status` reports Sync access and the cloud export deadline in `retain_until`. Request a URL with `checkout`, `portal`, or `update_payment_method` and open it in the system browser. For Checkout, omit `plan` for monthly billing or send `"plan":"annual"` when offered. Trial eligibility is per account across both plans. Refresh billing status if Checkout returns `manage_existing_subscription`. `checkout_plan_in_progress` means another plan already has the account's current Checkout attempt; wait until `retry_at` (Unix seconds) to choose a different plan. `checkout_not_open` can also include `retry_at` for starting a new session. Only the hosted service grants write access. Local saving must continue if a subscription, quota, or connection blocks upload.

### Version 1 encryption format

- All UUIDs use their RFC byte order (16 bytes). AES-256-GCM uses a fresh OS-random 12-byte nonce for each encryption and a 16-byte tag. The worker requires a fresh server grant before encrypting any file payload. The database serializes grants across devices and caps them at 2³¹ per project key, below the 2³² limit. Unused and lost grants are burned; exact ciphertext retries do not consume a grant. Attachment metadata and attachment bytes each need a grant. Restoring an older database snapshot must not roll back this counter for a key still in use. Keep restores isolated until key and counter continuity is addressed.
- **Key envelope:** `LDKE || 0x01 || salt(16) || passphrase_slot || recovery_slot`. Each slot is `nonce || encrypted_32_byte_project_key || tag`. Slot associated data is `LDKE || 0x01 || salt || project_uuid || slot_number` (1 for passphrase, 2 for recovery). The passphrase is used as exact UTF-8 bytes without trimming or normalization. Argon2id v19 uses 65,536 KiB, three passes, one lane, and a 32-byte result. A separate 32-byte random recovery key wraps the same project key and is displayed as `lode1-` followed by unpadded base64url. The envelope is standard base64 for the project RPC.
- **File ciphertext:** `LDSC || 0x01 || nonce || encrypted_payload || tag`. For records, associated data is `LDSC || 0x01 || 0x01 || project_uuid || item_uuid || operation_uuid || kind || has_attachment || [attachment_uuid]`. `kind` is a single byte (note 1, folder 2, attachment 3); `has_attachment` is 0 or 1. For blobs it is `LDSC || 0x01 || 0x02 || project_uuid || item_uuid || attachment_uuid`. The encrypted note/folder payload is JSON with `version: 1`, `path`, and nullable `markdown` and `sha256`. Notes use standard base64 for their original UTF-8 bytes; both content fields are null for folders. Attachment records use `version: 1`, `path`, `plaintext_bytes` (integer), and `sha256`. All hashes are 32-byte arrays of integers. Blob payloads are the original bytes; their 33-byte framing overhead counts toward the 25 MiB cap. There is no plaintext path or title in the request.
- **Project name:** Record framing with kind 4, the project UUID in both ID slots, no attachment ID, and an encrypted UTF-8 name. A name change uses one encryption grant. Project names use the existing project list and require no separate polling endpoint.
- **Device approval:** Lode uses HPKE with X25519, HKDF-SHA256, and ChaCha20-Poly1305 to encrypt the project key to the new device’s temporary public key. The code binds the verified account, project, request ID, and expiry. The key transfer uses the two devices and their user-chosen method for exchanging codes.

## Release validation

1. Run email sign-in, Checkout, portal, webhook, and entitlement checks on the distribution build.
2. Verify scheduled production backup and an isolated restore, including owner decryption and account isolation. Keep the deployment and evidence in the private runbooks.
3. Monitor usage, fees, and support time through a paid billing cycle.
4. Validate the distribution builds for [macOS](#macos-preview-validation), [Linux](#linux-sync), and [mobile](#mobile-sync) before distributing them.
