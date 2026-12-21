# Math Notepad UI and Backend Integration Guide

This guide is for anyone extending the current Math Notepad website. It describes how the interface and application logic fit together, how to add features safely, and how to preserve existing note data and interactions.

## 1. Project source of truth

The active app is the static website in `/Users/loopotie/Documents/Codex/2026-11-16/tak/`.

| File | Responsibility |
| --- | --- |
| `index.html` | App shell, dialogs, styles, event wiring, editor behavior, notes and folders, graph/drawing UI, local persistence, keyboard handling, Auto Solve presentation. |
| `macos-theme.css` | Current shared dark macOS-style visual system, layout tokens, home/document cards, left tool rail, responsive states, and shared button/icon styling. Keep UI-only styling here when practical; `index.html` still contains legacy and feature-specific styles. |
| `math-engine.js` | Deterministic symbolic/numeric engine. No DOM access, browser storage, or UI responsibilities. |
| `mathlive-adapter.js` | MathLive document parsing, trigger recognition, input/output normalization, and safe insertion. It does not own UI, persistence, or calculations. |
| `vendor/mathlive/` | Pinned local MathLive build and fonts. Keep adjacent asset paths intact. |
| `vendor/compute-engine/` | Local Compute Engine used by the math engine and graph function evaluation. |
| `tests/` | Regression coverage for engine and MathLive adapter contracts. |
| `AUTO_SOLVE_ARCHITECTURE.md` | Deeper Auto Solve architecture, supported actions, limitations, and staged plan. |

Do not edit old exports under another `outputs/` folder when changing this active app. Do not replace the local MathLive assets with an unpinned CDN as part of an unrelated UI change.

## 2. Product and layout model

The app has three main surfaces:

1. **Home / Recent**: a full-page document gallery with a large new-note card, search, type filter, folder filter, and folder creation. There is no Home sidebar. Note cards open their document; each card's overflow menu holds note-specific actions such as import/export and trash.
2. **Note workspace**: MathLive note title/body and attachments, with a left tools rail for Draw, Auto Draw, Grapher, Question, and Settings. The `∑` brand button returns Home. The rail collapses to an icon-only state; its tools are actions, not navigation tabs or primary commit buttons. There is no notes/folders tree in this workspace sidebar.
3. **Feature dialogs and panels**: graph editor, drawing editor, settings, trash, rename, and other focused workflows. Graph and drawing editors are separate from the note body; the resulting widget is added to the note only after an explicit Add/Save action.

Keep the page hierarchy intentional: the home screen is a main page state, not a sidebar item. The note body owns the writing surface. Feature editors should use the existing dialog workflow and not inject their full control panels into the note.

### Current key DOM anchors

- `#sidebar`, `#sidebar-brand`, `#sidebar-toggle`, `#draw-note`, `#auto-draw-sidebar`, `#graph-note`, `#question-note`, `#settings-note`: note workspace and its left tool rail.
- `#home-screen`, `#home-documents`, `#home-new-note`, `#home-search`, `#home-kind-filter`, `#home-folder-filter`, `#home-new-folder`: full-page Home surface.
- `#note-title`, `#note-widgets`, `#equations`: note title, placed attachments, and MathLive editor.
- `#graph-dialog`, `#graph-preview`, `#graph-function-input`: graph editor.
- `#draw-dialog` and drawing editor controls: diagram editor.
- `#settings-dialog`: settings surfaces, including Auto Solve configuration.
- `#autosolve-menu`, `#autosolve-feedback`: inline solver action UI and status.

Before changing a surface, search for its DOM ID, event listener, render function, storage writer, and CSS selectors. In this app these responsibilities often sit in different sections of the large `index.html`.

## 3. Data ownership and persistence

The browser is the persistence layer. The app writes note collections and the current draft to IndexedDB (`math-notepad-durable-v1`) and mirrors them to the legacy `localStorage` keys for compatibility/migration. Folders and UI settings still use their existing `localStorage` keys. Changes should survive refresh and reopening the same file URL in the same browser profile. Browser profiles and browsers have separate storage; this static app does not sync Safari data into Chrome. Do not treat current DOM as the durable record.

### Note and widget contracts

