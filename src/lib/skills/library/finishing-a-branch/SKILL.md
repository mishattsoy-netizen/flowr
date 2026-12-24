---
name: finishing-a-branch
description: Use when a development branch is finished and the work needs to be merged, pushed, handed over or discarded
bundle: coding
source: bundled
version: 2
---

# Finishing a Branch

**Announce at start:** "I'm using the `finishing-a-branch` skill to complete this work."

**Core principle:** Verify tests → read the branch state → confirm the base branch → present the options → execute the choice → clean up only what the user agreed to.

The branch is the user's work. How it lands — merged, pushed for review, kept or thrown away — is the user's decision. This skill runs the tests, shows the true state, and carries out the choice without destroying anything the user has not seen.

## When to Use

Use this skill when:

- work on a feature branch is finished (all plan tasks done, tests green) and the branch needs to be merged, pushed for review, or kept for later;
- the user says the work is done, asks to merge, open a pull request, push, or clean up a branch;
- `executing-plans` or `subagent-driven-development` reaches its final step.

Do not use it when:

- tests are failing — fix them first with `systematic-debugging`, then `verification`;
- the branch has uncommitted work that was never committed — decide with the user whether to commit it first (never delete it);
- you are only committing a change — use `git-commits`.

## Never-committed files are not yours to delete

A file in the project folder that was never committed (anything `git status --porcelain -uall` lists) exists nowhere else: not on any branch, not in git history, not recoverable. Do not delete it yourself, by any route: no `rm`, no `git clean`, no `git stash`, no `git checkout --` or `git restore`, no `git worktree remove --force`, no `delete_vault_items` for it. "Clean up", "remove the worktree" and "delete the branch" do not cover these files. Only the user's answer about these specific files does.

Flowr's shell guard blocks `rm`, `mv`, `git clean` and similar commands inside the vault, and vault items are deleted only through `delete_vault_items` with its confirmation card — neither route is a cleanup step for this skill. `delete_vault_items` covers notes, canvases, tasks, chats and memories; for any other project file the user asks to remove, say plainly that Flowr cannot delete it from the chat and they need to remove it themselves.

If you ask about these files and get no answer (the question is skipped, the session is non-interactive, or there is no reply), the answer is **keep them**: leave the files in place, finish the rest of the work, and end your turn with the file list and the question.

## Step 1: Verify the tests

Run the project's full test suite with `run_command`: the project folder as `workdir`, a plain-language `description` such as "Run the whole test suite before finishing the branch", and the full-suite command the plan or README names. A run from earlier in the session does not count — run the suite on the tree you are about to integrate.

**If tests fail**, report the failures and stop — the options come after a green suite:

```
Tests failing (<N> failures). These must pass before the branch can be finished:

[the failing test names and their failing lines]
```

If the test command is denied by approval policy, do not retry it: tell the user it was denied and that the tests therefore could not be verified, and stop.

**If tests pass**, continue.

## Step 2: Read the branch state

Run these in the project folder with `run_command`, each with its own plain-language `description`:

- `git branch --show-current` — the current branch; empty output means detached HEAD.
- `git status --porcelain -uall` — every uncommitted and untracked file. Each line is a never-committed file; write the list down and do not touch any of them.
- `git rev-parse --git-dir` and `git rev-parse --git-common-dir` — equal output means a normal checkout; different means the project folder is a linked worktree.
- `git log --oneline -5` — the branch's recent commits.

| State | Options | What is deleted at the end |
|-------|---------|----------------------------|
| Normal checkout, named branch | Standard 3 options | The feature branch only, after a local merge or a confirmed discard |
| Linked worktree, named branch | Standard 3 options | Nothing here; the worktree and its branch stay in place (see Step 6) |
| Detached HEAD | 2 options, no local merge | Nothing |

**If `git status --porcelain -uall` printed files**, write the list down. They are never-committed files: Step 5 asks about them only when the chosen action would involve them, and Step 6 reports them. Do not stage, commit, stash, restore or delete any of them on your own.

## Step 3: Confirm the base branch

The base branch is what this work forked from — usually named in the plan note, the conversation, or the branch's upstream (`git rev-parse --abbrev-ref --symbolic-full-name @{u}` prints the upstream when one is set). If it is not already known, ask with `ask_user` — "This branch split from `<best guess>` — is that correct?" — with options to confirm it or to name a different base. Confirm before merging: merging into the wrong base is expensive to undo.

## Step 4: Present the options

Use one `ask_user` call. The integration decision is the user's; wait for their answer.

**Normal checkout and linked worktree, named branch — exactly these 3 options:**

