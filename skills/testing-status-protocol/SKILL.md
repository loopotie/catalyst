---
name: testing-status-protocol
description: Use during every implementation task that ends with testing. Announces three visible states to the user - implementation done and testing started, tests failed and being fixed, and everything done while only manual edits remain - so the user can audit and debug in parallel.
---

# Testing Status Protocol

When a feature is implemented and verification starts, say so loudly. The user
audits and debugs in parallel while tests run, so silence is not acceptable.

## The three states

### 1. Implementation finished, testing started

Say it in very visible text, as its own line or heading, for example:

> # IMPLEMENTATION DONE - TESTING NOW

Then run the tests.

### 2. Tests failed

If anything fails, say:

> # SOME TESTS FAILED - FIXING UP...

Then fix the failures and run the tests again. Repeat the message on each
failure round.

### 3. Absolutely done

Only when every test passes and the remaining work is just adding or editing the
manual, say:

> # ALL TESTS AND IMPLEMENTATION DONE!

## Rules

- Never claim a state before it is true.
- Do not skip the first announcement even for small changes.
- Do not say the last line while a fix is still pending or a test is failing.
- Keep the exact visible phrasing recognizable; the words may be wrapped in a
  heading but must not be replaced by a vague "checking".
- After the final line, continue with the manual update (see the
  `manual-documentation` skill).
