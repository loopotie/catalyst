const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const project = path.resolve(__dirname, '..');
const runtime = { console };
runtime.globalThis = runtime;
vm.createContext(runtime);
vm.runInContext(fs.readFileSync(path.join(project, 'app/src/statistics/statistics-engine.js'), 'utf8'), runtime);
const stats = runtime.MathNoteStatistics;
const eq = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

test('buildClasses covers uneven ranges without dropping the tail', () => {
  const built = stats.buildClasses(0, 25, 10);
  assert.equal(built.status, 'ok');
  eq(built.classes.map(c => [c.lower, c.upper]), [[0, 10], [10, 20], [20, 25]]);
  eq(built.classes.map(c => c.label), ['0–10', '10–20', '20–25']);

  const even = stats.buildClasses(0, 30, 10);
  eq(even.classes.map(c => c.upper), [10, 20, 30]);
  assert.equal(stats.buildClasses(10, 10, 5).status, 'invalid');
  assert.equal(stats.buildClasses(0, 10, 0).status, 'invalid');
});

test('frequency completeness: zero valid, empty/invalid incomplete', () => {
  assert.equal(stats.allFrequenciesValid([{ freq: '0' }, { freq: '3' }]), true);
  assert.equal(stats.allFrequenciesValid([{ freq: '' }, { freq: '3' }]), false);
  assert.equal(stats.allFrequenciesValid([{ freq: 'x' }]), false);
  assert.equal(stats.parseFrequency('2.5'), null);
  assert.equal(stats.parseFrequency('-1'), null);
  assert.equal(stats.parseFrequency(' 4 '), 4);
});

test('computed columns: midpoint, cumulative, step deviation, fd', () => {
  const classes = stats.buildClasses(0, 30, 10).classes.map((c, i) => ({ ...c, freq: [2, 3, 5][i] }));
  const rows = stats.computeColumns(classes, { midpoint: true, cumulative: true, stepDeviation: true, fd: true }, 10);
  eq(rows.map(r => r.midpoint), [5, 15, 25]);
  eq(rows.map(r => r.cumulativeFrequency), [2, 5, 10]);
  // Assumed mean = middle class midpoint (15), h = 10 -> d = -1, 0, 1
  eq(rows.map(r => Math.round(r.stepDeviation * 100) / 100), [-1, 0, 1]);
  eq(rows.map(r => r.fd), [-2, 0, 5]);
});

test('ungrouped and grouped row building from raw values', () => {
  const values = [3, 1, 3, 2, 3, 1];
  eq(stats.ungroupedRows(values).map(r => [r.value, r.freq]), [[1, 2], [2, 1], [3, 3]]);

  const grouped = stats.groupedRows([1, 2, 9, 15, 25, 25], 10);
  assert.equal(grouped.status, 'ok');
  eq(grouped.classes.map(c => c.freq), [3, 1, 2]);
  assert.equal(grouped.classes.reduce((s, c) => s + c.freq, 0), 6);
});

test('parseValuesText keeps invalid tokens visible', () => {
  const parsed = stats.parseValuesText('1, 2\n3\nabc, 4.5\n');
  eq(parsed.values, [1, 2, 3, 4.5]);
  eq(parsed.invalid, ['abc']);
});

test('summarizeValues: mean, median, mode edge cases', () => {
  const s = stats.summarizeValues([2, 4, 4, 6]);
  assert.equal(s.count, 4);
  assert.equal(s.mean, 4);
  assert.equal(s.median, 4);
  eq(s.modes, [4]);

  const bimodal = stats.summarizeValues([1, 1, 2, 2]);
  eq(bimodal.modes, [1, 2]);

  const noMode = stats.summarizeValues([1, 2, 3]);
  assert.equal(noMode.hasMode, false);
  eq(noMode.modes, []);

  const empty = stats.summarizeValues([]);
  assert.equal(empty.mean, null);
});

