# Auto Solve: Current Architecture and Staged Plan

## Scope and authoritative project

The active website is this project’s `index.html`, loaded with relative local assets from `vendor/`. The workspace is `/Users/loopotie/Documents/Codex/2026-11-16/tak`. There is no Git repository metadata or package manifest in this folder, so Git history cannot resolve authority. Older Math Notepad exports exist under the September 2026 project’s `outputs/`; they are not imported by this site and are not editing targets.

This audit is based on the current files and imports in this folder. It does not treat older exports or README references to absent worker files as active code.

## Current files

| Path | Current role |
| --- | --- |
| `index.html` | Static app shell, MathLive field, note/folder/settings UI, drawing and graph tools, storage, keyboard handlers, and Auto Solve UI/event lifecycle. |
| `math-engine.js` | Isolated deterministic Compute Engine module. It has no DOM/editor access and exports legacy `evaluate()` plus structured `analyze()`/`compute()` APIs and `normalizeLatex()`. |
| `mathlive-adapter.js` | MathLive format/document adapter for line reading, trigger recognition, input normalization, output formatting, function-context extraction, and guarded result insertion. It does not own keyboard listeners, storage, or calculations. |
| `vendor/mathlive/mathlive.min.js` | Local MathLive 0.110.0 browser bundle. |
| `vendor/mathlive/mathlive-fonts.css`, `vendor/mathlive/fonts/` | Local MathLive font assets. |
| `vendor/compute-engine/compute-engine.min.js` | Local Compute Engine bundle used by the app and tests. |
| `tests/math-engine.test.cjs` | Node regression suite for computation, structured API, trigger behavior, and repeated recalculation. |
| `tests/mathlive-adapter.test.cjs` | Focused adapter tests using a MathLive-shaped field mock at the adapter boundary. |
| `README.txt` | User/project notes. Some references to `workers/` are stale; that folder is absent from this active copy. |

There is one mathfield (`#equations`). The page loads `mathlive-adapter.js` first, then MathLive, Compute Engine, and `math-engine.js` as local deferred scripts. App initialization waits for `customElements.whenDefined('math-field')`.

## Current document and editor behavior

- The note body is MathLive LaTeX, normally wrapped as `\\displaylines{row1\\row2}`. MathLive owns the live keyboard editing, structured fractions/roots/scripts, cursor, selection, math/text modes, and rendering.
- Normal writing is a MathLive mode switched with Control+/; Enter has a capture-phase handler that exits a nested math group when possible, otherwise inserts a row. In normal-writing mode it lets MathLive handle Enter and restores text mode after navigation.
- Notes, folders, current draft, theme, and Auto Solve settings use separate `localStorage` keys. A note stores LaTeX, widgets, AI messages, and metadata. `saveDraft()` updates both the current-draft slot and the notes library.
- The editor input handler saves the draft and schedules Auto Solve with `setTimeout(..., 0)`, so typed triggers are evaluated after MathLive commits the input. Keyboard undo/redo go through MathLive commands; note-level buttons call those same commands.
- Opening/switching notes assigns `field.value` from stored LaTeX. The solver’s `lastAutosolveState` is in-memory state, so it is not a durable record of which text is generated output after refresh or note switching.

## Current Auto Solve contract and flow

Confirmed by `README.txt`, the settings UI, and the active handler:

