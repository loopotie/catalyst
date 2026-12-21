const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const project = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(project, 'app/src/app/main.js'), 'utf8');
const adapterStart = source.indexOf('        function showAutosolveFeedback(message = \'\') {');
const adapterEnd = source.indexOf('        function noteContextForSolver()', adapterStart);
assert(adapterStart >= 0 && adapterEnd > adapterStart, 'Could not locate the Auto Solve handler block');
const adapterSource = source.slice(adapterStart, adapterEnd);

function makeRuntime(withAdapter = false) {
  let animationCount = 0;
  let saveDraftCount = 0;
  class Element {
    constructor(id = '') { this.id = id; this.hidden = true; this.textContent = ''; this.children = []; this.listeners = {}; this.style = {}; this.attributes = {}; this.className = ''; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = [...children]; }
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
    setAttribute(name, value) { this.attributes[name] = value; }
    getBoundingClientRect() { return { left: 0, top: 0, right: 360, bottom: Math.max(80, 45 + this.children.length * 40), width: 360, height: Math.max(80, 45 + this.children.length * 40) }; }
    contains(target) { return target === this || this.children.includes(target); }
  }
  const field = {
    position: 0,
    listeners: {},
    mode: 'math',
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); },
    dispatchEvent(event) { for (const listener of this.listeners[event.type] || []) listener(event); },
    getValue(_start, end) { return this.value.slice(0, end); },
    getBoundingClientRect() { return { left: 40, top: 80, right: 600, bottom: 500, width: 560, height: 420 }; },
    getElementInfo() { return { bounds: { left: 80, right: 82, top: 120, bottom: 150, height: 30 } }; },
    focus() { this.focused = true; },
    hasFocus() { return true; },
    shadowRoot: { getElementById(id) { return id === 'autosolve-answer' ? { animate() { animationCount++; return { cancel() {} }; } } : null; } },
  };
  Object.defineProperty(field, 'value', {
    get() { return this._value || ''; },
    set(value) { this._value = value; this.dispatchEvent({ type: 'render' }); },
  });
  const feedback = new Element('autosolve-feedback');
  const menu = new Element('autosolve-menu');
  const menuActions = new Element('autosolve-menu-actions');
  const elements = { '#autosolve-feedback': feedback, '#autosolve-menu': menu, '#autosolve-menu-actions': menuActions };
  const document = {
    querySelector(selector) { return elements[selector] || null; },
    createElement(tagName = 'div') { const element = new Element(); element.tagName = tagName; return element; }
  };
  const runtime = {
    console,
    setTimeout,
    clearTimeout,
    field,
    Element,
    get animationCount() { return animationCount; },
    get saveDraftCount() { return saveDraftCount; },
    resetSaveDraftCount() { saveDraftCount = 0; },
    autosolveFadeAnimation: null,
    autosolveFadePending: false,
    matchMedia() { return { matches: false }; },
    feedback,
    menu,
    menuActions,
    currentId: 'test-note',
    autoSolveBusy: false,
    lastAutosolveState: null,
    autosolveMenuState: null,
    autosolveGeneration: 0,
    autosolvePendingRequest: null,
    autosolveSuppression: null,
    autosolveDeferredEvaluation: false,
    autosolveCommitting: false,
    autoSolveSettings: { expand: 'none', exactTrig: true, decimals: false, decimalPlaces: 2 },
    activeDefinitions: {},
    readActiveDefinitions() { return runtime.activeDefinitions; },
    definitionRows(rows = runtime.mathliveAdapter.splitTopLevelRows(runtime.mathliveAdapter.unwrapDisplayLines(field.value || ''))) {
      return rows.map((row, rowIndex) => {
        const match = row.trim().match(/^([a-z])\s*=\s*([0-9.]+)$/i);
        return match ? { variable: match[1], value: match[2], rowIndex, source: row.trim() } : null;
      }).filter(Boolean);
    },
    updateEditorLineRhythm() {}, saveDraft() { saveDraftCount++; }, scheduleCaretScroll() {},
    activeCaretBounds() { return { top: 120, bottom: 150, left: 80, right: 82, height: 30 }; },
    window: { innerWidth: 1200, innerHeight: 800, setTimeout(fn) { return setTimeout(fn, 0); } },
    document,
  };
  runtime.globalThis = runtime;
  vm.createContext(runtime);
  vm.runInContext(fs.readFileSync(path.join(project, 'app/vendor/compute-engine/compute-engine.min.js'), 'utf8'), runtime);
  vm.runInContext("globalThis.MathfieldElement={computeEngine:new globalThis[Symbol.for('io.cortexjs.compute-engine')].ComputeEngine()}", runtime);
  vm.runInContext(fs.readFileSync(path.join(project, 'app/src/autosolve/math-engine.js'), 'utf8'), runtime);
  vm.runInContext(fs.readFileSync(path.join(project, 'app/src/notepad/mathlive-adapter.js'), 'utf8'), runtime);
  runtime.mathliveAdapter = runtime.MathNoteMathLiveAdapter;
  if (withAdapter) vm.runInContext(adapterSource, runtime);
  return runtime;
}

const runtime = makeRuntime(true);
const evaluate = (latex, options = {}) => runtime.MathNoteMathEngine.evaluate({ latex, ...options });
const animatedAnswer = latex => latex;
function runEditor(value, position = value.length) {
  runtime.currentId = 'test-note';
  runtime.field.value = value;
  runtime.field.position = position;
  runtime.lastAutosolveState = null;
  runtime.autosolveMenuState = null;
  runtime.autosolvePendingRequest = null;
  runtime.autosolveSuppression = null;
  runtime.autosolveGeneration = 0;
  runtime.autosolveDeferredEvaluation = false;
  runtime.autoSolveBusy = false;
  runtime.autosolveFadePending = false;
  runtime.resetSaveDraftCount();
  runtime.menu.hidden = true;
  runtime.menuActions.replaceChildren();
  runtime.feedback.textContent = '';
  runtime.feedback.hidden = true;
  runtime.evaluateAutosolveTrigger();
  return {
    value: runtime.field.value,
    error: runtime.feedback.textContent,
    menuOpen: !runtime.menu.hidden,
    actionIds: runtime.autosolveMenuState?.actions.map(action => action.id) || [],
    actionLabels: runtime.autosolveMenuState?.actions.map(action => action.label) || []
  };
}

