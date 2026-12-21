# Auto Draw System Map

This map describes the note-level Auto Draw scene. It is the source of truth for
the shared canvas, shape tabs, scene labels, snapping, saved widgets, and legacy
migration.

## Files

| File | Responsibility |
| --- | --- |
| `index.html` | Auto Draw chooser, workspace, tab strip, shared canvas, zoom controls, and the legacy manual-drawing Auto Draw dialog. |
| `auto-draw-engine.js` | Pure shape catalog, shape construction and validation, measurements, polygon/point label layout, and scene vertex-label registry. No DOM. |
| `autosolve.js` | Workspace state, tabs, scene placement, canvas rendering, drag/snap, chooser keyboard handling, note widget persistence, search/context integration, and legacy widget migration. |
| `styles.css` | Auto Draw-specific chooser, workspace, tab strip, scene label, snap cue, and note-card presentation. |
| `tests/auto-draw-engine.test.cjs` | Pure engine tests, including scene registry merge/restore behavior and point-label collision handling. |
| `tests/e2e/auto-draw.spec.cjs` | Browser tests for shared canvas, snapping, tabs, scene widgets, legacy cards, keyboard behavior, and action layout. |

## Two Auto Draw surfaces

1. **Note-level scene workspace** (`#auto-draw-workspace-dialog`)
   - Opened from the top toolbar `#auto-draw-sidebar`.
   - Owns `autoDrawTabs`, the shared canvas, scene labels, and saved `autodraw` note widgets.

2. **Legacy manual-drawing Auto Draw** (`#auto-draw-dialog`, `#auto-draw-form`)
   - Still reachable from the manual drawing editor's Auto Draw flow (`openAutoDraw`,
     `createAutoDrawing`, `buildAutoShape`).
   - Produces drawing objects inside a `type: "drawing"` widget.
   - It remains on the drawing-widget path (`drawingCard` / `openDrawingEditor`) and is
     not converted into a scene widget.

## Core data model

### Workspace shape tab

```js
{
  id: "autodraw-tab-N",       // stable within the workspace and saved scene
  shapeId: "rectangle",       // catalog id in auto-draw-engine.js
  specs: { width: "6", height: "4" },
  lengthUnit: "cm",
  areaUnit: "cm²",
  showVertex: true,
  showSide: false,
  showAngle: false,
  offset: { x: 0, y: 0 },      // shared-canvas position, in canvas cm
  placed: true
}
```

Tab IDs are restored from saved scenes. `autoDrawReserveTabId` keeps the runtime
counter ahead of restored IDs.

### Saved scene widget (v2)

```js
{
  type: "autodraw",
  version: 2,
  id: "widget-id",
  shapes: [
    {
      id: "autodraw-tab-N",
      shapeId: "rectangle",
      specs: { width: "6", height: "4" },
      lengthUnit: "cm",
      areaUnit: "cm²",
      offset: { x: 0, y: 0 },
      showVertex: true,
      showSide: false,
      showAngle: false
    }
  ],
  vertexLabels: { "autodraw-tab-N:0": 0 }, // stable vertex key -> label index
  activeShapeId: "autodraw-tab-N",
  layoutSpan, layoutRow, layoutColumn, attachmentSize // widget layout
}
```

The scene widget stores construction inputs and label identity, not rendered
pixels. The card and workspace both derive geometry from the same specs through
`auto-draw-engine.js`.

### Legacy single-shape widget (v1)

```js
{
  type: "autodraw",
  id: "widget-id",
  shapeId: "rectangle",
  specs: { ... },
  lengthUnit: "cm",
  areaUnit: "cm²",
  showVertex, showSide, showAngle
}
```

`autoDrawWidgetShapeEntries(widget)` migrates this in memory to one scene shape
with id `<widget-id>-shape-1` and offset `{ x: 0, y: 0 }`. Editing and saving writes
the v2 scene form. The widget id and layout are preserved.

### Canvas coordinates and units

- Shape construction is in each shape's selected unit.
- Scene placement offsets are in canvas centimeters.
- `autoDrawUnitScale(tab)` converts a tab's unit to canvas cm for placement,
  snapping, merging, hit testing, and shared rendering.
- Shape labels and measurements continue to use the shape's own selected unit.

## Main entry points

### Chooser and tab creation

- `openAutoDrawChooser(mode)` opens the chooser (`new` or `add-tab`).
- `renderAutoDrawChooser()` renders the category or shape screen, preview, search,
  and selection state.
