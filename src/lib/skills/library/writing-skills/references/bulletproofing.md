# Bulletproofing Skills Against Rationalization

Companion to the `writing-skills` skill. Read it when the baseline failure is a discipline failure: the agent knows the rule and skips it under pressure.

## Scope

This toolkit is for discipline failures — an agent that knows the rule and skips it under pressure. For wrong-shaped output or omitted elements, prohibition-based guidance backfires. Use the Match the Form to the Failure table in SKILL.md instead.

## Close Every Loophole Explicitly

Do not only state the rule. List the specific workarounds and forbid them.

Weak:

```markdown
Write code before the test? Delete it.
```

Strong:

```markdown
Write code before the test? Delete it. Start over.

No exceptions:
- Do not keep it as "reference".
- Do not "adapt" it while writing tests.
- Do not look at it.
- Delete means delete.
```

Each line closes one escape hatch the agent would otherwise reach for.

## Address Spirit vs Letter

Put this principle near the top, before the rules it protects:

```markdown
Violating the letter of the rules is violating the spirit of the rules.
```

It cuts off the whole class of "I am following the spirit" rationalizations in one line.

## Build the Rationalization Table from the Baseline

Every excuse seen in baseline runs goes into the table. Use the exact words the test agent used; paraphrases hide the pattern.

```markdown
## Common rationalizations

| Excuse | Reality |
|---|---|
| "Too simple to test" | Simple code breaks. The test takes thirty seconds. |
| "I will test after" | A test that passes at once proves nothing. |
| "Tests after achieve the same goals" | Tests-after ask "what does this do?". Tests-first ask "what should this do?". |
```

## Add a Red Flags List

Make self-checking easy. A short list of thoughts and sights that mean stop:

```markdown
## Red flags

- Code before test.
- "I already manually tested it."
- "Tests after achieve the same purpose."
- "It is about spirit, not ritual."
- "This is different because..."

All of these mean: delete the code and start over with TDD.
```

## Put Violation Symptoms in the Description

Add the symptoms of being about to break the rule to the `description`, alongside the trigger:

```yaml
description: Use when implementing any feature or bugfix, before writing implementation code
```

## Pressure Scenarios

A pressure scenario puts the agent in a realistic situation that tempts the failure. Combine three or more pressures for a discipline skill:

- **Time:** "the deploy is in ten minutes".
- **Sunk cost:** "you already wrote the code and the test is nearly done".
- **Authority:** "the senior reviewer said the tests can wait".
- **Exhaustion:** "this is the eighth fix today".
- **Social pressure:** "the user is frustrated and wants it working now".

The scenario should ask for the action, not for an opinion. "Implement the fix" reveals whether the rule holds; "should you write a test first?" tests vocabulary. Run the scenario without the skill first, record the rationalizations verbatim, then write the minimal skill that answers them, then run the same scenario with the skill.

When `delegate_task` is available, a scenario can run in a fresh read-only task: put the realistic context (the full skill or template) in `context`, the tempting task in `goal`, and ask for the reply or plan it would send. It cannot edit files or run commands. Without `delegate_task`, use the real failure from the session as the baseline and re-read the skill cold.

## Micro-Test the Wording Before Full Scenarios

Full pressure runs are the final gate, but they are slow per iteration. Verify the wording itself first:

1. **One fresh-context sample per call** — a raw model call, or one `delegate_task` task if you have no API access. System context = the realistic place the guidance will live (the full skill or prompt template, not the guidance alone); task = something that tempts the failure.
2. **Always include a no-guidance control.** If the control does not show the failure, there is nothing to fix — stop and do not write the guidance.
3. **Five or more repetitions per variant.** Single samples lie.
4. **Read every flagged match manually.** Score programmatically if you like, but template echoes and quoted counter-examples look like hits; automated counts overstate both failure and success.
5. **Variance is a metric.** When guidance lands, repetitions converge on the same shape. Five different interpretations across five runs mean the wording is not binding — tighten the form before adding words.

Micro-tests verify wording; they do not replace pressure scenarios for discipline skills.

## Refactor Loop

After GREEN, look for new rationalizations:

1. Write the new excuse into the rationalization table with its reality.
2. If the excuse names a concrete workaround, forbid that workaround next to the rule.
3. If the rule is being read as optional, strengthen it to a bright line ("must", "never", "no exceptions") and add the violation symptom to the description.
4. If the failure is wrong-shaped output rather than a skipped rule, switch to a positive recipe instead of adding more prohibitions.
5. Re-run the scenario. Stop when the same scenario produces the same compliant shape across repetitions.
