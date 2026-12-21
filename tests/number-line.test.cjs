const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const project = path.resolve(__dirname, '..');
const runtime = { console };
runtime.globalThis = runtime;
vm.createContext(runtime);
vm.runInContext(fs.readFileSync(path.join(project, 'app/src/graph/number-line.js'), 'utf8'), runtime);
const nl = runtime.MathNoteNumberLine;

test('settings normalization keeps finite bounds ordered', () => {
  const s = nl.normalizeSettings({ lower: 5, upper: -5 });
  assert.equal(s.lower, -5);
  assert.equal(s.upper, 5);
  assert.equal(nl.validateSettings({ lower: 3, upper: 3 }).status, 'invalid');
  assert.equal(nl.validateSettings({ lower: 0, upper: 10 }).status, 'ok');
});

test('nice tick steps and snapping', () => {
  assert.equal(nl.niceStep(20, 8), 5);
  assert.equal(nl.niceStep(100, 8), 20);
  assert.equal(nl.snapToStep(3.4, 2), 4);
  assert.equal(nl.snapToStep(-1.2, 0.5), -1);
  const s = nl.normalizeSettings({ lower: 0, upper: 100, tickInterval: 'auto' });
  assert.equal(nl.tickStep(s), 20);
});

test('display range extends beyond finite bounds for infinite ends', () => {
  const finite = nl.displayRange({ lower: 0, upper: 10 });
  assert.ok(finite.min < 0 && finite.max > 10);
  const leftInf = nl.displayRange({ lower: 0, upper: 10, extendLeft: true });
  assert.ok(leftInf.min < finite.min);
  assert.equal(leftInf.max, finite.max);
  const ticks = nl.ticksInRange({ lower: 0, upper: 10 }, finite);
  assert.ok(ticks.includes(0) && ticks.includes(10));
});

test('relation labels follow endpoint type and direction', () => {
  assert.equal(nl.relationLabel({ mode: 'inequality', boundary: 3, endpoint: 'closed', direction: 'right' }), 'x ≥ 3');
  assert.equal(nl.relationLabel({ mode: 'inequality', boundary: 3, endpoint: 'open', direction: 'right' }), 'x > 3');
  assert.equal(nl.relationLabel({ mode: 'inequality', boundary: -2, endpoint: 'closed', direction: 'left' }), 'x ≤ -2');
  assert.equal(nl.relationLabel({ mode: 'basic', boundary: 3 }), '');
});

test('parseInequality handles rays, reversed rays, and compounds', () => {
  const ray = nl.parseInequality('x > 10');
  assert.equal(ray.status, 'ok'); assert.equal(ray.boundary, 10); assert.equal(ray.endpoint, 'open'); assert.equal(ray.direction, 'right');
  const closed = nl.parseInequality('x \\ge 10');
  assert.equal(closed.endpoint, 'closed');
  assert.equal(nl.parseInequality('x < 3').direction, 'left');
  assert.equal(nl.parseInequality('10 < x').direction, 'right');
  assert.equal(nl.parseInequality('3 \\ge x').direction, 'left');
  const bounded = nl.parseInequality('-2 < x \\le 5');
  assert.equal(bounded.status, 'ok');
  assert.equal(bounded.kind, 'bounded');
  assert.equal(bounded.lowerBound, -2); assert.equal(bounded.upperBound, 5);
  assert.equal(bounded.endpointLow, 'open'); assert.equal(bounded.endpointHigh, 'closed');
  assert.equal(nl.parseInequality('x >').status, 'invalid');
  assert.equal(nl.parseInequality('2x > 5').status, 'invalid');
  assert.equal(nl.relationLabel({ mode: 'inequality', interval: { lower: -2, upper: 5, endpointLow: 'open', endpointHigh: 'closed' } }), '-2 < x ≤ 5');
  assert.match(nl.inequalityLatex({ mode: 'inequality', boundary: 10, endpoint: 'open', direction: 'right' }), /x>10/);
});

test('drawNumberLine renders without a DOM (stub canvas)', () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_t, prop) => (typeof prop === 'string' ? (...args) => calls.push([prop, ...args]) : undefined), set: () => true });
  const canvas = { width: 640, height: 220, getContext: () => ctx };
  const geometry = nl.drawNumberLine(canvas, { mode: 'inequality', lower: -5, upper: 5, boundary: 2, endpoint: 'open', direction: 'right', extendRight: true });
  assert.ok(geometry.range);
  assert.ok(calls.length > 10);
});
