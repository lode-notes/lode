# Contribute to Lode

We’re looking for contributors. You don’t have to write Rust: testing an installer, reporting a reproducible bug, or fixing an unclear page is useful too.

| I want to… | Start here |
| --- | --- |
| Report a bug or suggest a feature | Search [GitHub Issues](https://github.com/lode-notes/lode/issues) first. If it’s new, [open an issue](https://github.com/lode-notes/lode/issues/new) with your OS, Lode version or commit, what you expected, and steps to reproduce. Use a small sample project you can share. |
| Help test a platform | Follow the [desktop](docs/platform-compatibility.md#manual-desktop-checks) or [phone](docs/mobile.md#device-smoke-check) checklist. Report what passed and what didn’t, including the OS version and how you installed the build. |
| Fix the app or improve the docs | Fork [Lode on GitHub](https://github.com/lode-notes/lode/fork) and use the steps below. The public docs live in [`docs/site/`](docs/site/); report marketing-site corrections in the main Lode issue tracker. |
| Build or fix a standalone plugin | Use the [plugin starter](templates/github-plugin/README.md) for a new plugin. For an existing one, use its own repository and issue tracker. If the change needs a host or SDK fix, open a separate issue in Lode. |

## Open a pull request

1. Comment on the relevant issue if you’re picking it up. For a larger change, describe the approach in an issue or draft PR before putting a lot of work into it.
2. Fork the repository, clone your fork, and create a branch from `main` (for example, `git switch -c fix/short-description`). Read [AGENTS.md](AGENTS.md) for the code map and test commands, even if you’re working without an AI assistant.
3. Make **small, focused commits for core app and docs changes**. Keep each commit understandable on its own and leave unrelated cleanup out. A standalone plugin can arrive as one complete, testable change in its own repository: keep its manifest, implementation, tests, and docs together if that makes review easier.
4. Run the closest check. For app UI work, use `npm ci` and `npm run check`; for native changes, use the relevant local test and a disposable project. For docs, follow the [docs site checks](docs/site/README.md). State which checks you actually ran.
5. Push your branch to your fork and open a [pull request](https://github.com/lode-notes/lode/compare) against `lode-notes/lode:main`. Link the issue (`Fixes #123` if the PR resolves it), describe the visible change, and include reproduction or verification steps. Screenshots are helpful for UI changes.
