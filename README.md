# Catalλst

![Catalyst banner](docs/manual-assets/banner.png)

A keyboard-first math workbench for students. Write math like a notepad, get exact and verified answers, graph everything, and keep it all in your browser.

**Live site:** https://loopotie.github.io/catalyst/

> **Beta** - features are still changing; expect rough edges and file an issue if something breaks.

## Highlights

- **Math notepad** - every line is MathLive math, with mixed equations, text and commands.
- **Auto Solve** - `==` opens verified actions: arithmetic, simplification, exact trigonometry, equation solving, polynomial factors/roots, derivatives, integrals, limits, finite sums and **exact inequalities** as interval unions.
- **Functions and variables** - `f(x) = x^2 + 3x`, `Let` blocks, `=LET`, `=RESET`, protected function parameters.
- **Statistics tables** - `=INSERT(statistics)` walks you through a grouped-frequency table with live `x_i`, `u_i`, `f_i u_i`, `f_i x_i` and totals.
- **Grapher** - explicit `y = f(x)`, `x = g(y)`, implicit curves, inequalities with shading, data points, parameter sliders and arbitrary letters (`a = 2b + 1`, `v = u + at`).
- **Quick Graph** - graph any note line from its line number; `=`/`-` zoom, `Space`/`Esc` close.
- **Auto-Draw and drawing tools** - geometric shapes and freehand diagrams inserted as widgets (Auto-Draw is temporarily hidden in this beta).
- **Number line**, **statistics workspace**, **settings**, **import/export** (TeX).
- **Touch-first layout** - MathLive keyboard on touch devices, graph on top and input at the bottom on phones, full-screen settings, one note card per row.

## Run it

The app is plain HTML/CSS/JS - no build step is required.

```bash
# serve the app folder
python3 -m http.server 8000
# then open http://127.0.0.1:8000/app/index.html
```

or with the dev server:

```bash
npm install
npm run dev
```

## Tests

```bash
npm test              # unit tests
npm run test:autosolve:e2e   # Playwright end-to-end (needs a browser)
```

## Project layout

```
app/        the website (index.html, styles, src, vendor, assets)
docs/       manuals and design notes (MANUAL.md is the user manual)
tests/      unit and end-to-end tests
skills/     OpenCode skills used while developing
tools/      optional build tooling
```

## Contributors

- **Shauoji** ([@loopotie](https://github.com/loopotie)) - creator, design and development
- **OpenCode** - AI coding agent that pairs on development

## License

MIT - see [LICENSE](LICENSE).

## Notes

- Your notes, folders, settings and variables are stored **locally in your browser**.
- Third-party credits are in `docs/THIRD_PARTY_NOTICES.md` and inside the app's About page.
- The active Auto Solve engine is the **Radon Engine**, built on the CortexJS Compute Engine.

---

## A note from the developer

Hi, I'm Shauoji, a 16-year-old student. I ran into a problem one day while doing my physics homework: I couldn't find a good mathematics notepad. I realised that most tools for math notes are mostly graphers, have a very old and ugly UI, or don't have the tools I need. That's why I created Catalyst, with the help of OpenCode. Yes, it's vibe coded, but it solves most of my problems and I'm happy with it.

Catalyst is for people looking for a math notepad that doesn't require LaTeX - something that works mostly like a basic paper notepad, but for a keyboard. My favourite feature is Auto Solve, which solves your math line by line, easily.

It's only me and OpenCode working on it. I hope one day it helps other students too 😭 - and if hardcore coders would like to help, I'd be very happy.

**Contact me:** shauoji@gmail.com