- **Merge back to `<base-branch>` locally** — merge the branch, run the full test suite on the merged result, then delete the feature branch.
- **Push and create a pull request** — push the branch and open a pull request against `<base-branch>`; the branch stays in place for review feedback.
- **Keep the branch as-is** — leave the branch and files untouched; the user handles it later.

Ask "Implementation complete. What would you like to do with branch `<name>`?" and keep the option labels short and concrete. Do not add an "Other" option; the card adds its own write-in row.

**Detached HEAD — exactly these 2 options:**

- **Push as a new branch and create a pull request** — push HEAD to a new branch on the remote and open a pull request against `<base-branch>`.
- **Keep as-is** — leave the work where it is; the user handles it later.

Do not offer "discard" in the menu. Throwing work away happens only when the user asks for it in so many words (see below).

## Step 5: Execute the choice

### Option 1: Merge locally

**If Step 2 listed uncommitted files**, settle them with the user before the branch switch. Ask one `ask_user` question — "These files in the project folder were never committed. What should happen to them before the merge?" — with two options:

- **Commit them to this branch** — load `git-commits`, stage and commit exactly the listed files on the feature branch with a message you show the user first, so they are merged with the branch.
- **Leave them uncommitted** — keep them exactly as they are. Continue only if git allows the switch and merge; if it refuses because of them, stop and report — never stash, checkout, restore or delete them.

Act only on the option the user picks. The card adds its own write-in row; a request to delete is handled as described under "Never-committed files are not yours to delete".

Run in the project folder, each with `run_command` and a plain-language `description`:

1. `git switch <base-branch>` — if git refuses because of uncommitted files, stop and report; do not stash or discard them.
2. `git pull` — if it fails (offline, no upstream, conflict or a denied command), stop and report what happened; the user decides whether to continue without the pull. Do not force anything.
3. `git merge <feature-branch>` — if it reports conflicts, stop and list the conflicted files; the user decides how to resolve them. Never resolve by discarding one side's changes.
4. Run the project's full test suite on the merged result.

If tests fail on the merged result: stop. Report the failures, leave the branch in place, and investigate — nothing has been pushed, so the merge is local and recoverable. Do not run `git reset --hard` or delete the branch to "undo" it without the user's decision.

Once the merged result is green, delete the feature branch:

5. `git branch -d <feature-branch>` — the lowercase `-d` refuses a branch that is not fully merged. If it refuses, stop and report; never switch to `-D` unless the user asks to discard the work.

**If the project folder is a linked worktree:** options 2 and 3 work from the worktree as written. For option 1, the merge belongs in the main checkout (`git worktree list` prints every path and its branch). If that checkout is inside the vault and the user confirms, run the merge commands there with it as `workdir`; if it is outside the vault, `run_command` cannot reach it, so stop and tell the user to merge from their own terminal. Leave the worktree and its branch in place either way: `git branch -d` will refuse while the worktree has the branch checked out, and that refusal stands — report it.

### Option 2: Push and create a pull request

1. Push: `git push -u origin <feature-branch>`. From a detached HEAD: `git push origin HEAD:refs/heads/<new-branch-name>`.
   - If the push is rejected, the remote has moved. Fetch and inspect (`git fetch`, then `git log --oneline HEAD..origin/<branch>`), and report the situation to the user. Never force-push: `--force`, `--force-with-lease` and `-f` are blocked by the shell policy, and a rejected push needs an investigation, not an overwrite.
   - A denied command is not retried: tell the user the push was denied and stop.
2. Create the pull request against `<base-branch>` with the forge's tooling — its CLI if one is installed (for example `gh pr create`), or the creation URL most forges print when a branch is pushed. Follow the repository's pull request template and conventions if present.
3. Write the description in the layout `git-commits` uses: what changed, why, how it was tested (exact commands and results), and risks. If the executor's final message listed deferred minors or parked findings, copy those lines into the description under "Deferred items" — the pull request is where the user reviews, and it outlives the session.
4. Report the pull request URL to the user.
5. Keep the branch and its files: review feedback gets fixed here.

### Option 3: Keep as-is

Report: "Keeping branch `<name>`. Nothing was merged, pushed or deleted." Include the current commit and any uncommitted files you saw, so the user knows the exact state.

### If the user asks to discard the work

This path exists only as a response to an explicit request to throw the work away. Confirm first with a text `ask_user` question. Name what will be lost and require the exact word:

"Type `discard` to permanently delete branch `<name>` and its commits: `<git log --oneline <base-branch>..HEAD>`. This cannot be undone."