function chooseAction(actionId) {
  const outcome = runtime.selectAutosolveAction(actionId);
  return { outcome, value: runtime.field.value, error: runtime.feedback.textContent, menuOpen: !runtime.menu.hidden };
}

test('exact arithmetic and symbolic simplification', () => {
  assert.equal(evaluate('2+2').resultLatex, '4');
  assert.equal(evaluate('\\frac{1}{2}+\\frac{1}{3}').resultLatex, '\\frac{5}{6}');
  assert.equal(evaluate('\\frac{2}{6}').resultLatex, '\\frac{1}{3}');
  assert.equal(evaluate('2x+x').resultLatex, '3x');
  assert.equal(evaluate('x+\\frac{2}{4}').resultLatex, 'x+\\frac{1}{2}');
  assert.equal(evaluate('2x(1+2)^2*4/2+\\sin(90)').resultLatex, '36x+1');
});

test('sequence commands evaluate terms, finite sums, and verified geometric infinite sums', () => {
  const engine=runtime.MathNoteMathEngine;
  assert.equal(engine.evaluateSeries({expression:'n^2',operation:'term',index:3}).resultLatex,'9');
  assert.equal(engine.evaluateSeries({expression:'n^2',operation:'sum',index:6}).resultLatex,'91');
  assert.equal(engine.evaluateSeries({expression:'1+2+3\\ldots+n',operation:'sum',index:4}).resultLatex,'10');
  assert.equal(engine.evaluateSeries({expression:'1+2+3\\ldots+n',operation:'term',index:3}).resultLatex,'3');
  assert.equal(engine.evaluateSeries({expression:'2+5+8...+n',operation:'term',index:4}).resultLatex,'11');
  assert.equal(engine.evaluateSeries({expression:'2+5+8...+n',operation:'sum',index:4}).resultLatex,'26');
  assert.equal(engine.evaluateSeries({expression:'2+5+8....+n',operation:'sum',index:4}).resultLatex,'26');
  assert.equal(engine.evaluateSeries({expression:'2+6+18...+n',operation:'term',index:4}).resultLatex,'54');
  assert.equal(engine.evaluateSeries({expression:'2+6+18...+n',operation:'sum',index:4}).resultLatex,'80');
  assert.equal(engine.evaluateSeries({expression:'4+2+1...',operation:'sum',index:Infinity}).resultLatex,'8');
  assert.equal(engine.evaluateSeries({expression:'2+6+18...',operation:'sum',index:5}).resultLatex,'242');
  assert.match(engine.evaluateSeries({expression:'2+6+18...',operation:'sum',index:Infinity}).error,/diverges/i);
  assert.equal(engine.evaluateSeries({expression:'5+5+5...+n',operation:'sum',index:4}).resultLatex,'20');
  assert.match(engine.evaluateSeries({expression:'1+2..+n',operation:'sum',index:4}).error,/at least three dots/i);
  const infinite=engine.evaluateSeries({expression:'\\frac{1}{2^n}',operation:'sum',index:Infinity,settings:{decimalPlaces:4}});
  assert.equal(infinite.status,'success');
  assert.equal(infinite.resultLatex,'1');
  assert.equal(engine.evaluateSeries({expression:'1/n',operation:'sum',index:Infinity}).status,'unsupported');
});

test('graph input recognizes expressions and rearranges y equations only when needed', () => {
  const engine=runtime.MathNoteMathEngine;
  assert.equal(engine.prepareGraphFunction({expression:'x+1'}).expressionLatex,'x+1');
  for(const expression of ['\\sin(x)','\\sin x','sin(x)','sin x']){
    const prepared=engine.prepareGraphFunction({expression});
    assert.equal(prepared.status,'ok');
    assert.equal(prepared.expressionLatex,'\\sin(x)');
    assert.ok(Math.abs(Number(runtime.MathfieldElement.computeEngine.parse(prepared.expressionLatex).subs({x:1}).N().valueOf())-Math.sin(1))<1e-10);
  }
  for(const expression of ['y=\\sin^2 x','y=\\sin^{2}x','y=sin^2x','y=sin^2(x)']){
    const prepared=engine.prepareGraphFunction({expression});
    assert.equal(prepared.status,'ok');
    const value=Number(runtime.MathfieldElement.computeEngine.parse(prepared.expressionLatex).subs({x:.5}).N().valueOf());
    assert.ok(Math.abs(value-Math.sin(.5)**2)<1e-10,`${expression} should mean (sin(x))^2`);
  }
  assert.equal(engine.prepareGraphFunction({expression:'y=2x+2'}).expressionLatex,'2*x+2');
  const explicit=engine.prepareGraphFunction({expression:'y=2x+2y'});
  assert.equal(explicit.status,'ok');
  assert.equal(explicit.mode,'explicit');
  assert.equal(engine.evaluate({latex:`y=${explicit.expressionLatex}`}).status,'ok');
  const implicit=engine.prepareGraphFunction({expression:'2y+x+1'});
  assert.equal(implicit.status,'ok');
  assert.equal(engine.evaluate({latex:`2*${implicit.expressionLatex}+x+1`}).resultLatex,'0');
  const circle=engine.prepareGraphFunction({expression:'x^2+y^2=25'});
  assert.equal(circle.status,'ok');
  assert.equal(circle.mode,'implicit');
  assert.equal(engine.prepareGraphFunction({expression:'y^2=x'}).mode,'implicit');
  assert.equal(engine.prepareGraphFunction({expression:'x=2'}).mode,'implicit');
});

