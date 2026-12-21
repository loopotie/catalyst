/* Pure geometry helpers shared by the manual diagram editor. */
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

  root.MathNotepadDrawingGeometry = Object.freeze({ pointAt, snapAngle, segmentIntersection, nearestPointOnSegment });
})(globalThis);