A note contains an ID, title, MathLive LaTeX body, timestamps/metadata, and a serializable `widgets` collection. A widget is a plain data object, not a DOM node. Current widget types include:

- `question`: editable question text shown in the note.
- `drawing`: SVG diagram model and editable facts.
- `graph`: graph range, functions, datasets, and presentation state.

Widgets can also be pinned into the tools sidebar. Their data still belongs to the note; pinning changes presentation/location metadata, not ownership. Graph and drawing objects need stable IDs and must remain JSON serializable. Never store canvas contexts, DOM references, MathLive elements, functions, or event handlers in note data.

### Persistence rules

- Route note changes through `saveDraft()` and `writeNotes()`; the durable IndexedDB writer serializes writes. Do not add a parallel save path that can overwrite newer state.
- After creating, editing, moving, deleting, restoring, or changing an attachment, update the canonical in-memory object, persist it, then render the affected surface.
- Persisted folders/trash and notes have separate writers/readers. If a feature affects both, update both consistently.
- For storage schema changes, add a migration/defaulting path. Existing users may have older records with missing fields. Use safe defaults and preserve unknown fields where possible.
- Keep IDs stable. Do not regenerate IDs when rendering or reordering; IDs connect widgets to edit/remove/pin actions.
- Avoid saving on every low-level pointer event. During drag/resize, update temporary visual state; commit the final normalized layout once on pointer-up.
- Storage calls can fail (quota/private browsing). Catch errors and give a small user-facing status rather than silently corrupting or clearing the record.

## 4. The integration boundary: UI, controller, and engine

Use this flow for new features:

```text
User gesture
    ↓
UI handler validates basic input and captures stable IDs
    ↓
Feature/controller function transforms canonical data
    ↓
Pure engine/helper computes or validates domain results
    ↓
Controller applies result to note/widget model
    ↓
Existing save path persists model
    ↓
Renderer updates only the affected view
```

### Keep responsibilities separate

- **UI**: labels, controls, focus, dialog open/close, keyboard/pointer affordances, loading/error states.
- **Controller**: decides which note/widget is active, calls the engine, guards stale actions, applies changes, invokes persistence and rendering.
- **Domain engine**: pure calculations and validation. Inputs and outputs should be plain serializable data. No querying elements, opening dialogs, calling `localStorage`, or editing the MathLive field directly.
- **Renderer**: reads the model and updates the view. It should not independently change the canonical model as a side effect of drawing.

`math-engine.js` is the example to follow for Auto Solve. Its `analyze()` function advertises stable action IDs and previews; `compute()` runs a selected supported action. Keep this boundary when adding algebra, statistics, geometry, graph analysis, or unit conversion. Do not duplicate engine formulas inside click handlers.

## 5. MathLive is the editor authority

`#equations` is one multiline `<math-field>`. MathLive owns its cursor, selection, virtual keyboard policy, LaTeX serialization, structural navigation, and math/text mode. Do not replace its internals with a competing `contenteditable` layer.

- Read and write the editor using its supported MathLive APIs and `mathlive-adapter.js` helpers.
- Preserve its serialized LaTeX, including MathLive structures for fractions, roots, powers, subscripts, and text.
- Keyboard handlers must cooperate with MathLive. Enter has special behavior: leaving a nested script/root/group can take precedence; otherwise it inserts a new row. Keep this behavior when adding shortcuts.
- Normal text mode and mode toggles must not break row navigation or editor focus restoration.
- If adding a command trigger, register and parse it in the adapter/engine boundary. Do not scrape rendered MathLive DOM as the sole source of truth.
- When inserting a computed result, validate the target note, original expression, row, and current document value before applying it. Dismiss stale menus when the user types, moves, changes notes, or cancels.
- After menu or dialog actions, restore focus to the intended control. A closed dialog must not leave the page unable to type.

Avoid broad keyboard listeners that call `preventDefault()` for keys MathLive needs. Check the event target, active mode, selection, and whether the event is composing before intercepting it.

## 6. Adding a new feature without breaking existing elements

Use this checklist for each feature, even if it appears visually small.

### A. Define the contract first

Write down:

