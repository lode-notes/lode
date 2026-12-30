# Lode Sync release check

Before publishing a Sync-enabled release, run this check from the exact client candidate commit against one fresh, disposable Lode Sync backend. Use the Windows desktop app and a physical Android phone. Test both directions in one linked project. Build the test clients in debug mode so they can use loopback, then build the distributable packages from the same commit using the release configuration. Record the candidate and backend commits, test builds, OS versions, and results on the release checklist. Hold publication if any required check fails or has no evidence. The separate [iPhone checklist](lode-sync.md#mobile-sync) still applies to an iPhone build.

The automated baseline follows the client/server testing pattern described in the [Standard Notes client PR workflow](https://github.com/standardnotes/app/blob/9cd8ddcf6aca08cca504310ad3b3aa144dc93079/.github/workflows/snjs.pr.yml#L56-L92) and [shared test scenarios](https://github.com/standardnotes/app/blob/9cd8ddcf6aca08cca504310ad3b3aa144dc93079/packages/snjs/mocha/TestRegistry/BaseTests.js#L41-L45). Lode also checks the real editor, filesystem, and phone lifecycle.

## Set up one backend

1. On the Windows test host, follow **Verify locally** in the authorized Sync backend checkout's `docs/staging.md`. Start its disposable Supabase and Mailpit stack at the default loopback ports. Use synthetic data only. Run `npm run check:lode-sync-stack` there, then run the [Windows native test](lode-sync.md#build-and-test-the-client) against that stack. Require a pass from both. Keep the stack running. Clear the local fixture service-role env var before building the apps.
2. Build and run Windows with `LODE_SYNC_URL=http://127.0.0.1:54321` and the local `LODE_SYNC_PUBLISHABLE_KEY`. Start `node scripts/lode-sync-release-relay.mjs` from the Lode checkout in a separate terminal and leave it open. The relay listens on Windows loopback and forwards to the same backend. It logs fault outcomes without logging requests.
3. Connect and authorize the physical phone over USB. Use `adb devices -l` to identify its serial, then run `adb -s <serial> reverse tcp:54331 tcp:54331`. Build and install the [Android debug APK](mobile.md#android) with the same local publishable key and `LODE_SYNC_URL=http://127.0.0.1:54331`. Use fresh app profiles. Keep the phone connected during the check. Airplane mode alone may leave the reversed USB port reachable. Remove the reverse rule to take the phone offline and restore it to reconnect. Keep other test clients closed.
4. On Windows, sign into a fresh account using the code in local Mailpit. Check that the account can write. Enroll a disposable folder with a simple, nonempty upload selection. Sign into the same account from the phone, then link and unlock that project. Keep the test paths inside the selected scope, including the recovery note's folder. Wait until both clients have the baseline and the queues are idle.

## Fixtures and evidence

Use separate notes for the offline, rename, lost acknowledgment, and two conflict cases. Include nested paths, multibyte UTF-8 text, a Markdown hard break made with two trailing spaces, and an explicit final newline. Seed at least one note by writing CRLF bytes from disk on Windows. For desktop-origin writes, preserve a copy of the saved file before the peer syncs. For phone-origin edits, export **Notes saved on this device** while the phone is offline and before reconnecting. For the fault cases, confirm the local save or queue before permitting the retry.

Set `$desktopVault` to the disposable Windows vault and `$attachmentSource` to a file path outside it, such as `Piñata 東京.pdf` in a scratch folder. Run this before enrollment to generate a CRLF note and a repeatable binary upload fixture. Copy the note to the other scenario paths as needed.

```powershell
$utf8 = [Text.UTF8Encoding]::new($false)
$note = "# Caf$([char]0xE9) $([char]0x6771)$([char]0x4EAC)`r`nLine with hard break  `r`nLast line`r`n"
[IO.File]::WriteAllText((Join-Path $desktopVault 'Offline.md'), $note, $utf8)
$pattern = [byte[]](0..255)
$blob = [byte[]]::new(8MB)
for ($offset = 0; $offset -lt $blob.Length; $offset += $pattern.Length) {
    [Array]::Copy($pattern, 0, $blob, $offset, $pattern.Length)
}
[IO.File]::WriteAllBytes($attachmentSource, $blob)
```

Export the phone ZIP and extract it into a clean folder on Windows. Compare the ZIP entry names with case-sensitive equality and record exact file hashes with `Get-FileHash -Algorithm SHA256 -LiteralPath <file>`. Compare against the source file or the offline phone export, including for the recovered text and downloaded attachment. Check the ZIP entry names before extracting, since Windows may collapse names that differ only by case. Verify the new on-disk spelling by enumerating the directory; a lookup using the old spelling can still resolve on Windows. Record hashes, file counts, revision or history observations, and relay event labels. Keep the project files, credentials, access tokens, and keys out of the release record.

## Required checks

1. **Offline save and restart, both directions.** Take the writer offline. Make two saves of the same note. Close the Windows app fully or force-stop the phone, reopen while still offline, and confirm the second save is present. Restore connectivity and wait for both clients to settle. Confirm exact bytes on the receiver and a single current note. Check that the phone can export the queued bytes before reconnecting. For the Windows offline step, disconnect the Windows app from Supabase while keeping the disposable stack and its data. A local firewall rule for the test executable or temporarily stopping the stack with data preserved can be used.
2. **Rename, both directions.** Rename `Café 東京.md` on Windows to `CAFÉ 東京.md` and sync it to the phone. Then rename it on the phone to `Café 東京.md` and sync it back to Windows. Also move/rename a separate note across selected folders in each direction. Compare exact names and bytes, confirm there is one current note, and open its history to check continuity across the moves.
3. **Dropped acknowledgment.** With idle queues, enter `drop-ack` in the relay terminal and save one distinct note edit on the phone. Require `ACK DROPPED`, which means the backend accepted the push before the relay withheld the reply. Confirm Windows sees the committed edit. Force-stop and reopen the phone, then enter `resume`. Confirm both devices converge to the exact bytes with one current file and one history change for that edit. A relay `FAULT FAILED` line invalidates the attempt.
4. **Edit/delete conflicts, both orders.** Start from two baseline notes. Take the phone offline, edit one note, and delete that note on Windows. Let the deletion reach the backend before reconnecting the phone. For the second note, queue a deletion on the offline phone and let a concurrent Windows edit reach the backend first. Check the current note or tombstone and find the edited bytes in the current file, a recovery copy, or history according to [the Sync conflict rules](lode-sync.md#desktop-sync). Confirm the deletion is visible when it wins, that edited bytes remain recoverable, and that a restart and a second sync create no additional recovery copies.
5. **Interrupted attachment upload.** Record the source hash of the 8 MiB fixture. With idle queues, enter `cut-upload` and use **Attachments → Add attachment** on the phone. Require `UPLOAD CUT` at byte 6,291,456, after the first chunk has been acknowledged. Check that **Sync activity** shows the confirmed byte count and that Windows cannot download the incomplete attachment. Force-stop and reopen the phone. Confirm the attachment and its progress are still present, then enter `resume`. Require `UPLOAD RESUMED` on the same transfer at an offset of at least 6,291,456. Download the completed attachment on Windows and check its name and exact hash. Restart both clients and verify there is still one current attachment with no duplicate history entry.

Attach the results to the release record before publishing. Remove the USB reverse rule, stop the relay, sign out on the test devices, and discard the disposable app profiles, vaults, and backend data using the local backend runbook.