- `chooseAutoDrawShape()` advances category -> shape, or creates a tab.
- `autoDrawCreateTab(shapeId, values)` creates/restores a tab.
- `renderAutoDrawWorkspace()` renders tabs, sidebar controls, fields, and canvas.
- `renderAutoDrawFields()` builds dimension inputs for the active tab.
- Dimension input handler updates only the active tab's `specs`, then calls
  `updateAutoDrawWorkspacePreview()`.

### Shape building

- `autoDrawBuild(tab)` calls `MathNotepadAutoDrawEngine.buildShape`.
- Engine entry points: `buildShape`, `preview`, `measurementsLatex`.
- Invalid/incomplete tabs remain tabs but produce no scene geometry.

### Scene placement and view

- `autoDrawEnsurePlacements()` assigns a new shape's scene offset when it first
  becomes defined.
- `autoDrawPlaceNewShape(tab, shape)` places shapes to the right or below the
  existing scene bounds.
- `autoDrawDefinedEntries()` returns defined shapes with `{ tab, shape, offset }`
  in stable tab order.
- `autoDrawCombinedBounds(entries)` computes scene bounds in canvas units.
- `autoDrawGetView(width, height, entries)` fits the scene and applies workspace zoom.

### Scene rendering and labels

- `autoDrawRenderScene(svg, labelLayer, entries, view, options)` is the shared
  workspace/card renderer.
- `autoDrawSceneGeometry(entries, view, registry)` builds canvas-space vertices and
  edges, then updates the vertex registry.
- `autoDrawShapeEdges(entry)` emits outline/guide segments in canvas coordinates.
- `autoDrawSceneObstacles(scene, view)` projects geometry segments for label collision.
- `paintAutoShapeWithView(...)` draws one shape and places its side/angle labels.
- `paintAutoShape(...)` remains the single-shape convenience wrapper used by chooser
  previews.
- Engine label entry points:
  - `buildVertexLabelRegistry(points, options)` merges coincident vertices,
    preserves stable own labels, and marks mid-edge T-junctions.
  - `layoutPointLabels(points, view, options)` places shared scene vertex labels.
  - `layoutLabels(shape, view, options)` places per-shape side/angle labels.

### Drag, hit testing, and snapping

- `autoDrawHitTest(point, view)` finds the topmost defined shape under the pointer.
- `autoDrawHitShape(shape, point, view)` handles polygon interiors, circles,
  half-discs, strokes, guides, and vertices.
- `autoDrawStartDrag(event, entry, view)` captures the pointer and snap targets.
- `autoDrawSnapTargets(entries, excludeTabId)` collects other-shape vertices and edges.
- `autoDrawAcquireSnap(drag, offset)` chooses the nearest target within the acquire radius.
- `autoDrawValidateSnap(drag, offset)` keeps the same target inside the release radius.
- `autoDrawApplyDrag(sample)` clamps, resolves one snap, updates only that tab's offset,
  and re-renders. It never changes specs or dimensions.
- `autoDrawFinishDrag(event)` clears the snap cue and drag state.
- Constants: `AUTO_DRAW_SNAP_RADIUS_PX = 12`,
  `AUTO_DRAW_SNAP_RELEASE_PX = 20`,
  `AUTO_DRAW_MERGE_TOLERANCE_PX = 4`.

### Note widget integration

- `autoDrawSceneWidgetFromWorkspace()` serializes all workspace tabs, vertex labels,
  and the active shape id.
- `addAutoDrawToNote()` validates measured tabs, writes one scene widget, and
  replaces the edited widget in place when `autoDrawEditingWidgetId` is set.
- `autodrawCard(widget)` renders one scene card with shared canvas and grouped
  measurements.
- `renderAutoDrawAttachment(widget, wrap, measurements)` fits the saved scene and
  calls the shared renderer.
- `autoDrawSceneMeasurementsInto(container, entries, scene)` groups by shape and then
  by **Sides**, **Angles**, and **Other**, using canonical scene vertex labels for sides
  and de-duplicating identical rows.
- `editAutoDrawWidget(widget)` restores all saved shapes into tabs, restores
  `vertexLabels`, selects `activeShapeId`, and opens the workspace.
- `removeWidget(widget.id)` removes the whole scene card.
- `recordWidgetUndo` / `stepWidgetHistory` provide widget-level undo/redo for edits;
  the card exposes Undo/Redo controls.

### Search and solver context

- `noteSearchText(note)` includes every shape's type and entered specs from an Auto Draw scene.
- `noteContextForSolver()` summarizes every defined shape in the scene for Auto Solve context.

