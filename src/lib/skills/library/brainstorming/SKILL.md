---
name: brainstorming
description: Use when the goal, scope or design is unclear or has several possible approaches — before any code is written
bundle: coding
source: bundled
version: 1
---

# Brainstorming

Use this skill when the request is vague, has several plausible designs, or touches something you have not read yet. Its job is to settle what to build and why before any code is written.

## Steps

1. Look before you ask. Read the files and context the user pointed at with `read_content`, `search_content` and `list_content` until you can explain how the relevant parts work today and what the change would touch.
2. Check what you already know. If everything that matters is in the request, say what you will do and do it. If a non-trivial choice is open, continue.
3. Echo the request back in your own words: what they want, who it is for, and why as far as they have said. Name the parts the way their message does. Note anything you found that changes what they are asking for.
4. Build a design tree. Every open decision branches into decisions that hang off it. Ask the decisions whose prerequisites are settled now, one round at a time; leave dependent questions for a later round.
5. Ask the whole current round at once with `ask_user`. Number each question, give a recommended answer, and word each question so that "yes" accepts your recommendation. Use short options where the choices can be named.
6. Do the fact-finding yourself. Do not ask the user for anything a file, a search or `run_command` can answer.
7. Recompute the open decisions from the answers and repeat until nothing is left open or silently assumed.
8. Summarise the agreed approach in a few lines, including what was rejected and why. Ask the user to confirm.
9. Record the agreed design where the project keeps docs, or in the reply for a small change. Hand off to `architecture` for design decisions and to `writing-plans` when the work needs a written plan.

## Quick path

If the whole change fits in a few lines, show the actual change, say why this way, and ask for a yes. Their yes is the design; there is no design doc and no plan. Then implement test-first with `tdd`.

## Rules

- Do not write code, or a plan for code, until the user has confirmed the shared understanding.
- One round of questions at a time. Wait for the answers before asking the next round.
- Never reopen a decision the user has already made.
- Never ask what the project or the provided context already answers.
- Offer concrete options with trade-offs, not "what do you prefer".
- If a cheaper path exists, say so plainly and let the user decide.
- Keep messages short. A design summary is a handful of lines, not an essay.
- Use `create_task` for follow-up items the user named but did not ask you to do now.

## Red flags

- Asking a question that a look at the code would have answered.
- Producing ten paragraphs where two concrete options would do.
- Presenting one approach as if it were the only one.
- Starting to code because the answer "seems obvious" while an open decision was never put to the user.
