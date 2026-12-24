---
name: dispatching-parallel-agents
description: Use when work splits into independent read-only subtasks that can be investigated at once — sweeps, comparisons and check-N-things questions
bundle: coding
source: bundled
version: 3
---

# Dispatching Parallel Agents

Use this skill when a question splits into two or more independent read-only investigations that can run at once: a sweep over files, a comparison between two things, or a "check every X and report Y" question. Dispatch one read-only child per domain with `delegate_task`, let them run concurrently, then verify and combine their reports yourself.

**Core principle:** One child per independent domain, each with a self-contained brief. Parallel only when the domains share no state and no answer depends on another child's result.

**Read-only children.** In Flowr, children of `delegate_task` have an isolated message list — the same stable system prefix (no memories, no plan) plus one user message with `goal` + `context` — and they see nothing of this chat. They can use only `list_content`, `search_content`, `read_content`, `list_tasks`, `list_chats`, `search_chats`, `read_chat`, `list_vault_assets`, `search_assets`, `read_attachment`, `view_attachment`, `read_skill`, `web_search`, `web_extract`, and `brain_context`. They cannot edit or create files, run commands, write memories or skills, use `ask_user`, or delegate (depth is 1). The parent does all writing and all verification.

**If `delegate_task` is not in your tool list** (it is enabled on the Max preset), do the investigations inline yourself, one after another, and say in your reply that the work ran inline because delegation was not available. Never pretend to dispatch.

## When to Use

Use when:
- two or more independent questions or sweeps: for example "find every caller of X", "compare notes A and B", "check these 12 files for Y";
- each domain can be investigated from the vault, web, or both, without another domain's answer;
- the reports are read-only: the parent applies any edits afterwards.

Do not use when:
- the work needs edits, file creation, or command runs — children cannot do any of those; the parent does that work itself;
- the domains depend on each other, so one child's result changes the next child's question;
- the problem is exploratory debugging and you do not yet know what to look for. Narrow the question first with `systematic-debugging`;
- a single investigation is small enough that the dispatch overhead exceeds the work. Do it inline;
- two children would read the same files and answer overlapping questions. Merge them into one domain.

## Steps

1. **Split by domain, not by count.** List the independent questions, one sentence each: what the child owns and what it must return. If two questions touch the same files for the same reason, merge them.
2. **Write one self-contained task per domain.** Each task is `{ goal, context }` — optionally `max_hops` when a deep sweep genuinely needs more than the default 20 hops. Remember the child has none of your chat, no plan, no memories: name the vault folder, the exact files or search terms, the question, the constraint, and the output shape.
3. **Put the output contract in the task.** Say exactly what to return (a table with named columns, a list, a verdict per item), ask for evidence (path and line, or quoted text) for every claim, and ask the child to write "not found" or "cannot verify" instead of guessing. The whole report comes back as one summary capped at 4000 characters — ask for findings and evidence, not prose.
4. **Dispatch once.** Put up to 8 tasks in a single `delegate_task` call. At most 4 run concurrently; the rest queue and return in task order. Do not split one batch into several calls.
5. **Account for every task when results return.** Results come back in task order, one summary per task. A failed child returns error text as its result; the other tasks still return. Re-dispatch a narrower version of a failed task, or do that domain inline.
6. **Verify before you rely on a claim.** The parent verifies child claims before reporting them as fact: open the cited file with `read_content` (or the cited source with `search_content` / `web_extract`) for every claim that will drive a decision or an edit. A child summary is a report, not proof.
7. **Combine into one answer.** Reconcile overlapping findings against the cited lines, drop duplicates, and name which task each fact came from. Report the combined result, and say which tasks failed or came back "cannot verify".

## Task brief shape

    delegate_task({ tasks: [
      {
        goal: "List every place in projects/shop that reads PRICE_UNIT and say what each one does with it.",
        context: "Project folder is projects/shop in the vault. Use search_content for PRICE_UNIT, then read_content each hit in full. Return a table: path | line | how the value is used. Cite path and line for every row. If a file cannot be read, say so in one line. If nothing is found, reply 'not found'. Read only files under projects/shop/src."
      },
      {
        goal: "Compare the pricing section of docs/design/v1.md and docs/design/v2.md and list every behavioural difference.",
        context: "Read both notes in full with read_content. Return one row per difference: section | v1 | v2 | why it matters. Quote the lines you compare. If a section is identical, say so in one line."
      }
    ] })

