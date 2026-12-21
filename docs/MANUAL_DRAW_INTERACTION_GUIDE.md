# Manual Drawing Interaction Guide

This guide records the interaction model used by paint, diagram, and vector editors, and maps it to Math Notepad's existing SVG drawing board. The goal is predictable tools, accurate diagrams, and stable saved drawing data.

## Core model

Keep three layers separate:

1. **Document model**: serializable objects (lines, shapes, text, labels, dimensions, style, and view state). This is the source of truth and is saved with the note.
2. **Gesture state**: temporary pointer operation such as `create-line`, `move-object`, `resize`, `rotate`, `pan`, `edit-text`, or `erase`. It contains a starting snapshot and pointer coordinates; it is not persisted until commit.
3. **Rendered view**: SVG nodes derived from the model plus the temporary gesture preview. Rendering must never be treated as the saved data.

The lifecycle for any gesture is: pointer-down selects/starts a candidate; pointer-move previews; pointer-up validates and commits once; Escape or pointer cancellation rolls back. One user gesture equals at most one undo entry.

## Tool behavior

- **Selection** is a persistent mode. Clicking an object selects it; dragging the body moves it; handles resize or rotate; clicking empty space clears selection or pans only when pan is selected/modifier-held.
- **Line** is an armed creation action. A click is not a line. Pointer movement must exceed a small screen-space threshold before a preview is shown; pointer-up commits only if the threshold is met. A configured length is a geometric constraint, not a random label.
- **Insert shape** opens a picker once. Choosing a shape arms a creation gesture; the picker closes, a drag previews it, and pointer-up commits it. Selection mode resumes after commit.
- **Text** inserts one text object on the canvas click and immediately enters edit mode. Once it exists, pointer interaction on the existing text selects/moves/edits that object; it must never fall through into the creation branch.
- **Angle** first selects a valid corner/joint, then exposes the angle editor with the current value if one exists. Invalid corners do not create phantom angle data.
- **Label/measurement edit** resolves a specific model object and property. The visible value always comes from the model; editing either changes geometry when dynamic constraints are enabled or changes annotation text when disabled.
- **Erasers** are explicit modes: ink eraser modifies the erasure layer; object eraser removes one hit-tested object.
- **Color** is selected first, then applied to the hit object as stroke or fill. It is not a canvas-wide style mutation.

## Coordinate systems and hit testing

- Store object positions in stable SVG user coordinates. Convert viewport `clientX/clientY` through the SVG's current screen transform / viewBox before applying geometry.
- Keep hit tolerances and drag thresholds in CSS pixels, then convert them to user units using the current zoom. This keeps the tool feeling consistent at any zoom.
- Use separate hit targets for object bodies and handles. Handles take precedence over object-body dragging.
- Decorative overlays should use `pointer-events: none`; interactive controls should be outside the board hit surface or explicitly stop propagation.
- Snap to model geometry using a zoom-adjusted radius. Show the candidate snap target/guide before commit.

## Pointer handling and rendering

Pointer capture keeps a gesture alive when a mouse, pen, or touch pointer leaves the starting element. Handle `pointerup`, `pointercancel`, `lostpointercapture`, Escape, and window blur so no gesture remains stuck.

For performance, keep high-frequency pointer work small:

- Store the newest pointer sample and process at most once per animation frame.
- Use coalesced pointer samples for freehand ink where available.
- Avoid rebuilding unrelated controls, labels, facts panels, and menus on every pointer move.
- Prefer updating a temporary SVG preview or only the changed SVG nodes during a gesture.
- On pointer-up, calculate exact final geometry, commit one model transaction, update persistence once, and refresh affected views.

## Selection transforms

- **Move** preserves the object's dimensions and rotation. Record its original geometry at gesture start and derive each preview from that original plus pointer delta; do not accumulate rounding error.
- **Resize** anchors the opposite handle. Calculate from original geometry and pointer position, enforce a minimum size, and keep the aspect ratio only for shapes whose behavior requires it (circle/square).
- **Rotate** uses a stable pivot, calculates angle from pointer vectors, preserves length, and applies snapping only when the requested setting is enabled. Labels remain upright/readable unless explicitly designed to rotate with the object.
- **Text move versus edit** must be unambiguous. A textarea pointer-down edits text; a dedicated drag strip or selection handle moves the text box.

## Dimension constraints

- A measured line stores a numeric length and unit separately from its display label.
- Dynamic editing derives endpoint positions from the selected anchor and target length. Without dynamic mode, change only the annotation.
- Connected constraints can become impossible. Validate before commit, retain the previous valid model on conflict, and show a concise error.
- Do not generate fake precision for unmeasured geometry.
- Angles are stored in a canonical unit (degrees or radians, consistently), formatted only for display.

## Undo, persistence, and compatibility

- At gesture start, snapshot only the model state needed to undo that operation.
- Add one history entry after a valid completed action; no history entry for a click that did not create, a cancelled gesture, or a no-op.
- Commit model changes through the established drawing save path and note `saveDraft()`.
- Keep shape/widget IDs stable. Add defaults for new fields when loading old saved drawings, and preserve unknown fields.
- Keep temporary state (pointer IDs, preview transforms, DOM nodes, timers) out of serialized note data.

## Current implementation map

The active implementation is in `index.html`:

- Drawing editor markup: `#draw-dialog`, `#draw-tool-panel`, `#draw-options-panel`, `#drawing-canvas`.
- Drawing model normalization: `drawingModel()` and `setModelView()`.
- Render: `renderDiagram()` and `createDrawingSvg()`.
- Gesture handlers: `pointerDown()`, `pointerMove()`, `pointerUp()`, `cancelDrawingGesture()`.
- Save: `saveDrawing()` and `saveDraft()`.
- Object interaction flags: `activeDrawTool`, `selectedShapeType`, `editorGesture`, `selectedObjectId`.

The existing code already uses SVG user coordinates, pointer capture, viewBox zoom, shape data objects, and history snapshots. Its main structural risk is that pointer movement can trigger a full SVG redraw and facts-panel refresh. Future work should isolate fast gesture previews from full document rendering and should keep event handling, model transforms, and persistence separate.

## References

- [MDN: Using Pointer Events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events/Using_Pointer_Events)
- [MDN: PointerEvent](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent)
- [MDN: SVG pointer-events](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/pointer-events)
- [MDN: Scripting SVG and coordinate systems](https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/Scripting)
- [Konva: Drag and Drop](https://konvajs.org/docs/drag_and_drop/Drag_and_drop.html)
- [Konva: Select and Transform](https://konvajs.org/docs/select_and_transform/Basic_demo.html)
