# Debugging Techniques

Read this reference when you are tracing a bug backward through a call stack, when a bug you fixed keeps returning through another code path, or when a test is flaky because of timing. The three techniques are:

1. **Root-cause tracing** — follow a bad value backward to the line that produced it.
2. **Defence in depth** — validate at every layer so the bad value cannot do damage by another path.
3. **Condition-based waiting** — wait for the condition, not for a guessed duration.

## 1. Root-cause tracing

Bugs often show up deep in the call stack: a file created in the wrong directory, a record written with the wrong id, a query built from an empty string. The instinct is to patch the place where the error appears. That treats the symptom.

**Core principle:** trace backward through the call chain until you reach the original trigger, then fix at the source.

### When to trace

- the error happens deep in the execution, not at the entry point
- the stack trace is a long chain of calls
- you cannot tell where an invalid value came from
- you need to know which test or caller triggers the problem

### The tracing process

1. **Observe the symptom.** A concrete statement of what went wrong: "the import writes files into the source directory".
2. **Find the immediate cause.** Which line directly does the wrong thing? "`git init` runs with the working directory set to `projectDir`."
3. **Ask what called it.** Follow the chain up one level at a time: `createWorktree(projectDir)` was called by `startSession(projectDir)`, which was called by `createProject(name, projectDir)`, which was called by the test.
4. **Ask what value was passed.** `projectDir` was `''`. An empty string as a working directory resolves to the process's current directory — the source tree.
5. **Find the original trigger.** Where did the empty string come from? In this example, a test read a fixture value before setup had filled it in, and the fixture started as `''`.

### Add evidence when reading is not enough

- Instrument just before the dangerous operation: log the value, the working directory, the environment, the id you are operating on, and a stack trace.
- Capture the stack with `new Error().stack` (JavaScript and TypeScript), `traceback.format_stack()` (Python), `debug.Stack()` (Go), or the equivalent in the language you are in.
- Log **before** the operation, not after it fails. After the failure you only learn that it failed.
- In tests, print with `console.error` or the test runner's stderr channel; a logger may be hidden by the runner.
- Search the captured output for the caller line and the pattern: the same test every time? the same parameter? the same path?

### Finding the caller when tests share state

When something appears during a test run but you do not know which test caused it — a stray file, a leftover row, a changed global:

1. Run the tests one file at a time until the pollution appears.
2. Then one test at a time inside that file.
3. The first test that leaves the state behind owns the cleanup bug.

When the bug appeared between two known-good states, `git bisect` with the repro command as the check finds the commit that introduced it.

### Worked example

Symptom: a `.git` directory appears inside the source tree after a test run.

Chain: `git init` with an empty working directory → resolved to the process's current directory → the directory argument was `''` → a test read a fixture before setup had filled it → the fixture started as an empty string.

Root cause: the test read the fixture before setup. Fix: make the fixture throw when read before setup, so the misuse fails loudly at the line that causes it instead of far away.

Defence in depth added afterwards:

- the entry function rejects an empty or missing directory, one that does not exist, and one that is not a directory
- the workspace layer rejects an empty directory even when called directly
- a test-mode guard refuses to initialise a repository outside the temp directory
- a debug log records the directory and the stack before the command runs

Key rule: never fix only where the error appears. Trace back, fix the source, then make the same bad value impossible to use elsewhere.

## 2. Defence in depth

When a bug came from an invalid value, one check feels like enough. It is not: another code path, a refactor, a test double, or a different platform can bypass a single check.

**Core principle:** validate at every layer the value passes through, so the bug is structurally impossible.

One layer says "we fixed the bug". Several layers say "we made the bug impossible". Different layers catch different cases:

| Layer | Purpose | Example |
|---|---|---|
| 1. Entry point | Reject obviously invalid input at the boundary | the public function rejects an empty or missing directory, one that does not exist, and one that is not a directory |
| 2. Business logic | Ensure the value makes sense for this operation | the workspace step rejects a missing project directory even when called directly |
| 3. Environment guard | Prevent a dangerous operation in a specific context | in test mode, refuse to initialise a repository outside the temp directory |
| 4. Debug instrumentation | Capture context for the next investigation | log the directory, the working directory, and the stack before the command runs |

### Layer 1 — entry point validation

```typescript
function createProject(name: string, workingDirectory: string) {
  if (!workingDirectory || workingDirectory.trim() === '') {
    throw new Error('workingDirectory cannot be empty')
  }
  if (!existsSync(workingDirectory)) {
    throw new Error(`workingDirectory does not exist: ${workingDirectory}`)
  }
  if (!statSync(workingDirectory).isDirectory()) {
    throw new Error(`workingDirectory is not a directory: ${workingDirectory}`)
  }
  // ...
}
```

