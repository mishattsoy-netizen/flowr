# Good Tests

Read this reference when you are writing or changing a test, adding a mock, or adding a helper that only tests call.

## Two rules behind every test

1. Every test names the break it catches.
2. Every test exercises the real thing.

Strict TDD produces both on its own: a test written first and watched failing against real code has already proved it can fail, and a dependency earns a mock only when the real one is too slow, too external, or too unpredictable to use.

## Rule 1 — name the break

Before writing the test body, answer: **what production change should make this test fail — and is that change a bug or a decision?** A test earns its place by catching a wrong branch, a missing side effect, a wrong argument, a boundary case, or a broken contract.

### Derive expectations independently

Use literals and hand-checked fixtures. Table-driven tests with literal `want` values are the preferred shape. An expectation computed by the code under test, or by its helpers, passes no matter what that code does:

```typescript
// Mirror assertion: the same builder computes both sides, so it is always true
const expected = buildSearchQuery({ tag: 'urgent' })
expect(buildSearchQuery({ tag: 'urgent' })).toBe(expected)

// Hand-derived literal
expect(buildSearchQuery({ tag: 'urgent' })).toBe('tag:"urgent"')
```

For a parser, a formatter, or a calculator, work the example out on paper (or by hand in a scratch file) and write the literal answer into the test. The test is only as trustworthy as its ability to disagree with the code.

### No change detectors

If only intentional decisions can fail a test — a constant's value, exact message wording, private structure — the test fires on every redesign and sleeps through every bug. Test the behaviour that depends on the decision, not the decision itself:

- Not `expect(MAX_RETRIES).toBe(5)`, but "a failing call is retried five times and the sixth attempt never happens".
- Not the exact wording of an error message, but the error code, the status, or the fact that an error is returned for this input.

### Behaviour, not text

Asserting that a script, skill, or config file contains an exact line proves only that the source is the source. Run scripts against controlled inputs and assert their outputs, side effects, or exit codes. Instructions written for an agent are tested by what the agent does when it follows them; prose for people earns no test at all.

### Your code, not the framework

Test the contract your code makes at its boundaries: the route you register, the query you emit, the payload you produce. Upstream mechanics are their maintainers' tests to write — the classic case is asserting that your router calls a handler you registered, which tests the framework, not your code. When framework behaviour genuinely surprised you, write one narrow test that records the assumption and names it.

The same boundary applies inside your code. Constructors, getters, constants, and trivial forwarding earn tests only when they validate, normalise, default, derive, enforce, or cause a side effect. Otherwise, assert on the first consumer-visible result that depends on them.

### Gate before writing the body

```
BEFORE writing the test body:
  Name the production change that would make this test fail.

  Cannot name one             → redesign around an observable behaviour
  "The source text changed"   → run the artefact and assert its effects
  Only intentional decisions  → change detector; test the behaviour
                                that depends on the decision

  Confirm the expected value was derived without the code under test.
  IF it reuses the code's logic or helpers:
    Replace it with a literal or a hand-checked fixture
```

## Rule 2 — exercise the real thing

### The mock earns no assertions

A mock assertion passes when the mock is present and fails when it is absent; it says nothing about the component. Assert the real component's behaviour. If the mock is what you are checking, unmock it or delete the assertion.

```typescript
// Real behaviour: the navigation landmark the user gets
expect(screen.getByRole('navigation')).toBeInTheDocument()

// Mock existence: proves only that the test double was mounted
expect(screen.getByTestId('sidebar-mock')).toBeInTheDocument()
```

### Mock at the right level

Learn every side effect of the real method before replacing it. Mock the slow or external operation and keep what the test depends on real. When unsure, run the test against the real implementation first and observe what actually has to happen.

```typescript
// The mock swallows the config write that duplicate detection reads
vi.mock('ToolCatalog', () => ({
  discoverAndCacheTools: vi.fn().mockResolvedValue(undefined),
}))

// Mock only the slow server start-up; the config write stays real
vi.mock('MCPServerManager')
```

### Make test doubles specific

When arguments, call counts, or ordering are part of the contract, assert them: a fake that accepts anything verifies nothing. Give each branch — success, error, malformed input — its own fixture or response, so the wrong branch cannot satisfy the expectation by accident.

### Mirror real data completely

Build fixtures with the complete structure the real data has — every documented field — not only the fields the test reads. Partial fixtures fail silently when downstream code reads an omitted field: the test passes while the real integration breaks.

### Production classes carry production methods only

Cleanup that only tests need lives in test utilities, never as a `destroy()` or `reset()` on the production class. Ask: is this method called only from tests? Does this class own this resource's lifecycle? If either answer is off, it belongs in a test utility.

### Prefer real components over complex mocks

When mock setup outgrows the test logic, when the mocks lack methods the real components have, or when tests break every time a mock changes, switch to an integration test with the real components. Ask whether the mock is needed at all before adding another one.

### Gate before adding a mock or a helper

```
BEFORE adding a mock or a test helper:
  List the real method's side effects; keep the ones the test
  depends on real — mock the slow or external level below them.

  Mock responses mirror the complete real structure.

  A method that only tests call lives in test utilities, not production.

  About to assert on the mock itself?
    Unmock it or delete the assertion.
```

## Tests ship with the implementation

The TDD cycle — failing test, minimal implementation, refactor — is what "complete" means. Ship the tests the behaviour needs, and only those: trivial code and human prose earn none, and a test written just to satisfy the process costs maintenance forever.

## The mutation check

Before finishing, mentally mutate the production code. At least one test should fail for each realistic mutation:

- a wrong constant or argument
- a wrong branch handler
- a missing state change or side effect
- an empty or default return
- a missing validation for zero, empty, missing, unauthorised, or malformed input

A mutation that no test catches marks the behaviour as unprotected — or the test as tautological. Fix the test, not the mutation.

## Quick reference

| When you... | Do |
|---|---|
| write any test | name the break it catches — a bug, not a decision |
| build an expected value | derive it by hand; never with the code under test |
| test a script or a document | run it, or pressure-test its consumer; never grep its text |
| reach for a dependency test | test your boundary contract, not their documented mechanics |
| want to assert on a mocked element | test the real component, or unmock it |
| are about to mock a method | learn its side effects; mock the slow or external level |
| build a mock response | mirror the real structure completely |
| need cleanup that only tests use | put it in test utilities |
| watch mock setup balloon | switch to an integration test with real components |
| finish a test file | run the mutation check |

## Warning signs

- Setup and assertion share the same object, guaranteeing equality.
- The test can fail only through a crash, a panic, or a missing selector.
- The test fails on every intentional change and never on accidental breakage.
- Expected values are hidden behind loops, builders, or helpers.
- The test greps source text, or asserts that a removed symbol stays removed.
- The test would still pass if only the framework remained.
- The test exists for coverage: it checks no side effect and no outcome.
- An assertion checks a `*-mock` test id, or fails if you remove the mock.
- A method is called only from test files.
- Mock setup is more than half the test, or you cannot explain why the mock is needed.
- A mock is added "just to be safe".
