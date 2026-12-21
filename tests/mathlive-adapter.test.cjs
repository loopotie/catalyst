const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const project = path.resolve(__dirname, '..');
const runtime = { console };
runtime.globalThis = runtime;
vm.createContext(runtime);
vm.runInContext(fs.readFileSync(path.join(project, 'app/vendor/compute-engine/compute-engine.min.js'), 'utf8'), runtime);
vm.runInContext("globalThis.MathfieldElement={computeEngine:new globalThis[Symbol.for('io.cortexjs.compute-engine')].ComputeEngine()}", runtime);
vm.runInContext(fs.readFileSync(path.join(project, 'app/src/autosolve/math-engine.js'), 'utf8'), runtime);
vm.runInContext(fs.readFileSync(path.join(project, 'app/src/notepad/mathlive-adapter.js'), 'utf8'), runtime);
const adapter = runtime.MathNoteMathLiveAdapter;
const engine = runtime.MathNoteMathEngine;

function makeMathfield(value, position = 0) {
  return { value, position };
}

test('reads MathLive values and targets only the requested note row', () => {
  const field = makeMathfield('\\displaylines{1+2\\\\3+4}');
  const document = adapter.readDocument(field);
  assert.equal(document.status, 'ok');
  assert.equal(document.rows.length, 2);
  assert.equal(adapter.readExpression(field, { document, rowIndex: 1 }).expression, '3+4');
  assert.equal(adapter.readExpression(field, { document, rowIndex: 0 }).expression, '1+2');
});

test('a generated factor answer can be used as the next command source', () => {
  const factorLatex = '\\htmlId{autosolve-answer}{(x-2)(x-3)}';
  const field = makeMathfield(`\\displaylines{${factorLatex}\\\\=POLYN}`);
  const document = adapter.readDocument(field);
  const extracted = adapter.readExpression(field, { document, rowIndex: 0 });
  assert.equal(extracted.status, 'ok');
  assert.equal(extracted.expression, '(x-2)(x-3)');
  assert.equal(adapter.readExpression(makeMathfield('\\displaylines{\\htmlId{autosolve-answer}{=x=2}}')).expression, 'x=2');
});

test('normalizes supported MathLive structures without flattening their meaning', () => {
  const examples = [
    ['\\frac{1}{2}+\\frac{1}{3}', '\\frac{1}{2}+\\frac{1}{3}'],
    ['\\sqrt{4}+x', '\\sqrt{4}+x'],
    ['x^{2}+y_{1}', 'x^{2}+y_{1}'],
    ['\\left(x+1\\right)^2', '(x+1)^2']
  ];
  for (const [source, expected] of examples) {
    const normalized = adapter.normalizeInput(source, engine);
    assert.equal(normalized.status, 'ok', source);
    assert.equal(normalized.latex, expected, source);
  }
});

test('formats exact fractions and equation results as valid MathLive output', () => {
  for (const result of [
    { status: 'ok', resultLatex: '\\frac{5}{6}' },
    { status: 'ok', resultLatex: 'x=26' }
  ]) {
    const formatted = adapter.formatOutput(result);
    assert.equal(formatted.status, 'ok');
    assert.equal(engine.normalizeLatex(formatted.answerLatex), result.resultLatex);
    assert.equal(formatted.latex, result.resultLatex);
    assert.equal(formatted.answerLatex, result.resultLatex);
  }
  assert.equal(adapter.formatOutput({ status: 'ok', resultLatex: '0' }, { inline: true }).answerLatex, '=0');
  const structured = adapter.formatOutput({ status: 'success', resultLatex: '\\sqrt{2}' });
  assert.equal(structured.status, 'ok');
  assert.equal(engine.normalizeLatex(structured.answerLatex), '\\sqrt{2}');
});

