const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const project = path.resolve(__dirname, '..');
const runtime = { console };
runtime.globalThis = runtime;
vm.createContext(runtime);
vm.runInContext(fs.readFileSync(path.join(project, 'app/src/drawing/auto-draw-engine.js'), 'utf8'), runtime);
const engine = runtime.MathNotepadAutoDrawEngine;

const build = (id, specs) => engine.buildShape(id, specs, { lengthUnit: 'cm', areaUnit: 'cm²' });
const shapeOf = (id, specs) => {
  const result = build(id, specs);
  assert.equal(result.status, 'ok', result.message);
  return result.shape;
};
const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} !== ${expected}`);

test('catalog covers the four requested categories', () => {
  assert.equal(engine.CATEGORIES.map(category => category.id).join(','), 'triangle,quadrilateral,circle,polygon');
  for (const shape of engine.SHAPES) {
    assert.ok(engine.CATEGORIES.some(category => category.id === shape.category), shape.id);
    assert.ok(shape.fields.length > 0, shape.id);
  }
  const ids = engine.SHAPES.map(shape => shape.id);
  for (const required of ['equilateral-triangle', 'isosceles-triangle', 'scalene-triangle', 'right-triangle', 'acute-triangle', 'obtuse-triangle', 'square', 'rectangle', 'parallelogram', 'rhombus', 'trapezoid', 'isosceles-trapezoid', 'kite', 'irregular-quadrilateral', 'circle', 'semicircle', 'concentric-circles', 'sector', 'arc', 'regular-polygon', 'irregular-polygon']) assert.ok(ids.includes(required), required);
});

test('every catalog preview constructs and has measurements', () => {
  for (const definition of engine.SHAPES) {
    const shape = engine.preview(definition.id);
    assert.ok(shape, definition.id + ' preview');
    assert.ok(shape.measurements, definition.id + ' measurements');
    assert.ok(Array.isArray(shape.parts) && shape.parts.length, definition.id + ' parts');
    assert.ok(shape.bounds.width > 0 && shape.bounds.height > 0, definition.id + ' bounds');
  }
});

test('blank and incomplete tabs stay blank instead of inventing geometry', () => {
  assert.equal(build('equilateral-triangle', {}).status, 'blank');
  assert.equal(build('regular-polygon', { sides: '6' }).status, 'blank');
  const incomplete = build('rectangle', { width: '6' });
  assert.equal(incomplete.status, 'incomplete');
  assert.match(incomplete.message, /height|diagonal|area|perimeter/i);
});

test('triangle inequality and named triangle properties are validated', () => {
  assert.equal(build('scalene-triangle', { sideA: '2', sideB: '3', sideC: '9' }).status, 'error');
  assert.match(build('scalene-triangle', { sideA: '2', sideB: '3', sideC: '9' }).message, /triangle/i);
  assert.equal(build('scalene-triangle', { sideA: '4', sideB: '4', sideC: '5' }).status, 'error');
  assert.equal(build('isosceles-triangle', { base: '5', equalSide: '5' }).status, 'error');
  assert.equal(build('acute-triangle', { sideA: '3', sideB: '4', sideC: '6' }).status, 'error');
  assert.equal(build('obtuse-triangle', { sideA: '4', sideB: '5', sideC: '6' }).status, 'error');
  assert.equal(build('right-triangle', { legA: '4', legB: '3', hypotenuse: '6' }).status, 'error');
  assert.equal(build('right-triangle', { legA: '4', legB: '3', acuteAngle: '60' }).status, 'error');
});

test('length and area parsing accepts explicit units and converts without rewriting input', () => {
  assert.equal(engine.parseLength('5 cm', 'm').unit, 'cm');
  assert.equal(engine.parseLength('5', 'm').unit, 'm');
  assert.equal(engine.parseLength('5 cm²', 'cm'), null);
  assert.equal(engine.parseArea('24 cm²', 'm²').unit, 'cm²');
  assert.equal(engine.parseArea('24 cm2', 'm²').unit, 'cm²');
  assert.equal(engine.parseArea('24 cm^2', 'm²').unit, 'cm²');
  assert.equal(engine.parseArea('24 cm', 'm²'), null);
  assert.equal(engine.parseArea('24', 'm²').unit, 'm²');
  near(engine.convertLength(100, 'cm', 'm'), 1);
  near(engine.convertArea(10000, 'cm²', 'm²'), 1);
});

test('circle dimensions derive from any one sufficient value', () => {
  for (const specs of [{ radius: '4' }, { diameter: '8' }, { circumference: String(8 * Math.PI) }, { area: String(16 * Math.PI) }]) {
    const shape = shapeOf('circle', specs);
    assert.equal(shape.unit, 'cm');
    const radius = shape.measurements.other.find(item => item.label === 'Radius');
    near(parseFloat(radius.value), 4, 1e-4);
  }
  const inconsistent = build('circle', { radius: '4', area: '100' });
  assert.equal(inconsistent.status, 'error');
});

test('quadrilateral constructions are constrained and measurable', () => {
  const square = shapeOf('square', { area: '25' });
  near(square.vertices[0].x, -2.5); near(square.vertices[0].y, -2.5);
  assert.equal(build('rectangle', { width: '6', height: '4', area: '30' }).status, 'error');
  const parallelogram = shapeOf('parallelogram', { base: '6', sideA: '4', angleA: '60' });
  near(parseFloat(parallelogram.measurements.other.find(item => item.label === 'Height').value), 4 * Math.sin(Math.PI / 3), .01);
  const rhombus = shapeOf('rhombus', { diagonal1: '6', diagonal2: '8' });
  assert.ok(rhombus.vertices.length === 4);
  const trapezoid = shapeOf('trapezoid', { baseA: '8', baseB: '5', height: '3', offset: '1' });
  assert.equal(trapezoid.vertices.length, 4);
  assert.equal(build('trapezoid', { baseA: '8', baseB: '5', height: '3' }).status, 'incomplete');
  const kite = shapeOf('kite', { sideA: '5', sideB: '3', angleA: '70' });
  assert.equal(kite.vertices.length, 4);
  const irregular = shapeOf('irregular-quadrilateral', { coordinates: '0,0; 4,0; 5,3; 1,4' });
  near(engine.polygonArea(irregular.vertices), 14.5, 1e-6);
});

test('circle family includes semicircle, concentric circles, sector, and arc', () => {
  const semicircle = shapeOf('semicircle', { diameter: '8' });
  assert.equal(semicircle.vertices.length, 2);
  assert.ok(semicircle.measurements.other.some(item => item.label === 'Diameter'));
  const concentric = shapeOf('concentric-circles', { outerRadius: '5', innerRadius: '3' });
  assert.ok(concentric.measurements.other.some(item => item.label === 'Ring area'));
  assert.equal(build('concentric-circles', { outerRadius: '3', innerRadius: '5' }).status, 'error');
  const sector = shapeOf('sector', { radius: '4', centralAngle: '90' });
  near(parseFloat(sector.measurements.other.find(item => item.label === 'Arc length').value), 2 * Math.PI, .01);
  const arc = shapeOf('arc', { radius: '4', arcLength: String(2 * Math.PI) });
  near(arc.angles[0].degrees, 90, 1e-6);
  assert.ok(arc.measurements.other.some(item => item.label === 'Arc length'));
});

test('regular and irregular polygons support 3 through 12 sides', () => {
  for (let sides = 3; sides <= 12; sides++) {
    const regular = shapeOf('regular-polygon', { sides: String(sides), side: '2' });
    assert.equal(regular.vertices.length, sides);
    assert.equal(regular.angles.length, sides);
    const coordinates = Array.from({ length: sides }, (_, index) => {
      const angle = -Math.PI / 2 + index * 2 * Math.PI / sides;
      return `${(5 * Math.cos(angle)).toFixed(4)},${(5 * Math.sin(angle)).toFixed(4)}`;
    }).join('; ');
    const irregular = shapeOf('irregular-polygon', { sides: String(sides), coordinates });
    assert.equal(irregular.vertices.length, sides);
  }
  assert.equal(build('regular-polygon', { sides: '2', side: '2' }).status, 'error');
  assert.equal(build('regular-polygon', { sides: '13', side: '2' }).status, 'error');
});

test('measurements are grouped into sides, angles, and other values', () => {
  const shape = shapeOf('rectangle', { width: '6', height: '4' });
  assert.equal(shape.measurements.sides.length, 4);
  assert.equal(shape.measurements.angles.length, 4);
  assert.ok(shape.measurements.other.some(item => item.label === 'Area'));
  assert.ok(shape.measurements.other.some(item => item.label === 'Perimeter'));
  assert.equal(shape.measurements.sides[0].label, 'AB');
  assert.match(shape.measurements.angles[0].label, /^∠[A-Z]/);
});

test('vertex and angle notation stays Latin and subscripts after Z', () => {
  assert.equal(engine.vertexLatex(0), 'A');
  assert.equal(engine.vertexLatex(25), 'Z');
  assert.equal(engine.vertexLatex(26), 'A_{b}');
  assert.equal(engine.vertexLatex(27), 'B_{b}');
  assert.equal(engine.angleLatex(0), '\\angle A');
  assert.equal(engine.angleLatex(1), '\\angle B');
  assert.ok(!/alpha|beta|gamma/.test(engine.angleLatex(3)));
});

test('scene vertex registry merges coincident vertices and marks T-junctions', () => {
  const coincident = engine.buildVertexLabelRegistry([
    { key: 'square:0', shapeId: 'square', point: { x: 10, y: 10 } },
    { key: 'triangle:0', shapeId: 'triangle', point: { x: 10, y: 10 } }
  ], { tolerance: .5 });
  assert.equal(coincident.clusters.length, 1);
  assert.equal(coincident.clusters[0].memberKeys.length, 2);
  assert.equal(coincident.clusters[0].latex, 'A');
  assert.equal(coincident.clusters[0].tJunction, false);

  const tJunction = engine.buildVertexLabelRegistry([
    { key: 'triangle:0', shapeId: 'triangle', point: { x: 5, y: 5 } }
  ], { tolerance: .5, edges: [{ shapeId: 'square', a: { x: 0, y: 5 }, b: { x: 10, y: 5 } }] });
  assert.equal(tJunction.clusters.length, 1);
  assert.equal(tJunction.clusters[0].tJunction, true);

  const merged = engine.buildVertexLabelRegistry([
    { key: 'square:0', shapeId: 'square', point: { x: 10, y: 10 } },
    { key: 'triangle:0', shapeId: 'triangle', point: { x: 10, y: 10 } }
  ], { tolerance: .5 });
  const separated = engine.buildVertexLabelRegistry([
    { key: 'square:0', shapeId: 'square', point: { x: 10, y: 10 } },
    { key: 'triangle:0', shapeId: 'triangle', point: { x: 20, y: 10 } }
  ], { tolerance: .5, ownLabels: merged.ownLabels, nextIndex: merged.nextIndex });
  assert.equal(separated.clusters.length, 2);
  assert.equal(separated.clusters.map(cluster => cluster.plain).join(','), 'A,B');
});

test('distinct nearby scene vertices keep different labels and non-overlapping text', () => {
  const registry = engine.buildVertexLabelRegistry([
    { key: 'a:0', shapeId: 'a', point: { x: 0, y: 0 } },
    { key: 'b:0', shapeId: 'b', point: { x: .08, y: 0 } }
  ], { tolerance: .04 });
  assert.equal(registry.clusters.length, 2);
  assert.notEqual(registry.clusters[0].latex, registry.clusters[1].latex);
  const view = engine.computeView({ minX: 0, minY: 0, maxX: 1, maxY: 1, width: 1, height: 1 }, 220, 140, 20);
  const layout = engine.layoutPointLabels(registry.clusters.map(cluster => ({ key: cluster.key, point: cluster.point, latex: cluster.latex })), view, { fontSize: 15 });
  assert.equal(layout.labels.length, 2);
  const [first, second] = layout.labels;
  const overlaps = first.x - first.width / 2 < second.x + second.width / 2 && first.x + first.width / 2 > second.x - second.width / 2 && first.y - first.height / 2 < second.y + second.height / 2 && first.y + first.height / 2 > second.y - second.height / 2;
  assert.equal(overlaps, false);
});

test('label layout keeps every label on screen and non-overlapping', () => {
  for (const definition of engine.SHAPES) {
    const shape = engine.preview(definition.id);
    const width = 900, height = 560;
    const view = engine.computeView(shape.bounds, width, height);
    const layout = engine.layoutLabels(shape, view, { vertex: true, side: true, angle: true, fontSize: 15 });
    assert.ok(layout.labels.length > 0, definition.id);
    const boxes = layout.labels.map(label => {
      const radians = (label.rotation || 0) * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians);
      const halfWidth = label.width / 2, halfHeight = label.height / 2;
      const corners = [[-halfWidth, -halfHeight], [halfWidth, -halfHeight], [halfWidth, halfHeight], [-halfWidth, halfHeight]].map(([x, y]) => ({ x: label.x + x * cos - y * sin, y: label.y + x * sin + y * cos }));
      return { left: Math.min(...corners.map(p => p.x)), right: Math.max(...corners.map(p => p.x)), top: Math.min(...corners.map(p => p.y)), bottom: Math.max(...corners.map(p => p.y)) };
    });
    boxes.forEach(box => {
      assert.ok(box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= height, definition.id + ' label off screen');
    });
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      assert.ok(!(a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top), `${definition.id} labels ${i} and ${j} overlap`);
    }
  }
});
