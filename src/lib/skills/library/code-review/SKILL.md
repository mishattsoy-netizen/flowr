---
name: code-review
description: Use when reviewing a diff, a file or a change before merging or handing it over
bundle: coding
source: bundled
version: 2
---

# Code Review

Use this skill when you are asked to review a diff, a file, or a finished change before it merges or is handed over. Use it on your own work too, and as the review brief for a read-only reviewer subagent.

A review is a verdict backed by evidence: every finding names a file and a line, what is wrong, why it matters, and a concrete fix. Zero findings is a valid result. "Tests pass" alone is not a review.

## When to Use

Use this skill when:

- the user asks you to review a diff, a branch, a file, or a finished change;
- you are about to hand work over, open a pull request, merge, or push a branch;
- a substantial change is finished and nobody has looked at it with fresh eyes yet (after each major change, before the next one is stacked on it);
- you are the read-only reviewer for a task or a whole branch (see the reviewer brief below — the parent passes you a plan, requirements and a `base..head` range).

Do not use it for:

- a one-line typo fix or a change the user made and only wants committed — verify it (see `verification`) instead of opening a full review;
- debugging a failure — use `systematic-debugging`;
- cleaning up structure without a correctness question — use `simplify-code`;
- receiving feedback on your own work — use `receiving-code-review`.

## Steps

1. **Establish the goal.** What must the change do, and what does "done" mean? Read the plan, task brief, or issue with `read_content`. If the goal is unclear, ask with `ask_user` instead of guessing.
2. **Find the project and inspect the real diff.** Locate the project folder with `list_content` or `search_content` (for example `projects/<name>/`). Run `git status --short`, `git diff --stat`, then `git diff` or `git diff <base>...HEAD` with `run_command`, `workdir` set to the project folder, and a plain-language `description`. Never review from a description of the diff; read the diff.
3. **Read every changed file in full** with `read_content`, not only the changed hunks. A hunk that looks right can call something that does not exist.
4. **Review the tests before the code.** Do they exist, do they test behaviour rather than internals, would they fail if the change broke? Run the suite with `run_command` and name the command and result in the report. A read-only reviewer subagent cannot run commands; it judges from the test evidence in the review package and lists anything else under "Cannot verify".
5. **Check every candidate finding against its callers and guards** with `search_content`. Drop anything callers, guards, or tests already rule out. A finding you have not checked is noise.
6. **Walk every changed file against the checklist below.**
7. **Grade each surviving finding** Critical, Important, or Minor, with file and line, what is wrong, why it matters, and how to fix it.
8. **Write the report in the shape below.** Put blocking findings first. End with a clear verdict: approve, or request changes with the must-fix list.
9. **Zero findings is valid.** Say so instead of inventing nits.
10. **After fixes land**, re-read the changed lines and re-run the tests before approving.

## Checklist

- **Plan alignment:** does the implementation match the plan or requirements? Are deviations justified improvements or unapproved departures? Is all planned functionality present?
- **Correctness:** does the code do what the goal asked? Look for off-by-one errors, null or empty values, ordering bugs, async races, state left inconsistent on failure.
- **Edge cases:** empty input, very large input, missing fields, duplicate input, permission denied, the dependency failing.
- **Security:** input validated at the boundary; SQL parameterised; shell, HTML and file paths escaped; no secrets, tokens, keys, or passwords in code, tests, or logs; user-supplied paths checked for `..`, absolute paths, and symlink escapes; authorisation checked, not just authentication.
- **Error handling:** failures are caught or propagated deliberately; no silent swallow, no bare catch that hides the cause, no error message discarded.
- **Tests:** cover the new behaviour and the bug being fixed, not only the happy path; assert on behaviour, not on a mock being called; would fail if the code were reverted.
- **Architecture:** sound design decisions, integrates cleanly with surrounding code, reasonable scalability and performance, no security hole.
- **Structure and duplication:** new conditionals bolted onto an unrelated flow, a function doing several jobs, a file growing past a healthy size; the same logic in two places, or a copy of a helper that already exists.
- **Dead code and naming:** unused imports and variables, unreachable branches, commented-out blocks, leftover debug output; names that describe the value or action, no `data`, `temp`, `result` where a real word fits.
- **Production readiness:** migration strategy if the schema changed, backward compatibility considered, documentation updated, no obvious bug left.

## Report shape

    ## Verdict
    Approve | Request changes

    ## Spec compliance (when a plan or task brief was given)
    Pass | Fail — <missing or different items>

    ## Strengths
    <specific things done well, briefly>

    ## Findings

    ### Critical
    ### Important
    ### Minor

    For each finding: file:line — what is wrong — why it matters — how to fix.

    ## Pre-existing (not blocking for this change)
    <defects in untouched code, or "none">

    ## Declined to judge
    <every behaviour you considered and set aside as outside the brief, one line each with the reason — or "none">

    ## Cannot verify
    <claims you could not check and what would be needed — or "none">

## Grading

- **Critical:** wrong behaviour, a security hole, data loss, a broken build or failing tests. Blocks a merge.
- **Important:** a missing requirement, an architecture problem, poor error handling, a test gap on the new behaviour. Blocks a merge.
- **Minor:** naming taste, formatting, optional cleanup, documentation polish. Does not block a merge.

Grade by actual effect. Not everything is Critical, and a nitpick is not Important. For behaviour the spec is silent on, judge by what a reasonable person using this software would expect: that expectation is a requirement, and the spec's silence is not permission. Grade such a finding by its effect on that person, not by whether the spec mentions the trigger.