test('central command registry maps only implemented commands and validates arguments', () => {
  for (const [source, kind, actionId] of [
    ['=MIDT','command:MIDT','polynomial.factor'],
    ['= POLYN','command:POLYN','polynomial.roots'],
    ['=FUNC','command:FUNC','function.evaluate.exact'],
    ['=SOLVE','command:SOLVE','equation.solve.exact']
  ]) {
    const trigger = adapter.findTrigger(source);
    assert.equal(trigger.kind, kind, source);
    assert.equal(trigger.actionId, actionId, source);
  }
  const inlineFunction = adapter.findTrigger('f(x)=x+1f(-1)=FUNC');
  assert.equal(inlineFunction.kind, 'command:FUNC');
  assert.equal(inlineFunction.inlineExpression, 'f(x)=x+1f(-1)');
  assert.equal(adapter.findTrigger('=VCT').kind, 'unavailable-command');
  assert.equal(adapter.findTrigger('=AVG').kind, 'unavailable-command');
  assert.equal(adapter.findTrigger('=MODE').kind, 'unavailable-command');
  assert.equal(adapter.findTrigger('=CNV(meter)').kind, 'unavailable-command');
  assert.equal(adapter.findTrigger('=CNV(meter)').commandArgument.targetUnit, 'm');
  assert.equal(adapter.findTrigger('=CNV(km)').commandArgument.targetUnit, 'km');
  assert.equal(adapter.findTrigger('=CNV()').kind, 'invalid-command');
  assert.match(adapter.findTrigger('=CNV()').error, /target-unit/);
  assert.equal(adapter.findTrigger('=CNV(furlong)').kind, 'invalid-command');
  assert.equal(adapter.findTrigger('=CNV(m)(cm)').kind, 'invalid-command');
  assert.equal(adapter.findTrigger('=MIDT(extra)').kind, 'invalid-command');
  assert.equal(adapter.findTrigger('=FUNC(1)').kind, 'invalid-command');
  assert.equal(adapter.findTrigger('=SOLVE(x)').kind, 'invalid-command');
  assert.equal(adapter.findTrigger('=NOTREAL').kind, 'unknown-command');
  assert.equal(adapter.findTrigger('x=y'), null);
});

test('typed MathLive command wrappers are recognized and do not become unknown commands mid-word', () => {
  for (const source of [
    '=\\mathrm{MIDT}', '=\\text{POLYN}', '\\text{=MIDT}', '\\text{=POLYN}',
    '=\\mathrm{M}\\mathrm{I}\\mathrm{D}\\mathrm{T}', '=\\text{P}\\text{O}\\text{L}\\text{Y}\\text{N}'
  ]) {
    assert.match(adapter.findTrigger(source).kind, /^command:(MIDT|POLYN)$/i, source);
  }
  assert.equal(adapter.findTrigger('=MI'), null);
  assert.equal(adapter.findTrigger('=POL'), null);
  const wrappedInline = adapter.findTrigger('x^2-5x+6\\text{=MIDT}');
  assert.equal(wrappedInline.kind, 'command:MIDT');
  assert.equal(wrappedInline.inlineExpression, 'x^2-5x+6');
  assert.equal(adapter.findTrigger('\\text{2+2==}').inlineExpression, '2+2');
});

test('bare == stays a recommendation request and .== stays decimal', () => {
  assert.equal(adapter.findTrigger('==').kind, 'recommend');
  assert.deepEqual({ ...adapter.findTrigger('2+2==') }, { kind: 'recommend', inlineExpression: '2+2', triggerText: '==' });
  assert.equal(adapter.findTrigger('.==').kind, 'decimal');
  assert.equal(adapter.findTrigger('\\frac{2}{3}.==').kind, 'decimal');
  const ordered = adapter.rankActions([
    { id: 'expression.simplify.decimal', label: 'Approximate', exactness: 'approximate' },
    { id: 'expression.simplify.exact', label: 'Simplify', exactness: 'exact' }
  ]);
  assert.equal(ordered[0].id, 'expression.simplify.exact');
  assert.equal(adapter.rankActions(ordered, { decimals: true })[0].id, 'expression.simplify.decimal');
  assert.equal(adapter.rankActions(null).length, 0);
});

test('rejects unsupported markup and invalid results without touching the field', () => {
  assert.equal(adapter.normalizeInput('\\href{https://example.invalid}{2+2}', engine).status, 'unsupported');
  assert.equal(adapter.formatOutput({ status: 'ok', resultLatex: 'NaN' }).status, 'invalid');
  const field = makeMathfield('\\displaylines{2+2\\\\==}', 20);
  const result = adapter.insertResult(field, { status: 'unsupported', resultLatex: null }, {
    expectedValue: field.value, wrapped: true, rows: ['2+2','=='], triggerIndex: 1
  });
  assert.equal(result.status, 'invalid');
  assert.equal(field.value, '\\displaylines{2+2\\\\==}');
  assert.equal(adapter.insertResult(field, { status: 'ok', resultLatex: 'NaN' }, {
    expectedValue: field.value, wrapped: true, rows: ['2+2','=='], triggerIndex: 1
  }).status, 'invalid');
  assert.equal(field.value, '\\displaylines{2+2\\\\==}');
});

