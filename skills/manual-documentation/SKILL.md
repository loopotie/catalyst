---
name: manual-documentation
description: Use whenever a feature, command, setting, widget, keyboard shortcut or behavior is added, changed or removed in Catalyst. Keeps docs/MANUAL.md complete and accurate so the same text can later power in-app help. Trigger on any implementation work, bug fix that changes behavior, or UI change.
---

# Manual Documentation

Catalyst keeps one user manual at **`docs/MANUAL.md`**. Every user-facing change
must be written there in the same task that implements it. The manual is written
for students, not developers, and is later reused by the in-app help system.

## Rule

Before finishing any feature:

1. Decide whether the user can see or do something new, or whether an existing
   behavior changed. If yes, the manual must change too.
2. Update the matching section of `docs/MANUAL.md` (create a section if needed).
3. Add one line for the change to the **Changelog of documented features** at
   the bottom.
4. Re-read the section: could a student follow it without asking questions?

## What every documented feature needs

- **What it is** - one sentence.
- **Where to find it** - menu, command, row syntax, button or shortcut.
- **How to use it** - numbered steps for the normal path.
- **Examples** - at least one real math example.
- **Limits / errors** - what it refuses, and the exact message shown.
- **Related features** - where to read next.

## Style

- Short sentences, second person ("Type `==`", "Press Space").
- Inline math in backticks: `x^2-1>0`.
- Tables for key bindings or option lists.
- No internal file names, function names or implementation details.
- Keep exact user-facing strings (for example error messages) quoted verbatim.

## Template

```markdown
### Feature name

One-sentence description.

**Where:** ...

**How to use:**
1. ...
2. ...

**Example:** `...`

**Limits:** ...
```

## Do not

- Do not document a feature as finished while it is still being tested; write
  the manual entry once the behavior is final.
- Do not delete older documented behavior unless it was really removed.
- Do not leave the changelog untouched.
