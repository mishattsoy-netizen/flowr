---
name: architecture
description: Use when designing modules, boundaries or interfaces, recording an architectural decision or drawing a diagram of a system
bundle: coding
source: bundled
version: 2
---

# Architecture

Use this skill when shaping modules, seams or interfaces, writing a decision record, or explaining a system's structure with a diagram. It settles boundaries before code is written and records the decisions that would be expensive to reverse.

**Core principle:** the interface is the cost every caller pays. A good module hides a lot of behaviour behind a small interface (depth), puts change and verification in one place (locality), and earns every seam it adds. Removing complexity is a decision; moving it is not.

## When to Use

- Designing modules, packages, boundaries, seams, or interfaces for new work or a change.
- Deciding where a change belongs: in a shared mechanism, at a seam, in an adapter, or at one call site.
- Recording an architectural decision that would be expensive to reverse.
- Explaining how a system or subsystem is put together for a design note or a plan.
- Reviewing a proposed structure for depth, coupling, and testability.

## When Not to Use

- The what and why are still unsettled: use `brainstorming` first.
- The work is a small change inside one existing interface: use `tdd` or `simplify-code` directly.
- The code already works and only needs cleanup: use `simplify-code`.
- A decision is already recorded and accepted: follow it. If it should change, write a new record that supersedes it.

## Vocabulary

Use the same terms in the conversation, the design note, and the code.

- **Module:** anything with an interface and an implementation — a function, class, package, or tier-spanning slice.
- **Interface:** everything a caller must know. Types, invariants, ordering, error modes, configuration, performance.
- **Seam:** where a module's interface lives and behaviour can be changed without editing there.
- **Adapter:** a concrete thing that fills an interface at a seam.
- **Depth:** how much behaviour a caller gets per unit of interface learned. Deep modules hide a lot behind a small interface; shallow modules pass calls through.
- **Leverage:** what callers gain from depth. **Locality:** what maintainers gain when change and verification sit in one place.

## Steps

1. **Restate the problem in modules.** Name each proposed module and what it must hide, and list its callers and what they need. Read the existing code and conventions first with `list_content`, `search_content`, and `read_content`; use real file paths and real caller names. Expected: the problem reads as "module X hides Y from callers A and B", not as a list of technologies.
2. **Sketch the modules and seams.** For each interface, write only the few signatures, invariants, ordering rules, error modes, configuration, and performance notes a caller must know. Expected: a caller can be written from the interface sketch without reading the implementation.
3. **Apply the deletion test to every module.** If removing it makes complexity vanish, it is a pass-through: merge it. If complexity reappears across callers, keep it.
4. **Split by responsibility, not by technical layer.** Keep code that changes together in the same place. Prefer smaller focused files over one large one. Expected: every module has one reason to change that names a responsibility, not a layer word such as `utils`, `helpers`, or `manager` alone.
5. **Design for the test surface.** The interface is where tests enter. Pass dependencies in instead of creating them, return results instead of mutating shared state, and keep the surface small. If a test wants to reach past the interface, the module shape is wrong.
6. **Add a seam only where something actually varies.** One adapter is a hypothetical seam; two adapters make it real. Expected: you can name the concrete second case before adding the seam. If you cannot, do not add it.
7. **Record expensive-to-reverse decisions** as an architecture decision record (below) in the project's docs area with `create_content`.
8. **Explain the structure when seeing helps.** A short ASCII diagram in a fenced code block or a list is enough: boxes for modules, arrows labelled with the call or data direction, one diagram per level. Skip it when a list reads fine.
9. **Hand off:** `writing-plans` when the change is multi-step, `tdd` when it is small and the design is settled. If an open decision changes what gets built, take it to the user with `ask_user` (1-6 questions in one call, 2-5 options each, never an "Other" option).

## Choosing Depth and Boundaries

Before proposing a boundary, answer these:

- What does a caller need to know, and what can stay hidden? The smaller the interface that still does the job, the deeper the module.
- What actually varies across this seam? A boundary with nothing varying across it is just indirection.
- Where does the error belong? Represent expected failures in the interface (returned results, typed errors), not as thrown surprises callers must guess at.
- What changes together? Group by the reason to change, not by the language's packaging units.
- Which callers exercise the same mechanism? If several call sites repeat the same special case, the fix belongs in the shared mechanism, not in a new flag.

Places where a seam is earned:

| Variation | Seam |
|---|---|
| An external service, network, or third-party API | An adapter at the module boundary; the core depends on the interface, not the vendor's client. |
| Time, randomness, or the environment | Inject a clock, source, or configuration value instead of reading the global. |
| Storage or persistence | A repository interface the core calls; storage details stay behind it. |
| An external format being parsed | Parse at the edge into the project's own types; do not let outside shapes leak inward. |

## Architecture Decision Records

Write one under the project's existing decisions folder and file pattern; inspect the repo with `list_content` and `search_content` first and follow its convention. Only when none exists use `docs/decisions/NNNN-short-title.md` and create the note with `create_content`.

Include:

- **Status:** proposed, accepted, superseded, or deprecated.
- **Date** and the constraints in force.
- **Context:** the problem, forces, and limits that make this a decision.
- **Decision:** what was chosen, in active voice.
- **Alternatives considered:** each option and the reason it was rejected.
- **Consequences:** what becomes easier and what becomes harder, good and bad.
- **Supersedes / superseded by** when it replaces or is replaced by another record.

The note body uses Flowr's note Markdown subset: H1-H3, bold, italic, inline code, lists, tables, fenced code blocks, blockquotes, links. Never put YAML frontmatter in the note body. It is one page, not an essay.

Do not delete old records. When a decision changes, write a new one and mark it as superseding the old one.

## Drafting an Interface

An interface sketch lists only what a caller must know:

- the few operations or signatures;
- the invariants that hold before and after each call;
- ordering rules and concurrency expectations;
- the error modes: what can fail, how it is reported, and whether retrying is safe;
- configuration and performance characteristics a caller must plan around.

Write the sketch as a short fenced code block or a table in the design note. Leave out private helpers, data structures, and implementation steps — those belong to the builder.

## Rules

- Decisions are the user's. Present the approaches with trade-offs and ask with `ask_user` before committing to one.
- Prefer the boring, obvious design. Abstraction must earn its complexity.
- Never add a seam, layer, adapter, configuration flag, or generalized interface that nothing currently varies across.
- The interface is the test surface. If a test wants to reach past it, fix the module shape, not the test.
- Keep vocabulary consistent in code, comments, docs, and replies; a concept gets one name.
- Document the why and the rejected alternatives, not what the code already says.
- Prefer deleting complexity over moving it; a new wrapper that hides nothing is worse than no wrapper.
- A special case added to a shared path for one caller is a design signal: fix the shared mechanism, or record why the caller is genuinely different.
- Follow the project's existing patterns and docs layout before inventing a new one.
- Related skills: `brainstorming` before this when what to build is open, `writing-plans` after, `tdd` for the build, `simplify-code` for cleanup.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "We might need a second implementation later" | One adapter is hypothetical. Add the seam when the second real case arrives. |
| "A layer of indirection will keep things flexible" | Layers cost every caller. Add one when a real variation forces it, not before. |
| "The interface should be more general" | Generality for imaginary callers deepens nothing. Design for the callers you can name. |
| "It is only a small wrapper" | A wrapper adds an interface. Apply the deletion test: if complexity vanishes without it, merge it. |
| "Split it by layer for cleanliness" | Split by responsibility and reason to change, not by technical layer. |
| "This decision is obvious, no record needed" | Obvious now, expensive later. Record decisions that would be expensive to reverse. |
| "I will patch it at the call site" | Sibling call sites keep the flaw. Fix the shared mechanism or flag the deeper fix as its own task. |
| "The user will ask for a different structure if they care" | Structure is a design choice. Show alternatives with trade-offs and let the user pick. |
| "Every architecture needs a diagram" | A short list or table often reads better. Draw only when seeing helps. |
| "The tests can reach the private helper" | Then the module boundary is in the wrong place. Fix the interface, not the test. |

## Red flags

- An interface with many small methods that only forward calls.
- A new interface with exactly one implementation and no concrete plan for a second.
- A boundary drawn along technical layers instead of responsibilities.
- A design note that lists no alternatives or no trade-offs.
- A seam, flag, or config added for a case that does not exist yet.
- A special case for one caller inside a shared path.
- An interface that returns internal data structures or leaks storage details to callers.
- Dependencies constructed inside a module where the design said they would be passed in.
- An interface sketch that omits error modes, ordering, or invariants.
- An ADR that rewrites history by editing or deleting the old record.