- Where the feature is opened from and where it appears after creation.
- Its data shape, stable ID, defaults, and migration behavior.
- What action commits changes and how cancel behaves.
- Which existing save function owns persistence.
- Which existing undo/redo behavior applies.
- What happens for invalid, incomplete, or unsupported input.
- How focus returns after the interaction.

Do not start by adding a button with inline business logic. Make the data model and lifecycle explicit first.

### B. Add UI using existing patterns

- Use the existing dialog and button classes, primary/danger styles, accessible labels, and responsive layout conventions.
- Give each control a stable ID or data attribute and wire it once during initialization.
- Keep dialogs scoped: a graph dialog should not query unrelated drawing controls; a sidebar item should not mutate the home view by accident.
- Provide visible focus, disabled/loading states, and clear validation feedback.
- Use CSS tokens and existing layout variables before adding hard-coded widths/colors. Avoid duplicate global selectors and `!important` patches.
- Keep button hit areas consistent. The visual bounds, clickable bounds, and animated positions should remain aligned in expanded and compact sidebar states.
- Use CSS transitions on stable properties. Do not animate width and simultaneously reflow labels/icons with changing margins or grid positions. Reserve layout space; fade/translate labels without moving icon anchors.

### C. Update canonical state, then render

For create/edit/delete/move/reorder:

1. Resolve the intended note/widget by stable ID.
2. Validate input and compute the new data.
3. Replace/update the canonical model object.
4. Persist through the established writer.
5. Re-render the smallest necessary region.
6. Restore focus or selection to a sensible place.

Avoid rebuilding the entire app on each keystroke if a local renderer exists. When full rerender is necessary, preserve active IDs, open state, scroll positions, and focus.

### D. Make edits reversible and cancellation safe

- Do not mutate saved data while a modal is merely being previewed unless the current workflow is explicitly live-editing and has rollback.
- Keep a draft copy for modal editing. Cancel discards the draft; Save/Apply commits it.
- If drag/resize changes layout, snapshot the starting geometry once and commit once. Avoid applying both CSS resize and model resize to the same pointer movement.
- For errors, retain the last valid model and restore the displayed input to its valid value when appropriate.

## 7. Attachment layout and object manipulation

Attachments are widgets displayed in `#note-widgets` above the MathLive writing area. This ordering is deliberate: note text remains below placed graphs/drawings/questions.

The current layout is a 12-column grid; each attachment can carry `layoutRow`, `layoutColumn`, and `layoutSpan`. Layout should be normalized against the grid and saved as data, not inferred from the current viewport width. CSS may scale the grid responsively, but must not overwrite the user's saved arrangement just because the browser resized.

When improving drag/drop or resize:

- Use one pointer gesture owner. Pointer capture or document-level pointer tracking should prevent losing the gesture when the pointer leaves the card.
- Show a drag ghost/placeholder at the proposed drop location. Do not move the real card continuously and also apply a second transform to it.
- On drop, calculate a valid grid cell and span, avoid overlaps, then commit one layout update.
- Dropping beside a card should choose a compatible span and show that exact final footprint before release.
- Resize handles must be separate from drag initiation. A resize gesture must never also start dragging.
- Clamp to grid boundaries and minimum usable sizes. Reflow gracefully on narrow viewports.
- Keep pointer-down offsets so the ghost does not jump to the cursor center.
- Handle Escape/cancel, pointercancel, lost capture, and window blur by clearing transient classes/ghosts without persisting an incomplete gesture.

## 8. Graph feature integration

The graph editor is `#graph-dialog`. It includes a MathLive expression input, a plot canvas, navigation controls, data-point input, and the top Add to Note action. The graph selection dialog can configure graph style/type before opening the editor. The note widget stores graph data; the editor itself should not be stored.

Graph model is serializable, approximately:

```js
{
  id: "stable-id",
  type: "graph",
  range: { xmin: -10, xmax: 10, ymin: -10, ymax: 10 },
  functions: [{ expression: "y = x^2", color: "..." }],
  dataSets: [{ label: "data", points: [[0, 1], [1, 2]], color: "..." }]
}
```

