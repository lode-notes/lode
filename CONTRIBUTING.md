# Contribute to Lode

| I want to… | Start here |
| --- | --- |
| Report a bug or suggest a feature | Search [GitHub Issues](https://github.com/lode-notes/lode/issues) first. If it’s new, [open an issue](https://github.com/lode-notes/lode/issues/new) with your OS, Lode version or commit, what you expected, and steps to reproduce. Use a small sample project you can share. |
| Help test a platform | Follow the [desktop](docs/platform-compatibility.md#manual-desktop-checks) or [phone](docs/mobile.md#device-smoke-check) checklist. Report what passed and what didn’t, including the OS version and how you installed the build. |
| Fix the app or improve the docs | Fork [Lode on GitHub](https://github.com/lode-notes/lode/fork) and use the steps below. The public docs live in [`docs/site/`](docs/site/); report marketing-site corrections in the main Lode issue tracker. |
| Build or fix a standalone plugin | Use the [plugin starter](templates/github-plugin/README.md) for a new plugin. For an existing one, use its own repository and issue tracker. If the change needs a host or SDK fix, open a separate issue in Lode. |

## Open a pull request

1. Comment on the issue before starting. Discuss larger changes in an issue or draft PR.
2. Fork the repository, clone your fork, and create a branch from `main` (for example, `git switch -c fix/short-description`). See the [repository guide](AGENTS.md) for the code map and test commands.
3. Keep app and docs commits focused. In a standalone plugin repository, keep the manifest, implementation, tests, and docs together.
4. Run the closest check. Use `npm run check` for app UI changes and the targeted Cargo test or a disposable project for native changes. Follow the [docs site checks](docs/site/README.md) for documentation.
5. Push your branch to your fork and open a [pull request](https://github.com/lode-notes/lode/compare) against `lode-notes/lode:main`. Link the issue (`Fixes #123` if the PR resolves it), describe the visible change, and list the checks you ran. Include reproduction steps or UI screenshots when relevant.