test('chart geometry gates chart types by data shape', () => {
  const grouped = { mode: 'grouped', interval: 10, classes: stats.buildClasses(0, 30, 10).classes.map((c, i) => ({ ...c, freq: [2, 3, 5][i] })) };
  const hist = stats.chartGeometry('histogram', grouped);
  assert.equal(hist.status, 'ok');
  eq(hist.bars.map(b => [b.x0, b.x1, b.value]), [[0, 10, 2], [10, 20, 3], [20, 30, 5]]);

  const ogive = stats.chartGeometry('ogive', grouped);
  eq(ogive.points, [{ x: 0, y: 0 }, { x: 10, y: 2 }, { x: 20, y: 5 }, { x: 30, y: 10 }]);

  const polygon = stats.chartGeometry('polygon', grouped);
  eq(polygon.points.map(p => p.y), [0, 2, 3, 5, 0]);

  const ungrouped = { mode: 'ungrouped', classes: stats.ungroupedRows([1, 1, 2]) };
  assert.equal(stats.chartGeometry('histogram', ungrouped).status, 'invalid');
  assert.equal(stats.chartGeometry('bar', ungrouped).status, 'ok');
  const pie = stats.chartGeometry('pie', ungrouped);
  assert.equal(pie.total, 3);
  eq(pie.slices.map(s => s.value), [2, 1]);
});

test('tableSummary: computed columns, column totals and assumed-mean estimate', () => {
  const classes = stats.buildClasses(0, 30, 10).classes.map((c, i) => ({ ...c, freq: [2, 3, 5][i] }));
  const summary = stats.tableSummary(classes, 10);
  eq(summary.rows.map(r => r.midpoint), [5, 15, 25]);
  eq(summary.rows.map(r => r.stepDeviation), [-1, 0, 1]);
  eq(summary.rows.map(r => r.fd), [-2, 0, 5]);
  eq(summary.rows.map(r => r.freqMid), [10, 45, 125]);
  assert.equal(summary.assumedMean, 15);
  assert.equal(summary.totalF, 10);
  assert.equal(summary.totalFU, 3);
  assert.equal(summary.totalFX, 180);
  assert.equal(summary.mean, 18);
  const empty = stats.tableSummary(classes.map(c => ({ ...c, freq: '' })), 10);
  assert.equal(empty.totalF, 0);
  assert.equal(empty.mean, null);
});

test('buildTableLatex produces a well-formed array with no empty cells', () => {
  const classes = stats.buildClasses(10, 20, 5).classes;
  const summary = stats.tableSummary(classes.map((c, i) => ({ ...c, freq: [3, 5][i] })), 5);
  const latex = stats.buildTableLatex({
    id: 'catalyst-stats-1-f10-l20-h5', first: 10, final: 20, interval: 5,
    assumedMean: summary.assumedMean, classes, frequencies: [3, 5], computed: summary.rows
  });
  assert.doesNotMatch(latex, /\\hline[A-Za-z]/);
  const body = latex.match(/\\begin\{array\}\{[^{}]*\}([\s\S]*?)\\end\{array\}/)[1];
  const rows = body.split(/\\\\/).map(part => part.replace(/\\hline/g, '').trim()).filter(Boolean);
  assert.equal(rows.length, 4); // header + two classes + total
  for (const row of rows) {
    assert.equal(row.split('&').length - 1, 5, row);
    for (const cell of row.split('&')) assert.notEqual(cell.trim(), '', row);
  }
  const classRows = rows.filter(row => !/\\text\{Class\}|\\text\{Total\}/.test(row));
  assert.equal(classRows.length, 2);
  for (const row of classRows) assert.equal((row.match(/\\placeholder\{\}/g) || []).length, 0);
  assert.match(rows[0], /u_i=\\frac\{x_i-12\.5\}\{5\}/);
  assert.match(classRows[0], /^10\\text\{–\}15/);
  assert.match(rows[3], /\\text\{Total\} & 8 & \\phantom\{0\} & \\phantom\{0\} & 5 & 125/);

  // With no frequencies, only the frequency column may hold input boxes.
  const emptySummary = stats.tableSummary(classes, 5);
  const emptyLatex = stats.buildTableLatex({
    id: 'catalyst-stats-2-f10-l20-h5', first: 10, final: 20, interval: 5,
    assumedMean: emptySummary.assumedMean, classes, frequencies: [], computed: emptySummary.rows
  });
  const emptyBody = emptyLatex.match(/\\begin\{array\}\{[^{}]*\}([\s\S]*?)\\end\{array\}/)[1];
  const emptyRows = emptyBody.split(/\\\\/).map(part => part.replace(/\\hline/g, '').trim()).filter(Boolean);
  const emptyClassRows = emptyRows.filter(row => !/\\text\{Class\}|\\text\{Total\}/.test(row));
  assert.equal(emptyClassRows.length, classes.length);
  for (const row of emptyClassRows) assert.equal((row.match(/\\placeholder\{\}/g) || []).length, 1);
  assert.equal((emptyBody.match(/\\placeholder\{\}/g) || []).length, classes.length);
  assert.match(emptyBody, /\\phantom\{0\}/);
});