test('structured analysis offers stable verified actions without choosing one', () => {
  const analysis = runtime.MathNoteMathEngine.analyze({ expression: '2+2', sourceFormat: 'mathlive-latex' });
  assert.equal(analysis.status, 'ambiguous');
  assert.equal(analysis.topic, 'arithmetic');
  assert.deepEqual(Array.from(analysis.actions, action => action.id), [
    'expression.simplify.exact', 'expression.simplify.decimal'
  ]);
  assert.equal(analysis.actions[0].preview, '4');
  assert.equal(analysis.actions[0].exactness, 'exact');
  assert.equal(analysis.actions[1].exactness, 'approximate');

  const factorAnalysis = runtime.MathNoteMathEngine.analyze({ expression: 'x^2-5x+6' });
  assert.equal(factorAnalysis.status, 'ambiguous');
  assert.deepEqual(Array.from(factorAnalysis.actions, action => action.id), ['polynomial.factor','polynomial.roots']);
});

test('structured compute executes only a listed action and returns safe typed results', () => {
  const exact = runtime.MathNoteMathEngine.compute({ expression: '2+2', actionId: 'expression.simplify.exact' });
  assert.equal(exact.status, 'success');
  assert.equal(exact.resultLatex, '4');
  assert.equal(exact.exactness, 'exact');
  assert.equal(exact.resultPlainText, '4');
  assert.equal(exact.units, null);
  assert.equal(exact.steps.length, 0);

  const factor = runtime.MathNoteMathEngine.compute({ expression: 'x^2-5x+6', actionId: 'polynomial.factor' });
  assert.equal(factor.status, 'success');
  assert.equal(factor.resultLatex, '(x-2)(x-3)');
  assert.match(factor.checks.join(' '), /verification/i);

  const equation = runtime.MathNoteMathEngine.compute({ expression: '3x=78', actionId: 'equation.solve.exact' });
  assert.equal(equation.status, 'success');
  assert.equal(equation.resultLatex, 'x=26');

  const invalidAction = runtime.MathNoteMathEngine.compute({ expression: '2+2', actionId: 'physics.force' });
  assert.equal(invalidAction.status, 'unsupported');
  assert.equal(invalidAction.resultLatex, null);
});

test('structured analysis labels not-yet-supported curriculum topics honestly', () => {
  const geometry = runtime.MathNoteMathEngine.analyze({ expression: 'area of triangle' });
  assert.equal(geometry.status, 'unsupported');
  assert.equal(geometry.topic, 'geometry');
  assert.equal(geometry.actions.length, 0);
  assert.match(geometry.error, /not implemented yet/i);
  assert.equal(runtime.MathNoteMathEngine.analyze({ expression: '2+2', sourceFormat: 'plain-text' }).status, 'unsupported');
});

test('exact trig, decimal rounding, factorials, and ratios', () => {
  assert.equal(evaluate('\\sin(30)').resultLatex, '\\frac{1}{2}');
  assert.equal(evaluate('\\cos(60)').resultLatex, '\\frac{1}{2}');
  assert.equal(evaluate('\\sin(\\frac{\\pi}{2})').resultLatex, '1');
  assert.equal(evaluate('\\frac{2}{3}', { mode: 'decimal', settings: { decimalPlaces: 2 } }).resultLatex, '0.67');
  assert.equal(evaluate('2.675', { mode: 'decimal', settings: { decimalPlaces: 2 } }).resultLatex, '2.68');
  assert.equal(evaluate('5!').resultLatex, '120');
  assert.equal(evaluate('2:3').resultLatex, '\\frac{2}{3}');
  assert.equal(evaluate('\\ratio{2}{3}').resultLatex, '\\frac{2}{3}');
});

test('equations solve only a clear single variable and report identities', () => {
  assert.equal(evaluate('3x=78').resultLatex, 'x=26');
  assert.equal(evaluate('x+15y=x+14y').resultLatex, 'y=0');
  assert.equal(evaluate('2x+3y=2x+3y').resultLatex, '0');
  assert.equal(evaluate('1=2').resultLatex, '0=-1');
  assert.equal(evaluate('x+y=2x+1').resultLatex, '-x+y-1=0');
});

test('MIDT factoring and POLYN roots are verified for degrees two through four', () => {
  assert.equal(evaluate('x^2-5x+6', { intent: 'midt' }).resultLatex, '(x-2)(x-3)');
  assert.equal(evaluate('2x^2+5x+2', { intent: 'factor' }).resultLatex, '2(x+2)(x+\\frac{1}{2})');
  assert.equal(evaluate('x^2+2x-1', { intent: 'midt' }).resultLatex, '(x+1+\\sqrt{2})(x+1-\\sqrt{2})');
  assert.equal(evaluate('x^2+2x-1=0', { intent: 'roots' }).resultLatex, 'x=-\\sqrt{2}-1,\\;x=\\sqrt{2}-1');
  assert.equal(evaluate('0=x^2+2x-1', { intent: 'roots' }).resultLatex, 'x=-\\sqrt{2}-1,\\;x=\\sqrt{2}-1');
  assert.equal(evaluate('x^2-5x+6', { intent: 'polyn' }).resultLatex, 'x=2,\\;x=3');
  assert.equal(evaluate('x^3-6x^2+11x-6', { intent: 'roots' }).resultLatex, 'x=1,\\;x=2,\\;x=3');
  assert.equal(evaluate('x^4-5x^2+4', { intent: 'polyn' }).resultLatex, 'x=-2,\\;x=-1,\\;x=1,\\;x=2');
});

