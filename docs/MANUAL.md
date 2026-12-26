# Catalyst Manual

Catalyst is a keyboard-first math workbench: a notepad where every line is math,
with a local solver (the **Radon Engine**), a grapher, statistics tools, drawing
tools and a number line.

This manual is written for a new user and organized by menu. Every feature is
documented here, and the same text is meant to power the in-app help later.

**Good to know first**

- Notes, folders, settings and variables are stored locally in the browser. Nothing is uploaded.
- Everything works with a keyboard and mouse, and the interface adapts to touch screens and phones.
- The app is a set of static files: open it in a browser, or serve it locally.

---

## 1. Home

Home is your library. Open it any time with the **λ** button at the top of the left rail.

![Catalyst wordmark and Recent header](manual-assets/home-header.png)

### What you see
- The **Catalλst** wordmark and the **Recent** heading.
- **Filter** and **Search documents** above the note list.

![Filter and search controls](manual-assets/home-controls.png)

### Filter
1. Press **Filter**.
2. Pick **All notes**, **Graphs** or **Drawings**.
3. The note list updates immediately.

### Search
Type in **Search documents** to filter the visible notes by title or content.

### Note cards

![Note cards](manual-assets/home-documents.png)

- **New note** creates a blank math note.
- Each saved note is a card showing its preview, title and date.
  - Click the card to open the note.
  - Click **⋯** for **Import note**, **Export TeX** or **Move to Trash / Delete**.
- On phones the cards stack one per row; on wider windows they flow into columns.

---

## 2. The Note Editor

Open a note (or press **New note**). This is where you write math.

![Note lines with gutter numbers](manual-assets/note-editor-lines.png)

### The page
- The **title** at the top is editable.
- Each line is a MathLive math row.
- Line numbers appear in the left gutter.
- The **status bar** at the bottom shows issues, lines, words, defined variables and attachments.

### Top bar

![Top bar](manual-assets/topbar.png)

From left to right:
- **Search** (magnifier) - search inside this note.
- **Note tabs** - one tab per subset of the note. **Main** is the first.
- **+** - add another subset tab.
- **Undo / Redo** - step through edits and tab actions.

### Writing math
- Type directly; MathLive formats fractions, exponents, roots and commands as you go.
- **Enter** adds a new row below the current one.
- Each row can hold an equation, an expression, a command or text.

### Variables and functions
- **`Let` block**: write `Let` alone on a row; every non-empty row below it defines variables until a blank row closes the block.
  ```
  Let
  x = 2
  y = 3
  f(x) = x^2 + 3x
  ```
- **`=LET`**: saves the row above as a variable. Either side can be the name: `x + 1 = y` or `y = x + 1` both save `y`. To name it yourself, write `=LET(z)` after any row, e.g. `2 + 3` followed by `=LET(z)` saves `z = 2 + 3`.
- **`=RESET(all)`** or **`=RESET(x,y)`** clears earlier definitions.
- Defined values show in the **Variables** output tab and are logged in **Console**.
- A parameter of a function stays bound: `Let x = 2` never rewrites the `x` inside `f(x)`.

### Useful keys
| Key | Action |
| --- | --- |
| `Enter` | New row / confirm |
| `Space` | Answer the active statistics question |
| `Control + /` | Switch between math and normal writing |
| `Control + Space` | Open the command palette to insert symbols and functions (from any math input) |
| `Control + J` | Show or hide the bottom panel |
| `Control + Shift + C` | Copy the last Auto Solve / REPL result as LaTeX |
| `Command/Ctrl + S` | Save immediately |
| `Command/Ctrl + Shift + S` | Export the note as TeX |
| `Command/Ctrl + Shift + O` | Import a TeX or text file |

### Command palette

Press **`Control + Space`** while your cursor is in a math input — the note, the subset search box, a graph expression or input, or an Auto Draw math field — to open the command palette, a Spotlight-style inserter for math symbols and functions. It does not open on the home screen or from buttons and plain text fields. Type to search, use **↑/↓** to navigate, and press **Enter** to insert the selected command at the caret in that same input. Press **Esc** to close, or `Control + Space` again to toggle it.

Search is forgiving: results are ranked by how well they match, a short query like `r` only shows names starting with `r`, and typos still find the intended command.

**Example:** type `usm` and the first result is **Summation**; type `integrl` and the first result is **Indefinite integral**.

The palette includes:

- **Calculus**: `d/dx`, second derivative, partial derivative, indefinite and definite integrals, limits, summation, product
- **Arithmetic**: square/cube/nth root, powers, subscripts, fractions
- **Relations**: `≤`, `≥`, `≠`, `≈`, `∝`, `∞`, `±`
- **Logic & sets**: `∈`, `∉`, `⊂`, `⊆`, `∪`, `∩`, `∅`, `∀`, `∃`, `∴`
- **Functions**: `sin`, `cos`, `tan`, `ln`, `log`, exponential
- **Greek**: `α`, `β`, `θ`, `λ`, `π`, `σ`, `φ`, and capitals `Δ`, `Σ`, `Ω`
- **Arrows**: `→`, `⇒`, `⇔`, `↦`, `↔`
- **Brackets**: parentheses, brackets, braces, auto-size `\left( \right)`
- **Misc**: degree `°`, dots `…`, factorial `!`, percent `%`

Each item shows the LaTeX it will insert, so you can pick exotic signs without writing LaTeX by hand. Inserted symbols land at the caret and Auto Solve runs on the next `==` as usual.

---

## 3. Auto Solve

Auto Solve solves the line you are on and offers verified answers.

### Opening the menu
1. Write an expression, for example `2+2`.
2. Type `==` at the end (or on the next row).
3. The recommendation menu opens:

![Auto Solve menu](manual-assets/autosolve-menu.png)

4. Pick an answer:
   - **Enter** accepts the highlighted answer.
   - **↑ / ↓** move the highlight, then **Enter** accepts.
   - Click or tap an answer to run it.

`.==` asks for a decimal result instead of an exact one.

### What it can solve
- Arithmetic and simplification
- Exact trigonometry
- Equations (exact solutions, polynomial roots up to degree 4)
- Factoring and roots (`=MIDT`, `=POLYN`)
- Derivatives, integrals (indefinite and definite), limits, finite sums
- Inequalities, as exact interval unions:
  - `x^2-1>0` → `x \in (-\infty,-1) \cup (1,\infty)`
  - `x^2-5x+6 \le 0` → `x \in [2,3]`
  - `x^2+1>0` → `\mathbb{R}`
  - `x^2+1<0` → `\text{no solution}`

### Reading the feedback

![Auto Solve error feedback](manual-assets/autosolve-error.png)

When nothing can be solved, a short message appears under the line, for example:
- `Undefined: division by zero`
- `This line contains ordinary text rather than one isolated math expression.`
- `No verified Auto Solve action is available for this expression.`

### Functions in Auto Solve
1. Define a function on a note row: `f(x) = x^2 + 3x`.
2. Use it anywhere: `f(-1)`, `\frac{d}{dx}(f(x))`, `\int f(x)\,dx`.
3. Auto Solve expands the function before differentiating or integrating.

### Statistics tables: `=INSERT(statistics)`

Type `=INSERT(statistics)` on a row. A question appears:

![First question](manual-assets/stats-wizard-question.png)

- **Space** answers the focused question (or skips it if it is empty).
- Questions: **First?**, **Final?**, **Range?** (`min,max`) and **Interval?**.
- Skipping First asks Range instead.
- Skipping Interval chooses a nice interval automatically.
- Skipping everything builds a default table with the note `(defaults: 0-10, h=1)`.

After the last question the table is inserted into the note:

![Statistics table widget](manual-assets/stats-table.png)

- Header: **Class**, `f_i`, `x_i`, `u_i = (x_i − A)/h`, `f_i u_i`, `f_i x_i`.
- Type a frequency in the text box of a row; `x_i`, `u_i`, `f_i u_i`, `f_i x_i` and the **Total** row update live.
- **Enter** moves to the next frequency box.
- The **×** button removes the table.
- The table is numbered (**Table 1**, **Table 2**, …) and each row is referenced as **T1**, **T2**, … in the gutter - never the same as a note line number.
- Invalid frequencies turn red and their computed cells show `–`.

### The output panel

![Output tabs](manual-assets/output-tabs.png)

The bottom panel has these tabs:
- **LaTeX** - the source of every row. Click a row number to jump the caret to that line, hover a row to **Copy** its LaTeX, or use **Copy all** for the whole note.
- **Graph** - graph output.
- **Auto Solve** - the REPL (see below).
- **Variables** - every active definition, with where it is used.
- **Console** - the audit log of errors, warnings and events for this note.
- **Functions** - note-defined functions. Click a line to jump to its graph expression; invalid lines show a **WARN** badge explaining why.