Wait for the answer. Only the typed word `discard` authorizes deletion; anything else is a no. When it arrives:

1. If uncommitted files exist, say so and leave them in place — this confirmation covers the branch and its commits, not never-committed files.
2. `git switch <base-branch>` — if git refuses because of uncommitted files, stop and report; do not stash or discard them.
3. `git branch -D <feature-branch>`.
4. Report exactly what was deleted and what remains. Never describe deleted work as recoverable.

If the project folder is a linked worktree or the branch is checked out in one, `git branch -D` will refuse: leave the worktree alone and tell the user the branch stays until the worktree is removed.

## Step 6: Report and clean up what the user agreed to

This skill deletes one thing only: the feature branch, when the user chose a local merge and the merged result is green, or when they typed `discard`. It never deletes files, vault notes, the project folder or a worktree.

- **Normal checkout:** nothing else to clean up. Plan and ledger notes under `plans/` are vault notes, not part of the branch — leave them.
- **Linked worktree:** it is the user's to remove; report its path and branch. Do not run `git worktree remove`, with or without `--force`.
- **Uncommitted files Step 2 left in place:** list them in the report with their status from `git status --porcelain -uall`, and say they were not touched.
- End with the branch name, the base branch, what was merged or pushed (with the pull request URL if any), the test command and its result on the final tree, and anything left for the user to decide.

## Quick Reference

| Choice | Merge | Push | Keep branch and files | Delete branch |
|--------|-------|------|-----------------------|---------------|
| 1. Merge locally | yes | - | - | yes (after green tests) |
| 2. Pull request | - | yes | yes | - |
| 3. Keep as-is | - | - | yes | - |
| Explicit discard request only | - | - | - | yes (`-D`) |

## Rules

- Run the full suite on the tree you are integrating, in this session. Tests that passed earlier prove nothing about this tree.
- Never delete, move, stash or check out over a never-committed file. When in doubt, leave it and ask.
- Never force-push, never `reset --hard`, never delete a branch with `-D` except on an explicit discard request followed by the typed word `discard`.
- Confirm the base branch before any merge or pull request.
- Present the menu as written. Discard is never offered as an option.
- Use `run_command` with the project folder as `workdir` and a plain-language `description` for every git and test command. If a command is denied by approval policy, do not retry it — tell the user.
- Call `read_skill({ name: 'git-commits' })` before committing uncommitted files or writing a pull request description, and follow its layout.
- Do not push, merge or open a pull request that the user did not choose.

## Common Rationalizations

| Excuse | Reality |
|--------|---------|
| "Tests passed earlier in this session" | Run the suite on the tree you are about to integrate. A green run only proves the tree it ran on. |
| "They obviously want it merged" | Integration is the user's decision. Present the options and wait. |
| "They seem done with this feature — I'll offer to discard it" | The menu is complete as written. Discard happens only when the user asks for it in so many words. |
| "Yeah, get rid of it, counts as confirmation" | Only the typed word `discard` authorizes deletion. |
| "The pull request is open, so the branch is clutter now" | Review feedback gets fixed on that branch. It stays until the work lands. |
| "These untracked files are only scratch notes" | You cannot know what they are worth. Only the user can. |
| "They said clean up, so that covers these files" | They asked to finish a branch. They have not seen these files. Ask about the files. |
| "I asked, the question was skipped, so I'll use my judgment" | A skipped question is not a yes. Keep the files, leave them in place, ask again in the final message. |
| "They can be restored from git history" | Never-committed files are not in git history. Once deleted, they are gone. |
| "The push was rejected — force-push will fix it" | A rejected push means the remote moved. Investigate; force-push is blocked and wrong here anyway. |
| "The base branch is obviously main" | Confirm the fork point or ask. Merging into the wrong base is expensive to undo. |
| "The merge left failing tests, but it is probably flaky" | A failing merged result stops everything. The branch stays put while you investigate. |
| "The branch is merged, so deleting it with `-D` is fine" | `-d` proves the branch is merged; `-D` deletes unmerged commits. Only discard authorizes `-D`. |

## Red flags

- Presenting the options before the full suite has passed in this session.
- A discard option in the menu, or deleting anything after a vague yes.
- `git clean`, `git stash`, `git checkout --`, `git restore`, `rm` or `--force` used around uncommitted files.
- Deleting the branch before the tests pass on the merged result.
- Merging or pulling without a confirmed base branch.
- `git push --force` or `git branch -D` outside a confirmed discard.
- A final report that leaves out uncommitted files, the branch name or the test result.
- Treating a skipped or unanswered question as permission.