test('POLYN stress cases cover expanded and factorable cubic and quartic forms', () => {
  const cases = [
    ['x^3-8', 'x=2'],
    ['x^3+x^2-4x-4', 'x=-2,\\;x=-1,\\;x=2'],
    ['x^3-4x^2+5x-2', 'x=1,\\;x=2'],
    ['x^4-1', 'x=-1,\\;x=1'],
    ['x^4-10x^2+9', 'x=-3,\\;x=-1,\\;x=1,\\;x=3'],
    ['x^4+x^3-7x^2-x+6', 'x=-3,\\;x=-1,\\;x=1,\\;x=2'],
    ['(x-1)(x+1)(x-2)(x+2)', 'x=-2,\\;x=-1,\\;x=1,\\;x=2'],
    ['48x^3+40x^2+11x+1', 'x=-\\frac{1}{3},\\;x=-\\frac{1}{4}'],
    ['-6x^3+11x^2-6x+1', 'x=\\frac{1}{3},\\;x=\\frac{1}{2},\\;x=1'],
    ['-24x^4-26x^3-9x^2-x', 'x=-\\frac{1}{2},\\;x=-\\frac{1}{3},\\;x=-\\frac{1}{4},\\;x=0']
  ];
  for (const [expression, expected] of cases) {
    const analysis = runtime.MathNoteMathEngine.analyze({ expression });
    assert.ok(analysis.actions.some(action => action.id === 'polynomial.roots'), expression);
    const result = runtime.MathNoteMathEngine.compute({ expression, actionId: 'polynomial.roots' });
    assert.equal(result.status, 'success', expression);
    assert.equal(result.resultLatex, expected, expression);
  }
});

test('POLYN solves irreducible cubics with exact Cardano and trigonometric forms', () => {
  const cases = ['3x^3+2x^2+x+9', '3x^3+2x^2+x+3', '3x^3+2x^2+x+1', 'x^3-3x+1'];
  const engine = runtime.MathfieldElement.computeEngine;
  for (const expression of cases) {
    const analysis = runtime.MathNoteMathEngine.analyze({ expression });
    assert.ok(analysis.actions.some(action => action.id === 'polynomial.roots'), expression);
    const result = runtime.MathNoteMathEngine.compute({ expression, actionId: 'polynomial.roots' });
    assert.equal(result.status, 'success', expression);
    for (const answer of result.resultLatex.split(/,\\;/)) {
      const rootLatex = answer.replace(/^x=/, '');
      const root = engine.parse(rootLatex);
      assert.ok(root, `${expression}: parse ${rootLatex}`);
      const polynomial = engine.parse(expression);
      const residual = Number(polynomial.subs({ x: root }).evaluate().N().valueOf());
      assert.ok(Number.isFinite(residual) && Math.abs(residual) < 1e-8, `${expression}: residual ${residual}`);
    }
  }
  const solvedEquation = runtime.MathNoteMathEngine.evaluate({ latex: '3x^3+2x^2+x+9=0' });
  assert.equal(solvedEquation.operation, 'solve-equation');
  assert.match(solvedEquation.resultLatex, /^x=/);
  for (const expression of cases.slice(0, 3)) {
    assert.equal(runEditor(`\\displaylines{${expression}\\\\=POLYN}`).error, '');
    assert.match(runtime.field.value, /x=/);
  }
  const menuSource = `\\displaylines{${cases[0]}\\\\==}`;
  assert.equal(runEditor(menuSource).menuOpen, true);
  assert.ok(runtime.autosolveMenuState.actions.some(action => action.id === 'polynomial.roots'));
  assert.equal(chooseAction('polynomial.roots').error, '');
  assert.match(runtime.field.value, /x=/);
});

test('equivalent quadratic forms produce one canonical, ordered radical result', () => {
  const expected = 'x=-\\sqrt{2}-1,\\;x=\\sqrt{2}-1';
  const equivalent = [
    'x^2+2x-1=0', '0=x^2+2x-1', 'x^2+2x=1', '1=x^2+2x',
    '(x+1)^2=2', '2=(x+1)^2', '2x^2+4x-2=0', '-x^2-2x+1=0',
    'x^2+2\\cdot x-1=0', 'x^2-1+2x=0', 'x^2+2x+(-1)=0',
  ];
  for (const latex of equivalent) {
    assert.equal(evaluate(latex, { intent: 'roots' }).resultLatex, expected, latex);
  }
  for (let i = 0; i < 25; i++) {
    assert.equal(evaluate(equivalent[i % equivalent.length], { intent: 'roots' }).resultLatex, expected);
  }
});

test('root and factor modes reject unsafe or non-real cases without poisoning later work', () => {
  for (const latex of ['x^5-1', 'x+y=0']) assert.equal(evaluate(latex, { intent: 'roots' }).success, false, latex);
  for (const latex of ['x^2+1', 'x^2+x+1', 'x^2-2']) {
    const result = evaluate(latex, { intent: 'roots' });
    assert.equal(result.success, true, `${latex}: ${JSON.stringify(result)}`);
    assert.equal(result.operation, 'roots');
  }
  assert.equal(evaluate('x^3-1', { intent: 'midt' }).success, false);
  for (const latex of ['x^2+1', 'x^2-2']) {
    const result = evaluate(latex, { intent: 'midt' });
    assert.equal(result.success, true, `${latex}: ${JSON.stringify(result)}`);
    assert.equal(result.operation, 'factor');
  }
  assert.equal(evaluate('x^2+2x-1=0', { intent: 'roots' }).resultLatex, 'x=-\\sqrt{2}-1,\\;x=\\sqrt{2}-1');
});

test('function substitution uses the formal parameter and exact call argument', () => {
  const context = { functions: { f: { variable: 'x', bodyLatex: 'x+1' }, A: { variable: 'a', bodyLatex: 'a^2' } } };
  assert.equal(evaluate('f(-1)', { context }).resultLatex, '0');
  assert.equal(evaluate('A(-1)', { context }).resultLatex, '1');
  assert.equal(evaluate('f(x)=x+1=f(-1)').resultLatex, '0');
  assert.equal(evaluate('f(x)=x+1f(-1)').resultLatex, '0');
});

test('safe failures leave future calculations available', () => {
  assert.equal(evaluate('x+1').reason, 'no-change');
  assert.equal(evaluate('bad math').reason, 'text-in-math');
  assert.equal(evaluate('2^999').reason, 'resource-limit');
  assert.equal(evaluate('171!').reason, 'resource-limit');
  assert.equal(evaluate('x^5-1', { intent: 'roots' }).reason, 'polynomial-degree');
  assert.equal(evaluate('\\tan(90)').reason, 'invalid-result');
  assert.equal(evaluate('2+2').resultLatex, '4');
});

