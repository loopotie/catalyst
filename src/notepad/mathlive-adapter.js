/* MathLive document adapter. It owns editor-format conversion and commits only. */
(function (root) {
  'use strict';

  const MAX_RESULT_LENGTH = 5000;
  const ANSWER_MARKER = '\\htmlId{autosolve-answer}{';
  const COMMAND_TEXT_WRAPPERS = new Set([
    'text','textnormal','textrm','textsf','texttt','textbf','textit','textup','textmd',
    'mathrm','mathit','mathbf','mathsf','mathtt','operatorname'
  ]);
  // In-note statistics table questions: =First?(...), =Range?(...), ...
  // They drive the wizard in main.js and deliberately stay out of the
  // Auto Solve capabilities list and solve registry.
  const STAT_TABLE_QUESTIONS = new Set(['FIRST', 'FINAL', 'RANGE', 'INTERVAL']);
  const SOLVE_ACTION_REGISTRY = Object.freeze({
    MIDT: Object.freeze({ id: 'command.midt', code: 'MIDT', label: 'Factor polynomial', actionId: 'polynomial.factor', available: true }),
    POLYN: Object.freeze({ id: 'command.polyn', code: 'POLYN', label: 'Find polynomial roots', actionId: 'polynomial.roots', available: true }),
    FUNC: Object.freeze({ id: 'command.func', code: 'FUNC', label: 'Evaluate function', actionId: 'function.evaluate.exact', available: true }),
    SOLVE: Object.freeze({ id: 'command.solve', code: 'SOLVE', label: 'Solve equation', actionId: 'equation.solve.exact', available: true }),
    LET: Object.freeze({ id: 'command.let', code: 'LET', label: 'Save variable', actionId: 'variable.let', available: true }),
    RESET: Object.freeze({ id: 'command.reset', code: 'RESET', label: 'Reset variables', actionId: 'variable.reset', available: true }),
    SUM: Object.freeze({ id: 'command.sum', code: 'SUM', label: 'Sum sequence terms', actionId: 'series.sum', available: true, argument: 'series-index' }),
    TERM: Object.freeze({ id: 'command.term', code: 'TERM', label: 'Find sequence term', actionId: 'series.term', available: true, argument: 'series-index' }),
    INSERT: Object.freeze({ id: 'command.insert', code: 'INSERT', label: 'Insert object', available: true, argument: 'insert-type' }),
    VCT: Object.freeze({ id: 'command.vct', code: 'VCT', label: 'Vector operation', available: false, error: 'Vector operations are not implemented yet.' }),
    AVG: Object.freeze({ id: 'command.avg', code: 'AVG', label: 'Average', available: false, error: 'Statistics are not implemented yet.' }),
    MODE: Object.freeze({ id: 'command.mode', code: 'MODE', label: 'Mode', available: false, error: 'Statistics are not implemented yet.' }),
    CNV: Object.freeze({
      id: 'command.cnv', code: 'CNV', label: 'Unit conversion', available: false,
      argument: 'target-unit',
      units: Object.freeze({
        m: 'm', meter: 'm', meters: 'm', metre: 'm', metres: 'm',
        km: 'km', kilometer: 'km', kilometers: 'km', kilometre: 'km', kilometres: 'km',
        cm: 'cm', centimeter: 'cm', centimetre: 'cm', mm: 'mm', millimeter: 'mm', millimetre: 'mm',
        s: 's', sec: 's', second: 's', seconds: 's', min: 'min', minute: 'min', minutes: 'min',
        h: 'h', hr: 'h', hour: 'h', hours: 'h', kg: 'kg', g: 'g', gram: 'g', grams: 'g',
        n: 'N', newton: 'N', newtons: 'N', j: 'J', joule: 'J', joules: 'J',
        w: 'W', watt: 'W', watts: 'W', pa: 'Pa', v: 'V', volt: 'V', volts: 'V', a: 'A', amp: 'A', ampere: 'A'
      }),
      error: 'Unit conversion is not implemented yet.'
    })
  });

  function parseRegisteredCommand(code, tail = '') {
    const command = SOLVE_ACTION_REGISTRY[String(code || '').toUpperCase()];
    const suffix = String(tail || '').replace(/\\left\s*/g,'').replace(/\\right\s*/g,'').trim();
    if (!command) return { status: 'unknown', code: String(code || '').toUpperCase() };
    let argument;
    if (command.code === 'RESET') {
      if (suffix && !/^\([^()]*\)$/.test(suffix)) return { status: 'invalid', command, error: 'Use =RESET(all) or =RESET(x,y).' };
      return { status: 'ok', command, argument: { variables: suffix ? suffix.slice(1, -1) : 'all' } };
    }
    if (command.argument === 'series-index') {
      if (!suffix || /^\([^)]*$/.test(suffix)) return { status: 'pending', command };
      const match=suffix.match(/^\(\s*n\s*=\s*(\d+|∞|\\infty)\s*\)$/i);
      if(!match)return {status:'invalid',command,error:`Use =${command.code}(n=number)${command.code==='SUM'?' or =SUM(n=∞)':''}.`};
      const infinite=match[1]==='∞'||match[1]==='\\infty';
      if(infinite&&command.code!=='SUM')return {status:'invalid',command,error:'=TERM requires a positive integer index.'};
      const index=infinite?Infinity:Number(match[1]);
      if(!infinite&&(!Number.isSafeInteger(index)||index<1||index>1000))return {status:'invalid',command,error:'The series index must be an integer from 1 to 1000.'};
      argument={index};
    }
    if (command.argument === 'insert-type') {
      if (!suffix || /^\([^)]*$/.test(suffix)) return { status: 'pending', command };
      const match = suffix.match(/^\(([^()]*)\)$/);
      if (!match || !match[1].trim()) {
        return { status: 'invalid', command, error: 'Use =INSERT(type), for example =INSERT(statistics).' };
      }
      argument = { insertType: match[1].replace(/\\[ ,;:!]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase() };
    } else if (command.argument === 'target-unit') {
      if (!suffix || /^\([^)]*$/.test(suffix)) return { status: 'pending', command };
      const match = suffix.match(/^\(([^()]*)\)$/);
      if (!match || !match[1].trim()) {
        return { status: 'invalid', command, error: 'Use =CNV(target-unit), for example =CNV(m).' };
      }
      const target = command.units[match[1].trim().toLowerCase()];
      if (!target) return { status: 'invalid', command, error: `Unknown CNV target unit: ${match[1].trim()}.` };
      argument = { targetUnit: target };
    } else if (command.argument !== 'series-index' && command.argument !== 'insert-type' && suffix) {
      return { status: 'invalid', command, error: `=${command.code} does not take an argument.` };
    }
    if (!command.available) return { status: 'unavailable', command, argument, error: command.error };
    return { status: 'ok', command, argument };
  }

  function rankActions(actions, { decimals = false, topic = '', expression = '' } = {}) {
    if (!Array.isArray(actions)) return [];
    const rank = action => {
      if (decimals && action.exactness === 'approximate') return 0;
      if (!decimals && action.exactness === 'exact') return 0;
      if (topic === 'polynomial' && action.id === 'polynomial.factor' && !/[=]/.test(expression)) return 1;
      if (action.id === 'equation.solve.exact') return 1;
      if (action.id === 'polynomial.roots') return 2;
      return 3;
    };
    return actions.slice().sort((a, b) => rank(a) - rank(b) || String(a.label).localeCompare(String(b.label)));
  }

  function unwrapDisplayLines(latex) {
    const source = String(latex || '');
    if (!source.startsWith('\\displaylines{')) return source;
    return source.slice('\\displaylines{'.length).replace(/\}$/, '');
  }

  function splitTopLevelRows(latex) {
    const rows = [];
    let depth = 0, start = 0;
    const source = String(latex || '');
    for (let i = 0; i < source.length; i++) {
      if (source[i] === '\\') {
        if (source[i + 1] === '\\' && depth === 0) {
          rows.push(source.slice(start, i));
          i++;
          start = i + 1;
        } else if (source[i + 1] === '\\') i++;
        continue;
      }
      if (source[i] === '{') depth++;
      else if (source[i] === '}') depth = Math.max(0, depth - 1);
    }
    rows.push(source.slice(start));
    return rows;
  }

  function stripAutosolveAnswerMarkers(latex) {
    let source = String(latex || ''), searchFrom = 0, markerAt;
    while ((markerAt = source.indexOf(ANSWER_MARKER, searchFrom)) >= 0) {
      const bodyStart = markerAt + ANSWER_MARKER.length;
      let depth = 1, end = bodyStart;
      for (; end < source.length && depth > 0; end++) {
        if (source[end] === '\\') { end++; continue; }
        if (source[end] === '{') depth++;
        else if (source[end] === '}') depth--;
      }
      if (depth !== 0) break;
      source = source.slice(0, markerAt) + source.slice(end);
      searchFrom = markerAt;
    }
    return source;
  }

  // MathLive may serialize keyboard-entered command names inside text or math
  // style groups. Flatten those wrappers for trigger matching while retaining
  // a source offset for every emitted character, so inline expressions keep
  // their original LaTeX when a result is inserted.
  function flattenCommandText(latex) {
    const source = String(latex || '');
    let text = '';
    const sourceOffsets = [];
    const emit = (value, offset) => {
      text += value;
      for (let index = 0; index < value.length; index++) sourceOffsets.push(offset + index);
    };
    const findGroupEnd = open => {
      let depth = 0;
      for (let index = open; index < source.length; index++) {
        if (source[index] === '\\') { index++; continue; }
        if (source[index] === '{') depth++;
        else if (source[index] === '}' && --depth === 0) return index;
      }
      return -1;
    };
    const visit = (start, end) => {
      for (let index = start; index < end;) {
        if (source[index] === '\\') {
          const command = source.slice(index, end).match(/^\\([A-Za-z]+)/)?.[1];
          if (command && COMMAND_TEXT_WRAPPERS.has(command)) {
            let open = index + command.length + 1;
            while (/\s/.test(source[open] || '') && open < end) open++;
            if (source[open] === '{') {
              const close = findGroupEnd(open);
              if (close >= 0 && close < end) {
                visit(open + 1, close);
                index = close + 1;
                continue;
              }
            }
          }
          const spacing = source.slice(index, end).match(/^\\(?:[,;:!]|quad|qquad|enspace|space)/)?.[0];
          if (spacing) { index += spacing.length; continue; }
          const token = source.slice(index, end).match(/^\\[A-Za-z]+|^\\./)?.[0];
          if (token) { emit(token, index); index += token.length; continue; }
        }
        emit(source[index], index);
        index++;
      }
    };
    visit(0, source.length);
    return { text, sourceOffsets };
  }

  function expressionPrefixBefore(rawSource, offset, flattenedSource, flattenedOffset) {
    const wrappers = /\\(?:text(?:normal|rm|sf|tt|bf|it|up|md)?|mathrm|mathit|mathbf|mathsf|mathtt|operatorname)\s*\{/g;
    let match;
    while ((match = wrappers.exec(rawSource)) && match.index < offset) {
      const open = rawSource.indexOf('{', match.index);
      let depth = 0, close = -1;
      for (let index = open; index < rawSource.length; index++) {
        if (rawSource[index] === '\\') { index++; continue; }
        if (rawSource[index] === '{') depth++;
        else if (rawSource[index] === '}' && --depth === 0) { close = index; break; }
      }
      if (close < 0 || close >= offset) return flattenedSource.slice(0, flattenedOffset).trim();
    }
    return rawSource.slice(0, offset)
      .replace(/\\(?:text(?:normal|rm|sf|tt|bf|it|up|md)?|mathrm|mathit|mathbf|mathsf|mathtt|operatorname)\s*\{\s*$/g, '')
      .trim();
  }

  function standaloneAutosolveAnswer(latex) {
    const source = String(latex || '').trim();
    if (!source.startsWith(ANSWER_MARKER)) return null;
    const bodyStart = ANSWER_MARKER.length;
    let depth = 1, end = bodyStart;
    for (; end < source.length && depth > 0; end++) {
      if (source[end] === '\\') { end++; continue; }
      if (source[end] === '{') depth++;
      else if (source[end] === '}') depth--;
    }
    if (depth !== 0 || source.slice(end).trim()) return null;
    return source.slice(bodyStart, end - 1).trim().replace(/^=/, '');
  }

  function readFieldValue(mathfield) {
    if (typeof mathfield?.value === 'string') return mathfield.value;
    if (typeof mathfield?.getValue === 'function') return mathfield.getValue(0, mathfield.lastOffset, 'latex');
    return null;
  }

  function readDocument(mathfield) {
    const value = readFieldValue(mathfield);
    if (typeof value !== 'string') return { status: 'invalid', error: 'The MathLive field is unavailable.' };
    const wrapped = /^\\displaylines\{/.test(value);
    return { status: 'ok', value, wrapped, rows: splitTopLevelRows(unwrapDisplayLines(value)) };
  }

  function readExpression(mathfield, context = {}) {
    const document = context.document || readDocument(mathfield);
    if (document.status !== 'ok') return document;
    const rowIndex = Number.isInteger(context.rowIndex) ? context.rowIndex : document.rows.length - 1;
    const row = context.inlineExpression ?? document.rows[rowIndex] ?? '';
    const answerOnly = context.inlineExpression === undefined ? standaloneAutosolveAnswer(row) : null;
    const expression = (answerOnly === null ? stripAutosolveAnswerMarkers(row) : answerOnly).trim();
    if (!expression) return { status: 'invalid', error: 'There is no expression on the selected MathLive line.', document, rowIndex };
    return { status: 'ok', expression, document, rowIndex };
  }

  function normalizeInput(value, engine) {
    if (typeof value !== 'string' || !value.trim()) return { status: 'invalid', error: 'The MathLive expression is empty.' };
    if (value.length > 1200) return { status: 'invalid', error: 'The MathLive expression is too long.' };
    const expression = stripAutosolveAnswerMarkers(value).trim();
    if (/\\(?:html|href|class|style|error|placeholder)\b/.test(expression)) {
      return { status: 'unsupported', error: 'This MathLive markup cannot be sent to Auto Solve.' };
    }
    if (typeof engine?.normalizeLatex !== 'function') return { status: 'unsupported', error: 'The math input normalizer is unavailable.' };
    const latex = engine.normalizeLatex(expression);
    if (typeof latex !== 'string' || !latex.trim()) {
      return { status: 'unsupported', error: 'This line contains ordinary text rather than one isolated math expression.' };
    }
    return { status: 'ok', latex: latex.trim() };
  }

  function findTrigger(row) {
    const rawSource = stripAutosolveAnswerMarkers(row);
    const flattened = flattenCommandText(rawSource);
    const source = flattened.text;
    const rawOffset = index => flattened.sourceOffsets[index] ?? rawSource.length;
    const visible = source
      .replace(/\\text(?:normal|rm|sf|tt|bf|it|up|md)?\{([^{}]*)\}/g, '$1')
      .replace(/\\placeholder\s*\{\s*\}/g, '')
      .replace(/\\(?:[,;:!]|quad|qquad|enspace|space)/g, '')
      .replace(/\s+/g, '').toUpperCase();
    if (visible === '==') return { kind: 'recommend', triggerText: rawSource.trim() };
    if (visible === '.==') return { kind: 'decimal', triggerText: rawSource.trim() };
    const commandMatches = Array.from(source.matchAll(/=\s*([A-Za-z]+)(\??)/g));
    for (let index = commandMatches.length - 1; index >= 0; index--) {
      const commandMatch = commandMatches[index];
      const code = commandMatch[1].toUpperCase();
      const sourceStart = rawOffset(commandMatch.index);
      const prefix = expressionPrefixBefore(rawSource, sourceStart, source, commandMatch.index);
      const tail = source.slice(commandMatch.index + commandMatch[0].length);
      // Statistics-table questions are handled by the note wizard, never by
      // the math engine, so they are not reported as unknown commands.
      if (STAT_TABLE_QUESTIONS.has(code)) {
        return {
          kind: 'stats-question', code, command: null, commandArgument: null,
          actionId: null, triggerText: `=${code}?`, inlineExpression: prefix || undefined, error: null
        };
      }
      const isKnown = Boolean(SOLVE_ACTION_REGISTRY[code]);
      const isKnownPrefix = Object.keys(SOLVE_ACTION_REGISTRY).some(known => known.startsWith(code));
      const isExplicitUnknown = !isKnownPrefix && (!prefix || (commandMatch[1] === commandMatch[1].toUpperCase() && commandMatch[1].length > 1));
      if (isKnown || isExplicitUnknown) {
        const inlineExpression = prefix || undefined;
        const parsed = parseRegisteredCommand(code, tail);
        const kind = parsed.status === 'ok' ? `command:${code}` : `${parsed.status}-command`;
        return {
          kind, code, command: parsed.command, commandArgument: parsed.argument,
          actionId: parsed.command?.actionId, triggerText: `=${code}${tail.trim()}`,
          inlineExpression, error: parsed.error
        };
      }
    }
    const inline = source.match(/(\.==|==)\s*$/i);
    if (inline && source.slice(0, inline.index).trim()) {
      const sourceStart = rawOffset(inline.index);
      return {
        kind: inline[1].replace(/\s/g, '') === '==' ? 'recommend' : 'decimal',
        inlineExpression: expressionPrefixBefore(rawSource, sourceStart, source, inline.index),
        triggerText: inline[1].replace(/\s/g, '')
      };
    }
    return null;
  }

  function readFunctionContext(rows, engine) {
    const functions = {};
    for (const row of rows || []) {
      const source = stripAutosolveAnswerMarkers(row).trim();
      const normalized = engine?.normalizeLatex?.(source);
      const definition = normalized?.match(/^([A-Za-z])\s*\(\s*([A-Za-z])\s*\)\s*=\s*(.+)$/);
      if (definition) functions[definition[1]] = { variable: definition[2], bodyLatex: definition[3] };
    }
    return functions;
  }

  function formatOutput(result, { inline = false } = {}) {
    const latex = result?.resultLatex;
    if (!['ok', 'success'].includes(result?.status) || typeof latex !== 'string' || !latex.trim() || latex.length > MAX_RESULT_LENGTH) {
      return { status: 'invalid', error: 'Auto Solve returned no valid MathLive result.' };
    }
    if (/\\(?:html|href|class|style|error|placeholder)\b|NaN|Infinity|\[object Object\]/.test(latex)) {
      return { status: 'invalid', error: 'Auto Solve returned unsupported or unsafe MathLive output.' };
    }
    const answerLatex = `${inline ? '=' : ''}${latex.trim()}`;
    // Keep inserted answers as ordinary LaTeX rather than one MathLive
    // htmlId group. MathLive treats an htmlId group as a single atom, which
    // made Backspace delete the whole answer. Plain LaTeX is editable one
    // character at a time while remaining valid MathLive input.
    return { status: 'ok', latex: answerLatex, answerLatex };
  }

  function insertResult(mathfield, result, context = {}) {
    const value = readFieldValue(mathfield);
    if (typeof value !== 'string' || value !== context.expectedValue) {
      return { status: 'stale', error: 'The note changed before this result could be inserted.' };
    }
    const currentNoteId = typeof context.getCurrentNoteId === 'function' ? context.getCurrentNoteId() : context.currentNoteId;
    if (Object.prototype.hasOwnProperty.call(context, 'noteId') && context.noteId !== currentNoteId) {
      return { status: 'stale', error: 'The active note changed before this result could be inserted.' };
    }
    const formatted = formatOutput(result, { inline: Boolean(context.inlineExpression) });
    if (formatted.status !== 'ok') return formatted;
    const rows = Array.isArray(context.rows) ? context.rows.slice() : splitTopLevelRows(unwrapDisplayLines(value));
    const index = context.triggerIndex;
    if (!Number.isInteger(index) || index < 0 || index >= rows.length) return { status: 'invalid', error: 'The result line is no longer available.' };
    // For a bare `==` (or an inline trigger), keep the source expression and
    // append the answer, e.g. `x+1` + `2` -> `x+1=2`, and merge a solved
    // equation `x+1=y` + `y=23` -> `x+1=y=23`.
    const sourceLatex = context.inlineExpression ? String(context.inlineExpression) : (context.bareTrigger ? String(context.expressionLatex || '') : '');
    // For a bare expression the answer row should contain only the result,
    // not a repetition of the expression that is already in the note.
    // A lone variable (`y==`) keeps its name: the answer should read `y=2`,
    // not a bare `2` with the variable deleted.
    const loneVariable = /^\s*[A-Za-z]\s*$/.test(String(sourceLatex || ''));
    const resultOnly = Boolean(context.resultOnly) && Boolean(sourceLatex) && !loneVariable;
    let answerSuffix = '';
    if (sourceLatex && !resultOnly) {
      const clean = String(formatted.latex).replace(/^=/, '');
      const variable = clean.match(/^([A-Za-z])\s*=/)?.[1];
      if (variable && sourceLatex.trim().endsWith(variable)) answerSuffix = '=' + clean.slice(clean.indexOf('=') + 1);
      else answerSuffix = '=' + clean;
    }
    const answerLatex = resultOnly ? String(formatted.latex).replace(/^=/, '') : formatted.latex;
    rows[index] = resultOnly ? answerLatex : sourceLatex ? `${sourceLatex}${answerSuffix}` : formatted.latex;
    const rebuilt = rows.join('\\\\');
    const prefix = context.wrapped ? '\\displaylines{' : '';
    const nextValue = context.wrapped ? `${prefix}${rebuilt}}` : rebuilt;
    // The answer lives on the trigger row itself; place the caret at the end
    // of that answer so the next keystroke continues from the result.
    const rowStart = prefix.length + rows.slice(0, index).join('\\\\').length + (index ? 2 : 0);
    const answerEnd = rowStart + rows[index].length;
    try {
      mathfield.value = nextValue;
      mathfield.position = Math.min(answerEnd, nextValue.length);
    } catch (_) {
      try {
        mathfield.value = value;
        if (oldPosition !== null) mathfield.position = oldPosition;
      } catch (_) {}
      return { status: 'invalid', error: 'The result could not be inserted into the MathLive field.' };
    }
    return { status: 'ok', value: nextValue, answerLatex, resultSuffix: resultOnly ? '' : formatted.latex };
  }

  root.MathNoteMathLiveAdapter = Object.freeze({
    unwrapDisplayLines, splitTopLevelRows, stripAutosolveAnswerMarkers, flattenCommandText,
    standaloneAutosolveAnswer,
    readDocument, readExpression, normalizeInput, findTrigger,
    readFunctionContext, formatOutput, insertResult,
    solveActionRegistry: SOLVE_ACTION_REGISTRY, statisticsQuestions: STAT_TABLE_QUESTIONS, parseRegisteredCommand, rankActions
  });
})(globalThis);
