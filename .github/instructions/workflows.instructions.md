---
applyTo: ".github/workflows/**"
---

# GitHub Actions Workflow Security & CI Standards

All workflow files in `.github/workflows/` are audited by `scripts/docs-match-tree.mjs` (Checks C & D), CodeQL, and OpenSSF Scorecard.

## 1. Permissions, Runtime & Action Pinning

- Declare minimal top-level `permissions:` (`contents: read`) and grant write scopes (`issues: write`, `pull-requests: write`, `pages: write`, `id-token: write`, `security-events: write`) only at the specific job that requires them.
- Set top-level `env: FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true` to align with Node 24 JavaScript Actions execution.
- Follow `scripts/docs-match-tree.mjs` Check D for first-party GitHub Actions allowlisted major versions:
  - `actions/checkout@v7` (always include `persist-credentials: false` unless a step intentionally pushes git commits)
  - `actions/setup-node@v7` (`node-version: '24'`, `cache: 'npm'`)
  - `actions/upload-artifact@v7`
  - `actions/upload-pages-artifact@v5`
  - `actions/deploy-pages@v5`
  - `actions/cache@v4` or `actions/cache@v5`
- Pin third-party actions outside Check D's allowlist (e.g. `ossf/scorecard-action`) to full 40-character commit SHAs with an inline version comment.
- Never suppress `@arethetypeswrong/cli` type checks or reference `--ignore-rules` in any workflow file (enforced by `scripts/docs-match-tree.mjs` Check C).

## 2. Fork Safety & Script-Injection Hardening (CVE-2026-54316 / CodeQL)

- **Zero direct expression interpolation in `run:` blocks**: NEVER put `${{ github.event.* }}`, `${{ github.head_ref }}`, PR titles/bodies, issue bodies, or comment text directly inside `run:` scripts. Pass all dynamic values via step `env:` variables and read them from `os.environ` or double-quoted shell variables.
- **Never check out untrusted PR / fork code in privileged triggers**: In `issue_comment` or `pull_request_target` workflows, check out trusted `main` ONLY (`ref: main`, `persist-credentials: false`) or skip checkout completely, and inspect PR metadata/diffs strictly via read-only GitHub API calls.
- **Double-verify maintainer authorization**: Gate privileged comment commands (e.g. `/ai-review`) on both `github.event.comment.author_association` (`OWNER`, `MEMBER`, `COLLABORATOR`) and a live `gh api repos/{owner}/{repo}/collaborators/{actor}/permission` check requiring `admin` or `write`.
- **LLM prompt-injection defense**: Wrap untrusted PR/issue data in explicit boundary tags (`<UNTRUSTED_PR_DATA>...</UNTRUSTED_PR_DATA>`), neutralize closing tag occurrences inside untrusted text, cap diff size (24 KiB), and never allow AI workflows to approve or merge pull requests.
- **Zero-secret resilience**: Triage workflows must operate with built-in `secrets.GITHUB_TOKEN` only; AI review workflows must degrade gracefully with an informational sticky comment and exit `0` when optional provider API keys are absent.

## 3. Validation Before Commit

- Parse every modified workflow with a strict YAML parser and scan for forbidden `${{ github.event.` or `${{ github.head_ref` expressions inside `run:` blocks.
- Run `npm run check:truth` to verify Check C and Check D pass across all workflows.