### Layer 2 — business logic validation

```typescript
function initializeWorkspace(projectDir: string, sessionId: string) {
  if (!projectDir) {
    throw new Error('projectDir is required to initialise a workspace')
  }
  // ...
}
```

### Layer 3 — environment guard

```typescript
import { tmpdir } from 'node:os'
import { resolve, normalize, sep } from 'node:path'

async function gitInit(directory: string) {
  // In tests, refuse to initialise a repository outside the temp directory
  if (process.env.NODE_ENV === 'test') {
    const normalized = normalize(resolve(directory))
    const tmpDir = normalize(resolve(tmpdir()))
    const prefix = tmpDir.endsWith(sep) ? tmpDir : tmpDir + sep

    if (normalized !== tmpDir && !normalized.startsWith(prefix)) {
      throw new Error(`Refusing git init outside the temp directory during tests: ${directory}`)
    }
  }
  // ...
}
```

### Layer 4 — debug instrumentation

```typescript
async function gitInit(directory: string) {
  const stack = new Error().stack
  console.error('DEBUG git init', { directory, cwd: process.cwd(), stack })
  // ...
}
```

### Applying the pattern

When you find a bug caused by an invalid value:

1. **Trace the data flow.** Where does the bad value originate? Where is it used?
2. **Map the checkpoints.** List every point the value passes through on the way to the dangerous line.
3. **Add validation at each layer.** Entry point, business rule, environment guard, debug logging.
4. **Test each layer.** Bypass the first layer on purpose and confirm the next one catches it.

The layers are not redundant: during the original fix, different code paths bypassed the entry check, test doubles bypassed the business rule, and a platform difference needed the environment guard. Try bypassing, and you will find the gap before a user does.

## 3. Condition-based waiting

Flaky tests often guess at timing with a fixed sleep. The test passes on a fast machine and fails under load or in CI, because the sleep was a guess about how long the work takes.

**Core principle:** wait for the condition you care about, not for a guessed duration.

### Use it when

- a test has an arbitrary delay (`setTimeout`, `sleep`, `time.sleep`)
- tests pass sometimes and fail under load
- tests time out when run in parallel
- the test waits for an asynchronous operation to finish

### Do not use it when

- you are testing timing behaviour itself, such as a debounce interval or a throttle. Then document why the delay is the right length.

### The pattern

```typescript
// Guessing at timing
await new Promise((r) => setTimeout(r, 50))
const result = getResult()
expect(result).toBeDefined()

// Waiting for the condition
await waitFor(() => getResult() !== undefined)
const result = getResult()
expect(result).toBeDefined()
```

### A reusable waitFor

```typescript
async function waitFor<T>(
  condition: () => T | undefined | null | false,
  description = 'condition',
  timeoutMs = 5000,
): Promise<T> {
  const started = Date.now()
  for (;;) {
    const result = condition()
    if (result) return result
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Timed out waiting for ${description} after ${timeoutMs}ms`)
    }
    await new Promise((r) => setTimeout(r, 10))
  }
}
```

### Shapes you will need

| Wait for | Condition |
|---|---|
| an event | `waitFor(() => events.find((e) => e.type === 'DONE'))` |
| a state | `waitFor(() => machine.state === 'ready')` |
| a count | `waitFor(() => items.length >= 5)` |
| a file | `waitFor(() => fs.existsSync(path))` |
| a compound condition | `waitFor(() => obj.ready && obj.value > 10)` |

### Common mistakes

- **Polling too fast.** Checking every millisecond burns CPU for no gain. Poll every 10 to 50 ms.
- **No timeout.** The loop never ends when the condition never becomes true. Always set a timeout with an error that names the condition.
- **Stale data.** Caching the value before the loop. Call the getter inside the loop so every poll reads fresh state.
- **Waiting for a proxy.** Wait for the observable effect the test asserts on, not for a helper flag that usually follows it.

### When a fixed timeout is correct

```typescript
await waitForEvent(manager, 'TOOL_STARTED') // first, wait for the trigger
await new Promise((r) => setTimeout(r, 200)) // the tool ticks every 100 ms; 200 ms is two ticks
```

A fixed timeout is justified only when all three hold: you first waited for the triggering condition, the duration comes from known timing rather than a guess, and a comment says why that number.
