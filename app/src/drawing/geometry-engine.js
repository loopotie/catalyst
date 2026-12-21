/* Pure geometry engine for the manual drawing editor.
   No DOM, no global draft state: every function takes plain objects/points
   and returns plain data. Coordinates are logical canvas coordinates
   (SVG user units); callers convert to measurement units via unitPx. */
(function (root) {
  'use strict';

  function pointAt(start, length, radians) {
    return { x: start.x + Math.cos(radians) * length, y: start.y + Math.sin(radians) * length };
  }

  function snapAngle(radians, snapDegrees, toleranceRadians) {
    let best = radians, difference = toleranceRadians;
    for (const degrees of snapDegrees) {
      for (const candidateDegrees of [degrees, degrees + 180, degrees - 180]) {
        const candidate = candidateDegrees * Math.PI / 180;
        const delta = Math.atan2(Math.sin(radians - candidate), Math.cos(radians - candidate));
        if (Math.abs(delta) < difference) { best = radians - delta; difference = Math.abs(delta); }
      }
    }
    return { radians: best, snapped: difference < toleranceRadians };
  }

  function segmentIntersection(a, b, c, d) {
    const ab = { x: b.x - a.x, y: b.y - a.y }, cd = { x: d.x - c.x, y: d.y - c.y };
    const determinant = ab.x * cd.y - ab.y * cd.x;
    if (Math.abs(determinant) < 1e-9) return null;
    const ac = { x: c.x - a.x, y: c.y - a.y };
    const t = (ac.x * cd.y - ac.y * cd.x) / determinant;
    const u = (ac.x * ab.y - ac.y * ab.x) / determinant;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return { x: a.x + t * ab.x, y: a.y + t * ab.y };
  }

  function nearestPointOnSegment(point, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared)) : 0;
    return { x: a.x + t * dx, y: a.y + t * dy, t };
  }

  function distanceToSegment(point, a, b) {
    const nearest = nearestPointOnSegment(point, a, b);
    return Math.hypot(nearest.x - point.x, nearest.y - point.y);
  }

  /* Local (unrotated, centre-relative) vertices for a saved drawing object.
     Mirrors the persisted kinds: circle/ellipse/cylinder have no vertex list. */
  function verticesForObject(object) {
    const w = Math.max(1, object.w || 1), h = Math.max(1, object.h || 1);
    if (object.kind === 'circle' || object.kind === 'ellipse' || object.kind === 'cylinder') return [];
    if (object.kind === 'line') return [{ x: -w / 2, y: 0 }, { x: w / 2, y: 0 }];
    if (object.kind === 'square' || object.kind === 'rectangle') return [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
    if (object.kind === 'triangle' || object.kind === 'isosceles') return [{ x: 0, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
    if (object.kind === 'equilateral') return [{ x: 0, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
    if (object.kind === 'right-triangle') return [{ x: -w / 2, y: -h / 2 }, { x: -w / 2, y: h / 2 }, { x: w / 2, y: h / 2 }];
    if (object.kind === 'rhombus') return [{ x: -w / 2, y: -h / 2 }, { x: w / 6, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 6, y: h / 2 }];
    if (object.kind === 'parallelogram') return [{ x: -w * .3, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w * .3, y: h / 2 }, { x: -w / 2, y: h / 2 }];
    if (object.kind === 'custom') return (object.customPoints || []).map(p => ({ x: p.x, y: p.y }));
    return [];
  }

  function worldPoint(object, point) {
    const angle = (object.rotation || 0) * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    return { x: object.cx + point.x * cos - point.y * sin, y: object.cy + point.x * sin + point.y * cos };
  }

  function localPoint(object, point) {
    const angle = -(object.rotation || 0) * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const dx = point.x - object.cx, dy = point.y - object.cy;
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  }

  function verticesWorld(object) {
    return verticesForObject(object).map(p => worldPoint(object, p));
  }

  /* Point where the ray centre->point meets the (possibly rotated) ellipse. */
  function ellipseBoundaryPoint(object, point) {
    const local = localPoint(object, point);
    const rx = Math.max(1, (object.w || 1) / 2), ry = Math.max(1, (object.h || 1) / 2);
    const scale2 = (local.x * local.x) / (rx * rx) + (local.y * local.y) / (ry * ry);
    if (!scale2) return { x: object.cx + rx, y: object.cy };
    const scale = 1 / Math.sqrt(scale2);
    return worldPoint(object, { x: local.x * scale, y: local.y * scale });
  }

  function edgeLengths(points) {
    if (!Array.isArray(points) || points.length < 2) return [];
    const lengths = [];
    const count = points.length === 2 ? 1 : points.length;
    for (let i = 0; i < count; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      lengths.push(Math.hypot(b.x - a.x, b.y - a.y));
    }
    return lengths;
  }

  function angleAtPoints(points, index) {
    if (!Array.isArray(points) || points.length < 3) return NaN;
    const p = points[index], a = points[(index + points.length - 1) % points.length], b = points[(index + 1) % points.length];
    if (!p || !a || !b) return NaN;
    const ux = a.x - p.x, uy = a.y - p.y, vx = b.x - p.x, vy = b.y - p.y;
    const den = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    return den ? Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / den))) * 180 / Math.PI : NaN;
  }

  function polygonArea(points) {
    if (!Array.isArray(points) || points.length < 3) return 0;
    let sum = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i], n = points[(i + 1) % points.length];
      sum += p.x * n.y - n.x * p.y;
    }
    return Math.abs(sum) / 2;
  }

  function regularPolygonPoints(sides, radius) {
    const n = Math.max(3, Math.round(Number(sides) || 5));
    return Array.from({ length: n }, (_, i) => {
      const angle = -Math.PI / 2 + i * 2 * Math.PI / n;
      return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
    });
  }

  /* Group vertices from many objects that occupy the same world point.
     Greedy by distance to each group's first point (same rule the editor
     has always used for canonical labels). Returns groups in first-seen
     order; items keep input order so labelling stays deterministic. */
  function groupVertices(objects, tolerance) {
    const groups = [];
    for (const object of objects || []) {
      verticesForObject(object).forEach((local, index) => {
        const point = worldPoint(object, local);
        let group = groups.find(item => Math.hypot(item.x - point.x, item.y - point.y) <= tolerance);
        if (!group) { group = { x: point.x, y: point.y, items: [] }; groups.push(group); }
        group.items.push({ object, index, point });
      });
    }
    return groups;
  }

  /* Endpoints (from a precomputed [{objectId,index,point}] list) coincident
     with `point`, excluding one object/endpoint. Used to propagate a shared
     vertex move to every attached segment. */
  function coincidentEndpoints(endpoints, point, tolerance, excludeObjectId) {
    const peers = [];
    for (const endpoint of endpoints || []) {
      if (endpoint.objectId === excludeObjectId) continue;
      if (Math.hypot(endpoint.point.x - point.x, endpoint.point.y - point.y) <= tolerance) peers.push(endpoint);
    }
    return peers;
  }

  root.MathNotepadGeometryEngine = Object.freeze({
    pointAt, snapAngle, segmentIntersection, nearestPointOnSegment, distanceToSegment,
    verticesForObject, worldPoint, localPoint, verticesWorld, ellipseBoundaryPoint,
    edgeLengths, angleAtPoints, polygonArea, regularPolygonPoints,
    groupVertices, coincidentEndpoints
  });
})(globalThis);