- `.==` requests decimal output directly. Plain `==` opens a small action menu; the user must choose a verified action before any computation is inserted. Existing explicit triggers remain available: `=MIDT` factors, `=POLYN` finds polynomial roots, `=FUNC` evaluates a recognized function call, and `=SOLVE` solves an equation when the engine identifies one variable clearly. Each can be on its own trigger row or appended to the expression.
- `=VCT`, `=AVG`, `=MODE`, and `=CNV(unit)` are recognized but report unavailable because this engine has no vector, statistics, or conversion action. `CNV` validates a supported target alias before reporting unavailable. Unknown codes and malformed arguments never fall through to `==`.
- The adapter's central command registry maps supported codes to stable engine action IDs and validates arguments. It does not advertise unsupported commands as calculations.
- Trigger matching flattens MathLive text/math-style wrappers around keyboard-entered command names, such as `\\mathrm{MIDT}` and `\\text{POLYN}`, while keeping the original expression text for inline commands. Partial prefixes of known command names are ignored while the user is still typing.
- `mathlive-adapter.js` reads the documented MathLive `value`, `position`, and `getValue()` APIs. Trigger parsing selects the last non-empty row. For a separate trigger, only the immediately preceding row is used as the expression. Function definitions elsewhere in the note are collected as context for function calls.
- On bare `==`, the editor asks `analyze()` for actions for the selected expression and shows only those actions with previews. The configured decimal preference affects ordering; exact remains first by default. Choosing an action calls `compute()` with its stable ID, then sends the structured result through the MathLive adapter. Explicit commands use the same analyze/compute boundary; `.==` retains its existing decimal path.
- Before computing and inserting, the editor checks the active note, exact document value, trigger row, and expression. Opening and selecting a menu action do not depend on a MathLive caret offset matching a serialized LaTeX row. Typing, Escape, detected cursor movement, editing the source, or switching notes dismisses the menu and invalidates pending work. The menu is a single anchored element, repositions on scroll/resize, supports Tab/Enter and pointer selection, and returns focus to the MathLive field after selection. A chosen action is retained for live recalculation when its source changes.
- The adapter validates/formats the returned LaTeX and updates only the designated trigger row on the same MathLive element. The UI uses the existing save path. On failure it leaves the trigger in place and shows feedback.
- A generated `\\htmlId{autosolve-answer}{...}` wrapper marks the answer fragment for a MathLive-only fade. The adapter excludes embedded answer fragments from an expression, but unwraps a row containing only a prior answer so commands can chain, such as `=MIDT` followed by `=POLYN`. The wrapper is currently serialized with note LaTeX; this is an integration detail to revisit before export/refresh behavior is treated as fully durable.

## Current engine capabilities and boundaries

The compatibility API is `evaluate({ latex, context, intent, mode, settings, engine })`. It returns a flat result with `status`, `success`, `resultLatex`, `operation`, `reason`/`explanation`, and warnings. The new structured APIs are `analyze({ expression, sourceFormat, context, settings, engine })` and `compute({ expression, actionId, sourceFormat, context, settings, engine })`. They are deterministic and use the local Compute Engine; no LLM is involved.

Verified current support includes exact/decimal arithmetic, fractions and ratios, symbolic simplification, selected equation handling, function substitution/evaluation, degree trigonometry, verified quadratic factorization, verified polynomial roots through degree four, and exact linear systems entered as comma-separated equations on one line. System solutions are inserted only when the coefficient matrix has a unique solution and each result verifies against every equation. Polynomial roots first use Compute Engine's exact solver, then a bounded rational-root theorem fallback for rational-coefficient cubics and quartics, with residual quadratics solved symbolically and every returned root checked by substitution. Exact cubics/quartics the engine cannot express, including irreducible cubics with no rational root, remain unsupported. The engine rejects unsupported MathLive markup, mixed/ordinary text it cannot isolate, unsafe limits, and unsupported operations.

The structured API discovers exact/decimal simplification, supported equation/function operations, and verified factor/root actions. It gives those actions stable IDs and previews; `compute()` accepts an action only when `analyze()` returns it for the same expression. Topic and confidence remain rough syntax-based hints. The engine does not provide explanatory steps, units/dimensional analysis, a syllabus-mapped topic classifier, vectors, unit conversion, geometry, coordinate geometry, statistics/probability, or physics formulas. Current settings are Arithmetic/General/Advanced/Custom presets, expansion, exact-trig toggle, decimal toggle, and decimal places; the stored object also has an unexposed `combineLikeTerms` field. Angle convention is inferred in the engine rather than exposed in the UI. No topic or step-detail settings exist.

