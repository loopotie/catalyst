const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const project = path.resolve(__dirname, '..');
const runtime = { console };
runtime.globalThis = runtime;
vm.createContext(runtime);
vm.runInContext(fs.readFileSync(path.join(project, 'app/src/drawing/geometry-engine.js'), 'utf8'), runtime);
const engine = runtime.MathNotepadGeometryEngine;

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} !== ${expected}`);
// Engine returns vm-realm objects; compare structurally instead of by prototype.
const eq = (actual, expected) => assert.equal(JSON.stringify(actual), JSON.stringify(expected));

test('verticesForObject mirrors persisted kinds', () => {
  eq(engine.verticesForObject({ kind: 'line', w: 10, h: 4 }), [{ x: -5, y: 0 }, { x: 5, y: 0 }]);
  eq(engine.verticesForObject({ kind: 'rectangle', w: 10, h: 6 }), [{ x: -5, y: -3 }, { x: 5, y: -3 }, { x: 5, y: 3 }, { x: -5, y: 3 }]);
  eq(engine.verticesForObject({ kind: 'circle', w: 10, h: 10 }), []);
  eq(engine.verticesForObject({ kind: 'ellipse', w: 10, h: 6 }), []);
  eq(engine.verticesForObject({ kind: 'custom', w: 1, h: 1, customPoints: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }), [{ x: 1, y: 2 }, { x: 3, y: 4 }]);
});

test('world/local points round-trip under rotation', () => {
  const object = { cx: 100, cy: 50, rotation: 33, w: 40, h: 20 };
  const local = { x: 7, y: -3 };
  const world = engine.worldPoint(object, local);
  const back = engine.localPoint(object, world);
  near(back.x, local.x); near(back.y, local.y);
});

test('edge lengths, angles, and area are unit-free logical measures', () => {
  const square = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
  eq(engine.edgeLengths(square), [4, 3, 4, 3]);
  eq(engine.edgeLengths(square.slice(0, 2)), [4]);
  near(engine.angleAtPoints(square, 0), 90);
  near(engine.polygonArea(square), 12);
  assert.ok(Number.isNaN(engine.angleAtPoints(square.slice(0, 2), 0)));
});

test('regular polygon points lie on the requested radius', () => {
  const points = engine.regularPolygonPoints(6, 10);
  assert.equal(points.length, 6);
  for (const p of points) near(Math.hypot(p.x, p.y), 10);
});

test('groupVertices merges coincident vertices from different objects', () => {
  const a = { id: 'a', kind: 'line', cx: 5, cy: 0, w: 10, h: 2, rotation: 0 };
  const b = { id: 'b', kind: 'line', cx: 10, cy: 5, w: 10, h: 2, rotation: 90 };
  const groups = engine.groupVertices([a, b], 0.5);
  const shared = groups.find(group => group.items.length === 2);
  assert.ok(shared, 'the touching endpoints form one group');
  eq(shared.items.map(item => item.object.id).sort(), ['a', 'b']);
  near(shared.x, 10); near(shared.y, 0);
});

test('coincidentEndpoints finds attached segments excluding the moving one', () => {
  const endpoints = [
    { objectId: 'a', index: 1, point: { x: 10, y: 0 } },
    { objectId: 'b', index: 0, point: { x: 10, y: 0 } },
    { objectId: 'c', index: 0, point: { x: 40, y: 0 } }
  ];
  eq(engine.coincidentEndpoints(endpoints, { x: 10, y: 0 }, 0.5, 'a').map(e => e.objectId), ['b']);
});

test('ellipse boundary point lies on the ellipse', () => {
  const object = { cx: 0, cy: 0, w: 20, h: 10, rotation: 0 };
  const p = engine.ellipseBoundaryPoint(object, { x: 30, y: 30 });
  near((p.x / 10) ** 2 + (p.y / 5) ** 2, 1);
});

test('snap primitives behave as the editor expects', () => {
  const crossing = engine.segmentIntersection({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: -5 }, { x: 5, y: 5 });
  near(crossing.x, 5); near(crossing.y, 0);
  assert.equal(engine.segmentIntersection({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 1 }, { x: 10, y: 1 }), null);
  const snapped = engine.snapAngle(Math.PI / 4 + 0.01, [45], 0.05);
  assert.equal(snapped.snapped, true);
  near(engine.distanceToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 3);
});