Current graphing is numerical sampling, not a symbolic graphing system. Keep graph parsing/evaluation separate from layout code. A new graph input type should define its parser, validation, renderer, and persistence representation before its UI is added.

For graph window layout:

- Treat the graph as the primary canvas and let it consume all available space outside the tools pane.
- Keep controls in a dedicated sidebar or floating toolbar, never in a second unintended column that squeezes the plot.
- Controls that change the visible range (zoom, pan, center, fit) operate on range/view state. Avoid decorative min/max fields when zoom/pan already covers the use case, unless the user requests exact range entry.
- Use a single plot coordinate transform for axes, grid lines, ticks, labels, functions, data points, and pointer interactions. This avoids duplicate tick labels such as two “10” labels.
- Recalculate tick spacing from zoom level and format labels consistently (for example, cap displayed decimals at three places while avoiding trailing zeros).
- `+`/`−` buttons should change graph range by a known multiplicative factor around the origin or current pan center. They must not trigger browser page zoom or jump through arbitrary ranges.
- Support trackpad wheel/pinch without hijacking ordinary page scroll outside the graph. Keep origin centered while zooming until the user has panned elsewhere.
- Validate graphability before adding a function. Do not blindly prepend `y=` to arbitrary text. Parse expressions/equations, identify dependent and independent variables, rearrange only when supported, and explain unsupported equations.
- MathLive expression input must stay large/readable but must not expose unwanted virtual-keyboard/menu controls. Set the field's keyboard policy and CSS deliberately.

## 9. Drawing and Auto Draw integration

Drawings are SVG model data; `drawingDraft` is an editor draft, and a saved drawing is a `type: "drawing"` widget. Keep unit scale, shape geometry, labels, measurements, and view transforms internally consistent.

- SVG coordinates are model coordinates. CSS scaling should affect rendering only; do not mutate measurements when the browser resizes.
- Auto Draw calculations belong in pure geometry helpers. UI input boxes only gather data and present errors/results.
- Under-determined values must produce an explicit schematic/not-to-scale drawing or a precise insufficiency message; never invent proportions.
- Editing a measured shape must either rebuild from validated measurements or preserve the original shape and show an error. Do not leave data labels claiming dimensions the geometry does not satisfy.
- Keep canonical vertex grouping, auto-label rendering, custom labels, and AI/text summaries consistent. Shared corners need one canonical name.
- Labels should not overlap edges or each other. Drawing changes require reviewing both rendering and `drawingFacts()` output.
- Manual unmeasured lines do not get fabricated measurements. Units belong to the saved model and measurement facts.
- Auto Draw expansion must update together: shape selector, per-shape fields, help text, derivation formulas, validation, geometry construction, labels, area/perimeter facts, units, and regression examples.

## 10. Home, notes, and deletion lifecycle

Home cards are rendered from the saved notes collection, not hard-coded demo entries. New note actions should call the same canonical `newNote()` flow regardless of entry point. A card click opens that exact note; its overflow menu must stop propagation so actions do not also open the card.

Deletion should use the existing lifecycle:

- Normal mode moves a note to Trash (`deletedAt` or equivalent) and persists immediately.
- Restore clears its deletion marker and returns it to the correct collection/folder.
- Permanent-delete mode should be explicit in settings and apply consistently to all entry points.
- A note's three-dot menu should not show folder-only actions if folders have been removed from the active product UI.
- Trash clear/delete actions must update persistence and rerender home/tree/trash views together.

Do not implement “delete” by removing only the DOM card; it will reappear after refresh.

## 11. Settings, controls, and design language

Settings use category navigation and auto-apply stored values. New settings should:

- Have a clear default and migration fallback.
- Update the setting model and persist at the same point the UI changes.
- Re-render only affected components.
- Respect preset/custom behavior where applicable: manual Auto Solve toggle edits should select Custom immediately, while preset selection applies a coherent group of options.
- Avoid adding a Save button when the rest of Settings auto-applies.

Use a consistent control vocabulary: primary action for commit/continue, danger styling for destructive actions, and the shared inline Lucide-style SVG icons. Icons need accessible text/labels. Tooltips supplement labels; they do not replace keyboard-accessible names. The left rail's Draw/Grapher/Auto Draw/Question/Settings controls are tool actions and must keep the normal surface-control color; do not apply primary-action styling based only on their text. The primary/danger auto-styling helper in `setupDialogCloseButtons()` must skip `.tool-sidebar-button` controls.

