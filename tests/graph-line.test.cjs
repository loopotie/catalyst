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
vm.runInContext(fs.readFileSync(path.join(project, 'app/src/graph/graph-line.js'), 'utf8'), runtime);
const engine = runtime.MathNoteMathEngine;
const graphLine = runtime.MathNoteGraphLine;
const rawEngine = runtime.MathfieldElement.computeEngine;

const classify = (latex, options = {}) => graphLine.classify(latex, {
  prepare: expr => engine.prepareGraphFunction({ expression: expr, engine: rawEngine }),
  normalize: engine.normalizeLatex,
  ...options
});

test('explicit functions and trig classify without rewriting', () => {
  const quadratic = classify('y=x^2');
  assert.equal(quadratic.status, 'ok');
  assert.equal(quadratic.kind, 'function');
  assert.equal(quadratic.functions[0].mode, 'explicit');

  const trig = classify('\\sin(x)');
  assert.equal(trig.status, 'ok');
  assert.equal(trig.kind, 'trigonometric');

  const bare = classify('2x+1');
  assert.equal(bare.status, 'ok');
  assert.equal(bare.kind, 'function');
});

test('horizontal and vertical lines', () => {
  const horizontal = classify('y=3');
  assert.equal(horizontal.status, 'ok');
  assert.equal(horizontal.kind, 'horizontal');
  assert.equal(horizontal.functions[0].expression, '3');

  const vertical = classify('x=3');
  assert.equal(vertical.status, 'ok');
  assert.equal(vertical.kind, 'vertical');
  assert.equal(vertical.functions[0].mode, 'implicit');
});

test('implicit equations keep the original relation', () => {
  const circle = classify('x^2+y^2=25');
  assert.equal(circle.status, 'ok');
  assert.equal(circle.kind, 'implicit');
  assert.equal(circle.functions[0].mode, 'implicit');
  assert.match(circle.functions[0].expression, /x\^2/);
  assert.match(circle.functions[0].expression, /y\^2/);

  const rearranged = classify('2y=4x+2');
  assert.equal(rearranged.status, 'ok');
  assert.equal(rearranged.kind, 'implicit');
  assert.equal(rearranged.functions[0].sourceLatex, '2y=4x+2');
});

test('inequalities keep operator and side', () => {
  const explicit = classify('y>2x+1');
  assert.equal(explicit.status, 'ok');
  assert.equal(explicit.kind, 'inequality');
  assert.equal(explicit.functions[0].inequality.operator, '>');
  assert.equal(explicit.functions[0].mode, 'explicit');

  const implicit = classify('x^2+y^2<25');
  assert.equal(implicit.status, 'ok');
  assert.equal(implicit.kind, 'inequality');
  assert.equal(implicit.functions[0].mode, 'implicit');
  assert.equal(implicit.functions[0].inequality.operator, '<');

  const disequation = classify('y\\ne2x');
  assert.equal(disequation.status, 'unsupported');
});

test('points and data sets', () => {
  const result = classify('(0,1); (1,2); (2,4)');
  assert.equal(result.status, 'ok');
  assert.equal(result.kind, 'points');
  assert.deepEqual(JSON.parse(JSON.stringify(result.dataSets[0].points)), [[0, 1], [1, 2], [2, 4]]);
});

test('function definitions and note-defined functions', () => {
  const definition = classify('f(x)=x^2+1');
  assert.equal(definition.status, 'ok');
  assert.equal(definition.kind, 'function');

  const usesDefined = classify('y=f(x)', { functions: { f: { variable: 'x', bodyLatex: 'x^2+1' } } });
  assert.equal(usesDefined.status, 'ok');
  assert.match(usesDefined.functions[0].expression, /\(x\)\^2/);

  const undefinedFn = classify('y=g(x)');
  assert.equal(undefinedFn.status, 'unsupported');
});

test('degrees wrap trig arguments; radians leave them alone', () => {
  const degrees = classify('y=\\sin(x)', { angleUnit: 'degrees' });
  assert.equal(degrees.status, 'ok');
  assert.match(degrees.functions[0].expression, /\\frac\{\\pi\}\{180\}/);

  const radians = classify('y=\\sin(x)');
  assert.doesNotMatch(radians.functions[0].expression, /\\frac\{\\pi\}\{180\}/);
});

test('blank, text, and y-only lines are rejected with reasons', () => {
  assert.equal(classify('').status, 'unsupported');
  assert.equal(classify('   ').status, 'unsupported');
  assert.equal(classify('\\text{hello}').status, 'unsupported');
  assert.equal(classify('y^2=4').functions?.[0]?.mode, 'implicit');
  assert.equal(classify('y+1').status, 'unsupported');
});

test('detectCandidate distinguishes graphable kinds without creating anything', () => {
  const detect = (latex, options = {}) => graphLine.detectCandidate(latex, {
    prepare: expr => engine.prepareGraphFunction({ expression: expr, engine: rawEngine }),
    normalize: engine.normalizeLatex,
    ...options
  });
  assert.equal(detect('y=2x+1').kind, 'function');
  assert.equal(detect('y=\\sin(x)').kind, 'trigonometric');
  assert.equal(detect('x>10').kind, 'number-line-inequality');
  assert.equal(detect('x\\le 3').kind, 'number-line-inequality');
  assert.equal(detect('y>x^2').kind, 'cartesian-inequality');
  assert.equal(detect('x^2+y^2=25').kind, 'implicit');
  assert.equal(detect('(0,1); (1,2)').kind, 'points');
  assert.equal(detect('\\text{The slope is }y=2x').kind, 'function');
  assert.equal(detect('').status, 'none');
  assert.equal(detect('\\text{just prose}').status, 'none');
  assert.equal(detect('y=').status, 'unsupported');
  assert.equal(detect('hello world').status, 'unsupported');
});

test('currentLine uses caret row only', () => {
  const rows = ['x^2', 'y=2x+1', ''];
  const adapter = {
    readDocument: () => ({ status: 'ok', rows }),
    splitTopLevelRows: text => String(text).split('\\\\'),
    unwrapDisplayLines: text => String(text).replace(/^\\displaylines\{/, '').replace(/\}$/, '')
  };
  const fieldFor = offset => ({
    mode: 'math', position: offset,
    getValue: (start, end) => rows.join('\\\\').slice(start, end)
  });
  // offsets in the joined string: row0 'x^2' (3), separator 2, row1 starts at 5
  assert.equal(graphLine.currentLine(fieldFor(1), adapter).latex, 'x^2');
  const second = graphLine.currentLine(fieldFor(6), adapter);
  assert.equal(second.status, 'ok');
  assert.equal(second.rowIndex, 1);
  assert.equal(second.latex, 'y=2x+1');
});
