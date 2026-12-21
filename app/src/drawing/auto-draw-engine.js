/* Pure Auto Draw engine.
   Shape construction, measurements, and label placement live here so the UI
   can stay thin and the geometry can be tested without a browser. */
(function (root) {
  'use strict';

  const EPS = 1e-9;
  const LENGTH_FACTORS = { mm: .001, cm: .01, m: 1, km: 1000, in: .0254, ft: .3048 };
  const LENGTH_ALIASES = {
    millimeter: 'mm', millimeters: 'mm', mm: 'mm',
    centimeter: 'cm', centimeters: 'cm', cm: 'cm',
    meter: 'm', meters: 'm', m: 'm',
    kilometer: 'km', kilometers: 'km', km: 'km',
    inch: 'in', inches: 'in', in: 'in',
    foot: 'ft', feet: 'ft', ft: 'ft',
    unit: 'units', units: 'units', u: 'units'
  };

  function niceNumber(value) {
    if (!Number.isFinite(value)) return '—';
    return String(Number(value.toPrecision(4)));
  }

  function normalizeLengthUnit(unit) {
    const key = String(unit || '').trim().toLowerCase();
    return LENGTH_ALIASES[key] || (LENGTH_FACTORS[key] ? key : null);
  }

  function lengthFactor(unit) {
    const normalized = normalizeLengthUnit(unit);
    if (!normalized || normalized === 'units') return 1;
    return LENGTH_FACTORS[normalized];
  }

  function areaUnitFor(unit) {
    const normalized = normalizeLengthUnit(unit) || 'cm';
    return normalized === 'units' ? 'units²' : normalized + '²';
  }

  function baseAreaUnit(unit) {
    return String(unit || '').replace(/(?:²|\^2)$/, '');
  }

  function convertLength(value, from, to) {
    const source = lengthFactor(from), target = lengthFactor(to);
    return value * source / target;
  }

  function convertArea(value, from, to) {
    const source = lengthFactor(baseAreaUnit(from)), target = lengthFactor(baseAreaUnit(to));
    return value * source * source / (target * target);
  }

  function parseLength(text, defaultUnit = 'cm') {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return null;
    const match = raw.match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+))\s*([a-zA-Z]+)?$/);
    if (!match || Number(match[1]) <= 0) return null;
    const unit = normalizeLengthUnit(match[2] || defaultUnit);
    if (!unit) return null;
    return { value: Number(match[1]), unit };
  }

  function parseArea(text, defaultUnit = 'cm²') {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return null;
    const normalized = raw.replace(/([a-zA-Z]+)\^?2$/, '$1²').replace(/([a-zA-Z]+)\^?3$/, '$1³');
    const match = normalized.match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+))\s*([a-zA-Z]+(?:²|³)?)?$/);
    if (!match || Number(match[1]) <= 0) return null;
    let unit = match[2] || defaultUnit;
    if (/³$/.test(unit)) return null;
    if (!/²$/.test(unit)) {
      if (unit.toLowerCase() === 'units') unit = 'units²';
      else return null;
    }
    if (!normalizeLengthUnit(baseAreaUnit(unit))) return null;
    return { value: Number(match[1]), unit };
  }

  function parseAngle(text, defaultUnit = 'deg') {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return null;
    const match = raw.match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+))\s*(°|deg(?:rees?)?|rad(?:ians?)?|grad(?:ians?)?)?$/i);
    if (!match) return null;
    const value = Number(match[1]);
    if (!(value > 0)) return null;
    const suffix = (match[2] || defaultUnit).toLowerCase();
    if (suffix.startsWith('rad')) return value * 180 / Math.PI;
    if (suffix.startsWith('grad')) return value * .9;
    return value;
  }

  function shapeError(message) {
    const error = new Error(message);
    error.shapeError = true;
    throw error;
  }

  function incomplete(message) {
    const error = new Error(message);
    error.incomplete = true;
    throw error;
  }

  function requirePositive(value, label) {
    if (!(value > 0) || !Number.isFinite(value)) shapeError(`${label} must be a positive number.`);
    return value;
  }

  function firstValue(...values) {
    for (const value of values) if (value !== null && value !== undefined) return value;
    return null;
  }

  function agree(entries, label = 'These measurements') {
    const known = entries.filter(entry => entry[1] !== null && entry[1] !== undefined && Number.isFinite(entry[1]));
    if (known.length < 2) return;
    const reference = known[0][1];
    for (const [name, value] of known.slice(1)) {
      if (Math.abs(value - reference) > Math.max(.02, Math.abs(reference) * .02)) {
        shapeError(`${name} does not agree with ${known[0][0]}. Check the entered values.`);
      }
    }
  }

  function fmtLength(value, unit) {
    return `${niceNumber(value)} ${unit === 'units' ? 'units' : unit}`;
  }

  function fmtArea(value, unit) {
    return `${niceNumber(value)} ${unit}`;
  }

  function fmtAngle(degrees) {
    return `${niceNumber(degrees)}°`;
  }

  function toRadians(degrees) { return degrees * Math.PI / 180; }
  function toDegrees(radians) { return radians * 180 / Math.PI; }

  function distance(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }

  function polygonArea(points) {
    if (!Array.isArray(points) || points.length < 3) return 0;
    let sum = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i], n = points[(i + 1) % points.length];
      sum += p.x * n.y - n.x * p.y;
    }
    return Math.abs(sum) / 2;
  }

  function signedArea(points) {
    let sum = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i], n = points[(i + 1) % points.length];
      sum += p.x * n.y - n.x * p.y;
    }
    return sum / 2;
  }

  function nearestPointOnSegment(point, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
    return { x: a.x + t * dx, y: a.y + t * dy, t };
  }

  function polygonPerimeter(points, closed = true) {
    if (!points || points.length < 2) return 0;
    const count = closed ? points.length : points.length - 1;
    let total = 0;
    for (let i = 0; i < count; i++) total += distance(points[i], points[(i + 1) % points.length]);
    return total;
  }

  function interiorAngle(points, index) {
    const count = points.length;
    if (count < 3) return NaN;
    const p = points[index], a = points[(index + count - 1) % count], b = points[(index + 1) % count];
    const u = { x: a.x - p.x, y: a.y - p.y }, v = { x: b.x - p.x, y: b.y - p.y };
    const lengths = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
    if (!lengths) return NaN;
    const acute = Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / lengths))) * 180 / Math.PI;
    const cross = u.x * v.y - u.y * v.x;
    const orientation = Math.sign(signedArea(points)) || 1;
    return cross * orientation > 0 ? 360 - acute : acute;
  }

  function segmentIntersection(a, b, c, d, allowTouch = false) {
    const ab = { x: b.x - a.x, y: b.y - a.y }, cd = { x: d.x - c.x, y: d.y - c.y };
    const det = ab.x * cd.y - ab.y * cd.x;
    if (Math.abs(det) < EPS) return null;
    const ac = { x: c.x - a.x, y: c.y - a.y };
    const t = (ac.x * cd.y - ac.y * cd.x) / det, u = (ac.x * ab.y - ac.y * ab.x) / det;
    const margin = allowTouch ? -EPS : EPS;
    if (t < margin || t > 1 - margin || u < margin || u > 1 - margin) return null;
    return { x: a.x + t * ab.x, y: a.y + t * ab.y };
  }

  function isSimplePolygon(points) {
    if (!Array.isArray(points) || points.length < 3) return false;
    if (polygonArea(points) < 1e-9) return false;
    for (let i = 0; i < points.length; i++) {
      if (distance(points[i], points[(i + 1) % points.length]) < 1e-9) return false;
      for (let j = i + 1; j < points.length; j++) {
        if (j === i || j === (i + 1) % points.length || i === (j + 1) % points.length) continue;
        if (segmentIntersection(points[i], points[(i + 1) % points.length], points[j], points[(j + 1) % points.length])) return false;
      }
    }
    return true;
  }

  function centerPoints(points) {
    if (!points.length) return [];
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    return points.map(p => ({ x: p.x - cx, y: p.y - cy }));
  }

  function triangleFromSides(a, b, c) {
    if (!(a > 0 && b > 0 && c > 0)) shapeError('Triangle sides must be positive.');
    if (a + b <= c + EPS || a + c <= b + EPS || b + c <= a + EPS) shapeError('These side lengths cannot make a triangle: the two shorter sides must add up to more than the longest side.');
    // Standard triangle notation: a = BC, b = CA, c = AB.
    const x = (b * b + c * c - a * a) / (2 * c);
    const y = Math.sqrt(Math.max(0, b * b - x * x));
    return [{ x: 0, y: 0 }, { x: c, y: 0 }, { x, y: -y }];
  }

  function triangleAngles(points) {
    return points.map((_, index) => interiorAngle(points, index));
  }

  function deriveTriangle(values) {
    let a = values.sideA, b = values.sideB, c = values.sideC, A = values.angleA, B = values.angleB, C = values.angleC;
    if (a !== null && b !== null && c !== null) return { a, b, c, A, B, C };
    if (a !== null && b !== null && C !== null) { c = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(toRadians(C))); return { a, b, c, A, B, C }; }
    if (a !== null && c !== null && B !== null) { b = Math.sqrt(a * a + c * c - 2 * a * c * Math.cos(toRadians(B))); return { a, b, c, A, B, C }; }
    if (b !== null && c !== null && A !== null) { a = Math.sqrt(b * b + c * c - 2 * b * c * Math.cos(toRadians(A))); return { a, b, c, A, B, C }; }
    const knownSide = firstValue(a, b, c);
    if (knownSide !== null) {
      const knownAngles = [A, B, C].filter(value => value !== null);
      if (knownAngles.length < 2) incomplete('Add one more side, the included angle, or another angle to determine the triangle.');
      const sum = knownAngles.reduce((total, value) => total + value, 0);
      if (sum >= 180) shapeError('The two angles must add to less than 180°.');
      if (a !== null) {
        if (A !== null && B !== null) { C = 180 - A - B; b = a * Math.sin(toRadians(B)) / Math.sin(toRadians(A)); c = a * Math.sin(toRadians(C)) / Math.sin(toRadians(A)); }
        else if (A !== null && C !== null) { B = 180 - A - C; b = a * Math.sin(toRadians(B)) / Math.sin(toRadians(A)); c = a * Math.sin(toRadians(C)) / Math.sin(toRadians(A)); }
        else if (B !== null && C !== null) { A = 180 - B - C; b = a * Math.sin(toRadians(B)) / Math.sin(toRadians(A)); c = a * Math.sin(toRadians(C)) / Math.sin(toRadians(A)); }
      } else if (b !== null) {
        if (A !== null && B !== null) { C = 180 - A - B; a = b * Math.sin(toRadians(A)) / Math.sin(toRadians(B)); c = b * Math.sin(toRadians(C)) / Math.sin(toRadians(B)); }
        else if (A !== null && C !== null) { B = 180 - A - C; a = b * Math.sin(toRadians(A)) / Math.sin(toRadians(B)); c = b * Math.sin(toRadians(C)) / Math.sin(toRadians(B)); }
        else if (B !== null && C !== null) { A = 180 - B - C; a = b * Math.sin(toRadians(A)) / Math.sin(toRadians(B)); c = b * Math.sin(toRadians(C)) / Math.sin(toRadians(B)); }
      } else {
        if (A !== null && B !== null) { C = 180 - A - B; a = c * Math.sin(toRadians(A)) / Math.sin(toRadians(C)); b = c * Math.sin(toRadians(B)) / Math.sin(toRadians(C)); }
        else if (A !== null && C !== null) { B = 180 - A - C; a = c * Math.sin(toRadians(A)) / Math.sin(toRadians(C)); b = c * Math.sin(toRadians(B)) / Math.sin(toRadians(C)); }
        else if (B !== null && C !== null) { A = 180 - B - C; a = c * Math.sin(toRadians(A)) / Math.sin(toRadians(C)); b = c * Math.sin(toRadians(B)) / Math.sin(toRadians(C)); }
      }
      return { a, b, c, A, B, C };
    }
    incomplete('Add at least one side plus two angles, two sides and the included angle, or all three sides.');
  }

  function validateTriangleAngles(points, entered) {
    const actual = triangleAngles(points);
    ['A', 'B', 'C'].forEach((name, index) => {
      const value = entered[name.toLowerCase()];
      if (value !== null && value !== undefined && Math.abs(actual[index] - value) > 1.5) {
        shapeError(`Angle ${name} does not match the sides you entered. Check the angle or side values.`);
      }
    });
    return actual;
  }

  function triangleKind(points) {
    const angles = triangleAngles(points);
    const max = Math.max(...angles);
    if (Math.abs(max - 90) < .5) return 'right';
    return max > 90 ? 'obtuse' : 'acute';
  }

  function polygonShape(def, points, options = {}) {
    const unit = options.unit || 'cm', areaUnit = options.areaUnit || areaUnitFor(unit);
    const vertices = points.map(point => ({ x: point.x, y: point.y }));
    const sides = vertices.map((_, index) => ({ a: index, b: (index + 1) % vertices.length, kind: 'edge' }));
    const angles = vertices.map((_, index) => ({ vertexIndex: index, degrees: interiorAngle(vertices, index), kind: 'interior' }));
    const parts = [{ type: 'polygon', points: vertices, closed: true, role: 'outline' }];
    return finalizeShape(def, { kind: 'polygon', unit, areaUnit, parts, vertices, sides, angles, ...options });
  }

  function finalizeShape(def, data) {
    const shape = {
      id: def.id, category: def.category, name: def.name,
      kind: data.kind || 'polygon',
      unit: data.unit || 'cm',
      areaUnit: data.areaUnit || areaUnitFor(data.unit || 'cm'),
      parts: data.parts || [],
      vertices: data.vertices || [],
      sides: data.sides || [],
      guides: data.guides || [],
      angles: data.angles || [],
      other: data.other ? [...data.other] : [],
      heightSegment: data.heightSegment || null,
      center: data.center || null
    };
    shape.bounds = shapeBounds(shape);
    if (shape.kind === 'polygon' && shape.vertices.length >= 3) {
      const area = polygonArea(shape.vertices), perimeter = polygonPerimeter(shape.vertices, true);
      if (!shape.other.some(item => item.label === 'Area')) shape.other.push({ label: 'Area', value: fmtArea(area, shape.areaUnit) });
      if (!shape.other.some(item => item.label === 'Perimeter')) shape.other.push({ label: 'Perimeter', value: fmtLength(perimeter, shape.unit) });
    }
    shape.measurements = measureShape(shape);
    return shape;
  }

  function shapeBounds(shape) {
    const points = [];
    for (const part of shape.parts || []) {
      if (part.points) points.push(...part.points);
      if (part.a) points.push(part.a);
      if (part.b) points.push(part.b);
      if (part.type === 'circle') {
        points.push({ x: part.cx - part.r, y: part.cy - part.r }, { x: part.cx + part.r, y: part.cy + part.r });
      }
      if (part.type === 'sector') points.push(...part.points || []);
    }
    points.push(...(shape.vertices || []));
    for (const guide of shape.guides || []) points.push(guide.a, guide.b);
    if (!points.length) return { minX: -1, minY: -1, maxX: 1, maxY: 1, width: 2, height: 2 };
    const xs = points.map(point => point.x), ys = points.map(point => point.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    return { minX, minY, maxX, maxY, width: Math.max(EPS, maxX - minX), height: Math.max(EPS, maxY - minY) };
  }

  // A label sequence is a string of letters (e.g. "ABCDEFGHIJKLMNOPQRSTUVWXYZ").
  // After the sequence is exhausted, labels continue with numeric subscripts:
  // A, B, ... Z, A_1, B_1, ... Z_1, A_2, ...
  const DEFAULT_LABEL_SEQUENCE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function vertexLetter(index, sequence) {
    const letters = typeof sequence === 'string' && sequence.trim() ? sequence.trim() : DEFAULT_LABEL_SEQUENCE;
    return letters[index % letters.length];
  }
  function vertexLatex(index, sequence) {
    if (typeof sequence !== 'string' || !sequence.trim()) {
      // Legacy default: Latin letters, then letter subscripts after Z.
      const letter = String.fromCharCode(65 + index % 26);
      const cycle = Math.floor(index / 26);
      return cycle ? `${letter}_{${String.fromCharCode(97 + cycle % 26)}}` : letter;
    }
    const letter = vertexLetter(index, sequence);
    const cycle = Math.floor(index / sequence.trim().length);
    return cycle ? `${letter}_{${cycle}}` : letter;
  }

  function vertexPlain(index, sequence) {
    if (typeof sequence !== 'string' || !sequence.trim()) {
      const letter = String.fromCharCode(65 + index % 26);
      const cycle = Math.floor(index / 26);
      return cycle ? `${letter}_${String.fromCharCode(97 + cycle % 26)}` : letter;
    }
    const letter = vertexLetter(index, sequence);
    const cycle = Math.floor(index / sequence.trim().length);
    return cycle ? `${letter}_${cycle}` : letter;
  }

  function angleLetter(index) {
    return String.fromCharCode(65 + index % 26);
  }

  function angleLatex(index) {
    const letter = angleLetter(index);
    const cycle = Math.floor(index / 26);
    return cycle ? `\\angle ${letter}_{${cycle + 1}}` : `\\angle ${letter}`;
  }

  function anglePlain(index) {
    const letter = angleLetter(index);
    const cycle = Math.floor(index / 26);
    return cycle ? `∠${letter}${cycle + 1}` : `∠${letter}`;
  }

  function measureShape(shape) {
    const sides = [], angles = [], other = [];
    for (const side of shape.sides || []) {
      if (side.a == null || side.b == null) continue;
      const length = distance(shape.vertices[side.a], shape.vertices[side.b]);
      sides.push({
        key: 'side:' + side.a + ':' + side.b,
        label: vertexPlain(side.a) + vertexPlain(side.b),
        value: fmtLength(length, shape.unit)
      });
    }
    (shape.angles || []).forEach((angle, index) => {
      angles.push({
        key: 'angle:' + index,
        label: anglePlain(index),
        value: fmtAngle(angle.degrees)
      });
    });
    other.push(...(shape.other || []));
    return { sides, angles, other };
  }

  function regularPolygonPoints(sides, radius) {
    return Array.from({ length: sides }, (_, index) => {
      const angle = -Math.PI / 2 + index * 2 * Math.PI / sides;
      return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
    });
  }

  function arcPoints(cx, cy, radius, start, end, steps = 64) {
    const span = end - start, points = [];
    for (let i = 0; i <= steps; i++) {
      const angle = start + span * i / steps;
      points.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
    }
    return points;
  }

  function parseCoordinates(text, expected) {
    const points = String(text || '').split(/[;\n]+/).map(chunk => chunk.trim()).filter(Boolean).map(chunk => {
      const match = chunk.match(/^\(?\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+))\s*\)?$/);
      return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
    });
    if (points.some(point => !point)) shapeError('Enter coordinates as x,y pairs separated by semicolons, for example 0,0; 4,0; 5,3.');
    if (points.length !== expected) shapeError(`Enter exactly ${expected} coordinate pairs, one for each vertex.`);
    if (!isSimplePolygon(points)) shapeError('Those coordinates make a self-intersecting or zero-area polygon. Reorder the vertices.');
    return points;
  }

  const FIELDS = {
    side: { label: 'Side', kind: 'length', placeholder: 'e.g. 5 cm' },
    sideA: { label: 'Side a', kind: 'length', placeholder: 'e.g. 5 cm' },
    sideB: { label: 'Side b', kind: 'length', placeholder: 'e.g. 4 cm' },
    sideC: { label: 'Side c', kind: 'length', placeholder: 'e.g. 6 cm' },
    sideD: { label: 'Side d', kind: 'length', placeholder: 'e.g. 3 cm' },
    base: { label: 'Base', kind: 'length', placeholder: 'e.g. 6 cm' },
    baseA: { label: 'Bottom base', kind: 'length', placeholder: 'e.g. 8 cm' },
    baseB: { label: 'Top base', kind: 'length', placeholder: 'e.g. 5 cm' },
    equalSide: { label: 'Equal side', kind: 'length', placeholder: 'e.g. 5 cm' },
    legA: { label: 'Left leg', kind: 'length', placeholder: 'e.g. 4 cm' },
    legB: { label: 'Right leg', kind: 'length', placeholder: 'e.g. 4 cm' },
    height: { label: 'Height', kind: 'length', placeholder: 'e.g. 3 cm' },
    width: { label: 'Width', kind: 'length', placeholder: 'e.g. 6 cm' },
    diagonal: { label: 'Diagonal', kind: 'length', placeholder: 'e.g. 7 cm' },
    diagonal1: { label: 'Diagonal 1', kind: 'length', placeholder: 'e.g. 6 cm' },
    diagonal2: { label: 'Diagonal 2', kind: 'length', placeholder: 'e.g. 4 cm' },
    hypotenuse: { label: 'Hypotenuse', kind: 'length', placeholder: 'e.g. 5 cm' },
    radius: { label: 'Radius', kind: 'length', placeholder: 'e.g. 4 cm' },
    diameter: { label: 'Diameter', kind: 'length', placeholder: 'e.g. 8 cm' },
    innerRadius: { label: 'Inner radius', kind: 'length', placeholder: 'e.g. 2 cm' },
    innerDiameter: { label: 'Inner diameter', kind: 'length', placeholder: 'e.g. 4 cm' },
    outerRadius: { label: 'Outer radius', kind: 'length', placeholder: 'e.g. 5 cm' },
    outerDiameter: { label: 'Outer diameter', kind: 'length', placeholder: 'e.g. 10 cm' },
    circumference: { label: 'Circumference', kind: 'length', placeholder: 'e.g. 31.4 cm' },
    arcLength: { label: 'Arc length', kind: 'length', placeholder: 'e.g. 6 cm' },
    perimeter: { label: 'Perimeter', kind: 'length', placeholder: 'e.g. 20 cm' },
    offset: { label: 'Top offset', kind: 'length', placeholder: 'e.g. 1 cm' },
    apothem: { label: 'Apothem', kind: 'length', placeholder: 'e.g. 3 cm' },
    area: { label: 'Area', kind: 'area', placeholder: 'e.g. 24 cm²' },
    angleA: { label: 'Angle A', kind: 'angle', placeholder: 'e.g. 60°' },
    angleB: { label: 'Angle B', kind: 'angle', placeholder: 'e.g. 50°' },
    angleC: { label: 'Angle C', kind: 'angle', placeholder: 'e.g. 70°' },
    apexAngle: { label: 'Apex angle', kind: 'angle', placeholder: 'e.g. 50°' },
    baseAngle: { label: 'Base angle', kind: 'angle', placeholder: 'e.g. 65°' },
    acuteAngle: { label: 'Acute angle', kind: 'angle', placeholder: 'e.g. 35°' },
    centralAngle: { label: 'Central angle', kind: 'angle', placeholder: 'e.g. 90°' },
    sides: { label: 'Sides', kind: 'count', placeholder: '3–12' },
    coordinates: { label: 'Coordinates', kind: 'coordinates', placeholder: '0,0; 4,0; 5,3; 1,4' }
  };

  const SHAPES = [
    { id: 'equilateral-triangle', category: 'triangle', name: 'Equilateral triangle', description: 'Three equal sides and three 60° angles.', fields: ['side', 'height', 'area', 'perimeter'], previewSpecs: { side: '5' } },
    { id: 'isosceles-triangle', category: 'triangle', name: 'Isosceles triangle', description: 'Two equal sides with a base.', fields: ['base', 'equalSide', 'height', 'apexAngle', 'baseAngle', 'area', 'perimeter'], previewSpecs: { base: '6', equalSide: '5' } },
    { id: 'scalene-triangle', category: 'triangle', name: 'Scalene triangle', description: 'Three unequal sides.', fields: ['sideA', 'sideB', 'sideC', 'angleA', 'angleB', 'angleC'], previewSpecs: { sideA: '4', sideB: '5', sideC: '6' } },
    { id: 'right-triangle', category: 'triangle', name: 'Right-angled triangle', description: 'One 90° angle.', fields: ['legA', 'legB', 'hypotenuse', 'acuteAngle', 'area', 'perimeter'], previewSpecs: { legA: '4', legB: '3' } },
    { id: 'acute-triangle', category: 'triangle', name: 'Acute triangle', description: 'Every angle is less than 90°.', fields: ['sideA', 'sideB', 'sideC', 'angleA', 'angleB', 'angleC'], previewSpecs: { sideA: '4', sideB: '5', sideC: '6' } },
    { id: 'obtuse-triangle', category: 'triangle', name: 'Obtuse triangle', description: 'One angle is greater than 90°.', fields: ['sideA', 'sideB', 'sideC', 'angleA', 'angleB', 'angleC'], previewSpecs: { sideA: '3', sideB: '4', sideC: '6' } },

    { id: 'square', category: 'quadrilateral', name: 'Square', description: 'Four equal sides and four right angles.', fields: ['side', 'diagonal', 'area', 'perimeter'], previewSpecs: { side: '4' } },
    { id: 'rectangle', category: 'quadrilateral', name: 'Rectangle', description: 'Four right angles with adjacent width and height.', fields: ['width', 'height', 'diagonal', 'area', 'perimeter'], previewSpecs: { width: '6', height: '4' } },
    { id: 'parallelogram', category: 'quadrilateral', name: 'Parallelogram', description: 'Opposite sides parallel and equal.', fields: ['base', 'sideA', 'angleA', 'height', 'area', 'perimeter'], previewSpecs: { base: '6', sideA: '4', angleA: '60' } },
    { id: 'rhombus', category: 'quadrilateral', name: 'Rhombus', description: 'Four equal sides with an adjustable angle.', fields: ['sideA', 'angleA', 'height', 'diagonal1', 'diagonal2', 'area', 'perimeter'], previewSpecs: { sideA: '5', angleA: '65' } },
    { id: 'trapezoid', category: 'quadrilateral', name: 'Trapezoid (trapezium)', description: 'One pair of parallel bases.', fields: ['baseA', 'baseB', 'height', 'offset', 'legA', 'legB', 'angleA', 'angleB', 'area', 'perimeter'], previewSpecs: { baseA: '8', baseB: '5', height: '3', offset: '1' } },
    { id: 'isosceles-trapezoid', category: 'quadrilateral', name: 'Isosceles trapezoid', description: 'A trapezoid with equal legs.', fields: ['baseA', 'baseB', 'height', 'legA', 'baseAngle', 'area', 'perimeter'], previewSpecs: { baseA: '8', baseB: '4', height: '3' } },
    { id: 'kite', category: 'quadrilateral', name: 'Kite', description: 'Two pairs of adjacent equal sides.', fields: ['sideA', 'sideB', 'angleA', 'diagonal1', 'area'], previewSpecs: { sideA: '5', sideB: '3', angleA: '70' } },
    { id: 'irregular-quadrilateral', category: 'quadrilateral', name: 'Irregular quadrilateral', description: 'Four sides plus a diagonal, or four coordinates.', fields: ['sideA', 'sideB', 'sideC', 'sideD', 'diagonal', 'coordinates'], previewSpecs: { coordinates: '0,0; 4,0; 5,3; 1,4' } },

    { id: 'circle', category: 'circle', name: 'Circle', description: 'A full circle from radius, diameter, circumference, or area.', fields: ['radius', 'diameter', 'circumference', 'area'], previewSpecs: { radius: '4' } },
    { id: 'semicircle', category: 'circle', name: 'Semicircle', description: 'Half a circle with a diameter.', fields: ['radius', 'diameter'], previewSpecs: { radius: '4' } },
    { id: 'concentric-circles', category: 'circle', name: 'Concentric circles', description: 'Two circles sharing one centre.', fields: ['outerRadius', 'outerDiameter', 'innerRadius', 'innerDiameter'], previewSpecs: { outerRadius: '5', innerRadius: '3' } },
    { id: 'sector', category: 'circle', name: 'Sector', description: 'A wedge bounded by two radii and an arc.', fields: ['radius', 'centralAngle', 'arcLength'], previewSpecs: { radius: '4', centralAngle: '90' } },
    { id: 'arc', category: 'circle', name: 'Arc', description: 'Part of a circle, with radius and central angle.', fields: ['radius', 'centralAngle', 'arcLength'], previewSpecs: { radius: '4', centralAngle: '120' } },

    { id: 'regular-polygon', category: 'polygon', name: 'Regular polygon', description: 'Equal sides and angles, from 3 to 12 sides.', fields: ['sides', 'side', 'radius', 'apothem', 'area', 'perimeter'], previewSpecs: { sides: '5', side: '4' } },
    { id: 'irregular-polygon', category: 'polygon', name: 'Irregular polygon', description: 'Ordered coordinates for 3 to 12 vertices.', fields: ['sides', 'coordinates'], previewSpecs: { sides: '5', coordinates: '0,0; 4,0; 5,3; 2,5; -1,3' } },
  ];

  const SHAPE_BY_ID = Object.fromEntries(SHAPES.map(shape => [shape.id, shape]));
  const CATEGORIES = [
    { id: 'triangle', name: 'Triangle', description: 'Three sides and three angles.', preview: 'equilateral-triangle' },
    { id: 'quadrilateral', name: 'Quadrilateral', description: 'Four sides and four angles.', preview: 'square' },
    { id: 'circle', name: 'Circle', description: 'Circles, semicircles, sectors, and arcs.', preview: 'circle' },
    { id: 'polygon', name: 'Polygon', description: 'Regular or irregular, 3 through 12 sides.', preview: 'regular-polygon' }
  ];

  function parseSpecs(def, specs, options) {
    const lengthUnit = normalizeLengthUnit(options.lengthUnit) || 'cm';
    const requestedAreaUnit = String(options.areaUnit || '');
    const areaUnit = normalizeLengthUnit(baseAreaUnit(requestedAreaUnit)) ? requestedAreaUnit.replace(/\^?2$/, '²') : areaUnitFor(lengthUnit);
    const values = {};
    for (const key of def.fields) {
      const field = FIELDS[key];
      const raw = String(specs[key] == null ? '' : specs[key]).trim();
      if (!raw) { values[key] = null; continue; }
      if (field.kind === 'length') {
        const parsed = parseLength(raw, lengthUnit);
        if (!parsed) shapeError(`${field.label} must be a positive length, such as 5 ${lengthUnit}.`);
        values[key] = convertLength(parsed.value, parsed.unit, lengthUnit);
      } else if (field.kind === 'area') {
        const parsed = parseArea(raw, areaUnit);
        if (!parsed) shapeError(`${field.label} must be a positive area, such as 24 ${areaUnit}.`);
        values[key] = convertArea(parsed.value, parsed.unit, areaUnit);
      } else if (field.kind === 'angle') {
        const parsed = parseAngle(raw);
        if (parsed === null) shapeError(`${field.label} must be a positive angle, such as 60°.`);
        values[key] = parsed;
      } else if (field.kind === 'count') {
        const count = Number(raw);
        if (!Number.isInteger(count)) shapeError(`${field.label} must be a whole number.`);
        values[key] = count;
      } else {
        values[key] = raw;
      }
    }
    return { values, lengthUnit, areaUnit };
  }

  function circleObject(def, data) {
    const unit = data.unit, areaUnit = data.areaUnit;
    const parts = data.parts || [{ type: 'circle', cx: 0, cy: 0, r: data.radius }];
    const guides = data.guides || [];
    const other = data.other || [];
    return finalizeShape(def, { kind: data.kind || 'circle', unit, areaUnit, parts, vertices: data.vertices || [], sides: [], guides, angles: data.angles || [], other, center: data.center || { x: 0, y: 0 }, heightSegment: null });
  }

  const CONSTRUCTORS = {
    'equilateral-triangle'(v, options, def) {
      const side = firstValue(v.side, v.perimeter != null ? v.perimeter / 3 : null, v.height != null ? 2 * v.height / Math.sqrt(3) : null, v.area != null ? Math.sqrt(4 * v.area / Math.sqrt(3)) : null);
      if (side === null) incomplete('Add a side, height, perimeter, or area.');
      requirePositive(side, 'Side');
      agree([['Side', v.side], ['Perimeter ÷ 3', v.perimeter != null ? v.perimeter / 3 : null], ['Height × 2/√3', v.height != null ? 2 * v.height / Math.sqrt(3) : null], ['Area', v.area != null ? Math.sqrt(4 * v.area / Math.sqrt(3)) : null]]);
      const points = [{ x: -side / 2, y: Math.sqrt(3) * side / 6 }, { x: side / 2, y: Math.sqrt(3) * side / 6 }, { x: 0, y: -Math.sqrt(3) * side / 3 }];
      return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit, other: [{ label: 'Height', value: fmtLength(Math.sqrt(3) * side / 2, options.lengthUnit) }] });
    },

    'isosceles-triangle'(v, options, def) {
      if (v.apexAngle !== null && !(v.apexAngle > 0 && v.apexAngle < 180)) shapeError('The apex angle must be greater than 0° and less than 180°.');
      if (v.baseAngle !== null && !(v.baseAngle > 0 && v.baseAngle < 90)) shapeError('A base angle of an isosceles triangle must be greater than 0° and less than 90°.');
      let base = v.base, equal = v.equalSide, height = v.height, apex = v.apexAngle, baseAngle = v.baseAngle;
      if (base !== null && equal !== null) height = Math.sqrt(Math.max(0, equal * equal - base * base / 4));
      if (base !== null && height !== null) equal = Math.hypot(base / 2, height);
      if (base !== null && apex !== null) { equal = base / (2 * Math.sin(toRadians(apex / 2))); height = equal * Math.cos(toRadians(apex / 2)); }
      if (equal !== null && apex !== null) { base = 2 * equal * Math.sin(toRadians(apex / 2)); height = equal * Math.cos(toRadians(apex / 2)); }
      if (base !== null && baseAngle !== null) { apex = 180 - 2 * baseAngle; height = base / 2 * Math.tan(toRadians(baseAngle)); equal = Math.hypot(base / 2, height); }
      if (base !== null && v.area !== null) { height = 2 * v.area / base; equal = Math.hypot(base / 2, height); }
      if (base !== null && v.perimeter !== null) { equal = (v.perimeter - base) / 2; height = Math.sqrt(Math.max(0, equal * equal - base * base / 4)); }
      if (equal !== null && height !== null && base === null) base = 2 * Math.sqrt(Math.max(0, equal * equal - height * height));
      if (base === null || height === null) incomplete('Add a base plus a height, equal side, apex angle, base angle, area, or perimeter.');
      requirePositive(base, 'Base'); requirePositive(height, 'Height'); requirePositive(equal, 'Equal side');
      if (equal <= base / 2 + EPS) shapeError('The equal sides must be longer than half the base.');
      if (Math.abs(equal - base) < 1e-6 * Math.max(1, base)) shapeError('These values make an equilateral triangle. Choose Equilateral triangle instead.');
      if (apex === null) apex = 2 * toDegrees(Math.atan2(base / 2, height));
      if (baseAngle === null) baseAngle = (180 - apex) / 2;
      const derivedApex = 2 * toDegrees(Math.atan2(base / 2, height));
      if (v.apexAngle !== null && Math.abs(v.apexAngle - derivedApex) > 1.5) shapeError('The apex angle does not agree with the base and height. Check the entered values.');
      if (v.baseAngle !== null && Math.abs(v.baseAngle - baseAngle) > 1.5) shapeError('The base angle does not agree with the other measurements. Check the entered values.');
      if (v.height !== null && Math.abs(v.height - height) > Math.max(.02, height * .02)) shapeError('The height does not agree with the base and equal side. Check the entered values.');
      if (v.equalSide !== null && Math.abs(v.equalSide - equal) > Math.max(.02, equal * .02)) shapeError('The equal side does not agree with the other measurements.');
      if (v.area !== null && Math.abs(v.area - base * height / 2) > Math.max(.02, v.area * .02)) shapeError('The area does not agree with the base and height.');
      if (v.perimeter !== null && Math.abs(v.perimeter - (base + 2 * equal)) > Math.max(.02, v.perimeter * .02)) shapeError('The perimeter does not agree with the base and equal side.');
      const points = [{ x: -base / 2, y: 0 }, { x: base / 2, y: 0 }, { x: 0, y: -height }];
      return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit, other: [{ label: 'Height', value: fmtLength(height, options.lengthUnit) }, { label: 'Equal side', value: fmtLength(equal, options.lengthUnit) }] });
    },

    'scalene-triangle'(v, options, def) { return genericTriangle(def, v, options, 'scalene'); },
    'acute-triangle'(v, options, def) { return genericTriangle(def, v, options, 'acute'); },
    'obtuse-triangle'(v, options, def) { return genericTriangle(def, v, options, 'obtuse'); },

    'right-triangle'(v, options, def) {
      if (v.acuteAngle !== null && !(v.acuteAngle > 0 && v.acuteAngle < 90)) shapeError('The acute angle must be greater than 0° and less than 90°.');
      let legA = v.legA, legB = v.legB, hyp = v.hypotenuse, angle = v.acuteAngle;
      if (legA !== null && legB !== null) hyp = Math.hypot(legA, legB);
      else if (hyp !== null && legA !== null) legB = Math.sqrt(Math.max(0, hyp * hyp - legA * legA));
      else if (hyp !== null && legB !== null) legA = Math.sqrt(Math.max(0, hyp * hyp - legB * legB));
      else if (angle !== null && legA !== null) { legB = legA * Math.tan(toRadians(angle)); hyp = Math.hypot(legA, legB); }
      else if (angle !== null && legB !== null) { legA = legB / Math.tan(toRadians(angle)); hyp = Math.hypot(legA, legB); }
      else if (angle !== null && hyp !== null) { legA = hyp * Math.cos(toRadians(angle)); legB = hyp * Math.sin(toRadians(angle)); }
      if (legA !== null && legB !== null && v.area !== null) agree([['Area', v.area], ['Legs', legA * legB / 2]]);
      if (v.area !== null && legA !== null && legB === null) { legB = 2 * v.area / legA; hyp = Math.hypot(legA, legB); }
      if (legA === null || legB === null) incomplete('Add two legs, a hypotenuse plus one leg, or one leg plus an acute angle.');
      requirePositive(legA, 'Leg'); requirePositive(legB, 'Leg');
      hyp = Math.hypot(legA, legB);
      if (v.hypotenuse !== null && Math.abs(v.hypotenuse - hyp) > Math.max(.02, v.hypotenuse * .02)) shapeError('The hypotenuse does not match the two legs.');
      if (v.perimeter !== null && Math.abs(v.perimeter - (legA + legB + hyp)) > Math.max(.02, v.perimeter * .02)) shapeError('The perimeter does not match this right triangle.');
      const actualAcute = toDegrees(Math.atan2(legB, legA));
      if (v.acuteAngle !== null && Math.abs(v.acuteAngle - actualAcute) > 1.5) shapeError('The acute angle does not match these two legs.');
      if (v.area !== null && Math.abs(v.area - legA * legB / 2) > Math.max(.02, v.area * .02)) shapeError('The area does not match these two legs.');
      const points = [{ x: 0, y: 0 }, { x: legA, y: 0 }, { x: 0, y: -legB }];
      return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit, other: [{ label: 'Hypotenuse', value: fmtLength(hyp, options.lengthUnit) }] });
    },

    square(v, options, def) {
      const side = firstValue(v.side, v.area != null ? Math.sqrt(v.area) : null, v.perimeter != null ? v.perimeter / 4 : null, v.diagonal != null ? v.diagonal / Math.SQRT2 : null);
      if (side === null) incomplete('Add a side, diagonal, area, or perimeter.');
      requirePositive(side, 'Side');
      agree([['Side', v.side], ['√Area', v.area != null ? Math.sqrt(v.area) : null], ['Perimeter ÷ 4', v.perimeter != null ? v.perimeter / 4 : null], ['Diagonal ÷ √2', v.diagonal != null ? v.diagonal / Math.SQRT2 : null]]);
      const half = side / 2;
      return polygonShape(def, [{ x: -half, y: -half }, { x: half, y: -half }, { x: half, y: half }, { x: -half, y: half }], { unit: options.lengthUnit, areaUnit: options.areaUnit });
    },

    rectangle(v, options, def) {
      let width = v.width, height = v.height;
      if (width !== null && height === null && v.diagonal !== null) height = Math.sqrt(Math.max(0, v.diagonal * v.diagonal - width * width));
      if (height !== null && width === null && v.diagonal !== null) width = Math.sqrt(Math.max(0, v.diagonal * v.diagonal - height * height));
      if (width !== null && height === null && v.area !== null) height = v.area / width;
      if (height !== null && width === null && v.area !== null) width = v.area / height;
      if (width !== null && height === null && v.perimeter !== null) height = v.perimeter / 2 - width;
      if (height !== null && width === null && v.perimeter !== null) width = v.perimeter / 2 - height;
      if (width === null && height === null && v.area !== null && v.perimeter !== null) {
        const half = v.perimeter / 2, disc = half * half - 4 * v.area;
        if (disc < 0) shapeError('That area and perimeter do not fit a rectangle.');
        width = (half + Math.sqrt(disc)) / 2; height = (half - Math.sqrt(disc)) / 2;
      }
      if (width === null && height === null && v.diagonal !== null && v.area !== null) {
        const diagonalSq = v.diagonal * v.diagonal;
        if (diagonalSq < 2 * v.area) shapeError('That diagonal is too short for the entered area.');
        const sum = Math.sqrt(diagonalSq + 2 * v.area), difference = Math.sqrt(Math.max(0, diagonalSq - 2 * v.area));
        width = (sum + difference) / 2; height = (sum - difference) / 2;
      }
      if (width === null && height === null && v.diagonal !== null && v.perimeter !== null) {
        const half = v.perimeter / 2, diagonalSq = v.diagonal * v.diagonal;
        if (half * half < diagonalSq) shapeError('That diagonal is too long for the entered perimeter.');
        if (half * half > 2 * diagonalSq) shapeError('That perimeter is too long for the entered diagonal.');
        const difference = Math.sqrt(Math.max(0, 2 * diagonalSq - half * half));
        width = (half + difference) / 2; height = (half - difference) / 2;
      }
      if (width === null || height === null) incomplete('Add width and height, a diagonal plus one side, or an area/perimeter plus one side.');
      requirePositive(width, 'Width'); requirePositive(height, 'Height');
      const diag = Math.hypot(width, height);
      if (v.diagonal !== null && Math.abs(v.diagonal - diag) > Math.max(.02, v.diagonal * .02)) shapeError('The diagonal does not match the width and height.');
      if (v.area !== null && Math.abs(v.area - width * height) > Math.max(.02, v.area * .02)) shapeError('The area does not match the width and height.');
      if (v.perimeter !== null && Math.abs(v.perimeter - 2 * (width + height)) > Math.max(.02, v.perimeter * .02)) shapeError('The perimeter does not match the width and height.');
      return polygonShape(def, [{ x: -width / 2, y: -height / 2 }, { x: width / 2, y: -height / 2 }, { x: width / 2, y: height / 2 }, { x: -width / 2, y: height / 2 }], { unit: options.lengthUnit, areaUnit: options.areaUnit });
    },

    parallelogram(v, options, def) {
      let base = v.base, side = v.sideA, angle = v.angleA, height = v.height;
      if (base === null && v.area !== null && height !== null) base = v.area / height;
      if (side === null && v.perimeter !== null && base !== null) side = v.perimeter / 2 - base;
      if (base === null && v.perimeter !== null && side !== null) base = v.perimeter / 2 - side;
      if (height === null && v.area !== null && base !== null) height = v.area / base;
      if (angle === null && height !== null && side !== null) angle = toDegrees(Math.asin(Math.min(1, height / side)));
      if (height === null && angle !== null && side !== null) height = side * Math.sin(toRadians(angle));
      if (side === null && height !== null && angle !== null) side = height / Math.sin(toRadians(angle));
      if (base === null || side === null || angle === null) incomplete('Add a base, adjacent side, and angle; or base plus height and a side or angle.');
      requirePositive(base, 'Base'); requirePositive(side, 'Adjacent side');
      if (!(angle > 0 && angle < 180)) shapeError('Enter an interior angle greater than 0° and less than 180°.');
      const h = side * Math.sin(toRadians(angle));
      if (height !== null && Math.abs(height - h) > Math.max(.02, height * .02)) shapeError('Height does not match the adjacent side and angle.');
      if (v.area !== null && Math.abs(v.area - base * h) > Math.max(.02, v.area * .02)) shapeError('The area does not match the base and height.');
      if (v.perimeter !== null && Math.abs(v.perimeter - 2 * (base + side)) > Math.max(.02, v.perimeter * .02)) shapeError('The perimeter does not match these sides.');
      const dx = side * Math.cos(toRadians(angle)), dy = -side * Math.sin(toRadians(angle));
      const points = centerPoints([{ x: 0, y: 0 }, { x: base, y: 0 }, { x: base + dx, y: dy }, { x: dx, y: dy }]);
      return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit, other: [{ label: 'Height', value: fmtLength(h, options.lengthUnit) }] });
    },

    rhombus(v, options, def) {
      let side = v.sideA, angle = v.angleA, height = v.height, d1 = v.diagonal1, d2 = v.diagonal2;
      if (side === null && v.perimeter !== null) side = v.perimeter / 4;
      if (side === null && d1 !== null && d2 !== null) side = Math.hypot(d1 / 2, d2 / 2);
      if (angle === null && height !== null && side !== null) angle = toDegrees(Math.asin(Math.min(1, height / side)));
      if (height === null && angle !== null && side !== null) height = side * Math.sin(toRadians(angle));
      if (side === null && v.area !== null && height !== null) side = v.area / height;
      if (side !== null && d1 !== null && d2 === null) { if (d1 >= 2 * side - EPS) shapeError('A rhombus diagonal must be shorter than twice its side.'); d2 = 2 * Math.sqrt(Math.max(0, side * side - d1 * d1 / 4)); }
      if (side !== null && d2 !== null && d1 === null) { if (d2 >= 2 * side - EPS) shapeError('A rhombus diagonal must be shorter than twice its side.'); d1 = 2 * Math.sqrt(Math.max(0, side * side - d2 * d2 / 4)); }
      if (d1 !== null && d2 === null && v.area !== null) d2 = 2 * v.area / d1;
      if (d2 !== null && d1 === null && v.area !== null) d1 = 2 * v.area / d2;
      if (side === null && d1 !== null && d2 !== null) side = Math.hypot(d1 / 2, d2 / 2);
      if (angle === null && d1 !== null && d2 !== null) angle = 2 * toDegrees(Math.atan2(d2, d1));
      if (side === null || angle === null) incomplete('Add a side plus an angle or height, two diagonals, or enough area data.');
      requirePositive(side, 'Side');
      if (!(angle > 0 && angle < 180)) shapeError('Enter an interior angle greater than 0° and less than 180°.');
      if (height !== null && Math.abs(height - side * Math.sin(toRadians(angle))) > Math.max(.02, height * .02)) shapeError('The height does not match the side and angle.');
      const points = centerPoints([{ x: 0, y: 0 }, { x: side, y: 0 }, { x: side + side * Math.cos(toRadians(angle)), y: -side * Math.sin(toRadians(angle)) }, { x: side * Math.cos(toRadians(angle)), y: -side * Math.sin(toRadians(angle)) }]);
      const actualArea = polygonArea(points);
      if (d1 !== null && d2 !== null && Math.abs(actualArea - d1 * d2 / 2) > Math.max(.02, actualArea * .02)) shapeError('Those diagonals do not match the side and angle. Check the values.');
      if (v.area !== null && Math.abs(v.area - actualArea) > Math.max(.02, v.area * .02)) shapeError('The area does not match the side and angle.');
      if (v.perimeter !== null && Math.abs(v.perimeter - 4 * side) > Math.max(.02, v.perimeter * .02)) shapeError('The perimeter does not match the side length.');
      return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit, other: height !== null ? [{ label: 'Height', value: fmtLength(height, options.lengthUnit) }] : [] });
    },

    trapezoid(v, options, def) {
      if (v.angleA !== null && !(v.angleA > 0 && v.angleA < 180)) shapeError('The left base angle must be greater than 0° and less than 180°.');
      if (v.angleB !== null && !(v.angleB > 0 && v.angleB < 180)) shapeError('The right base angle must be greater than 0° and less than 180°.');
      const a = v.baseA, b = v.baseB, h = v.height;
      if (a === null || b === null || h === null) incomplete('Add both parallel bases and the height.');
      requirePositive(a, 'Bottom base'); requirePositive(b, 'Top base'); requirePositive(h, 'Height');
      let offset = v.offset;
      if (offset === null && v.angleA !== null) offset = h / Math.tan(toRadians(v.angleA)) - (a - b) / 2;
      if (offset === null && v.angleB !== null) offset = -h / Math.tan(toRadians(v.angleB)) + (a - b) / 2;
      if (offset === null && v.legA !== null && v.legB !== null) {
        const dxA = Math.sqrt(Math.max(0, v.legA * v.legA - h * h)), dxB = Math.sqrt(Math.max(0, v.legB * v.legB - h * h)), difference = a - b;
        const matches = [dxA, -dxA].filter(candidate => Math.abs(Math.abs(candidate - difference) - dxB) < Math.max(.02, dxB * .02));
        if (!matches.length) shapeError('Those two legs, bases, and height do not fit together. Check the values.');
        if (matches.length > 1) shapeError('Those two legs leave two possible trapezoids. Add a base angle or the top offset.');
        offset = matches[0] - difference / 2;
      }
      if (offset === null && (v.legA !== null || v.legB !== null)) shapeError('One leg length allows two trapezoids. Add the other leg, a base angle, or the top offset.');
      if (offset === null) incomplete('Add a top offset, both legs, or one base angle to locate the top base.');
      const points = [{ x: -a / 2, y: 0 }, { x: a / 2, y: 0 }, { x: b / 2 + offset, y: -h }, { x: -b / 2 + offset, y: -h }];
      if (!isSimplePolygon(points)) shapeError('Those values make the legs cross. Reduce the top offset or adjust the legs.');
      const legA = distance(points[0], points[3]), legB = distance(points[1], points[2]);
      if (v.legA !== null && Math.abs(v.legA - legA) > Math.max(.02, v.legA * .02)) shapeError('The left leg does not match the bases, height, and offset.');
      if (v.legB !== null && Math.abs(v.legB - legB) > Math.max(.02, v.legB * .02)) shapeError('The right leg does not match the bases, height, and offset.');
      const computedAngleA = toDegrees(Math.atan2(h, points[3].x - points[0].x));
      const computedAngleB = toDegrees(Math.atan2(h, -(points[2].x - points[1].x)));
      if (v.angleA !== null && Math.abs(v.angleA - computedAngleA) > 1.5) shapeError('The left base angle does not match the bases, height, and offset.');
      if (v.angleB !== null && Math.abs(v.angleB - computedAngleB) > 1.5) shapeError('The right base angle does not match the bases, height, and offset.');
      if (v.area !== null && Math.abs(v.area - (a + b) * h / 2) > Math.max(.02, v.area * .02)) shapeError('The area does not match the bases and height.');
      if (v.perimeter !== null && Math.abs(v.perimeter - (a + b + legA + legB)) > Math.max(.02, v.perimeter * .02)) shapeError('The perimeter does not match these sides.');
      return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit, other: [{ label: 'Left leg', value: fmtLength(legA, options.lengthUnit) }, { label: 'Right leg', value: fmtLength(legB, options.lengthUnit) }] });
    },

    'isosceles-trapezoid'(v, options, def) {
      if (v.baseAngle !== null && !(v.baseAngle > 0 && v.baseAngle < 180)) shapeError('The base angle must be greater than 0° and less than 180°.');
      const a = v.baseA, b = v.baseB;
      if (a === null || b === null) incomplete('Add both parallel bases.');
      requirePositive(a, 'Bottom base'); requirePositive(b, 'Top base');
      if (Math.abs(a - b) < EPS) shapeError('Equal bases make a rectangle. Choose Rectangle instead.');
      const halfDifference = Math.abs(a - b) / 2;
      const perimeterLeg = v.perimeter !== null ? (v.perimeter - a - b) / 2 : null;
      const effectiveLeg = firstValue(v.legA, perimeterLeg);
      if (effectiveLeg !== null && effectiveLeg < halfDifference - EPS) shapeError('The leg must be at least half the difference between the bases.');
      let h = v.height;
      if (h === null && effectiveLeg !== null) h = Math.sqrt(Math.max(0, effectiveLeg * effectiveLeg - halfDifference * halfDifference));
      if (h === null && v.baseAngle !== null) {
        if (Math.abs(v.baseAngle - 90) < .01) shapeError('A 90° base angle makes a rectangle, so the bases must be equal. Choose Rectangle instead.');
        h = halfDifference * Math.tan(toRadians(v.baseAngle > 90 ? 180 - v.baseAngle : v.baseAngle));
      }
      if (h === null && v.area !== null) h = 2 * v.area / (a + b);
      if (h === null) incomplete('Add a height, leg length, base angle, area, or perimeter.');
      requirePositive(h, 'Height');
      const points = [{ x: -a / 2, y: 0 }, { x: a / 2, y: 0 }, { x: b / 2, y: -h }, { x: -b / 2, y: -h }];
      const leg = distance(points[0], points[3]);
      if (v.legA !== null && Math.abs(v.legA - leg) > Math.max(.02, v.legA * .02)) shapeError('The leg length does not match the bases and height.');
      if (v.area !== null && Math.abs(v.area - (a + b) * h / 2) > Math.max(.02, v.area * .02)) shapeError('The area does not match the bases and height.');
      if (v.perimeter !== null && Math.abs(v.perimeter - (a + b + 2 * leg)) > Math.max(.02, v.perimeter * .02)) shapeError('The perimeter does not match the bases and leg.');
      if (v.baseAngle !== null) {
        const dx = (a - b) / 2, computed = dx >= 0 ? toDegrees(Math.atan2(h, dx)) : 180 - toDegrees(Math.atan2(h, -dx));
        if (Math.abs(v.baseAngle - computed) > 1.5) shapeError('The base angle does not match the bases and height.');
      }
      return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit, other: [{ label: 'Leg', value: fmtLength(leg, options.lengthUnit) }] });
    },

    kite(v, options, def) {
      if (v.angleA !== null && !(v.angleA > 0 && v.angleA < 180)) shapeError('The top angle must be greater than 0° and less than 180°.');
      const a = v.sideA, b = v.sideB;
      if (a === null || b === null) incomplete('Add both adjacent side lengths.');
      requirePositive(a, 'Side a'); requirePositive(b, 'Side b');
      let x = v.diagonal1 !== null ? v.diagonal1 / 2 : null;
      if (x === null && v.angleA !== null) x = a * Math.sin(toRadians(v.angleA / 2));
      if (x === null) incomplete('Add the top angle or the horizontal diagonal.');
      if (x >= a - EPS || x >= b - EPS) shapeError('The horizontal diagonal is too long for these sides. Reduce it or increase a side.');
      const y1 = Math.sqrt(Math.max(0, a * a - x * x)), y2 = Math.sqrt(Math.max(0, b * b - x * x));
      if (v.angleA !== null) {
        const actual = 2 * toDegrees(Math.atan2(x, y1));
        if (Math.abs(actual - v.angleA) > 1.5) shapeError('That top angle does not match the sides and diagonal.');
      }
      const points = centerPoints([{ x: 0, y: -y1 }, { x, y: 0 }, { x: 0, y: y2 }, { x: -x, y: 0 }]);
      if (v.area !== null && Math.abs(v.area - polygonArea(points)) > Math.max(.02, v.area * .02)) shapeError('The area does not match the sides and angle.');
      return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit, other: [{ label: 'Horizontal diagonal', value: fmtLength(2 * x, options.lengthUnit) }, { label: 'Vertical diagonal', value: fmtLength(y1 + y2, options.lengthUnit) }] });
    },

    'irregular-quadrilateral'(v, options, def) {
      let points;
      if (v.coordinates) {
        if ([v.sideA, v.sideB, v.sideC, v.sideD, v.diagonal].some(value => value !== null)) shapeError('Use either four coordinates or four sides plus a diagonal, not both.');
        points = parseCoordinates(v.coordinates, 4);
      } else {
        const a = v.sideA, b = v.sideB, c = v.sideC, d = v.sideD, diagonal = v.diagonal;
        if (a === null || b === null || c === null || d === null || diagonal === null) incomplete('Enter four sides plus diagonal AC, or four coordinates.');
        requirePositive(diagonal, 'Diagonal');
        if (a + b <= diagonal + EPS || Math.abs(a - b) >= diagonal - EPS) shapeError('Side a, side b, and the diagonal cannot make the first triangle.');
        if (c + d <= diagonal + EPS || Math.abs(c - d) >= diagonal - EPS) shapeError('Side c, side d, and the diagonal cannot make the second triangle.');
        const x1 = (diagonal * diagonal + a * a - b * b) / (2 * diagonal), y1 = -Math.sqrt(Math.max(0, a * a - x1 * x1));
        const x2 = (diagonal * diagonal + d * d - c * c) / (2 * diagonal), y2 = Math.sqrt(Math.max(0, d * d - x2 * x2));
        points = [{ x: 0, y: 0 }, { x: x1, y: y1 }, { x: diagonal, y: 0 }, { x: x2, y: y2 }];
        if (!isSimplePolygon(points)) shapeError('Those sides and diagonal make a self-intersecting quadrilateral. Check the values.');
      }
      return polygonShape(def, centerPoints(points), { unit: options.lengthUnit, areaUnit: options.areaUnit });
    },

    circle(v, options, def) {
      const unit = options.lengthUnit, areaUnit = options.areaUnit;
      const radius = firstValue(v.radius, v.diameter != null ? v.diameter / 2 : null, v.circumference != null ? v.circumference / (2 * Math.PI) : null, v.area != null ? Math.sqrt(v.area / Math.PI) : null);
      if (radius === null) incomplete('Add a radius, diameter, circumference, or area.');
      requirePositive(radius, 'Radius');
      agree([['Radius', v.radius], ['Diameter ÷ 2', v.diameter != null ? v.diameter / 2 : null], ['Circumference ÷ 2π', v.circumference != null ? v.circumference / (2 * Math.PI) : null], ['√(Area ÷ π)', v.area != null ? Math.sqrt(v.area / Math.PI) : null]]);
      const guides = [
        { id: 'radius', kind: 'radius', a: { x: 0, y: 0 }, b: { x: radius * Math.cos(-Math.PI / 6), y: radius * Math.sin(-Math.PI / 6) }, label: 'r' },
        { id: 'diameter', kind: 'diameter', a: { x: -radius, y: 0 }, b: { x: radius, y: 0 }, label: 'd' }
      ];
      return circleObject(def, { unit, areaUnit, kind: 'circle', radius, parts: [{ type: 'circle', cx: 0, cy: 0, r: radius }], guides, other: [
        { label: 'Radius', value: fmtLength(radius, unit) }, { label: 'Diameter', value: fmtLength(2 * radius, unit) },
        { label: 'Circumference', value: fmtLength(2 * Math.PI * radius, unit) }, { label: 'Area', value: fmtArea(Math.PI * radius * radius, areaUnit) }
      ] });
    },

    semicircle(v, options, def) {
      const unit = options.lengthUnit, areaUnit = options.areaUnit;
      const radius = firstValue(v.radius, v.diameter != null ? v.diameter / 2 : null);
      if (radius === null) incomplete('Add a radius or diameter.');
      requirePositive(radius, 'Radius');
      agree([['Radius', v.radius], ['Diameter ÷ 2', v.diameter != null ? v.diameter / 2 : null]]);
      const arc = arcPoints(0, 0, radius, Math.PI, 2 * Math.PI);
      return circleObject(def, {
        unit, areaUnit, kind: 'semicircle',
        parts: [{ type: 'arc', cx: 0, cy: 0, r: radius, start: Math.PI, end: 2 * Math.PI, points: arc }, { type: 'line', a: { x: -radius, y: 0 }, b: { x: radius, y: 0 }, role: 'diameter' }],
        vertices: [{ x: -radius, y: 0 }, { x: radius, y: 0 }],
        guides: [{ id: 'radius', kind: 'radius', a: { x: 0, y: 0 }, b: { x: 0, y: -radius }, label: 'r' }, { id: 'diameter', kind: 'diameter', a: { x: -radius, y: 0 }, b: { x: radius, y: 0 }, label: 'd' }],
        other: [{ label: 'Radius', value: fmtLength(radius, unit) }, { label: 'Diameter', value: fmtLength(2 * radius, unit) }, { label: 'Arc length', value: fmtLength(Math.PI * radius, unit) }, { label: 'Perimeter', value: fmtLength(Math.PI * radius + 2 * radius, unit) }, { label: 'Area', value: fmtArea(Math.PI * radius * radius / 2, areaUnit) }]
      });
    },

    'concentric-circles'(v, options, def) {
      const unit = options.lengthUnit, areaUnit = options.areaUnit;
      const outer = firstValue(v.outerRadius, v.outerDiameter != null ? v.outerDiameter / 2 : null);
      const inner = firstValue(v.innerRadius, v.innerDiameter != null ? v.innerDiameter / 2 : null);
      if (outer === null || inner === null) incomplete('Add both radii, or both diameters.');
      requirePositive(outer, 'Outer radius'); requirePositive(inner, 'Inner radius');
      if (inner >= outer - EPS) shapeError('The inner radius must be smaller than the outer radius.');
      agree([['Outer radius', v.outerRadius], ['Outer diameter ÷ 2', v.outerDiameter != null ? v.outerDiameter / 2 : null]]);
      agree([['Inner radius', v.innerRadius], ['Inner diameter ÷ 2', v.innerDiameter != null ? v.innerDiameter / 2 : null]]);
      const guides = [
        { id: 'outerRadius', kind: 'radius', a: { x: 0, y: 0 }, b: { x: outer * Math.cos(-Math.PI / 6), y: outer * Math.sin(-Math.PI / 6) }, label: 'r_1' },
        { id: 'innerRadius', kind: 'radius', a: { x: 0, y: 0 }, b: { x: inner * Math.cos(Math.PI * 5 / 6), y: inner * Math.sin(Math.PI * 5 / 6) }, label: 'r_2' }
      ];
      return circleObject(def, { unit, areaUnit, kind: 'concentric', parts: [{ type: 'circle', cx: 0, cy: 0, r: outer }, { type: 'circle', cx: 0, cy: 0, r: inner }], guides, other: [
        { label: 'Outer radius', value: fmtLength(outer, unit) }, { label: 'Inner radius', value: fmtLength(inner, unit) },
        { label: 'Outer circumference', value: fmtLength(2 * Math.PI * outer, unit) }, { label: 'Inner circumference', value: fmtLength(2 * Math.PI * inner, unit) },
        { label: 'Outer area', value: fmtArea(Math.PI * outer * outer, areaUnit) }, { label: 'Inner area', value: fmtArea(Math.PI * inner * inner, areaUnit) },
        { label: 'Ring area', value: fmtArea(Math.PI * (outer * outer - inner * inner), areaUnit) }
      ] });
    },

    sector(v, options, def) {
      const unit = options.lengthUnit, areaUnit = options.areaUnit;
      let radius = v.radius, angle = v.centralAngle, arcLength = v.arcLength;
      if (radius !== null && angle !== null) arcLength = radius * toRadians(angle);
      else if (radius !== null && arcLength !== null) angle = toDegrees(arcLength / radius);
      else if (arcLength !== null && angle !== null) radius = arcLength / toRadians(angle);
      if (radius === null || angle === null) incomplete('Add a radius plus a central angle or arc length.');
      requirePositive(radius, 'Radius');
      if (!(angle > 0 && angle < 360)) shapeError('Enter a central angle greater than 0° and less than 360°.');
      if (arcLength !== null && v.arcLength !== null && Math.abs(arcLength - radius * toRadians(angle)) > Math.max(.02, arcLength * .02)) shapeError('The arc length does not match the radius and central angle.');
      const start = -Math.PI / 2 - toRadians(angle) / 2, end = start + toRadians(angle);
      const arc = arcPoints(0, 0, radius, start, end, Math.max(24, Math.round(angle)));
      const points = [{ x: 0, y: 0 }, ...arc];
      const chord = distance(arc[0], arc[arc.length - 1]);
      return circleObject(def, {
        unit, areaUnit, kind: 'sector',
        parts: [{ type: 'polygon', points, closed: true, role: 'sector' }, { type: 'line', a: { x: 0, y: 0 }, b: arc[0], role: 'radius' }, { type: 'line', a: { x: 0, y: 0 }, b: arc[arc.length - 1], role: 'radius' }],
        vertices: [arc[0], arc[arc.length - 1]],
        guides: [{ id: 'radiusA', kind: 'radius', a: { x: 0, y: 0 }, b: arc[0], label: 'r' }, { id: 'radiusB', kind: 'radius', a: { x: 0, y: 0 }, b: arc[arc.length - 1], label: 'r' }],
        angles: [{ vertex: { x: 0, y: 0 }, a: arc[0], b: arc[arc.length - 1], degrees: angle, kind: 'central' }],
        other: [{ label: 'Radius', value: fmtLength(radius, unit) }, { label: 'Arc length', value: fmtLength(radius * toRadians(angle), unit) }, { label: 'Chord', value: fmtLength(chord, unit) }, { label: 'Area', value: fmtArea(radius * radius * toRadians(angle) / 2, areaUnit) }]
      });
    },

    arc(v, options, def) {
      const unit = options.lengthUnit, areaUnit = options.areaUnit;
      let radius = v.radius, angle = v.centralAngle, arcLength = v.arcLength;
      if (radius !== null && angle !== null) arcLength = radius * toRadians(angle);
      else if (radius !== null && arcLength !== null) angle = toDegrees(arcLength / radius);
      else if (arcLength !== null && angle !== null) radius = arcLength / toRadians(angle);
      if (radius === null || angle === null) incomplete('Add a radius plus a central angle or arc length.');
      requirePositive(radius, 'Radius');
      if (!(angle > 0 && angle < 360)) shapeError('Enter a central angle greater than 0° and less than 360°.');
      const start = -Math.PI / 2 - toRadians(angle) / 2, end = start + toRadians(angle);
      const arc = arcPoints(0, 0, radius, start, end, Math.max(24, Math.round(angle)));
      const chord = distance(arc[0], arc[arc.length - 1]);
      const midIndex = Math.floor(arc.length / 2), arcMid = arc[midIndex];
      const previous = arc[Math.max(0, midIndex - 1)], following = arc[Math.min(arc.length - 1, midIndex + 1)];
      const tangent = unitVector(previous, following), half = Math.max(radius * .15, .5);
      if (v.arcLength !== null && Math.abs(v.arcLength - radius * toRadians(angle)) > Math.max(.02, v.arcLength * .02)) shapeError('The arc length does not match the radius and central angle.');
      return circleObject(def, {
        unit, areaUnit, kind: 'arc',
        parts: [{ type: 'arc', cx: 0, cy: 0, r: radius, start, end, points: arc }],
        vertices: [arc[0], arc[arc.length - 1]],
        guides: [
          { id: 'radiusA', kind: 'radius', a: { x: 0, y: 0 }, b: arc[0], label: 'r' },
          { id: 'radiusB', kind: 'radius', a: { x: 0, y: 0 }, b: arc[arc.length - 1], label: 'r' },
          { id: 'arcLength', kind: 'arc', a: { x: arcMid.x - tangent.x * half, y: arcMid.y - tangent.y * half }, b: { x: arcMid.x + tangent.x * half, y: arcMid.y + tangent.y * half }, label: 's', modelLength: radius * toRadians(angle), invisible: true }
        ],
        angles: [{ vertex: { x: 0, y: 0 }, a: arc[0], b: arc[arc.length - 1], degrees: angle, kind: 'central' }],
        other: [{ label: 'Radius', value: fmtLength(radius, unit) }, { label: 'Arc length', value: fmtLength(radius * toRadians(angle), unit) }, { label: 'Chord', value: fmtLength(chord, unit) }, { label: 'Sector area', value: fmtArea(radius * radius * toRadians(angle) / 2, areaUnit) }]
      });
    },

    'regular-polygon'(v, options, def) {
      const unit = options.lengthUnit, areaUnit = options.areaUnit;
      const n = v.sides;
      if (n === null) incomplete('Choose the number of sides.');
      if (!Number.isInteger(n) || n < 3 || n > 12) shapeError('Choose a whole number of sides from 3 through 12.');
      let side = v.side;
      if (side === null && v.perimeter !== null) side = v.perimeter / n;
      if (side === null && v.radius !== null) side = 2 * v.radius * Math.sin(Math.PI / n);
      if (side === null && v.apothem !== null) side = 2 * v.apothem * Math.tan(Math.PI / n);
      if (side === null && v.area !== null) side = Math.sqrt(4 * v.area * Math.tan(Math.PI / n) / n);
      if (side === null) incomplete('Add a side, radius, apothem, area, or perimeter.');
      requirePositive(side, 'Side');
      const radius = side / (2 * Math.sin(Math.PI / n)), apothem = side / (2 * Math.tan(Math.PI / n));
      if (v.radius !== null && Math.abs(v.radius - radius) > Math.max(.02, radius * .02)) shapeError('The radius does not match this side length and side count.');
      if (v.apothem !== null && Math.abs(v.apothem - apothem) > Math.max(.02, apothem * .02)) shapeError('The apothem does not match this side length and side count.');
      if (v.area !== null && Math.abs(v.area - n * side * side / (4 * Math.tan(Math.PI / n))) > Math.max(.02, v.area * .02)) shapeError('The area does not match this side length and side count.');
      if (v.perimeter !== null && Math.abs(v.perimeter - n * side) > Math.max(.02, v.perimeter * .02)) shapeError('The perimeter does not match this side length and side count.');
      const points = regularPolygonPoints(n, radius);
      return polygonShape(def, points, { unit, areaUnit, other: [{ label: 'Circumradius', value: fmtLength(radius, unit) }, { label: 'Apothem', value: fmtLength(apothem, unit) }] });
    },

    'irregular-polygon'(v, options, def) {
      const n = v.sides;
      if (n === null) incomplete('Choose the number of sides.');
      if (!Number.isInteger(n) || n < 3 || n > 12) shapeError('Choose a whole number of sides from 3 through 12.');
      if (!v.coordinates) incomplete(`Enter ${n} x,y coordinate pairs, one per vertex.`);
      const points = parseCoordinates(v.coordinates, n);
      return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit });
    }
  };

  function genericTriangle(def, v, options, requiredKind) {
    const derived = deriveTriangle(v);
    const points = triangleFromSides(derived.a, derived.b, derived.c);
    const angles = validateTriangleAngles(points, { a: derived.A, b: derived.B, c: derived.C });
    const kind = triangleKind(points);
    if (requiredKind === 'acute' && kind !== 'acute') shapeError('These measurements make a ' + kind + ' triangle, not an acute triangle. Adjust the sides or angles.');
    if (requiredKind === 'obtuse' && kind !== 'obtuse') shapeError('These measurements make a ' + kind + ' triangle, not an obtuse triangle. Adjust the sides or angles.');
    if (requiredKind === 'scalene') {
      const sorted = [derived.a, derived.b, derived.c].sort((x, y) => x - y);
      if (Math.abs(sorted[0] - sorted[1]) < 1e-6 * Math.max(1, sorted[1]) || Math.abs(sorted[1] - sorted[2]) < 1e-6 * Math.max(1, sorted[2])) shapeError('These sides make an isosceles or equilateral triangle. Choose that triangle type instead.');
    }
    return polygonShape(def, points, { unit: options.lengthUnit, areaUnit: options.areaUnit });
  }

  function buildShape(shapeId, rawSpecs = {}, options = {}) {
    const def = SHAPE_BY_ID[shapeId];
    if (!def) return { status: 'error', message: 'Unknown Auto Draw shape.' };
    const specs = Object.fromEntries(Object.entries(rawSpecs || {}).map(([key, value]) => [key, String(value == null ? '' : value).trim()]).filter(([, value]) => value));
    const hasMeasurements = Object.keys(specs).some(key => !['sides'].includes(key));
    if (!hasMeasurements) return { status: 'blank' };
    let parsed;
    try { parsed = parseSpecs(def, specs, options); }
    catch (error) { return { status: 'error', message: error.message }; }
    try {
      const shape = CONSTRUCTORS[shapeId](parsed.values, parsed, def);
      return { status: 'ok', shape };
    } catch (error) {
      if (error.incomplete) return { status: 'incomplete', message: error.message };
      return { status: 'error', message: error.message || 'Those measurements do not determine a valid shape.' };
    }
  }

  function preview(shapeId, options = {}) {
    const def = SHAPE_BY_ID[shapeId];
    if (!def) return null;
    const result = buildShape(shapeId, def.previewSpecs || {}, { lengthUnit: options.lengthUnit || 'cm', ...options });
    return result.status === 'ok' ? result.shape : null;
  }

  /* ---------- Label layout ---------- */

  function computeView(bounds, width, height, padding = 58) {
    const innerWidth = Math.max(20, width - padding * 2), innerHeight = Math.max(20, height - padding * 2);
    const scale = Math.max(.001, Math.min(innerWidth / Math.max(EPS, bounds.width), innerHeight / Math.max(EPS, bounds.height)));
    return {
      width, height, scale,
      ox: width / 2 - (bounds.minX + bounds.maxX) / 2 * scale,
      oy: height / 2 - (bounds.minY + bounds.maxY) / 2 * scale
    };
  }

  function project(point, view) { return { x: point.x * view.scale + view.ox, y: point.y * view.scale + view.oy }; }

  function unitVector(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
    return { x: dx / length, y: dy / length };
  }

  function labelText(latex) {
    return String(latex || '').replace(/\\angle/g, '∠').replace(/\\circ/g, '°').replace(/\\[,;!]/g, '').replace(/\\text\{([^}]*)\}/g, '$1').replace(/[\\{}]/g, '').replace(/_/g, '').replace(/\s+/g, ' ').trim();
  }

  function estimateSize(latex, fontSize) {
    const text = labelText(latex);
    return { width: Math.max(fontSize, text.length * fontSize * .58 + fontSize * .4), height: fontSize * 1.32 };
  }

  function rotatedBox(cx, cy, width, height, rotation) {
    const radians = (rotation || 0) * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians);
    const corners = [[-width / 2, -height / 2], [width / 2, -height / 2], [width / 2, height / 2], [-width / 2, height / 2]].map(([x, y]) => ({ x: cx + x * cos - y * sin, y: cy + x * sin + y * cos }));
    return { left: Math.min(...corners.map(p => p.x)), right: Math.max(...corners.map(p => p.x)), top: Math.min(...corners.map(p => p.y)), bottom: Math.max(...corners.map(p => p.y)), cx, cy, width, height, rotation };
  }

  function boxesOverlap(a, b, gap = 0) {
    return a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
  }

  function overlapArea(a, b) {
    const width = Math.min(a.right, b.right) - Math.max(a.left, b.left), height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return width > 0 && height > 0 ? width * height : 0;
  }

  function boxSegmentPenalty(box, a, b) {
    const nearest = nearestPointOnSegmentRange(box, a, b);
    return nearest;
  }

  function nearestPointOnSegmentRange(box, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((box.cx - a.x) * dx + (box.cy - a.y) * dy) / lengthSq));
    const point = { x: a.x + t * dx, y: a.y + t * dy };
    const inside = point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
    if (inside) return 1;
    const nearestX = Math.max(box.left, Math.min(box.right, point.x)), nearestY = Math.max(box.top, Math.min(box.bottom, point.y));
    return Math.hypot(point.x - nearestX, point.y - nearestY) < 7 ? 1 : 0;
  }

  function axisBisector(vertex, a, b) {
    const u = unitVector(vertex, a), v = unitVector(vertex, b);
    let x = u.x + v.x, y = u.y + v.y, length = Math.hypot(x, y);
    if (length < 1e-6) { x = -u.y; y = u.x; length = 1; }
    return { x: x / length, y: y / length };
  }

  function buildGeometry(shape, view) {
    const vertices = (shape.vertices || []).map(point => project(point, view));
    const sides = [];
    for (const side of shape.sides || []) {
      if (side.a == null || side.b == null) continue;
      const a = vertices[side.a], b = vertices[side.b];
      if (!a || !b) continue;
      sides.push(makeSide(a, b, shape, 'edge', null, null, distance(shape.vertices[side.a], shape.vertices[side.b])));
    }
    for (const guide of shape.guides || []) {
      const a = project(guide.a, view), b = project(guide.b, view);
      sides.push(makeSide(a, b, shape, guide.kind, guide.label || null, guide.id, guide.modelLength ?? distance(guide.a, guide.b)));
    }
    const angles = (shape.angles || []).map((angle, index) => {
      let vertex, a, b;
      if (angle.vertexIndex != null) {
        vertex = vertices[angle.vertexIndex];
        a = vertices[(angle.vertexIndex + shape.vertices.length - 1) % shape.vertices.length];
        b = vertices[(angle.vertexIndex + 1) % shape.vertices.length];
      } else {
        vertex = project(angle.vertex, view);
        a = project(angle.a, view);
        b = project(angle.b, view);
      }
      return { vertex, a, b, degrees: angle.degrees, kind: angle.kind, index };
    });
    const obstacles = [];
    for (const part of shape.parts || []) {
      if (part.points) {
        const points = part.points.map(point => project(point, view));
        for (let i = 0; i < points.length - 1; i++) obstacles.push([points[i], points[i + 1]]);
        if (part.closed) obstacles.push([points[points.length - 1], points[0]]);
      }
      if (part.type === 'line') obstacles.push([project(part.a, view), project(part.b, view)]);
      if (part.type === 'circle') {
        const center = project({ x: part.cx, y: part.cy }, view), radius = part.r * view.scale;
        for (let i = 0; i < 72; i++) {
          const a = i / 72 * Math.PI * 2, b = (i + 1) / 72 * Math.PI * 2;
          obstacles.push([{ x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius }, { x: center.x + Math.cos(b) * radius, y: center.y + Math.sin(b) * radius }]);
        }
      }
      if (part.type === 'arc') {
        const points = (part.points || arcPoints(part.cx, part.cy, part.r, part.start, part.end)).map(point => project(point, view));
        for (let i = 0; i < points.length - 1; i++) obstacles.push([points[i], points[i + 1]]);
      }
    }
    for (const guide of shape.guides || []) {
      if (guide.invisible) continue;
      obstacles.push([project(guide.a, view), project(guide.b, view)]);
    }
    for (const angle of angles) {
      const shortest = Math.min(Math.hypot(angle.a.x - angle.vertex.x, angle.a.y - angle.vertex.y), Math.hypot(angle.b.x - angle.vertex.x, angle.b.y - angle.vertex.y));
      const radius = Math.max(14, Math.min(46, shortest * .24));
      const u = { x: angle.a.x - angle.vertex.x, y: angle.a.y - angle.vertex.y }, v = { x: angle.b.x - angle.vertex.x, y: angle.b.y - angle.vertex.y };
      const start = Math.atan2(u.y, u.x), end = Math.atan2(v.y, v.x);
      let delta = end - start;
      while (delta <= -Math.PI) delta += Math.PI * 2;
      while (delta > Math.PI) delta -= Math.PI * 2;
      const sweep = angle.degrees > 180 ? delta - Math.sign(delta || 1) * Math.PI * 2 : delta;
      const steps = Math.max(6, Math.round(Math.abs(sweep) / (Math.PI / 36)));
      let previous = { x: angle.vertex.x + Math.cos(start) * radius, y: angle.vertex.y + Math.sin(start) * radius };
      for (let i = 1; i <= steps; i++) {
        const at = start + sweep * i / steps;
        const point = { x: angle.vertex.x + Math.cos(at) * radius, y: angle.vertex.y + Math.sin(at) * radius };
        obstacles.push([previous, point]); previous = point;
      }
    }
    const polygon = vertices.length >= 3 ? vertices : null;
    const centroid = polygon ? { x: polygon.reduce((sum, p) => sum + p.x, 0) / polygon.length, y: polygon.reduce((sum, p) => sum + p.y, 0) / polygon.length } : { x: view.width / 2, y: view.height / 2 };
    const orientation = polygon ? (Math.sign(signedArea(polygon)) || 1) : 1;
    const center = shape.center ? project(shape.center, view) : null;
    return { vertices, sides, angles, obstacles, centroid, orientation, center, view };
  }

  function makeSide(a, b, shape, kind, label, id, modelLength) {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
    const normal = { x: dy / length, y: -dx / length };
    return { a, b, mid, normal, length, kind, label, id, modelLength, angle: Math.atan2(dy, dx) * 180 / Math.PI };
  }

  function outwardNormal(side, centroid) {
    const dot = (side.mid.x - centroid.x) * side.normal.x + (side.mid.y - centroid.y) * side.normal.y;
    return dot < 0 ? { x: -side.normal.x, y: -side.normal.y } : side.normal;
  }

  function interiorBisector(angle, points) {
    const bis = axisBisector(angle.vertex, angle.a, angle.b);
    if (angle.vertexIndex != null && points?.length >= 3) {
      const orientation = Math.sign(signedArea(points)) || 1;
      const prev = points[(angle.vertexIndex + points.length - 1) % points.length], next = points[(angle.vertexIndex + 1) % points.length];
      const u = { x: prev.x - angle.vertex.x, y: prev.y - angle.vertex.y }, v = { x: next.x - angle.vertex.x, y: next.y - angle.vertex.y };
      const cross = u.x * v.y - u.y * v.x;
      return cross * orientation > 0 ? { x: -bis.x, y: -bis.y } : bis;
    }
    return bis;
  }

  function choosePlacement(spec, placed, obstacles, view, fontSize, reserved = []) {
    const size = estimateSize(spec.latex, fontSize);
    const candidates = spec.candidates(size);
    let best = null, bestScore = -Infinity;
    for (const candidate of candidates) {
      const box = rotatedBox(candidate.x, candidate.y, size.width, size.height, candidate.rotation || 0);
      let score = -(candidate.distance || 0) * .02 - (candidate.penalty || 0);
      if (box.left < 6 || box.top < 6 || box.right > view.width - 6 || box.bottom > view.height - 6) score -= 100000;
      for (const other of placed) score -= overlapArea(box, other) * 5000;
      for (const area of reserved) score -= overlapArea(box, area) * 5000;
      for (const [a, b] of obstacles) if (boxSegmentPenalty(box, a, b)) score -= 900;
      if (score > bestScore) { bestScore = score; best = { ...candidate, box, size }; }
    }
    return best;
  }

  function fallbackPlacement(spec, placed, obstacles, view, fontSize, anchor, reserved = []) {
    const size = estimateSize(spec.latex, fontSize);
    const searchAnchor = { x: Math.max(20, Math.min(view.width - 20, anchor.x)), y: Math.max(20, Math.min(view.height - 20, anchor.y)) };
    for (let radius = 14; radius < Math.hypot(view.width, view.height); radius += 12) {
      for (let step = 0; step < 20; step++) {
        const angle = step / 20 * Math.PI * 2;
        const x = searchAnchor.x + Math.cos(angle) * radius, y = searchAnchor.y + Math.sin(angle) * radius;
        const box = rotatedBox(x, y, size.width, size.height, 0);
        if (box.left < 4 || box.top < 4 || box.right > view.width - 4 || box.bottom > view.height - 4) continue;
        if (placed.some(other => boxesOverlap(box, other, 2))) continue;
        if (reserved.some(area => boxesOverlap(box, area, 2))) continue;
        if (obstacles.some(([a, b]) => boxSegmentPenalty(box, a, b))) continue;
        return { x, y, rotation: 0, box, size, leader: leaderFor(box, anchor) };
      }
    }
    return { x: anchor.x, y: anchor.y, rotation: 0, box: rotatedBox(anchor.x, anchor.y, size.width, size.height, 0), size, leader: null };
  }

  function leaderFor(box, anchor) {
    const nearestX = Math.max(box.left, Math.min(box.right, anchor.x)), nearestY = Math.max(box.top, Math.min(box.bottom, anchor.y));
    if (Math.hypot(nearestX - anchor.x, nearestY - anchor.y) < 18) return null;
    return { x1: nearestX, y1: nearestY, x2: anchor.x, y2: anchor.y };
  }

  function layoutLabels(shape, view, options = {}) {
    const fontSize = options.fontSize || 15;
    const geometry = buildGeometry(shape, view);
    const specs = [];
    const vertexOption = options.vertex !== false;
    const sideOption = Boolean(options.side);
    const angleOption = Boolean(options.angle);

    if (vertexOption) geometry.vertices.forEach((point, index) => {
      const prev = geometry.vertices[(index + geometry.vertices.length - 1) % geometry.vertices.length];
      const next = geometry.vertices[(index + 1) % geometry.vertices.length];
      let direction = axisBisector(point, prev, next);
      if (geometry.vertices.length === 2) {
        direction = geometry.center ? unitVector(geometry.center, point) : unitVector(prev, point);
      } else if (geometry.vertices.length >= 3) {
        const u = unitVector(point, prev), v = unitVector(point, next);
        const cross = u.x * v.y - u.y * v.x;
        if (cross * geometry.orientation > 0) direction = { x: -direction.x, y: -direction.y };
        direction = { x: -direction.x, y: -direction.y };
      }
      specs.push({ id: 'vertex:' + index, kind: 'vertex', latex: vertexLatex(index), anchor: point, ideal: direction, candidates(size) {
        const list = [];
        for (const offset of [0, 20, -20, 40, -40, 60, -60, 90, -90, 120, -120]) {
          const angle = Math.atan2(direction.y, direction.x) + toRadians(offset);
          for (const factor of [1, 1.35, 1.8, 2.4]) {
            const distance = Math.max(size.width, size.height) / 2 + 10 + (factor - 1) * 22;
            list.push({ x: point.x + Math.cos(angle) * distance, y: point.y + Math.sin(angle) * distance, rotation: 0, distance: factor * 20 + Math.abs(offset) * .1, penalty: Math.abs(offset) * .6 });
          }
        }
        return list;
      } });
    });

    if (angleOption) geometry.angles.forEach((angle, index) => {
      const bis = interiorBisector(angle, geometry.vertices);
      const shortest = Math.min(Math.hypot(angle.a.x - angle.vertex.x, angle.a.y - angle.vertex.y), Math.hypot(angle.b.x - angle.vertex.x, angle.b.y - angle.vertex.y));
      const arcRadius = Math.max(14, Math.min(46, shortest * .24));
      const dir = bis;
      const arcAnchor = { x: angle.vertex.x + dir.x * arcRadius, y: angle.vertex.y + dir.y * arcRadius };
      specs.push({ id: 'angle-letter:' + index, kind: 'angle-letter', latex: angleLatex(index), anchor: angle.vertex, arcRadius, candidates(size) {
        const list = [];
        for (const offset of [0, 12, -12, 24, -24, 40, -40, 60, -60]) {
          const rotated = rotateVector(dir, toRadians(offset));
          for (const factor of [.55, .78, 1, 1.3]) {
            const distance = arcRadius * factor;
            list.push({ x: angle.vertex.x + rotated.x * distance, y: angle.vertex.y + rotated.y * distance, rotation: 0, distance: Math.abs(offset) * .15 + factor, penalty: Math.abs(offset) * .5 });
          }
        }
        return list;
      } });
      specs.push({ id: 'angle-degree:' + index, kind: 'angle-degree', latex: `${niceNumber(angle.degrees)}^\\circ`, anchor: arcAnchor, arcRadius, candidates(size) {
        const list = [];
        for (const offset of [0, 10, -10, 20, -20, 32, -32]) {
          const rotated = rotateVector(dir, toRadians(offset));
          for (const factor of [1.15, 1.4, 1.7, 2.1]) {
            const distance = arcRadius * factor + 8;
            list.push({ x: angle.vertex.x + rotated.x * distance, y: angle.vertex.y + rotated.y * distance, rotation: 0, distance: factor * 3 + Math.abs(offset) * .12, penalty: Math.abs(offset) * .3 });
          }
        }
        return list;
      } });
    });

    if (sideOption) geometry.sides.forEach((side, index) => {
      let normal = geometry.vertices.length >= 3 ? outwardNormal(side, geometry.centroid) : side.normal;
      if (side.kind === 'edge' && geometry.vertices.length >= 3) normal = geometry.orientation > 0 ? side.normal : { x: -side.normal.x, y: -side.normal.y };
      if (side.kind === 'diameter') normal = { x: 0, y: 1 };
      if (side.kind === 'radius' && geometry.angles[0] && ['sector', 'arc'].includes(shape.kind)) {
        const central = geometry.angles[0];
        let bisector = axisBisector(central.vertex, central.a, central.b);
        if (central.degrees > 180) bisector = { x: -bisector.x, y: -bisector.y };
        if (normal.x * bisector.x + normal.y * bisector.y > 0) normal = { x: -normal.x, y: -normal.y };
      }
      let rotation = side.angle;
      while (rotation > 90) rotation -= 180;
      while (rotation < -90) rotation += 180;
      const tangent = { x: -normal.y, y: normal.x };
      const label = side.kind === 'edge' ? null : side.label;
      specs.push({ id: 'side:' + index, kind: 'side', latex: label ? `${label} = ${sideLengthLatex(shape, side, index)}` : sideLengthLatex(shape, side, index), anchor: side.mid, candidates(size) {
        const list = [];
        for (const factor of [1, 1.3, 1.7, 2.2, 2.8, 3.5]) {
          for (const shift of [0, .22, -.22]) {
            const distance = size.height / 2 + 9 + (factor - 1) * 14;
            list.push({ x: side.mid.x + normal.x * distance + tangent.x * side.length * shift, y: side.mid.y + normal.y * distance + tangent.y * side.length * shift, rotation, distance: factor * 5 + Math.abs(shift) * 4, penalty: Math.abs(shift) * 3 });
          }
        }
        return list;
      } });
    });

    const occupiedBoxes = Array.isArray(options.occupied) ? options.occupied : [];
    const placedBoxes = [...occupiedBoxes];
    const labels = [];
    const reserved = options.reserved || [];
    for (const spec of specs) {
      let placement = choosePlacement(spec, placedBoxes, geometry.obstacles, view, fontSize, reserved);
      if (!placement || placedBoxes.some(box => boxesOverlap(placement.box, box, 2)) || reserved.some(area => boxesOverlap(placement.box, area, 2)) || placement.box.left < 4 || placement.box.top < 4 || placement.box.right > view.width - 4 || placement.box.bottom > view.height - 4) {
        placement = fallbackPlacement(spec, placedBoxes, geometry.obstacles, view, fontSize, spec.anchor, reserved);
      }
      if (!placement) continue;
      placedBoxes.push(placement.box);
      labels.push({
        id: spec.id, kind: spec.kind, latex: spec.latex,
        x: placement.x, y: placement.y, rotation: placement.rotation || 0,
        width: placement.size.width, height: placement.size.height,
        leader: placement.leader || leaderFor(placement.box, spec.anchor)
      });
    }
    return { labels, geometry, placedBoxes: placedBoxes.slice(occupiedBoxes.length) };
  }

  function rotateVector(vector, radians) {
    const cos = Math.cos(radians), sin = Math.sin(radians);
    return { x: vector.x * cos - vector.y * sin, y: vector.x * sin + vector.y * cos };
  }

  function sideLengthLatex(shape, side) {
    const length = `${niceNumber(side.modelLength)}\\,\\text{${shape.unit === 'units' ? 'units' : shape.unit}}`;
    return side.label ? `${side.label} = ${length}` : length;
  }

  /* Build one label registry for a whole scene. Every shape vertex keeps a
     stable own label; coincident vertices (and vertices on another shape's
     edge) collapse to one displayed cluster label. */
  function buildVertexLabelRegistry(points, options = {}) {
    const tolerance = Number.isFinite(Number(options.tolerance)) ? Math.max(0, Number(options.tolerance)) : 0;
    const ownLabels = { ...(options.ownLabels || {}) };
    let nextIndex = Number.isFinite(Number(options.nextIndex)) ? Number(options.nextIndex) : 0;
    for (const value of Object.values(ownLabels)) nextIndex = Math.max(nextIndex, Number(value) + 1);
    const list = (points || []).map((point, order) => ({ ...point, order }));
    const usedLabels = new Set();
    for (const point of list) {
      let value = ownLabels[point.key];
      if (value === undefined || usedLabels.has(value)) {
        while (usedLabels.has(nextIndex)) nextIndex++;
        value = nextIndex++; ownLabels[point.key] = value;
      }
      usedLabels.add(value);
    }

    const parent = list.map((_, index) => index);
    const find = index => { while (parent[index] !== index) { parent[index] = parent[parent[index]]; index = parent[index]; } return index; };
    const union = (a, b) => { const rootA = find(a), rootB = find(b); if (rootA !== rootB) parent[rootB] = rootA; };
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const limit = list[i].shapeId === list[j].shapeId ? Math.min(tolerance, 1e-6) : tolerance;
        if (Math.hypot(list[i].point.x - list[j].point.x, list[i].point.y - list[j].point.y) <= limit) union(i, j);
      }
    }
    const edges = options.edges || [];
    for (const point of list) {
      point.edgeContact = edges.some(edge => {
        if (edge.shapeId === point.shapeId) return false;
        const nearest = nearestPointOnSegment(point.point, edge.a, edge.b);
        if (Math.hypot(nearest.x - point.point.x, nearest.y - point.point.y) > tolerance) return false;
        const length = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y) || 1;
        return nearest.t * length > tolerance && (1 - nearest.t) * length > tolerance;
      });
    }
    const groups = new Map();
    list.forEach((point, index) => { const root = find(index); if (!groups.has(root)) groups.set(root, []); groups.get(root).push(point); });
    const clusters = [...groups.values()].map(members => {
      const ordered = [...members].sort((a, b) => a.order - b.order);
      const labelIndex = ownLabels[ordered[0].key];
      return {
        key: ordered[0].key,
        point: { x: ordered.reduce((sum, item) => sum + item.point.x, 0) / ordered.length, y: ordered.reduce((sum, item) => sum + item.point.y, 0) / ordered.length },
        memberKeys: ordered.map(item => item.key),
        labelIndex,
        latex: vertexLatex(labelIndex, options.sequence),
        plain: vertexPlain(labelIndex, options.sequence),
        tJunction: ordered.some(item => item.edgeContact),
        order: ordered[0].order
      };
    }).sort((a, b) => a.order - b.order);
    return { ownLabels, nextIndex, clusters };
  }

  /* Place standalone point labels (the shared vertex labels of a scene).
     Unlike polygon vertices there is no meaningful "next corner" direction,
     so candidates search the full circle and strongly prefer short offsets. */
  function layoutPointLabels(points, view, options = {}) {
    const fontSize = options.fontSize || 15;
    const reserved = options.reserved || [];
    const occupied = Array.isArray(options.occupied) ? options.occupied : [];
    const obstacles = options.obstacles || [];
    const placed = [...occupied];
    const labels = [];
    const leaderThreshold = Number.isFinite(Number(options.leaderThreshold)) ? Number(options.leaderThreshold) : 26;
    for (const item of points || []) {
      const anchor = project(item.point, view);
      const size = estimateSize(item.latex, fontSize);
      const minimum = Math.max(size.width, size.height) / 2 + 9;
      const candidates = [];
      for (const ring of [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12]) {
        const radius = minimum + ring * 12;
        const steps = 16;
        for (let step = 0; step < steps; step++) {
          const angle = step / steps * Math.PI * 2;
          candidates.push({ x: anchor.x + Math.cos(angle) * radius, y: anchor.y + Math.sin(angle) * radius, distance: radius, rotation: 0 });
        }
      }
      let best = null, bestScore = -Infinity;
      for (const candidate of candidates) {
        const box = rotatedBox(candidate.x, candidate.y, size.width, size.height, 0);
        let score = -candidate.distance * .7;
        if (box.left < 6 || box.top < 6 || box.right > view.width - 6 || box.bottom > view.height - 6) score -= 100000;
        for (const other of placed) score -= overlapArea(box, other) * 5000;
        for (const area of reserved) score -= overlapArea(box, area) * 5000;
        for (const [a, b] of obstacles) if (boxSegmentPenalty(box, a, b)) score -= 900;
        if (score > bestScore) { bestScore = score; best = { ...candidate, box }; }
      }
      if (!best || placed.some(box => boxesOverlap(best.box, box, 2)) || reserved.some(area => boxesOverlap(best.box, area, 2)) || best.box.left < 4 || best.box.top < 4 || best.box.right > view.width - 4 || best.box.bottom > view.height - 4) {
        let fallback = null;
        for (let radius = 12; radius < Math.hypot(view.width, view.height) && !fallback; radius += 10) {
          for (let step = 0; step < 24; step++) {
            const angle = step / 24 * Math.PI * 2;
            const x = anchor.x + Math.cos(angle) * radius, y = anchor.y + Math.sin(angle) * radius;
            const box = rotatedBox(x, y, size.width, size.height, 0);
            if (box.left < 4 || box.top < 4 || box.right > view.width - 4 || box.bottom > view.height - 4) continue;
            if (placed.some(other => boxesOverlap(box, other, 2))) continue;
            if (reserved.some(area => boxesOverlap(box, area, 2))) continue;
            if (obstacles.some(([a, b]) => boxSegmentPenalty(box, a, b))) continue;
            fallback = { x, y, box };
            break;
          }
        }
        if (fallback) best = fallback;
      }
      if (!best) continue;
      placed.push(best.box);
      const distance = Math.hypot(best.x - anchor.x, best.y - anchor.y);
      labels.push({
        id: 'vertex:' + item.key, key: item.key, kind: 'vertex', latex: item.latex,
        x: best.x, y: best.y, rotation: 0, width: size.width, height: size.height,
        anchor, leader: distance > leaderThreshold ? leaderFor(best.box, anchor) : null
      });
    }
    return { labels, placedBoxes: placed.slice(occupied.length) };
  }

  function measurementsLatex(shape) {
    const sides = shape.measurements.sides.map(item => ({ ...item, latex: `${item.label.replace(/_([a-z])/g, '_{$1}')} = ${item.value.replace(/\s/, '\\,')}` }));
    const angles = shape.measurements.angles.map(item => ({ ...item, latex: `${item.label.replace('∠', '\\angle ')} = ${item.value.replace('°', '^\\circ')}` }));
    const other = shape.measurements.other.map(item => ({ ...item, latex: `${item.label} = ${item.value.replace(/\s/, '\\,')}` }));
    return { sides, angles, other };
  }

  root.MathNotepadAutoDrawEngine = Object.freeze({
    CATEGORIES, SHAPES, SHAPE_BY_ID, FIELDS,
    buildShape, preview, parseLength, parseArea, parseAngle,
    convertLength, convertArea, areaUnitFor, lengthFactor,
    computeView, project, layoutLabels, layoutPointLabels, buildVertexLabelRegistry, measurementsLatex,
    vertexLatex, vertexPlain, DEFAULT_LABEL_SEQUENCE,
    angleLatex, anglePlain,
    niceNumber, polygonArea, interiorAngle, isSimplePolygon
  });
})(globalThis);
