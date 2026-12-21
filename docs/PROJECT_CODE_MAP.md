# Project code map

The browser entry point is `index.html`. It loads the feature modules in dependency order; the directory layout is the canonical source layout.

- `src/app/main.js` — application shell and integration runtime. It connects the editor, persistence, dialogs, graphing, drawing, statistics, and Auto Solve UI to the page.
- `src/notepad/` — MathLive document adapter, line-number gutter, and in-note search.
- `src/autosolve/` — deterministic symbolic and numeric math engine used by Auto Solve.
- `src/graph/` — graph-line analysis and number-line model.
- `src/drawing/` — drawing geometry, geometry calculations, and Auto Draw shape engine.
- `src/statistics/` — statistics calculation engine.
- `vendor/` — vendored third-party libraries and assets.

The old root-level JavaScript paths remain as compatibility links for the existing notes, docs, and test harnesses. `index.html` loads the categorized `src/` files directly. Keep these links when renaming or moving modules so older project references continue to resolve.
