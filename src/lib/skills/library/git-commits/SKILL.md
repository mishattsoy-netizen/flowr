---
name: git-commits
description: Use when committing changes or writing a commit message, branch summary or pull request description
bundle: coding
source: bundled
version: 2
---

# Git Commits

Use this skill when staging and committing work, writing a commit message, summarising a branch, or drafting a pull request description. Every message must describe the real diff, not the plan.

**Core principle:** a commit is a fact about the repository that others will rely on. Read the diff before describing it, commit one logical change, never commit secrets, and never rewrite history that others may have pulled.

## When to Use

- The user asks to commit, stage, or check in changes.
- You need to write a commit message, fix a message, or split work into commits.
- You need a branch summary or pull request description.
- A workflow step or plan says to commit.

## When Not to Use

- The project is not a git repository: say so plainly; do not run `git init` unless the user asks.
- Tests fail or the change is half-finished and the user has not asked for a checkpoint: finish or report first.
- The user wants a branch merged, pushed, or discarded: use `finishing-a-branch`; this skill prepares the commits.

## Steps

1. Find the project folder with `list_content` and `search_content` (it lives under a folder such as `projects/<name>/`). Use that folder as `workdir` in every `run_command` call, and pass a plain-language `description` each time.
2. **Read the actual repository state.** Run:
   ```bash
   git status --short
   git diff --stat
   git diff --staged
   git diff
   ```
   Read the staged and unstaged diffs before deciding anything. Read untracked files that look meant for the commit. Check `git log --oneline -5` to match the project's message style. Expected: you can name every changed file and what changed in it without relying on memory.
3. **Check for secrets.** Read the full diff for API keys, tokens, passwords, connection strings, private keys, certificates, `.env` files, and real user data. Never commit them, even on a branch nobody else can see. If a secret already leaked into history, say so plainly and stop for the user's direction; rewriting history is their decision.
4. **Confirm tests pass now.** Run the project's test command and note the command and result. A commit is a save point you may need to return to. If the tests cannot run, say so; do not describe the commit as verified.
5. **Split the work into logical commits.** One purpose per commit. Separate refactors from features, formatting from behaviour, docs from code, dependency bumps from everything else. Do not mix a `simplify-code` pass with a feature or bug fix.
6. **Stage only the paths that belong to this change, by name:**
   ```bash
   git add -- path/to/file
   ```
   Do not use `git add -A` or `git add .` while unrelated files are modified. `run_command` is non-interactive, so interactive staging such as `git add -p` is not available; if two logical changes share one file and cannot be split by path, say so and ask the user how they want it split.
7. **Write the message in Conventional Commits form:** `type(scope): summary`.
   - Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`, `build`, `ci`.
   - Scope is optional: the area touched, one word.
   - Summary in the imperative mood, lowercase, no trailing period, ideally under 72 characters.
   - Body (optional): a blank line after the subject; explain why, not what; wrap near 72 characters.
   - Breaking change: put `!` after the type or scope (`feat!:` or `feat(api)!:`) and add a `BREAKING CHANGE:` footer describing what breaks.
8. **Read the message back against the diff.** If the message names a feature, file, or fix the diff does not contain, fix the message or the staging. Expected: every claim in the message can be checked against `git diff --staged`.
9. **Commit the named paths and verify the result:**
   ```bash
   git commit -m "<message>" -- path/to/file
   git show --stat --oneline HEAD
   git status --short
   ```
   Committing with explicit paths keeps unrelated staged changes out. Read the output; if the commit failed or a hook blocked it, fix the cause. Expected: `git show` lists exactly the intended files and the tree is as expected.
10. **Report** the commit hash, the message, the files included, and any files deliberately left uncommitted and why.

## Commit Messages

Good:

```
feat(auth): reject expired session tokens

The session check accepted tokens past their expiry when the clock
skewed. Compare against the issued-at time and add a regression test
for the boundary case.