The initial structured result shape is:

```js
analyze(...) -> {
  status: 'ready' | 'ambiguous' | 'unsupported' | 'invalid',
  topic, detectedIntent, confidence, actions, warnings, error
}

compute(...) -> {
  status: 'success' | 'unsupported' | 'invalid' | 'domain-error',
  resultLatex, resultPlainText, exactness, units, steps, checks, warnings, error
}
```

Action IDs are versioned by meaning (`expression.simplify.exact`, `expression.simplify.decimal`, `equation.solve.exact`, `polynomial.factor`, `polynomial.roots`). The first topic classifier is lexical and intentionally limited; it is not a syllabus classifier and must not be treated as curriculum coverage.

## Existing regression baseline

`node --test tests/math-engine.test.cjs tests/mathlive-adapter.test.cjs` exercises the structured API schema/action boundary, supported arithmetic, exact trig, equations, function substitution, verified quadratic/cubic/quartic roots, the command registry, command argument validation, recommendation discovery and selection, `=POLYN` over a `=MIDT` answer, `.==`, note/expression staleness, menu cancellation helpers, asynchronous stale-result rejection, repeated recalculation, output formatting, guarded insertion, supported MathLive structures, and mixed prose handling. These suites use a MathLive/UI mock; they do not replace a browser pass for MathLive focus, keyboard, undo/redo, or note-navigation behavior, and they do not validate a curriculum corpus.

## Staged implementation plan

Keep the existing notepad operational throughout. Preserve MathLive, row behavior, persistence keys, note model, drawings, graphs, and keyboard shortcuts. Do not connect a new operation to a trigger until its deterministic tests pass.

1. **Audit (complete):** identify the active copy, record current structure/behavior, existing contract, and gaps. This file is the audit record.
2. **Stable engine contract (complete, initial scope):** add structured `analyze()` and `compute()` APIs alongside the existing `evaluate()` compatibility entry point. The initial action set exposes only operations the current deterministic core verifies; schema and action-selection tests run before UI integration.
3. **Editor adapter boundary (complete):** moved MathLive value/line reading, trigger recognition, normalization, output formatting, function context, and guarded insertion to `mathlive-adapter.js`. The existing index owns the one input/keyboard/save listener set and UI feedback. Adapter tests cover row targeting, mixed prose, output formatting, note identity, and stale field content. Browser-level undo/redo, note-switch, and refresh checks remain for the regression-review stage.
4. **Arithmetic/algebra core:** expand deterministic coverage in isolated modules, each with valid, invalid, ambiguous, and unsupported examples. Keep the engine’s formatter output valid for MathLive.
5. **Solve-action registry and recommendation menu (implemented, browser review pending):** preserve `MIDT`, `POLYN`, and `.==`; map supported `FUNC` and `SOLVE` commands through `analyze()`/`compute()`; have plain `==` show only verified actions; leave unsupported commands explicit; guard and cancel stale menu work.
6. **Curriculum modules:** use a checked NCTB syllabus/topic map before enabling topic-specific geometry, trigonometry, coordinate geometry, statistics/probability, and physics modules. Each module must state its supported limits and return structured steps/checks/units only when validated.
7. **Settings and remaining trigger integration:** the existing decimal preference orders recommendations, and `.==` remains direct decimal mode. Extend settings only after requirements and defaults are established. No Enter-to-solve behavior unless the existing setting explicitly enables it.
8. **Regression review:** browser-check repeated solves on different lines and after edits, deletion, undo/redo, note switches, and refresh; check existing MathLive keyboard/multiline behavior and note/drawing/graph flows. Report exact coverage and limitations; do not claim complete Class 9 syllabus coverage without a mapped corpus.

## Immediate next change

Browser-check the new menu and explicit commands in the active MathLive editor, then continue stage 4 with broader deterministic arithmetic/algebra coverage. The UI must keep exposing only the actions that `analyze()` verifies for each input.
