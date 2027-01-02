# Crash reports

After a supported crash, Lode's main window asks on the next launch whether to
send a report to support@lodenotes.com. Closing the prompt with Escape does not
consent. **Do not send** deletes that report. **Send report** saves consent for
that report only, then attempts delivery. The prompt shows the exact report.

Reports contain only the app version, OS name and numeric OS/kernel version
(or `unknown`), a fixed error category, and at most 32 stack frame categories.
Stack frames are reduced to `app`, `rust` and `runtime`; function names, line
numbers, file locations and raw error messages are never retained in reports.
Native and renderer crashes currently have an empty stack. Note contents,
filenames, folders, project names, URLs, credentials, recovery keys and memory
dumps are excluded by the allowlist on both the client and server.

Consent explicitly allows this report's delivery in app Offline mode. If the
device has no connection, it stays local and retries every five minutes, on
network reconnection, or when the main app window next opens. No report leaves
the device before consent. Delivery uses a fixed HTTPS relay and recipient;
there are no email credentials, account tokens or stable device IDs in the
client request. Transport providers can see normal connection metadata such as
the source IP. Acknowledged reports are deleted locally. The mail provider's
acceptance does not guarantee final inbox delivery.

The profile's `crash-reports` directory stores only the filtered JSON, with a
random per-report UUID and `.pending` or `.consented` extension. Only the main
window can inspect, decide or send reports. At startup, invalid records and
records beyond five per state are removed to bound retention. Removing this
directory clears outstanding consent and reports.

## Capture coverage

- Fatal Rust panics escaping the app entry point create a report before the
  panic is rethrown. Caught errors and caught task panics do not create reports.
- Windows additionally captures unhandled native exceptions through an OS
  exception filter, using a preopened file with preencoded allowlisted data.
  WebView2 browser/renderer process exit events create renderer-crash reports.
  Hangs, recoverable GPU failures and utility process failures are excluded.
- Forced termination, power loss, out-of-memory aborts, crashes before report
  storage initializes, and OS failures that bypass these hooks cannot reliably
  be captured. Non-Windows native faults and renderer crashes need additional
  platform hooks. No unclean-exit marker is used as evidence of a crash.

The receiver is maintained in the private backend checkout under
`ops/support-alert/`. Deploy its `/crash` handler before shipping the client.
Use `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib crash_reports`
for native allowlist and consent storage tests, `npm run check` for prompt types,
and `npm run i18n:check` for its translated copy.