test('recommendation parser handles implicit variable multiplication before parentheses', () => {
  const expression = String.raw`\frac{3x(2+5)^2}{7}+\frac{2x}{3}(\frac56+\frac79)+4x\sin(30^{\circ})+\frac{8x^2-2x^2}{3x}-2\pi+\pi`;
  const result = evaluate(expression);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.resultLatex, String.raw`\frac{704x}{27}-\pi`);
});

test('recommendation parser treats adjacent x and y variables as multiplication, not prose', () => {
  const expression = String.raw`\frac{\sqrt[3]{8x^6y^3}}{2xy}+\frac{3x^2y}{4}(\frac56-\frac13)-\frac{2x^3y}{x}+\frac{\sin(30^{\circ})}{\cos(60^{\circ})}+\frac{\pi}{2}-\frac{\pi}{6}`;
  const result = evaluate(expression);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.match(result.resultLatex, /x/);
  assert.match(result.resultLatex, /y/);
  assert.match(result.resultLatex, /\\pi/);
  assert.equal(evaluate('bad math').reason, 'text-in-math');
});

test('recommendation parser accepts sized grouping, division symbols, spacing, and finite sums together', () => {
  const expression = String.raw`\left\{\frac{\left[\,\sqrt{\,49x^8y^6\,}-\sqrt[3]{\,8x^6y^9\,}\right]}{\,\left(\frac32x^2y\right)}\right\}\;\div\;\left[\frac{\,\left(5x^3y^{-2}\right)^2\,}{\,\left(\frac{25}{4}x^4y^{-4}\right)}\right]\;+\;\sum_{k=1}^4\left(\frac{(-1)^{k+1}}{k(k+1)}\right)\;-\;\frac{\tan\!\left(\frac{\pi}{4}\right)}{\sin\!\left(\frac{\pi}{6}\right)}\;+\;\left|\frac{3x-6x}{\,2x\,}\right|`;
  const result = evaluate(expression);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.match(result.resultLatex, /\\sqrt/);
  assert.match(result.resultLatex, /-\\frac\{2\}\{15\}/);
});

test('derivative of a bracketed finite sum stays scoped before angle terms', () => {
  const expression = String.raw`\frac{d}{dx}\left[\sum_{k=1}^4\left(x^{k}+i^{k}\right)\right]+\sin\left(\frac{\pi}{6}\text{ rad}\right)+\cos\left(50\text{ grad}\right)`;
  const result = evaluate(expression);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.match(result.resultLatex, /4x\^3/);
  assert.match(result.resultLatex, /3x\^2/);
  assert.match(result.resultLatex, /2x/);
  assert.match(result.resultLatex, /\\sqrt\{2\}/);
  assert.doesNotMatch(result.resultLatex, /\\text|\\sum|\\frac\{d\}/);
});

test('bare == recommends only available actions and waits for an explicit choice', () => {
  const separate = '\\displaylines{2+2\\\\==}';
  for (const source of [separate, '\\displaylines{2+2==}']) {
    const result = runEditor(source);
    assert.equal(result.value, source);
    assert.equal(result.error, '');
    assert.equal(result.menuOpen, true);
    assert.deepEqual(Array.from(result.actionIds), ['expression.simplify.exact', 'expression.simplify.decimal']);
  }
  runEditor(separate);
  const selected = chooseAction('expression.simplify.exact');
  assert.equal(selected.value, `\\displaylines{2+2\\\\${animatedAnswer('4')}}`);
  assert.equal(selected.menuOpen, false);
  assert.equal(runtime.saveDraftCount, 1);
  assert.match(runtime.lastAutosolveState.resultLatex, /4/);
});

test('explicit solve-for row isolates the requested variable symbolically', () => {
  const solved = runEditor('\\displaylines{x+y=21\\\\y=\\\\==}');
  assert.match(solved.value, /^\\displaylines\{x\+y=21\\\\y=\\\\/);
  assert.match(solved.value, /y=21-x/);
  assert.equal(solved.menuOpen, false);
  assert.equal(solved.error, '');

  const fractional = runEditor('\\displaylines{2x+3y=12\\\\y=\\\\==}');
  assert.match(fractional.value, /y=4-\\frac\{2x\}\{3\}/);

  const forX = runEditor('\\displaylines{x+y=21\\\\x=\\\\==}');
  assert.match(forX.value, /x=21-y/);

  const unsupported = runEditor('\\displaylines{y^2=4\\\\y=\\\\==}');
  assert.equal(unsupported.value, '\\displaylines{y^2=4\\\\y=\\\\==}');
  assert.match(unsupported.error, /not linear/);
});

test('seeded Auto Solve stress: equation → target variable → == stays correct across varied linear forms', () => {
  // Deterministic pseudo-random cases make failures reproducible without an
  // online AI/API or additional test dependency. Each case exercises the same
  // editor handler as the manual y= workflow, not only the math engine.
  let seed = 0x4d4f4c59;
  const nextInt = maximum => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % maximum;
  };
  const coefficient = () => {
    const value = nextInt(19) - 9;
    return value === 0 ? 1 : value;
  };
  for (let index = 0; index < 120; index++) {
    const a = coefficient(), b = coefficient(), c = nextInt(81) - 40;
    const expression = `${a}x+${b}y=${c}`;
    const solved = runtime.MathNoteMathEngine.solveForLinear({ expression, variable: 'y' });
    assert.equal(solved.status, 'ok', `${expression}: ${solved.error || 'not solved'}`);
    assert.ok(solved.resultLatex && runtime.MathNoteMathEngine.normalizeLatex(solved.resultLatex), `${expression}: empty result`);

    const source = `\\displaylines{${expression}\\\\y=\\\\==}`;
    const result = runEditor(source);
    assert.equal(result.menuOpen, false, `${expression}: trigger menu remained open`);
    assert.equal(result.error, '', `${expression}: ${result.error}`);
    assert.ok(result.value.includes('y='), `${expression}: no answer was inserted`);
    assert.match(result.value, /y=/, `${expression}: result did not isolate y`);
  }
});

