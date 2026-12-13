# Weave development rules

Weave is a DeepSeek Harness (DSH) plugin. These rules apply throughout the repository.

## Project naming

- Use `Weave` for the product, `MosBot-AI/weave` for the repository and `weave` for the plugin ID.
- Keep the main DSH package at `packages/weave` as `dsh-plugin-weave`. Name supporting packages `@weave/<directory-name>` and use the same names in imports and workspace dependencies.

## Languages and documentation

- Use English only for standardized engineering and tracking records. This covers tickets, GitHub Issues, Project boards and views, draft cards, fields, statuses, labels, milestones, acceptance checklists, progress updates, pull requests and reviews. Write code identifiers, comments and Conventional Commit messages in English. Reply to users in their preferred language.
- Write project documentation and formal deliverables in both English and Simplified Chinese. This includes project and implementation plans, design reviews, acceptance reports, test reports, milestone summaries and release notes.
- Keep acceptance criteria and status updates on the card in English. Link the card to both versions of the formal acceptance report. Both versions must agree on test IDs, environment, results, skipped checks, evidence, limitations and release decision.
- Store project documentation in `docs/`, including design decisions, guides, plans and troubleshooting notes. Keep only the README and CHANGELOG pairs at the root. This English-only agent instruction file and the original license are exempt.
- Every document needs an English original and a Simplified Chinese translation in the same directory. Insert `-zh` before the extension, e.g. `docs/setup.md` and `docs/setup-zh.md`. Apply this to every format and subdirectory, including `README.md` / `README-zh.md` and `CHANGELOG.md` / `CHANGELOG-zh.md`.
- Create, update, rename or delete both files in the same change. Add reciprocal language links and use same-language links within the documentation. Keep examples, commands, configuration keys, version numbers and warnings equivalent. Update both docs indexes when adding or moving pages.

## Versions and releases

- Use Semantic Versioning (`MAJOR.MINOR.PATCH`) for published packages. Each package's `package.json` is authoritative. The main plugin version identifies the Weave release. Record supported DSH versions separately.
- Increment PATCH for compatible fixes, MINOR for compatible features or deprecations, and MAJOR for breaking changes. Before 1.0, bump MINOR for breaking changes and flag them explicitly. Reset lower components to zero when bumping a higher component.
- Treat changes that invalidate existing configuration, stored data, public APIs or supported DSH installations as breaking. Document migration and rollback steps in both languages.
- Accumulate changes under Unreleased. At release time, synchronize affected package versions, internal dependency ranges, plugin metadata, lockfile and documented version references. Use `vX.Y.Z` for the main release tag. Never reuse a published version.

## Changelog

- Record every user-visible change in both root changelogs in the same change. Include compatibility, configuration, data migration and security changes. Internal-only refactors and editorial fixes may skip an entry.
- Follow Keep a Changelog. Group entries under Added, Changed, Deprecated, Removed, Fixed or Security and their Chinese equivalents. Describe the user impact and any required action. Identify affected packages when relevant.
- On release, move pending entries to `## [X.Y.Z] - YYYY-MM-DD` in both files, newest first. Leave an empty Unreleased section above the release. Match dates, versions and entries across languages.

## Project tracking

- Use [Weave Implementation](https://github.com/orgs/MosBot-AI/projects/6/views/1) for live W01–W22 ownership and progress. Keep project updates in English. Use `python3 scripts/check_plan.py` for static checks and `python3 scripts/project_ready.py` for read-only live readiness. See the [implementation guide](docs/implementation-guide.md).
- Claim only unowned Ready cards with verified dependencies. Record a unique agent handle and branch in Agent, move to In Progress and reread before editing. Coordinate competing claims through the lead. A local snapshot never establishes a claim.
- Record progress and blockers on the card. Provide a sanitized Evidence URL and reevaluate downstream cards after verified completion. Never convert private drafts to public issues without authorization.

- Run one agent. A–F and Q identify responsibilities. For ordinary work, record reproducible automated checks covering the card’s completion criteria, including the revision, commands, exit codes, evidence and limitations. A passing run permits moving the card to `Done` without a second agent. W08 (demo), W14 (M1) and W21 (M2) must stay in `Review` until a human approves the tested build. W20 verifies the candidate and cannot authorize a release. Reopen affected cards if evidence becomes invalid.

- After each verified batch, push reviewed code and evidence to the corresponding GitHub development branch before marking Done. Compare the remote branch SHA from `git ls-remote --heads origin` with the intended local commit. Keep a failed or unverified push in Review. Set Evidence to the full GitHub commit URL and add both report permalinks to the card. Never use the card itself as its Evidence URL. This does not authorize merging to main or publishing releases.

## Before handing off

- Use pnpm for the TypeScript workspace. Commit the workspace lockfile with dependency changes. Keep credentials, personal data and local DSH state out of Git.
- Run available lint, type checks, tests and builds for affected packages. For host integration changes, verify loading, disabling and reloading in a clean DSH environment. Report the host version tested and any checks skipped.
- Check that tracking records are in English and that plans and reports have matching bilingual versions. Check links, changelog parity and release metadata. Review the Git diff for generated files and sensitive data.