The design is dark by default. Reuse `macos-theme.css` tokens such as `--surface-control`, `--surface-hover`, `--text-primary`, `--border-subtle`, and `--accent`; don't introduce white default surfaces or ad hoc blue fills for ordinary sidebar controls. Keep the Home gallery visually separate from the note workspace rail.

## 12. Defensive integration patterns

### Guard stale async work

Any delayed engine/API result should capture the note ID and source value. Before applying it, verify that the same note and source still exist. Use a monotonically increasing generation token or request ID so older results cannot overwrite newer edits.

### Avoid duplicate listeners

Initialization should bind each handler once. Render functions should not attach listeners to persistent global elements repeatedly. For generated lists, either attach handlers to the newly created elements once or use scoped event delegation.

### Avoid selector and CSS collisions

- Prefix new selectors by feature (`.graph-`, `.drawing-`, `.home-`, `.autosolve-`).
- Do not reuse generic classes like `.active`, `.selected`, or `header` without a containing feature scope.
- Keep IDs unique. A dialog and its embedded component must not duplicate an ID.
- Prefer feature roots (`#graph-dialog ...`) for CSS and queries.

### Preserve unknown data

When reading older localStorage records, normalize known fields but preserve other existing fields. Do not replace an entire note/widget with a reduced object unless every field is intentionally migrated.

## 13. Regression checklist before handing changes back

After any UI/backend integration change, manually verify the paths touched and run the relevant existing tests. Do not claim the feature works based on static code inspection alone.

### Core app

- Home loads after refresh; new-note card opens a new note; existing cards open the right note.
- Note title, MathLive content, and attachment data survive refresh.
- `∑` returns home; sidebar expands/collapses without moving icons or causing jitter.
- Closing a dialog returns keyboard focus to a usable place.

### MathLive and Auto Solve

- Typing normal text and math works; Enter creates/navigates rows; nested roots/scripts can exit correctly.
- `==`, `.==`, `=MIDT`, `=POLYN`, `=FUNC`, and `=SOLVE` remain usable as currently implemented.
- A normal text fragment alongside an expression does not poison unrelated later rows.
- A stale result/menu cannot mutate a different note or a changed expression.
- Run `node --test tests/math-engine.test.cjs tests/mathlive-adapter.test.cjs` after engine/adapter changes.

### Graphs and drawings

- Graph dialog opens from the expected button, accepts MathLive expressions, and renders them.
- Plus/minus zoom by predictable increments; plot fills the intended area; axes/ticks/labels have no duplicates.
- Add to Note creates one persisted graph widget. Edit/delete/pin/unpin works after refresh.
- Drawing measurements and geometry agree; shared corners label once; undo/redo affect the drawing model.
- Drag, resize, and layout do not double-trigger or change geometry unexpectedly.

### Storage and deletion

- Create, rename, trash, restore, and permanent delete survive refresh.
- Updating a widget does not erase unrelated note metadata or another widget.
- Clear Trash changes persistent data and all visible lists.

## 14. Change discipline for the next developer

1. Read this guide and `AUTO_SOLVE_ARCHITECTURE.md` before editing.
2. Confirm the active project path before touching any similarly named export.
3. Inspect the current handler, renderer, data model, and storage path for the feature.
4. Make the smallest complete change that fixes the user-visible issue.
5. Do not refactor adjacent features as cleanup during a bug fix.
6. Keep UI-only work out of engine files and engine work out of DOM handlers.
7. Preserve existing IDs, storage keys, widget fields, keyboard behavior, and public engine APIs unless a migration is explicitly included.
8. After each change, inspect the diff and run the relevant existing verification. Avoid unrequested bulk formatting or generated-file churn.
9. Report exactly which files changed, what behavior was checked, and any remaining limitation.

The central rule is: **extend the existing data and interaction contracts; do not create a parallel version of them.** A button is only complete when its action reaches the canonical model, persists through the established path, and restores the expected focus and UI state.
