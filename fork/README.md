# Ana-Naasan T3 Code Fork

Our personal fork of [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code) maintained by `@MohammadESteitieh`, `@B2707`, and `@HamzaAlsarakbi`.

## Philosophy

**Minimize everything outside of maintaining T3 Code.**

- Keep core diffs tiny, localized, and clearly marked with `// FORK:BEGIN <tweak-id>` / `// FORK:END <tweak-id>` comments.
- Every custom behavior is registered as a toggleable **Fork Tweak** (inspired by BB plugins, without building or maintaining a separate runtime plugin SDK).
- Each person can enable or disable any tweak individually at runtime in **Settings → Fork Tweaks** (stored locally per device in `localStorage`). Mobile `smart-stash` is toggled in **Settings → Keyboard**.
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

Use the Node.js (`engines.node`) and `pnpm` (`packageManager`) versions in the root [`package.json`](../package.json).

```bash
git clone --filter=blob:none https://github.com/Ana-Naasan/t3code.git
cd t3code

# Track only upstream's main branch (avoids fetching thousands of upstream PR branches)
git remote add upstream https://github.com/pingdotgg/t3code.git
git config remote.upstream.fetch "+refs/heads/main:refs/remotes/upstream/main"
git config remote.upstream.partialclonefilter "blob:none"
git config remote.upstream.promisor true
git fetch upstream main

pnpm install --frozen-lockfile
pnpm dev:desktop
```

## Updating Your Local Fork

All active tweaks live on `main` (see [`fork/tweaks/README.md`](./tweaks/README.md)) and are toggleable per device in **Settings → Fork Tweaks**.

### Pull new tweaks and run in dev mode

```bash
pnpm fork:update
pnpm dev:desktop   # or: pnpm dev (web only)
```

If your local clone does not have `pnpm fork:update` yet, run this once first:

```bash
git switch main && git pull --ff-only origin main && pnpm install --frozen-lockfile
```

### Rebuild the standalone macOS desktop app

Pulling the repository updates your source checkout, not an already-installed `.app` bundle. To pull `main`, sync dependencies, and package a fresh macOS `.dmg` into `release/`:

```bash
pnpm fork:update:desktop
```

To also install/update it side-by-side at `/Applications/T3 Code (Fork).app` (without overwriting `/Applications/T3 Code (Beta).app`):

```bash
bash scripts/fork-update.sh --install
```

> Local builds are unsigned. On first launch, macOS may ask you to allow the app via **Right-click → Open** (or **System Settings → Privacy & Security → Open Anyway**).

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