test('inserts into the trigger row, preserves other content, cursor, and note identity', () => {
  const original = '\\displaylines{f(x)=x+1\\\\f(-1)\\\\==}';
  const field = makeMathfield(original, 31);
  const result = adapter.insertResult(field, { status: 'ok', resultLatex: '0' }, {
    expectedValue: original, noteId: 'note-a', currentNoteId: 'note-a',
    rows: ['f(x)=x+1','f(-1)','=='], triggerIndex: 2,
    wrapped: true, cursorBeforeRestore: 31, restoredPreviousAutosolve: false
  });
  assert.equal(result.status, 'ok');
  assert.equal(field.value, `\\displaylines{f(x)=x+1\\\\f(-1)\\\\${result.answerLatex}}`);
  assert.equal(field.value.includes('f(x)=x+1'), true);
  assert.equal(field.value.includes('f(-1)'), true);
  assert.equal(field.position, field.value.length - 1);
  assert.equal(adapter.insertResult(field, { status: 'ok', resultLatex: '1' }, {
    expectedValue: field.value, noteId: 'note-a', currentNoteId: 'note-b',
    rows: ['x'], triggerIndex: 0, wrapped: false
  }).status, 'stale');
});

test('inserts structured compute output as valid MathLive content', () => {
  const original = '\\displaylines{x^2+2x+1\\\\==}';
  const field = makeMathfield(original, original.length);
  const computed = engine.compute({ expression: 'x^2+2x+1', actionId: 'polynomial.factor' });
  assert.equal(computed.status, 'success');
  const result = adapter.insertResult(field, computed, {
    expectedValue: original, noteId: 'note-1', currentNoteId: 'note-1',
    rows: ['x^2+2x+1','=='], triggerIndex: 1, wrapped: true
  });
  assert.equal(result.status, 'ok');
  assert.equal(field.value, `\\displaylines{x^2+2x+1\\\\${computed.resultLatex}}`);
  assert.equal(engine.normalizeLatex(result.answerLatex), computed.resultLatex);
});

test('mixed prose follows the current math-run policy and ambiguous prose is rejected', () => {
  const selected = adapter.normalizeInput('\\text{calc }2x+x', engine);
  assert.equal(selected.status, 'ok');
  assert.equal(selected.latex, '2x+x');
  const ambiguous = adapter.normalizeInput('\\text{calc }x\\text{ plus }y', engine);
  assert.equal(ambiguous.status, 'unsupported');
});

test('stale note content prevents insertion', () => {
  const field = makeMathfield('\\displaylines{3+4\\\\==}');
  const result = adapter.insertResult(field, { status: 'ok', resultLatex: '7' }, {
    expectedValue: '\\displaylines{3+5\\\\==}', wrapped: true,
    rows: ['3+4','=='], triggerIndex: 1
  });
  assert.equal(result.status, 'stale');
  assert.equal(field.value, '\\displaylines{3+4\\\\==}');
});

test('statistics table questions and INSERT are recognized without entering the solve registry', () => {
  const question = adapter.findTrigger('=Range?()');
  assert.equal(question.kind, 'stats-question');
  assert.equal(question.code, 'RANGE');
  assert.equal(adapter.findTrigger('=First?(\\placeholder{})').kind, 'stats-question');
  assert.equal(adapter.findTrigger('=Interval?(5)').kind, 'stats-question');
  assert.equal(adapter.solveActionRegistry.FIRST, undefined);
  assert.equal(adapter.solveActionRegistry.RANGE, undefined);
  assert.equal(adapter.statisticsQuestions.has('FINAL'), true);

  const insert = adapter.findTrigger('=INSERT(statistics table)');
  assert.equal(insert.kind, 'command:INSERT');
  assert.equal(insert.command.code, 'INSERT');
  assert.equal(insert.commandArgument.insertType, 'statistics table');
  assert.equal(adapter.findTrigger('=INSERT(statistics)').commandArgument.insertType, 'statistics');
  assert.equal(adapter.findTrigger('=INSERT()').kind, 'invalid-command');
});
