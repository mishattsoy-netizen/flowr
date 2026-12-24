---
name: tdd
description: Use when adding behaviour or fixing a bug where the result can be checked by a test
bundle: coding
source: bundled
version: 2
---

# Test-Driven Development

Use this skill when adding behaviour or fixing a bug that a test can check. The test comes first: write it, watch it fail on real code, then write the smallest code that makes it pass.

## When to Use

Use this skill for any change whose result a test can check:

- new features, behaviour changes, bug fixes, refactors that change behaviour;
- existing code with no tests that you are asked to change — write the test for the behaviour you touch first.

Exceptions (state them plainly and say why): throwaway spikes, generated code, pure configuration files, formatting-only changes. Skipping TDD "just this once" is rationalization — see the table below.

## Core principle

If you did not watch the test fail, you do not know it tests the right thing.

## The Iron Law

```
NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST
```

Wrote the code before the test? Delete it and start again from the test. Do not keep it as a reference, do not adapt it while writing tests, do not look at it. Code written fresh from tests, every time.

## Steps

1. Find the project folder in the vault with `list_content` or `search_content` (for example `projects/<name>`), then find how the project runs its tests: `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `Makefile`, or the README. Read them with `read_content` and use the project's own command, not one you invent.
2. Find where tests live and read a nearby test with `read_content`. Copy its style: runner, file naming, setup helpers, fixture shape.
3. Choose the public boundary under test: the function, endpoint, command, or file a user calls. Test behaviour at that boundary, not private internals.
4. RED — write one minimal test for one behaviour. Its name states the behaviour: "rejects an expired token", not "test1". One thing per test: if the name has "and" in it, split the test.
5. Run only that test with `run_command`, `workdir` set to the project folder and `description` a plain sentence such as "Run the expired-token test". Watch it fail.
6. Verify the failure is the right one: the behaviour is missing, not a typo, a missing import, or a wrong assertion. Fix the test and re-run until it fails correctly.
   - A test that passes at once is testing behaviour that already exists. Fix the test.
   - A test that errors is broken. Fix the error before going on.
7. GREEN — write the simplest code that makes the test pass. No extra options, no speculative helpers, no parameters for tests you have not written. Do not refactor anything else here.
8. Run that test again. It must pass. If it fails, fix the code, not the test.
9. Run the project's whole test suite. A green file is not a green suite. If another test broke, fix it now. If a test you did not cause is failing, it goes in your report by name.
10. REFACTOR — with the suite green, remove duplication, improve names, extract helpers. No new behaviour. Run the tests again; they must stay green.
11. Keep the test, then start the next cycle at step 4 for the next behaviour, one slice at a time.

In one line: red, watch it fail, green, watch it pass, refactor, watch it stay green, repeat.

## Good tests

These rules keep tests honest. Read `references/good-tests.md` with `read_skill({name: 'tdd', file: 'references/good-tests.md'})` before writing or changing a test, before adding a mock, and before adding a helper that only tests use.

- **Name the break.** Before writing the body, answer: what production change should make this test fail — and is that change a bug or a decision? A test earns its place by catching a wrong branch, a missing side effect, a wrong argument, a boundary case, or a broken contract. If only an intentional change can fail it (a constant's value, exact wording), it is a change detector: test the behaviour that depends on the decision instead.
- **Derive the expected value yourself.** Use a hand-worked literal or a checked fixture. An expectation computed with the code under test or its helpers is always true.
- **Assert on real behaviour, never on the mock.** A mock assertion passes because the mock is there, not because the code works. If the mock is what you are checking, remove the mock or delete the assertion.
- **Mock at the right level.** Learn the real method's side effects before replacing it. Keep what the test depends on real, mock the slow or external layer, and make every fixture mirror the real structure completely.
- **Test what is yours.** Test the contract your code makes at its boundary, not the framework's documented mechanics.
- **Keep test-only code out of production.** Cleanup or helpers that only tests call live in test utilities.
- **Run the mutation check.** Mentally break the code — wrong constant, wrong branch, missing side effect, empty return, missing input validation — and name the test that would fail. If no test fails, the behaviour is unprotected or the test is tautological.

```typescript
// Good: a clear name, real behaviour, one thing
test('retries a failed operation three times', async () => {
  let attempts = 0
  const operation = async () => {
    attempts += 1
    if (attempts < 3) throw new Error('temporary failure')
    return 'ok'
  }

  expect(await retry(operation)).toBe('ok')
  expect(attempts).toBe(3)
})