### Chooser keyboard

- `autoDrawChooserDialog` keydown handler:
  - Enter on the category screen advances using the selected/focused category.
  - Enter on the shape screen chooses only when a shape is selected.
  - Enter is not swallowed in the search field when there is no selected result.
  - Footer buttons keep native Enter behavior.
  - Escape is ignored while focus is in text entry; otherwise it closes the chooser.
  - Backspace goes back only when focus is outside input/textarea/select/contenteditable/MathLive.

## End-to-end flows

### Shape creation

`#auto-draw-sidebar` -> `openAutoDrawChooser("new")` -> `renderAutoDrawChooser`
-> `chooseAutoDrawShape` -> `autoDrawCreateTab` -> `openAutoDrawWorkspace`
-> `renderAutoDrawWorkspace` -> `renderAutoDrawFields` -> input handler
-> `autoDrawBuild` -> engine `buildShape` -> `updateAutoDrawWorkspacePreview`.

### Shared canvas

`autoDrawTabs` -> `autoDrawDefinedEntries` (placement) -> `autoDrawGetView`
-> `autoDrawRenderScene` -> `autoDrawSceneGeometry`
-> engine `buildVertexLabelRegistry` -> engine `layoutPointLabels`
-> per-shape `paintAutoShapeWithView` -> engine `layoutLabels` for side/angle labels.

### Drag and snap

Pointer down on canvas -> `autoDrawHitTest` -> select tab -> `autoDrawStartDrag`
(pointer capture + snap targets) -> pointer move -> `autoDrawQueueDrag`
-> `autoDrawApplyDrag` -> `autoDrawClampOffset` + `autoDrawValidateSnap` /
`autoDrawAcquireSnap` -> tab `offset` update -> `renderAutoDrawWorkspaceCanvas`.
No path in this flow edits `specs`.

### Add/edit/delete note scene

Add: `addAutoDrawToNote` -> `autoDrawSceneWidgetFromWorkspace` -> `widgets`
-> `saveDraft` -> `renderWidgets` -> `autodrawCard`
-> `renderAutoDrawAttachment` -> `autoDrawRenderScene`.

Edit: card Edit -> `editAutoDrawWidget` -> `autoDrawWidgetShapeEntries`
(v1 migration if needed) -> tabs + registry -> workspace -> `addAutoDrawToNote`
-> replace the same widget id/layout (one `recordWidgetUndo` snapshot).

Delete: card Remove -> `removeWidget` removes the single scene widget.

Reload: `widgets` are restored from note/current storage; `autodrawCard` migrates
v1 widgets in memory and renders v2 widgets directly.

## Invariants

- One Auto Draw scene is one note widget. Tabs never become separate note cards.
- The shared canvas renders every defined tab at once; tab selection changes the
  sidebar/editing target and highlight only.
- Shape offsets are rigid translations. Dimensions come only from sidebar inputs.
- Saved geometry is derived from specs; no independent pixel-derived dimension source exists.
- Shape ids and vertex keys are stable across edit/save/reload.
- Vertex labels are assigned deterministically and preserved per vertex key. Merged
  vertices show one canonical label; separated vertices restore their own labels.
- Coincident vertices merge across shapes. Same-shape vertices do not merge merely
  because they are close. T-junctions are recognized only at mid-edge points.
- Merge/snap tolerances are screen-space and therefore scale with zoom.
- Snapping applies one target at a time with acquire/release hysteresis.
- Side-length and angle-degree labels remain limited to a one-shape scene.
- Maximum scene size is 10 tabs.
- The right action group contains the workspace close and Add to Note controls; tabs
  scroll in the middle and never overlap it.

## Verification

- `npm test`
- `PLAYWRIGHT_BROWSERS_PATH=.pw-browsers npx playwright test -c playwright.config.cjs tests/e2e/auto-draw.spec.cjs`
- Full browser suite: `PLAYWRIGHT_BROWSERS_PATH=.pw-browsers npx playwright test -c playwright.config.cjs`

## Known limits

- The app's widget history covers scene edits through the card Undo/Redo controls.
  There is no global note-level undo for adding or removing an attachment; those
  remain single-widget operations in the existing note model.
- Legacy drawing-based Auto Draw remains part of the drawing widget path and is not
  migrated into scene widgets.
- Saved scenes include incomplete tabs so editing restores the whole workspace; the
  note card renders only defined shapes and notes how many still need dimensions.
