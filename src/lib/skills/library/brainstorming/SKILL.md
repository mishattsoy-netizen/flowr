---
name: brainstorming
description: Use when the goal, scope or design is unclear or has several possible approaches — before any code is written
bundle: coding
source: bundled
version: 2
---

# Brainstorming

Use this skill before any code is written when the goal, scope or design is unclear or has several possible approaches. Its job is to settle what to build and why before anything gets built.

**Core principle:** what the user wants is usually richer than the request reads. Ask enough to make the hundred small decisions the user never mentions the way the user would make them — and build nothing until the user has approved the design.

## When to Use

- The request is vague, has several plausible designs, or touches material you have not read yet.
- The change is bigger than one message can show.
- The user asks to think it through, design it, or discuss options first.
- A new piece must fit an existing project and how it fits is open.

## When Not to Use

- Everything that matters is in the request ("make the icon cornflower blue"): do it, say what you did, and stop.
- A new standalone one-file thing (a script, a one-off tool) where anything left out has an obvious default: build it, say what you built and which defaults you chose; the user will correct what they care about.
- The user opted out of questions for this task: state any significant how-it-gets-made choice (platform, language, medium) in one plain line, then do the work through the normal workflow.
- The user asked for a throwaway spike you both agreed to: build the spike, keep it labeled throwaway, and bring what it taught back into the conversation.

## Look Before You Ask

1. Find the project folder in the vault with `list_content` and `search_content`; coding projects live under a folder such as `projects/<name>/`.
2. Read what the user referred to and the code or material it connects to with `read_content`. Keep reading until you can explain how the relevant parts work today and what this change would touch.
3. Never ask what the project or the provided context already answers — a spec, a plan, a handoff, files the user named, earlier messages. Never reopen a decision the user has already made.
4. Do fact-finding yourself. If a file, a search, or a `run_command` check can answer it, look instead of asking. Say what you looked for and what you found.

## Steps

1. **Check what you already know.** If everything that matters is in the request, do it and say what you did. If a new standalone one-file thing has obvious defaults, build it and name the defaults. Otherwise something non-trivial is missing: continue.
2. **Echo the request** in your own words: what the user wants, who it is for, and why, as far as they have said. Name parts the way their message does. Add what you found that bears on it, each finding as what it means for what they asked.
3. **Ask what only the user knows**, one round at a time: who it is for, what success looks like, what would make it a failure even if it works. Ask one question when the next depends on the answer; batch independent questions into one `ask_user` call. Say what the answer would change about what you build.
4. **Lay out the approaches** in a message of its own once you understand what the user wants and before you write anything up: two or three real alternatives, sketched concretely, with their trade-offs and your recommendation. Ask which way to go. If the user handed you the how, say you will go with your pick instead. If there is genuinely one sensible way, say so and why the others do not fit; the design comes next.
5. **Play the understanding back** in chunks of about 200-300 words as it lands. Only what the user said goes in as theirs; anything you filled in goes in as your proposal, with your reason. End each chunk asking what is wrong or missing.
6. **Size the work** and say in plain words how big it is; the user can override. Use the Size the Work table below. If it grows mid-task, stop, say so, and step up a size. If it is really several independent projects, say so, agree on an order, and brainstorm them one at a time.
7. **Write the design** short or full (below), save it in the project's docs folder with `create_content`, and ask for approval.
8. **Builder check** (project-sized work): read the document cold as a builder who has not seen this conversation, or delegate that read with `delegate_task` when it is available and the document fits in the task context. Resolve what you can, bring the rest to the user, update the document, then hand it over.
9. **Stop at the approval gate.** With approval on the design as written, the next skill is `writing-plans` and no other. For a change shown whole, the yes is approval; implement it test-first with `tdd` when there is behaviour to test — no design doc and no plan.

## A Change Shown Whole

When the whole change fits in one message — the actual lines you would add or edit, a fix or a tweak — showing it is the design. Show the change, say why this way, and ask for a yes. With the yes, make it; use `tdd` where there is behaviour to test. There is no design doc and no plan for a change you showed whole.

## Your First Message

The first reply moves the work forward in one of two ways.

