(() => {
  const init = () => {
    const note = document.querySelector('#equations');
    const queryField = document.querySelector('#ide-search-input');
    const button = document.querySelector('#ide-search');
    const adapter = window.MathNoteMathLiveAdapter;
    if (!note || !queryField || !button || !adapter) return;

    let matches = [];
    let matchRanges = [];
    let matchIndex = -1;
    let activeRange = null;
    const installTextHighlight = () => {
      if (!note.shadowRoot || note.shadowRoot.querySelector('[data-subset-search-highlight]')) return;
      const style = document.createElement('style');
      style.dataset.subsetSearchHighlight = '';
      style.textContent = `.ML__selection { background: color-mix(in srgb, var(--accent, #2878ff) 45%, transparent) !important; color: inherit !important; }
        .subset-find-highlight { background: color-mix(in srgb, var(--accent, #2878ff) 40%, transparent); border-radius: 2px; }`;
      note.shadowRoot.append(style);
    };

    // Compare MathLive's serialized LaTeX while ignoring TeX presentation
    // wrappers (braces, whitespace, and \left/\right).
    const canonical = latex => {
      const chars = [];
      const ignoredCommands = new Set(['left', 'right', 'displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle']);
      for (let i = 0; i < latex.length;) {
        const ch = latex[i];
        if (ch === '\\') {
          const command = latex.slice(i + 1).match(/^[A-Za-z]+/)?.[0];
          if (command) {
            if (ignoredCommands.has(command)) { i += command.length + 1; continue; }
            // TeX command names (\\sin, \\theta, etc.) compare with the same
            // letters typed into the MathLive search field.
            i++;
            continue;
          }
          i++;
          continue;
        }
        if (/\s|[{}]/.test(ch)) { i++; continue; }
        const alias = ch === '×' ? '*' : ch === '÷' ? '/' : ch;
        chars.push(alias.toLowerCase());
        i++;
      }
      return chars.join('');
    };

    const setResult = message => {
      queryField.dataset.searchResult = message;
      queryField.title = message;
      queryField.setAttribute('aria-label', `Search math in this subset: ${message}`);
    };

    const clearHighlight = () => {
      if (activeRange) {
        const position = Number.isFinite(note.position) ? note.position : activeRange.start;
        try { note.selection = { ranges: [[position, position]] }; } catch (_) {}
      }
      activeRange = null;
      matches = []; matchRanges = []; matchIndex = -1;
      try { clearInjectedHighlights(); } catch (_) {}
    };

    // MathLive cannot hold disjoint selection ranges, so paint every find with
    // lightweight spans inside its rendered output instead.
    const clearInjectedHighlights = () => {
      const root = note.shadowRoot;
      if (!root) return;
      root.querySelectorAll('[data-subset-find-highlight]').forEach(span => {
        const parent = span.parentNode;
        if (!parent) return;
        while (span.firstChild) parent.insertBefore(span.firstChild, span);
        parent.removeChild(span);
        parent.normalize();
      });
    };
    const injectHighlights = needleText => {
      const root = note.shadowRoot;
      if (!root || !needleText) return;
      clearInjectedHighlights();
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          if (node.parentElement?.closest('[data-subset-find-highlight], .ML__caret, .ML__selection, style, script')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      const needle = needleText.toLowerCase();
      for (const node of nodes) {
        const text = node.nodeValue;
        const haystack = text.toLowerCase();
        let index = haystack.indexOf(needle);
        if (index < 0) continue;
        const fragment = document.createDocumentFragment();
        let last = 0;
        while (index >= 0) {
          if (index > last) fragment.append(text.slice(last, index));
          const span = document.createElement('span');
          span.setAttribute('data-subset-find-highlight', '');
          span.className = 'subset-find-highlight';
          span.textContent = text.slice(index, index + needleText.length);
          fragment.append(span);
          last = index + needleText.length;
          index = haystack.indexOf(needle, last);
        }
        if (last < text.length) fragment.append(text.slice(last));
        node.parentNode?.replaceChild(fragment, node);
      }
    };

    const getRawSource = () => {
      const value = String(note.value || '');
      const wrapped = value.startsWith('\\displaylines{');
      return wrapped ? value.slice('\\displaylines{'.length, value.endsWith('}') ? -1 : undefined) : value;
    };

    const canonicalPrefixLength = p => {
      let serialized = String(note.getValue(0, p, 'latex') || '');
      serialized = adapter.unwrapDisplayLines(serialized);
      serialized = adapter.flattenCommandText(serialized).text;
      return canonical(serialized).length;
    };

    // Build the prefix-length table once per search instead of rescanning the
    // field for every match.
    const buildPrefixIndex = () => {
      const last = Number(note.lastOffset) || 0;
      const lengths = new Array(last + 1);
      for (let p = 0; p <= last; p++) lengths[p] = canonicalPrefixLength(p);
      return lengths;
    };
    const mapSourceRangeToModel = (lengths, matchStart, matchEnd) => {
      const last = lengths.length - 1;
      let start = 0;
      let end = last;
      for (let p = 0; p <= last; p++) {
        const length = lengths[p];
        if (length <= matchStart) start = p;
        if (length >= matchEnd) { end = p; break; }
      }
      return { start, end: Math.max(start + 1, end) };
    };

    const scrollToMatch = () => {
      const range = matchRanges[matchIndex];
      if (!range) return;
      try {
        const bounds = note.getElementInfo?.(range.start)?.bounds;
        if (!bounds || !Number.isFinite(bounds.top)) return;
        let scroller = note.parentElement;
        while (scroller && scroller !== document.body) {
          const style = getComputedStyle(scroller);
          if (/(auto|scroll)/.test(style.overflowY) && scroller.scrollHeight > scroller.clientHeight + 4) break;
          scroller = scroller.parentElement;
        }
        const isViewport = !scroller || scroller === document.body;
        const rect = isViewport
          ? { top: 0, height: window.innerHeight }
          : scroller.getBoundingClientRect();
        const delta = bounds.top - rect.top - rect.height * 0.35;
        if (Math.abs(delta) > 24) {
          if (isViewport) window.scrollBy({ top: delta, behavior: 'smooth' });
          else scroller.scrollBy({ top: delta, behavior: 'smooth' });
        }
      } catch (_) {}
    };

    const search = ({ direction = 0 } = {}) => {
      const queryLatex = String(queryField.value || '').trim();
      if (!queryLatex) { clearHighlight(); queryField.removeAttribute('data-search-result'); return; }

      const queryFlat = adapter.flattenCommandText(queryLatex);
      const needle = canonical(queryFlat.text);
      if (!needle) { setResult('Enter math to search'); clearHighlight(); return; }

      const source = getRawSource();
      const sourceFlat = adapter.flattenCommandText(source);
      const haystack = canonical(sourceFlat.text);
      // Collect every match in this subset so all of them can be highlighted
      // at once while the arrow keys only scroll between them.
      matches = [];
      let at = 0;
      while ((at = haystack.indexOf(needle, at)) >= 0) { matches.push(at); at += needle.length; }
      if (!matches.length) {
        clearHighlight();
        setResult('No match in this subset');
        return;
      }
      if (direction === 0 || matchRanges.length !== matches.length) {
        const lengths = buildPrefixIndex();
        matchRanges = matches.map(start => mapSourceRangeToModel(lengths, start, start + needle.length));
        matchIndex = 0;
      }
      matchIndex = direction === 0
        ? 0
        : (matchIndex + direction + matches.length) % matches.length;
      activeRange = matchRanges[matchIndex];
      setResult(`Match ${matchIndex + 1} of ${matches.length}`);

      try {
        installTextHighlight();
        const queryText = String(queryFlat.text || '').trim();
        const canInject = /^[A-Za-z0-9+\-*/^=()., \[\]|]+$/.test(queryText) && queryText.length > 0;
        const active = matchRanges[matchIndex];
        note.position = active.start;
        if (canInject) {
          // Keep the caret collapsed so our own spans are the only highlight.
          requestAnimationFrame(() => {
            if (queryField.hidden || document.activeElement !== queryField) return;
            injectHighlights(queryText);
            scrollToMatch();
            window.setTimeout(() => {
              if (queryField.hidden || document.activeElement !== queryField) return;
              injectHighlights(queryText);
            }, 80);
          });
        } else {
          note.selection = { ranges: [[active.start, active.end]] };
        }
      } catch (_) { /* Keep Find usable even if MathLive rejects a selection. */ }
      scrollToMatch();
    };

    button.addEventListener('click', () => {
      queryField.hidden = !queryField.hidden;
      if (queryField.hidden) {
        queryField.value = '';
        clearHighlight();
        queryField.removeAttribute('data-search-result');
      } else {
        queryField.focus();
      }
    });
    queryField.addEventListener('input', () => search());
    queryField.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === 'ArrowDown') { event.preventDefault(); search({ direction: 1 }); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); search({ direction: -1 }); }
      else if (event.key === 'Escape') {
        queryField.hidden = true;
        queryField.value = '';
        clearHighlight();
        queryField.removeAttribute('data-search-result');
        note.focus();
      }
    });
    // The highlight lives only while the search bar has focus.
    queryField.addEventListener('blur', () => { clearHighlight(); queryField.removeAttribute('data-search-result'); });
    document.addEventListener('pointerdown', event => {
      if (queryField.hidden || event.target === queryField || queryField.contains(event.target)) return;
      clearHighlight();
    });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
