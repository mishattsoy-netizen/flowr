# Persuasion Principles for Skill Design

Companion to the `writing-skills` skill. Models respond to the same persuasion patterns as people. Use these deliberately so critical practices survive pressure — not to manipulate.

Research note: Meincke et al. (2025) tested seven persuasion principles across roughly 28,000 AI conversations and found that persuasion techniques more than doubled compliance (33% to 72%). Cialdini (2021) sets out the seven-principle framework.

## The Seven Principles

### 1. Authority

Deference to expertise, credentials, or official sources.

In a skill: imperative language ("must", "never", "always"), non-negotiable framing ("no exceptions"), and bright lines remove decision fatigue and rationalization.

Use for discipline rules, safety-critical practices, and established practice.

### 2. Commitment

Consistency with prior actions, statements, or public declarations.

In a skill: require an announcement ("state which skill you are using"), force an explicit choice, and track checklists as plans.

Use for multi-step processes and accountability.

### 3. Scarcity

Urgency from time limits or limited availability.

In a skill: time-bound requirements ("before proceeding"), sequential dependencies ("immediately after X"). Use it to stop "I will do it later".

### 4. Social Proof

Conformity to what others do or what is considered normal.

In a skill: universal patterns ("every time", "always") and failure modes ("X without Y fails"). Use it when documenting standard practice and warning about common failures.

### 5. Unity

Shared identity and in-group belonging.

In a skill: collaborative language ("our codebase", "we both want this to hold") and shared goals. Use for collaborative workflows and team culture.

### 6. Reciprocity

Obligation to return a benefit received.

Use sparingly or not at all; it can feel manipulative and is rarely needed in a skill.

### 7. Liking

Preference for cooperating with people we like.

Do not use for compliance. It conflicts with honest feedback and produces sycophancy.

## Principle Combinations by Skill Type

| Skill type | Use | Avoid |
|---|---|---|
| Discipline-enforcing | Authority + commitment + social proof | Liking, reciprocity |
| Guidance or technique | Moderate authority + unity | Heavy authority |
| Collaborative | Unity + commitment | Authority, liking |
| Reference | Clarity only | All persuasion |

## Why It Works

- **Bright-line rules reduce rationalization.** "Must" removes decision fatigue; absolute language eliminates "is this an exception?" questions; explicit counters close specific loopholes.
- **Implementation intentions create automatic behavior.** A clear trigger plus a required action ("when X, do Y") works better than "generally do Y".
- **Models mirror patterns from training text.** Authority language precedes compliance; statement-then-action sequences are common; "everyone does X" establishes norms.

## Ethical Use

Legitimate: ensuring critical practices are followed, writing effective documentation, preventing predictable failures.

Illegitimate: manipulating for personal gain, inventing urgency, guilt-based compliance.

The test: would this technique serve the user's genuine interests if the user fully understood it?

## Quick Reference

When designing a skill, ask:

1. What type is it — discipline, guidance, or reference?
2. What behavior am I trying to change?
3. Which principles apply? (Usually authority and commitment for discipline.)
4. Am I combining too many? (Do not use all seven.)
5. Is it ethical — does it serve the user's genuine interests?

## Sources

- Cialdini, R. B. (2021). *Influence: The Psychology of Persuasion (New and Expanded).* Harper Business.
- Meincke, L., Shapiro, D., Duckworth, A. L., Mollick, E., Mollick, L., & Cialdini, R. (2025). *Call Me A Jerk: Persuading AI to Comply with Objectionable Requests.* University of Pennsylvania.
