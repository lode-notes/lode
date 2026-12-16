# Working on this Lode plugin

- Start with [README.md](README.md) for the local install loop and [DEVELOPMENT.md](DEVELOPMENT.md) for the hook contract. Use [`sdk/index.d.ts`](sdk/index.d.ts) as the source of truth for the plugin API. This is a standalone plugin; you do not need the Lode host checkout to build it.
- Set `apiVersion: 15` in `manifest.json`. Match declared sandboxed hooks with the `CommunityPluginModuleV15` default export of `src/index.ts`. For trusted WebView hooks, declare `app:trusted` and export `activate(api: TrustedPluginContextV15)` from `src/webview.ts`.
- Request the grants used by your hooks. Background writes need `vault:background-write` and the grant for the underlying operation. Handle denied access, stale editor selections, and file conflicts. Clean up trusted registrations and respect abort signals.
- Add `mobile` to `platforms` after testing the claimed phone platforms. Check optional platform capabilities before calling them.
- Update `tests/plugin.test.mjs` for the feature and keep `tests/package.test.mjs`. Run `npm ci` if needed, then `npm run check` and `npm test`. Report the `.lode-plugin` path under `dist/` and give steps to verify it in a disposable Lode desktop project. Report desktop testing only if you actually ran it.