// Bad: a vague name, asserts the mock, never runs the code
test('retry works', async () => {
  const fake = fakeOperation(['fail', 'fail', 'ok'])
  await retry(fake)
  expect(fake.calls).toBe(3)
})
```

## Bug fixes

A bug found while working goes through the same cycle, driven by the reported symptom. Write a failing test that reproduces it, watch it fail, then fix the cause. The test proves the fix and keeps the bug from returning. `systematic-debugging` finds the cause; this skill proves the fix.

```typescript
// RED
test('rejects an empty email', async () => {
  const result = await submitForm({ email: '' })
  expect(result.error).toBe('Email required')
})
// Run it: expected 'Email required', got undefined
```

```typescript
// GREEN: the smallest change that passes
function submitForm(data: FormData) {
  if (!data.email?.trim()) return { error: 'Email required' }
  // ...
}
// Run it: the test passes, and so does the rest of the suite
```

## Rules

- The test comes before the code. Code already written without a test is deleted and rewritten from the test.
- Watch the test fail before making it pass. A test you never saw fail proves nothing.
- Verify the reason for the failure, not only that it failed.
- One behaviour per test, one behaviour per cycle.
- Minimal code in green. Do not anticipate the next test.
- Change a test only when the test itself is wrong, and say why. Never weaken, skip, or delete a test to get a green run.
- Keep tests in the project's test folder, not in production files.
- Tests ship with the change. Trivial code and prose for people earn no test; everything else does.
- Run the whole suite before saying the change works. A failure you did not cause is reported by name.
- Every `run_command` call needs a plain-language `description`, with `workdir` set to the project folder in the vault. If the approval policy denies a command, do not retry it — tell the user the exact command and why it is needed.
- Skip TDD only for throwaway spikes, pure configuration, or generated code. Say plainly when you skip and why.
- For a multi-step change, track the cycle with `update_plan`; if `update_plan` is not in the tool list, keep the checklist in the reply.
- Related skills: `systematic-debugging` when a failure is not what you expected, `verification` before claiming done, `code-review` after the change.

## Common rationalizations

| Excuse | Reality |
|---|---|
| "Too simple to test" | Simple code breaks too, and the test takes a minute. |
| "I will write the test after" | Tests written after pass at once and prove nothing: you never watched them fail, so you never proved they can catch the bug. |
| "Tests after reach the same goal" | Tests first ask what the code should do. Tests after are biased by the code already written: coverage without proof. |
| "I already checked it by hand" | Manual checking leaves no record and no way to re-run it when the code changes. |
| "Deleting hours of work is wasteful" | That time is spent either way. The choice is a rewrite with confidence or code you cannot trust. |
| "I will keep it as a reference" | You will adapt it, and that is testing after. Delete means delete. |
| "I need to explore the design first" | Explore freely, then throw the exploration away and start from the test. |
| "It is hard to test" | Hard to test means hard to use. Listen to the test and simplify the interface. |
| "TDD will slow me down" | TDD catches bugs before commit and lets you refactor without fear. Skipping it means debugging later. |
| "The existing code has no tests" | You are improving it. Add tests for the behaviour you touch. |

## When stuck

| Problem | Move |
|---|---|
| Do not know how to test it | Write the call you wish existed and the assertion first. If the interface will not allow it, the interface is wrong. If the expected behaviour itself is unclear, ask the user with `ask_user`. |
| The test is too complicated | The design is too complicated. Simplify the interface. |
| You must mock everything | The code is too coupled. Inject the dependency at the boundary so the real part stays real. |
| The test setup is huge | Extract helpers. If it is still huge, simplify the design. |

## Before calling it done

- [ ] Every new behaviour has a test that failed first.
- [ ] Each test failed for the expected reason: the behaviour was missing, not a typo.
- [ ] Each test passed with the smallest code that could pass.
- [ ] The whole suite passes, and its output has no new errors or warnings.
- [ ] Tests use real code; mocks only where unavoidable.
- [ ] Edge cases and error paths are covered.
- [ ] Nothing is left out of the report, including failures you did not cause.

If you cannot tick every box, the cycle was skipped. Go back to the failing test.

## Red flags

- Code written before its test.
- A test added after the implementation to look like TDD.
- A test that passed the first time you ran it.
- A test that asserts a mock was called, not that the code did something.
- You cannot explain why the test failed.
- "Just this once" or "this case is different".
- Deleting, skipping, or weakening a failing test to get a green run.
- Options or helpers added for tests you have not written.
- Saying the work is done without running the whole suite.
