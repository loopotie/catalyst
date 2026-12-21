MATH NOTEPAD
============

This is a static website bundle for GitHub Pages. Open index.html from the published site. Keep the vendor folder beside it: MathLive and Compute Engine load from local files, so the editor does not depend on a CDN to start.

LAYOUT AND NOTES
----------------
- The Math Notepad title at the top of the left sidebar opens Home. The sidebar contains notes and folders, note/folder search, and a three-dot menu for import, TeX export, and Settings. Notes are listed oldest first, so new notes appear below earlier notes. Drag notes into folders; folders can contain subfolders.
- Rename or delete folders, and rename/open/delete notes, from Settings > Folders. Deleting a folder moves its notes and subfolders into its parent. Deleting a note asks for confirmation.
- The right sidebar contains Drawings, Graphs, and AI. It can be collapsed with the arrow or resized from its left edge on desktop. Pinned drawings and graphs scroll inside their own tool tab.
- Titles and notes auto-save in this browser. Local storage is tied to this browser profile and website address; it does not sync to another device.
- The first-open page has Math, Draw, and Graph shortcuts. Settings > Look changes the page between light, dark, and AMOLED and between plain or lined styles.

MATH, DIAGRAMS, AND GRAPHS
-------------------------
- Type directly into the MathLive editor. Enter creates the next row; the Up/Down arrows navigate MathLive's multiline field. Tall fractions, roots, and large operators increase notebook line spacing to keep the ruled page aligned. Normal writing mode remains available with Control+/ on Mac.
- Focus mode hides both sidebars. The note's three-dot menu keeps Draw, Graph, Question, Undo, Redo, and Exit focus mode available. The sidebar title returns to Home.
- Command+S saves a snapshot immediately; auto-save stays on. Command+Shift+S exports TeX, and Command+Shift+O imports a TeX or text file.
- Add a Question from the note menu. It appears as a plain editable text box at the top of the note and has an × control to remove it.
- Auto Solve uses the isolated `math-engine.js` module. Put `==` below or after an expression to open a menu of verified actions; choose one to insert its result. `.==` still inserts the configured decimal result directly. `=MIDT` requests verified quadratic factors, `=POLYN` requests polynomial roots through degree four, `=FUNC` evaluates a recognized function call, and `=SOLVE` solves an equation when one variable is clear. POLYN verifies roots by substitution and uses a rational-root fallback for rational-coefficient cubics and quartics; some exact irrational cubics and quartics remain unsupported. `=POLYN` can use a previous Auto Solve factor result as its source. These commands can be on the next row or appended to the expression. `=VCT`, `=AVG`, `=MODE`, and `=CNV(unit)` are recognized but unavailable until their calculation modules exist; invalid or unknown commands stay in the note and show an error. Function definitions can appear anywhere in the note; put a function call on the row directly above its trigger.
- Settings > Auto Solve stores Arithmetic, General, Advanced, and Custom presets in this browser. Custom exposes expansion, exact-trig, decimal-mode, and decimal-place options; `.==` requests decimals whether or not the decimal-mode option is enabled.
- The diagram editor has manual Line and Rectangle tools plus Auto Draw. Auto Draw uses shape-specific measurements. Its Add to note action is at the top. Diagram facts are grouped into Lines, Angles, and Other details in two columns. Values show separately from labels. “Apply values to shape” attempts to rebuild an Auto Draw shape and reports inconsistent or insufficient data in red; turn it off to keep custom values such as AC = 9 without changing the drawing. Add value creates a custom labeled fact. The drawing editor has Undo and Redo.
- A placed diagram can be edited again from its Edit action, or triple-click an Auto Draw shape inside the editor to reopen its measurement fields. Manual lines do not get invented measurements.
- Graph has its own editor menu. Enter functions as y = x^2 or f(x) = sin(x), set axis ranges, and add point sets as x,y pairs separated by semicolons (for example, 0,1; 1,2). Add to note is at the top of the menu. The placed graph shows only its plot and can be edited with Graph settings.

AI ASSISTANT
------------
AI is optional. Each person needs an OpenAI API key and an HTTPS Worker URL they control. Configure both in Settings > Extras. The key is stored in this browser and sent to that Worker only for AI requests. API use is billed by OpenAI.

The assistant receives the current math, question, diagram facts, and graph functions/data. It supports chat, proofread feedback, and proposed math edits. Proofread is educational guidance, not a formal proof. Review proposed changes before applying unless the setting is changed to automatic.

To deploy a personal Cloudflare Worker:
1. In workers/wrangler.ai.toml, set ALLOWED_ORIGIN to the exact website origin, including scheme and host but no repository path.
2. Install Wrangler and sign in to Cloudflare.
3. From the workers folder, run `npx wrangler deploy --config wrangler.ai.toml`.
4. Paste the resulting HTTPS Worker URL and your API key into Settings > Extras.

Do not publish a private API key in the repository. A GitHub Pages site cannot keep a shared key secret in its public JavaScript.

PROJECT FILES
-------------
- index.html: app structure, styles, MathLive interaction, notes, drawings, graphs, AI chat, and settings.
- math-engine.js: isolated deterministic Compute Engine module. The legacy `evaluate()` API powers current triggers; `analyze()` lists verified supported actions and `compute()` runs only a listed stable action ID. Current verified coverage includes exact/decimal arithmetic, symbolic simplification, supported equations, function substitution, verified quadratic factoring, and polynomial roots through degree four. `AUTO_SOLVE_ARCHITECTURE.md` records integration points, limits, and the staged curriculum plan.
- mathlive-adapter.js: isolated MathLive value/line reading, trigger parsing, normalization, output formatting, and guarded result insertion. It does not calculate or persist notes.
- tests/math-engine.test.cjs and tests/mathlive-adapter.test.cjs: engine/trigger and adapter regression tests. Run with `node --test tests/math-engine.test.cjs tests/mathlive-adapter.test.cjs` from this folder.
- vendor/mathlive/ and vendor/compute-engine/: local editor and graph dependencies with their licenses.
- workers/ai-proxy.js and workers/wrangler.ai.toml: optional personal OpenAI Worker source and deployment template.
- workers/wolfram-proxy.js and workers/wrangler.toml: legacy Wolfram Worker files; the current page does not call Wolfram.
