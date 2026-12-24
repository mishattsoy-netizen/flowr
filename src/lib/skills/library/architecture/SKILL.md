---
name: architecture
description: Use when designing modules, boundaries or interfaces, recording an architectural decision or drawing a diagram of a system
bundle: coding
source: bundled
version: 1
---

# Architecture

Use this skill when you are shaping modules, seams or interfaces, writing a decision record, or explaining a system's structure in a diagram.

## Vocabulary

Use the same terms throughout the conversation and the design doc.

- Module: anything with an interface and an implementation. A function, class, package or tier-spanning slice.
- Interface: everything a caller must know. Types, invariants, ordering, error modes, configuration, performance.
- Seam: the place where a module's interface lives and behaviour can be changed without editing there.
- Adapter: a concrete thing that fills an interface at a seam.
- Depth: how much behaviour a caller gets per unit of interface learned. Deep modules hide a lot behind a small interface; shallow modules pass calls through.
- Leverage: what callers gain from depth. Locality: what maintainers gain when change and verification sit in one place.

## Steps

1. Restate the problem in terms of modules and what each must hide. List the callers and what they need.
2. Sketch the proposed modules and seams. For each interface, write the few signatures, invariants and error modes a caller must know.
3. Apply the deletion test. If removing a module makes complexity vanish, it is a pass-through; merge it. If complexity reappears across callers, keep it.
4. Split by responsibility, not by technical layer, and keep code that changes together in the same place. Prefer smaller focused files over one large one.
5. Design for testability. Pass dependencies in instead of creating them, return results instead of mutating state, keep the surface small.
6. Introduce a seam only where something actually varies. One adapter is a hypothetical seam; two adapters make it real.
7. Record any decision that would be expensive to reverse as an architecture decision record (see below).
8. Draw a simple diagram with `create_content` when the structure is easier to show than to describe. Boxes for modules, arrows labelled with the call or data direction, one diagram per level. A Markdown ASCII or Mermaid diagram in the design doc is enough; skip it when a list reads fine.
9. Hand the agreed structure to `writing-plans` if the change is multi-step, or straight to `tdd` if it is small.

## Architecture decision record

Write one under the project's existing decisions folder and file pattern; inspect the repo first and follow its convention. Only when none exists use `docs/decisions/NNNN-short-title.md`.

Include: status (proposed, accepted, superseded), date, context and constraints, the decision, alternatives considered with the reason each was rejected, and the consequences, good and bad.

Do not delete old records. When a decision changes, write a new one and mark it as superseding the old one.

## Rules

- Decisions are the user's. Present approaches with trade-offs and ask with `ask_user` before committing to one.
- Prefer the boring, obvious design. Abstraction must earn its complexity.
- Never add a seam, layer or adapter that nothing currently varies across.
- Interfaces are the test surface. If a test wants to reach past the interface, the module shape is wrong.
- Keep the vocabulary consistent in code, comments, docs and replies.
- Do not document what the code already says; document the why and the rejected alternatives.

## Red flags

- An interface with many small methods that only forward calls.
- A new interface with exactly one implementation and no plan for a second.
- A boundary drawn along technical layers rather than responsibilities.
- A design doc that lists no alternatives or no trade-offs.
