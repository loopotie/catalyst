/* Pure number-line geometry + canvas drawing for Catalyst.
   No DOM queries: settings in, canvas drawing on the element passed in. */
(function (root) {
  'use strict';

  function isFiniteNumber(value) { return typeof value === 'number' && Number.isFinite(value); }

  function normalizeNumber(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  /* Settings: { mode:'basic'|'inequality', lower, upper, extendLeft,
     extendRight, endpoint:'open'|'closed', direction:'right'|'left',
     boundary, tickInterval:'auto'|number } */
  function normalizeSettings(input = {}) {
    const lower = normalizeNumber(input.lower, -5);
    const upper = normalizeNumber(input.upper, 5);
    const boundary = normalizeNumber(input.boundary, 0);
    let interval = null;
    if (input.interval && isFiniteNumber(Number(input.interval.lower)) && isFiniteNumber(Number(input.interval.upper)) && Number(input.interval.upper) > Number(input.interval.lower)) {
      interval = {
        lower: Number(input.interval.lower),
        upper: Number(input.interval.upper),
        endpointLow: input.interval.endpointLow === 'open' ? 'open' : 'closed',
        endpointHigh: input.interval.endpointHigh === 'open' ? 'open' : 'closed'
      };
    }
    return {
      mode: input.mode === 'inequality' ? 'inequality' : 'basic',
      lower: Math.min(lower, upper),
      upper: Math.max(lower, upper),
      extendLeft: Boolean(input.extendLeft),
      extendRight: Boolean(input.extendRight),
      endpoint: input.endpoint === 'open' ? 'open' : 'closed',
      direction: input.direction === 'left' ? 'left' : 'right',
      boundary,
      interval,
      tickInterval: input.tickInterval === 'auto' || input.tickInterval === undefined ? 'auto' : normalizeNumber(input.tickInterval, 'auto') || 'auto'
    };
  }

  const RELATION_TOKENS = [
    ['\\geq', '>='], ['\\leq', '<='], ['\\ge', '>='], ['\\le', '<='],
    ['>=', '>='], ['<=', '<='], ['≥', '>='], ['≤', '<='], ['>', '>'], ['<', '<']
  ];

  function parseNumberToken(text) {
    const t = String(text || '').trim();
    const frac = t.match(/^(-?)\\d?[tf]?rac\{(-?\d+(?:\.\d+)?)\}\{(\d+(?:\.\d+)?)\}$/) || t.match(/^(-?)\\frac\{(-?\d+(?:\.\d+)?)\}\{(\d+(?:\.\d+)?)\}$/);
    if (frac) { const d = Number(frac[3]); return d ? Number(frac[1] ? '-' : '') * (Number(frac[2]) / d) : null; }
    if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
    if (/^-?\\pi$/.test(t)) return t.startsWith('-') ? -Math.PI : Math.PI;
    return null;
  }

  /* Parse a typed inequality such as x > 10, x ≥ 10, 10 < x, or −2 < x ≤ 5.
     Returns a ray or a bounded interval with endpoint inclusion. */
  function parseInequality(raw) {
    const cleaned = String(raw || '').replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').replace(/\s+/g, '');
    if (!cleaned) return { status: 'invalid', error: 'Enter an inequality such as x > 10 or −2 < x ≤ 5.' };
    const relations = [];
    let rest = cleaned;
    const splitOnce = text => {
      let best = null;
      for (const [token, op] of RELATION_TOKENS) {
        const idx = text.indexOf(token);
        if (idx !== -1 && (!best || idx < best.index)) best = { index: idx, token, op };
      }
      return best;
    };
    let guard = 0;
    while (guard++ < 4) {
      const hit = splitOnce(rest);
      if (!hit) break;
      relations.push({ ...hit, left: rest.slice(0, hit.index) });
      rest = rest.slice(hit.index + hit.token.length);
      if (!rest) break;
    }
    if (!relations.length || relations.length > 2) return { status: 'invalid', error: 'Expected an inequality such as x > 10 or −2 < x ≤ 5.' };
    const sides = [...relations.map(r => r.left), rest];
    if (sides.some(s => !s)) return { status: 'invalid', error: 'Complete both sides of the inequality.' };
    const varIndex = sides.findIndex(s => /^[A-Za-z]$/.test(s));
    if (varIndex === -1) return { status: 'invalid', error: 'Put a single variable such as x on one side, for example x > 10.' };
    const variable = sides[varIndex];
    const numbers = sides.map((side, i) => i === varIndex ? null : parseNumberToken(side));
    if (numbers.some((n, i) => i !== varIndex && n === null)) {
      return { status: 'invalid', error: 'Inequalities here compare the variable with numbers, for example x > 10 or −2 < x ≤ 5.' };
    }
    const strict = op => op === '>' || op === '<';
    if (relations.length === 1) {
      const op = relations[0].op;
      const endpoint = strict(op) ? 'open' : 'closed';
      if (varIndex === 0) {
        // x > 10 (right, open) · x ≤ 3 (left, closed)
        return { status: 'ok', kind: 'ray', variable, boundary: numbers[1], direction: (op === '>' || op === '>=') ? 'right' : 'left', endpoint };
      }
      // 10 < x  (right, open) · 3 ≥ x (left, closed)
      return { status: 'ok', kind: 'ray', variable, boundary: numbers[0], direction: (op === '<' || op === '<=') ? 'right' : 'left', endpoint };
    }
    // Compound: A op1 x op2 B
    if (varIndex !== 1) return { status: 'invalid', error: 'A compound inequality has the variable in the middle, such as −2 < x ≤ 5.' };
    const [op1, op2] = relations.map(r => r.op);
    const forward = (op1 === '<' || op1 === '<=') && (op2 === '<' || op2 === '<=');
    const reverse = (op1 === '>' || op1 === '>=') && (op2 === '>' || op2 === '>=');
    if (!forward && !reverse) return { status: 'invalid', error: 'Both signs in a compound inequality must point the same way, such as −2 < x ≤ 5.' };
    const lowNumber = forward ? numbers[0] : numbers[2];
    const highNumber = forward ? numbers[2] : numbers[0];
    if (highNumber <= lowNumber) return { status: 'invalid', error: 'The upper bound must be greater than the lower bound.' };
    return {
      status: 'ok', kind: 'bounded', variable,
      lowerBound: lowNumber, upperBound: highNumber,
      endpointLow: strict(forward ? op1 : op2) ? 'open' : 'closed',
      endpointHigh: strict(forward ? op2 : op1) ? 'open' : 'closed'
    };
  }

  function inequalityLatex(settings) {
    const s = normalizeSettings(settings || {});
    const fmt = v => formatTick(v, tickStep(s));
    if (s.interval) {
      const lowOp = s.interval.endpointLow === 'open' ? '<' : '\\le';
      const highOp = s.interval.endpointHigh === 'open' ? '<' : '\\le';
      return `${fmt(s.interval.lower)}${lowOp}x${highOp}${fmt(s.interval.upper)}`;
    }
    const op = s.direction === 'right'
      ? (s.endpoint === 'closed' ? '\\ge' : '>')
      : (s.endpoint === 'closed' ? '\\le' : '<');
    return `x${op}${fmt(s.boundary)}`;
  }

  function validateSettings(input = {}) {
    const s = normalizeSettings(input);
    if (!isFiniteNumber(s.lower) || !isFiniteNumber(s.upper)) return { status: 'invalid', error: 'Enter numeric lower and upper limits.' };
    if (s.upper <= s.lower) return { status: 'invalid', error: 'Upper limit must be greater than the lower limit.' };
    if (s.tickInterval !== 'auto' && !(s.tickInterval > 0)) return { status: 'invalid', error: 'Tick interval must be greater than zero.' };
    return { status: 'ok', settings: s };
  }

  function niceStep(span, count = 8) {
    const raw = span / Math.max(1, count);
    const power = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const fraction = raw / power;
    return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
  }

  function tickStep(settings) {
    if (settings.tickInterval !== 'auto') return settings.tickInterval;
    return niceStep(Math.max(0.0001, settings.upper - settings.lower), 8);
  }

  /* Display window [min,max] for a canvas of the given pixel width.
     Infinite ends extend the window beyond the finite bound by 18% of
     the span so ticks stay visible next to the arrow. */
  function displayRange(settings, pixelWidth = 640) {
    const s = normalizeSettings(settings);
    const span = Math.max(0.0001, s.upper - s.lower);
    const padSpan = span * 0.14;
    let min = s.lower - padSpan, max = s.upper + padSpan;
    if (s.extendLeft) min = s.lower - span * 0.38;
    if (s.extendRight) max = s.upper + span * 0.38;
    if (s.mode === 'inequality') {
      min = Math.min(min, s.boundary - span * 0.08);
      max = Math.max(max, s.boundary + span * 0.08);
      if (s.interval) {
        min = Math.min(min, s.interval.lower - span * 0.08);
        max = Math.max(max, s.interval.upper + span * 0.08);
      }
    }
    return { min, max, step: tickStep(s) };
  }

  function ticksInRange(settings, range) {
    const { min, max, step } = range;
    const ticks = [];
    const start = Math.ceil(min / step) * step;
    for (let v = start; v <= max + 1e-9; v += step) ticks.push(Number(v.toFixed(10)));
    return ticks;
  }

  function snapToStep(value, step) {
    if (!step || step <= 0) return value;
    return Number((Math.round(value / step) * step).toFixed(10));
  }

  function formatTick(value, step) {
    const decimals = Math.max(0, Math.min(6, -Math.floor(Math.log10(step || 1))));
    const rounded = Number(value.toFixed(decimals));
    return Object.is(rounded, -0) ? '0' : String(rounded);
  }

  function relationLabel(settings) {
    const s = normalizeSettings(settings);
    const b = formatTick(s.boundary, tickStep(s));
    if (s.mode !== 'inequality') return '';
    if (s.interval) {
      const lowOp = s.interval.endpointLow === 'open' ? '<' : '≤';
      const highOp = s.interval.endpointHigh === 'open' ? '<' : '≤';
      return `${formatTick(s.interval.lower, tickStep(s))} ${lowOp} x ${highOp} ${formatTick(s.interval.upper, tickStep(s))}`;
    }
    if (s.direction === 'right') return s.endpoint === 'closed' ? `x ≥ ${b}` : `x > ${b}`;
    return s.endpoint === 'closed' ? `x ≤ ${b}` : `x < ${b}`;
  }

  function drawNumberLine(canvas, input, options = {}) {
    if (!canvas) return null;
    const settings = normalizeSettings(input || {});
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const width = canvas.width, height = canvas.height;
    const colors = options.colors || {};
    const axis = colors.axis || '#d7d9de', label = colors.label || '#a7a8ad', accent = options.seriesColor || '#77c8ff';
    const range = displayRange(settings, width);
    const padX = 26, padBottom = 30;
    const midY = Math.round(height * 0.52);
    const xPixel = x => padX + (x - range.min) / Math.max(1e-12, range.max - range.min) * (width - 2 * padX);

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = colors.bg || '#070709';
    ctx.fillRect(0, 0, width, height);

    const lineLeft = xPixel(range.min), lineRight = xPixel(range.max);
    // Shaded ray/segment for inequalities (drawn first, under the axis).
    if (settings.mode === 'inequality') {
      ctx.fillStyle = accent + '38';
      if (settings.interval) {
        const x0 = xPixel(settings.interval.lower), x1 = xPixel(settings.interval.upper);
        ctx.fillRect(x0, midY - 14, Math.max(0, x1 - x0), 28);
      } else {
        const boundaryX = xPixel(settings.boundary);
        if (settings.direction === 'right') ctx.fillRect(boundaryX, midY - 14, Math.max(0, lineRight - boundaryX), 28);
        else ctx.fillRect(lineLeft, midY - 14, Math.max(0, boundaryX - lineLeft), 28);
      }
    }

    // Axis with arrowheads at infinite ends.
    ctx.strokeStyle = axis; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(lineLeft, midY); ctx.lineTo(lineRight, midY); ctx.stroke();
    const arrow = (x, y, dirx, diry) => {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - dirx * 12 - diry * 6, y - diry * 12 + dirx * 6);
      ctx.moveTo(x, y);
      ctx.lineTo(x - dirx * 12 + diry * 6, y - diry * 12 - dirx * 6);
      ctx.stroke();
    };
    if (settings.extendLeft) arrow(lineLeft + 2, midY, -1, 0);
    if (settings.extendRight) arrow(lineRight - 2, midY, 1, 0);

    // Ticks + labels.
    ctx.font = '12px -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const tick of ticksInRange(settings, range)) {
      const x = xPixel(tick);
      ctx.strokeStyle = axis; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, midY - 8); ctx.lineTo(x, midY + 8); ctx.stroke();
      ctx.fillStyle = label;
      ctx.fillText(formatTick(tick, range.step), x, midY + 14);
    }

    // Endpoints.
    const endpoint = (x, closed) => {
      ctx.beginPath(); ctx.arc(x, midY, 6, 0, Math.PI * 2);
      if (closed) { ctx.fillStyle = axis; ctx.fill(); }
      else { ctx.strokeStyle = axis; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fillStyle = colors.bg || '#070709'; ctx.fill(); ctx.stroke(); }
    };
    if (settings.mode === 'inequality' && settings.interval) {
      endpoint(xPixel(settings.interval.lower), settings.interval.endpointLow === 'closed');
      endpoint(xPixel(settings.interval.upper), settings.interval.endpointHigh === 'closed');
    } else if (settings.mode === 'inequality') {
      const bx = xPixel(settings.boundary);
      endpoint(bx, settings.endpoint === 'closed');
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(bx, midY, 2.5, 0, Math.PI * 2); ctx.fill();
    } else {
      if (!settings.extendLeft) endpoint(xPixel(settings.lower), true);
      if (!settings.extendRight) endpoint(xPixel(settings.upper), true);
    }

    if (settings.mode === 'inequality') {
      ctx.fillStyle = label; ctx.font = '13px -apple-system, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText(relationLabel(settings), 12, midY - 18);
    }
    return { range, settings };
  }

  root.MathNoteNumberLine = Object.freeze({
    normalizeSettings, validateSettings, tickStep, displayRange, ticksInRange,
    snapToStep, formatTick, relationLabel, drawNumberLine, niceStep,
    parseInequality, inequalityLatex
  });
})(globalThis);