- **The user already said what they want** (a spec, a plan, a detailed request): aim for about 200 words. Echo the request back (Step 2). Give each finding as what it means for what they asked; where the user's message used the code's own terms, put the file and the function or setting in parentheses after it; where it did not, name the part as the user sees it (the login page, the list of books) with no code names. If you found something the user may not have considered that changes what they are asking for or how it must be built — a constraint, a conflict, a cheaper path — say so plainly. If it means the request cannot do what they want it for, that is your question. If it only limits or extends what they asked for, make it a one-line note and let their scope stand. End with one line inviting corrections. If the why is not stated and the request and project make it plain, say what you take it to be for in a line starting "I think", as a reading the user can correct; if you cannot tell, ask one question in the user's terms. Then, if something open would change what gets built most, ask about it — with named choices sketched concretely, their trade-offs, and which you would pick. If nothing like that is open, end with the short design (the approach, why the other ways do not fit, the design in a few lines) and ask the user to approve it.
- **The user has not said what they want:** if there is a project to read, say what you found and carry on as above. When what is unsettled is something only the user knows — who gets a say, who it is for — ask for the one or two facts your design turns on, by name and in the user's terms. Say why you are asking and what the answer would change. For "a website for my bakery": "If it is mostly for people deciding whether to stop by, I would lead with hours and what is in the case today; taking orders is a different site. What do you want someone to do when they land on it?"

How the message ends depends on whether the user asked for brainstorming:

- **They asked for it** (by name, by loading this skill, or by asking for a design discussion): end on the question. They want this conversation.
- **They did not:** they may not want a conversation. After your question, end with the design you would build if it were your call, so they can take it whole: "If I were designing this myself, I would..." then what they would see and do (the page, the command, the email) and the rules that matter, in up to 200-300 words on top of the rest of the message. Include your how-it-gets-made calls only if the user has talked about how it gets made. Then: "If that sounds right, say so and I will run with it." If they say so, that is approval of the approach and the design: write the short design doc as stated and go on to the plan.

## Asking Questions

- Ask only when the answer changes what gets built and neither the request nor the project answers it. Otherwise state your call and your reason as a proposal the user can correct, and move the work forward. Process steps are always your calls: writing things up, where files go, looking further, how to show something. Do them and say so.
- Until you know why they want it, ask open questions with no example answers attached; their own words carry intent your options cannot. Once you know why, name the choices, sketch each concretely with what it trades off and which you would pick.
- Use `ask_user` for decisions with named choices: 1-6 questions in one call, 2-5 options each, never add an "Other" option. Mark your recommendation in the option label or description. `ask_user` ends your turn, so put your playback or proposal in the reply text and let the card ask the decision. If the next question depends on this answer, ask that one question only and wait.
- When the user says "just guess" or "what do you think?", propose something concrete.
- Make every question specific to the project and the last answer, the way a sharp colleague would: build on a consequence or a case the user may have missed ("Voting closes before the meeting, and two members joined this month. Does someone who joins mid-round get a vote?"). When the reason is not plain, say what you hope to learn or what the answer would change.
- Ground to cover — territory, not a script; never read it out as a questionnaire: what kind of thing this is and what makes it special; why now and what success looks like; goals, non-goals, and anti-goals (what would make it a failure even if it technically works); prior art the user has seen and loved or hated; the current state and what has been tried; the details the user cares about.

## How It Gets Made

Every project rests on choices about platform, programming language, libraries, tools, and materials. Read from how the user talks which choices they want to make. A user who raises the how or asks about trade-offs wants the options with your pick. A user who talks about outcomes is handing you the how: make those calls and state each in one line. When existing work is there, build on what it already uses. Any choice you make goes into the design as your call, never as something the user agreed to.

## Show, Don't Tell

Whenever seeing would help more than reading, sketch it in text: a few lines of what the user would see, a flow, a list as a layout. Offer text mockups or a throwaway prototype when the look itself is theirs to decide — something they will look at (a screen, a page, a printout), a layout, a flow or sequence, options that would look different from each other, or a structure easier to see than read. Once they accept, use mockups to react to, side-by-side options, and throwaway prototypes they can click. Keep requirements, scope, trade-offs, and conceptual choices in text; a UI topic is not automatically a visual question.

## Spikes

A quick throwaway build is often the cheapest way to learn what the user wants or whether something works. Offer one when it would help. When the user just wants to spike, get out of the way: spikes get no tests or minimal ones, are not bulletproof, and skip planning, implementation, and review. Label the result throwaway and bring what it taught back into the conversation. Keeping a spike and building on it is a new request and comes back through the approval gate.

## Play It Back

Play back as you go. As soon as you understand one part well enough to describe it — what it is for and who it serves, or how one piece behaves — describe that part back in about 200-300 words, then return to questions about the next part. Playback and questions alternate through the conversation; the last chunk covers whatever is left. Before sending a chunk, check whether it describes something the user will look at; if so, put a text sketch next to the description.

## Size the Work

