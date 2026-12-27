# Ana-Naasan T3 Code Fork

Our personal fork of [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code) maintained by `@MohammadESteitieh`, `@B2707`, and `@HamzaAlsarakbi`.

## Philosophy

**Minimize everything outside of maintaining T3 Code.**

- Keep core diffs tiny, localized, and clearly marked with `// FORK:BEGIN <tweak-id>` / `// FORK:END <tweak-id>` comments.
- Every custom behavior is registered as a toggleable **Fork Tweak** (inspired by BB plugins, without building or maintaining a separate runtime plugin SDK).
- Each person can enable or disable any tweak individually at runtime in **Settings → Fork Tweaks** (stored locally per device in `localStorage`).
- Every tweak must fall back cleanly to exact upstream behavior when disabled.
- Every tweak has a short intent spec in `fork/tweaks/<id>.md` so our consolidation agent can reason about _why_ it exists when upstream changes overlapping code.

## Branch Model

| Branch               | Purpose                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `upstream-main`      | Pristine mirror of `pingdotgg/t3code:main`. Never commit here manually; synced weekly by GitHub Actions. |
| `main`               | Our fork (`upstream-main` + our registered tweaks).                                                      |
| `sync/upstream-main` | Weekly sync branch opened for review and reconciled by the consolidation agent.                          |
| `tweak/<id>`         | Short-lived feature branch when adding or updating a tweak.                                              |

## Local Setup (For Collaborators)

```bash
git clone --filter=blob:none https://github.com/Ana-Naasan/t3code.git
cd t3code

# Track only upstream's main branch (avoids fetching thousands of upstream PR branches)
git remote add upstream https://github.com/pingdotgg/t3code.git
git config remote.upstream.fetch "+refs/heads/main:refs/remotes/upstream/main"
git config remote.upstream.partialclonefilter "blob:none"
git config remote.upstream.promisor true
git fetch upstream main

pnpm install
pnpm dev
```

## Get Pip on an existing clone

Use the Node.js and pnpm versions in the root [package.json](../package.json). From a clean clone with `origin` pointing to `Ana-Naasan/t3code`, stop your previous dev session and run these commands.

```sh
git switch main
git pull --ff-only origin main
pnpm install --frozen-lockfile
pnpm dev:desktop
```

For the web app, use `pnpm dev` in the last step. Both commands run the fork with its own development data. Pulling the repository leaves an installed T3 Code app unchanged.

Choose **Pip** above the inbox. To attach the current conversation, use **Ask Pip about this thread** in the command palette. If the shortcut is missing, check **Settings → Fork Tweaks → Pip** and connect to a fork server with scratch threads and permission to run them. Each machine keeps its own Pip history. No Parley setup is required.

## Adding a New Tweak

1. **Register it** in `apps/web/src/fork-tweaks/registry.ts`:
   - Give it a kebab-case `id`, `name`, `description`, `author`, `category`, `defaultEnabled`, `specPath`, and list the exact `touchpoints` (files/directories it modifies).
2. **Write its intent spec** at `fork/tweaks/<id>.md` using [`fork/tweaks/TEMPLATE.md`](./tweaks/TEMPLATE.md), and add it to [`fork/tweaks/README.md`](./tweaks/README.md).
3. **Gate the code** with `useForkTweak("<id>")` (in React components) or `isForkTweakEnabled("<id>")` (outside React), wrapped in `// FORK:BEGIN <id>` / `// FORK:END <id>` comments.
4. **Verify both states**:
   - Enabled: delivers the desired tweak.
   - Disabled: matches upstream T3 Code behavior identically.

## Weekly Upstream Sync & Agent Consolidation

1. **Weekly GitHub Action** (`.github/workflows/fork-upstream-sync.yml`) runs every Monday (or on-demand via **Actions → Fork Upstream Sync → Run workflow**):
   - Fast-forwards `upstream-main` to `pingdotgg/t3code:main`.
   - Runs `node scripts/fork-check-upstream-overlap.ts` to detect whether upstream touched any registered tweak's `touchpoints`.
   - Opens/updates a `sync/upstream-main` PR (or an `upstream-sync` issue if there are merge conflicts or PR creation is disabled).
2. **Consolidation Agent Thread** in T3 Code:
   - Runs weekly (or whenever you ping it) following [`fork/CONSOLIDATION.md`](./CONSOLIDATION.md).
   - Resolves git conflicts _and_ performs semantic reconciliation against `fork/tweaks/*.md` (e.g., adapting our side-browser tweak when upstream refactors the side browser, or proposing to retire a tweak if upstream fixed the kink natively).