test('== recommendations do not depend on a potentially stale MathLive caret offset', () => {
  const source = '\\displaylines{x+x\\\\==}';
  const result = runEditor(source, 0);
  assert.equal(result.menuOpen, true);
  assert.ok(result.actionIds.includes('expression.simplify.exact'));
  assert.equal(chooseAction('expression.simplify.exact').value, `\\displaylines{x+x\\\\${animatedAnswer('2x')}}`);

  const inlineSource = '\\displaylines{x+x==}';
  assert.equal(runEditor(inlineSource, 0).menuOpen, true);
  assert.equal(chooseAction('expression.simplify.exact').value, `\\displaylines{${animatedAnswer('2x')}}`);
});

test('== on a middle row opens the menu and inserts without shifting rows below', () => {
  const source = '\\displaylines{1+1\\\\2+2\\\\==\\\\4+4\\\\5+5}';
  const position = '\\displaylines{1+1\\\\2+2\\\\=='.length;
  const result = runEditor(source, position);
  assert.equal(result.menuOpen, true);
  assert.ok(result.actionIds.includes('expression.simplify.exact'));
  const inserted = chooseAction('expression.simplify.exact');
  assert.equal(inserted.error, '');
  assert.equal(inserted.value, '\\displaylines{1+1\\\\2+2\\\\4\\\\4+4\\\\5+5}');
});

test('recommendations expose factor and roots for already simplified polynomials', () => {
  const source = '\\displaylines{x^2+2x+1\\\\==}';
  const result = runEditor(source);
  assert.equal(result.value, source);
  assert.equal(result.menuOpen, true);
  assert.deepEqual(Array.from(result.actionIds), ['polynomial.factor', 'polynomial.roots']);
  assert.equal(result.actionLabels[0], 'Factor polynomial');
  assert.equal(chooseAction('polynomial.factor').value, `\\displaylines{x^2+2x+1\\\\${animatedAnswer('(x+1)(x+1)')}}`);
});

test('Auto Solve menu uses MathLive’s styled inline math element for previews', () => {
  runtime.MathLive = {
    convertLatexToSpeakableText: () => 'x squared plus two x plus one'
  };
  runEditor('\\displaylines{x^2+2x+1\\\\==}');
  const preview = runtime.menuActions.children[0].children[1];
  assert.equal(preview.children[0].tagName, 'math-span');
  assert.equal(preview.children[0].textContent, runtime.autosolveMenuState.actions[0].preview);
  assert.equal(preview.children[0].attributes.role, 'img');
  delete runtime.MathLive;
});

test('repeated == requests replace one menu instead of duplicating choices', () => {
  const source = '\\displaylines{2+2\\\\==}';
  runEditor(source);
  const firstGeneration = runtime.autosolveMenuState.generation;
  runtime.evaluateAutosolveTrigger();
  assert.equal(runtime.field.value, source);
  assert.equal(runtime.menu.hidden, false);
  assert.notEqual(runtime.autosolveMenuState.generation, firstGeneration);
  assert.equal(runtime.menuActions.children.length, 2);
});

test('one-action recommendation menu evaluates recognized functions and uses preceding note definitions', () => {
  const source = '\\displaylines{f\\left(x\\right)=x+1\\\\f\\left(-1\\right)\\\\==}';
  const result = runEditor(source);
  assert.equal(result.value, source);
  assert.equal(result.menuOpen, true);
  assert.ok(result.actionIds.includes('function.evaluate.exact'));
  assert.equal(chooseAction('function.evaluate.exact').value,
    `\\displaylines{f\\left(x\\right)=x+1\\\\f\\left(-1\\right)\\\\${animatedAnswer('0')}}`);
});

test('explicit MIDT, POLYN, FUNC, and SOLVE commands retain their mapped engine actions', () => {
  assert.equal(runEditor('\\displaylines{x^2-5x+6\\\\=MIDT}').value,
    `\\displaylines{x^2-5x+6\\\\${animatedAnswer('(x-2)(x-3)')}}`);
  assert.equal(runEditor('\\displaylines{x^2-5x+6\\\\=POLYN}').value,
    `\\displaylines{x^2-5x+6\\\\${animatedAnswer('x=2,\\;x=3')}}`);
  assert.equal(runEditor('\\displaylines{f(x)=x+1\\\\f(-1)\\\\=FUNC}').value,
    `\\displaylines{f(x)=x+1\\\\f(-1)\\\\${animatedAnswer('0')}}`);
  assert.equal(runEditor('\\displaylines{3x=78\\\\=SOLVE}').value,
    `\\displaylines{3x=78\\\\${animatedAnswer('x=26')}}`);
  assert.equal(runEditor('\\displaylines{x^3-6x^2+11x-6\\\\=POLYN}').value,
    `\\displaylines{x^3-6x^2+11x-6\\\\${animatedAnswer('x=1,\\;x=2,\\;x=3')}}`);
  assert.equal(runEditor('\\displaylines{x^4-5x^2+4\\\\=POLYN}').value,
    `\\displaylines{x^4-5x^2+4\\\\${animatedAnswer('x=-2,\\;x=-1,\\;x=1,\\;x=2')}}`);
});

test('MIDT and POLYN work when MathLive wraps keyboard-entered command text', () => {
  assert.equal(runEditor('\\displaylines{x^2-5x+6\\\\=\\mathrm{MIDT}}').error, '');
  assert.equal(runtime.field.value, `\\displaylines{x^2-5x+6\\\\${animatedAnswer('(x-2)(x-3)')}}`);
  assert.equal(runEditor('\\displaylines{x^{3}-6x^{2}+11x-6\\\\\\text{=POLYN}}').error, '');
  assert.equal(runtime.field.value, `\\displaylines{x^{3}-6x^{2}+11x-6\\\\${animatedAnswer('x=1,\\;x=2,\\;x=3')}}`);
  assert.equal(runEditor('\\displaylines{48x^{3}+40x^{2}+11x+1\\\\=POLYN}').error, '');
  assert.equal(runtime.field.value, `\\displaylines{48x^{3}+40x^{2}+11x+1\\\\${animatedAnswer('x=-\\frac{1}{3},\\;x=-\\frac{1}{4}')}}`);
});