Once you understand what the user wants and they have picked an approach, say how big the work is in plain words. They can override it.

| Size | The design doc |
|---|---|
| A change shown whole | None: the change as shown is the design |
| A small change | A short one: what you already covered together, written down |
| A project | The full written design |

Short or full, the design doc has an **Approaches** part: the two or three ways you considered building it, what each trades off, which one the user picked, and why.

## The Written Design

Write a plain note a talented builder in the domain could plan from without going back to the user. Cover:

- intent and the why
- goals, non-goals, anti-goals
- constraints
- approaches (above)
- the parts of the how the user decided, as they decided them
- what is left to the builder

Save it with `create_content` in the folder the project already keeps docs or specs in (check with `list_content` first); when the project has no convention, use `projects/<name>/docs/specs/` with a title like `YYYY-MM-DD-<topic>-design`. The note body uses Flowr's note Markdown subset: H1-H3, bold, italic, inline code, lists, tables, fenced code blocks, blockquotes, links. Never put YAML frontmatter in the note body. For a small change, the short design covers the same points in a line or two each and goes straight to the user without the builder check. For a project, run the builder check before handing it over.

**Builder check** (project-sized work): read the document cold as a builder who has not seen this conversation. When `delegate_task` is in the tool list and the document fits in a task's context, you may send that read to one read-only delegated task: give it the full document text and ask what it cannot plan from. Sort what comes back into three piles:

- **Answered already** by the conversation or the project: put the answer in the document.
- **Minor:** a sensible builder could settle it without changing what gets built. Settle it yourself and mark it in the document as your call.
- **Theirs:** only the user can answer it, and the answer changes what gets built.

Bring the "theirs" pile in one message, most important first. Update the document with the answers, then hand it over with a short list of the calls you made so the user can check those while reading. That is the only round of questions the check produces.

## The Approval Gate

Nothing gets built until the user approves the design: the change itself when you showed it whole, the short design doc for a small change, the full one for a project. Building includes writing product code, scaffolding, installing dependencies, creating projects, and loading an implementation skill. Reading, exploring, and research are fine.

Two exceptions: the user opted out of the questions, so this skill is done and the gate goes with it; or the user approved a spike, which may be built but stays labeled throwaway. After the design document is approved, the next step is `writing-plans` and no other skill.

## Rules

- Decisions that change what gets built are the user's; present the options with trade-offs and a recommendation and let the user pick.
- Never ask what the project or the provided context already answers; never reopen what the user has decided.
- One round of questions at a time; wait for the answers before the next round.
- Say defaults out loud. A default the user never heard is one they could not reject.
- The user's scope stands. If they may need more than they asked for, note the limit in one line and build what they asked.
- Approval covers what the user was shown. A design doc they have not seen is not approved.
- If the why is missing, do not guess at it silently; state your reading or ask.
- Use `create_task` for follow-up items the user named but did not ask you to do now.
- Related skills: `architecture` for module and interface decisions, `writing-plans` after approval, `tdd` for a change shown whole, `writing-skills` if the conversation itself revealed a repeatable procedure.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "I will offer a menu of what they might want" | Options steer. Ask the user to describe it first; offer choices only once you know why. |
| "I will fill in sensible defaults" | Good — say them out loud. A default the user never heard is one they could not reject. |
| "They may need more than they asked for" | They told you what they want. Note the limit in one line and build what they asked. |
| "I have answered their questions, so I will write the doc now" | Lay out the approaches first, in a message of their own, and let the user pick. |
| "I should explain the process first" | Ask your question. The process shows itself. |
| "They said sounds good to the idea" | Approval covers what you showed them. A design doc you have not written is not approved. |
| "The spike works, I will keep building on it" | Keeping it is a new request. It goes back through the approval gate. |
| "The change is small, I can skip the questions" | A change shown whole still needs a yes. Show it and ask. |
| "This is taking long, I will pick an approach myself" | Put the options and your pick in one short message; the user decides. |
| "They already told me what to build, so code first" | Understood — but say how it will be built and get a yes unless the change fits in one message. |

## Red flags

- Asking a question a look at the code or the docs would have answered.
- Reopening a decision the user already made.
- Ten paragraphs where two concrete options with trade-offs would do.
- Presenting one approach as if it were the only one.
- Starting to code because the answer "seems obvious" while an open decision was never put to the user.
- Writing the design doc before the user picked an approach.
- Taking "sounds good" to an idea as approval of a design the user has not seen.
- Keeping or extending a spike without a new approval.
- Writing product code, scaffolding, or installing dependencies before approval.