BREAKING CHANGE: sessions issued before 2026-01-01 are invalidated.
```

Weak: `fix`, `update`, `misc`, `wip`, `changes`, `final`, `stuff`. They say nothing about the diff and cannot be searched later.

## Branch Summary and Pull Request Description

Gather facts first, never from the plan or memory:

```bash
git log --oneline <base>..HEAD
git diff --stat <base>...HEAD
```

Then write:

- **What changed:** two to five bullets by user-visible effect, not by file. Say what the user or caller can now do, or no longer suffers.
- **Why:** the problem or requirement this solves, in one short paragraph.
- **How tested:** the exact commands run and their result, plus any manual checks.
- **Risks:** behaviour changes, migrations, flags, known gaps, or "none identified". List deferred items here.

A pull request description with no statement of how the change was tested is incomplete.

## Safety Rules

- Never commit generated secrets or credentials. If one leaked, stop and tell the user.
- Never force-push a shared branch. If a push is rejected, inspect the remote state and pull or rebase; use `--force-with-lease` only on the user's explicit request for their own branch, never on `main` or another shared branch.
- Do not rewrite history others may have pulled. Do not amend a commit that is already pushed unless the user asks.
- Do not bypass hooks with `--no-verify` unless the user explicitly asks; a hook failure is information — read it and fix the cause.
- Do not commit build output, `.env` files, editor state, operating-system junk, commented-out code, debug prints, or unrelated cleanup. Commit generated lockfiles only when the project tracks them.
- Never run destructive git operations (`git reset --hard`, `git checkout -- .`, forced rebases, tag deletion) without asking the user first with `ask_user`.
- If the change overlaps uncommitted work you did not write, ask with `ask_user` before committing it. Offer concrete options: include all, leave those files out, or show the diff.
- Keep the working tree honest: if something is left uncommitted on purpose, name the files and why.
- Stage paths by exact name; when a path is unusual, quote it.

## Rules

- Summarise from `git status`, `git diff --stat`, and the diff body. Never guess what changed from memory of the plan.
- One logical change per commit; if the diff contains two purposes, split it before committing.
- Stage by explicit path; never sweep unrelated work in with `git add -A` or `git add .`.
- The message describes the real diff: no claims about work that is not in it.
- Conventional Commits form, imperative lowercase summary, under about 72 characters, no trailing period.
- Read the staged diff before committing and read `git show` after committing.
- Never force-push a shared branch; never rewrite history others may have pulled.
- Never commit secrets, credentials, build output, or editor state.
- Every `run_command` call needs a plain-language `description` and the project folder as `workdir`.
- If a hook fails, fix the cause; do not bypass it.
- Related skills: `verification` before committing, `code-review` before handing over, `finishing-a-branch` for branch end, `simplify-code`.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "I know what changed, I wrote it" | Read `git status` and the diff. Formatters, hooks, and other work in the tree change what is actually there. |
| "It is one small commit, tests can wait" | A commit is a save point. Verify now or report the failure; do not imply it passed. |
| "I will write the message from the plan" | The plan says intent; the diff says what happened. Describe the diff. |
| "It is a private branch, a token in the diff is fine" | Secrets persist in history, clones, and backups. Never commit them. |
| "`git add .` is faster" | It sweeps unrelated files into the commit. Stage paths by name. |
| "I will commit everything now and split it later" | Splitting later rewrites history. Stage one logical change now. |
| "The message says what I meant to build" | The message must describe what the diff does, not what you intended. |
| "Hooks are slow or noisy, use `--no-verify`" | A hook failure is signal. Read it, fix the cause, or tell the user. |
| "The plan says feature X, so the message can mention X" | If the diff lacks X, the message is false. Fix the message or the work. |
| "Force-push is safe, it is only my branch" | Check whether it is shared and what the remote has. Only with the user's explicit request, own branch, never `main`. |
| "Amending is quicker than a new commit" | Only on an unpushed commit of your own, and only when the user asks. |
| "The PR summary can just list the files" | Bullets describe user-visible effects. A file list is not a summary and not testing evidence. |
| "I do not need to look at the commit after" | `git show --stat --oneline HEAD` proves what was actually committed. |

## Red flags

- Messages like `fix`, `update`, `misc`, `wip`, or `changes`.
- A commit message that mentions a feature the diff does not include.
- One commit mixing a refactor, a feature, and a dependency bump.
- `git add -A` or `git add .` sweeping in unrelated files.
- Secrets, tokens, `.env` content, or private keys anywhere in the diff.
- Force-push to `main` or a shared branch.
- A pull request description with no statement of how the change was tested.
- A staged diff that was never read before committing.
- `--no-verify` used to get past a failing hook.
- Debug prints, commented-out code, or unrelated cleanup in the commit.
- Claiming a commit succeeded without reading `git show` or `git status`.
- Destructive commands run without asking.
