/* Gutter numbers follow the rendered MathLive row boxes. */
(() => {
  'use strict';

  function init() {
    const field = document.querySelector('#equations');
    const gutter = document.querySelector('#note-line-numbers');
    if (!field || !gutter) return;

    let timer = 0;
    let frame = 0;
    let lastCenters = [];
    let lastKey = '';

    function countNoteRows(value) {
      let source = String(value || '');
      const prefix = '\\displaylines{';
      if (source.startsWith(prefix) && source.endsWith('}')) source = source.slice(prefix.length, -1);
      let rows = 1, braces = 0, environments = 0;
      for (let i = 0; i < source.length; i++) {
        if (source[i] === '\\') {
          const environment = source.slice(i).match(/^\\(begin|end)\s*\{([^{}]+)\}/);
          if (environment) {
            environments += environment[1] === 'begin' ? 1 : -1;
            environments = Math.max(0, environments);
            i += environment[0].length - 1;
          } else if (source[i + 1] === '\\') {
            if (braces === 0 && environments === 0) rows++;
            i++;
          }
          continue;
        }
        if (source[i] === '{') braces++;
        else if (source[i] === '}') braces = Math.max(0, braces - 1);
      }
      return rows;
    }

    function getRenderedRowCenters(gutterTop, rowCount) {
      const root = field.shadowRoot;
      if (!root) return [];
      // Read rows from MathLive's line-bearing tables, not from nested
      // fraction/root vertical lists. Measure the rendered math content inside
      // each row so a tall fraction moves only its own number.
      const selectors = '.ML__mtable.ML__multiline_environment, .ML__mtable.ML__align_environment, .ML__mtable.ML__gather_environment, .ML__mtable.ML__eqnarray_environment';
      const candidates = [...root.querySelectorAll(selectors)].map(table => {
        const columns = [...table.children].filter(child => [...child.classList].some(name => name.startsWith('col-align-')));
        for (const column of columns) {
          const list = [...column.querySelectorAll('.ML__vlist')]
            .filter(item => item.children.length === rowCount)
            .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
          if (!list) continue;
          const centers = [...list.children].map(row => {
            const content = row.lastElementChild || row;
            const rect = content.getBoundingClientRect();
            return rect.height > 0 ? rect.top + rect.height / 2 - gutterTop : null;
          });
          if (centers.every(Number.isFinite)) return { centers, width: list.getBoundingClientRect().width };
        }
        return null;
      }).filter(Boolean).sort((a, b) => b.width - a.width);
      return candidates[0]?.centers || [];
    }

    function update() {
      frame = 0;
      if (!field.isConnected || document.body.classList.contains('home-active')) return;

      const fieldRect = field.getBoundingClientRect();
      const gutterRect = gutter.getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--editor-line-height')) || 52;
      const rowCount = countNoteRows(field.value);
      const measured = getRenderedRowCenters(gutterRect.top, rowCount);
      const centers = measured.length === rowCount
        ? measured
        : Array.from({ length: rowCount }, (_, index) => fieldRect.top - gutterRect.top + lineHeight * (index + 0.5));
      // Every statistics-table row gets a sequential T reference (T1, T2, …)
      // so it can be cited without colliding with note line numbers.
      const entries = centers.map((center, index) => ({ center, text: String(index + 1), cls: 'note-line-number' }));
      let tableLine = 0;
      for (const card of document.querySelectorAll('.statstable-card')) {
        for (const row of card.querySelectorAll('.stats-table tbody tr:not(.stats-total-row)')) {
          const rect = row.getBoundingClientRect();
          if (!rect.height) continue;
          tableLine += 1;
          entries.push({ center: rect.top + rect.height / 2 - gutterRect.top, text: `T${tableLine}`, cls: 'note-table-ref' });
        }
      }
      entries.sort((a, b) => a.center - b.center);
      const layoutKey = [fieldRect.width, fieldRect.height, fieldRect.top, entries.map(entry => `${entry.text}:${entry.center.toFixed(2)}`).join(',')].join('|');
      if (layoutKey === lastKey && gutter.childElementCount === entries.length) return;
      lastKey = layoutKey;

      gutter.replaceChildren(...entries.map(entry => {
        const label = document.createElement('span');
        label.className = entry.cls;
        label.textContent = entry.text;
        label.style.top = `${entry.center}px`;
        if (entry.cls === 'note-table-ref') {
          label.title = `Table reference ${entry.text}`;
          label.dataset.reference = entry.text;
        }
        return label;
      }));
      lastCenters = centers;
    }

    function schedule(delay = 110) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        if (frame) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(update);
      }, delay);
    }

    field.addEventListener('render', () => schedule());
    field.addEventListener('input', () => schedule());
    field.addEventListener('change', () => schedule(0));
    window.addEventListener('resize', () => schedule(0));
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(() => schedule());
      for (const element of [field, document.querySelector('#note-title'), document.querySelector('#note-widgets'), document.querySelector('#question-blocks'), document.querySelector('#anchored-graphs')]) {
        if (element) observer.observe(element);
      }
    }
    schedule(0);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
