/* Pure Statistics calculations for Catalyst.
   No DOM access: inputs are plain numbers/objects, outputs are plain data.
   Canvas drawing lives in drawStatisticsChart(), which only touches the
   canvas element passed in. */
(function (root) {
  'use strict';

  function isFiniteNumber(value) { return typeof value === 'number' && Number.isFinite(value); }

  /* Classes from start, stepping by interval while lower < end.
     The last class is clipped at end when the range does not divide
     evenly, so the requested range is never dropped. */
  function buildClasses(start, end, interval) {
    const s = Number(start), e = Number(end), h = Number(interval);
    if (![s, e, h].every(isFiniteNumber)) return { status: 'invalid', error: 'Enter a starting value, ending value, and class interval.' };
    if (h <= 0) return { status: 'invalid', error: 'Class interval must be greater than zero.' };
    if (e <= s) return { status: 'invalid', error: 'Ending value must be greater than the starting value.' };
    const classes = [];
    for (let lower = s; lower < e - 1e-12; lower += h) {
      const upper = Math.min(lower + h, e);
      classes.push({ lower, upper, label: `${formatNumber(lower)}–${formatNumber(upper)}`, freq: '' });
      if (classes.length > 1000) return { status: 'invalid', error: 'That would make too many classes. Use a larger class interval.' };
    }
    return { status: 'ok', classes, interval: h };
  }

  function formatNumber(value) {
    const rounded = Math.round(value * 10000) / 10000;
    return Object.is(rounded, -0) ? '0' : String(rounded);
  }

  function parseFrequency(raw) {
    const text = String(raw ?? '').trim();
    if (!text) return null;
    const value = Number(text);
    return Number.isInteger(value) && value >= 0 ? value : null;
  }

  function allFrequenciesValid(classes) {
    return Array.isArray(classes) && classes.length > 0 && classes.every(c => parseFrequency(c.freq) !== null);
  }

  /* Rows are {label, lower?, upper?, mid?/value, freq}. Returns new rows
     with selected computed columns attached (input rows unchanged). */
  function computeColumns(rows, columns = {}, interval) {
    const freqs = rows.map(row => parseFrequency(row.freq) ?? 0);
    const mids = rows.map(row => row.mid !== undefined ? row.mid : ((row.lower + row.upper) / 2));
    const middleIndex = rows.length ? Math.floor((rows.length - 1) / 2) : 0;
    const assumedMean = mids[middleIndex] ?? 0;
    const h = Number(interval) > 0 ? Number(interval) : (rows[0] && rows[0].lower !== undefined && rows[1] ? rows[1].lower - rows[0].lower : 1);
    let cumulative = 0;
    return rows.map((row, i) => {
      cumulative += freqs[i];
      const deviation = h ? (mids[i] - assumedMean) / h : 0;
      return {
        ...row,
        midpoint: columns.midpoint ? mids[i] : undefined,
        cumulativeFrequency: columns.cumulative ? cumulative : undefined,
        stepDeviation: columns.stepDeviation ? deviation : undefined,
        fd: columns.fd ? freqs[i] * deviation : undefined,
        freqMid: freqs[i] * mids[i],
        assumedMean
      };
    });
  }

  /* Summary of a grouped table: per-class computed columns plus the column
     totals and the assumed-mean estimate. Pure data in, pure data out. */
  function tableSummary(classes, interval) {
    const rows = (classes || []).map(cls => ({ ...cls, mid: (cls.lower + cls.upper) / 2 }));
    const computed = computeColumns(rows, { midpoint: true, stepDeviation: true, fd: true }, interval);
    const totalF = computed.reduce((sum, row) => sum + (parseFrequency(row.freq) ?? 0), 0);
    const totalFU = computed.reduce((sum, row) => sum + (Number.isFinite(Number(row.fd)) ? Number(row.fd) : 0), 0);
    const totalFX = computed.reduce((sum, row) => sum + (Number.isFinite(Number(row.freqMid)) ? Number(row.freqMid) : 0), 0);
    const assumedMean = computed.length ? computed[0].assumedMean : 0;
    const h = Number(interval);
    const mean = totalF && Number.isFinite(h) ? assumedMean + h * totalFU / totalF : null;
    return { rows: computed, assumedMean, totalF, totalFU, totalFX, mean };
  }

  /* Complete MathLive Latex for the in-note statistics table.
     Pure string building: no DOM and no global state. Blank numeric cells use
     \phantom{0} (and blank labels \phantom{M}) so MathLive never creates stray
     input boxes; only frequency cells may be \placeholder{}. */
  function buildTableLatex({ id, first, final, interval, assumedMean, classes, frequencies, computed } = {}) {
    const classList = Array.isArray(classes) ? classes : [];
    const freqs = Array.isArray(frequencies) ? frequencies : [];
    const rows = Array.isArray(computed) ? computed : [];
    const assumed = formatNumber(assumedMean);
    const h = formatNumber(interval);
    const label = value => String(value ?? '').replace(/\s*[–-]\s*/, '\\text{–}');
    const numeric = value => {
      const number = Number(value);
      return value === null || value === undefined || value === '' || !Number.isFinite(number)
        ? '\\phantom{0}' : formatNumber(number);
    };
    const lines = [];
    lines.push(`\\htmlId{${id}}{\\begin{array}{|c|c|c|c|c|c|}`);
    lines.push('\\hline');
    lines.push(`\\text{Class} & f_i & x_i & u_i=\\frac{x_i-${assumed}}{${h}} & f_i u_i & f_i x_i \\\\`);
    lines.push('\\hline');
    classList.forEach((cls, index) => {
      const frequency = parseFrequency(freqs[index]);
      const row = rows[index] || {};
      const valid = frequency !== null;
      const labelText = label(cls?.label);
      lines.push([
        labelText ? labelText : '\\phantom{M}',
        valid ? String(frequency) : '\\placeholder{}',
        valid ? numeric(row.midpoint) : '\\phantom{0}',
        valid ? numeric(row.stepDeviation) : '\\phantom{0}',
        valid ? numeric(row.fd) : '\\phantom{0}',
        valid ? numeric(row.freqMid) : '\\phantom{0}'
      ].join(' & ') + ' \\\\');
    });
    lines.push('\\hline');
    const hasFrequencies = classList.some((_cls, index) => parseFrequency(freqs[index]) !== null);
    const totalF = rows.reduce((sum, row) => sum + (parseFrequency(row?.freq) ?? 0), 0);
    const totalFU = rows.reduce((sum, row) => sum + (Number.isFinite(Number(row?.fd)) ? Number(row.fd) : 0), 0);
    const totalFX = rows.reduce((sum, row) => sum + (Number.isFinite(Number(row?.freqMid)) ? Number(row.freqMid) : 0), 0);
    lines.push(`\\text{Total} & ${hasFrequencies ? formatNumber(totalF) : '\\phantom{0}'} & \\phantom{0} & \\phantom{0} & ${hasFrequencies ? formatNumber(totalFU) : '\\phantom{0}'} & ${hasFrequencies ? formatNumber(totalFX) : '\\phantom{0}'} \\\\`);
    lines.push('\\hline');
    lines.push('\\end{array}}');
    return lines.join('\n');
  }

  /* Raw values -> sorted ungrouped frequency rows. */
  function ungroupedRows(values) {
    const counts = new Map();
    for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
    return [...counts.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([value, freq]) => ({ value, label: formatNumber(value), freq }));
  }

  /* Raw values -> grouped class rows using the given interval. */
  function groupedRows(values, interval) {
    if (!values.length) return { status: 'invalid', error: 'Organize some values first.' };
    const h = Number(interval);
    if (!isFiniteNumber(h) || h <= 0) return { status: 'invalid', error: 'Enter a class interval greater than zero.' };
    const min = Math.min(...values), max = Math.max(...values);
    const built = buildClasses(min, max, h);
    // Include the maximum: extend the last class to cover it if needed.
    let classes = built.status === 'ok' ? built.classes : null;
    if (!classes) return built;
    if (max === min) classes = [{ lower: min, upper: min + h, label: `${formatNumber(min)}–${formatNumber(min + h)}`, freq: 0 }];
    else if (classes[classes.length - 1].upper <= max) {
      const last = classes[classes.length - 1];
      if (last.upper === max) { /* value on the boundary belongs to the last class below */ }
      else classes.push({ lower: last.upper, upper: last.upper + h, label: `${formatNumber(last.upper)}–${formatNumber(last.upper + h)}`, freq: 0 });
    }
    for (const cls of classes) {
      cls.freq = values.filter(v => v >= cls.lower && (v < cls.upper || (cls === classes[classes.length - 1] && v <= cls.upper) || (v === cls.upper && cls.upper === max))).length;
    }
    // Ensure the maximum itself is counted even on an exact boundary.
    const total = classes.reduce((sum, c) => sum + c.freq, 0);
    if (total !== values.length) {
      const last = classes[classes.length - 1];
      last.freq += values.length - total;
    }
    return { status: 'ok', classes, interval: h };
  }

  function summarizeValues(values) {
    const clean = (values || []).filter(isFiniteNumber);
    if (!clean.length) return { count: 0, mean: null, median: null, modes: [], hasMode: false };
    const sorted = [...clean].sort((a, b) => a - b);
    const count = sorted.length;
    const mean = clean.reduce((a, b) => a + b, 0) / count;
    const median = count % 2 ? sorted[(count - 1) / 2] : (sorted[count / 2 - 1] + sorted[count / 2]) / 2;
    const frequencies = new Map();
    for (const v of clean) frequencies.set(v, (frequencies.get(v) || 0) + 1);
    const maxFreq = Math.max(...frequencies.values());
    const modes = [...frequencies.entries()].filter(([, f]) => f === maxFreq).map(([v]) => v).sort((a, b) => a - b);
    const hasMode = maxFreq > 1;
    return { count, mean, median, modes: hasMode ? modes : [], hasMode, allModeValues: modes };
  }

  /* Parse free-form data text: lines or commas. Returns valid numbers plus
     the offending tokens so the caller can explain without losing input. */
  function parseValuesText(text) {
    const tokens = String(text || '').split(/[\n,;]+/).map(t => t.trim()).filter(Boolean);
    const values = [], invalid = [];
    for (const token of tokens) {
      const value = Number(token);
      if (token !== '' && Number.isFinite(value)) values.push(value);
      else invalid.push(token);
    }
    return { values, invalid, tokens };
  }

  /* Chart-ready geometry for a table.
     table = { mode:'grouped'|'ungrouped', classes:[{label,lower,upper,value,freq}], interval }
     Returns {status, chartType, bars?, points?, slices?} in data coords. */
  function chartGeometry(chartType, table) {
    const rows = table?.classes || [];
    if (!rows.length) return { status: 'invalid', error: 'There is no table data to chart yet.' };
    const freqOf = row => parseFrequency(row.freq) ?? 0;
    if (table.mode === 'ungrouped' || rows[0].value !== undefined) {
      if (chartType === 'bar') {
        return { status: 'ok', chartType, bars: rows.map((row, i) => ({ label: row.label, value: freqOf(row), index: i })) };
      }
      if (chartType === 'pie') {
        const total = rows.reduce((sum, r) => sum + freqOf(r), 0);
        if (!total) return { status: 'invalid', error: 'Frequencies total zero, so there is nothing to show in a pie chart.' };
        return { status: 'ok', chartType, total, slices: rows.map(row => ({ label: row.label, value: freqOf(row) })) };
      }
      return { status: 'invalid', error: 'A histogram, ogive, polygon, or curve needs grouped classes. Choose grouped classes first.' };
    }
    // Grouped classes.
    const withMid = computeColumns(rows, { midpoint: true, cumulative: true }, table.interval);
    if (chartType === 'histogram') {
      return { status: 'ok', chartType, bars: withMid.map((row, i) => ({ label: row.label, x0: row.lower, x1: row.upper, value: freqOf(row), index: i })) };
    }
    if (chartType === 'polygon' || chartType === 'curve') {
      const h = Number(table.interval) > 0 ? Number(table.interval) : (withMid[1] ? withMid[1].lower - withMid[0].lower : 1);
      const points = [
        { x: withMid[0].midpoint - h, y: 0 },
        ...withMid.map(row => ({ x: row.midpoint, y: freqOf(row) })),
        { x: withMid[withMid.length - 1].midpoint + h, y: 0 }
      ];
      return { status: 'ok', chartType, points };
    }
    if (chartType === 'ogive') {
      let cumulative = 0;
      const points = [{ x: withMid[0].lower, y: 0 }];
      for (const row of withMid) { cumulative += freqOf(row); points.push({ x: row.upper, y: cumulative }); }
      return { status: 'ok', chartType, points };
    }
    if (chartType === 'bar') {
      return { status: 'ok', chartType, bars: withMid.map((row, i) => ({ label: row.label, value: freqOf(row), index: i })) };
    }
    return { status: 'invalid', error: 'That chart type does not fit grouped class data.' };
  }

  const PALETTE = ['#77c8ff', '#ff9877', '#bc9aff', '#91dfaa', '#ffd479', '#ff9ecf', '#7fe3d0', '#f7a072'];

  function drawStatisticsChart(canvas, geometry, options = {}) {
    if (!canvas || !geometry || geometry.status !== 'ok') return false;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const width = canvas.width, height = canvas.height;
    const colors = options.colors || {};
    const bg = colors.bg || '#070709', grid = colors.grid || '#38393e', axis = colors.axis || '#aeb0b6', label = colors.label || '#a7a8ad';
    ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
    const pad = 44;
    const series = geometry.chartType === 'pie' ? null : (options.seriesColor || PALETTE[0]);

    if (geometry.chartType === 'pie') {
      const total = geometry.total || geometry.slices.reduce((s, r) => s + r.value, 0);
      const cx = width / 2, cy = height / 2 - 10, radius = Math.min(width, height) * 0.34;
      let angle = -Math.PI / 2;
      geometry.slices.forEach((slice, i) => {
        const sweep = total ? slice.value / total * Math.PI * 2 : 0;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, angle, angle + sweep);
        ctx.closePath();
        ctx.fillStyle = PALETTE[i % PALETTE.length];
        ctx.fill();
        angle += sweep;
      });
      ctx.font = '14px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const legendCols = geometry.slices.length > 5 ? 2 : 1;
      const legendRows = Math.ceil(geometry.slices.length / legendCols);
      geometry.slices.forEach((slice, i) => {
        const pct = total ? Math.round(slice.value / total * 100) : 0;
        const col = Math.floor(i / legendRows), row = i % legendRows;
        const lx = pad + col * Math.max(180, (width - 2 * pad) / legendCols);
        const ly = height - pad - (legendRows - 1 - row) * 22;
        ctx.fillStyle = PALETTE[i % PALETTE.length];
        ctx.fillRect(lx, ly - 6, 12, 12);
        ctx.fillStyle = label;
        ctx.fillText(`${slice.label} — ${slice.value} (${pct}%)`, lx + 20, ly);
      });
      return true;
    }

    let xmin, xmax, ymax;
    if (geometry.bars) {
      xmax = geometry.bars.length;
      ymax = Math.max(...geometry.bars.map(b => b.value), 0);
    } else {
      xmin = Math.min(...geometry.points.map(p => p.x));
      xmax = Math.max(...geometry.points.map(p => p.x));
      ymax = Math.max(...geometry.points.map(p => p.y), 0);
    }
    if (geometry.chartType === 'histogram') {
      xmin = Math.min(...geometry.bars.map(b => b.x0));
      xmax = Math.max(...geometry.bars.map(b => b.x1));
    }
    // Nice axis: 1/2/5×10^k steps, top just above the largest value.
    const niceStep = span => {
      const raw = span / 5, power = Math.pow(10, Math.floor(Math.log10(raw || 1))), fraction = raw / power;
      return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
    };
    const yStep = niceStep(ymax || 1);
    ymax = Math.max(yStep, Math.ceil((ymax || 0) / yStep) * yStep);
    const yDecimals = Math.max(0, Math.min(6, -Math.floor(Math.log10(yStep))));
    const tickText = value => String(Number(value.toFixed(yDecimals)));
    const xPixel = x => pad + (x - xmin) / Math.max(1e-12, xmax - xmin) * (width - 2 * pad);
    const yPixel = y => height - pad - y / ymax * (height - 2 * pad);

    ctx.strokeStyle = grid; ctx.lineWidth = 1;
    for (let y = 0; y <= ymax + 1e-12; y += yStep) {
      const py = yPixel(y);
      ctx.beginPath(); ctx.moveTo(pad, py); ctx.lineTo(width - pad, py); ctx.stroke();
      ctx.fillStyle = label; ctx.font = '12px -apple-system, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(tickText(y), pad - 6, py);
    }
    ctx.strokeStyle = axis; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(pad, pad); ctx.lineTo(pad, height - pad); ctx.lineTo(width - pad, height - pad); ctx.stroke();

    ctx.font = '12px -apple-system, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = label;
    const drawAxisLabel = (text, cx) => {
      if (geometry.bars.length > 7) {
        ctx.save(); ctx.translate(cx, height - pad + 6); ctx.rotate(-Math.PI / 5);
        ctx.textAlign = 'right'; ctx.fillText(text, 0, 0); ctx.restore();
      } else ctx.fillText(text, cx, height - pad + 6);
    };
    if (geometry.bars && geometry.chartType !== 'histogram') {
      geometry.bars.forEach((bar, i) => drawAxisLabel(bar.label, xPixel(i + 0.5)));
    }

    if (geometry.bars) {
      geometry.bars.forEach((bar, i) => {
        const x0 = geometry.chartType === 'histogram' ? xPixel(bar.x0) : xPixel(i + 0.08);
        const x1 = geometry.chartType === 'histogram' ? xPixel(bar.x1) : xPixel(i + 0.92);
        const color = geometry.chartType === 'histogram' ? (options.seriesColor || PALETTE[0]) : (options.seriesColor || PALETTE[i % PALETTE.length]);
        ctx.fillStyle = color + 'cc';
        ctx.fillRect(x0, yPixel(bar.value), Math.max(1, x1 - x0), Math.max(0, height - pad - yPixel(bar.value)));
        ctx.strokeStyle = color;
        ctx.strokeRect(x0, yPixel(bar.value), Math.max(1, x1 - x0), Math.max(0, height - pad - yPixel(bar.value)));
        if (geometry.chartType === 'histogram') {
          ctx.fillStyle = label; ctx.font = '12px -apple-system, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
          drawAxisLabel(bar.label, (x0 + x1) / 2);
        }
      });
      return true;
    }

    ctx.strokeStyle = series; ctx.lineWidth = 3; ctx.beginPath();
    if (geometry.chartType === 'curve' && geometry.points.length > 2) {
      const pts = geometry.points;
      ctx.moveTo(xPixel(pts[0].x), yPixel(pts[0].y));
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
        const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
        ctx.bezierCurveTo(xPixel(c1x), yPixel(c1y), xPixel(c2x), yPixel(c2y), xPixel(p2.x), yPixel(p2.y));
      }
    } else {
      geometry.points.forEach((p, i) => { if (i === 0) ctx.moveTo(xPixel(p.x), yPixel(p.y)); else ctx.lineTo(xPixel(p.x), yPixel(p.y)); });
    }
    ctx.stroke();
    ctx.fillStyle = series;
    for (const p of geometry.points) { ctx.beginPath(); ctx.arc(xPixel(p.x), yPixel(p.y), 4, 0, Math.PI * 2); ctx.fill(); }
    return true;
  }

  root.MathNoteStatistics = Object.freeze({
    buildClasses, parseFrequency, allFrequenciesValid, computeColumns, tableSummary, buildTableLatex,
    ungroupedRows, groupedRows, summarizeValues, parseValuesText,
    chartGeometry, drawStatisticsChart, formatNumber
  });
})(globalThis);
