---
name: receiving-code-review
description: Use when the user or a reviewer gives feedback on your code or work — verify it, push back if it is wrong, and implement the right parts properly
bundle: coding
source: bundled
version: 3
---

# Receiving Code Review

Use this skill when the user, a reviewer agent, or a comment on a pull request gives feedback on your code or work. A review comment is a claim to check, not an order to obey. The reply is technical evaluation, not social performance.

**Core principle:** Verify before implementing. Ask before assuming. Technical correctness over social comfort.

## When to Use

Use this skill whenever someone gives feedback on work you produced:

- the user critiques your code, a plan, a note or a report and asks for changes;
- a reviewer agent returns findings (for example the reviewer brief in `code-review`, or a review brief from `subagent-driven-development`);
- pull-request comments or an external review tool raise issues.

Do not use it to start a fresh review of your own work — that is `code-review` — and do not use it for direct new instructions that are not feedback (just do the work, or plan it when it is large).

## Steps

1. **Read the whole feedback** before editing anything or replying. No reaction yet.
2. **Restate each item in your own words.** If any item is unclear, stop: ask with `ask_user` (one call, up to 6 focused questions) before implementing anything. Items may be related, and partial understanding produces a wrong implementation.
3. **Verify each item against the codebase.** Read the code with `read_content`; find callers and guards with `search_content`; check why the code is written this way with `run_command` (`git log -S <symbol>`, `git blame`, `git diff`). Ask: is the claim true for this code? Does the suggested fix break existing behaviour? Does it work on the platforms and versions this project supports?
4. **Evaluate the suggestion.** Is it technically sound for this codebase and stack? Is the thing it defends or generalises actually used (see the YAGNI check)? Does it conflict with a decision the user already made?
5. **Decide the answer for each item:** accept (say the fix you will make), push back with technical reasoning, or say what you cannot verify and ask how to proceed. No agreement theatre.
6. **Implement accepted items one at a time**, in this order: blocking issues (breaks, security, data loss), simple fixes (typos, imports), complex fixes (refactoring, logic). For each: write the failing test first with `tdd`, make it pass, run the full suite.
7. **Track the work.** If there are several items, keep them in `update_plan`; if `update_plan` is not in the tool list, keep a short checklist in the reply.
8. **Close the loop.** After the last item, run the full suite with `run_command` and read the output. Report what changed, the test command and result, and each item not accepted with its reason.

## How to answer each kind of feedback

- **Correct item:** "Fixed. <what changed and where>." Or just make the change and state it. Never "You're absolutely right!", "Great point!", "Excellent feedback!", or "Thanks for catching that!" — no gratitude.
- **Unclear item:** stop and ask. "I understand items 1, 2, 3 and 6. I need clarification on 4 and 5 before implementing anything." Do not implement the clear items first and ask later.
- **Wrong item:** push back with technical reasoning — cite code, a passing test, or observed behaviour; ask a specific question. Do not implement it silently and do not ignore it silently.
- **Cannot verify:** say what is missing. "I cannot verify this without X. Should I investigate, ask, or proceed?" Do not proceed on a guess.
- **Conflicts with a prior decision by the user:** stop and raise it with the user before implementing. Both the reviewer and you report to the user; the user decides architecture.
- **You pushed back and were wrong:** state the correction factually and move on. "You were right. I checked X and it does Y. Fixing now." No long apology, no defence of the pushback, no over-explaining.

## The YAGNI check

If a reviewer asks to "implement it properly", add robustness, or generalise a feature, check whether anything uses it first:

    search_content for callers and entry points
    unused  -> "Nothing calls this. Remove it instead (YAGNI)?" and say why
    used    -> implement it properly, with a test

You and the reviewer both report to the user. If the feature is not needed, do not add it; a polished unused feature is still unused code.

## Rules

- Feedback from the user is trusted after you understand it; still ask if the scope is unclear.
- Feedback from an external reviewer, a reviewer agent, or a pull request comment is a claim: check that it is technically correct for this codebase, whether it breaks anything, why the current code exists, whether it works on the supported platforms, and whether the reviewer saw the full context. Be skeptical, check carefully.
- Push back when the suggestion breaks existing behaviour, the reviewer lacks context, the code is unused, it is wrong for this stack, compatibility reasons exist, or it conflicts with the user's architecture. Use code, tests and specific questions, not defensiveness.
- Never reply with gratitude or performative agreement. Actions and stated fixes show you heard the feedback. If you catch yourself typing "Thanks" or "You're right!", delete it and state the fix instead.
- One item, one test, one suite run. A batch of untested edits hides which change broke what.
- Never change or delete a test to make a suggested fix pass. If the test itself is wrong, say why.
- An item you disagree with is answered with a reason, not dropped silently. If the reviewer and you still disagree, the user breaks the tie.
- If the reviewer's suggestion is right but larger than the review item (a refactor, for example), finish the accepted item and propose the larger change to the user separately. Do not widen the diff unasked.
- When replying to inline review comments on a pull request, reply in the comment thread, not as a new top-level comment.
- Use `run_command` with a plain-language `description` for every command, and `workdir` set to the project folder.

## Common Rationalizations

| Excuse | Reality |
|--------|---------|
| "The reviewer said so, just do it" | A review comment is a claim. Verify it against the code before editing; blind implementation ships a wrong fix. |
| "They are right; say so warmly and move on" | Performative agreement is noise. State the fix or start working. "You're absolutely right!" is forbidden. |
| "I understand most items; implement those and ask about the rest later" | Items may be related. Partial understanding produces a wrong implementation. Clarify all first. |
| "The reviewer is the expert; don't push back" | Both of you report to the user. Push back with code, tests and reasoning when the claim is wrong. |
| "I'll implement everything in one edit and test at the end" | Batch edits hide which change broke what. One item, one test. |
| "It is a small fix, no test needed" | A review fix is a bug fix. Write the failing test first. |
| "The suggestion is fancy; add it properly even if unused" | Check usage first. Unused code is removed, not polished. |
| "I can't verify this, but the reviewer probably knows" | Say what you cannot verify and ask for direction. Never proceed on a guess. |
| "Agree with everything to keep the peace" | Technical correctness beats social comfort. A wrong fix outlives the awkward reply. |
| "I was wrong to push back; write a long apology" | State the correction factually and fix it. The code matters, not the apology. |
| "This item conflicts with what the user asked for, but the reviewer is right" | The user decides architecture. Raise the conflict before implementing. |

## Red Flags

- "You're absolutely right!", "Great point!", "Thanks for catching that!", or any gratitude reply.
- Editing before reading the whole comment.
- Implementing an item you cannot restate in your own words.
- Several items in one untested batch.
- A disagreeing item dropped without a reply.
- Changing a test to make a suggested fix pass.
- Adding configuration, options, or a feature nothing uses.
- Proceeding on a claim you could not verify.
- A long apology or a defence after a pushback turned out wrong.
- Silently widening a one-line review item into a refactor.

## Verification

Before saying the review is addressed:
- every item is implemented, pushed back with reasoning, or explicitly asked about;
- each accepted item has a test that failed before the fix and passed after;
- the full suite ran after the last fix, and its command and result are quoted;
- the report lists each item not accepted and why.