## Reviewer brief for a subagent

When a parent agent dispatches a read-only reviewer subagent with `delegate_task`, the `context` string is everything the child knows: it sees nothing of the chat, and it cannot edit files, run commands, use `ask_user`, or delegate. Hand it vault paths, not pasted history, and fill every slot:

    You are reviewing <what changed> against <goal, plan, or task brief>.
    Project folder in the vault: <projects/<name>>.
    Read these first with read_content:
    - review package: <vault path> — commit list, diff stat, full diff, test evidence;
    - task brief or plan: <vault path>;
    - implementer report: <vault path, or "included in the review package">.
    Binding constraints, verbatim: <exact values, formats, relationships>.
    What was done: <one or two sentences>.
    Review the diff and read each changed file in full with read_content. Check
    callers and guards with search_content before reporting a defect. You cannot
    run commands: judge tests only from the evidence in the review package and
    list anything else under "Cannot verify". If something in the brief is
    ambiguous, state the assumption you made in one line instead of asking.
    For behaviour the brief does not mention, judge by what a reasonable person
    using this software would expect and grade by the effect on them.
    Before the verdict, list every behaviour you set aside as outside the brief
    under "Declined to judge", one line each with the reason; write "none" if
    you set nothing aside.
    Return only the report shape above (Verdict, Spec compliance, Strengths,
    Findings by severity with file:line and fix, Pre-existing, Declined to
    judge, Cannot verify), within 4000 characters. Do not delegate and do not
    audit code untouched by this change beyond the Pre-existing list.

Rules for the parent that fills this brief:
- Pass the review package, the brief, the report and the binding constraints. Never paste the whole chat.
- Do not pre-judge: never tell the reviewer to ignore a point, "don't flag X", "at most Minor", or "the plan chose this".
- Do not ask it to re-run tests; it cannot run commands.
- Do not add open-ended directives ("check all uses", "run race tests if useful") without a concrete, task-specific reason.
- A task-scoped review must return two verdicts: spec compliance and quality. Never accept a report missing either.
- Its "Declined to judge" list is the parent's to rule on, line by line. A "Cannot verify" item is the parent's to confirm.

## Rules

- Review against the original goal, not against how you would have written it. Style taste that breaks no project rule is Minor at most.
- Every finding needs a file and a line, a reason, and a fix. "This is confusing" is not a finding.
- Label findings Critical, Important, or Minor explicitly. Critical and Important block a merge; Minor does not.
- Do not give feedback on code you did not read. Do not say "looks good" without checking.
- Do not report a problem you have not checked against the code that calls or guards it.
- Defects in untouched code are not blocking for this change. List them separately as pre-existing.
- If you find issues with the plan itself rather than the implementation, say so. If the implementation deviates significantly from the plan, flag the deviation so the author can confirm whether it was intentional.
- A review report proposes fixes; it does not apply them.
- Send structural cleanup to `simplify-code`, suspected bugs to `systematic-debugging`, missing tests to `tdd`, missing design to `architecture`.
- For a change spanning many files, track progress with `update_plan`; if it is not in the tool list, keep a short progress list in the reply.
- A reviewer subagent is read-only and never delegates. It reviews from the review package, the brief, the report, and the files it reads with `read_content`.
- The author, or the parent that dispatched the reviewer, adjudicates the severity labels; they are advice, not the gate.

## Common Rationalizations

| Excuse | Reality |
|--------|---------|
| "It is obviously correct; no need to read the whole diff" | Bugs hide in the files you skipped. Approving without reading the full diff is not a review. |
| "Tests pass, so it is ready" | Tests show what they cover. A review checks the rest. |
| "The spec does not mention that input, so it is out of scope" | The spec is a vision document. Judge by what a reasonable person using the software gets. |
| "This style is not how I would write it" | Taste that breaks no project rule is Minor at most. The goal is the standard. |
| "I will mention it without checking the callers" | An unverified finding is noise. Check with `search_content` or drop it. |
| "I'll tell the reviewer to ignore X so the loop ends sooner" | Pre-judging hides real findings. Let the reviewer raise it and adjudicate afterwards. |
| "Plenty of Minor findings show I reviewed deeply" | Invented nits erode trust. Zero findings is valid. |
| "The change is small; skip the review" | Small diffs are where a one-line bug merges unseen. |
| "The pre-existing bug is blocking this change" | Defects in untouched code are listed separately, not used to block this diff. |
| "The reviewer said Minor, so I will not act on it" | Severity labels are advice. The parent re-grades by effect and gates. |
| "I reviewed it myself carefully; no fresh reviewer needed" | Same author, same blind spots. A fresh reviewer is the point of the review step. |

## Red Flags

- Approving without reading the full diff.
- A bug fix with no regression test.
- Secrets or credentials visible anywhere in the diff.
- SQL, shell commands, or file paths built by string concatenation from user input.
- Unbounded loops or queries over user-controlled data.
- Only cosmetic comments on a change with a real correctness problem.
- "I will clean it up later" accepted as a resolution.
- A finding with no file, line, or fix.
- "Looks good" with no test command or result named.
- A reviewer told not to flag something, or "at most Minor".
- A report with no verdict, or missing spec compliance when a brief was given.

## Verification

Before sending the report: every finding cites a file and line you read; the verdict names the must-fix items; the test command and result are named, or the report says tests were not run and why; no pre-existing defect is listed as blocking; a subagent review includes the Declined to judge and Cannot verify lists. After fixes: re-read the changed lines and re-run the tests before approving.