Press **`Control + J`** to show or hide the panel. Close it with the **>_** console button in the left rail (on touch screens there is also an **×** in the tab bar).

#### Auto Solve REPL

The **Auto Solve** tab is a mini calculator pinned to the bottom of the panel. The math input sits at the top, results stack at the bottom with the newest at the very bottom, and the **deg/rad** switch is on the right of the header.

**How to use:**
1. Click the math input at the top (it starts with `>`).
2. Type an expression in LaTeX — use `Control + Space` for symbols like `√` — and press **Enter**.

**Examples:** `2+3` gives `5`; then `ans*4` gives `20`; `sqrt(2)` gives the exact `√2` plus an `≈ 1.414…` line. `ans` and `_` mean the last result; `ans1`, `ans2` are earlier ones. Use the **deg/rad** toggle for trig angles.

**Commands:** type the word as math letters — `vars` lists your variables, `clear vars` clears them from the note, `copy` / `copy plain` copy the last result, `deg` / `rad` set the angle unit, `history` lists what you typed, `help` shows the list. Anything else is treated as math, and an unknown word shows `Unknown command — try: vars, copy, deg, rad, help`.

**Insert:** hover a result and click **Insert** to put it on the caret line in your note (undo with the usual undo), or **Copy** for its LaTeX. Insert is smart about `=`: if your note line already ends with `2+2=`, inserting `4` gives `2+2=4`, never `2+2==4`; equation results behave the same way (`x+1=` + `x=-1` → `x+1=-1`). **↑/↓** recall what you typed before, even after reloading. Press **Esc** in the input to jump back to your note. Errors appear as red lines and never change your note.

#### Console audit log

Every line shows the time (`HH:MM:SS`, or relative like `2m ago` with the **Relative time** toggle — hover for the other form), a level badge (**INFO**, **WARN**, **ERROR**) and the message. Entries with `→ input` / `← output` and an action chip come from Auto Solve and the REPL.

Click an entry that names a line to jump the caret there. Use the search box to filter live, the **All / Info / Warnings / Errors** buttons (with counts) to filter by level, **Copy log** or **Export** to save the log as text, and **Clear** to empty this note's log (it asks first).

**Examples:** a failed `==` adds a clickable `ERROR` entry; an unused variable adds a `WARN` entry saying `Variable y is defined but never used`.

#### Variables board

Each row shows its value, its source line, and **used by N lines** — or an `unused` tag when nothing below it uses it. Click a variable name to highlight every line that depends on it in the note (click again or press **Esc** to clear); the detail line under it lists those lines and each one jumps the caret there. Editing a value here updates the note and logs the old → new change in the Console.

---

## 4. Grapher

Open the Grapher with the **chart** button in the left rail. It creates a Graph tab inside the note.

### The graph workspace

![Graph canvas](manual-assets/graph-canvas.png)

- The graph paper fills the upper area (on phones the graph stays on top and the input moves to the bottom).
- **+ / −** zoom; drag the paper to pan.
- Touch: drag with one finger, pinch/drag to move around.

### Expression rows

![Graph expression panel](manual-assets/graph-expression-panel.png)

Each row has:
- A **line number** in the gutter.
- A **type icon** showing what the row is: Function, Inequality, Points, Invalid or Empty.
- An editable math input.
- **×** to remove the row.

Use **+** in the panel header to add a row, and drag rows by their header to reorder.

### What you can graph
- Explicit functions: `y = x^2`, `\sin(x)`
- `x` as a function of `y`: `x = y^2 - 3`
- Implicit relations: `x^2 + y^2 = 25`
- Inequalities with shading: `y > x^2`, `x \le y^2`
- Data points: `(0,1); (1,2); (2,4)`
- Arbitrary letters: `a = 2b + 1` plots with `b` as the axis; `v = u + at` plots `v` against `t` and creates sliders for `u` and `a`.
- `y = \sin^3(t)` plots with `t` as the x axis (a lone non-x letter becomes the axis).

### Parameter sliders

![Parameter sliders](manual-assets/graph-slider-list.png)

Extra letters become sliders. Each slider has:
- A range slider,
- A number box for its value,
- A step box for the increment.

Move a slider and the curve updates immediately. Drag a row to reorder, and use the type icon to see what the row is.

### Quick Graph from a note
- Graphable note rows show an accent line number in the gutter.
- Click it to open a floating graph of that row.
- Right-click (or long-press) several line numbers to select them, then click one to graph them together.
- While it is open: **=** zooms in, **−** zooms out (centered on the origin), **Space** or **Esc** closes it.

