---
name: tdd
description: Use when adding behaviour or fixing a bug where the result can be checked by a test
bundle: coding
source: bundled
version: 1
---

# Test-Driven Development

Use this skill when adding behaviour or fixing a bug that a test can check, and you want the test to prove the code.

## Steps

1. Find how the project runs its tests: `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, or a README. Use `read_content` or `search_content`.
2. Find where tests live and copy the style of a nearby test.
3. Decide the public boundary under test: the function, endpoint, or command a user calls. Test behaviour there, not private internals.
4. RED: write one small test for one behaviour with a clear name such as "rejects an expired token". Assert on real behaviour, not on a mock being called.
5. Run just that test with `run_command` and a plain-language `description`. Watch it fail.
6. Check the failure is for the right reason: the feature is missing, not a typo, a bad import, or a wrong assertion. Fix the test until it fails correctly.
7. GREEN: write the smallest code that makes the test pass. No extra options, no speculative helpers, no features for tests you have not written.
8. Run the test again. It must pass.
9. Run the project's whole test suite. If another test broke, fix it now.
10. REFACTOR: with tests green, tidy names and remove duplication. Run the tests again; they must stay green. Do not add behaviour here.
11. Keep the test. Repeat the cycle for the next behaviour, one slice at a time.

## Rules

- The test comes before the code. If you wrote code first, delete it and start from the test.
- Watch the test fail before making it pass. A test you never saw fail proves nothing.
- One behaviour per test. If the name has "and" in it, split the test.
- Expected values must come from an independent source: a worked example, the spec, a known-good literal. Never recompute the answer the same way the code does.
- Minimal code in green. Do not anticipate the next test.
- Do not change a test to make it pass, unless the test itself is wrong. If it is wrong, say why.
- A failing suite you did not cause still goes in your report, by name.
- Keep tests in the project's test folder, not in production files.
- Skip TDD only for throwaway spikes, pure config, or generated code. Say so plainly when you skip, and why.
- Use `run_command` with a plain-language `description` for every test run.
- Related skills: `systematic-debugging` when the failure is not what you expected, `verification` before claiming done, `code-review` after.

## Red flags

- "I will write the tests after." Tests written after pass at once and prove nothing.
- A test that passes the first time you run it.
- A test that asserts on a mock, not on the code's effect.
- Adding three options to the function because you think you will need them.
- Deleting or weakening a failing test to get a green run.
