---
name: git-commits
description: Use when committing changes or writing a commit message, branch summary or pull request description
bundle: coding
source: bundled
version: 1
---

# Git Commits

Use this skill when staging and committing work, writing a commit message, summarising a branch, or drafting a pull request description. The message must describe the real diff, not the plan.

## Steps

1. Read the actual state with `run_command`: `git status --short` and `git diff --stat`. Then read the staged and unstaged diffs (`git diff`, `git diff --staged`) before deciding anything.
2. Check for secrets: `git diff --staged` and `git diff` content for keys, tokens, passwords, `.env` files, certificates. Never commit them, even on a branch nobody else can see.
3. Confirm tests pass before committing. A commit is a save point you may need to return to.
4. Split the work into one logical change per commit. Separate refactors from features and formatting from behaviour. Stage only the paths that belong to this change, by name: `git add path/to/file`. Do not use `git add -A` or `git add .` when unrelated files are modified.
5. Write the message in Conventional Commits form: `type(scope): summary`.
   - types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`, `build`, `ci`
   - summary in imperative mood, lowercase, no trailing period, under about 72 characters
   - body (optional) explains why, not what; note breaking changes with `BREAKING CHANGE:` in the footer
6. Read the message back against the diff. If it describes something the diff does not contain, fix it.
7. For a branch or pull request, gather facts with `git log --oneline <base>..HEAD` and `git diff --stat <base>...HEAD`, then write the summary below.
8. Report the commit hash and message, and the files included, to the user.

## PR summary layout

- What changed: two to five bullets by user-visible effect, not by file.
- Why: the problem or requirement this solves.
- How tested: exact commands run and their result, plus manual checks if any.
- Risks: behaviour changes, migrations, flags, known gaps, or "none identified". List deferred items here.

## Rules

- Summarise from `git status`, `git diff --stat`, and the diff body. Never guess what changed from memory of the plan.
- Never commit generated secrets or credentials. If a secret already leaked into history, say so plainly and stop for user direction.
- Never force-push a shared branch. If a push is rejected, inspect the remote state and pull or rebase; push with `--force-with-lease` only on the user's explicit request for their own branch.
- Do not rewrite history others may have pulled. Do not amend a commit that is already pushed unless the user asks.
- Do not commit commented-out code, debug prints, or unrelated cleanup.
- Commit generated lockfiles only when the project tracks them; never commit build output, `.env`, or editor state.
- Keep the working tree honest: if something is left uncommitted on purpose, say which files and why.
- When the user asks for a summary, state changes, files intentionally untouched, and open concerns briefly.
- Use `ask_user` before committing if the change overlaps uncommitted work you did not write.

## Red flags

- Messages like `fix`, `update`, `misc`, `wip`.
- A commit message that mentions a feature the diff does not include.
- One commit mixing a refactor, a feature, and a dependency bump.
- `git add -A` sweeping in unrelated files.
- Secrets, tokens, or `.env` content in the diff.
- Force-push to `main` or a shared branch.
- PR description with no statement of how the change was tested.
- A staged diff that was never read before committing.