test('POLYN accepts the marked factor output produced by MIDT as its source', () => {
  const midt = runEditor('\\displaylines{x^2-5x+6\\\\=MIDT}').value;
  const input = `${midt.slice(0, -1)}\\\\=POLYN}`;
  const result = runEditor(input);
  assert.equal(result.error, '');
  assert.equal(result.value, `\\displaylines{x^2-5x+6\\\\${animatedAnswer('(x-2)(x-3)')}\\\\${animatedAnswer('x=2,\\;x=3')}}`);
});

test('== recommends POLYN roots for MathLive cubic and fourth-power notation', () => {
  const cases = [
    ['\\displaylines{x^{3}-6x^{2}+11x-6\\\\==}', 'x=1,\\;x=2,\\;x=3'],
    ['\\displaylines{x^{4}-5x^{2}+4\\\\==}', 'x=-2,\\;x=-1,\\;x=1,\\;x=2']
  ];
  for (const [source, roots] of cases) {
    const result = runEditor(source);
    assert.equal(result.menuOpen, true, source);
    assert.ok(result.actionIds.includes('polynomial.roots'), source);
    const rowLatex = source.slice(source.indexOf('{') + 1, source.indexOf('\\\\=='));
    assert.equal(chooseAction('polynomial.roots').value, source.replace('\\\\==}', `\\\\${animatedAnswer(roots)}}`));
  }
});

test('inline recommendation and named triggers, plus .== legacy decimal mode', () => {
  const inlineSource = '\\displaylines{2+2==}';
  assert.equal(runEditor(inlineSource).value, inlineSource);
  assert.equal(runtime.autosolveMenuState.snapshot.inlineExpression, '2+2');
  assert.equal(chooseAction('expression.simplify.exact').value, `\\displaylines{${animatedAnswer('4')}}`);
  assert.equal(runEditor('\\displaylines{\\frac{2}{3}.==}').value, `\\displaylines{${animatedAnswer('0.67')}}`);
  assert.equal(runEditor('\\displaylines{x^2-5x+6= MIDT}').value, `\\displaylines{x^2-5x+6${animatedAnswer('=(x-2)(x-3)')}}`);
  const bad = '\\displaylines{f\\left(x\\right)=x+1f\\left(2\\right)+ordinarytext==}';
  assert.equal(runEditor(bad).value, bad);
  assert.equal(runtime.menu.hidden, true);
});

test('SUM and TERM commands insert finite series results', () => {
  const adapter=runtime.MathNoteMathLiveAdapter;
  assert.equal(adapter.findTrigger('1+2+3...=SUM').kind,'pending-command');
  assert.equal(adapter.findTrigger('1+2+3...=SUM(n=20').kind,'pending-command');
  assert.equal(adapter.findTrigger('1+2+3...=SUM(n=200)').kind,'command:SUM');
  assert.equal(adapter.parseRegisteredCommand('TERM','(n=20').status,'pending');
  assert.equal(runEditor('\\displaylines{n^2=TERM(n=3)}').value,'\\displaylines{n^2=9}');
  assert.equal(runEditor('\\displaylines{n^2=SUM(n=6)}').value,'\\displaylines{n^2=91}');
  assert.equal(runEditor('\\displaylines{1+2+3\\ldots+n=SUM\\left(n=4\\right)}').value,'\\displaylines{1+2+3\\ldots+n=10}');
  assert.equal(runEditor('\\displaylines{1+2+3\\ldots+n=TERM\\left(n=3\\right)}').value,'\\displaylines{1+2+3\\ldots+n=3}');
  assert.match(runEditor('\\displaylines{1/n=SUM(n=\\infty)}').error,/Infinite sums are currently supported/);
  assert.match(runEditor('\\displaylines{1+2..+n=SUM(n=4)}').error,/at least three dots/i);
});


test('inline variable values target a prior equation and reject definition-only conflicts', () => {
  runtime.activeDefinitions = {};
  const source = '\\displaylines{x=1\\\\x+1=3\\\\x=2==}';
  const result = runEditor(source);
  assert.equal(result.menuOpen, true);
  assert.equal(runtime.autosolveMenuState.snapshot.normalizedExpression, '(2)+1=3');

  const definitionsOnly = '\\displaylines{x=1\\\\x=2==}';
  const rejected = runEditor(definitionsOnly);
  assert.equal(rejected.value, definitionsOnly);
  assert.equal(rejected.menuOpen, false);
  assert.match(rejected.error, /no earlier equation containing x/);

  const inconsistent = '\\displaylines{x+1=5\\\\x=2==}';
  const inconsistentResult = runEditor(inconsistent);
  assert.equal(inconsistentResult.value, inconsistent);
  assert.equal(inconsistentResult.menuOpen, false);
  assert.match(inconsistentResult.error, /equation inconsistent/);

  runtime.activeDefinitions = { x: { value: '1', source: 'x=1', rowIndex: 0 } };
  const conflict = '\\displaylines{x=1\\\\x=2\\\\==}';
  const conflictResult = runEditor(conflict);
  assert.equal(conflictResult.value, conflict);
  assert.equal(conflictResult.menuOpen, false);
  assert.match(conflictResult.error, /Conflicting definition for x/);
  runtime.activeDefinitions = {};
});


test('unknown, invalid, unavailable, and ambiguous explicit commands preserve source', () => {
  for (const [source, message] of [
    ['\\displaylines{2+2\\\\=BOGUS}', /Unknown Auto Solve command/],
    ['\\displaylines{2+2\\\\=CNV()}', /Use =CNV\(target-unit\)/],
    ['\\displaylines{2+2\\\\=CNV(foo)}', /Unknown CNV target unit/],
    ['\\displaylines{2+2\\\\=CNV(m)}', /Unit conversion is not implemented/],
    ['\\displaylines{1,2,3\\\\=AVG}', /Statistics are not implemented/],
    ['\\displaylines{1,2,3\\\\=MODE}', /Statistics are not implemented/],
    ['\\displaylines{(1,2)\\\\=VCT}', /Vector operations are not implemented/],
    ['\\displaylines{x+y=3\\\\=SOLVE}', /solves equations only when one variable/]
  ]) {
    const result = runEditor(source);
    assert.equal(result.value, source);
    assert.equal(result.menuOpen, false);
    assert.match(result.error, message);
  }
  const unsupported = '\\displaylines{x^5-1\\\\==}';
  const noActions = runEditor(unsupported);
  assert.equal(noActions.value, unsupported);
  assert.equal(noActions.menuOpen, false);
  assert.match(noActions.error, /not implemented yet|No verified Auto Solve action|No meaningful simplification/i);
});

