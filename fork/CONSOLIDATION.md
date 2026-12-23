# Upstream Consolidation Runbook

This runbook defines how the **Upstream Sync & Fork Consolidation** agent thread reconciles upstream `pingdotgg/t3code` changes with our fork's tweaks in `Ana-Naasan/t3code`.

## Goals

1. Keep `Ana-Naasan/t3code:main` fresh with `pingdotgg/t3code:main` every week.
2. Preserve our fork tweaks cleanly — **both syntactically (git conflicts) and semantically (upstream UX/architecture refactors that merge cleanly in git)**.
3. Retire tweaks when upstream fixes the underlying kink natively, rather than carrying dead fork code.
4. Never push directly to `main` or merge unreviewed — always land changes via the `sync/upstream-main` PR.

## Procedure

### 1. Fetch & Refresh `upstream-main`

```bash
git fetch origin main upstream-main sync/upstream-main || true
git fetch upstream main
git push origin upstream/main:refs/heads/upstream-main
```

Check whether `upstream/main` has commits not yet in `origin/main`:

```bash
git rev-list --count origin/main..upstream/main
```

If the count is `0`, report that the fork is already up to date with `pingdotgg/t3code:main` and stop.

### 2. Inspect Upstream Changes & Tweak Overlap

Run the overlap checker:

```bash
node scripts/fork-check-upstream-overlap.ts origin/main upstream/main --markdown
```

Also review:

- `git log --oneline --no-merges origin/main..upstream/main | head -n 60`
- Every spec file under `fork/tweaks/*.md` (excluding `README.md` and `TEMPLATE.md`).

### 3. Merge into `sync/upstream-main`

Use a clean worktree or checkout on branch `sync/upstream-main` based on `origin/main`:

```bash
git checkout -B sync/upstream-main origin/main
git merge --no-edit upstream/main
```

- **If git reports merge conflicts:**
  - Inspect each conflicted file and check surrounding `// FORK:BEGIN <id>` / `// FORK:END <id>` markers.
  - Read the corresponding `fork/tweaks/<id>.md` before deciding how to resolve.
  - Prefer keeping upstream's new structure and re-applying our minimal tweak hook on top of it.

### 4. Semantic Reconciliation (Critical — Even on a Clean Git Merge!)

For every registered tweak whose `touchpoints` (or adjacent UI/feature area) changed in `origin/main..upstream/main`:

1. Read `fork/tweaks/<id>.md`.
2. Inspect the upstream diff: `git diff origin/main..upstream/main -- <touchpoints>`.
3. Ask:
   - Does our tweak still deliver its intended UX when **enabled**?
   - Does turning the tweak **off** still produce exact upstream behavior?
   - Did upstream already fix this kink natively (per the spec's _Retire if_ section)? If so, remove the tweak cleanly (or flag it prominently in the PR for confirmation if ambiguous).
   - Did upstream move/rename files? Update `touchpoints` in `apps/web/src/fork-tweaks/registry.ts` and `fork/tweaks/<id>.md`.

### 5. Verify

Run targeted verification:

- Fork tweaks unit tests: `pnpm --filter @t3tools/web exec vp test run src/fork-tweaks/store.test.ts`
- Settings search tests (if settings files changed): `pnpm --filter @t3tools/web exec vp test run src/components/settings/settingsSearch.test.ts`
- Typecheck / changed-file checks: `pnpm check:changed` (or targeted `vp check`)
- Any tests covering modified tweak touchpoints.

### 6. Push & Open / Update Sync PR

Push `sync/upstream-main` to `origin`, then open or update the PR against `Ana-Naasan/t3code:main` (with label `upstream-sync`, plus `needs-consolidation` if any tweak needed semantic adaptation or retirement review):

- Include:
  - Upstream commit range & count
  - Any merge conflicts resolved
  - Per-tweak semantic review table (unchanged / adapted / proposed for retirement)
  - Verification commands run and results
- Close or comment on any open `upstream-sync` tracking issue created by GitHub Actions once the PR is ready.