---

## 5. Auto-Draw

> **Temporarily hidden in this beta.** The Auto-Draw button is removed from the left rail for now; the feature will return in a later update. Everything below describes it when it is available.

Open Auto-Draw with the **sparkles** button in the left rail.

![Auto Draw chooser](manual-assets/autodraw-chooser.png)

1. Pick a category: **Triangle**, **Quadrilateral**, **Circle** or **Polygon**.
2. Read the preview and description.
3. Press **Choose**.
4. In the workspace, place and edit the shape, set its measurements, and insert it into the note.

The shape is added to the note as a diagram widget that can be edited later.

---

## 6. Manual Drawing

Use the drawings tools (pencil button in the Drawings panel) to sketch diagrams:

- Tools: select, pan, line, shapes, angle, text, fill, freehand, ink eraser, object eraser.
- Enter exact lengths and angles in the tool options.
- Snap, labels and angle marks help you build accurate diagrams.
- **Insert** puts the drawing into the note as a widget.

---

## 7. Number Line

Open it from the note tools menu (**Insert Number Line**).

- Type an inequality such as `x > 10`, `x \le 3` or `2 \le x < 5`.
- Choose the range and step if needed.
- **Insert** adds the number line to the note.

---

## 8. Statistics

The Statistics tool is the full statistics workspace (activity rail or panel):

- Choose **table** or **values** input.
- For grouped data: enter start, end and interval, then **Generate** classes.
- Fill frequencies; the table computes midpoint, cumulative frequency, step deviation, `f·d` and `f·x`, plus the Total and mean.
- Draw charts: bar, pie, histogram, polygon, ogive and curve.

The in-note statistics table (`=INSERT(statistics)`) covers the common grouped-frequency workflow without leaving the note.

---

## 9. Settings

Open Settings with the **gear** button in the left rail.

![Settings sidebar](manual-assets/settings-sidebar.png)

On phones the window fills the screen and the categories scroll horizontally; on desktop the categories are a sidebar.

### Categories
- **General & Math** - view mode (Simple/Advanced) and the keyboard shortcut reference.

  ![General settings](manual-assets/settings-content.png)
- **Auto Solve** - enable/disable, Enter behavior, all answers, variable-definition mode, answer format, preset, expansion, exact trig, decimal places.
- **Appearance** - color mode (AMOLED/Dark/Light) and primary color.
- **Folders & Notes** - rename or delete folders and notes.
- **Extras** - extra toggles.
- **Advanced** - destructive actions: open Trash, clear all notes, clear all app data, revert settings.
- **About** - the Catalλst mark, credits, the active engine (**Radon Engine**) and its details, plus **Terms & Conditions · Legal**.

### Navigation
- The title at the top shows the current page.
- **‹ / ›** go back and forward through the pages you visited.
- Close with **×**, **Esc**, or by clicking outside the window.

---

## 10. Files, export and import

- Notes save automatically.
- `Command/Ctrl + S` saves immediately.
- `Command/Ctrl + Shift + S` exports the note as TeX.
- `Command/Ctrl + Shift + O` imports a TeX or text file.
- **Clear all notes / Clear all app data** in Settings → Advanced remove everything from this browser (with confirmation).

---

## 11. Troubleshooting

- **Nothing graphs**: the row may be a definition or contain undefined letters. In the Main Graph, extra letters become sliders.
- **Auto Solve shows no action**: the line may be ambiguous or unsupported; the message under the line explains why.
- **A saved note looks empty after reopening**: reload once; the app retries the MathLive restore.
- **Changes do not appear**: hard-reload the page (scripts are cached).

---

## Changelog of documented features

- Statistics table wizard and table widget (`=INSERT(statistics)`).
- Exact inequality solving in Auto Solve.
- Arbitrary-letter graphing (axis + parameter sliders).
- Radon Engine naming, About page and legal page.
- Settings window redesign with page-title header and working back/forward.
- In-note statistics table line references (`T1`, `T2`, …) in the gutter.
- Bottom panel revamp: Auto Solve REPL (`ans`, `vars`, `copy`, `deg`/`rad`), Console audit log with search/filters/export, Variables used-by inspector, clickable LaTeX rows, `Control + J` panel toggle, `Control + Shift + C` copy-last-result, and a typo-tolerant command palette that only opens from math inputs.