test('menu cancellation, typing, Escape, cursor movement, and note changes are safe', () => {
  const source = '\\displaylines{2+2\\\\==}';
  runEditor(source);
  runtime.cancelAutosolveForInput();
  assert.equal(runtime.menu.hidden, false, 'a duplicate input event with unchanged MathLive content keeps the menu open');
  runtime.field.value = source.replace('2+2', '2+3');
  runtime.cancelAutosolveForInput();
  assert.equal(runtime.menu.hidden, true);
  runtime.evaluateAutosolveTrigger();
  assert.equal(runtime.menu.hidden, true, 'typing after == keeps the same request dismissed');
  assert.equal(runtime.field.value, source.replace('2+2', '2+3'));
  runtime.autosolveSuppression = null;

  runEditor(source);
  assert.equal(runtime.handleAutosolveEscape(), true);
  assert.equal(runtime.field.focused, true);
  assert.equal(runtime.menu.hidden, true);
  assert.equal(runtime.field.value, source);

  runEditor(source);
  runtime.field.position = '\\displaylines{2+2'.length;
  runtime.handleAutosolveCaretChange();
  assert.equal(runtime.menu.hidden, true);
  assert.equal(runtime.field.value, source);

  runEditor(source);
  runtime.dismissAutosolveMenu('note-switch');
  runtime.currentId = 'other-note';
  assert.equal(runtime.menu.hidden, true);
  assert.equal(runtime.autosolveSuppression, null);
  assert.equal(runtime.field.value, source);
});

test('stale source and asynchronous compute results cannot insert into changed notes', async () => {
  const source = '\\displaylines{2+2\\\\==}';
  runEditor(source);
  runtime.field.value = source.replace('2+2', '2+3');
  assert.equal(runtime.selectAutosolveAction('expression.simplify.exact'), false);
  assert.equal(runtime.field.value, source.replace('2+2', '2+3'));

  runEditor(source);
  let resolveCompute;
  const engine = runtime.MathNoteMathEngine;
  runtime.MathNoteMathEngine = {
    ...engine,
    compute(args) { return new Promise(resolve => { resolveCompute = () => resolve(engine.compute(args)); }); }
  };
  runtime.selectAutosolveAction('expression.simplify.exact');
  runtime.currentId = 'switched-note';
  runtime.field.value = '\\displaylines{9+9}';
  runtime.cancelAutosolveForInput();
  resolveCompute();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(runtime.field.value, '\\displaylines{9+9}');
  assert.equal(runtime.autoSolveBusy, false);
  runtime.MathNoteMathEngine = engine;
});

test('selected actions preserve live recalculation when the source changes', () => {
  runEditor('\\displaylines{1+1\\\\==}');
  chooseAction('expression.simplify.exact');
  assert.equal(runtime.field.value, `\\displaylines{1+1\\\\${animatedAnswer('2')}}`);

  for (let addend = 2; addend <= 14; addend++) {
    runtime.field.value = runtime.field.value.replace(/1\+\d+/, `1+${addend}`);
    runtime.field.position = `\\displaylines{1+${addend}`.length;
    runtime.evaluateAutosolveTrigger();
    assert.equal(runtime.field.value, `\\displaylines{1+${addend}\\\\${animatedAnswer(`${addend + 1}`)}}`);
  }
});

test('MathLive answer markers remain excluded from analysis input', () => {
  const source = '\\displaylines{x+x\\htmlId{autosolve-answer}{2x}+x^2==}';
  const result = runEditor(source);
  assert.equal(result.menuOpen, true);
  assert.ok(result.actionIds.includes('expression.simplify.exact'));
  assert.equal(runtime.autosolveMenuState.snapshot.normalizedExpression, 'x+x+x^2');
  const separate = runEditor('\\displaylines{x+x\\htmlId{autosolve-answer}{2x}\\\\==}');
  assert.equal(separate.menuOpen, true);
  assert.ok(separate.actionIds.length > 0);
});

test('inequality solving returns exact interval unions and rejects non-polynomials', () => {
  const engine = runtime.MathNoteMathEngine;
  const solve = expression => engine.compute({ expression, actionId: 'inequality.solve.exact' });
  for (const [expression, expected] of [
    ['x^2-1>0', 'x\\in(-\\infty,-1)\\cup(1,\\infty)'],
    ['x^2-1<0', 'x\\in(-1,1)'],
    ['x^2-5x+6\\le 0', 'x\\in[2,3]'],
    ['\\frac{x-1}{x+2}>0', 'x\\in(-\\infty,-2)\\cup(1,\\infty)'],
    ['x^2+1>0', '\\mathbb{R}'],
    ['x^2+1<0', '\\text{no solution}'],
    ['(x-2)^2\\le 0', 'x=2']
  ]) {
    const result = solve(expression);
    assert.equal(result.status, 'success', `${expression}: ${result.error || ''}`);
    assert.equal(result.resultLatex, expected, expression);
    assert.deepEqual(Array.from(result.checks), ['Solution intervals were tested against the original inequality.']);
  }
  for (const expression of ['x^5-x>0', '\\sin(x)>0']) {
    const result = solve(expression);
    assert.equal(result.status, 'unsupported', expression);
    assert.match(result.error, /polynomial|degree 4/i, expression);
  }
  const analysis = engine.analyze({ expression: 'x^2-1>0' });
  assert.equal(analysis.actions[0].id, 'inequality.solve.exact');
  assert.equal(analysis.actions[0].preview, 'x\\in(-\\infty,-1)\\cup(1,\\infty)');
});
