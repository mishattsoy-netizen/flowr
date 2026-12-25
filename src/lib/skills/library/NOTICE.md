# Flowr skills library — sources and licences

Skills in this directory ship with Flowr and are installed into a vault's `skills/` folder as plain
`SKILL.md` files (`bundle: core` + `bundle: coding` are seeded by default).

## core — original Flowr text

`flowr-notes`, `deep-research`, `study-plan`, `weekly-review`, `document-pdf`, `document-office`,
`import-to-note` — original Flowr
content written for Flowr's tools, vault and note format; structure follows the same
superpowers-derived standard as the coding bundle (core principle, when to use, numbered process
with concrete commands, rules, Common rationalizations, Red flags). No third-party text.

## coding — adapted from MIT-licensed sources

The 16 skills in `bundle: coding` (`coding-workflow`, `brainstorming`, `architecture`,
`writing-plans`, `executing-plans`, `subagent-driven-development`, `dispatching-parallel-agents`,
`tdd`, `systematic-debugging`, `verification`, `code-review`, `receiving-code-review`,
`simplify-code`, `git-commits`, `finishing-a-branch`, `writing-skills`) are adapted for Flowr's
tools and rewritten in Flowr's own words from these repositories:

- **obra/superpowers** — https://github.com/obra/superpowers — MIT — the main reference: the
  process structure (core principle, Iron Law, numbered phases, rationalization tables, red flags,
  checklists) and the content of `brainstorming`, `writing-plans`, `executing-plans`,
  `subagent-driven-development`, `dispatching-parallel-agents`, `test-driven-development` (with
  `writing-good-tests`), `systematic-debugging` (with `root-cause-tracing`, `defense-in-depth`,
  `condition-based-waiting`), `verification-before-completion`, `requesting-code-review`,
  `receiving-code-review`, `finishing-a-development-branch`, `writing-skills`, `using-superpowers`.
- **mattpocock/skills** — https://github.com/mattpocock/skills — MIT
- **addyosmani/agent-skills** — https://github.com/addyosmani/agent-skills — MIT

Ideas only (no text copied) from **multica-ai/andrej-karpathy-skills** (coding restraint).

Adaptation notes: Flowr skills use Flowr's tools (`read_content`, `update_content`, `run_command`,
`ask_user`, `update_plan`, `delegate_task`, `create_skill` …), Flowr's vault-backed project layout
and a checkpoint after every fix attempt. `subagent-driven-development` and
`dispatching-parallel-agents` are written for `delegate_task` with read-only children and fall back
to inline work when that tool is not available.

MIT licence text for the sources: https://opensource.org/license/mit — copyright belongs to each
source repository's authors.
