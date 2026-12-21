import React from 'react';
import { createRoot } from 'react-dom/client';
import { Button, Switch, Glass } from 'glisse';
import 'glisse/styles.css';

function ConnectedSwitch({ input }) {
  const [checked, setChecked] = React.useState(input.checked);
  const [disabled, setDisabled] = React.useState(input.disabled);
  React.useEffect(() => {
    const sync = () => { setChecked(input.checked); setDisabled(input.disabled); };
    input.addEventListener('change', sync);
    input.addEventListener('glisse-sync', sync);
    const observer = new MutationObserver(sync);
    observer.observe(input, { attributes: true, attributeFilter: ['checked', 'disabled'] });
    return () => { input.removeEventListener('change', sync); input.removeEventListener('glisse-sync', sync); observer.disconnect(); };
  }, [input]);

  return <Switch
    aria-label={input.closest('label')?.querySelector('strong')?.textContent || input.id}
    checked={checked}
    disabled={disabled}
    onClick={event => event.stopPropagation()}
    onCheckedChange={value => {
      if (input.disabled) return;
      setChecked(value);
      input.checked = value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }}
  />;
}

for (const input of document.querySelectorAll('.settings-check input[type="checkbox"]')) {
  const host = document.createElement('span');
  host.className = 'glisse-switch-host';
  input.after(host);
  input.classList.add('glisse-enhanced-input');
  createRoot(host).render(<ConnectedSwitch input={input} />);
}

function readButtonSnapshot(element) {
  const extraClasses = [...element.classList]
    .filter(name => !['ui-button', 'glisse-enhanced-button', 'glisse-enhanced-summary', 'primary-button', 'danger-button'].includes(name))
    .join(' ');
  return {
    disabled: Boolean(element.disabled),
    hidden: Boolean(element.hidden),
    ariaPressed: element.getAttribute('aria-pressed'),
    ariaExpanded: element.getAttribute('aria-expanded'),
    ariaLabel: element.getAttribute('aria-label') || element.textContent.trim(),
    title: element.title || element.getAttribute('aria-label') || element.textContent.trim(),
    html: element.innerHTML,
    extraClasses,
    variant: element.classList.contains('primary-button') ? 'filled' : 'glass',
    destructive: element.classList.contains('danger-button')
  };
}

function ConnectedButton({ original, isSummary = false }) {
  const [snap, setSnap] = React.useState(() => readButtonSnapshot(original));
  React.useEffect(() => {
    const sync = () => setSnap(readButtonSnapshot(original));
    const observer = new MutationObserver(sync);
    observer.observe(original, {
      attributes: true,
      attributeFilter: ['disabled', 'hidden', 'class', 'aria-pressed', 'aria-expanded', 'aria-label', 'title'],
      childList: true,
      subtree: true,
      characterData: true
    });
    return () => observer.disconnect();
  }, [original]);

  const className = ['glisse-rendered-button', snap.extraClasses].filter(Boolean).join(' ');
  const extraProps = {};
  if (snap.ariaPressed !== null) extraProps['aria-pressed'] = snap.ariaPressed;
  if (snap.ariaExpanded !== null) extraProps['aria-expanded'] = snap.ariaExpanded;
  if (original.id) extraProps['data-glisse-for'] = original.id;

  return <Button
    type="button"
    variant={isSummary ? 'glass' : snap.variant}
    destructive={isSummary ? false : snap.destructive}
    size="md"
    className={className}
    aria-label={snap.ariaLabel}
    title={snap.title}
    hidden={snap.hidden}
    disabled={isSummary ? false : snap.disabled}
    {...extraProps}
    onClick={event => { event.stopPropagation(); original.click(); }}
  ><span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: snap.html }} /></Button>;
}

for (const original of document.querySelectorAll('button.ui-button:not(.draw-tool):not(.draw-color-swatch)')) {
  if (original.closest('.glisse-switch-host')) continue;
  const host = document.createElement('span');
  host.className = 'glisse-button-host';
  original.before(host);
  original.classList.add('glisse-enhanced-button');
  createRoot(host).render(<ConnectedButton original={original} />);
}

// Keep <summary> elements native inside <details> (#sidebar-toggle-details,
// #home-kind-filter) so closed <details> never hide their trigger. They are
// styled directly as frosted glass buttons in CSS.

// Add Glisse's documented Glass surface to existing menu/panel DOM rather than
// replacing the app's controls or event handlers. The glass is a decorative
// layer; all original controls remain the interactive elements.
const glassSurfaceSelector = [
  '#sidebar', '#topbar',
  '#autosolve-menu', '.popover-menu-content', '.home-filter-options', '.note-move-choices',
  '#draw-options-panel', '#draw-tool-panel', '.draw-canvas-options',
  '#graph-input-panel', '.graph-floating-actions', '.graph-toolbar',
  '#folder-form', '#rename-note-form', '#trash-panel', '#settings-form', '.graph-type-picker',
  '#auto-draw-form', '#auto-draw-preview-panel',
  '.settings-submenu', '.settings-danger-zone', '.draw-section', '.graph-section'
].join(',');

function enhanceGlassSurface(surface) {
  if (!(surface instanceof HTMLElement) || surface.dataset.glisseGlassReady === 'true') return;
  surface.dataset.glisseGlassReady = 'true';
  surface.classList.add('glisse-menu-surface');
  const host = document.createElement('span');
  host.className = 'glisse-menu-glass-host';
  host.setAttribute('aria-hidden', 'true');
  surface.prepend(host);
  createRoot(host).render(<Glass variant="regular" className="glisse-menu-glass" />);
}

function scanGlassSurfaces(root = document) {
  if (root instanceof Element && root.matches(glassSurfaceSelector)) enhanceGlassSurface(root);
  root.querySelectorAll?.(glassSurfaceSelector).forEach(enhanceGlassSurface);
}

scanGlassSurfaces();
const glassObserver = new MutationObserver(records => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof Element) scanGlassSurfaces(node);
    }
  }
});
glassObserver.observe(document.body, { childList: true, subtree: true });