Good briefs are:
- **Focused** — one question or one sweep per child.
- **Self-contained** — every path, term and constraint is in the text; the child cannot see the chat.
- **Specific about output** — the columns, the evidence required, and the stop conditions.

Bad briefs and their fixes:
- "Audit the project" → "List every caller of `formatPrice` with path, line and how the result is used."
- "Check the tests" → "Tests live in projects/shop/tests. The runner is not available to you; report what each test asserts and which behaviour has no test."
- "Let me know what you find" → "Return a table of path | line | evidence, then one line for anything you could not verify."
- "Read everything under projects/shop" → "Read only projects/shop/src; ignore node_modules and dist."

## Rules

- Dispatch only read-only investigations. Children cannot edit, create, run commands, ask the user, or delegate; do not write a brief that asks them to.
- One domain per child. A child given two unrelated questions returns a shallow answer to both.
- Put every path and constraint in `goal` or `context`. There is no shared history to fall back on.
- Keep the brief within what a child can do in 180 seconds and about 20 hops. If a domain is bigger than that, split it or do it inline.
- Up to 8 tasks per `delegate_task` call and at most 4 concurrent. A ninth task needs a second call, after the first returns.
- Ask for evidence, not opinion. A finding with no path, line, or quote is not a finding.
- Never report a child's claim as fact without checking the cited source yourself.
- If `delegate_task` is not in the tool list, work inline and say so.
- Only the parent writes results to the vault; a child can only report.
- Do not wrap a single quick question in a delegation; do it inline.

## Common Rationalizations

| Excuse | Reality |
|--------|---------|
| "Dispatch 8 children for everything; more agents is faster" | Unrelated children duplicate work and return conflicting claims. Split by independent domain; merge overlapping ones. |
| "The child will find the project in the vault" | It sees nothing of the chat and has no memories or plan. Name the folder, the files, the question. |
| "The child said so, so it is verified" | The parent verifies child claims before reporting them as fact. Open the cited file yourself. |
| "Children can fix the failing tests in parallel" | Children here are read-only: no edits, no commands. They investigate; the parent edits and runs. |
| "I'll just tell it to check everything" | A vague brief returns a vague summary. One question, exact paths, a named output shape. |
| "No `delegate_task` in the tool list, but I'll describe the dispatches" | Run the investigation inline and say so. Never fabricate a dispatch. |
| "The summary is up to 4000 characters, so I'll ask for a full report" | Ask for findings and evidence; prose crowds out the facts under the cap. |
| "A failed child means the whole batch failed" | Only that result carries error text; the others still return. Re-dispatch the failed domain narrower or do it inline. |
| "I can skip the combined check; the children are independent" | Independent does not mean correct. Overlaps and systematic errors surface only when you verify and reconcile. |

## Red Flags

- A task that asks the child to edit a file, run a command, or ask the user.
- A brief that says "as discussed", "see the plan", or omits the project folder.
- Domains that depend on each other's answers or read the same files for the same reason.
- More than 8 tasks in one `delegate_task` call, or a request for more than 4 concurrent children.
- Reporting a child's claim without opening the cited source.
- A brief with no output shape, no evidence requirement, or no stop condition.
- Re-dispatching a failed task unchanged and expecting a different result.
- Saying "the subagents are checking" when `delegate_task` was not in the tool list.

## Verification

Before sending the combined answer:
- every task in the call is accounted for: succeeded, failed, or "cannot verify";
- every claim that drives an edit or a decision was checked against the cited file or source with `read_content`, `search_content`, or `web_extract`;
- overlapping findings are reconciled and duplicates removed;
- the answer names which findings came from which task;
- if delegation was unavailable, the answer says the work ran inline.
