/* Graph-line classifier for "Insert graph from current line".
   Graph-only: it never uses Auto Solve (no analyze/compute/triggers).
   It reads the original MathLive LaTeX of one line, classifies it, and
   returns plot-ready functions/data using the existing graph preparation
   in math-engine.js (prepareGraphFunction) without rearranging equations
   into different ones: anything prepare would rearrange is plotted as the
   original implicit relation instead. No DOM access here except the small
   currentLine() helper, which takes the field + adapter explicitly. */
(function (root) {
  'use strict';

  const INEQUALITY_TOKENS = [
    ['\\geq', '>='], ['\\leq', '<='], ['\\ge', '>='], ['\\le', '<='],
    ['\\neq', '!='], ['\\ne', '!='], ['>=', '>='], ['<=', '<='], ['>', '>'], ['<', '<']
  ];
  const KNOWN_FUNCTIONS = new Set(['sin', 'cos', 'tan', 'arcsin', 'arccos', 'arctan', 'ln', 'log', 'exp', 'sqrt', 'abs', 'sinh', 'cosh', 'tanh']);

  function stripMarkers(source, options = {}) {
    const text = String(source || '');
    if (typeof options.stripMarkers === 'function') {
      try { return options.stripMarkers(text); } catch (_) { /* fall through */ }
    }
    return text
      .replace(/\\htmlId\{autosolve-answer\}\{/g, '')
      .replace(/\{\s*$/, '');
  }

  function clean(source) {
    return String(source || '').replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').trim();
  }

  function findRelation(source) {
    let best = null;
    for (const [token, op] of INEQUALITY_TOKENS) {
      const index = source.indexOf(token);
      if (index !== -1 && (!best || index < best.index)) best = { index, token, op, kind: 'inequality' };
    }
    const eq = source.indexOf('=');
    if (eq !== -1 && (!best || eq < best.index)) best = { index: eq, token: '=', op: '=', kind: 'equality' };
    return best;
  }

  function readBalanced(source, openIndex) {
    // openIndex points at '(' or '\left(' already consumed by caller variants.
    let depth = 0;
    for (let i = openIndex; i < source.length; i++) {
      if (source[i] === '\\') { i++; continue; }
      if (source[i] === '(' || source[i] === '{') depth++;
      else if (source[i] === ')' || source[i] === '}') { if (--depth === 0) return i; }
    }
    return -1;
  }

  /* Wrap trig arguments for degree plotting: sin(Z) -> sin(Z·π/180).
     Inverse trig (arcsin…) is left alone: its argument is a ratio. */
  function wrapTrigDegrees(source) {
    let out = '', i = 0;
    const text = String(source || '');
    while (i < text.length) {
      const match = text.slice(i).match(/^\\(sin|cos|tan|sec|csc|cot)(?![A-Za-z])/);
      if (!match) { out += text[i++]; continue; }
      let j = i + match[0].length;
      let power = '';
      const powerMatch = text.slice(j).match(/^\s*\^\s*(\{[^{}]*\}|\d+)/);
      if (powerMatch) { power = powerMatch[0].replace(/\s+/g, ''); j += powerMatch[0].length; }
      while (/\s/.test(text[j] || '')) j++;
      let arg = null, argEnd = -1;
      if (text.startsWith('\\left(', j)) {
        const close = readBalanced(text, j + 6);
        if (close !== -1) { arg = text.slice(j + 6, close); argEnd = close + 1; }
      } else if (text[j] === '(') {
        const close = readBalanced(text, j);
        if (close !== -1) { arg = text.slice(j + 1, close); argEnd = close + 1; }
      } else {
        const token = text.slice(j).match(/^(\\[A-Za-z]+|\d+(?:\.\d+)?|[A-Za-z])/);
        if (token) { arg = token[0]; argEnd = j + token[0].length; }
      }
      if (arg === null) { out += text.slice(i, j); i = j; continue; }
      out += `\\${match[1]}${power}(${arg}\\cdot\\frac{\\pi}{180})`;
      i = argEnd;
    }
    return out;
  }

  /* Inline note-defined single-letter functions: f(arg) using
     functions = { f: { variable, bodyLatex } } (adapter.readFunctionContext). */
  function substituteFunctions(source, functions) {
    let text = String(source || '');
    if (!functions) return text;
    for (const [name, def] of Object.entries(functions)) {
      if (!def?.bodyLatex || !def?.variable) continue;
      let result = '', i = 0;
      while (i < text.length) {
        const isCallStart = text[i] === name && !/[A-Za-z\\]/.test(text[i - 1] || '')
          && (text[i + 1] === '(' || text.startsWith('\\left(', i + 1));
        if (!isCallStart) { result += text[i++]; continue; }
        const open = text[i + 1] === '(' ? i + 1 : i + 6;
        const close = readBalanced(text, open);
        if (close === -1) { result += text[i++]; continue; }
        const arg = text.slice(open + 1, close);
        const body = def.bodyLatex.replace(new RegExp(`(?<![A-Za-z\\\\])${def.variable}(?![A-Za-z])`, 'g'), `(${arg})`);
        result += `(${body})`;
        i = close + 1;
        if (text.startsWith('\\right)', i)) i += 7;
      }
      text = result;
    }
    return text;
  }

  function unknownCalls(source, functions) {
    const unknown = new Set();
    const cleaned = clean(source);
    for (const m of cleaned.matchAll(/\\([A-Za-z]+)\s*(?:\^|\()/g)) {
      if (!KNOWN_FUNCTIONS.has(m[1])) unknown.add(m[1]);
    }
    for (const m of cleaned.matchAll(/(?<![A-Za-z\\])([a-z])\\left\(|(?<![A-Za-z\\])([a-z])\(/g)) {
      const name = m[1] || m[2];
      if (name && name !== 'x' && name !== 'y' && !functions?.[name]) unknown.add(name);
    }
    return [...unknown];
  }

  function standaloneXY(text) {
    const stripped = String(text || '')
      .replace(/\\(sin|cos|tan|arcsin|arccos|arctan|ln|log|sqrt|exp|abs|pi|infty)\b/g, '')
      .replace(/\\[A-Za-z]+/g, '');
    return /(?<![A-Za-z])[xy](?![A-Za-z])/.test(stripped);
  }

  /* Ordered standalone letters in one row, ignoring command names and the
     contents of text groups. Greek theta counts as the ordinary variable x. */
  function standaloneLetters(text) {
    const cleaned = clean(String(text || '').replace(/\\theta(?![A-Za-z])/g, 'x'))
      .replace(/\\(?:text|mathrm|mathit|mathbf|mathsf|mathtt|operatorname)\s*\{[^{}]*\}/g, ' ')
      .replace(/\\[A-Za-z]+/g, ' ');
    return [...cleaned.matchAll(/[A-Za-z]/g)].map(match => match[0]);
  }

  /* Most frequent letter; ties go to the rightmost occurrence. This makes
     t the independent variable in v = u + at and b in a = 2b + 1. */
  function primaryLetter(letters) {
    const stats = new Map();
    (letters || []).forEach((letter, index) => {
      const entry = stats.get(letter) || { count: 0, last: -1 };
      entry.count += 1; entry.last = index; stats.set(letter, entry);
    });
    return [...stats.entries()].sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last)[0]?.[0] || null;
  }

  /* Pick the letter that behaves like the independent variable: used inside a
     function call, raised to a power, multiplied by another letter, frequent,
     lowercase. Ties go to the rightmost occurrence. This one rule replaces
     per-equation special cases. */
  function chooseAxisLetter(text, candidates) {
    const list = [...new Set((candidates || []).filter(letter => /^[A-Za-z]$/.test(letter)))];
    if (!list.length) return null;
    const source = clean(String(text || ''));
    const scores = new Map(list.map(letter => [letter, 0]));
    const add = (letter, amount) => scores.set(letter, scores.get(letter) + amount);
    for (const group of source.matchAll(/\(([^()]*)\)/g)) {
      for (const letter of list) {
        if (new RegExp(`(?<![A-Za-z])${letter}(?![A-Za-z])`).test(group[1])) add(letter, 3);
      }
    }
    for (const letter of list) {
      const count = (source.match(new RegExp(`(?<![A-Za-z\\\\])${letter}(?![A-Za-z])`, 'g')) || []).length;
      add(letter, count);
      if (new RegExp(`(?<![A-Za-z\\\\])${letter}\\s*\\^`).test(source)) add(letter, 2);
      if (new RegExp(`[A-Za-z]\\s*${letter}|${letter}\\s*[A-Za-z]`).test(source)) add(letter, 1);
      if (letter === letter.toLowerCase()) add(letter, 0.5);
    }
    return list.sort((a, b) => scores.get(b) - scores.get(a) || source.lastIndexOf(b) - source.lastIndexOf(a))[0];
  }

  /* Single-letter names used as functions (f in f(x)); they are not
     variables and must never become parameter sliders. */
  function callNameLetters(text) {
    const source = clean(String(text || ''));
    const names = new Set();
    let index = 0;
    while (index < source.length) {
      if (source[index] === '\\') {
        const token = source.slice(index).match(/^\\[A-Za-z]+|^\\./)?.[0] || '\\';
        index += token.length;
        continue;
      }
      if (/[A-Za-z]/.test(source[index])) {
        let next = index + 1;
        while (/\s/.test(source[next] || '')) next++;
        if (source[next] === '(') names.add(source[index]);
      }
      index++;
    }
    return names;
  }

  /* Variable roles for graph parameter sliders. `subject` is the isolated
     single letter (mapped to y), `independent` is the variable plotted on the
     x axis, and `parameters` are the remaining letters shown as sliders. */
  function variableRoles(raw) {
    const text = clean(String(raw || '').replace(/\\theta(?![A-Za-z])/g, 'x'));
    const relation = findRelation(text);
    const lhs = relation ? text.slice(0, relation.index).trim() : '';
    const rhs = relation ? text.slice(relation.index + relation.token.length).trim() : text;
    const calls = callNameLetters(text);
    const lhsLetters = standaloneLetters(lhs).filter(letter => !calls.has(letter));
    const rhsLetters = standaloneLetters(rhs).filter(letter => !calls.has(letter));
    const letters = [...new Set([...lhsLetters, ...rhsLetters])];
    const hasX = letters.some(letter => letter.toLowerCase() === 'x');
    const hasY = letters.some(letter => letter.toLowerCase() === 'y');
    const subject = relation
      ? (/^[A-Za-z]$/.test(lhs) ? lhs : /^[A-Za-z]$/.test(rhs) ? rhs : null)
      : null;
    const body = subject && subject === rhs ? lhs : rhs;
    const bodyLetters = standaloneLetters(body).filter(letter => letter !== subject && !calls.has(letter));
    let independent = null, parameters = [], mode = 'implicit';
    if (!relation) {
      if (hasX || hasY) {
        independent = hasX ? 'x' : null;
        mode = hasY && !hasX ? 'y-only' : 'explicit';
        parameters = letters.filter(letter => !['x', 'y', 'e'].includes(letter.toLowerCase()));
      } else {
        const distinct = [...new Set(letters)];
        independent = distinct.length === 1 ? distinct[0] : null;
        mode = independent ? 'explicit' : 'implicit';
      }
    } else if (hasX || hasY) {
      const axisCandidates = rhsLetters.filter(letter => !['x', 'y', 'e'].includes(letter.toLowerCase()));
      if (subject && subject.toLowerCase() === 'x' && rhsLetters.includes('y') && !rhsLetters.includes('x')) {
        mode = 'explicit-x'; independent = 'y';
      } else if (subject && subject.toLowerCase() === 'x' && !rhsLetters.includes('y')) {
        mode = 'vertical'; independent = 'x';
      } else if (subject && subject.toLowerCase() === 'y' && !rhsLetters.some(letter => letter.toLowerCase() === 'x')) {
        // y = f(t): with no x, the remaining letter is the independent axis,
        // exactly like Desmos treats a lone non-x variable.
        independent = chooseAxisLetter(rhs, axisCandidates) || 'x';
        mode = axisCandidates.length ? 'explicit' : 'horizontal';
      } else if (subject) {
        mode = 'explicit'; independent = 'x';
      } else {
        mode = 'implicit';
      }
      parameters = letters.filter(letter => !['x', 'y', 'e'].includes(letter.toLowerCase()) && letter !== subject && letter !== independent);
    } else if (subject) {
      independent = chooseAxisLetter(body, bodyLetters);
      parameters = bodyLetters.filter(letter => letter !== independent);
      mode = independent ? 'explicit' : 'horizontal';
    } else {
      independent = primaryLetter(letters);
      parameters = letters.filter(letter => letter !== independent);
      mode = independent ? 'explicit' : 'implicit';
    }
    return { relation: relation?.kind || null, subject, independent, parameters, letters, hasX, hasY, mode };
  }

  function parsePoints(source) {
    const text = clean(source);
    if (!text || !/^-?[\d.]/.test(text) && !text.startsWith('(')) return null;
    if (!/^[-0-9.,;()\s/]+$/.test(text)) return null;
    const matches = [...text.matchAll(/\(?\s*(-?\d+(?:\.\d+)?(?:\s*\/\s*-?\d+(?:\.\d+)?)?)\s*,\s*(-?\d+(?:\.\d+)?(?:\s*\/\s*-?\d+(?:\.\d+)?)?)\s*\)?/g)];
    const pairs = matches.map(m => m.slice(1).map(v => {
      const parts = v.split('/').map(Number);
      return parts.length === 2 ? parts[0] / parts[1] : parts[0];
    }));
    if (!pairs.length || pairs.some(p => !p.every(Number.isFinite))) return null;
    // Every token in the source must belong to a pair (no stray numbers).
    let remainder = text;
    for (const match of matches) remainder = remainder.replace(match[0], ' ');
    const allParenthesized = matches.every(match => /^\s*\(.*\)\s*$/.test(match[0]));
    if (!/^[\s;]*$/.test(remainder) && !(allParenthesized && /^[\s,;]*$/.test(remainder))) return null;
    return pairs;
  }

  function isTrig(text) { return /\\(sin|cos|tan)\b/.test(text) || /\b(sin|cos|tan)\s*\(/.test(text); }

  function failure(error) { return { status: 'unsupported', error }; }

  /* classify(rawLatex, { prepare, normalize, angleUnit, functions, stripMarkers })
     prepare/normalize come from MathNoteMathEngine (graph preparation only). */
  function classify(raw, options = {}) {
    const prepare = options.prepare;
    const normalize = typeof options.normalize === 'function' ? options.normalize : (s => s);
    const angleUnit = options.angleUnit === 'degrees' ? 'degrees' : 'radians';
    const functions = options.functions || {};
    const source = stripMarkers(raw, options).trim();
    if (!source) return failure('This line is blank. Put the cursor on an equation line first.');

    // Coordinate points / data set: (0,1); (1,2) or 0,1; 1,2
    const points = parsePoints(source);
    if (points) {
      return { status: 'ok', kind: 'points', angleUnit, functions: [], dataSets: [{ label: 'Points', points, color: '#ffd479' }] };
    }

    const relation = findRelation(clean(source));
    const maybeDegrees = text => angleUnit === 'degrees' ? wrapTrigDegrees(text) : text;

    const explicitFromBody = (body, kindHint) => {
      const substituted = substituteFunctions(body, functions);
      const unknown = unknownCalls(substituted, functions);
      if (unknown.length) return failure(`Function ${unknown[0]} is not defined on an earlier line of this note.`);
      const preparedBody = maybeDegrees(substituted);
      const prepared = prepare ? prepare(preparedBody) : null;
      if (prepared?.status !== 'ok') return prepared ? failure(prepared.error || 'This expression cannot be graphed as y = f(x).') : failure('The graph engine is still loading.');
      if (prepared.mode !== 'explicit') return failure('This expression cannot be graphed directly as y = f(x).');
      return {
        status: 'ok',
        kind: isTrig(substituted) ? 'trigonometric' : (kindHint || 'function'),
        angleUnit,
        functions: [{ expression: prepared.expressionLatex, mode: 'explicit', sourceLatex: source }],
        dataSets: []
      };
    };

    const relationFromParts = (lhs, rhs, kind, inequalityOp) => {
      const left = maybeDegrees(substituteFunctions(lhs, functions));
      const right = maybeDegrees(substituteFunctions(rhs, functions));
      if (unknownCalls(`${left} ${right}`, functions).length) return failure('This relation uses a function that is not defined on an earlier line of this note.');
      let expression = null, mode = 'implicit', resolvedKind = kind;
      if (prepare) {
        const prepared = prepare(`${left}=${right}`);
        if (prepared?.status !== 'ok') return failure(prepared.error || 'This relation cannot be graphed.');
        // Direct x = g(y), y = f(x) or subject = body mappings keep their
        // explicit mode. A rearranged equation stays implicit so the graph
        // shows the relation the user actually wrote.
        if (['explicit', 'explicit-x'].includes(prepared.mode) && !/^rearranged/.test(prepared.classification || '')) {
          mode = prepared.mode;
          expression = prepared.expressionLatex;
          if (kind !== 'inequality') resolvedKind = 'function';
        } else if (prepared.mode === 'implicit') expression = prepared.expressionLatex;
        else expression = normalize(`(${left})-(${right})`);
      } else expression = normalize(`(${left})-(${right})`);
      if (!expression) return failure('This relation cannot be graphed.');
      const fn = { expression, mode, sourceLatex: source };
      if (inequalityOp) fn.inequality = { operator: inequalityOp };
      return { status: 'ok', kind: resolvedKind, angleUnit, functions: [fn], dataSets: [] };
    };

    if (relation?.kind === 'inequality') {
      if (relation.op === '!=') return failure('Disequations (≠) cannot be shaded as a single graph region.');
      const cleaned = clean(source);
      const lhs = cleaned.slice(0, relation.index).trim();
      const rhs = cleaned.slice(relation.index + relation.token.length).trim();
      if (!lhs || !rhs) return failure('Complete both sides of the inequality first.');
      if (/^y$/i.test(lhs)) {
        const result = explicitFromBody(rhs, 'inequality');
        if (result.status !== 'ok') return result;
        result.kind = 'inequality';
        result.functions[0].inequality = { operator: relation.op };
        // Constants (y > 3) are valid explicit inequalities too.
        return result;
      }
      if (!standaloneXY(rhs) && !standaloneXY(lhs) && !variableRoles(cleaned).subject) return failure('This inequality does not involve x or y.');
      const result = relationFromParts(lhs, rhs, 'inequality', relation.op);
      if (result.status === 'ok') result.kind = 'inequality';
      return result;
    }

    if (relation?.kind === 'equality') {
      const cleaned = clean(source);
      const lhs = cleaned.slice(0, relation.index).trim();
      const rhs = cleaned.slice(relation.index + 1).trim();
      if (!lhs || !rhs) return failure('Complete both sides of the equation first.');

      // f(x) = body  (function definition graph)
      const fnDef = lhs.match(/^([A-Za-z])\s*\(\s*([A-Za-z])\s*\)$/);
      if (fnDef) {
        if (fnDef[2] !== 'x') return failure('Only functions of x can be graphed here; this defines a function of another variable.');
        return explicitFromBody(rhs, 'function');
      }
      // y = body
      if (/^y$/i.test(lhs)) {
        // Only a truly constant body is a horizontal line. y = f(t) still goes
        // through the graph preparation, which maps t to the x axis.
        const bodyVariables = standaloneLetters(rhs).filter(letter => letter.toLowerCase() !== 'e');
        if (!standaloneXY(rhs) && !bodyVariables.length) {
          return { status: 'ok', kind: 'horizontal', angleUnit, functions: [{ expression: normalize(maybeDegrees(rhs)), mode: 'explicit', sourceLatex: source }], dataSets: [] };
        }
        // Other letters in the body (t in y = sin(t)) become the axis via the
        // full relation, leaving any remaining letters as parameters.
        if (!standaloneXY(rhs)) return relationFromParts(lhs, rhs, 'function');
        return explicitFromBody(rhs, 'function');
      }
      // x = constant -> vertical line via the implicit relation x - c = 0
      if (/^x$/i.test(lhs) && !standaloneXY(rhs)) {
        const result = relationFromParts(lhs, rhs, 'vertical');
        if (result.status === 'ok') result.kind = 'vertical';
        return result;
      }
      // General equality: plot the original relation implicitly unless
      // prepareGraphFunction can treat it as y = f(x) without rearranging.
      return relationFromParts(lhs, rhs, 'implicit');
    }

    // No relation: a bare expression such as x^2 or sin(x).
    const cleaned = clean(source);
    if (standaloneXY(cleaned) && /(?<![A-Za-z])y(?![A-Za-z])/.test(cleaned.replace(/\\[A-Za-z]+/g, '')) && !/(?<![A-Za-z])x(?![A-Za-z])/.test(cleaned.replace(/\\[A-Za-z]+/g, ''))) {
      return failure('This line only involves y. Write it as an equation such as y = … to graph it.');
    }
    if (/\\text\{|\\textbox/.test(source)) return failure('This line is text, not a graphable equation.');
    return explicitFromBody(cleaned, 'function');
  }

  /* Locate the row under the caret/selection anchor. Returns
     {status:'ok', rowIndex, latex, rows} or {status:'invalid', error}. */
  function currentLine(field, adapter) {
    if (!field || !adapter) return { status: 'invalid', error: 'The editor is still loading.' };
    if (field.mode && field.mode !== 'math') return { status: 'invalid', error: 'Switch back to math mode to graph a line.' };
    let doc;
    try { doc = adapter.readDocument(field); } catch (_) { doc = null; }
    if (!doc || doc.status !== 'ok') return { status: 'invalid', error: 'Put the cursor on an equation line first.' };
    const rowForOffset = offset => {
      const prefix = field.getValue(0, offset, 'latex');
      return Math.max(0, adapter.splitTopLevelRows(adapter.unwrapDisplayLines(prefix)).length - 1);
    };
    let anchor = Number.isInteger(field.position) ? field.position : 0;
    let focus = anchor;
    try {
      const selection = field.selection;
      if (selection && Number.isInteger(selection.anchor)) anchor = selection.anchor;
      if (selection && Number.isInteger(selection.focus)) focus = selection.focus;
    } catch (_) { /* use caret position */ }
    const startRow = rowForOffset(Math.min(anchor, focus));
    const endRow = rowForOffset(Math.max(anchor, focus));
    if (startRow !== endRow) return { status: 'invalid', error: 'Select a single line to graph it.' };
    const latex = doc.rows[startRow] || '';
    if (!latex.trim()) return { status: 'invalid', error: 'This line is blank. Put the cursor on an equation line first.' };
    return { status: 'ok', rowIndex: startRow, latex, rows: doc.rows };
  }

  /* Remove \text{...} prose groups (balanced) so surrounding words do not
     invalidate the math content of a mixed line. Returns the math text. */
  function extractMathRuns(raw) {
    const text = String(raw || '');
    let out = '', i = 0;
    while (i < text.length) {
      const match = text.slice(i).match(/^\\(?:text|textrm|textbf|textit|textnormal|mbox)\s*\{/);
      if (match) {
        const open = i + match[0].length - 1;
        const close = readBalanced(text, open);
        if (close === -1) break;
        i = close + 1;
        continue;
      }
      out += text[i++];
    }
    return out.trim();
  }

  /* Detection only: classify what a line could graph as, without creating
     anything. Returns {status:'candidate', kind, variable,
     normalizedExpression, label} or {status:'none'|'unsupported', reason}. */
  function detectCandidate(raw, options = {}) {
    const mathText = extractMathRuns(stripMarkers(raw, options));
    if (!mathText) return { status: 'none', reason: 'blank' };
    const classified = classify(mathText, options);
    if (classified.status !== 'ok') return { status: 'unsupported', reason: classified.error || 'Not a graphable expression.' };
    const hasStandaloneY = /(?<![A-Za-z])y(?![A-Za-z])/.test(clean(mathText).replace(/\\[A-Za-z]+/g, ''));
    let kind = classified.kind;
    let label = 'Function ready to graph';
    if (kind === 'inequality') {
      kind = hasStandaloneY ? 'cartesian-inequality' : 'number-line-inequality';
      label = kind === 'cartesian-inequality' ? 'Inequality region ready to graph' : 'Inequality ready to graph';
    } else if (kind === 'trigonometric') label = 'Trigonometric function ready to graph';
    else if (kind === 'implicit') label = 'Relation ready to graph';
    else if (kind === 'points') label = 'Points ready to graph';
    else if (kind === 'vertical') label = 'Vertical line ready to graph';
    else if (kind === 'horizontal') label = 'Horizontal line ready to graph';
    return {
      status: 'candidate', kind, label,
      variable: 'x',
      normalizedExpression: classified.functions?.[0]?.expression || classified.functions?.[0]?.sourceLatex || mathText,
      complete: true
    };
  }

  root.MathNoteGraphLine = Object.freeze({
    classify, currentLine, wrapTrigDegrees, substituteFunctions, parsePoints, findRelation,
    extractMathRuns, detectCandidate, variableRoles, standaloneLetters, primaryLetter, chooseAxisLetter
  });
})(globalThis);
