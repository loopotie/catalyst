/* Pure MathLive/Compute Engine adapter. It never reads or mutates the editor. */
(function (root) {
  'use strict';

  const MAX_INPUT = 1200;
  const MAX_OUTPUT = 5000;
  const TEXT_COMMANDS = new Set(['text','textnormal','textrm','textsf','texttt','textbf','textit','textup','textmd','mbox']);
  const INTENTS = new Set(['auto','exact','decimal','simplify','factor','midt','roots','polyn']);

  function failure(reason, explanation, warnings = []) {
    return { status: 'unsupported', success: false, resultLatex: null, outputLatex: null, operation: null, reason, explanation, warnings: [reason, ...warnings] };
  }

  function readGroup(source, open) {
    let depth = 0;
    for (let i = open; i < source.length; i++) {
      if (source[i] === '\\') { i++; continue; }
      if (source[i] === '{') depth++;
      else if (source[i] === '}' && --depth === 0) return i;
    }
    return -1;
  }

  function mathRuns(source) {
    const runs = [];
    let start = 0, i = 0;
    while (i < source.length) {
      if (source[i] !== '\\') { i++; continue; }
      const command = source.slice(i).match(/^\\([A-Za-z]+)/)?.[1];
      if (!command || !TEXT_COMMANDS.has(command)) { i++; continue; }
      let open = i + command.length + 1;
      while (/\s/.test(source[open] || '')) open++;
      if (source[open] !== '{') { i++; continue; }
      const close = readGroup(source, open);
      if (close < 0) return null;
      runs.push(source.slice(start, i));
      i = close + 1;
      start = i;
    }
    runs.push(source.slice(start));
    return runs.map(x => x.trim()).filter(Boolean);
  }

  // Remove stray closing delimiters (for example a pasted trailing `)` after
  // `\right)` was flattened) and balance unmatched openings so one typo does
  // not make the whole expression unparseable. Escaped characters and LaTeX
  // grouping braces are left alone.
  function balanceDelimiters(source) {
    const text = String(source || '');
    const kept = [];
    const stack = [];
    const openFor = { ')': '(', ']': '[' };
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === '\\') {
        kept.push(char);
        if (i + 1 < text.length) kept.push(text[++i]);
        continue;
      }
      if (char === '(' || char === '[') {
        stack.push(char);
        kept.push(char);
      } else if (char === ')' || char === ']') {
        if (stack.length && stack[stack.length - 1] === openFor[char]) {
          stack.pop();
          kept.push(char);
        }
      } else kept.push(char);
    }
    while (stack.length) kept.push(stack.pop() === '(' ? ')' : ']');
    return kept.join('');
  }

  function normalizeLatex(source) {
    source = String(source || '').trim()
      .replace(/\\text\s*\{\s*rad(?:ians?)?\s*\}/gi, '')
      .replace(/\\text\s*\{\s*grad(?:ians?)?\s*\}/gi, '\\cdot\\frac{\\pi}{200}');
    const runs = mathRuns(String(source || '').trim());
    if (!runs) return null;
    // Keep each math segment separate. Returning all segments joined could
    // silently turn prose into implicit multiplication.
    const ranked = runs.map((text, index) => ({
      text: balanceDelimiters(normalizeRatioCommands(text.replace(/\\left\s*\\\{/g, '(').replace(/\\right\s*\\\}/g, ')')
        .replace(/\\left\s*\[/g, '(').replace(/\\right\s*\]/g, ')')
        // `\left.` / `\right.` are invisible delimiters; dropping only the
        // command would leave a stray decimal point.
        .replace(/\\left\s*\./g, '').replace(/\\right\s*\./g, '')
        .replace(/\\div\s*/g, '/').replace(/\\left\s*/g, '').replace(/\\right\s*/g, '')
        .replace(/\\[,;!]/g, '')
        .replace(/π/g, '\\pi').replace(/\\(?:cdot|times)\s*/g, '\\cdot ')
        // Compute Engine reads x(…) as a function call; in ordinary algebra
        // notation x followed by a parenthesized factor means multiplication.
        .replace(/(^|[^A-Za-z\\])x(?=\s*\()/g, '$1x\\cdot ')) || ''),
      index
    })).filter(x => x.text.trim());
    if (!ranked.length) return '';
    if (ranked.length === 1) return ranked[0].text.trim();
    // A mixed prose row may contain a single math run among text groups.
    // Select only an unambiguous, operator-bearing run.
    const useful = ranked.filter(x => /(?:[+\-*/=^!]|\\(?:frac|sqrt|sin|cos|tan|log|ln)\b)/.test(x.text));
    if (useful.length !== 1) return null;
    return useful[0].text.trim();
  }

  // Strip calculus notation that is part of the operator syntax rather than
  // ordinary text, so `\int f(x)\,dx` and `\frac{d^2}{dx^2}` are not mistaken
  // for prose during the isolated-expression guard.
  function proseCheckText(source) {
    const derivativeFraction = /\\frac\s*\{\s*d(?:\s*\^\s*(?:\{\s*\d+\s*\}|\d+))?\s*\}\s*\{\s*d\s*[A-Za-z](?:\s*\^\s*(?:\{\s*\d+\s*\}|\d+))?\s*\}/g;
    return String(source || '')
      .replace(/\\(?:mathrm|operatorname)\s*\{\s*d\s*\}/g, 'd')
      .replace(derivativeFraction, '')
      .replace(/\\[,;!]/g, '')
      .replace(/(^|[^A-Za-z\\])d\s*([A-Za-z])(?![A-Za-z])/g, '$1')
      .replace(/\\[A-Za-z]+/g, '')
      .replace(/[0-9]/g, '');
  }

  // Inspect the `_lower` / `^upper` scripts directly after `\int`.
  function integralBounds(source) {
    const text = String(source || '');
    const at = text.search(/\\int(?![A-Za-z])/);
    if (at < 0) return null;
    let i = at + 4, lower = null, upper = null;
    while (i < text.length) {
      while (/\s/.test(text[i] || '')) i++;
      const marker = text[i];
      if (marker !== '_' && marker !== '^') break;
      i++;
      while (/\s/.test(text[i] || '')) i++;
      let value;
      if (text[i] === '{') {
        const end = readGroup(text, i);
        if (end < 0) break;
        value = text.slice(i + 1, end);
        i = end + 1;
      } else {
        const token = text.slice(i).match(/^(\\[A-Za-z]+|[A-Za-z0-9.]+)/);
        if (!token) break;
        value = token[0];
        i += token[0].length;
      }
      if (marker === '_') lower = value; else upper = value;
    }
    return { lower, upper, definite: lower !== null && upper !== null };
  }

  function normalizeRatioCommands(source) {
    let result = '', i = 0;
    while (i < source.length) {
      const match = source.slice(i).match(/^\\ratio\b/);
      if (!match) { result += source[i++]; continue; }
      let p = i + match[0].length;
      while (/\s/.test(source[p] || '')) p++;
      if (source[p] !== '{') { result += source[i++]; continue; }
      const aEnd = readGroup(source, p);
      if (aEnd < 0) return null;
      let q = aEnd + 1;
      while (/\s/.test(source[q] || '')) q++;
      if (source[q] !== '{') { result += source[i++]; continue; }
      const bEnd = readGroup(source, q);
      if (bEnd < 0) return null;
      result += `\\frac${source.slice(p, aEnd + 1)}${source.slice(q, bEnd + 1)}`;
      i = bEnd + 1;
    }
    return result;
  }

  function getComputeEngine() {
    return root.MathfieldElement?.computeEngine || root[Symbol.for('io.cortexjs.compute-engine')]?.instance || null;
  }

  function freeVariables(expr) {
    const value = expr?.freeVariables;
    return Array.isArray(value) ? value : value ? Array.from(value) : [];
  }

  function resolveNumericRatios(node, engine) {
    if (!Array.isArray(node)) return node;
    const children = node.slice(1).map(child => resolveNumericRatios(child, engine));
    if (node[0] === 'Colon' && children.length === 2) {
      const a = engine.box(children[0]), b = engine.box(children[1]);
      if (!freeVariables(a).length && !freeVariables(b).length && Number.isFinite(Number(a.N().valueOf())) && Number.isFinite(Number(b.N().valueOf()))) return ['Divide', children[0], children[1]];
    }
    return [node[0], ...children];
  }

  function isZero(expr) {
    const simplified = expr?.simplify?.();
    if (!simplified) return false;
    const json = simplified.json;
    return json === 0 || (Array.isArray(json) && json[0] === 'Rational' && Number(json[1]) === 0);
  }

  function differentiateTree(tree, variable) {
    if (typeof tree === 'number') return 0;
    if (tree === variable) return 1;
    if (!Array.isArray(tree)) return 0;
    const [operator, ...args] = tree;
    if (operator === 'Add') return ['Add', ...args.map(term => differentiateTree(term, variable))];
    if (operator === 'Negate') return ['Negate', differentiateTree(args[0], variable)];
    if (operator === 'Multiply') {
      const terms = args.map((term, index) => {
        const derivative = differentiateTree(term, variable);
        if (derivative === 0) return null;
        return ['Multiply', ...args.map((factor, factorIndex) => factorIndex === index ? derivative : factor)];
      }).filter(Boolean);
      return terms.length ? ['Add', ...terms] : 0;
    }
    if (operator === 'Power' && typeof args[1] === 'number') {
      const baseDerivative = differentiateTree(args[0], variable);
      if (baseDerivative === 0) return 0;
      return ['Multiply', args[1], ['Power', args[0], args[1] - 1], baseDerivative];
    }
    return null;
  }

  function expandFiniteSumDerivative(latex, engine) {
    const match = String(latex || '').match(/\\frac\s*\{\s*d\s*\}\s*\{\s*dx\s*\}\\left\[([\s\S]*?)\\right\]/i);
    if (!match) return null;
    const operand = normalizeLatex(match[1]);
    if (!operand) return null;
    const parsed = engine.parse(operand);
    if (!parsed || parsed.isValid === false || parsed.isError || !Array.isArray(parsed.json) || parsed.json[0] !== 'Sum') return null;
    const expanded = engine.box(parsed.json).evaluate().simplify();
    const derivative = expanded?.isValid === false ? null : differentiateTree(expanded?.json, 'x');
    if (derivative === null) return null;
    const result = engine.box(derivative).evaluate().simplify();
    if (!result || result.isValid === false || result.isError) return null;
    return String(latex).replace(match[0], result.latex);
  }

  function parseCall(source) {
    const match = source.match(/^([A-Za-z])\s*\((.*)\)$/);
    if (!match) return null;
    let depth = 0;
    for (const c of match[2]) {
      if (c === '(') depth++;
      else if (c === ')' && --depth < 0) return null;
    }
    return depth === 0 ? { name: match[1], argument: match[2] } : null;
  }

  function parseDefinition(source) {
    const head = source.match(/^([A-Za-z])\s*\(\s*([A-Za-z])\s*\)\s*=/);
    if (!head) return null;
    const tail = source.slice(head[0].length);
    const sameLine = tail.match(/^(.*)=\s*([A-Za-z])\s*\((.*)\)\s*$/);
    if (sameLine && sameLine[2] === head[1]) {
      return { definition: { name: head[1], variable: head[2], bodyLatex: sameLine[1] }, call: { name: sameLine[2], argument: sameLine[3] } };
    }
    const suffix = tail.match(/^(.*?)([A-Za-z])\s*\(([^()]*)\)\s*$/);
    if (suffix && suffix[2] === head[1] && suffix[1]) {
      return { definition: { name: head[1], variable: head[2], bodyLatex: suffix[1] }, call: { name: suffix[2], argument: suffix[3] } };
    }
    return { definition: { name: head[1], variable: head[2], bodyLatex: tail }, call: null };
  }

  function substitute(latex, variable, argument) {
    if (!/^[A-Za-z]$/.test(variable)) return null;
    const escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return latex.replace(new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z0-9_])`, 'g'), `\\left(${argument}\\right)`);
  }

  function contextDefinition(context, name) {
    const list = context?.functions;
    if (Array.isArray(list)) return list.find(x => x?.name === name) || null;
    return list?.[name] || null;
  }

  // Expand note-defined functions from the context (for example f(x)=x^2+3x)
  // before a derivative or integral is parsed. Only user functions are
  // considered, so built-in commands such as \sin keep their meaning.
  function expandContextFunctions(latex, context, depth = 0) {
    const list = context?.functions;
    if (!list || depth > 8) return String(latex || '');
    const entries = Array.isArray(list) ? list.map(entry => [entry?.name, entry]) : Object.entries(list);
    let text = String(latex || '');
    let changed = false;
    for (const [name, definition] of entries) {
      if (!/^[A-Za-z]$/.test(name || '') || typeof definition?.variable !== 'string' || typeof definition?.bodyLatex !== 'string') continue;
      const pattern = new RegExp(`(?<![A-Za-z\\\\])${name}\\s*\\(`, 'g');
      let match;
      while ((match = pattern.exec(text))) {
        const open = text.indexOf('(', match.index);
        let nesting = 0, close = -1;
        for (let index = open; index < text.length; index++) {
          if (text[index] === '\\') { index++; continue; }
          if (text[index] === '(') nesting++;
          else if (text[index] === ')' && --nesting === 0) { close = index; break; }
        }
        if (close < 0) break;
        const replaced = substitute(definition.bodyLatex, definition.variable, text.slice(open + 1, close));
        if (!replaced) break;
        text = `${text.slice(0, match.index)}\\left(${replaced}\\right)${text.slice(close + 1)}`;
        changed = true;
        pattern.lastIndex = match.index;
      }
    }
    return changed ? expandContextFunctions(text, context, depth + 1) : text;
  }

  // `\lim_{x \to a} body` with the variable and target split out.
  function parseLimit(source) {
    const text = String(source || '');
    const at = text.search(/\\lim(?![A-Za-z])/);
    if (at < 0) return null;
    let i = at + 4;
    while (/\s/.test(text[i] || '')) i++;
    if (text[i] !== '_') return null;
    i++;
    while (/\s/.test(text[i] || '')) i++;
    let inner;
    if (text[i] === '{') {
      const end = readGroup(text, i);
      if (end < 0) return null;
      inner = text.slice(i + 1, end);
      i = end + 1;
    } else {
      const token = text.slice(i).match(/^([A-Za-z])\s*(?:\\to|\\rightarrow|→)\s*(\\[A-Za-z]+|[^\s\\]+)/);
      if (!token) return null;
      inner = token[0];
      i += token[0].length;
    }
    const body = text.slice(i).trim();
    const match = inner.match(/^\s*([A-Za-z])\s*(?:\\to|\\rightarrow|→)\s*([\s\S]+?)\s*$/);
    if (!match || !body) return null;
    return { variable: match[1], targetLatex: match[2].trim(), bodyLatex: body };
  }

  // Prefer an exact small integer or fraction; otherwise a short decimal.
  function limitLatex(value) {
    if (!Number.isFinite(value)) return null;
    const rounded = Math.round(value);
    if (Math.abs(value - rounded) < 1e-7) return String(rounded);
    const fraction = rationalFromDecimal(Number(value.toPrecision(12)));
    if (fraction && fraction.denominator <= 1000n
      && Math.abs(Number(fraction.numerator) / Number(fraction.denominator) - value) < 1e-6) {
      return rationalLatex(fraction);
    }
    return String(Number(value.toPrecision(6)));
  }

  // Two-sided numeric approach used when Compute Engine leaves the limit
  // unevaluated. Returns null when the sides do not converge to one value.
  function numericLimit(limit, engine) {
    const target = engine.parse(limit.targetLatex);
    if (!target || target.isValid === false || target.isError) return null;
    const targetValue = Number(target.N().valueOf());
    if (!Number.isFinite(targetValue)) return null;
    const body = engine.parse(limit.bodyLatex);
    if (!body || body.isValid === false || body.isError) return null;
    const valueAt = point => {
      try {
        const numeric = Number(body.subs({ [limit.variable]: engine.box(point) }).evaluate().N().valueOf());
        return Number.isFinite(numeric) ? numeric : NaN;
      } catch (_) { return NaN; }
    };
    let previousLeft = NaN, previousRight = NaN;
    for (const h of [1e-2, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7]) {
      const left = valueAt(targetValue - h), right = valueAt(targetValue + h);
      if (!Number.isFinite(left) || !Number.isFinite(right)) continue;
      if (Number.isFinite(previousLeft)) {
        const settled = Math.abs(left - previousLeft) < 1e-5 * Math.max(1, Math.abs(left))
          && Math.abs(right - previousRight) < 1e-5 * Math.max(1, Math.abs(right))
          && Math.abs(left - right) < 1e-5 * Math.max(1, Math.abs(left));
        if (settled) return limitLatex((left + right) / 2);
      }
      previousLeft = left; previousRight = right;
    }
    return null;
  }

  function numericLatex(expr, engine, places) {
    const oldPrecision = engine.precision;
    try {
      engine.precision = 60;
      const approx = expr.N();
      const json = approx?.json;
      const raw = typeof json === 'number' ? String(json) : typeof json?.num === 'string' ? json.num : String(approx?.valueOf?.());
      if (!Number.isFinite(Number(raw))) return null;
      return roundDecimalString(raw, places);
    } finally { engine.precision = oldPrecision; }
  }

  function roundDecimalString(value, places) {
    const match = String(value).replace(/\s/g, '').match(/^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
    if (!match) return null;
    const sign = match[1] === '-' ? '-' : '';
    const integer = match[2] || '0', fraction = match[3] || '', exponent = Number(match[4] || 0);
    const digits = integer + fraction, point = integer.length + exponent;
    const p = Math.max(0, Math.min(12, Math.round(Number(places) || 0))), keep = point + p;
    if (keep <= 0) {
      const up = keep === 0 && Number(digits[0] || 0) >= 5;
      const small = p ? `0.${'0'.repeat(p - 1)}${up ? '1' : '0'}` : (up ? '1' : '0');
      return sign && up ? `-${small}` : small;
    }
    let rounded;
    if (keep < digits.length) {
      rounded = digits.slice(0, keep) || '0';
      if (Number(digits[keep] || 0) >= 5) rounded = (BigInt(rounded) + 1n).toString();
    } else rounded = digits + '0'.repeat(keep - digits.length);
    if (rounded.length < p + 1) rounded = rounded.padStart(p + 1, '0');
    const split = rounded.length - p, whole = rounded.slice(0, split) || '0';
    return p ? `${sign}${whole}.${rounded.slice(split).padEnd(p, '0')}` : `${sign}${whole}`;
  }

  function polyDegree(node, variable) {
    if (node === variable) return 1;
    if (!Array.isArray(node)) return 0;
    const op = node[0], args = node.slice(1);
    if (op === 'Add') return Math.max(0, ...args.map(x => polyDegree(x, variable)));
    if (op === 'Multiply') return args.reduce((sum, x) => sum + polyDegree(x, variable), 0);
    if (op === 'Negate') return polyDegree(args[0], variable);
    if (op === 'Divide') return polyDegree(args[1], variable) === 0 ? polyDegree(args[0], variable) : Infinity;
    if (op === 'Power') {
      const base = polyDegree(args[0], variable), exponent = args[1];
      return base === 0 ? 0 : Number.isInteger(exponent) && exponent >= 0 ? base * exponent : Infinity;
    }
    return args.some(x => polyDegree(x, variable) > 0) ? Infinity : 0;
  }

  function polynomialCoefficient(expr, variable, desiredDegree, engine) {
    const terms = Array.isArray(expr.json) && expr.json[0] === 'Add' ? expr.json.slice(1) : [expr.json];
    const matching = [];
    for (const term of terms) {
      if (polyDegree(term, variable) !== desiredDegree) continue;
      let base = term, sign = 1;
      while (Array.isArray(base) && base[0] === 'Negate') { sign *= -1; base = base[1]; }
      const factors = Array.isArray(base) && base[0] === 'Multiply' ? base.slice(1) : [base];
      const coeff = [];
      let termDegree = 0;
      if (sign < 0) coeff.push(-1);
      for (const factor of factors) {
        if (factor === variable) termDegree++;
        else if (Array.isArray(factor) && factor[0] === 'Power' && factor[1] === variable && Number.isInteger(factor[2])) termDegree += factor[2];
        else coeff.push(factor);
      }
      if (termDegree === desiredDegree) matching.push(engine.box(coeff.length ? ['Multiply', ...coeff] : 1).evaluate().simplify());
    }
    if (!matching.length) return engine.box(0);
    return matching.slice(1).reduce((a, b) => engine.box(['Add', a.json, b.json]).simplify(), matching[0]);
  }

  function bigIntGcd(a, b) {
    a = a < 0n ? -a : a; b = b < 0n ? -b : b;
    while (b) [a, b] = [b, a % b];
    return a || 1n;
  }

  function rational(numerator, denominator = 1n) {
    if (denominator === 0n) return null;
    if (denominator < 0n) { numerator = -numerator; denominator = -denominator; }
    const divisor = bigIntGcd(numerator, denominator);
    return { numerator: numerator / divisor, denominator: denominator / divisor };
  }

  function rationalAdd(a, b) {
    return rational(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator);
  }

  function rationalMultiply(a, b) {
    return rational(a.numerator * b.numerator, a.denominator * b.denominator);
  }

  function rationalDivide(a, b) {
    return b.numerator === 0n ? null : rational(a.numerator * b.denominator, a.denominator * b.numerator);
  }

  function rationalFromDecimal(value) {
    if (!Number.isFinite(value)) return null;
    const match = String(value).match(/^([+-]?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
    if (!match) return null;
    const fraction = match[3] || '', exponent = Number(match[4] || 0);
    let numerator = BigInt(`${match[1]}${match[2]}${fraction}`), denominator = 10n ** BigInt(fraction.length);
    if (exponent > 0) numerator *= 10n ** BigInt(exponent);
    else if (exponent < 0) denominator *= 10n ** BigInt(-exponent);
    return rational(numerator, denominator);
  }

  function rationalFromJson(value, depth = 0) {
    if (depth > 20) return null;
    if (typeof value === 'number') return rationalFromDecimal(value);
    if (!Array.isArray(value)) return null;
    const [operator, ...args] = value;
    if (operator === 'Rational' && args.length === 2) return rational(BigInt(args[0]), BigInt(args[1]));
    if (operator === 'Negate' && args.length === 1) {
      const entry = rationalFromJson(args[0], depth + 1);
      return entry ? rational(-entry.numerator, entry.denominator) : null;
    }
    if (operator === 'Add' && args.length >= 2) {
      const entries = args.map(item => rationalFromJson(item, depth + 1));
      if (entries.some(item => !item)) return null;
      return entries.slice(1).reduce(rationalAdd, entries[0]);
    }
    if (operator === 'Multiply' && args.length >= 2) {
      const entries = args.map(item => rationalFromJson(item, depth + 1));
      if (entries.some(item => !item)) return null;
      return entries.slice(1).reduce(rationalMultiply, entries[0]);
    }
    if (operator === 'Divide' && args.length === 2) {
      const numerator = rationalFromJson(args[0], depth + 1), denominator = rationalFromJson(args[1], depth + 1);
      return numerator && denominator ? rationalDivide(numerator, denominator) : null;
    }
    if (operator === 'Power' && args.length === 2 && Number.isInteger(args[1]) && Math.abs(args[1]) <= 12) {
      const base = rationalFromJson(args[0], depth + 1);
      if (!base) return null;
      const exponent = args[1];
      if (exponent < 0 && base.numerator === 0n) return null;
      const numerator = (exponent < 0 ? base.denominator : base.numerator) ** BigInt(Math.abs(exponent));
      const denominator = (exponent < 0 ? base.numerator : base.denominator) ** BigInt(Math.abs(exponent));
      return rational(numerator, denominator);
    }
    return null;
  }

  function integerPolynomial(coefficients) {
    let commonDenominator = 1n;
    for (const coefficient of coefficients) {
      commonDenominator = commonDenominator / bigIntGcd(commonDenominator, coefficient.denominator) * coefficient.denominator;
      if (commonDenominator > 1000000000n) return null;
    }
    let integers = coefficients.map(coefficient => coefficient.numerator * (commonDenominator / coefficient.denominator));
    const divisor = integers.reduce((gcd, value) => bigIntGcd(gcd, value), 0n);
    if (divisor > 0n) integers = integers.map(value => value / divisor);
    if (integers.some(value => value > 1000000000n || value < -1000000000n)) return null;
    return integers;
  }

  function positiveDivisors(value) {
    value = value < 0n ? -value : value;
    if (value === 0n || value > 1000000000n) return [];
    const divisors = new Set();
    for (let candidate = 1n; candidate * candidate <= value; candidate++) {
      if (value % candidate !== 0n) continue;
      divisors.add(candidate); divisors.add(value / candidate);
    }
    return Array.from(divisors).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  }

  function rationalCandidates(coefficients) {
    const integers = integerPolynomial(coefficients);
    if (!integers || integers.length < 2) return [];
    if (integers[0] === 0n) return [rational(0n)];
    const numerators = positiveDivisors(integers[0]), denominators = positiveDivisors(integers[integers.length - 1]);
    const unique = new Map();
    for (const numerator of numerators) for (const denominator of denominators) {
      for (const sign of [1n, -1n]) {
        const value = rational(sign * numerator, denominator);
        unique.set(`${value.numerator}/${value.denominator}`, value);
      }
    }
    return Array.from(unique.values());
  }

  function rationalDividePolynomial(coefficients, root) {
    const degree = coefficients.length - 1;
    if (degree < 1) return null;
    const quotient = Array(degree).fill(null);
    quotient[degree - 1] = coefficients[degree];
    for (let index = degree - 1; index >= 1; index--) {
      quotient[index - 1] = rationalAdd(coefficients[index], rationalMultiply(root, quotient[index]));
    }
    const remainder = rationalAdd(coefficients[0], rationalMultiply(root, quotient[0]));
    return remainder.numerator === 0n ? quotient : null;
  }

  function rationalJson(value) {
    const numerator = Number(value.numerator < 0n ? -value.numerator : value.numerator), denominator = Number(value.denominator);
    if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) return null;
    const positive = denominator === 1 ? numerator : ['Rational', numerator, denominator];
    return value.numerator < 0n ? ['Negate', positive] : positive;
  }

  function polynomialFromRationals(coefficients, variable, engine) {
    const terms = [];
    for (let degree = 0; degree < coefficients.length; degree++) {
      const coefficient = coefficients[degree];
      if (!coefficient.numerator) continue;
      const coefficientTree = rationalJson(coefficient);
      if (coefficientTree === null) return null;
      if (degree === 0) { terms.push(coefficientTree); continue; }
      const variableTree = degree === 1 ? variable : ['Power', variable, degree];
      if (coefficient.numerator === coefficient.denominator) terms.push(variableTree);
      else if (coefficient.numerator === -coefficient.denominator) terms.push(['Negate', variableTree]);
      else terms.push(['Multiply', coefficientTree, variableTree]);
    }
    if (!terms.length) return engine.box(0);
    return engine.box(terms.length === 1 ? terms[0] : ['Add', ...terms]).evaluate().simplify();
  }

  function verifyRootCandidates(expr, variable, roots) {
    if (!Array.isArray(roots) || !roots.length) return null;
    const verified = [], seen = new Set();
    for (const rootValue of roots) {
      let canonicalRoot = expr.engine.box(rootValue.json).simplify();
      // Compute Engine sometimes returns an exact rational root as a decimal
      // (1/2 as 0.5). Recover the fraction when it verifies exactly.
      if (typeof rootValue.json === 'number' && Number.isFinite(rootValue.json)) {
        const fraction = rationalFromDecimal(rootValue.json);
        const exactTree = fraction && fraction.denominator <= 1000n ? rationalJson(fraction) : null;
        if (exactTree !== null) {
          const exactRoot = expr.engine.box(exactTree).simplify();
          const exactResidual = expr.subs({ [variable]: exactRoot }).evaluate().simplify();
          if (isZero(exactResidual)) canonicalRoot = exactRoot;
        }
      }
      const residual = expr.subs({ [variable]: canonicalRoot }).evaluate().simplify();
      if (!isZero(residual)) return null;
      const key = canonicalRoot.latex;
      if (!seen.has(key)) { seen.add(key); verified.push(canonicalRoot); }
    }
    const numeric = verified.map(value => {
      try { const n = Number(value.N().valueOf()); return Number.isFinite(n) ? n : null; }
      catch (_) { return null; }
    });
    return verified.map((value, index) => ({ value, key: numeric[index], latex: value.latex }))
      .sort((a, b) => a.key !== null && b.key !== null ? a.key - b.key : a.latex.localeCompare(b.latex))
      .map(entry => entry.value);
  }

  function canonicalizeRootLatex(latex) {
    return String(latex || '').replace(/\\(d?frac)\{-(\d+)\}(\{[^{}]+\})/g,
      (_match, fraction, numerator, denominator) => `-\\${fraction}{${numerator}}${denominator}`);
  }

  function verifiedRoots(expr, variable) {
    return verifyRootCandidates(expr, variable, expr.solve(variable));
  }

  // ---------------------------------------------------------------------
  // Inequality solving (sign chart over the numerator and denominator)
  // ---------------------------------------------------------------------
  const INEQUALITY_TOKENS = [
    ['\\geq', '>='], ['\\leq', '<='], ['\\ge', '>='], ['\\le', '<='],
    ['\\gt', '>'], ['\\lt', '<'], ['>=', '>='], ['<=', '<='], ['>', '>'], ['<', '<']
  ];

  function parseInequality(source) {
    const text = String(source || '');
    let best = null;
    for (const [token, operator] of INEQUALITY_TOKENS) {
      const index = text.indexOf(token);
      if (index < 0) continue;
      if (!best || index < best.index || (index === best.index && token.length > best.token.length)) best = { index, token, operator };
    }
    if (!best) return null;
    const lhs = text.slice(0, best.index).trim();
    const rhs = text.slice(best.index + best.token.length).trim();
    if (!lhs || !rhs) return null;
    return { lhs, rhs, operator: best.operator };
  }

  function inequalityError(message = 'Inequalities are supported for polynomials and rational functions up to degree 4.') {
    return { status: 'unsupported', error: message };
  }

  function splitRational(expr) {
    let json = expr.json;
    while (Array.isArray(json) && json[0] === 'Negate' && json.length === 2) json = json[1];
    if (Array.isArray(json) && json[0] === 'Divide' && json.length === 3) {
      return { numerator: expr.engine.box(json[1]), denominator: expr.engine.box(json[2]) };
    }
    return { numerator: expr, denominator: expr.engine.box(1) };
  }

  function solveInequality(source, engine) {
    const relation = parseInequality(source);
    if (!relation) return null;
    const parseSide = text => {
      const normalized = normalizeLatex(text);
      return normalized ? engine.parse(normalized) : null;
    };
    const lhs = parseSide(relation.lhs), rhs = parseSide(relation.rhs);
    if (!lhs || !rhs || lhs.isValid === false || rhs.isValid === false || lhs.isError || rhs.isError) {
      return inequalityError('Both sides of the inequality must be valid math.');
    }
    let f = engine.box(['Subtract', lhs.json, rhs.json]).evaluate().simplify();
    if (!f || f.isValid === false || f.isError) return inequalityError();
    const variables = freeVariables(f);
    if (variables.length > 1) return inequalityError('Solve one variable at a time.');
    if (!variables.length) {
      const value = Number(f.N().valueOf());
      if (!Number.isFinite(value)) return inequalityError();
      const holds = relation.operator === '>' ? value > 0 : relation.operator === '>=' ? value >= 0
        : relation.operator === '<' ? value < 0 : value <= 0;
      return { status: 'ok', variable: null, operator: relation.operator, resultLatex: holds ? '\\mathbb{R}' : '\\text{no solution}', warnings: [] };
    }
    const variable = variables[0];
    let operator = relation.operator;
    // Work with > and >= only: < and <= are the negation of the opposite.
    if (operator === '<' || operator === '<=') {
      f = engine.box(['Negate', f.json]).simplify();
      operator = operator === '<' ? '>' : '>=';
    }
    const { numerator: N, denominator: D } = splitRational(f);
    for (const part of [N, D]) {
      const degree = polyDegree(part.json, variable);
      if (!Number.isInteger(degree) || degree > 4) return inequalityError();
    }
    const rootsOf = expr => {
      let listed;
      try { listed = expr.solve(variable); } catch (_) { listed = null; }
      if (!Array.isArray(listed) || !listed.length) return [];
      const verified = verifiedRoots(expr, variable);
      return verified || null;
    };
    const numeratorRoots = rootsOf(N);
    if (numeratorRoots === null) return inequalityError();
    const denominatorRoots = rootsOf(D);
    if (denominatorRoots === null) return inequalityError();

    const critical = [];
    const addCritical = (roots, isDenominator) => {
      for (const root of roots) {
        let numeric;
        try { numeric = Number(root.N().valueOf()); } catch (_) { numeric = NaN; }
        if (!Number.isFinite(numeric)) continue;
        const existing = critical.find(item => Math.abs(item.numeric - numeric) < 1e-9);
        if (existing) { existing.isDenominator = existing.isDenominator || isDenominator; continue; }
        critical.push({ numeric, latex: root.latex, isDenominator });
      }
    };
    addCritical(numeratorRoots, false);
    addCritical(denominatorRoots, true);
    critical.sort((a, b) => a.numeric - b.numeric);

    const signAt = point => {
      try {
        const numeric = Number(f.subs({ [variable]: engine.box(point) }).evaluate().N().valueOf());
        return Number.isFinite(numeric) ? Math.sign(numeric) : NaN;
      } catch (_) { return NaN; }
    };
    const probes = [];
    if (!critical.length) probes.push({ lo: null, hi: null, at: 0 });
    else {
      const marginAt = index => Math.max(1, Math.abs(critical[index].numeric) * 0.1);
      probes.push({ lo: null, hi: 0, at: critical[0].numeric - marginAt(0) });
      for (let index = 0; index < critical.length - 1; index++) {
        probes.push({ lo: index, hi: index + 1, at: (critical[index].numeric + critical[index + 1].numeric) / 2 });
      }
      probes.push({ lo: critical.length - 1, hi: null, at: critical[critical.length - 1].numeric + marginAt(critical.length - 1) });
    }

    const intervals = [];
    for (const probe of probes) {
      const sign = signAt(probe.at);
      if (!Number.isFinite(sign)) continue;
      if (!(operator === '>' ? sign > 0 : sign >= 0)) continue;
      const lo = probe.lo === null ? null : critical[probe.lo];
      const hi = probe.hi === null ? null : critical[probe.hi];
      intervals.push({
        lo: lo ? lo.numeric : null, hi: hi ? hi.numeric : null,
        loLatex: lo ? lo.latex : '-\\infty', hiLatex: hi ? hi.latex : '\\infty',
        loClosed: operator === '>=' && lo ? !lo.isDenominator : false,
        hiClosed: operator === '>=' && hi ? !hi.isDenominator : false
      });
    }
    // An isolated critical point can be the whole solution, e.g.
    // (x-2)^2 <= 0. Denominator roots are never included.
    if (operator === '>=') {
      for (const point of critical) {
        if (point.isDenominator) continue;
        const touchesInterval = intervals.some(interval =>
          (interval.lo !== null && Math.abs(interval.lo - point.numeric) < 1e-9)
          || (interval.hi !== null && Math.abs(interval.hi - point.numeric) < 1e-9));
        if (!touchesInterval) intervals.push({ lo: point.numeric, hi: point.numeric, loLatex: point.latex, hiLatex: point.latex, loClosed: true, hiClosed: true });
      }
    }
    intervals.sort((a, b) => (a.lo ?? -Infinity) - (b.lo ?? -Infinity));
    const merged = [];
    for (const interval of intervals) {
      const last = merged[merged.length - 1];
      if (last && last.hi !== null && interval.lo !== null && Math.abs(last.hi - interval.lo) < 1e-9 && last.hiClosed && interval.loClosed) {
        last.hi = interval.hi; last.hiLatex = interval.hiLatex; last.hiClosed = interval.hiClosed;
        continue;
      }
      merged.push({ ...interval });
    }
    const base = { status: 'ok', variable, operator: relation.operator, warnings: [] };
    if (!merged.length) return { ...base, resultLatex: '\\text{no solution}' };
    if (merged.length === 1 && merged[0].lo === null && merged[0].hi === null) return { ...base, resultLatex: '\\mathbb{R}' };
    const pieces = merged.map(interval => {
      if (interval.lo !== null && interval.hi !== null && Math.abs(interval.lo - interval.hi) < 1e-9) {
        return merged.length === 1 ? `x=${interval.loLatex}` : `[${interval.loLatex},${interval.hiLatex}]`;
      }
      return `${interval.loClosed ? '[' : '('}${interval.lo === null ? '-\\infty' : interval.loLatex},${interval.hi === null ? '\\infty' : interval.hiLatex}${interval.hiClosed ? ']' : ')'}`;
    });
    return { ...base, resultLatex: merged.length === 1 && /^x=/.test(pieces[0]) ? pieces[0] : `x\\in${pieces.join('\\cup')}` };
  }

  function rationalPolynomialRoots(expr, variable, degree, engine) {
    let coefficients = Array.from({ length: degree + 1 }, (_, power) =>
      rationalFromJson(polynomialCoefficient(expr, variable, power, engine).json));
    if (coefficients.some(coefficient => !coefficient)) return null;
    const roots = [];
    while (coefficients.length > 2) {
      const candidate = rationalCandidates(coefficients)
        .find(value => rationalDividePolynomial(coefficients, value) !== null);
      if (!candidate) return null;
      const candidateTree = rationalJson(candidate);
      if (candidateTree === null) return null;
      roots.push(engine.box(candidateTree));
      coefficients = rationalDividePolynomial(coefficients, candidate);
    }
    if (coefficients.length === 2) {
      const root = rationalDivide(rational(-coefficients[0].numerator, coefficients[0].denominator), coefficients[1]);
      if (!root) return null;
      const rootTree = rationalJson(root);
      if (rootTree === null) return null;
      roots.push(engine.box(rootTree));
    } else if (coefficients.length === 3) {
      const remainder = polynomialFromRationals(coefficients, variable, engine);
      const remainingRoots = remainder ? verifiedRoots(remainder, variable) : null;
      if (!remainingRoots) return null;
      roots.push(...remainingRoots);
    }
    return verifyRootCandidates(expr, variable, roots);
  }

  function rationalLatex(value) {
    const negative = value.numerator < 0n;
    const numerator = String(negative ? -value.numerator : value.numerator);
    const magnitude = value.denominator === 1n ? numerator : `\\frac{${numerator}}{${value.denominator}}`;
    return negative ? `-${magnitude}` : magnitude;
  }

  function cubicFormulaRoots(expr, variable, engine) {
    const coefficients = Array.from({ length: 4 }, (_, power) =>
      rationalFromJson(polynomialCoefficient(expr, variable, power, engine).json));
    if (coefficients.some(value => !value) || !integerPolynomial(coefficients)) return null;
    const [d, c, b, a] = coefficients;
    if (a.numerator === 0n) return null;
    const scale = value => rational(BigInt(value));
    const pNumerator = rationalAdd(rationalMultiply(scale(3), rationalMultiply(a, c)),
      rational(-b.numerator * b.numerator, b.denominator * b.denominator));
    const p = rationalDivide(pNumerator, rationalMultiply(scale(3), rationalMultiply(a, a)));
    const qNumerator = rationalAdd(
      rationalAdd(rationalMultiply(scale(2), rationalMultiply(rationalMultiply(b, b), b)),
        rational(-9n * a.numerator * b.numerator * c.numerator, a.denominator * b.denominator * c.denominator)),
      rationalMultiply(scale(27), rationalMultiply(rationalMultiply(a, a), d)));
    const q = rationalDivide(qNumerator, rationalMultiply(scale(27), rationalMultiply(rationalMultiply(a, a), a)));
    if (!p || !q) return null;
    const discriminant = rationalAdd(
      rationalMultiply(rationalDivide(q, scale(2)), rationalDivide(q, scale(2))),
      rationalMultiply(rationalMultiply(rationalDivide(p, scale(3)), rationalDivide(p, scale(3))), rationalDivide(p, scale(3))));
    if (!discriminant) return null;

    const shift = rationalDivide(b, rationalMultiply(scale(-3), a));
    if (!shift) return null;
    let candidates = [];
    let originalAngularUnit;
    let formulaUsesRadians = false;
    if (discriminant.numerator > 0n) {
      const halfQ = rationalLatex(rationalDivide(q, scale(-2)));
      const sqrtD = `\\sqrt{${rationalLatex(discriminant)}}`;
      const rootLatex = `\\sqrt[3]{${halfQ}+${sqrtD}}+\\sqrt[3]{${halfQ}-${sqrtD}}+(${rationalLatex(shift)})`;
      candidates = [engine.parse(rootLatex)];
    } else if (discriminant.numerator < 0n && p.numerator < 0n) {
      const cosineArgumentSquared = rationalDivide(rationalMultiply(scale(-27), rationalMultiply(q, q)),
        rationalMultiply(scale(4), rationalMultiply(p, rationalMultiply(p, p))));
      const cosineArgument = cosineArgumentSquared && `\\frac{3(${rationalLatex(q)})}{2(${rationalLatex(p)})}\\sqrt{\\frac{-3}{${rationalLatex(p)}}}`;
      if (!cosineArgument) return null;
      const radius = `2\\sqrt{${rationalLatex(rationalDivide(p, scale(-3)))}}`;
      const offset = rationalLatex(shift);
      originalAngularUnit = engine.angularUnit;
      engine.angularUnit = 'rad';
      formulaUsesRadians = true;
      candidates = [0, 1, 2].map(index => {
        const angle = `\\frac{1}{3}\\arccos(${cosineArgument})`;
        const phase = index ? `-${index === 1 ? '2' : '4'}\\frac{\\pi}{3}` : '';
        return engine.parse(`${radius}\\cos(${angle}${phase})+(${offset})`);
      });
    } else return null;

    if (candidates.some(root => !root)) {
      if (typeof originalAngularUnit !== 'undefined') engine.angularUnit = originalAngularUnit;
      return null;
    }
    const verified = [];
    for (const root of candidates) {
      let residual, rootValue;
      try {
        if (formulaUsesRadians) engine.angularUnit = 'rad';
        residual = Number(expr.subs({ [variable]: root }).evaluate().N().valueOf());
        rootValue = Number(root.N().valueOf());
      }
      catch (_) {
        if (typeof originalAngularUnit !== 'undefined') engine.angularUnit = originalAngularUnit;
        return null;
      }
      const scaleAtRoot = Math.max(1, ...coefficients.map((coefficient, degree) =>
        Math.abs(Number(coefficient.numerator) / Number(coefficient.denominator)) * Math.max(1, Math.abs(rootValue)) ** degree));
      if (!Number.isFinite(rootValue) || !Number.isFinite(residual) || Math.abs(residual) > 1e-8 * scaleAtRoot) {
        if (typeof originalAngularUnit !== 'undefined') engine.angularUnit = originalAngularUnit;
        return null;
      }
      verified.push(root);
    }
    const unique = new Map();
    for (const root of verified) {
      let value;
      try {
        if (formulaUsesRadians) engine.angularUnit = 'rad';
        value = Number(root.N().valueOf());
      } catch (_) {
        if (typeof originalAngularUnit !== 'undefined') engine.angularUnit = originalAngularUnit;
        return null;
      }
      if (Number.isFinite(value)) unique.set(value.toPrecision(14), root);
    }
    if (typeof originalAngularUnit !== 'undefined') engine.angularUnit = originalAngularUnit;
    if (!unique.size) return null;
    return Array.from(unique.entries()).sort((left, right) => Number(left[0]) - Number(right[0])).map(([, root]) => root);
  }

  function equationResult(expr, engine, mode, settings) {
    const tree = expr.json;
    const left = engine.box(tree[1]).evaluate().simplify(), right = engine.box(tree[2]).evaluate().simplify();
    const difference = engine.box(['Subtract', left.json, right.json]).evaluate().simplify();
    // If both sides are identical, the simplified statement is the zero
    // difference. Returning `0=0` leaves the original equation-shaped output
    // in place and is less useful in a working line than the cancellation
    // result the user expects.
    if (isZero(difference)) return { result: '0', operation: 'identity' };
    const vars = freeVariables(difference);
    if (!vars.length) {
      const rightLatex = difference.latex;
      return rightLatex ? { result: `0=${rightLatex}`, operation: 'contradiction' } : null;
    }
    if (vars.length === 1) {
      const degree = polyDegree(difference.json, vars[0]);
      const solutions = verifiedRoots(difference, vars[0])
        || (Number.isInteger(degree) && degree >= 1 && degree <= 4 ? rationalPolynomialRoots(difference, vars[0], degree, engine) : null)
        || (degree === 3 ? cubicFormulaRoots(difference, vars[0], engine) : null);
      if (solutions?.length) {
        const values = solutions.map(value => {
          let rhs = canonicalizeRootLatex(value.latex);
          if (mode === 'decimal') rhs = numericLatex(value, engine, settings.decimalPlaces) ?? rhs;
          return `${vars[0]}=${rhs}`;
        });
        return { result: values.join(',\\;'), operation: 'solve-equation' };
      }
    }
    const relation = engine.box(['Equal', left.json, right.json], { canonical: false }).simplify();
    return { result: relation.latex, operation: 'equation' };
  }

  // Split a comma-separated line into top-level equations without splitting
  // commas inside LaTeX groups or parenthesized expressions.
  function splitEquationSystem(source) {
    const parts = [];
    let start = 0, braces = 0, parentheses = 0, brackets = 0;
    for (let index = 0; index < source.length; index++) {
      const char = source[index];
      if (char === '\\') { index++; continue; }
      if (char === '{') braces++;
      else if (char === '}') braces = Math.max(0, braces - 1);
      else if (char === '(') parentheses++;
      else if (char === ')') parentheses = Math.max(0, parentheses - 1);
      else if (char === '[') brackets++;
      else if (char === ']') brackets = Math.max(0, brackets - 1);
      else if (char === ',' && braces === 0 && parentheses === 0 && brackets === 0) {
        parts.push(source.slice(start, index).trim());
        start = index + 1;
      }
    }
    parts.push(source.slice(start).trim());
    return parts;
  }

  function linearForm(node, variables, engine) {
    const zero = () => engine.box(0);
    const one = () => engine.box(1);
    const constant = value => ({ constant: value, coefficients: variables.map(() => zero()) });
    const combine = (left, right, op) => ({
      constant: engine.box([op, left.constant.json, right.constant.json]).evaluate().simplify(),
      coefficients: left.coefficients.map((value, index) => engine.box([op, value.json, right.coefficients[index].json]).evaluate().simplify())
    });
    const scale = (form, factor, op = 'Multiply') => ({
      constant: engine.box([op, form.constant.json, factor.json]).evaluate().simplify(),
      coefficients: form.coefficients.map(value => engine.box([op, value.json, factor.json]).evaluate().simplify())
    });
    const visit = value => {
      if (typeof value === 'string' && variables.includes(value)) {
        const form = constant(zero());
        form.coefficients[variables.indexOf(value)] = one();
        return form;
      }
      if (!Array.isArray(value)) return constant(engine.box(value).evaluate().simplify());
      const operator = value[0], args = value.slice(1);
      if (operator === 'Add' && args.length) {
        const forms = args.map(visit);
        if (forms.some(form => !form)) return null;
        return forms.slice(1).reduce((form, next) => combine(form, next, 'Add'), forms[0]);
      }
      if (operator === 'Subtract' && args.length === 2) {
        const left = visit(args[0]), right = visit(args[1]);
        return left && right ? combine(left, right, 'Subtract') : null;
      }
      if (operator === 'Negate' && args.length === 1) {
        const form = visit(args[0]);
        return form ? scale(form, engine.box(-1)) : null;
      }
      if (operator === 'Multiply' && args.length) {
        let coefficient = engine.box(1), variableForm = null;
        for (const child of args) {
          const form = visit(child);
          if (!form) return null;
          const hasVariables = form.coefficients.some(item => !isZero(item));
          if (hasVariables) {
            if (variableForm) return null;
            variableForm = form;
          } else coefficient = engine.box(['Multiply', coefficient.json, form.constant.json]).evaluate().simplify();
        }
        return variableForm ? scale(variableForm, coefficient) : constant(coefficient);
      }
      if (operator === 'Divide' && args.length === 2) {
        const numerator = visit(args[0]), denominator = visit(args[1]);
        if (!numerator || !denominator || denominator.coefficients.some(item => !isZero(item)) || isZero(denominator.constant)) return null;
        return scale(numerator, denominator.constant, 'Divide');
      }
      if (operator === 'Power' && args.length === 2) {
        const base = visit(args[0]), exponent = args[1];
        if (!base) return null;
        const hasVariables = base.coefficients.some(item => !isZero(item));
        if (!hasVariables) return constant(engine.box(value).evaluate().simplify());
        const exponentValue = engine.box(exponent).evaluate().simplify();
        if (isZero(engine.box(['Subtract', exponentValue.json, 1]).evaluate().simplify())) return base;
        if (isZero(exponentValue)) return constant(one());
        return null;
      }
      // Constant functions and named constants are safe coefficients. A
      // function/operator that contains an unknown variable is nonlinear (or
      // outside this linear-system solver) and is deliberately rejected.
      const boxed = engine.box(value);
      if (freeVariables(boxed).some(variable => variables.includes(variable))) return null;
      return constant(boxed.evaluate().simplify());
    };
    return visit(node);
  }

  function solveLinearSystem(source, engine) {
    const normalized = normalizeLatex(source);
    if (!normalized) return { status: 'invalid', error: 'Could not read the simultaneous equations.' };
    const equations = splitEquationSystem(normalized);
    if (equations.length < 2 || equations.some(part => !part)) return null;
    const parsedEquations = [];
    const variableSet = new Set();
    for (const equation of equations) {
      const equalsAt = equation.indexOf('=');
      if (equalsAt <= 0 || equalsAt !== equation.lastIndexOf('=' ) || equalsAt === equation.length - 1) {
        return { status: 'invalid', error: 'Separate complete equations with commas, for example 2x+2y=25, 2x-2y=20.' };
      }
      const left = engine.parse(equation.slice(0, equalsAt));
      const right = engine.parse(equation.slice(equalsAt + 1));
      if (!left || !right || left.isValid === false || right.isValid === false || left.isError || right.isError) {
        return { status: 'invalid', error: 'One of the simultaneous equations could not be parsed.' };
      }
      const residual = engine.box(['Subtract', left.json, right.json]).evaluate().simplify();
      for (const variable of freeVariables(residual)) variableSet.add(variable);
      parsedEquations.push(residual);
    }
    const variables = Array.from(variableSet).sort();
    if (!variables.length) return { status: 'unsupported', error: 'These equations contain no variables to solve.' };
    if (variables.length > 6 || equations.length > 8) return { status: 'unsupported', error: 'Auto Solve supports systems with up to 6 variables and 8 equations.' };
    if (equations.length < variables.length) return { status: 'unsupported', error: `This system has ${equations.length} equation(s) for ${variables.length} variables, so it does not determine a unique solution.` };

    const matrix = [];
    for (const residual of parsedEquations) {
      const form = linearForm(residual.json, variables, engine);
      if (!form) return { status: 'unsupported', error: 'This simultaneous-equation action currently supports linear equations only.' };
      matrix.push([...form.coefficients, engine.box(['Negate', form.constant.json]).evaluate().simplify()]);
    }

    let pivotRow = 0;
    const pivotRows = Array(variables.length).fill(-1);
    for (let column = 0; column < variables.length && pivotRow < matrix.length; column++) {
      let selected = pivotRow;
      while (selected < matrix.length && isZero(matrix[selected][column])) selected++;
      if (selected === matrix.length) continue;
      [matrix[pivotRow], matrix[selected]] = [matrix[selected], matrix[pivotRow]];
      const pivot = matrix[pivotRow][column];
      matrix[pivotRow] = matrix[pivotRow].map(value => engine.box(['Divide', value.json, pivot.json]).evaluate().simplify());
      for (let row = 0; row < matrix.length; row++) {
        if (row === pivotRow) continue;
        const factor = matrix[row][column];
        if (isZero(factor)) continue;
        matrix[row] = matrix[row].map((value, index) => engine.box(['Subtract', value.json,
          engine.box(['Multiply', factor.json, matrix[pivotRow][index].json]).evaluate().simplify().json
        ]).evaluate().simplify());
      }
      pivotRows[column] = pivotRow++;
    }

    for (const row of matrix) {
      if (row.slice(0, variables.length).every(isZero) && !isZero(row[variables.length])) {
        return { status: 'unsupported', error: 'These equations are inconsistent and have no common solution.' };
      }
    }
    if (pivotRows.some(index => index < 0)) return { status: 'unsupported', error: 'These equations do not determine one unique value for every variable.' };

    const solutions = variables.map((_variable, index) => matrix[pivotRows[index]][variables.length]);
    if (solutions.some(solution => !solution || solution.isError || solution.isValid === false || freeVariables(solution).length)) {
      return { status: 'unsupported', error: 'The system did not produce a finite exact solution.' };
    }
    const substitutions = Object.fromEntries(variables.map((variable, index) => [variable, solutions[index]]));
    if (!parsedEquations.every(residual => isZero(residual.subs(substitutions).evaluate().simplify()))) {
      return { status: 'unsupported', error: 'The proposed simultaneous solution failed verification.' };
    }
    return {
      status: 'success', operation: 'solve-system',
      resultLatex: variables.map((variable, index) => `${variable}=${solutions[index].latex}`).join(',\\;'),
      resultPlainText: variables.map((variable, index) => `${variable}=${solutions[index].toString()}`).join(', '),
      exactness: 'exact', units: null, steps: [], checks: ['Every solution was substituted back into every equation.'], warnings: [], error: null
    };
  }

  function polynomialResult(expr, engine, kind) {
    const vars = freeVariables(expr);
    if (vars.length !== 1) return failure('polynomial-variable-count', 'Use a polynomial in exactly one variable.');
    const variable = vars[0], degree = polyDegree(expr.json, variable);
    if (!Number.isInteger(degree) || degree < 1 || degree > 4) return failure('polynomial-degree', 'Only polynomial degrees 1 through 4 are supported.');
    if (kind === 'factor' || kind === 'midt') {
      if (degree !== 2) return failure('factor-degree', 'Middle-term factoring supports quadratic polynomials only.');
      const roots = verifiedRoots(expr, variable);
      const lead = polynomialCoefficient(expr, variable, 2, engine);
      if (!roots || ![1,2].includes(roots.length) || isZero(lead)) return failure('factor-unsupported', 'This quadratic has no verified exact factor form.');
      if (roots.length === 1) roots.push(roots[0]);
      const left = ['Add', variable, engine.box(['Negate', roots[0].json]).simplify().json];
      const right = ['Add', variable, engine.box(['Negate', roots[1].json]).simplify().json];
      const factorTree = lead.json === 1 ? ['Multiply', left, right] : ['Multiply', lead.json, left, right];
      const factors = engine.box(factorTree, { canonical: false });
      const expanded = engine.box(['Expand', factors]).evaluate().simplify();
      const residual = engine.box(['Subtract', expanded.json, expr.simplify().json]).simplify();
      let verified = isZero(residual);
      if (!verified) {
        // Some exact radical cross terms do not combine in CE's Expand pass.
        // Verify all three polynomial coefficients symbolically instead.
        const sumRoots = engine.box(['Add', roots[0].json, roots[1].json]).simplify();
        const productRoots = engine.box(['Multiply', roots[0].json, roots[1].json]).simplify();
        const expected = [
          engine.box(['Multiply', lead.json, productRoots.json]).evaluate().simplify(),
          engine.box(['Negate', engine.box(['Multiply', lead.json, sumRoots.json]).json]).evaluate().simplify(),
          lead
        ];
        verified = [0,1,2].every(degree => isZero(engine.box(['Subtract', expected[degree].json, polynomialCoefficient(expr, variable, degree, engine).json]).evaluate().simplify()));
      }
      if (!verified) return failure('factor-verification', 'The proposed factors did not expand back to the original polynomial.');
      return { status: 'ok', success: true, resultLatex: factors.latex, outputLatex: factors.latex, operation: 'factor', warnings: [] };
    }
    const roots = verifiedRoots(expr, variable) || rationalPolynomialRoots(expr, variable, degree, engine)
      || (degree === 3 ? cubicFormulaRoots(expr, variable, engine) : null);
    if (!roots) return failure('roots-unsupported', 'The engine could not verify exact roots for this polynomial.');
    const output = roots.map(value => canonicalizeRootLatex(engine.box(['Equal', variable, value.json], { canonical: false }).latex)).join(',\\;');
    return { status: 'ok', success: true, resultLatex: output, outputLatex: output, operation: 'roots', warnings: [] };
  }

  function evaluate({ latex, context = {}, intent = 'auto', mode = null, settings = {}, engine = getComputeEngine() } = {}) {
    if (!engine) return failure('engine-unavailable', 'The math engine is not ready.');
    if (typeof latex !== 'string' || !latex.trim() || latex.length > MAX_INPUT) return failure('invalid-input', 'The expression is empty or too long.');
    if (!INTENTS.has(intent)) return failure('unsupported-intent', 'This operation is not supported.');
    let source = normalizeLatex(latex);
    if (!source || /\\(?:html|href|class|style|error|placeholder)\b/.test(source)) return failure('unsupported-latex', 'This input contains unsupported MathLive markup.');
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(source)) return failure('invalid-input', 'The expression contains unsupported control characters.');
    // A zero denominator has no value; report it instead of an empty or
    // infinite result.
    if (/\\frac\s*\{[\s\S]*?\}\s*\{\s*0\s*\}/.test(source) || /\/\s*0(?![0-9.])/.test(source)) return failure('division-by-zero', 'Undefined: division by zero');
    const plainText = proseCheckText(source);
    // x, y, and z written together are conventional implicit multiplication
    // (xy, xz, xyz), not prose. Keep the prose guard for other word-like runs.
    const proseCandidate = plainText.replace(/\b[xyz]{2,3}\b/g, '');
    if (/[A-Za-z]{2,}/.test(proseCandidate)) return failure('text-in-math', 'This line contains ordinary text rather than one isolated math expression.');
    if ([...source.matchAll(/\^\s*\{?\s*(\d+)/g)].some(x => Number(x[1]) > 128)) return failure('resource-limit', 'Exponent exceeds the safe calculation limit.');
    if ([...source.matchAll(/(?:^|[^\d])(\d+)\s*!/g)].some(x => Number(x[1]) > 170)) return failure('resource-limit', 'Factorial exceeds the safe calculation limit.');
    const resultMode = mode || (intent === 'decimal' || settings.mode === 'decimal' || settings.decimals === true ? 'decimal' : 'exact');
    if (!['exact','decimal'].includes(resultMode)) return failure('unsupported-mode', 'Choose exact or decimal mode.');
    const previousAngle = engine.angularUnit;
    const previousPrecision = engine.precision;
    let inequalityFailure = null;
    try {
      // Exact inequality solving happens before the generic relation path.
      // When it cannot solve, the normal simplification still runs and the
      // reason is carried back for analyze() to surface as a warning.
      if (intent === 'auto' && parseInequality(source)) {
        const solved = solveInequality(source, engine);
        if (solved?.status === 'ok') {
          return { status: 'ok', success: true, resultLatex: solved.resultLatex, outputLatex: solved.resultLatex, operation: 'solve-inequality', warnings: [] };
        }
        inequalityFailure = solved?.error || null;
      }
      // Limits of trigonometric functions are mathematical limits, so they
      // use radians unless the expression explicitly says degrees.
      const isLimit = /\\lim(?![A-Za-z])/.test(source);
      engine.angularUnit = isLimit
        ? (/\\circ/.test(source) ? 'deg' : 'rad')
        : settings.angleUnit || (settings.exactTrig === false || /\\pi/.test(source) && !/\\circ/.test(source) ? 'rad' : 'deg');
      if (isLimit) {
        const limit = parseLimit(source);
        if (limit) {
          const parsedLimit = engine.parse(source);
          let limitLatex = '';
          if (parsedLimit && parsedLimit.isValid !== false && !parsedLimit.isError) {
            const exact = engine.box(parsedLimit.json).evaluate().simplify();
            if (exact && exact.isValid !== false && !exact.isError) limitLatex = String(exact.latex || '');
          }
          // Compute Engine can leave a limit unevaluated. Fall back to a
          // verified two-sided numeric approach before giving up.
          if (!limitLatex || /\\lim(?![A-Za-z])/.test(limitLatex)) limitLatex = numericLimit(limit, engine) || '';
          if (!limitLatex) return failure('limit-unsupported', `The limit as ${limit.variable} approaches ${limit.targetLatex} could not be evaluated safely.`);
          if (resultMode === 'decimal') {
            const numeric = Number(engine.parse(limitLatex)?.N().valueOf());
            if (Number.isFinite(numeric)) limitLatex = roundDecimalString(String(numeric), settings.decimalPlaces ?? 2) ?? limitLatex;
          }
          return { status: 'ok', success: true, resultLatex: limitLatex, outputLatex: limitLatex, operation: 'limit', warnings: [] };
        }
      }
      // MathLive's derivative syntax is parsed by Compute Engine as a D node,
      // which can accidentally capture the following + terms. Resolve the
      // explicitly bracketed finite sum from the source before parsing the
      // complete expression so the derivative stays scoped to its brackets.
      const scopedDerivative = expandFiniteSumDerivative(latex, engine);
      if (scopedDerivative) source = normalizeLatex(scopedDerivative);
      if (!source) return failure('unsupported-latex', 'This input contains unsupported MathLive markup.');
      let operation = 'simplify';
      const inline = parseDefinition(source);
      const call = inline?.call || parseCall(source);
      if (inline && !call) return failure('function-definition-only', 'A function definition needs a call to produce a result.');
      if (call) {
        const definition = inline?.definition || contextDefinition(context, call.name);
        if (definition && typeof definition.variable === 'string' && typeof definition.bodyLatex === 'string') {
          const replaced = substitute(definition.bodyLatex, definition.variable, call.argument);
          if (!replaced) return failure('function-parameter', 'Only a single-letter function parameter is supported.');
          source = replaced;
          operation = 'function';
        }
      } else {
        // Note functions such as f(x)=x^2+3x are inlined before parsing so a
        // derivative or integral sees the actual body, not f'(x).
        source = expandContextFunctions(source, context);
      }
      const parsed = engine.parse(source);
      if (!parsed || parsed.isValid === false || parsed.isError) return failure('parse-error', 'Could not parse this MathLive expression.');
      if (parsed.json === 'ComplexInfinity' || (Array.isArray(parsed.json) && JSON.stringify(parsed.json).includes('ComplexInfinity'))) {
        return failure('division-by-zero', 'Undefined: division by zero');
      }
      let parsedTree = resolveNumericRatios(parsed.json, engine);
      if (Array.isArray(parsedTree) && parsedTree[0] === 'D' && Array.isArray(parsedTree[1]) && parsedTree[1][0] === 'Sum') {
        const expandedSum = engine.box(parsedTree[1]).evaluate().simplify();
        const derivative = expandedSum?.isValid === false ? null : differentiateTree(expandedSum?.json, parsedTree[2]);
        if (derivative !== null) parsedTree = engine.box(derivative).evaluate().simplify().json;
      }
      const parsedEquation = Array.isArray(parsedTree) && ['Equal','Equivalent'].includes(parsedTree[0]);
      const expr = parsedEquation ? engine.box(parsedTree) : engine.box(parsedTree).evaluate();
      if (!expr || expr.isValid === false || expr.isError) return failure('parse-error', 'Could not parse this MathLive expression.');
      if ((intent === 'factor' || intent === 'midt' || intent === 'roots' || intent === 'polyn')) {
        const polynomial = Array.isArray(expr.json) && ['Equal','Equivalent'].includes(expr.json[0])
          ? engine.box(['Subtract', expr.json[1], expr.json[2]]).simplify() : expr;
        return polynomialResult(polynomial, engine, ['factor','midt'].includes(intent) ? 'factor' : 'roots');
      }
      if (Array.isArray(expr.json) && ['Equal','Equivalent'].includes(expr.json[0])) {
        const eq = equationResult(expr, engine, resultMode, settings);
        if (!eq?.result || !eq.result.trim()) return failure('equation-unsupported', 'No safe simplification or solution was found.');
        if (eq.operation === 'equation' && eq.result.replace(/\s/g, '') === source.replace(/\s/g, '')) return failure('no-change', 'No meaningful equation simplification or solution was found.');
        return { status: 'ok', success: true, resultLatex: eq.result, outputLatex: eq.result, operation: eq.operation, warnings: [] };
      }
      let simplified = expr.simplify();
      if (!simplified || simplified.isValid === false || simplified.isError) return failure('compute-error', 'The expression could not be simplified safely.');
      if (settings.expand && settings.expand !== 'none' && source.length <= 240 && freeVariables(expr).length) {
        const expanded = engine.box(['Expand', simplified]).evaluate().simplify();
        const residual = engine.box(['Subtract', expanded.json, simplified.json]).simplify();
        const expandedLatex = String(expanded?.latex || '');
        if (expanded?.isValid !== false && isZero(residual) && expandedLatex.length <= MAX_OUTPUT && (settings.expand === 'long' || expandedLatex.length < source.length)) simplified = expanded;
      }
      let output = simplified.latex;
      if (resultMode === 'decimal') {
        const numeric = numericLatex(simplified, engine, settings.decimalPlaces ?? 2);
        if (numeric !== null) output = numeric;
        else if (freeVariables(simplified).length === 0) return failure('decimal-unavailable', 'No finite decimal result is available.');
      }
      output = String(output || '').trim();
      if (!output || output.length > MAX_OUTPUT || /\\(?:error|placeholder)\b/.test(output) || /(?:NaN|Infinity|\\(?:infty|tilde\\infty))/.test(output)) return failure('invalid-result', 'The engine did not produce a finite, safe MathLive result.');
      // An integral result must be the evaluated antiderivative or value, not
      // an unevaluated integral still carrying its differential.
      if (integralBounds(source) && (/\\int(?![A-Za-z])/.test(output) || /\\mathrm\s*\{\s*d\s*\}/.test(output) || /(?:^|[^A-Za-z])d\s*[A-Za-z]\s*$/.test(output))) {
        return failure('integral-unsupported', 'The integral could not be evaluated to a clean verified result.');
      }
      if (output.replace(/\s/g, '') === source.replace(/\s/g, '') && operation !== 'function' && !/\\ratio\b/.test(latex)) return failure('no-change', 'No meaningful simplification was found.');
      if (operation === 'simplify' && freeVariables(simplified).length === 0) operation = resultMode === 'decimal' ? 'decimal' : 'arithmetic';
      return { status: 'ok', success: true, resultLatex: output, outputLatex: output, operation, warnings: [], contextUsed: operation === 'function', ...(inequalityFailure ? { inequalityError: inequalityFailure } : {}) };
    } catch (error) {
      return { ...failure('compute-error', 'The expression could not be evaluated safely.'), detail: String(error?.message || error).slice(0, 240) };
    } finally {
      engine.angularUnit = previousAngle;
      engine.precision = previousPrecision;
    }
  }

  function classifyTopic(expression, normalized) {
    const raw = String(expression || '').toLowerCase();
    if (/\\(?:sin|cos|tan|arcsin|arccos|arctan)\b|\\pi|°|\\circ/.test(raw)) return { topic: 'trigonometry', confidence: 0.98 };
    if (/\b(mean|median|mode|frequency|probability|sample space|range of data)\b/.test(raw)) return { topic: 'statistics-probability', confidence: 0.99 };
    if (/\b(slope|midpoint|intercept|coordinate|gradient|distance between points)\b/.test(raw)) return { topic: 'coordinate-geometry', confidence: 0.99 };
    if (/\b(triangle|circle|quadrilateral|polygon|perimeter|area|volume|angle|parallel|similarity)\b/.test(raw)) return { topic: 'geometry', confidence: 0.99 };
    if (/\b(speed|velocity|acceleration|force|mass|weight|work|energy|power|pressure|density|heat|wave|sound|electricity|current|voltage|resistance|optics|joule|newton|\d+\s*(?:m\/s|km\/h|kg|N|J|W|Pa|V|A|Ω))\b/i.test(raw)) return { topic: 'physics', confidence: 0.99 };
    if (/\\(?:frac|ratio)\b/.test(raw) || normalized && !/[A-Za-z=]/.test(normalized)) return { topic: 'arithmetic', confidence: 0.94 };
    if (normalized && /[A-Za-z]/.test(normalized)) return { topic: /\\(?:sin|cos|tan)\b/.test(normalized) ? 'trigonometry' : 'algebra', confidence: 0.9 };
    if (normalized && /=/.test(normalized)) return { topic: 'algebra', confidence: 0.85 };
    return { topic: 'arithmetic', confidence: normalized ? 0.82 : 0.35 };
  }

  function evaluateSeries({ expression, operation, index, context = {}, settings = {}, engine = getComputeEngine() } = {}) {
    if(!engine||typeof expression!=='string'||!expression.trim())return {status:'invalid',error:'Enter a sequence term before the command.'};
    const raw=expression.replace(/\\left\s*/g,'').replace(/\\right\s*/g,'').replace(/\s+/g,'');
    const dots=raw.match(/\\(?:ldots|dots|cdots)|…|⋯|\.{2,}/g)||[];
    const success=(latex,checks=[])=>latex?{status:'success',resultLatex:latex,resultPlainText:latex,exactness:'exact',units:null,steps:[],checks,warnings:[],error:null}:{status:'unsupported',error:'The series result could not be simplified safely.'};
    if(dots.length){
      const token=/\\(?:ldots|dots|cdots)|…|⋯|\.{2,}/g;
      const dot=token.exec(raw); const before=raw.slice(0,dot.index), after=raw.slice(dot.index+dot[0].length);
      if(/^\.{2}$/.test(dot[0]))return {status:'invalid',error:'A series needs at least three dots (…) to mark omitted terms. Two dots are not enough to identify a series.'};
      if(dots.length!==1)return {status:'invalid',error:'Use one ellipsis to mark the omitted terms in a series.'};
      const finiteEndpoint=/^\+n(?:\+.*)?$/i.test(after);
      const tail=finiteEndpoint?after.replace(/^\+n/i,''):after;
      if(tail)return {status:'invalid',error:'Put the ellipsis between the displayed starting terms and the endpoint; extra terms after the endpoint are ambiguous.'};
      const pieces=before.split('+').filter(Boolean);
      if(pieces.length<2)return {status:'invalid',error:'Show at least two starting terms before the ellipsis so the series pattern can be identified.'};
      const vals=[];
      for(const p of pieces){
        const parsed=engine.parse(normalizeLatex(p)||p)?.simplify?.();
        const num=Number(parsed?.N?.().valueOf?.() ?? parsed?.valueOf?.());
        if(!parsed||!Number.isFinite(num))return {status:'unsupported',error:'Series classification needs numeric displayed starting terms.'};
        vals.push({latex:parsed.latex,num});
      }
      let kind=null, a=vals[0].num, d=vals.length>1?vals[1].num-vals[0].num:NaN, ratio=vals.length>1?vals[1].num/vals[0].num:NaN;
      const close=(x,y)=>Number.isFinite(x)&&Math.abs(x-y)<1e-10*Math.max(1,Math.abs(x),Math.abs(y));
      if(vals.length>=3&&vals.every(v=>close(v.num,a)))kind='constant';
      else if(vals.length>=3&&vals.slice(2).every((v,i)=>close(v.num,vals[i+1].num+d)))kind='arithmetic';
      if(vals.length>=3&&vals[0].num!==0&&vals.slice(2).every((v,i)=>close(v.num,vals[i+1].num*ratio)))kind=kind&&kind!=='constant'?'ambiguous':kind||'geometric';
      if(!kind)return {status:'unsupported',error:'The displayed terms do not establish a unique arithmetic or geometric pattern. Show at least three terms that follow one pattern.'};
      if(kind==='ambiguous')return {status:'unsupported',error:'These starting terms fit both arithmetic and geometric patterns. Add more terms to identify the series.'};
      if(kind==='constant'){
        if(operation==='term')return success(vals[0].latex);
        if(!Number.isFinite(index)&&a!==0)return {status:'unsupported',error:'An infinite constant series diverges unless every term is zero.'};
        return success(Number.isFinite(index)?engine.parse(`${index}*(${vals[0].latex})`)?.simplify?.()?.latex:'0');
      }
      if(kind==='arithmetic'){
        if(!Number.isFinite(index))return {status:'unsupported',error:'An infinite arithmetic series diverges unless its common difference is zero; its infinite sum does not exist.'};
        if(operation==='term')return success(engine.parse(`${vals[0].latex}+(${index}-1)*(${vals[1].latex}-(${vals[0].latex}))`)?.simplify?.()?.latex);
        return success(engine.parse(`${index}/2*(2*(${vals[0].latex})+(${index}-1)*(${vals[1].latex}-(${vals[0].latex})))`)?.simplify?.()?.latex);
      }
      if(operation==='term')return success(engine.parse(`(${vals[0].latex})*(${ratio})^${index-1}`)?.simplify?.()?.latex);
      if(!Number.isFinite(index)){
        if(Math.abs(ratio)>=1)return {status:'unsupported',error:`The infinite geometric series diverges because |r| = ${Math.abs(ratio)} is not less than 1.`};
        return success(engine.parse(`(${vals[0].latex})/(1-(${ratio}))`)?.simplify?.()?.latex,['Geometric infinite sum formula: S∞ = a/(1−r), valid because |r|<1.']);
      }
      return success(engine.parse(`(${vals[0].latex})*(1-(${ratio})^${index})/(1-(${ratio}))`)?.simplify?.()?.latex);
    }
    const termAt=n=>{
      const term=expression.replace(/(?<![A-Za-z])n(?![A-Za-z0-9_])/g,String(n));
      const result=evaluate({latex:term,context,settings,engine});
      if(result.status==='ok'&&result.resultLatex)return result.resultLatex;
      const normalized=normalizeLatex(term);
      const parsed=normalized&&engine.parse(normalized);
      const simplified=parsed?.simplify?.();
      if(simplified)return simplified.latex;
      throw new Error(result.explanation||'Could not evaluate this sequence term.');
    };
    try {
      if(operation==='term'){
        const result=termAt(index);
        return {status:'success',resultLatex:result,resultPlainText:result,exactness:'exact',units:null,steps:[],checks:[],warnings:[],error:null};
      }
      if(Number.isFinite(index)){
        const terms=Array.from({length:index},(_,i)=>termAt(i+1));
        const sum=terms.length===1?terms[0]:terms.map(term=>`(${term})`).join('+');
        const result=engine.parse(sum)?.simplify?.();
        if(!result)return {status:'unsupported',error:'The finite series sum could not be simplified safely.'};
        const latex=result.latex;
        return {status:'success',resultLatex:latex,resultPlainText:latex,exactness:'exact',units:null,steps:[],checks:[],warnings:[],error:null};
      }
      const normalized=normalizeLatex(expression)?.replace(/\s+/g,'');
      const geometric=normalized?.match(/^\\frac\{([+-]?\d+)\}\{(\d+)\^n\}$/);
      if(!geometric||Number(geometric[2])<=1)return {status:'unsupported',error:'Infinite sums are currently supported only for verified convergent geometric terms such as 1/2^n.'};
      const numerator=geometric[1], denominator=String(Number(geometric[2])-1);
      const latex=engine.parse(`\\frac{${numerator}}{${denominator}}`)?.simplify?.().latex;
      if(!latex)return {status:'unsupported',error:'The geometric sum could not be simplified safely.'};
      return {status:'success',resultLatex:latex,resultPlainText:latex,exactness:'exact',units:null,steps:[],checks:['Geometric series convergence verified because the common ratio has absolute value less than 1.'],warnings:[],error:null};
    }catch(error){return {status:'unsupported',error:error.message||'The sequence could not be evaluated.'};}
  }

  function structuredAnalyzeFailure(status, topic, error, warnings = []) {
    return { status, topic, detectedIntent: null, confidence: 0, actions: [], warnings, error: error || null };
  }

  function analyze({ expression, sourceFormat = 'mathlive-latex', context = {}, settings = {}, engine = getComputeEngine() } = {}) {
    if (sourceFormat !== 'mathlive-latex') return structuredAnalyzeFailure('unsupported', 'unknown', 'Only MathLive LaTeX input is supported.');
    if (typeof expression !== 'string' || !expression.trim() || expression.length > MAX_INPUT) return structuredAnalyzeFailure('invalid', 'unknown', 'The expression is empty or too long.');
    if (!context || typeof context !== 'object' || Array.isArray(context)) return structuredAnalyzeFailure('invalid', 'unknown', 'The calculation context must be an object.');
    if (!engine) return structuredAnalyzeFailure('unsupported', 'unknown', 'The math engine is not ready.');

    const normalized = normalizeLatex(expression);
    const classification = classifyTopic(expression, normalized);
    const topic = classification.topic;
    const system = typeof normalized === 'string' ? splitEquationSystem(normalized) : [];
    if (system.length > 1) {
      const solved = solveLinearSystem(expression, engine);
      if (!solved || solved.status !== 'success') {
        return structuredAnalyzeFailure(solved?.status || 'unsupported', 'algebra', solved?.error || 'The simultaneous equations could not be solved safely.');
      }
      return {
        status: 'ready', topic: 'algebra', detectedIntent: 'equation.system.solve.exact', confidence: 1,
        actions: [{
          id: 'equation.system.solve.exact', label: 'Solve simultaneous equations',
          description: 'Solve the comma-separated linear equations together and verify the result.',
          resultType: 'equation-system-solution', preview: solved.resultLatex,
          exactness: 'exact', units: null, stepsAvailable: false
        }],
        warnings: [], error: null
      };
    }
    const integral = typeof normalized === 'string' && !/(^|[^\\])=/.test(normalized) ? integralBounds(normalized) : null;
    if (integral) {
      const exact = evaluate({ latex: expression, context, intent: 'auto', mode: 'exact', settings, engine });
      const integralActions = [];
      if (exact.status === 'ok' && exact.resultLatex) {
        if (integral.definite) {
          integralActions.push({
            id: 'integral.definite', label: 'Evaluate Definite Integral',
            description: 'Evaluate the definite integral between its bounds.',
            resultType: 'number-or-expression', preview: exact.resultLatex,
            exactness: 'exact', units: null, stepsAvailable: false
          });
          const decimal = evaluate({ latex: expression, context, intent: 'auto', mode: 'decimal', settings, engine });
          if (decimal.status === 'ok' && decimal.resultLatex && decimal.resultLatex !== exact.resultLatex) {
            integralActions.push({
              id: 'integral.definite.decimal', label: 'Decimal Approximation',
              description: 'Approximate the definite integral as a decimal.',
              resultType: 'decimal', preview: decimal.resultLatex,
              exactness: 'approximate', units: null, stepsAvailable: false
            });
          }
        } else {
          integralActions.push({
            id: 'integral.indefinite', label: 'Integrate',
            description: 'Find the antiderivative symbolically.',
            resultType: 'expression', preview: exact.resultLatex,
            exactness: 'exact', units: null, stepsAvailable: false
          });
        }
      }
      if (integralActions.length) {
        return {
          status: integralActions.length === 1 ? 'ready' : 'ambiguous', topic,
          detectedIntent: integralActions.length === 1 ? integralActions[0].id : null,
          confidence: classification.confidence, actions: integralActions, warnings: [], error: null
        };
      }
      const reason = exact.reason || 'integral-unsupported';
      const status = ['invalid-input','parse-error','text-in-math','resource-limit'].includes(reason) ? 'invalid' : 'unsupported';
      return structuredAnalyzeFailure(status, topic, exact.explanation || 'No verified action is available for this integral.', exact.warnings || []);
    }
    const actions = [];
    const probes = [
      { intent: 'auto', mode: 'exact', fallbackId: 'expression.simplify.exact', label: 'Simplify exactly', description: 'Simplify while preserving exact values.', exactness: 'exact' },
      { intent: 'auto', mode: 'decimal', fallbackId: 'expression.simplify.decimal', label: 'Approximate as a decimal', description: 'Calculate a decimal using the configured precision.', exactness: 'approximate' },
      { intent: 'factor', mode: 'exact', fallbackId: 'polynomial.factor', label: 'Factor polynomial', description: 'Factor a supported one-variable polynomial.', exactness: 'exact' },
      { intent: 'roots', mode: 'exact', fallbackId: 'polynomial.roots', label: 'Find polynomial roots', description: 'Find and verify roots of a supported polynomial.', exactness: 'exact' }
    ];
    let firstFailure = null;
    let inequalityWarning = null;
    const seen = new Set();
    for (const probe of probes) {
      const result = evaluate({ latex: expression, context, intent: probe.intent, mode: probe.mode, settings, engine });
      if (result.inequalityError) inequalityWarning = result.inequalityError;
      if (result.status !== 'ok' || !result.resultLatex) { firstFailure ||= result; continue; }
      if (probe.mode === 'decimal' && actions.some(action => action.preview === result.resultLatex)) continue;
      let id = probe.fallbackId;
      let label = probe.label;
      let description = probe.description;
      let resultType = /roots/.test(probe.intent) ? 'roots' : probe.intent === 'factor' ? 'factors' : 'expression';
      if (probe.intent === 'auto' && result.operation === 'solve-inequality') {
        id = 'inequality.solve.exact';
        label = 'Solve inequality';
        description = 'Solve the inequality exactly and return its solution intervals.';
        resultType = 'inequality-solution';
      } else if (probe.intent === 'auto' && result.operation === 'function') {
        id = probe.mode === 'decimal' ? 'function.evaluate.decimal' : 'function.evaluate.exact';
        label = probe.mode === 'decimal' ? 'Evaluate function approximately' : 'Evaluate function exactly';
        description = 'Substitute the supplied argument into the function definition.';
        resultType = 'number-or-expression';
      } else if (probe.intent === 'auto' && ['solve-equation','identity','contradiction','equation'].includes(result.operation)) {
        id = result.operation === 'solve-equation'
          ? `equation.solve.${probe.mode}`
          : `equation.simplify.${probe.mode}`;
        label = result.operation === 'solve-equation'
          ? (probe.mode === 'decimal' ? 'Solve approximately' : 'Solve exactly')
          : (probe.mode === 'decimal' ? 'Simplify equation approximately' : 'Simplify equation');
        description = result.operation === 'solve-equation'
          ? 'Solve the equation for its single detected variable.'
          : 'Return an equivalent equation or identify an equation result.';
        resultType = result.operation === 'solve-equation' ? 'equation-solution' : 'equation';
      }
      if (seen.has(id)) continue;
      seen.add(id);
      actions.push({
        id, label, description, resultType, preview: result.resultLatex,
        exactness: probe.exactness, units: null, stepsAvailable: false
      });
    }

    if (!actions.length) {
      const reason = firstFailure?.reason || 'unsupported-expression';
      const unsupportedTopic = ['geometry','coordinate-geometry','statistics-probability','physics'].includes(topic);
      const status = unsupportedTopic ? 'unsupported' : ['invalid-input','parse-error','text-in-math','resource-limit'].includes(reason) ? 'invalid' : 'unsupported';
      const explanation = unsupportedTopic
        ? `The ${topic} module is not implemented yet.`
        : inequalityWarning || firstFailure?.explanation || 'No verified action is available for this expression.';
      const warnings = [...(firstFailure?.warnings || [])];
      if (inequalityWarning && !warnings.includes(inequalityWarning)) warnings.push(inequalityWarning);
      return structuredAnalyzeFailure(status, topic, explanation, warnings);
    }
    const detectedIntent = actions.length === 1 ? actions[0].id : null;
    return {
      status: actions.length === 1 ? 'ready' : 'ambiguous',
      topic, detectedIntent, confidence: classification.confidence,
      actions, warnings: inequalityWarning ? [inequalityWarning] : [], error: null
    };
  }

  // Isolate a graph's dependent variable only when the equation is provably
  // linear in it. Substitution at 0, 1, and 2 derives and verifies the exact
  // coefficient/constant without asking a general-purpose solver to guess.
  function solveForLinear({ expression, variable = 'y', engine = getComputeEngine() } = {}) {
    if (!engine || typeof expression !== 'string' || !expression.trim()) return { status:'invalid', error:'Enter an equation to rearrange.' };
    const source=normalizeLatex(expression).replace(/\\left|\\right/g,'');
    const match=source.match(/^\s*(.*?)\s*=\s*(.*?)\s*$/);
    if (!match || !match[1] || !match[2]) return { status:'invalid', error:'Enter an equation with an equals sign.' };
    try {
      const left=engine.parse(match[1]),right=engine.parse(match[2]);
      if (!left || !right || left.isValid===false || right.isValid===false || left.isError || right.isError) return { status:'invalid', error:'Could not parse the equation.' };
      const residual=engine.box(['Subtract',left.json,right.json]).evaluate().simplify();
      const at=value=>residual.subs({[variable]:engine.box(value)}).evaluate().simplify();
      const f0=at(0),f1=at(1),f2=at(2);
      const coefficient=engine.box(['Subtract',f1.json,f0.json]).evaluate().simplify();
      const expected=engine.box(['Add',engine.box(['Multiply',engine.box(2).json,coefficient.json]).json,f0.json]).evaluate().simplify();
      if (!isZero(engine.box(['Subtract',f2.json,expected.json]).evaluate())) return { status:'unsupported', error:`This equation is not linear in ${variable}; it cannot be plotted as a single y=f(x) curve.` };
      if (freeVariables(coefficient).includes(variable) || isZero(coefficient)) return { status:'unsupported', error:`The equation does not determine one unique ${variable} value.` };
      const solution=engine.box(['Divide',engine.box(['Negate',f0.json]).json,coefficient.json]).evaluate().simplify();
      if (!solution || solution.isError || solution.isValid===false || freeVariables(solution).includes(variable)) return { status:'unsupported', error:`Could not isolate ${variable} safely.` };
      const check=residual.subs({[variable]:solution}).evaluate().simplify();
      if (!isZero(check)) return { status:'unsupported', error:`The rearranged ${variable} equation failed verification.` };
      return { status:'ok', resultLatex:solution.latex, error:null };
    } catch (_) { return { status:'unsupported', error:`Could not rearrange this equation for ${variable}.` }; }
  }

  function compute({ expression, actionId, sourceFormat = 'mathlive-latex', context = {}, settings = {}, engine = getComputeEngine() } = {}) {
    if (actionId === 'inequality.solve.exact') {
      const source = typeof expression === 'string' ? normalizeLatex(expression) : null;
      const solved = source ? solveInequality(source, engine) : null;
      if (!solved || solved.status !== 'ok') {
        const message = solved?.error || 'Enter one inequality in a single variable.';
        return { status: solved?.status === 'unsupported' ? 'unsupported' : 'invalid', resultLatex: null, resultPlainText: null, exactness: 'exact', units: null, steps: [], checks: [], warnings: [message], error: message };
      }
      return {
        status: 'success', resultLatex: solved.resultLatex, resultPlainText: solved.resultLatex,
        exactness: 'exact', units: null, steps: [], checks: ['Solution intervals were tested against the original inequality.'],
        warnings: [], error: null
      };
    }
    const analysis = analyze({ expression, sourceFormat, context, settings, engine });
    if (!['ready','ambiguous'].includes(analysis.status)) {
      return { status: analysis.status, resultLatex: null, resultPlainText: null, exactness: null, units: null, steps: [], checks: [], warnings: analysis.warnings, error: analysis.error };
    }
    const action = analysis.actions.find(candidate => candidate.id === actionId);
    if (!action) return { status: 'unsupported', resultLatex: null, resultPlainText: null, exactness: null, units: null, steps: [], checks: [], warnings: [], error: 'Choose an action listed by analyze() for this expression.' };
    if (actionId === 'equation.system.solve.exact') return solveLinearSystem(expression, engine);
    const configuration = {
      'expression.simplify.exact': { intent: 'auto', mode: 'exact' },
      'expression.simplify.decimal': { intent: 'auto', mode: 'decimal' },
      'function.evaluate.exact': { intent: 'auto', mode: 'exact' },
      'function.evaluate.decimal': { intent: 'auto', mode: 'decimal' },
      'equation.simplify.exact': { intent: 'auto', mode: 'exact' },
      'equation.simplify.decimal': { intent: 'auto', mode: 'decimal' },
      'equation.solve.exact': { intent: 'auto', mode: 'exact' },
      'equation.solve.decimal': { intent: 'auto', mode: 'decimal' },
      'polynomial.factor': { intent: 'factor', mode: 'exact' },
      'polynomial.roots': { intent: 'roots', mode: 'exact' },
      'integral.indefinite': { intent: 'auto', mode: 'exact' },
      'integral.definite': { intent: 'auto', mode: 'exact' },
      'integral.definite.decimal': { intent: 'auto', mode: 'decimal' }
    }[actionId];
    const result = evaluate({ latex: expression, context, settings, engine, ...configuration });
    if (result.status !== 'ok' || !result.resultLatex) {
      const status = result.reason === 'invalid-result' ? 'domain-error' : ['invalid-input','parse-error','text-in-math'].includes(result.reason) ? 'invalid' : 'unsupported';
      return { status, resultLatex: null, resultPlainText: null, exactness: action.exactness, units: null, steps: [], checks: [], warnings: result.warnings || [], error: result.explanation || 'The selected action could not be completed.' };
    }
    let resultPlainText = result.resultLatex;
    try {
      const plain = engine.parse(result.resultLatex)?.toString?.();
      if (typeof plain === 'string' && plain && plain.length <= MAX_OUTPUT) resultPlainText = plain;
    } catch (_) {}
    const checks = ['factor','roots'].includes(result.operation) ? ['The polynomial result passed symbolic verification.'] : [];
    return {
      status: 'success', resultLatex: result.resultLatex, resultPlainText,
      exactness: action.exactness, units: null, steps: [], checks,
      warnings: result.warnings || [], error: null
    };
  }

  // Interpret graph input consistently: a y-free expression is y=f(x);
  // expressions/equations containing y are rearranged only when necessary.
  // Standalone letters in a graph row, ignoring command names and text
  // groups. Theta is treated as the ordinary variable x.
  function graphVariableLetters(text) {
    const cleaned = String(text || '')
      .replace(/\\(?:text|mathrm|mathit|mathbf|mathsf|mathtt|operatorname)\s*\{[^{}]*\}/g, ' ')
      .replace(/\\theta(?![A-Za-z])/g, ' x')
      .replace(/\\[A-Za-z]+/g, ' ');
    return [...cleaned.matchAll(/[A-Za-z]/g)].map(match => match[0]);
  }

  // Most frequent letter; ties go to the rightmost occurrence (t in v=u+at).
  function primaryGraphLetter(letters) {
    const stats = new Map();
    (letters || []).forEach((letter, index) => {
      const entry = stats.get(letter) || { count: 0, last: -1 };
      entry.count += 1; entry.last = index; stats.set(letter, entry);
    });
    return [...stats.entries()].sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last)[0]?.[0] || null;
  }

  // Same single rule as graph-line: the axis letter is the one used in a call,
  // raised to a power, multiplied by a neighbour, frequent and lowercase.
  function chooseGraphAxisLetter(text, candidates) {
    const list = [...new Set((candidates || []).filter(letter => /^[A-Za-z]$/.test(letter)))];
    if (!list.length) return null;
    const source = String(text || '');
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

  function renameGraphLetter(text, from, to) {
    if (!from || from === to) return String(text || '');
    // In LaTeX every letter is its own symbol (at means a·t), but command
    // names such as \sin and words like sin must keep their spelling.
    const reserved = new Set(['arcsin','arccos','arctan','sinh','cosh','tanh','sin','cos','tan','ln','log','exp','sqrt','abs','pi','theta']);
    const source = String(text || '');
    let out = '', i = 0;
    while (i < source.length) {
      if (source[i] === '\\') {
        const token = source.slice(i).match(/^\\[A-Za-z]+|^\\./)?.[0] || '\\';
        out += token; i += token.length; continue;
      }
      const word = source.slice(i).match(/^[A-Za-z]+/)?.[0];
      if (word) {
        out += reserved.has(word) ? word : [...word].map(letter => letter === from ? to : letter).join('');
        i += word.length; continue;
      }
      out += source[i++];
    }
    return out;
  }

  function prepareGraphFunction({ expression, engine = getComputeEngine() } = {}) {
    if (!engine || typeof expression !== 'string' || !expression.trim()) return { status:'invalid', error:'Enter a function or equation to graph.' };
    const normalized = normalizeLatex(expression);
    if (!normalized) return { status:'invalid', error:'Enter one math expression or equation.' };
    const originalSource = normalized.replace(/\\left\s*/g,'').replace(/\\right\s*/g,'').trim();
    const source = originalSource.replace(/\\theta(?![A-Za-z])/g, 'x');
    const eq=source.indexOf('=');
    if(eq!==-1&&source.indexOf('=',eq+1)!==-1)return {status:'invalid',error:'Use a single equals sign in a graph equation.'};
    const letters = graphVariableLetters(source);
    const hasX = letters.includes('x');
    const hasY = letters.includes('y');
    const normalize=latex=>String(latex||'').trim()
      .replace(/(?<!\\)\b(sin|cos|tan|arcsin|arccos|arctan)\s*\^\s*(\{[^{}]+\}|\d+)\s*(x|y|\([^()]+\))/gi,(_m,fn,power,arg)=>`(\\${fn}(${arg[0]==='('?arg.slice(1,-1):arg}))^${power}`)
      .replace(/\\(sin|cos|tan|arcsin|arccos|arctan)\s*\^\s*(\{[^{}]+\}|\d+)\s*(x|y|\\left\s*\([^()]+\\right\s*\)|\([^()]+\))/gi,(_m,fn,power,arg)=>`(\\${fn}(${arg.replace(/\\left\s*|\\right\s*/g,'').replace(/^\(|\)$/g,'')}))^${power}`)
      .replace(/(?<!\\)\b(sin|cos|tan|arcsin|arccos|arctan|ln|log|sqrt)\s*(?=\(|\b[xy]\b|\d)/gi,'\\$1')
      .replace(/(\\(?:sin|cos|tan|arcsin|arccos|arctan|ln|log|sqrt))\s*(x|y|\d+(?:\.\d+)?)(?![A-Za-z])/gi,'$1($2)')
      .replace(/(\d)\s*([A-Za-z])/g,'$1*$2').replace(/(\d|\))\s*\(/g,'$1*(');
    let result, classification, mode = 'explicit';
    if(eq===-1&&!hasY){
      if(!hasX&&!hasY){
        // A single-variable expression plots as y = f(x): t in 3t^2+2t
        // becomes the x axis. Multi-letter expressions stay untouched so
        // ordinary words are not silently treated as variables.
        const distinct = [...new Set(letters)];
        const independent = distinct.length === 1 ? distinct[0] : null;
        result=normalize(independent?renameGraphLetter(source,independent,'x'):source);
      }else result=normalize(source);
      classification='expression';
    }else{
      // A bare expression that still contains y is treated as `expr = 0`,
      // which can be rearranged into y = f(x).
      const relationSource = eq === -1 ? `${source}=0` : source;
      const sides=relationSource.split('=');
      if(sides.length!==2||!sides[0].trim()||!sides[1].trim())return {status:'invalid',error:'Complete both sides of the equation before graphing it.'};
      const lhs=sides[0].trim(),rhs=sides[1].trim();
      const lhsLetters=graphVariableLetters(lhs),rhsLetters=graphVariableLetters(rhs);
      const lhsSingle=/^[A-Za-z]$/.test(lhs)?lhs:null,rhsSingle=/^[A-Za-z]$/.test(rhs)?rhs:null;
      const rhsHasY=rhsLetters.includes('y'),rhsHasX=rhsLetters.includes('x');
      if(lhsSingle?.toLowerCase()==='y'&&!rhsHasY){
        // y = f(t): with no x, the remaining letter is the independent axis
        // (like Desmos), and any further letters stay parameters.
        const axisCandidates=rhsLetters.filter(letter=>!['x','y','e'].includes(letter.toLowerCase()));
        const independent=rhsHasX?null:chooseGraphAxisLetter(rhs,axisCandidates);
        result=normalize(independent?renameGraphLetter(rhs,independent,'x'):rhs);
        classification='explicit-equation';
      }
      else if(lhsSingle?.toLowerCase()==='x'&&rhsHasY&&!rhsHasX){result=normalize(rhs);classification='explicit-x-equation';mode='explicit-x';}
      else if(hasY){
        const solved=solveForLinear({expression:relationSource,variable:'y',engine});
        if(solved.status==='ok'){
          const solvedLetters=graphVariableLetters(solved.resultLatex);
          const axisCandidates=solvedLetters.filter(letter=>!['x','y','e'].includes(letter.toLowerCase()));
          const independent=solvedLetters.includes('x')?null:chooseGraphAxisLetter(solved.resultLatex,axisCandidates);
          result=normalize(independent?renameGraphLetter(solved.resultLatex,independent,'x'):solved.resultLatex);
          classification='rearranged-equation';
        }
      }
      if(!result&&!hasX&&!hasY){
        // <subject> = <body>: the subject becomes y and the primary
        // independent letter becomes x. Remaining letters are parameters.
        const subject=lhsSingle||rhsSingle;
        const body=lhsSingle?rhs:rhsSingle?lhs:null;
        if(subject&&body){
          const bodyLetters=graphVariableLetters(body).filter(letter=>letter!==subject);
          const independent=chooseGraphAxisLetter(body,bodyLetters);
          result=normalize(independent?renameGraphLetter(body,independent,'x'):body);
          classification='explicit-equation';
        }
      }
      if(!result){
        const lhsExpr=normalize(sides[0]),rhsExpr=normalize(sides[1]);
        const lhsParsed=engine.parse(lhsExpr),rhsParsed=engine.parse(rhsExpr);
        if(!lhsParsed||!rhsParsed||lhsParsed.isValid===false||rhsParsed.isValid===false||lhsParsed.isError||rhsParsed.isError)return {status:'invalid',error:'Could not parse this relation. Check the equation and try again.'};
        result=`(${lhsExpr})-(${rhsExpr})`;
        const implicit=engine.parse(result);
        if(!implicit||implicit.isValid===false||implicit.isError)return {status:'invalid',error:'Could not parse this relation as an implicit curve.'};
        if(!implicit.symbols?.some?.(symbol=>symbol==='x'||symbol==='y'))return {status:'unsupported',error:'This relation does not vary with x or y, so it cannot define a curve.'};
        return {status:'ok',mode:'implicit',expressionLatex:result,equationLatex:`${lhs}=${rhs}`,sourceLatex:originalSource,classification:'implicit-equation',error:null};
      }
    }
    const parsed=engine.parse(result);
    if(!parsed||parsed.isValid===false||parsed.isError||/\\(?:placeholder|error)\b|topic_marker/.test(String(parsed.latex||'')))return {status:'invalid',error:'The expression could not be parsed as a graphable function. Complete function inputs, for example sin(x).'};
    if(mode==='explicit-x'){
      if(!parsed.symbols?.includes?.('y'))return {status:'unsupported',error:'This expression does not depend on y, so it would graph as a constant vertical line.'};
      if(parsed.symbols?.includes?.('x'))return {status:'unsupported',error:'x is already isolated, so the other side must not contain x.'};
      return {status:'ok',mode:'explicit-x',expressionLatex:result,equationLatex:`x=${result}`,sourceLatex:originalSource,classification,error:null};
    }
    if(!parsed.symbols?.includes?.('x'))return {status:'unsupported',error:'This expression does not depend on x, so it would graph as a constant horizontal line.'};
    if(parsed.symbols?.includes?.('y'))return {status:'unsupported',error:'The rearranged function still contains y and cannot be graphed as y=f(x).'};
    return {status:'ok',mode:'explicit',expressionLatex:result,equationLatex:`y=${result}`,sourceLatex:originalSource,classification,error:null};
  }

  root.MathNoteMathEngine = Object.freeze({ evaluate, normalizeLatex, analyze, compute, evaluateSeries, solveForLinear, prepareGraphFunction });
})(globalThis);
