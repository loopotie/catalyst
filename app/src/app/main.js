(() => {
      const field = document.querySelector('#equations');
      const legacyStorageDbName='math-notepad-storage-v1';
      const durableStorageDbName='math-notepad-durable-v1';
      let durableDbPromise=null;
      let durableWriteQueue=Promise.resolve();
      function openDurableStorageDb(){
        if(!('indexedDB' in window))return Promise.reject(new Error('IndexedDB unavailable'));
        if(durableDbPromise)return durableDbPromise;
        durableDbPromise=new Promise((resolve,reject)=>{
          let request;
          try{request=indexedDB.open(durableStorageDbName,1);}catch(error){reject(error);return;}
          request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('documents'))request.result.createObjectStore('documents');};
          request.onsuccess=()=>resolve(request.result);
          request.onerror=()=>reject(request.error||new Error('Could not open durable note storage'));
          request.onblocked=()=>reject(new Error('Durable note storage is blocked'));
        });
        return durableDbPromise;
      }
      async function readDurableStorage(key){
        const db=await openDurableStorageDb();
        return new Promise((resolve,reject)=>{const request=db.transaction('documents','readonly').objectStore('documents').get(key);request.onsuccess=()=>resolve(request.result||null);request.onerror=()=>reject(request.error||new Error('Could not read saved note data'));});
      }
      function writeDurableStorage(key,data){
        const snapshot=JSON.parse(JSON.stringify(data));
        const write=async()=>{const db=await openDurableStorageDb();return new Promise((resolve,reject)=>{const transaction=db.transaction('documents','readwrite');transaction.objectStore('documents').put({savedAt:Date.now(),data:snapshot},key);transaction.oncomplete=()=>resolve(true);transaction.onerror=()=>reject(transaction.error||new Error('Could not save note data'));transaction.onabort=()=>reject(transaction.error||new Error('Note save was aborted'));});};
        durableWriteQueue=durableWriteQueue.then(write,write);
        return durableWriteQueue;
      }
      function removeDurableStorage(...keys){
        durableWriteQueue=durableWriteQueue.then(async()=>{const db=await openDurableStorageDb();return new Promise((resolve,reject)=>{const transaction=db.transaction('documents','readwrite'),store=transaction.objectStore('documents');keys.forEach(key=>store.delete(key));transaction.oncomplete=()=>resolve(true);transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});});
        return durableWriteQueue;
      }
      function clearDurableStorage(){
        durableWriteQueue=durableWriteQueue.then(async()=>{const db=await openDurableStorageDb();return new Promise((resolve,reject)=>{const transaction=db.transaction('documents','readwrite');transaction.objectStore('documents').clear();transaction.oncomplete=()=>resolve(true);transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});});
        return durableWriteQueue;
      }
      function readLegacyStorageBackups(){
        if(!('indexedDB' in window))return Promise.resolve(null);
        return new Promise(resolve=>{
          let finished=false,db=null;
          const finish=value=>{if(finished)return;finished=true;clearTimeout(timer);try{db?.close();}catch(_){}resolve(value);};
          const timer=setTimeout(()=>finish(null),1500);
          let request;
          try{request=indexedDB.open(legacyStorageDbName,1);}catch(_){finish(null);return;}
          request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('collections'))request.result.createObjectStore('collections');};
          request.onerror=()=>finish(null);
          request.onblocked=()=>finish(null);
          request.onsuccess=()=>{
            db=request.result;
            try{
              const transaction=db.transaction('collections','readonly'),store=transaction.objectStore('collections');
              const notesRequest=store.get('notes'),currentRequest=store.get('current');
              let notes=null,current=null;
              notesRequest.onsuccess=()=>{notes=notesRequest.result||null;};
              currentRequest.onsuccess=()=>{current=currentRequest.result||null;};
              transaction.oncomplete=()=>finish({notes,current});
              transaction.onerror=()=>finish(null);
              transaction.onabort=()=>finish(null);
            }catch(_){finish(null);}
          };
        });
      }
      function clearLegacyStorageBackups(){
        if(!('indexedDB' in window))return;
        try{const request=indexedDB.open(legacyStorageDbName,1);request.onsuccess=()=>{const db=request.result;try{const transaction=db.transaction('collections','readwrite');transaction.objectStore('collections').clear();transaction.oncomplete=()=>db.close();transaction.onerror=()=>db.close();}catch(_){db.close();}};}catch(_){}
      }
      function removeLegacyStorageBackups(...keys){
        if(!('indexedDB' in window))return;
        try{const request=indexedDB.open(legacyStorageDbName,1);request.onsuccess=()=>{const db=request.result;try{const transaction=db.transaction('collections','readwrite'),store=transaction.objectStore('collections');keys.forEach(key=>store.delete(key));transaction.oncomplete=()=>db.close();transaction.onerror=()=>db.close();}catch(_){db.close();}};}catch(_){}
      }
      window.mathNotepadHome=()=>{
        try{saveDraft();}catch(_){}
        const screen=document.querySelector('#home-screen');if(screen)screen.hidden=false;
        document.body.classList.remove('sidebar-collapsed','sidebar-compact','sidebar-open','utilities-open');
        document.body.classList.add('home-active');
        try{renderHomeDocuments();syncSidebarButton();syncUtilitiesButton();}catch(_){}
      };
      // Home controls bind to their buttons directly. The note card is rebuilt
      // whenever the library renders, so its handler is attached in
      // renderHomeDocuments() below.
      const sidebarToggleDetails=document.querySelector('#sidebar-toggle-details');
      const sidebarToggle=document.querySelector('#sidebar-toggle');
      sidebarToggle?.addEventListener('click',event=>{
        event.preventDefault();
        event.stopPropagation();
        const expand=!sidebarToggleDetails.open;
        if(expand){
          document.body.classList.remove('sidebar-collapsed','sidebar-compact');
          if(window.matchMedia('(max-width: 760px)').matches)document.body.classList.add('sidebar-open');
        }else{
          document.body.classList.add('sidebar-compact');
          document.body.classList.remove('sidebar-collapsed','sidebar-open');
        }
        sidebarToggleDetails.open=expand;
        const expanded=window.matchMedia('(max-width: 760px)').matches
          ?document.body.classList.contains('sidebar-open')
          :!document.body.classList.contains('sidebar-compact');
        sidebarToggle.setAttribute('aria-label',expanded?'Collapse sidebar':'Expand sidebar');
        sidebarToggle.title=expanded?'Collapse sidebar':'Expand sidebar';
        sidebarToggle.textContent=expanded?'‹':'›';
      });
      const lucidePaths={crosshair:'<circle cx="12" cy="12" r="8"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',minus:'<path d="M5 12h14"/>',rectangle:'<rect x="4" y="6" width="16" height="12" rx="1"/>',eraser:'<path d="m7 21 10-10a4 4 0 0 0-5.7-5.7L3.3 13.3a4 4 0 0 0 0 5.7L7 22h13"/><path d="M22 22H7"/>',shapes:'<rect x="3" y="3" width="12" height="12" rx="2"/><circle cx="17" cy="17" r="4"/>',undo:'<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',redo:'<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 15-6.7L21 13"/>',chevronLeft:'<path d="m15 18-6-6 6-6"/>',chevronRight:'<path d="m9 18 6-6-6-6"/>',sparkles:'<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-2-5.8L4 11l6-2.2L12 3Z"/><path d="m19 14 1.2 3.2L23 18l-2.8.8L19 22l-.8-3.2L15 18l3.2-.8L19 14Z"/>',plus:'<path d="M12 5v14M5 12h14"/>',triangle:'<path d="m12 4 9 16H3L12 4Z"/>',chart:'<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-5 5"/>',file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',settings:'<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z"/><circle cx="12" cy="12" r="3"/>'};
      lucidePaths.house='<path d="m3 10 9-7 9 7"/><path d="M5 9v12h14V9M9 21v-7h6v7"/>';
      lucidePaths.statistics='<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>';
      lucidePaths.terminal='<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>';
      function lucideIcon(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','18');svg.setAttribute('height','18');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');svg.classList.add('lucide-icon');svg.innerHTML=lucidePaths[name]||'';return svg;}
      document.querySelectorAll('.draw-tool[data-icon]').forEach(button=>button.prepend(lucideIcon(button.dataset.icon)));
      document.querySelectorAll('[data-lucide]').forEach(slot=>{const icon=lucideIcon(slot.dataset.lucide);slot.replaceWith(icon);});
      for(const [id,name] of [['undo-note','undo'],['redo-note','redo'],['undo-drawing','undo'],['redo-drawing','redo']]){const button=document.getElementById(id);if(button){button.textContent='';button.append(lucideIcon(name));button.title=id.startsWith('undo')?'Undo':'Redo';}}
      for(const [id,name] of [['graph-expression-undo','undo'],['graph-expression-redo','redo']]){const button=document.getElementById(id);if(button){button.textContent='';button.append(lucideIcon(name));}}
      const titleInput = document.querySelector('#note-title');
      const saveStatus = document.querySelector('#save-status');
      const folderTree = document.querySelector('#folder-tree');
      const unfiledList = document.querySelector('#unfiled-list');
      const librarySearch = document.querySelector('#library-search');
      const folderDialog = document.querySelector('#folder-dialog');
      const folderForm = document.querySelector('#folder-form');
      const folderNameInput = document.querySelector('#folder-name');
      const folderDialogTitle = document.querySelector('#folder-dialog-title');
      const settingsDialog = document.querySelector('#settings-dialog');
      const settingsForm = document.querySelector('#settings-form');
      const trashDialog = document.querySelector('#trash-dialog');
      const trashItems = document.querySelector('#trash-items');
      const questionBlocks = document.querySelector('#question-blocks');
      const noteWidgets = document.querySelector('#note-widgets');
      const sidebarDrawingWidgets = document.querySelector('#utility-drawings');
      const sidebarGraphWidgets = document.querySelector('#utility-graphs');
      const homeScreen = document.querySelector('#home-screen');
      const page = document.querySelector('#page');
      const drawDialog = document.querySelector('#draw-dialog');
      const drawCanvasPanel=document.querySelector('#draw-canvas-panel');
      const drawWorkspace = document.querySelector('#draw-workspace');
      const drawDivider = document.querySelector('#draw-divider');
      const drawToolPanel=document.querySelector('#draw-tool-panel');
      const drawOptionsPanel=document.createElement('aside');drawOptionsPanel.id='draw-options-panel';drawOptionsPanel.setAttribute('aria-label','Selected tool options');
      const drawOptionsTitle=document.createElement('h3');drawOptionsTitle.className='draw-popover-title';drawOptionsPanel.append(drawOptionsTitle);
      for(const section of [...drawToolPanel.querySelectorAll('.draw-tool-section')]){
        const heading=section.querySelector('h3')?.textContent.trim()||'Tool';
        const optionSection=document.createElement('section');optionSection.className='draw-tool-section';optionSection.dataset.optionSection=heading.toLowerCase();
        const title=section.querySelector('h3');if(title)optionSection.append(title);
        for(const child of [...section.children]){if(child===title)continue;if(child.matches('.draw-tool-grid,.draw-field-row,.draw-tool-toggle,.draw-status-chip,.draw-color-palette,.draw-tool-row,.draw-section,#drawing-measure-readout')){if(child.matches('.draw-tool-grid')){for(const button of [...child.querySelectorAll('.draw-tool')])drawToolPanel.append(button);}else{if(child.matches('.draw-field-row'))child.querySelectorAll('.draw-tool').forEach(button=>drawToolPanel.append(button));optionSection.append(child);}}else if(child.matches('.draw-tool'))drawToolPanel.append(child);else optionSection.append(child);}
        if(optionSection.children.length>1)drawOptionsPanel.append(optionSection);
        section.remove();
      }
      drawToolPanel.after(drawOptionsPanel);
      const snappingOptions=drawToolPanel.querySelector('.draw-section');if(snappingOptions){snappingOptions.dataset.optionSection='snapping';drawOptionsPanel.append(snappingOptions);}
      const manualShapePicker=document.createElement('div');manualShapePicker.className='manual-shape-picker';manualShapePicker.hidden=true;manualShapePicker.setAttribute('aria-label','Choose a shape');
      for(const [kind,label] of [['line','Line'],['rectangle','Rectangle'],['square','Square'],['circle','Circle'],['ellipse','Ellipse'],['triangle','Triangle'],['isosceles','Isosceles triangle'],['equilateral','Equilateral triangle'],['right-triangle','Right triangle'],['parallelogram','Parallelogram'],['rhombus','Rhombus'],['regular-polygon','Regular polygon']]){const item=document.createElement('button');item.type='button';item.className='ui-button';item.dataset.shapeKind=kind;item.textContent=label;manualShapePicker.append(item);}
      const polygonSidesRow=document.createElement('label');polygonSidesRow.className='manual-polygon-sides';polygonSidesRow.innerHTML='Polygon sides <input id="manual-polygon-sides" type="number" min="5" max="10" step="1" value="5">';manualShapePicker.append(polygonSidesRow);
      drawOptionsPanel.append(manualShapePicker);drawOptionsPanel.hidden=true;
      const stylePalette=drawOptionsPanel.querySelector('.draw-color-palette');if(stylePalette){stylePalette.dataset.optionStyle='true';const mode=document.createElement('div');mode.className='draw-color-mode';for(const [value,label] of [['stroke','Stroke'],['fill','Fill']]){const button=document.createElement('button');button.type='button';button.className='ui-button';button.dataset.colorMode=value;button.textContent=label;button.setAttribute('aria-pressed',String(value==='stroke'));mode.append(button);}stylePalette.before(mode);}
      drawToolPanel.querySelectorAll('.draw-tool:not(.draw-external-tool)').forEach(button=>button.addEventListener('click',()=>{
        const tool=button.dataset.drawOptions||button.dataset.newShape||button.dataset.editorTool||'select';
        const open=drawOptionsPanel.hidden||drawOptionsPanel.dataset.activeTool!==tool;
        drawOptionsPanel.hidden=!open;drawOptionsPanel.dataset.activeTool=tool;
        const rect=button.getBoundingClientRect(),workspaceRect=drawWorkspace.getBoundingClientRect();drawOptionsPanel.style.top=Math.max(8,Math.min(workspaceRect.height-drawOptionsPanel.offsetHeight-8,rect.top-workspaceRect.top))+'px';
        const names={line:'Lines',length:'Line length',corner:'Corner label',angle:'Angles',text:'Text box',fill:'Stroke and fill', 'ink-eraser':'Erase ink','shape-eraser':'Erase object',select:'Selection',pan:'Pan','shape-picker':'Insert Shape',settings:'Canvas Settings'};
        drawOptionsTitle.textContent=names[tool]||'Tool options';
        const visible=tool==='angle'||tool==='line'?['lines and angles']:tool==='settings'?['canvas settings','snapping']:tool==='corner'?['define']:tool==='fill'?['style']:[];
        manualShapePicker.hidden=tool!=='shape-picker';
        if(tool==='shape-picker'){drawOptionsPanel.hidden=false;drawOptionsPanel.dataset.activeTool='shape-picker';}
        if(!visible.length&&!['shape-picker','settings'].includes(tool))drawOptionsPanel.hidden=true;
        if(tool==='angle'){drawOptionsPanel.dataset.angleSelected='false';drawOptionsPanel.querySelector('#angle-edit-value').value='';}
        if(tool==='corner')drawOptionsPanel.querySelector('#drawing-text-value').value='';
        drawOptionsPanel.querySelectorAll('[data-option-section]').forEach(section=>section.hidden=!visible.includes(section.dataset.optionSection));
      }));
      // The shape-picker click handler is registered inside the whenDefined
      // callback below, with the editor state it operates on. (Registering it
      // here wrote to globals: the callback declares its own let bindings.)
      const autoDrawDialog = document.querySelector('#auto-draw-dialog');
      const autoDrawForm = document.querySelector('#auto-draw-form');
      const drawForm = document.querySelector('#draw-form');
      const drawingCanvas = document.querySelector('#drawing-canvas');
      const drawingCanvasPanel=document.querySelector('#draw-canvas-panel');
      const drawingMeasureReadout = document.querySelector('#drawing-measure-readout');
      const canvasSizeSelect = document.querySelector('#canvas-size');
      const canvasZoomInput = document.querySelector('#canvas-zoom');
      const canvasZoomValue = document.querySelector('#canvas-zoom-value');
      const autoShapeSelect = document.querySelector('#auto-shape-type');
      const autoPolygonCount = document.querySelector('#auto-polygon-count');
      const autoPolygonCountRow = document.querySelector('#auto-polygon-count-row');
      const autoDrawHelp = document.querySelector('#auto-draw-help');
      const autoDrawFeedback = document.querySelector('#auto-draw-feedback');
      const graphDialog = document.querySelector('#graph-dialog');
      const graphForm = document.querySelector('#graph-form');
      const graphFunctionList = document.querySelector('#graph-function-list');
      const graphDataList = document.querySelector('#graph-data-list');
      const graphPreview = document.querySelector('#graph-preview');
      const autoDrawPreview = document.querySelector('#auto-draw-preview');
      const autoDrawChooserDialog = document.querySelector('#auto-draw-chooser-dialog');
      const autoDrawChooserOptions = document.querySelector('#auto-draw-chooser-options');
      const autoDrawChooserPreview = document.querySelector('#auto-draw-chooser-preview');
      const autoDrawChooserDescription = document.querySelector('#auto-draw-chooser-description');
      const autoDrawChooserBack = document.querySelector('#auto-draw-chooser-back');
      const autoDrawShapeSearch = document.querySelector('#auto-draw-shape-search');
      const autoDrawWorkspaceDialog = document.querySelector('#auto-draw-workspace-dialog');
      const autoDrawWorkspaceForm = document.querySelector('#auto-draw-workspace-form');
      const autoDrawDimensionFields = document.querySelector('#auto-draw-dimension-fields');
      const autoDrawMeasurements = document.querySelector('#auto-draw-measurements');
      const autoDrawTabsElement = document.querySelector('#auto-draw-tabs');
      const autoDrawNewTab = document.querySelector('#auto-draw-new-tab');
      const autoDrawTabLimit = document.querySelector('#auto-draw-tab-limit');
      const autoDrawCanvas = document.querySelector('#auto-draw-canvas');
      const autoDrawCanvasWrap = document.querySelector('#auto-draw-canvas-wrap');
      const autoDrawWorkspaceClose = document.querySelector('#auto-draw-workspace-close');
      const autoDrawLabelLayer = document.querySelector('#auto-draw-label-layer');
      const autoDrawEmpty = document.querySelector('#auto-draw-empty');
      const autoDrawError = document.querySelector('#auto-draw-error');
      const autoDrawZoomValue = document.querySelector('#auto-draw-zoom-value');
      const autoDrawAddNote = document.querySelector('#auto-draw-add-note');
      const autoDrawShapeName = document.querySelector('#auto-draw-shape-name');
      const autoDrawShapeCategory = document.querySelector('#auto-draw-shape-category');
      const autoDrawLengthUnit = document.querySelector('#auto-draw-length-unit');
      const autoDrawAreaUnit = document.querySelector('#auto-draw-area-unit');
      const autoDrawShowVertex = document.querySelector('#auto-draw-show-vertex');
      const autoDrawShowSide = document.querySelector('#auto-draw-show-side');
      const autoDrawShowAngle = document.querySelector('#auto-draw-show-angle');
      const autoDrawSideLabelRow = document.querySelector('#auto-draw-side-label-row');
      const autoDrawAngleLabelRow = document.querySelector('#auto-draw-angle-label-row');
      const autoDrawLabelLimitNote = document.querySelector('#auto-draw-label-limit-note');
      const settingsFolderList = document.querySelector('#settings-folder-list');
      const settingsNoteList = document.querySelector('#settings-note-list');

      customElements.whenDefined('math-field').then(async () => {
        const mathliveAdapter = globalThis.MathNoteMathLiveAdapter;
        // Keep MathLive's editing menu, but route evaluation through the
        // notepad's own action registry and Auto Solve chooser.
        try {
          const menuItems = field.menuItems.filter(item => !['ce-evaluate', 'ce-simplify', 'ce-solve'].includes(item.id));
          for (let index = menuItems.length - 1; index > 0; index--) {
            if (menuItems[index]?.type === 'divider' && menuItems[index - 1]?.type === 'divider') menuItems.splice(index, 1);
          }
          const cutIndex = menuItems.findIndex(item => item.id === 'cut');
          const autoSolveItem = {
            id: 'app-auto-solve',
            label: 'Auto Solve…',
            onMenuSelect: () => {
              if (!field.value?.trim()) {
                showAutosolveFeedback('Enter a math expression before using Auto Solve.');
                return;
              }
              field.focus();
              field.position = field.lastOffset;
              field.insert('==');
              // MathLive dispatches input for insert(); this fallback also
              // covers versions that update the field without an input event.
              window.setTimeout(evaluateAutosolveTrigger, 0);
            }
          };
          const graphLineItem = {
            id: 'app-graph-from-line',
            label: () => graphLineMenuState().label,
            enabled: () => graphLineMenuState().enabled,
            ariaLabel: () => graphLineMenuState().label,
            onMenuSelect: () => insertGraphFromCurrentLine()
          };
          const numberLineItem = {
            id: 'app-insert-number-line',
            label: 'Insert Number Line',
            onMenuSelect: () => openNumberLineDialog()
          };
          if (cutIndex >= 0) menuItems.splice(cutIndex, 0, autoSolveItem, { type: 'divider' }, graphLineItem, { type: 'divider' }, numberLineItem, { type: 'divider' });
          else menuItems.push({ type: 'divider' }, autoSolveItem, { type: 'divider' }, graphLineItem, { type: 'divider' }, numberLineItem);
          field.menuItems = menuItems;
        } catch (error) {
          console.error('Could not install the Catalyst Auto Solve menu item.', error);
        }

        // ---- Command palette (Ctrl+Space / Meta+Space) ----
        // Spotlight-style inserter for math symbols and functions. Opens over
        // the editor, filters as you type, and inserts the chosen LaTeX at the
        // caret before returning focus to the notepad.
        const commandPalette = document.querySelector('#command-palette');
        const commandPaletteSearch = document.querySelector('#command-palette-search');
        const commandPaletteList = document.querySelector('#command-palette-list');
        const commandPaletteClose = commandPalette?.querySelector('.dialog-close');
        let commandPaletteActive = -1;
        let commandPaletteItems = []; // { element, latex }
        let commandPaletteTarget = null; // the math-field the palette was opened from

        const COMMANDS = [
          // Calculus
          { key: 'd/dx', label: 'Derivative with respect to x', latex: '\\frac{d}{dx}', category: 'Calculus', keywords: 'derivative ddx diff differential' },
          { key: 'd²/dx²', label: 'Second derivative', latex: '\\frac{d^2}{dx^2}', category: 'Calculus', keywords: 'second derivative ddx diff' },
          { key: '∂/∂x', label: 'Partial derivative', latex: '\\frac{\\partial}{\\partial x}', category: 'Calculus', keywords: 'partial derivative del' },
          { key: '∫', label: 'Indefinite integral', latex: '\\int', category: 'Calculus', keywords: 'integral integrate antiderivative' },
          { key: '∫ₐᵇ', label: 'Definite integral', latex: '\\int_{a}^{b}', category: 'Calculus', keywords: 'definite integral bounds limits' },
          { key: 'lim', label: 'Limit', latex: '\\lim_{x \\to}', category: 'Calculus', keywords: 'limit lim tends to approach' },
          { key: '∑', label: 'Summation', latex: '\\sum_{n=}', category: 'Calculus', keywords: 'sum sigma summation' },
          { key: '∏', label: 'Product', latex: '\\prod_{n=}', category: 'Calculus', keywords: 'product pi product' },
          // Roots & powers
          { key: '√', label: 'Square root', latex: '\\sqrt{}', category: 'Arithmetic', keywords: 'root sqrt radical' },
          { key: '∛', label: 'Cube root', latex: '\\sqrt[3]{}', category: 'Arithmetic', keywords: 'cube root radical' },
          { key: '√[n]', label: 'nth root', latex: '\\sqrt[n]{}', category: 'Arithmetic', keywords: 'nth root radical index' },
          { key: 'xⁿ', label: 'Power / superscript', latex: '^{}', category: 'Arithmetic', keywords: 'power exponent superscript' },
          { key: 'xₙ', label: 'Subscript', latex: '_{}', category: 'Arithmetic', keywords: 'subscript index' },
          { key: 'a/b', label: 'Fraction', latex: '\\frac{}{}', category: 'Arithmetic', keywords: 'fraction divide over' },
          // Relations
          { key: '≤', label: 'Less than or equal', latex: '\\le', category: 'Relations', keywords: 'less than or equal at most' },
          { key: '≥', label: 'Greater than or equal', latex: '\\ge', category: 'Relations', keywords: 'greater than or equal at least' },
          { key: '≠', label: 'Not equal', latex: '\\ne', category: 'Relations', keywords: 'not equal neq' },
          { key: '≈', label: 'Approximately', latex: '\\approx', category: 'Relations', keywords: 'approximately equal approx' },
          { key: '∝', label: 'Proportional to', latex: '\\propto', category: 'Relations', keywords: 'proportional to' },
          { key: '∞', label: 'Infinity', latex: '\\infty', category: 'Relations', keywords: 'infinity' },
          { key: '±', label: 'Plus or minus', latex: '\\pm', category: 'Relations', keywords: 'plus minus' },
          // Logic & sets
          { key: '∈', label: 'Element of', latex: '\\in', category: 'Logic & sets', keywords: 'element of in set' },
          { key: '∉', label: 'Not element of', latex: '\\notin', category: 'Logic & sets', keywords: 'not element of' },
          { key: '⊂', label: 'Subset', latex: '\\subset', category: 'Logic & sets', keywords: 'subset' },
          { key: '⊆', label: 'Subset or equal', latex: '\\subseteq', category: 'Logic & sets', keywords: 'subset or equal' },
          { key: '∪', label: 'Union', latex: '\\cup', category: 'Logic & sets', keywords: 'union' },
          { key: '∩', label: 'Intersection', latex: '\\cap', category: 'Logic & sets', keywords: 'intersection' },
          { key: '∅', label: 'Empty set', latex: '\\emptyset', category: 'Logic & sets', keywords: 'empty set null' },
          { key: '∀', label: 'For all', latex: '\\forall', category: 'Logic & sets', keywords: 'for all' },
          { key: '∃', label: 'There exists', latex: '\\exists', category: 'Logic & sets', keywords: 'there exists' },
          { key: '∴', label: 'Therefore', latex: '\\therefore', category: 'Logic & sets', keywords: 'therefore' },
          // Functions
          { key: 'sin', label: 'Sine', latex: '\\sin', category: 'Functions', keywords: 'sin sine trig' },
          { key: 'cos', label: 'Cosine', latex: '\\cos', category: 'Functions', keywords: 'cos cosine trig' },
          { key: 'tan', label: 'Tangent', latex: '\\tan', category: 'Functions', keywords: 'tan tangent trig' },
          { key: 'ln', label: 'Natural log', latex: '\\ln', category: 'Functions', keywords: 'ln log natural log' },
          { key: 'log', label: 'Logarithm', latex: '\\log', category: 'Functions', keywords: 'log logarithm' },
          { key: 'eˣ', label: 'Exponential', latex: '\\exp{}', category: 'Functions', keywords: 'exp exponential e' },
          // Greek
          { key: 'α', label: 'Alpha', latex: '\\alpha', category: 'Greek', keywords: 'alpha greek' },
          { key: 'β', label: 'Beta', latex: '\\beta', category: 'Greek', keywords: 'beta greek' },
          { key: 'γ', label: 'Gamma', latex: '\\gamma', category: 'Greek', keywords: 'gamma greek' },
          { key: 'δ', label: 'Delta', latex: '\\delta', category: 'Greek', keywords: 'delta greek' },
          { key: 'θ', label: 'Theta', latex: '\\theta', category: 'Greek', keywords: 'theta greek' },
          { key: 'λ', label: 'Lambda', latex: '\\lambda', category: 'Greek', keywords: 'lambda greek' },
          { key: 'μ', label: 'Mu', latex: '\\mu', category: 'Greek', keywords: 'mu greek' },
          { key: 'π', label: 'Pi', latex: '\\pi', category: 'Greek', keywords: 'pi greek' },
          { key: 'σ', label: 'Sigma', latex: '\\sigma', category: 'Greek', keywords: 'sigma greek' },
          { key: 'φ', label: 'Phi', latex: '\\phi', category: 'Greek', keywords: 'phi greek' },
          { key: 'Δ', label: 'Capital Delta', latex: '\\Delta', category: 'Greek', keywords: 'delta capital greek' },
          { key: 'Σ', label: 'Capital Sigma', latex: '\\Sigma', category: 'Greek', keywords: 'sigma capital greek' },
          { key: 'Ω', label: 'Capital Omega', latex: '\\Omega', category: 'Greek', keywords: 'omega capital greek' },
          // Arrows
          { key: '→', label: 'Arrow to', latex: '\\to', category: 'Arrows', keywords: 'arrow to right' },
          { key: '⇒', label: 'Implies', latex: '\\Rightarrow', category: 'Arrows', keywords: 'implies therefore' },
          { key: '⇔', label: 'If and only if', latex: '\\Leftrightarrow', category: 'Arrows', keywords: 'if and only if iff equivalent' },
          { key: '↦', label: 'Maps to', latex: '\\mapsto', category: 'Arrows', keywords: 'maps to function' },
          { key: '↔', label: 'Left right arrow', latex: '\\leftrightarrow', category: 'Arrows', keywords: 'left right arrow' },
          // Brackets
          { key: '( )', label: 'Parentheses', latex: '( )', category: 'Brackets', keywords: 'parentheses brackets parens' },
          { key: '[ ]', label: 'Square brackets', latex: '[ ]', category: 'Brackets', keywords: 'brackets square' },
          { key: '{ }', label: 'Braces', latex: '\\{ \\}', category: 'Brackets', keywords: 'braces curly' },
          { key: '⌊ ⌋', label: 'Auto-size parentheses', latex: '\\left( \\right)', category: 'Brackets', keywords: 'left right auto size brackets' },
          // Misc
          { key: '°', label: 'Degree', latex: '^{\\circ}', category: 'Misc', keywords: 'degree angle' },
          { key: '…', label: 'Dots / ellipsis', latex: '\\dots', category: 'Misc', keywords: 'dots ellipsis continuation' },
          { key: '!', label: 'Factorial', latex: '!', category: 'Misc', keywords: 'factorial' },
          { key: '%', label: 'Percent', latex: '\\%', category: 'Misc', keywords: 'percent' },
        ];

        function escapeCommandHtml(text) {
          const div = document.createElement('div');
          div.textContent = text;
          return div.innerHTML;
        }

        // Ranked, typo-tolerant palette search.
        //
        // A one- or two-letter query only matches words that *start* with it
        // (typing "r" shows Root/radical/right..., never "integral"), while
        // longer queries tolerate typos: anagrams ("usm" -> "sum") and small
        // edit distances ("integrl" -> "integral") rank just below exact and
        // prefix matches. Every whitespace-separated token must match.
        function commandSearchWords(cmd) {
          const words = new Set();
          const add = text => {
            String(text || '').toLowerCase().split(/[^a-z0-9]+/).forEach(word => { if (word) words.add(word); });
          };
          add(cmd.label); add(cmd.keywords); add(cmd.category);
          add(String(cmd.key || '').toLowerCase());
          words.add(String(cmd.key || '').toLowerCase());
          const latexName = String(cmd.latex || '').match(/\\([A-Za-z]+)/)?.[1];
          if (latexName) words.add(latexName.toLowerCase());
          return [...words];
        }
        function commandEditDistance(a, b) {
          // Optimal string alignment (Damerau) distance: adjacent
          // transpositions such as "usm" -> "sum" cost 1.
          const rows = a.length + 1, cols = b.length + 1;
          const dist = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => i === 0 ? j : j === 0 ? i : 0));
          for (let i = 1; i < rows; i++) {
            for (let j = 1; j < cols; j++) {
              const cost = a[i - 1] === b[j - 1] ? 0 : 1;
              dist[i][j] = Math.min(dist[i - 1][j] + 1, dist[i][j - 1] + 1, dist[i - 1][j - 1] + cost);
              if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                dist[i][j] = Math.min(dist[i][j], dist[i - 2][j - 2] + 1);
              }
            }
          }
          return dist[a.length][b.length];
        }
        function commandIsSubsequence(needle, haystack) {
          let index = 0;
          for (const ch of haystack) { if (ch === needle[index]) index++; if (index === needle.length) return true; }
          return needle.length === 0;
        }
        function commandTokenScore(token, cmd, words) {
          if (token === String(cmd.key || '').toLowerCase()) return 110;
          let best = -Infinity;
          for (const word of words) {
            if (word === token) best = Math.max(best, 100);
            else if (word.startsWith(token)) best = Math.max(best, 80);
            else if (token.length >= 3 && token.startsWith(word)) best = Math.max(best, 62);
            else if (token.length >= 3 && [...token].sort().join('') === [...word].sort().join('')) best = Math.max(best, 76);
            else if (token.length >= 3) {
              const allowed = token.length <= 4 ? 1 : 2;
              if (Math.abs(word.length - token.length) <= allowed) {
                const distance = commandEditDistance(token, word);
                if (distance <= allowed) best = Math.max(best, 72 - distance * 6);
              }
              if (word.includes(token)) best = Math.max(best, 44);
              else if (commandIsSubsequence(token, word)) best = Math.max(best, 30);
            }
          }
          return best;
        }
        function rankPaletteCommands(query) {
          const tokens = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
          if (!tokens.length) return COMMANDS.map(cmd => ({ cmd, score: 0 }));
          const ranked = [];
          COMMANDS.forEach((cmd, order) => {
            const words = commandSearchWords(cmd);
            let total = 0;
            for (const token of tokens) {
              const score = commandTokenScore(token, cmd, words);
              if (!Number.isFinite(score) || score < 0) { total = -Infinity; break; }
              total += score;
            }
            if (Number.isFinite(total)) ranked.push({ cmd, score: total, order });
          });
          ranked.sort((a, b) => b.score - a.score || a.order - b.order);
          return ranked;
        }
        // The palette only opens from a focused, editable MathLive field:
        // the notepad, the subset search box, graph expression rows and graph
        // inputs, Auto Draw math inputs, and so on. It never opens from the
        // home screen, plain text fields, buttons, or the page background.
        function paletteTargetFromActive() {
          try {
            const active = document.activeElement;
            if (!active || active === document.body || active === document.documentElement) return null;
            const host = active.tagName?.toLowerCase() === 'math-field' ? active : null;
            if (host && !host.hasAttribute('read-only')) return host;
            const shadowHost = active.getRootNode?.()?.host;
            if (shadowHost && shadowHost.tagName?.toLowerCase() === 'math-field' && !shadowHost.hasAttribute('read-only')) return shadowHost;
          } catch (_) {}
          return null;
        }

        function renderCommandPalette() {
          const term = String(commandPaletteSearch?.value || '').toLowerCase().trim();
          commandPaletteList.replaceChildren();
          commandPaletteItems = [];
          commandPaletteActive = -1;
          const ranked = rankPaletteCommands(term);
          for (const { cmd } of ranked) {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'palette-item';
            item.role = 'option';
            item.dataset.latex = cmd.latex;
            item.setAttribute('aria-label', `${cmd.label}, inserts ${cmd.latex}`);
            item.innerHTML = `
              <div class="palette-item-main">
                <span class="palette-item-symbol" aria-hidden="true">${escapeCommandHtml(cmd.key)}</span>
                <span class="palette-item-label">${escapeCommandHtml(cmd.label)}</span>
              </div>
              <span class="palette-item-latex" aria-hidden="true">${escapeCommandHtml(cmd.latex)}</span>
            `;
            item.addEventListener('click', event => {
              event.preventDefault();
              event.stopPropagation();
              insertCommandPalette(cmd.latex);
            });
            const itemIndex = commandPaletteItems.length;
            item.addEventListener('pointerenter', () => { setCommandPaletteActive(itemIndex); });
            commandPaletteItems.push({ element: item, latex: cmd.latex });
            commandPaletteList.append(item);
          }
          if (!ranked.length) {
            const empty = document.createElement('div');
            empty.className = 'palette-item';
            empty.style.cursor = 'default';
            empty.style.color = '#777';
            empty.style.padding = '10px 16px';
            empty.textContent = 'No commands match.';
            commandPaletteList.append(empty);
          }
          setCommandPaletteActive(0);
        }

        function setCommandPaletteActive(index) {
          if (commandPaletteItems[commandPaletteActive]?.element) commandPaletteItems[commandPaletteActive].element.removeAttribute('aria-selected');
          commandPaletteActive = Math.max(0, Math.min(index, commandPaletteItems.length - 1));
          if (commandPaletteItems[commandPaletteActive]?.element) {
            commandPaletteItems[commandPaletteActive].element.setAttribute('aria-selected', 'true');
            commandPaletteItems[commandPaletteActive].element.scrollIntoView({ block: 'nearest' });
          }
        }

        function insertCommandPalette(latex) {
          const target = commandPaletteTarget && commandPaletteTarget.isConnected ? commandPaletteTarget : field;
          closeCommandPalette();
          try {
            target.focus();
            if (typeof target.insert === 'function') target.insert(latex, { format: 'latex' });
            else if ('value' in target) target.value = `${target.value || ''}${latex}`;
          } catch (_) {
            try { target.value = `${target.value || ''}${latex}`; } catch (_) {}
          }
          requestAnimationFrame(() => {
            try { target.focus(); if (target === field) scheduleCaretScroll(); } catch (_) {}
          });
          if (target === field) {
            scheduleDraftSave();
            scheduleIdeRefresh();
          }
        }

        function openCommandPalette() {
          const otherOpen = [...document.querySelectorAll('dialog[open]')].filter(node => node !== commandPalette);
          // Stacking over a dialog that owns the target field (graph inputs)
          // is fine; never stack over an unrelated modal.
          const targetInsideOpenDialog = commandPaletteTarget?.closest?.('dialog[open]');
          if (otherOpen.length && !targetInsideOpenDialog) return;
          commandPaletteSearch.value = '';
          renderCommandPalette();
          try { commandPalette.showModal(); } catch (_) { commandPalette.open = true; }
          requestAnimationFrame(() => { try { commandPaletteSearch.focus(); commandPaletteSearch.select(); } catch (_) {} });
        }

        function closeCommandPalette() {
          const target = commandPaletteTarget && commandPaletteTarget.isConnected ? commandPaletteTarget : field;
          try { commandPalette.close(); } catch (_) { commandPalette.open = false; }
          requestAnimationFrame(() => { try { target.focus(); } catch (_) {} });
        }

        if (commandPalette) {
          commandPaletteSearch.addEventListener('input', renderCommandPalette);
          commandPaletteClose.addEventListener('click', closeCommandPalette);
          commandPalette.addEventListener('click', event => { if (event.target === commandPalette) closeCommandPalette(); });
          commandPalette.addEventListener('keydown', event => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeCommandPalette(); return; }
            if (event.key === 'ArrowDown') { event.preventDefault(); event.stopImmediatePropagation(); setCommandPaletteActive(commandPaletteActive + 1); return; }
            if (event.key === 'ArrowUp') { event.preventDefault(); event.stopImmediatePropagation(); setCommandPaletteActive(commandPaletteActive - 1); return; }
            if (event.key === 'Enter') { event.preventDefault(); event.stopImmediatePropagation(); const current = commandPaletteItems[commandPaletteActive]; if (current) insertCommandPalette(current.latex); return; }
          });
          commandPalette.addEventListener('close', () => { const target = commandPaletteTarget && commandPaletteTarget.isConnected ? commandPaletteTarget : field; requestAnimationFrame(() => { try { target.focus(); } catch (_) {} }); });
        }

        const notesKey = 'math-notepad-library-v1';
        const foldersKey = 'math-notepad-folders-v1';
        const currentKey = 'math-notepad-current-v1';
        const oldDraftKey = 'math-notepad-document-v1';
        const themeKey = 'math-notepad-theme-v1';
        const primaryColorKey = 'math-notepad-primary-color-v1';
        const motionKey = 'math-notepad-motion-v1';
        const viewModeKey = 'math-notepad-view-mode-v1';
        const permanentDeleteKey = 'math-notepad-permanent-delete-v1';
        const noHomepageKey = 'math-notepad-no-homepage-v1';
        const sidebarWidthKey = 'math-notepad-sidebar-width-v1';
        const toolsWidthKey = 'math-notepad-tools-width-v1';
        const autoSolveSettingsKey = 'math-notepad-autosolve-settings-v2';
        // Import notes saved by the short lived IndexedDB backup version once,
        // then keep the older synchronous localStorage format as the source.
        let notes = readStoredJson(notesKey, []);
        let restoredCurrent = readStoredJson(currentKey, null);
        let folders = readStoredJson(foldersKey, []);
        const [legacyState,durableNotesRecord,durableCurrentRecord]=await Promise.all([
          readLegacyStorageBackups().catch(()=>null),
          readDurableStorage('notes').catch(()=>null),
          readDurableStorage('current').catch(()=>null)
        ]);
        let localNotesSavedAt=0,localCurrentSavedAt=0;
        try{localNotesSavedAt=Number(localStorage.getItem(notesKey+'-saved-at'))||0;localCurrentSavedAt=Number(localStorage.getItem(currentKey+'-saved-at'))||0;}catch(_){}
        const legacyNotes=legacyState?.notes;
        const noteSources=[
          durableNotesRecord&&{savedAt:Number(durableNotesRecord.savedAt)||0,data:durableNotesRecord.data},
          legacyNotes&&{savedAt:Number(legacyNotes.savedAt)||0,data:legacyNotes.data},
          Array.isArray(notes)&&notes.length&&{savedAt:localNotesSavedAt,data:notes}
        ].filter(source=>Array.isArray(source?.data));
        const selectedNotesSource=noteSources.sort((a,b)=>b.savedAt-a.savedAt)[0];
        const importLegacyNotes=selectedNotesSource&&selectedNotesSource.data.length&&(!Array.isArray(notes)||!notes.length||selectedNotesSource.savedAt>localNotesSavedAt);
        if(importLegacyNotes)notes=selectedNotesSource.data;
        const legacyCurrent=legacyState?.current;
        const currentSources=[
          durableCurrentRecord&&{savedAt:Number(durableCurrentRecord.savedAt)||0,data:durableCurrentRecord.data},
          legacyCurrent&&{savedAt:Number(legacyCurrent.savedAt)||0,data:legacyCurrent.data},
          restoredCurrent&&{savedAt:localCurrentSavedAt,data:restoredCurrent}
        ].filter(source=>source?.data);
        const selectedCurrentSource=currentSources.sort((a,b)=>b.savedAt-a.savedAt)[0];
        const importLegacyCurrent=selectedCurrentSource&&(!restoredCurrent||selectedCurrentSource.savedAt>localCurrentSavedAt);
        if(importLegacyCurrent)restoredCurrent=selectedCurrentSource.data;
        if(importLegacyNotes){try{const value=JSON.stringify(notes);localStorage.setItem(notesKey,value);localStorage.setItem(notesKey+'-saved-at',String(selectedNotesSource.savedAt||Date.now()));}catch(_){}writeDurableStorage('notes',notes).catch(()=>{});}
        if(importLegacyCurrent){try{const value=JSON.stringify(restoredCurrent);localStorage.setItem(currentKey,value);localStorage.setItem(currentKey+'-saved-at',String(selectedCurrentSource.savedAt||Date.now()));}catch(_){}writeDurableStorage('current',restoredCurrent).catch(()=>{});}
        if(!durableNotesRecord&&Array.isArray(notes)&&notes.length)writeDurableStorage('notes',notes).catch(()=>{});
        if(!durableCurrentRecord&&restoredCurrent)writeDurableStorage('current',restoredCurrent).catch(()=>{});
        if (!Array.isArray(notes)) notes = [];
        let currentId = null;
        let noteTabs = [];
        let activeTabId = null;
        let tabCloseUndo = [];
        let tabCloseRedo = [];
        let tabHistorySuppressed = false;
        let activeOutputTab = 'latex';
        let draftSaveTimer = 0;
        let variableSnapshot = new Map();
        let variableTrackingSilent = true;
        let variableOverflowKey = '';
        const variableWarnKeys = new Set(); // dedupes undefined/unused variable warnings per state change
        let lastCopyableResultLatex = ''; // last Auto Solve / REPL result, for Cmd/Ctrl+Shift+C
        let variableColoring = false;
        const MAX_ACTIVE_VARIABLES = 9;
        const consoleStorageKey = 'math-notepad-console-log-v1';
        let consoleEntries = [];
        let consoleLoadedNoteId = null;
        let lastAutosolveFailureKey = '';
        let idePreviewRows = [];
        let idePreviewKey = '';
        let variablesBoardSignature = '';
        let variablesSelectedVariable = '';
        let ideRefreshTimer = 0;
        let editorRhythmTimer = 0;
        let autosolveTriggerTimer = 0;
        let activeFolderId = null;
        let folderParentForDialog = null;
        let renameNoteTarget = null;
        let normalWritingMode = false;
        let widgets = [];
        let autoSolveBusy = false;
        let lastAutosolveState = null;
        let autosolveFadeAnimation = null;
        let autosolveFadePending = false;
        let autosolveMenuState = null;
        let autosolveGeneration = 0;
        let autosolvePendingRequest = null;
        let autosolveSuppression = null;
        let autosolveDeferredEvaluation = false;
        let autosolveCommitting = false;
        let drawingDraft = null;
        let editingDrawingId = null;
        let autoEditingObjectId = null;
        let activeDrawTool = 'select';
        let selectedShapeType = null;
        let manualPolygonSides = 5;
        let selectedObjectId = null;
        let selectedObjectIds = new Set();
        let drawingTarget = null;
        let drawingLabelTarget = null;
        let drawingResizeFrame=0;
        const drawingCanvasResizeObserver=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>{
          if(!drawingDraft||!drawDialog.open)return;
          cancelAnimationFrame(drawingResizeFrame);
          drawingResizeFrame=requestAnimationFrame(()=>{if(drawingDraft&&drawDialog.open)renderDiagram(drawingCanvas,drawingDraft,true);});
        });
        drawingCanvasResizeObserver?.observe(drawingCanvasPanel);
        let snapIndicator = null;
        let angleHover = null;
        let anglePreviewDirty = false;
        let editorGesture = null;
        let drawingUndo = [];
        let drawingRedo = [];
        let graphEditId = null;
        let graphDraftModel = null;
        let folderFilter = '';
        let noteFilter = '';
        let libraryFilter = '';
        let lineClickRecord = { id: null, at: 0, count: 0 };
        const widgetHistory = new Map();
        const AUTO_DRAW_ENGINE = globalThis.MathNotepadAutoDrawEngine || null;
        const AUTO_DRAW_MAX_TABS = 10;
        let autoDrawTabs = [];
        let autoDrawActiveTabId = null;
        let autoDrawTabCounter = 0;
        let autoDrawEditingWidgetId = null;
        let autoDrawChooserCategory = null;
        let autoDrawChooserShapeId = null;
        let autoDrawChooserMode = 'new';
        let autoDrawChooserStep = 'category';
        let autoDrawShapeSearchTerm = '';
        let autoDrawResizeFrame = 0;
        let autoDrawWorkspaceZoom = 1;
        let autoDrawView = null;
        let autoDrawDrag = null;
        let autoDrawDragFrame = 0;
        let autoDrawPendingDrag = null;
        let autoDrawCheckActiveFit = false;
        const AUTO_DRAW_SNAP_RADIUS_PX = 12;
        const AUTO_DRAW_SNAP_RELEASE_PX = 20;
        const AUTO_DRAW_MERGE_TOLERANCE_PX = 4;
        let autoDrawVertexRegistry = { ownLabels: {}, nextIndex: 0 };
        const AUTO_DRAW_LABEL_SEQUENCES = Object.freeze({
          ABCD: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
          xyz: 'xyzabcdefghijklmnopqrstuvw',
          abcd: 'abcdefghijklmnopqrstuvwxyz',
          PQRS: 'PQRSTUVWXYZABCDEFGHIJKLMNO',
          XYZ: 'XYZABCDEFGHIJKLMNOPQRSTUVW'
        });
        let autoDrawLabelSet = 'ABCD';
        let autoDrawSnapEnabled = true;
        let pendingDiagramTab = false;
        function autoDrawLabelSequence() { return AUTO_DRAW_LABEL_SEQUENCES[autoDrawLabelSet] || AUTO_DRAW_LABEL_SEQUENCES.ABCD; }

        document.body.classList.remove('utilities-open');
        let savedToolsWidth=0;try{savedToolsWidth=Number(localStorage.getItem(toolsWidthKey));}catch(_){}
        if(Number.isFinite(savedToolsWidth)&&savedToolsWidth>=260)document.documentElement.style.setProperty('--tools-sidebar-width',Math.min(420,savedToolsWidth)+'px');

        function readStoredJson(key, fallback) {
          try {
            const value = localStorage.getItem(key);
            return value ? JSON.parse(value) : fallback;
          } catch (_) { return fallback; }
        }

        const autoSolvePresets = {
          arithmetic: { expand: 'none', exactTrig: true, combineLikeTerms: false, decimals: false, decimalPlaces: 2 },
          general: { expand: 'short', exactTrig: true, combineLikeTerms: true, decimals: false, decimalPlaces: 2 },
          advanced: { expand: 'long', exactTrig: true, combineLikeTerms: true, decimals: false, decimalPlaces: 4 }
        };
        function normalizeAutoSolveSettings(value) {
          const preset = ['arithmetic','general','advanced','custom'].includes(value?.preset) ? value.preset : 'general';
          return { ...(autoSolvePresets[preset === 'custom' ? 'general' : preset]), ...(value || {}), preset,
            expand: ['none','short','long'].includes(value?.expand) ? value.expand : 'short',
            exactTrig: value?.exactTrig !== false, combineLikeTerms: value?.combineLikeTerms !== false,
            enabled:value?.enabled!==false, enterBest:value?.enterBest!==false, allAnswers:value?.allAnswers!==false, mode:value?.mode==='decimal'?'decimal':'fraction',
            definitionsMode:['never','ask','auto'].includes(value?.definitionsMode)?value.definitionsMode:'ask',
            decimals:value?.mode==='decimal'?true:value?.mode==='fraction'?false:value?.decimals===true, decimalPlaces: Math.max(0, Math.min(12, Math.round(Number(value?.decimalPlaces ?? 2) || 0))) };
        }
        let autoSolveSettings = normalizeAutoSolveSettings(readStoredJson(autoSolveSettingsKey, null));
        function saveAutoSolveSettings() {
          try { localStorage.setItem(autoSolveSettingsKey, JSON.stringify(autoSolveSettings)); } catch (_) {}
        }
        function renderAutoSolveSettings() {
          const preset = document.querySelector('#autosolve-preset');
          if (!preset) return;
          preset.value = autoSolveSettings.preset;
          document.querySelector('#autosolve-enabled').checked=autoSolveSettings.enabled;
          document.querySelector('#autosolve-enter-best').checked=autoSolveSettings.enterBest;
          document.querySelector('#autosolve-all-answers').checked=autoSolveSettings.allAnswers;
          document.querySelector('#autosolve-definitions-mode').value=autoSolveSettings.definitionsMode;
          document.querySelector('#autosolve-output-mode').value=autoSolveSettings.mode;
          document.querySelector('#autosolve-expand').value = autoSolveSettings.expand;
          document.querySelector('#autosolve-exact-trig').checked = autoSolveSettings.exactTrig;
          document.querySelector('#autosolve-decimal-places').value = autoSolveSettings.decimalPlaces;
          document.querySelector('#autosolve-options').hidden = autoSolveSettings.preset !== 'custom';
        }
        function setAutoSolveOption(key, value) {
          autoSolveSettings = normalizeAutoSolveSettings({ ...autoSolveSettings, [key]: value, preset: 'custom' });
          saveAutoSolveSettings(); renderAutoSolveSettings();
        }
        function setAutoSolvePreset(preset) {
          autoSolveSettings = normalizeAutoSolveSettings({ ...autoSolveSettings, ...(autoSolvePresets[preset] || autoSolvePresets.general), preset });
          saveAutoSolveSettings(); renderAutoSolveSettings();
        }

        function makeId() {
          return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        }

        function currentTitle() {
          return titleInput.value.trim() || 'Untitled note';
        }

        function activeNoteTab() {
          return noteTabs.find(tab => tab.id === activeTabId) || noteTabs[0] || null;
        }
        function syncActiveNoteTab(value) {
          const tab = activeNoteTab();
          if (!tab || tabKind(tab) !== 'note') return;
          tab.latex = (typeof value === 'string' ? value : field.value) || '\\displaylines{}';
        }
        function selectActiveSubsetMath() {
          const selectAll = () => {
            try {
              const end = Number.isFinite(field.lastOffset) ? field.lastOffset : (field.value || '').length;
              field.selection = { ranges: [[0, end]] };
              if (field.selectionIsCollapsed) field.executeCommand('selectAll');
            } catch (_) { try { field.executeCommand('selectAll'); } catch (_) {} }
          };
          try { field.focus(); selectAll(); } catch (_) {}
          // A click focus can settle just after the shortcut; reapply only if
          // MathLive left the selection collapsed and focus is still here.
          requestAnimationFrame(() => {
            if (!field.isConnected || document.activeElement !== field) return;
            if (field.selectionIsCollapsed) selectAll();
          });
        }
        function scheduleDraftSave(delay = 320) {
          window.clearTimeout(draftSaveTimer);
          draftSaveTimer = window.setTimeout(() => { draftSaveTimer = 0; saveDraft(); }, delay);
        }
        function scheduleIdeRefresh(delay = 180) {
          window.clearTimeout(ideRefreshTimer);
          ideRefreshTimer = window.setTimeout(() => {
            ideRefreshTimer = 0;
            refreshIdePanels();
            updateIdeStatus();
            annotateNoteLineNumbers();
            if (typeof quickGraphState !== 'undefined' && quickGraphState) refreshQuickGraph();
          }, delay);
        }
        function scheduleEditorRhythm(delay = 200) {
          window.clearTimeout(editorRhythmTimer);
          editorRhythmTimer = window.setTimeout(() => { editorRhythmTimer = 0; updateEditorLineRhythm(); }, delay);
        }
        function scheduleAutosolveTriggerEvaluation(delay = 200) {
          window.clearTimeout(autosolveTriggerTimer);
          autosolveTriggerTimer = window.setTimeout(() => { autosolveTriggerTimer = 0; evaluateAutosolveTrigger(); }, delay);
        }
        function tabKind(tab) { return tab?.kind === 'graph' ? 'graph' : tab?.kind === 'diagram' ? 'diagram' : 'note'; }
        function retitleNoteTabs() {
          let subsets = 0, graphs = 0, diagrams = 0;
          noteTabs.forEach((tab, index) => {
            if (index === 0 && tabKind(tab) === 'note') { tab.title = 'Main'; return; }
            if (tabKind(tab) === 'graph') { graphs += 1; tab.title = `Graph ${graphs}`; }
            else if (tabKind(tab) === 'diagram') { diagrams += 1; tab.title = `Diagram ${diagrams}`; }
            else { subsets += 1; tab.title = `Subset ${subsets}`; }
          });
        }
        function cloneNoteTabState() {
          return {
            tabs: JSON.parse(JSON.stringify(noteTabs)),
            activeTabId
          };
        }
        function applyNoteTabState(state) {
          if (!state || !Array.isArray(state.tabs) || !state.tabs.length) return;
          tabHistorySuppressed = true;
          try {
            noteTabs = JSON.parse(JSON.stringify(state.tabs));
            activeTabId = state.tabs.some(tab => tab.id === state.activeTabId) ? state.activeTabId : noteTabs[0].id;
            retitleNoteTabs();
            applyActiveTab();
          } finally {
            tabHistorySuppressed = false;
          }
        }
        function renderNoteTabs() {
          const nav = document.querySelector('#note-tabs');
          if (!nav) return;
          retitleNoteTabs();
          nav.replaceChildren();
          noteTabs.forEach(tab => {
            const title = tab.title || 'Main';
            const item = document.createElement('div');
            item.className = `ide-note-tab-item${tab.id === activeTabId ? ' is-active' : ''}${tabKind(tab) === 'graph' ? ' is-graph' : ''}`;
            item.dataset.tabId = tab.id;
            const button = document.createElement('button');
            button.type = 'button'; button.className = 'ide-note-tab';
            button.setAttribute('role', 'tab'); button.setAttribute('aria-selected', String(tab.id === activeTabId));
            button.textContent = title;
            button.title = title;
            button.addEventListener('click', () => switchNoteTab(tab.id));
            const close = document.createElement('button');
            close.type = 'button'; close.className = 'ide-note-tab-close';
            close.setAttribute('aria-label', `Close ${title}`);
            close.title = `Close ${title}`;
            close.textContent = '×';
            if (noteTabs.length <= 1) close.disabled = true;
            close.addEventListener('click', event => {
              event.preventDefault(); event.stopPropagation();
              closeNoteTab(tab.id);
            });
            item.append(button, close);
            nav.append(item);
          });
        }
        function switchNoteTab(tabId) {
          if (activeTabId === tabId) return;
          closeQuickGraph();
          syncActiveNoteTab();
          activeTabId = tabId;
          tabHistorySuppressed = true;
          try { applyActiveTab(); } finally { tabHistorySuppressed = false; }
        }
        function ensureNoteTabs(value) {
          const latex = (typeof value === 'string' ? value : field.value) || '\\displaylines{}';
          if (!Array.isArray(noteTabs) || !noteTabs.length) {
            noteTabs = [{ id: makeId(), latex }];
          }
          retitleNoteTabs();
          if (!noteTabs.some(tab => tab.id === activeTabId)) activeTabId = noteTabs[0].id;
          syncActiveNoteTab(latex);
        }
        function addNoteTab() {
          syncActiveNoteTab();
          const tab = { id: makeId(), kind: 'note', latex: '\\displaylines{}' };
          noteTabs.push(tab); activeTabId = tab.id;
          retitleNoteTabs();
          tabCloseUndo = []; tabCloseRedo = [];
          tabHistorySuppressed = true;
          try { applyActiveTab(); } finally { tabHistorySuppressed = false; }
          recordConsoleEntry('info', `New subset added [${tab.title}]`);
          focusEditor();
        }
        function createGraphTab() {
          if (!Array.isArray(noteTabs) || !noteTabs.length) ensureNoteTabs();
          syncActiveNoteTab();
          const tab = { id: makeId(), kind: 'graph', latex: '\\displaylines{}', graph: { rows: [{ id: makeId(), latex: '' }], range: { xmin: -10, xmax: 10, ymin: -10, ymax: 10 } } };
          noteTabs.push(tab); activeTabId = tab.id;
          retitleNoteTabs();
          tabCloseUndo = []; tabCloseRedo = [];
          tabHistorySuppressed = true;
          try { applyActiveTab(); } finally { tabHistorySuppressed = false; }
          recordConsoleEntry('info', `New graph added [${tab.title}]`);
        }
        function createDiagramTab() {
          if (!Array.isArray(noteTabs) || !noteTabs.length) ensureNoteTabs();
          syncActiveNoteTab();
          const tab = { id: makeId(), kind: 'diagram', latex: '\\displaylines{}' };
          noteTabs.push(tab); activeTabId = tab.id;
          retitleNoteTabs();
          tabCloseUndo = []; tabCloseRedo = [];
          tabHistorySuppressed = true;
          try { applyActiveTab(); } finally { tabHistorySuppressed = false; }
          recordConsoleEntry('info', `New diagram added [${tab.title}]`);
        }
        function positionDiagramWorkspace() {
          const dialog = document.querySelector('#auto-draw-workspace-dialog');
          const page = document.querySelector('#page');
          if (!dialog || !page) return;
          const rect = page.getBoundingClientRect();
          Object.assign(dialog.style, {
            position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`,
            width: `${rect.width}px`, height: `${rect.height}px`,
            margin: '0', maxWidth: 'none', maxHeight: 'none'
          });
        }
        function openDiagramWorkspace() {
          const dialog = document.querySelector('#auto-draw-workspace-dialog');
          if (!dialog) return;
          dialog.classList.remove('is-hidden');
          dialog.style.display = '';
          dialog.classList.add('in-tab');
          if (!dialog.open) { try { dialog.show(); } catch (_) { dialog.setAttribute('open', ''); } }
          positionDiagramWorkspace();
          requestAnimationFrame(() => renderAutoDrawWorkspace());
        }
        function closeDiagramWorkspace() {
          const dialog = document.querySelector('#auto-draw-workspace-dialog');
          if (!dialog || !dialog.open) return;
          // Hide instead of closing so the scene survives tab switches; the
          // dialog's close handler still resets everything when truly closed.
          dialog.classList.add('is-hidden');
          dialog.style.display = 'none';
        }
        function closeNoteTab(tabId) {
          if (!Array.isArray(noteTabs) || noteTabs.length <= 1) return false;
          const index = noteTabs.findIndex(tab => tab.id === tabId);
          if (index < 0) return false;
          syncActiveNoteTab();
          const before = cloneNoteTabState();
          const closedTitle = noteTabs[index].title || 'tab';
          const wasActive = activeTabId === tabId;
          noteTabs.splice(index, 1);
          // Main is the first tab. Removing it promotes the lowest-numbered
          // remaining subset to Main and renumbers every other tab.
          retitleNoteTabs();
          tabCloseUndo.push({ ...before, closedId: tabId });
          if (tabCloseUndo.length > 40) tabCloseUndo.shift();
          tabCloseRedo = [];
          tabHistorySuppressed = true;
          try {
            if (wasActive || !noteTabs.some(tab => tab.id === activeTabId)) {
              const nextIndex = Math.min(index, noteTabs.length - 1);
              activeTabId = noteTabs[nextIndex].id;
            }
            applyActiveTab();
          } finally {
            tabHistorySuppressed = false;
          }
          recordConsoleEntry('info', `Closed ${closedTitle}`);
          return true;
        }
        function undoNoteAction() {
          if (tabCloseUndo.length) {
            const before = tabCloseUndo.pop();
            const after = cloneNoteTabState();
            tabCloseRedo.push({ ...after, closedId: before.closedId });
            applyNoteTabState(before);
            return true;
          }
          field.focus(); try { field.executeCommand('undo'); } catch (_) {}
          saveDraft();
          return false;
        }
        function redoNoteAction() {
          if (tabCloseRedo.length) {
            const after = tabCloseRedo.pop();
            const before = cloneNoteTabState();
            tabCloseUndo.push({ ...before, closedId: after.closedId });
            applyNoteTabState(after);
            return true;
          }
          field.focus(); try { field.executeCommand('redo'); } catch (_) {}
          saveDraft();
          return false;
        }
        function resetTabHistory() {
          tabCloseUndo = []; tabCloseRedo = [];
        }
        function syncGraphStatusbarPlacement() {
          const statusbar = document.querySelector('#ide-statusbar');
          const workspace = document.querySelector('#workspace');
          const panel = document.querySelector('#graph-expression-panel');
          if (!statusbar) return;
          const graphMode = tabKind(activeNoteTab()) === 'graph';
          const consoleHidden = document.body.classList.contains('console-hidden')
            || Boolean(document.querySelector('#ide-bottom-panel')?.hidden);
          // With the console closed the status bar tucks into the graph
          // sidebar; with it open it keeps the normal full-width footer.
          if (graphMode && consoleHidden && panel) {
            if (statusbar.parentElement !== panel) panel.append(statusbar);
          } else if (statusbar.parentElement !== workspace) {
            workspace?.append(statusbar);
          }
        }
        function applyActiveTab({ persist = true } = {}) {
          const tab = activeNoteTab();
          const isGraph = tabKind(tab) === 'graph';
          const isDiagram = tabKind(tab) === 'diagram';
          document.body.classList.toggle('graph-tab-active', isGraph);
          document.body.classList.toggle('diagram-tab-active', isDiagram);
          const workspace = document.querySelector('#graph-workspace');
          const editorView = document.querySelector('#editor-view');
          if (workspace) workspace.hidden = !isGraph;
          if (editorView) editorView.hidden = isGraph || isDiagram;
          if (isDiagram) openDiagramWorkspace();
          else closeDiagramWorkspace();
          syncGraphStatusbarPlacement();
          if (isGraph) {
            ensureGraphTabState(tab);
            renderGraphWorkspace(tab);
            requestAnimationFrame(() => drawGraphWorkspace());
          } else {
            field.value = tab?.latex || '\\displaylines{}';
            updateEditorLineRhythm(); resetVariableTracking(); detectDefinitionPrompt();
          }
          renderNoteTabs(); refreshIdePanels(); updateIdeStatus();
          if (persist) saveDraft();
        }
        function activeGraphTab() {
          const tab = activeNoteTab();
          return tabKind(tab) === 'graph' ? tab : null;
        }
        function ensureGraphTabState(tab) {
          if (!tab) return null;
          if (!tab.graph || typeof tab.graph !== 'object') tab.graph = {};
          const graph = tab.graph;
          if (!Array.isArray(graph.rows) || !graph.rows.length) graph.rows = [{ id: makeId(), latex: '' }];
          graph.rows.forEach(row => {
            if (!row.id) row.id = makeId();
            if (typeof row.latex !== 'string') row.latex = '';
            // Colors belong to the expression, not its position, so dragging
            // or deleting rows never recolors the remaining ones.
            if (!row.color) row.color = graphRowColor(Number(graph.colorSeed) || 0), graph.colorSeed = (Number(graph.colorSeed) || 0) + 1;
          });
          if (!graph.range || !['xmin', 'xmax', 'ymin', 'ymax'].every(key => Number.isFinite(graph.range[key]))) {
            graph.range = { xmin: -10, xmax: 10, ymin: -10, ymax: 10 };
          }
          if (!graph.params || typeof graph.params !== 'object') graph.params = {};
          return graph;
        }
        function focusGraphExpression(input) {
          if (!input) return;
          input.focus();
          try { input.position = (input.value || '').length; } catch (_) {}
          try { input.executeCommand?.('moveToMathfieldEnd'); } catch (_) {}
          // Keep the caret's row inside the scrolling expression list.
          try {
            const row = input.closest('.graph-expression-row');
            const container = row?.parentElement;
            if (row && container) {
              const rowRect = row.getBoundingClientRect(), boxRect = container.getBoundingClientRect();
              if (rowRect.top < boxRect.top) container.scrollTop -= (boxRect.top - rowRect.top);
              else if (rowRect.bottom > boxRect.bottom) container.scrollTop += (rowRect.bottom - boxRect.bottom);
            }
          } catch (_) {}
        }
        // MathLive applies focus asynchronously, so retry briefly and forward
        // the first keystrokes to the target box in the meantime.
        function transferGraphFocus(target, source = null) {
          if (!target) return;
          let attempts = 0;
          let handoff = null;
          let cleanupTimer = 0;
          const removeHandoff = () => {
            if (cleanupTimer) { window.clearTimeout(cleanupTimer); cleanupTimer = 0; }
            if (!handoff) return;
            document.removeEventListener('keydown', handoff, true);
            document.removeEventListener('pointerdown', removeHandoff, true);
            handoff = null;
          };
          const tick = () => {
            if (!target.isConnected) { removeHandoff(); return; }
            const active = document.activeElement;
            if (active === target || target.contains(active)) return;
            focusGraphExpression(target);
            if (++attempts < 24) window.setTimeout(tick, 16);
          };
          // Intercept printable keys for a short window: MathLive may still be
          // focusing internally, and forwarding them prevents lost characters.
          handoff = event => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (typeof event.key !== 'string' || event.key.length !== 1) return;
            event.preventDefault(); event.stopImmediatePropagation();
            try { target.insert(event.key, { format: 'latex' }); }
            catch (_) { try { target.value = `${target.value || ''}${event.key}`; } catch (_) {} }
            tick();
          };
          document.addEventListener('keydown', handoff, true);
          document.addEventListener('pointerdown', removeHandoff, true);
          cleanupTimer = window.setTimeout(removeHandoff, 340);
          if (source) tick(); else tick();
        }
        function graphRowColor(index) {
          return ['#2d70b3', '#c74440', '#388c46', '#6042a6', '#fa7e19', '#c9a227', '#1f8a8a'][index % 7];
        }
        function graphRowKind(row, rows) {
          const text = String(row?.latex || '').trim();
          if (!text) return { kind: 'empty', label: 'Empty' };
          let classified = null;
          try { classified = classifyGraphText(text, rows, 'radians'); } catch (_) { classified = null; }
          if (classified?.status !== 'ok') return { kind: 'invalid', label: 'Invalid' };
          if ((classified.dataSets || []).length) return { kind: 'points', label: 'Data set', sets: classified.dataSets };
          const fn = classified.functions?.[0];
          if (fn?.inequality) return { kind: 'inequality', label: 'Inequality', functions: classified.functions };
          return { kind: 'function', label: 'Function', functions: classified.functions };
        }
        const GRAPH_PARAM_LIMIT = 6;
        function graphRowParameters(graph, rowIndex) {
          const latex = String(graph.rows[rowIndex]?.latex || '');
          if (!latex.trim()) return [];
          const defined = new Set();
          graph.rows.forEach((row, index) => {
            if (index === rowIndex) return;
            const match = String(row.latex || '').trim().match(/^([A-Za-z])\s*=/);
            if (match) defined.add(match[1]);
          });
          const roles = globalThis.MathNoteGraphLine?.variableRoles?.(latex) || null;
          if (roles) {
            // Subject and independent variable are axes; only the remaining
            // distinct letters become parameter sliders (u and a in v=u+at).
            return [...new Set(roles.parameters)]
              .filter(letter => !['x', 'y', 'e'].includes(letter.toLowerCase()) && !defined.has(letter));
          }
          const cleaned = latex
            .replace(/\\(?:left|right)\b/g, '')
            .replace(/\\(?:sin|cos|tan|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp|sqrt|abs|min|max|det|gcd|lcm)\b/g, '')
            .replace(/\\(?:text|mathrm|mathit|mathbf|mathsf|mathtt|operatorname)\s*\{[^{}]*\}/g, '')
            .replace(/\\[A-Za-z]+/g, '');
          // Parameter sliders only make sense on graph-relevant rows.
          if (!/[xy]/.test(cleaned)) return [];
          const letters = new Set();
          for (const match of cleaned.matchAll(/[A-Za-z]/g)) letters.add(match[0]);
          return [...letters].filter(letter => !['x', 'y', 'e'].includes(letter) && !defined.has(letter));
        }
        function graphParamState(graph, name) {
          graph.params ||= {};
          let state = graph.params[name];
          if (!state || typeof state !== 'object') state = graph.params[name] = {};
          if (!Number.isFinite(state.value)) state.value = 1;
          if (!Number.isFinite(state.step) || state.step <= 0) state.step = 0.1;
          if (!Number.isFinite(state.halfSpan) || state.halfSpan <= 0) state.halfSpan = 10;
          return state;
        }
        function substituteGraphParams(source, params) {
          const entries = Object.entries(params || {}).filter(([, state]) => state?.value !== undefined && state?.value !== null && String(state.value).trim() !== '');
          if (!entries.length) return String(source || '');
          const lookup = new Map(entries.map(([name, state]) => [name, state.value]));
          const text = String(source || '');
          let out = '';
          for (let i = 0; i < text.length;) {
            if (text[i] === '\\') {
              const token = text.slice(i).match(/^\\[A-Za-z]+|^\\./)?.[0];
              if (token) {
                out += token; i += token.length;
                if (/^\\(?:text|mathrm|operatorname|textrm|textbf|textit)$/.test(token)) {
                  let j = i; while (j < text.length && /\s/.test(text[j])) j++;
                  if (text[j] === '{') {
                    let depth = 0, k = j;
                    for (; k < text.length; k++) {
                      if (text[k] === '\\') { k++; continue; }
                      if (text[k] === '{') depth++;
                      else if (text[k] === '}' && --depth === 0) break;
                    }
                    out += text.slice(i, k + 1); i = k + 1;
                  }
                }
                continue;
              }
            }
            const ch = text[i];
            if (/[A-Za-z]/.test(ch) && lookup.has(ch)) out += `\\left(${lookup.get(ch)}\\right)`;
            else out += ch;
            i++;
          }
          return out;
        }
        function graphSliderElement(graph, name, onChanged) {
          const state = graphParamState(graph, name);
          const wrap = document.createElement('div');
          wrap.className = 'graph-slider'; wrap.dataset.param = name;
          const row = document.createElement('div'); row.className = 'graph-slider-row';
          const range = document.createElement('input');
          range.type = 'range'; range.className = 'graph-slider-range';
          range.min = String(state.value - state.halfSpan);
          range.max = String(state.value + state.halfSpan);
          range.step = String(state.step);
          range.value = String(state.value);
          range.setAttribute('aria-label', `${name} slider`);
          const letter = document.createElement('span'); letter.className = 'graph-slider-letter'; letter.textContent = name;
          row.append(letter, range);
          const fields = document.createElement('div'); fields.className = 'graph-slider-fields';
          const valueInput = document.createElement('input');
          valueInput.type = 'number'; valueInput.className = 'graph-slider-value'; valueInput.step = 'any';
          valueInput.value = String(Number(state.value.toFixed(4)));
          valueInput.setAttribute('aria-label', `${name} value`);
          const stepInput = document.createElement('input');
          stepInput.type = 'number'; stepInput.className = 'graph-slider-step'; stepInput.min = '0.0001'; stepInput.step = 'any';
          stepInput.value = String(state.step);
          stepInput.setAttribute('aria-label', `${name} slider step`);
          const recenter = () => {
            range.min = String(state.value - state.halfSpan);
            range.max = String(state.value + state.halfSpan);
          };
          range.addEventListener('input', () => {
            state.value = Number(range.value);
            valueInput.value = String(Number(state.value.toFixed(4)));
            onChanged();
          });
          const commitValue = () => {
            const next = Number(valueInput.value);
            if (!Number.isFinite(next)) { valueInput.value = String(state.value); return; }
            state.value = next;
            recenter(); range.value = String(state.value);
            onChanged();
          };
          valueInput.addEventListener('change', commitValue);
          valueInput.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); commitValue(); valueInput.blur(); } });
          const commitStep = () => {
            const next = Number(stepInput.value);
            if (!Number.isFinite(next) || next <= 0) { stepInput.value = String(state.step); return; }
            state.step = next; range.step = String(next);
          };
          stepInput.addEventListener('change', commitStep);
          stepInput.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); commitStep(); stepInput.blur(); } });
          fields.append(valueInput, stepInput);
          wrap.append(row, fields);
          return wrap;
        }
        function graphTypeIcon(kind, color) {
          const ns = 'http://www.w3.org/2000/svg';
          const svg = document.createElementNS(ns, 'svg');
          svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
          const circle = document.createElementNS(ns, 'circle');
          circle.setAttribute('cx', '12'); circle.setAttribute('cy', '12'); circle.setAttribute('r', '11');
          circle.setAttribute('fill', color || '#2d70b3');
          svg.append(circle);
          if (kind === 'points') {
            const dot = document.createElementNS(ns, 'circle');
            dot.setAttribute('cx', '12'); dot.setAttribute('cy', '12'); dot.setAttribute('r', '4');
            dot.setAttribute('fill', '#ffffff');
            svg.append(dot);
          } else if (kind === 'inequality') {
            const half = document.createElementNS(ns, 'path');
            half.setAttribute('d', 'M12 1a11 11 0 0 1 0 22Z'); half.setAttribute('fill', '#ffffff'); half.setAttribute('fill-opacity', '.85');
            const edge = document.createElementNS(ns, 'path');
            edge.setAttribute('d', 'M12 1v22'); edge.setAttribute('stroke', '#ffffff'); edge.setAttribute('stroke-width', '2'); edge.setAttribute('stroke-dasharray', '3 2');
            svg.append(half, edge);
          } else if (kind === 'incompatible') {
            const slash = document.createElementNS(ns, 'path');
            slash.setAttribute('d', 'M6 18 18 6'); slash.setAttribute('stroke', '#ffffff'); slash.setAttribute('stroke-width', '2.4'); slash.setAttribute('stroke-linecap', 'round');
            svg.append(slash);
          } else if (kind === 'invalid') {
            const bang = document.createElementNS(ns, 'path');
            bang.setAttribute('d', 'M12 6v7m0 4v.5'); bang.setAttribute('stroke', '#ffffff'); bang.setAttribute('stroke-width', '2.4'); bang.setAttribute('stroke-linecap', 'round');
            svg.append(bang);
          } else if (kind === 'empty') {
            const dash = document.createElementNS(ns, 'path');
            dash.setAttribute('d', 'M7 12h10'); dash.setAttribute('stroke', '#ffffff'); dash.setAttribute('stroke-width', '2'); dash.setAttribute('stroke-linecap', 'round');
            svg.append(dash);
          } else {
            const wave = document.createElementNS(ns, 'path');
            wave.setAttribute('d', 'M4 15c2.6-8 5.4 8 8 0s5.4-8 8 0');
            wave.setAttribute('fill', 'none'); wave.setAttribute('stroke', '#ffffff'); wave.setAttribute('stroke-width', '2.2'); wave.setAttribute('stroke-linecap', 'round');
            svg.append(wave);
          }
          return svg;
        }
        function graphRowsSnapshot(graph) {
          return JSON.stringify(graph.rows.map(row => ({ id: row.id, latex: row.latex, label: Boolean(row.label), color: row.color })));
        }
        function pushGraphUndo(graph) {
          if (!graph || tabKind(activeNoteTab()) !== 'graph') return;
          if (!Array.isArray(graph.undo)) graph.undo = [];
          if (!Array.isArray(graph.redo)) graph.redo = [];
          const snapshot = graphRowsSnapshot(graph);
          if (graph.undo[graph.undo.length - 1] !== snapshot) graph.undo.push(snapshot);
          if (graph.undo.length > 60) graph.undo.shift();
          graph.redo = [];
          updateGraphHistoryButtons();
        }
        function updateGraphHistoryButtons() {
          const graph = activeGraphTab() && ensureGraphTabState(activeGraphTab());
          const undo = document.querySelector('#graph-expression-undo');
          const redo = document.querySelector('#graph-expression-redo');
          if (undo) undo.disabled = !(graph?.undo?.length);
          if (redo) redo.disabled = !(graph?.redo?.length);
        }
        function restoreGraphRows(graph, snapshot) {
          if (!graph || !snapshot) return;
          const rows = JSON.parse(snapshot);
          graph.rows = rows.map(row => ({ id: row.id || makeId(), latex: row.latex || '', label: Boolean(row.label), color: row.color }));
          if (!graph.rows.length) graph.rows.push({ id: makeId(), latex: '' });
        }
        function undoGraphEdit() {
          const graph = activeGraphTab() && ensureGraphTabState(activeGraphTab());
          if (!graph?.undo?.length) return;
          graph.redo ||= [];
          graph.redo.push(graphRowsSnapshot(graph));
          restoreGraphRows(graph, graph.undo.pop());
          const container = document.querySelector('#graph-expression-rows');
          if (container) container._graphSignature = '';
          renderGraphWorkspace(activeGraphTab());
          drawGraphWorkspace(); scheduleGraphOutputRefresh(); saveDraft(); updateGraphHistoryButtons();
        }
        function redoGraphEdit() {
          const graph = activeGraphTab() && ensureGraphTabState(activeGraphTab());
          if (!graph?.redo?.length) return;
          graph.undo ||= [];
          graph.undo.push(graphRowsSnapshot(graph));
          restoreGraphRows(graph, graph.redo.pop());
          const container = document.querySelector('#graph-expression-rows');
          if (container) container._graphSignature = '';
          renderGraphWorkspace(activeGraphTab());
          drawGraphWorkspace(); scheduleGraphOutputRefresh(); saveDraft(); updateGraphHistoryButtons();
        }
        function addGraphRow(graph, afterIndex = graph.rows.length - 1, sourceInput = null) {
          if (!graph) return null;
          pushGraphUndo(graph);
          const next = { id: makeId(), latex: '' };
          graph.rows.splice(Math.max(0, afterIndex + 1), 0, next);
          const container = document.querySelector('#graph-expression-rows');
          if (container) container._graphSignature = '';
          renderGraphWorkspace(activeNoteTab());
          const input = document.querySelector(`#graph-expression-rows .graph-expression-row[data-row-id="${next.id}"] math-field`);
          transferGraphFocus(input, sourceInput);
          scheduleGraphOutputRefresh();
          saveDraft(); updateGraphHistoryButtons();
          return next;
        }
        function removeGraphRow(graph, rowId) {
          if (!graph) return;
          const index = graph.rows.findIndex(candidate => candidate.id === rowId);
          if (index < 0) return;
          pushGraphUndo(graph);
          graph.rows.splice(index, 1);
          if (!graph.rows.length) graph.rows.push({ id: makeId(), latex: '' });
          const container = document.querySelector('#graph-expression-rows');
          if (container) container._graphSignature = '';
          renderGraphWorkspace(activeNoteTab());
          drawGraphWorkspace(); scheduleGraphOutputRefresh(); saveDraft(); updateGraphHistoryButtons();
        }
        function moveGraphRow(graph, fromIndex, toIndex) {
          if (!graph || fromIndex === toIndex) return;
          if (fromIndex < 0 || fromIndex >= graph.rows.length) return;
          pushGraphUndo(graph);
          const [row] = graph.rows.splice(fromIndex, 1);
          graph.rows.splice(Math.max(0, Math.min(graph.rows.length, toIndex)), 0, row);
          const container = document.querySelector('#graph-expression-rows');
          if (container) container._graphSignature = '';
          renderGraphWorkspace(activeNoteTab());
          drawGraphWorkspace(); scheduleGraphOutputRefresh(); saveDraft(); updateGraphHistoryButtons();
          recordConsoleEntry('info', `Graph expression moved to line ${graph.rows.findIndex(candidate => candidate.id === row.id) + 1}`);
        }
        function attachGraphRowDrag(entry, typeButton, graph, row) {
          typeButton.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            event.preventDefault();
            const container = entry.parentElement;
            const draggedId = row.id;
            const startIndex = graph.rows.findIndex(candidate => candidate.id === draggedId);
            if (startIndex < 0) return;
            const startSnapshot = graphRowsSnapshot(graph);
            let lastIndex = startIndex;
            let lastPointerY = event.clientY;
            let edgeScrollFrame = 0;
            typeButton.setPointerCapture?.(event.pointerId);
            const markDragging = () => {
              container.querySelectorAll('.graph-expression-row').forEach(node => {
                node.classList.toggle('is-dragging', node.dataset.rowId === draggedId);
              });
            };
            const applySlot = clientY => {
              const nodes = [...container.querySelectorAll('.graph-expression-row')];
              // Insertion slot under the pointer: above the first row whose
              // midpoint is below it, otherwise at the end.
              let slot = nodes.length;
              for (let index = 0; index < nodes.length; index++) {
                const rect = nodes[index].getBoundingClientRect();
                if (clientY < rect.top + rect.height / 2) { slot = index; break; }
              }
              const currentIndex = graph.rows.findIndex(candidate => candidate.id === draggedId);
              const target = slot > currentIndex ? slot - 1 : slot;
              if (target === currentIndex || target === lastIndex) return;
              const [moved] = graph.rows.splice(currentIndex, 1);
              graph.rows.splice(Math.max(0, Math.min(graph.rows.length, target)), 0, moved);
              lastIndex = target;
              container._graphSignature = '';
              renderGraphWorkspace(activeNoteTab());
              markDragging();
              drawGraphWorkspace();
            };
            // While the pointer rests near the top or bottom edge, keep
            // scrolling the list so boxes far below come into reach.
            const edgeScrollTick = () => {
              edgeScrollFrame = 0;
              const bounds = container.getBoundingClientRect();
              let delta = 0;
              if (lastPointerY < bounds.top + 44) delta = -Math.min(26, (bounds.top + 44 - lastPointerY) / 2 + 6);
              else if (lastPointerY > bounds.bottom - 44) delta = Math.min(26, (lastPointerY - (bounds.bottom - 44)) / 2 + 6);
              if (!delta) return;
              const before = container.scrollTop;
              container.scrollTop += delta;
              if (container.scrollTop === before) return;
              applySlot(lastPointerY);
              edgeScrollFrame = requestAnimationFrame(edgeScrollTick);
            };
            markDragging();
            const onMove = moveEvent => {
              lastPointerY = moveEvent.clientY;
              applySlot(lastPointerY);
              if (!edgeScrollFrame) edgeScrollFrame = requestAnimationFrame(edgeScrollTick);
            };
            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
              if (edgeScrollFrame) cancelAnimationFrame(edgeScrollFrame);
              try { typeButton.releasePointerCapture?.(event.pointerId); } catch (_) {}
              container.querySelectorAll('.graph-expression-row.is-dragging').forEach(node => node.classList.remove('is-dragging'));
              const endIndex = graph.rows.findIndex(candidate => candidate.id === draggedId);
              if (endIndex !== startIndex) {
                graph.undo ||= []; graph.redo ||= [];
                if (graph.undo[graph.undo.length - 1] !== startSnapshot) graph.undo.push(startSnapshot);
                if (graph.undo.length > 60) graph.undo.shift();
                graph.redo = [];
                updateGraphHistoryButtons();
                scheduleGraphOutputRefresh(); saveDraft();
                recordConsoleEntry('info', `Graph expression moved to line ${endIndex + 1}`);
              }
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp, { once: true });
          });
        }
        function graphLabelToggle(row) {
          const labelWrap = document.createElement('label');
          labelWrap.className = 'graph-expression-label-toggle';
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox'; checkbox.checked = Boolean(row.label);
          const text = document.createElement('span'); text.textContent = 'Label';
          checkbox.addEventListener('change', () => {
            row.label = checkbox.checked;
            drawGraphWorkspace(); saveDraft();
          });
          labelWrap.append(checkbox, text);
          return labelWrap;
        }
        function updateGraphRowMeta(graph, row, entry) {
          const index = graph.rows.findIndex(candidate => candidate.id === row.id);
          if (index < 0) return;
          const info = graphRowKind(row, graph.rows.map(candidate => String(candidate.latex || '')));
          const color = row.color || graphRowColor(index);
          const typeButton = entry.querySelector('.graph-expression-type');
          const params = graphRowParameters(graph, index);
          const incompatible = params.length > GRAPH_PARAM_LIMIT;
          if (typeButton) {
            const iconKind = incompatible ? 'incompatible' : info.kind;
            typeButton.className = `graph-expression-type is-${iconKind}`;
            typeButton.replaceChildren(graphTypeIcon(iconKind, incompatible ? '#fa7e19' : info.kind === 'invalid' ? '#8a8f98' : color));
            typeButton.setAttribute('aria-label', incompatible ? 'Too many variables' : `${info.label} at line ${index + 1}`);
            typeButton.title = incompatible ? 'Too many variables to slide' : `Drag to reorder · ${info.label}`;
          }
          // Rebuild the slider stack when the expression's parameter letters change.
          const paramSignature = params.join(',');
          if (entry.dataset.paramSignature !== paramSignature) {
            entry.dataset.paramSignature = paramSignature;
            entry.querySelector('.graph-slider-list')?.remove();
            entry.classList.toggle('is-incompatible', incompatible);
            if (!incompatible && params.length) {
              const sliderList = document.createElement('div');
              sliderList.className = 'graph-slider-list';
              const onChanged = () => { drawGraphWorkspace(); scheduleGraphOutputRefresh(); scheduleDraftSave(300); };
              for (const name of params) sliderList.append(graphSliderElement(graph, name, onChanged));
              entry.querySelector('.graph-expression-body')?.append(sliderList);
            }
          }
          const body = entry.querySelector('.graph-expression-body');
          let extras = entry.querySelector('.graph-expression-extras');
          if (info.kind === 'points') {
            if (!extras) {
              extras = document.createElement('div'); extras.className = 'graph-expression-extras';
              body?.append(extras);
            }
            if (!extras.querySelector('.graph-expression-label-toggle')) extras.append(graphLabelToggle(row));
          } else if (extras) {
            extras.remove();
          }
        }
        function createGraphExpressionRow(tab, graph, row, container) {
          const entry = document.createElement('div');
          entry.className = 'graph-expression-row';
          entry.dataset.rowId = row.id;
          const index = graph.rows.findIndex(candidate => candidate.id === row.id);
          const color = row.color || graphRowColor(Math.max(0, index));
          const rowsLatex = graph.rows.map(candidate => String(candidate.latex || ''));
          const info = graphRowKind(row, rowsLatex);
          const gutter = document.createElement('div');
          gutter.className = 'graph-expression-gutter';
          const number = document.createElement('span');
          number.className = 'graph-expression-number';
          number.textContent = String(index + 1);
          const typeButton = document.createElement('button');
          typeButton.type = 'button';
          typeButton.className = `graph-expression-type is-${info.kind}`;
          typeButton.setAttribute('aria-label', `${info.label} at line ${index + 1}`);
          typeButton.title = `Drag to reorder · ${info.label}`;
          typeButton.append(graphTypeIcon(info.kind, info.kind === 'invalid' ? '#8a8f98' : color));
          gutter.append(number, typeButton);
          const body = document.createElement('div');
          body.className = 'graph-expression-body';
          const remove = document.createElement('button');
          remove.type = 'button'; remove.className = 'graph-expression-remove';
          remove.setAttribute('aria-label', `Remove line ${index + 1}`); remove.title = 'Remove';
          remove.textContent = '×';
          remove.addEventListener('click', () => removeGraphRow(graph, row.id));
          const input = document.createElement('math-field');
          input.className = 'graph-expression-input';
          input.setAttribute('math-virtual-keyboard-policy', 'manual');
          input.setAttribute('smart-mode', ''); input.setAttribute('smart-superscript', '');
          input.setAttribute('aria-label', `Expression line ${index + 1}`);
          input.value = row.latex || '';
          input.dataset.rowIndex = String(index);
          input.addEventListener('input', () => {
            row.latex = input.value || '';
            updateGraphRowMeta(graph, row, entry);
            scheduleGraphWorkspaceDraw();
            scheduleGraphOutputRefresh();
            saveDraft();
          });
          input.addEventListener('focus', () => entry.classList.add('is-focused'));
          input.addEventListener('blur', () => entry.classList.remove('is-focused'));
          input.addEventListener('pointerdown', () => { pendingGraphFocus = null; }, true);
          input.addEventListener('keydown', event => {
            if (event.metaKey || event.ctrlKey) {
              const key = (event.key || '').toLowerCase();
              if (key === 'z') { event.preventDefault(); event.stopPropagation(); if (event.shiftKey) redoGraphEdit(); else undoGraphEdit(); return; }
              if (key === 'y') { event.preventDefault(); event.stopPropagation(); redoGraphEdit(); return; }
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault(); event.stopPropagation();
              const inputs = [...container.querySelectorAll('math-field')];
              // While the previous jump's focus is still being applied,
              // anchor on its target so held/repeated arrows keep advancing.
              const anchor = pendingGraphFocus && pendingGraphFocus.isConnected && inputs.includes(pendingGraphFocus)
                ? pendingGraphFocus : input;
              const position = inputs.indexOf(anchor);
              const next = inputs[position + (event.key === 'ArrowDown' ? 1 : -1)];
              if (next) { pendingGraphFocus = next; transferGraphFocus(next, input); }
              return;
            }
            if (event.key !== 'Enter') return;
            event.preventDefault(); event.stopPropagation();
            const from = graph.rows.findIndex(candidate => candidate.id === row.id);
            if (from < 0) return;
            // Jump into the next empty box; only create one when every box
            // after this line already has content.
            const emptyAfter = graph.rows.findIndex((candidate, candidateIndex) => candidateIndex > from && !String(candidate.latex || '').trim());
            if (emptyAfter >= 0) {
              const target = container.querySelectorAll('math-field')[emptyAfter];
              pendingGraphFocus = target;
              transferGraphFocus(target, input);
              return;
            }
            // Insert just the new box so the current field (and its caret,
            // selection and undo history) survives the Enter.
            pushGraphUndo(graph);
            const next = { id: makeId(), latex: '' };
            graph.rows.splice(from + 1, 0, next);
            container._graphSignature = '';
            const nextEntry = createGraphExpressionRow(tab, graph, next, container);
            entry.after(nextEntry);
            renumberGraphExpressionRows(container, graph);
            scheduleGraphOutputRefresh(); saveDraft(); updateGraphHistoryButtons();
            transferGraphFocus(nextEntry.querySelector('math-field'), input);
          }, true);
          body.append(remove, input);
          // Data rows can show a label toggle, like Desmos.
          if (info.kind === 'points') {
            const extras = document.createElement('div');
            extras.className = 'graph-expression-extras';
            extras.append(graphLabelToggle(row));
            body.append(extras);
          }
          const params = graphRowParameters(graph, index);
          entry.dataset.paramSignature = params.join(',');
          if (params.length > GRAPH_PARAM_LIMIT) {
            entry.classList.add('is-incompatible');
            typeButton.className = 'graph-expression-type is-incompatible';
            typeButton.replaceChildren(graphTypeIcon('incompatible', '#fa7e19'));
            typeButton.setAttribute('aria-label', 'Too many variables');
            typeButton.title = 'Too many variables to slide';
          } else if (params.length) {
            const sliderList = document.createElement('div');
            sliderList.className = 'graph-slider-list';
            const onChanged = () => { drawGraphWorkspace(); scheduleGraphOutputRefresh(); scheduleDraftSave(300); };
            for (const name of params) sliderList.append(graphSliderElement(graph, name, onChanged));
            body.append(sliderList);
          }
          attachGraphRowDrag(entry, typeButton, graph, row);
          entry.append(gutter, body);
          return entry;
        }
        function renderGraphWorkspace(tab) {
          const graph = ensureGraphTabState(tab);
          const container = document.querySelector('#graph-expression-rows');
          if (!graph || !container) return;
          const signature = graph.rows.map(row => `${row.id}:${row.label ? 1 : 0}:${row.latex}`).join('|');
          if (container._graphTabId === tab.id && container._graphSignature === signature) return;
          container._graphTabId = tab.id;
          container._graphSignature = signature;
          container.replaceChildren(...graph.rows.map(row => createGraphExpressionRow(tab, graph, row, container)));
          updateGraphHistoryButtons();
        }
        function renumberGraphExpressionRows(container, graph) {
          [...container.querySelectorAll('.graph-expression-row')].forEach((node, index) => {
            node.dataset.rowId = graph.rows[index]?.id || node.dataset.rowId;
            const number = node.querySelector('.graph-expression-number');
            if (number) number.textContent = String(index + 1);
            const input = node.querySelector('math-field');
            if (input) input.setAttribute('aria-label', `Expression line ${index + 1}`);
            const remove = node.querySelector('.graph-expression-remove');
            if (remove) remove.setAttribute('aria-label', `Remove line ${index + 1}`);
          });
        }
        let pendingGraphFocus = null;
        let graphWorkspaceDrawFrame = 0;
        function scheduleGraphWorkspaceDraw() {
          if (graphWorkspaceDrawFrame) return;
          // Redraw at the display rate so zooming follows the pointer
          // smoothly; the classification model is cached between frames.
          graphWorkspaceDrawFrame = requestAnimationFrame(() => { graphWorkspaceDrawFrame = 0; drawGraphWorkspace(); });
        }
        let graphOutputRefreshTimer = 0;
        function scheduleGraphOutputRefresh() {
          if (graphOutputRefreshTimer) return;
          graphOutputRefreshTimer = window.setTimeout(() => { graphOutputRefreshTimer = 0; if (tabKind(activeNoteTab()) === 'graph') refreshIdePanels(); }, 180);
        }
        // Rows may use extra parameters (y=m+\sin m). For previews and line
        // markers, treat undefined single letters as parameters with a
        // default value so they can still be graphed.
        // Note definitions (`let x=2` blocks, saved x==2 assignments) that
        // apply while graphing the note.
        function noteGraphDefinitions(rows) {
          const values = new Map();
          const definitionRows = new Set();
          try {
            const state = currentVariableState(rows);
            for (const [name, def] of state.activeByVariable) values.set(name, def.value);
            for (const def of state.definitions) definitionRows.add(def.rowIndex);
          } catch (_) {}
          return { values, definitionRows };
        }
        function defaultGraphParams(rows) {
          // A defined letter is replaced by its value. For rows written with
          // no x or y, the graph roles pick the axis variable and give the
          // remaining letters a default slider value. Rows that already use
          // x keep the old behaviour: x is the axis variable, and once x is
          // defined another letter may take its place (m in y=mx+1).
          const { values } = noteGraphDefinitions(rows);
          const xDefined = values.has('x');
          const params = {};
          const mapped = new Set();
          const assign = (letter, value) => {
            if (mapped.has(letter)) return;
            params[letter] = { value };
            mapped.add(letter);
          };
          for (const [letter, value] of values) assign(letter, `\\left(${value}\\right)`);
          for (const row of rows || []) {
            const roles = globalThis.MathNoteGraphLine?.variableRoles?.(String(row || '')) || null;
            if (!roles) continue;
            if (roles.hasX || roles.hasY) {
              // y = f(t): t is the independent axis even though y is present.
              if (!roles.hasX && roles.hasY && roles.independent && roles.independent !== 'x') assign(roles.independent, 'x');
              continue;
            }
            if (roles.subject) assign(roles.subject, 'y');
            if (roles.independent) assign(roles.independent, 'x');
            for (const letter of roles.parameters) assign(letter, '1');
          }
          for (const letter of 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ') {
            if (letter.toLowerCase() === 'y') continue;
            if (mapped.has(letter)) continue;
            if (xDefined || letter === 'x') assign(letter, 'x');
          }
          return params;
        }
        // Letters that still have no meaning after substitution: they would
        // make the graph engine guess, so the row is not graphable.
        function undefinedGraphLetters(text, rows) {
          const functions = mathliveAdapter.readFunctionContext(rows || [], globalThis.MathNoteMathEngine) || {};
          const cleaned = String(text || '')
            .replace(/\\(?:left|right)\b/g, '')
            .replace(/\\(?:sin|cos|tan|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp|sqrt|abs|min|max|det|gcd|lcm)\b/g, '')
            .replace(/\\(?:text|mathrm|mathit|mathbf|mathsf|mathtt|operatorname)\s*\{[^{}]*\}/g, '')
            .replace(/\\[A-Za-z]+/g, '');
          return [...new Set(cleaned.match(/[A-Za-z]/g) || [])]
            .filter(letter => !['x', 'y', 'e'].includes(letter) && !functions[letter]);
        }
        // `x` (or another defined variable) on the left of `=` is a constant,
        // so the row is a constraint, not a curve to plot.
        function graphRowHasDefinedSubject(source, values) {
          const match = String(source || '').replace(/\\left|\\right/g, '').match(/^\s*([A-Za-z])\s*=/);
          return Boolean(match && values.has(match[1]));
        }
        // Letters typed without a backslash (`sinm`, `cos2x`, `sqrtx`) are
        // repaired into real LaTeX commands before letters become variables.
        function repairBareFunctionNames(source) {
          const names = 'arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|ln|log|exp|sqrt|abs';
          const pattern = new RegExp(`(^|[^\\\\A-Za-z])(${names})(?=[A-Za-z0-9(\\\\])`, 'g');
          return String(source || '').replace(pattern, (match, prefix, name) => `${prefix}\\${name} `);
        }
        function normalizeGraphLetters(source) {
          // `a=\sin m` is graphed like `y=\sin x`: a leading single-letter
          // subject other than x becomes y.
          return String(source || '').replace(/^\s*([A-Za-z])\s*=/, (match, letter) => letter.toLowerCase() === 'x' ? match : 'y=');
        }
        // Greek theta is an ordinary graphing variable, just like x. The
        // leading space keeps `\sin\theta` from becoming the unknown command
        // `\sinx`.
        function graphLatexAliases(source) {
          return String(source || '').replace(/\\theta(?![A-Za-z])/g, ' x');
        }
        function graphWorkspaceModel(graph) {
          const rows = graph.rows.map(row => String(row.latex || ''));
          const substitutedRows = rows.map(source => substituteGraphParams(graphLatexAliases(source), graph.params));
          const functions = [], dataSets = [];
          rows.forEach((source, index) => {
            const text = substitutedRows[index].trim();
            if (!text) return;
            let classified = null;
            try { classified = classifyGraphText(text, substitutedRows, 'radians'); } catch (_) { classified = null; }
            // `expr = y` is plotted as an implicit relation by the classifier,
            // but for intersections it behaves exactly like y = expr. Retry as
            // an explicit function when the left side does not use y itself.
            const explicitY = text.match(/^([\s\S]+?)=\s*y$/);
            if (classified?.status === 'ok' && explicitY && !/(^|[^A-Za-z\\\\])y([^A-Za-z]|$)/.test(explicitY[1])
              && (classified.functions || []).length && classified.functions.every(fn => fn.mode === 'implicit')) {
              try {
                const reclassified = classifyGraphText(`y=${explicitY[1]}`, substitutedRows, 'radians');
                if (reclassified?.status === 'ok' && (reclassified.functions || []).some(fn => fn.mode !== 'implicit')) classified = reclassified;
              } catch (_) {}
            }
            if (classified?.status !== 'ok') return;
            const color = graph.rows[index].color || graphRowColor(index);
            (classified.functions || []).forEach(fn => functions.push({ ...fn, color }));
            (classified.dataSets || []).forEach(set => dataSets.push({ ...set, color, showLabel: Boolean(graph.rows[index].label) }));
          });
          return { functions, dataSets };
        }
        let graphPlotCache = { tabId: null, signature: '', model: null };
        function graphPlotSignature(graph) {
          const params = Object.entries(graph.params || {}).map(([name, state]) => `${name}:${state?.value}:${state?.step}`).join(',');
          return graph.rows.map(row => `${row.latex}\u0001${row.label ? 1 : 0}\u0001${row.color || ''}`).join('\u0002') + `\u0003${params}`;
        }
        let graphIntersectionTimer = 0;
        function hidePointPopover() {
          const popover = document.querySelector('#graph-point-popover');
          if (popover) popover.hidden = true;
        }
        function drawGraphWorkspace(showIntersections = false) {
          hidePointPopover();
          const tab = activeNoteTab();
          if (tabKind(tab) !== 'graph') return;
          const graph = ensureGraphTabState(tab);
          const canvas = document.querySelector('#graph-workspace-canvas');
          const panel = canvas?.parentElement;
          if (!graph || !canvas || !panel) return;
          const rect = panel.getBoundingClientRect();
          if (rect.width < 2 || rect.height < 2) return;
          const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
          const width = Math.max(1, Math.round(rect.width)), height = Math.max(1, Math.round(rect.height));
          const deviceWidth = Math.round(width * pixelRatio), deviceHeight = Math.round(height * pixelRatio);
          if (canvas.width !== deviceWidth) canvas.width = deviceWidth;
          if (canvas.height !== deviceHeight) canvas.height = deviceHeight;
          canvas.style.width = `${width}px`;
          canvas.style.height = `${height}px`;
          // Classification (compute-engine parsing) is the expensive part, so
          // only redo it when the expressions actually change. Zooming and
          // panning redraw from the cached model and stay smooth.
          const signature = graphPlotSignature(graph);
          if (graphPlotCache.tabId !== tab.id || graphPlotCache.signature !== signature) {
            graphPlotCache = { tabId: tab.id, signature, model: graphWorkspaceModel(graph) };
          }
          const { functions, dataSets } = graphPlotCache.model;
          plotGraph(canvas, { functions, dataSets, range: graph.range, pixelRatio, intersections: showIntersections, appearance: { grid: true, labels: true, padding: 0 } });
          if (!showIntersections) {
            // Intersection dots are expensive to find, so only compute them
            // once the view has settled.
            window.clearTimeout(graphIntersectionTimer);
            graphIntersectionTimer = window.setTimeout(() => { graphIntersectionTimer = 0; drawGraphWorkspace(true); }, 180);
          }
        }
        function zoomGraphWorkspace(factor, anchor = null, { draw = true } = {}) {
          const tab = activeNoteTab();
          if (tabKind(tab) !== 'graph') return;
          const graph = ensureGraphTabState(tab);
          if (!graph) return;
          const range = graph.range;
          // Keep the point under the cursor at the same screen position:
          // zooming in dives into it, zooming out lets the center drift
          // toward it, exactly like Desmos.
          const fx = anchor ? (anchor.x - range.xmin) / (range.xmax - range.xmin) : 0.5;
          const fy = anchor ? (range.ymax - anchor.y) / (range.ymax - range.ymin) : 0.5;
          const width = Math.max(1e-6, (range.xmax - range.xmin) * factor);
          const height = Math.max(1e-6, (range.ymax - range.ymin) * factor);
          const xmin = (anchor?.x ?? (range.xmin + range.xmax) / 2) - fx * width;
          const ymax = (anchor?.y ?? (range.ymin + range.ymax) / 2) + fy * height;
          graph.range = { xmin, xmax: xmin + width, ymin: ymax - height, ymax };
          if (draw) drawGraphWorkspace(); else scheduleGraphWorkspaceDraw();
          scheduleDraftSave(400);
        }
        function panGraphWorkspace(dxPixels, dyPixels) {
          const tab = activeNoteTab();
          if (tabKind(tab) !== 'graph') return;
          const graph = ensureGraphTabState(tab);
          const canvas = document.querySelector('#graph-workspace-canvas');
          if (!graph || !canvas) return;
          const range = graph.range;
          const dx = dxPixels / Math.max(1, canvas.clientWidth || canvas.width) * (range.xmax - range.xmin);
          const dy = dyPixels / Math.max(1, canvas.clientHeight || canvas.height) * (range.ymax - range.ymin);
          graph.range = { xmin: range.xmin - dx, xmax: range.xmax - dx, ymin: range.ymin + dy, ymax: range.ymax + dy };
          scheduleGraphWorkspaceDraw(); scheduleDraftSave(500);
        }
        // ---- Quick graph popup opened from graphable note line numbers ----
        const quickGraphPopup = document.querySelector('#quick-graph-popup');
        const quickGraphCanvas = document.querySelector('#quick-graph-canvas');
        const quickGraphClose = document.querySelector('#quick-graph-close');
        let quickGraphState = null;
        let graphableSelection = new Set();
        function openQuickGraph(rowIndexes) {
          const indexes = (Array.isArray(rowIndexes) ? rowIndexes : [rowIndexes])
            .map(Number).filter(index => Number.isInteger(index) && index >= 0);
          if (!indexes.length) return;
          const documentState = mathliveAdapter.readDocument(field);
          if (documentState.status !== 'ok') return;
          const rows = documentState.rows;
          const angleUnit = document.querySelector('#graph-angle-unit')?.value || 'radians';
          const params = defaultGraphParams(rows);
          const substitutedRows = rows.map(row => substituteGraphParams(graphLatexAliases(normalizeGraphLetters(repairBareFunctionNames(String(row || '')))), params));
          const { values: graphDefinitions, definitionRows } = noteGraphDefinitions(rows);
          const functions = [], dataSets = [];
          for (const rowIndex of [...new Set(indexes)].sort((a, b) => a - b)) {
            const source = String(rows[rowIndex] || '').trim();
            if (!source) continue;
            // A row that defines a variable is not a curve, and a row whose
            // subject is a defined constant (x=y+1 with x=2) is a constraint.
            if (definitionRows.has(rowIndex) || graphRowHasDefinedSubject(source, graphDefinitions)) continue;
            if (undefinedGraphLetters(substitutedRows[rowIndex], rows).length) continue;
            let classified = null;
            try { classified = classifyGraphText(substitutedRows[rowIndex], substitutedRows, angleUnit); } catch (_) { classified = null; }
            if (classified?.status !== 'ok') continue;
            const color = graphRowColor(rowIndex);
            (classified.functions || []).forEach(fn => functions.push({ ...fn, color }));
            (classified.dataSets || []).forEach(set => dataSets.push({ ...set, color }));
          }
          if (!functions.length && !dataSets.length) return;
          quickGraphState = { rowIndexes: indexes, functions, dataSets, range: { xmin: -10, xmax: 10, ymin: -10, ymax: 10 } };
          if (quickGraphPopup) quickGraphPopup.hidden = false;
          document.body.classList.add('quick-graph-open');
          requestAnimationFrame(() => { drawQuickGraph(); try { quickGraphCanvas?.focus?.(); } catch (_) {} });
        }
        function refreshQuickGraph() {
          if (!quickGraphState) return;
          const documentState = mathliveAdapter.readDocument(field);
          if (documentState.status !== 'ok') return;
          const rows = documentState.rows;
          const angleUnit = document.querySelector('#graph-angle-unit')?.value || 'radians';
          const params = defaultGraphParams(rows);
          const substitutedRows = rows.map(row => substituteGraphParams(graphLatexAliases(normalizeGraphLetters(repairBareFunctionNames(String(row || '')))), params));
          const { values: graphDefinitions, definitionRows } = noteGraphDefinitions(rows);
          const functions = [], dataSets = [];
          for (const rowIndex of quickGraphState.rowIndexes || []) {
            const source = String(rows[rowIndex] || '').trim();
            if (!source) continue;
            if (definitionRows.has(rowIndex) || graphRowHasDefinedSubject(source, graphDefinitions)) continue;
            if (undefinedGraphLetters(substitutedRows[rowIndex], rows).length) continue;
            let classified = null;
            try { classified = classifyGraphText(substitutedRows[rowIndex], substitutedRows, angleUnit); } catch (_) { classified = null; }
            if (classified?.status !== 'ok') continue;
            const color = graphRowColor(rowIndex);
            (classified.functions || []).forEach(fn => functions.push({ ...fn, color }));
            (classified.dataSets || []).forEach(set => dataSets.push({ ...set, color }));
          }
          quickGraphState.functions = functions;
          quickGraphState.dataSets = dataSets;
          drawQuickGraph();
        }
        function closeQuickGraph() {
          if (quickGraphPopup?.hidden) return;
          quickGraphState = null;
          if (quickGraphPopup) quickGraphPopup.hidden = true;
          document.body.classList.remove('quick-graph-open');
        }
        function drawQuickGraph() {
          if (!quickGraphState || !quickGraphCanvas) return;
          const rect = quickGraphCanvas.getBoundingClientRect();
          if (rect.width < 2 || rect.height < 2) return;
          const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
          const width = Math.max(1, Math.round(rect.width)), height = Math.max(1, Math.round(rect.height));
          if (quickGraphCanvas.width !== Math.round(width * pixelRatio)) quickGraphCanvas.width = Math.round(width * pixelRatio);
          if (quickGraphCanvas.height !== Math.round(height * pixelRatio)) quickGraphCanvas.height = Math.round(height * pixelRatio);
          plotGraph(quickGraphCanvas, {
            functions: quickGraphState.functions,
            dataSets: quickGraphState.dataSets,
            range: quickGraphState.range,
            pixelRatio,
            appearance: { grid: true, labels: true, padding: 0 }
          });
        }
        function zoomQuickGraph(factor, anchor = null) {
          if (!quickGraphState) return;
          const range = quickGraphState.range;
          const fx = anchor ? (anchor.x - range.xmin) / (range.xmax - range.xmin) : 0.5;
          const fy = anchor ? (range.ymax - anchor.y) / (range.ymax - range.ymin) : 0.5;
          const width = Math.max(1e-6, (range.xmax - range.xmin) * factor);
          const height = Math.max(1e-6, (range.ymax - range.ymin) * factor);
          const xmin = (anchor?.x ?? (range.xmin + range.xmax) / 2) - fx * width;
          const ymax = (anchor?.y ?? (range.ymin + range.ymax) / 2) + fy * height;
          quickGraphState.range = { xmin, xmax: xmin + width, ymin: ymax - height, ymax };
          drawQuickGraph();
        }
        // Keyboard zoom always keeps the origin in the middle of the window.
        function zoomQuickGraphCentered(factor) {
          if (!quickGraphState) return;
          const range = quickGraphState.range;
          const width = Math.max(1e-6, (range.xmax - range.xmin) * factor);
          const height = Math.max(1e-6, (range.ymax - range.ymin) * factor);
          quickGraphState.range = { xmin: -width / 2, xmax: width / 2, ymin: -height / 2, ymax: height / 2 };
          drawQuickGraph();
        }
        if (quickGraphCanvas) {
          quickGraphCanvas.setAttribute('tabindex', '0');
          quickGraphCanvas.addEventListener('wheel', event => {
            if (!quickGraphState) return;
            event.preventDefault();
            const rect = quickGraphCanvas.getBoundingClientRect();
            const range = quickGraphState.range;
            const x = range.xmin + (event.clientX - rect.left) / Math.max(1, rect.width) * (range.xmax - range.xmin);
            const y = range.ymax - (event.clientY - rect.top) / Math.max(1, rect.height) * (range.ymax - range.ymin);
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
            const deltaY = (event.deltaY || 0) * unit;
            if (!deltaY) return;
            zoomQuickGraph(Math.exp(-Math.max(-100, Math.min(100, deltaY)) * 0.0016), { x, y });
          }, { passive: false });
          quickGraphCanvas.addEventListener('contextmenu', event => event.preventDefault());
          let dragState = null;
          quickGraphCanvas.addEventListener('pointerdown', event => {
            if (event.button !== 0 && event.button !== 2) return;
            dragState = { x: event.clientX, y: event.clientY };
            quickGraphCanvas.setPointerCapture?.(event.pointerId);
            quickGraphCanvas.classList.add('is-panning');
          });
          quickGraphCanvas.addEventListener('pointermove', event => {
            if (!dragState || !quickGraphState) return;
            const rect = quickGraphCanvas.getBoundingClientRect();
            const range = quickGraphState.range;
            const dx = (event.clientX - dragState.x) / Math.max(1, rect.width) * (range.xmax - range.xmin);
            const dy = (event.clientY - dragState.y) / Math.max(1, rect.height) * (range.ymax - range.ymin);
            quickGraphState.range = { xmin: range.xmin - dx, xmax: range.xmax - dx, ymin: range.ymin + dy, ymax: range.ymax + dy };
            dragState = { x: event.clientX, y: event.clientY };
            drawQuickGraph();
          });
          const endQuickDrag = event => {
            if (!dragState) return;
            dragState = null;
            quickGraphCanvas.classList.remove('is-panning');
            try { quickGraphCanvas.releasePointerCapture?.(event.pointerId); } catch (_) {}
          };
          quickGraphCanvas.addEventListener('pointerup', endQuickDrag);
          quickGraphCanvas.addEventListener('pointercancel', endQuickDrag);
        }
        quickGraphClose?.addEventListener('click', closeQuickGraph);
        document.querySelector('#quick-graph-zoom-in')?.addEventListener('click', () => zoomQuickGraph(0.8));
        document.querySelector('#quick-graph-zoom-out')?.addEventListener('click', () => zoomQuickGraph(1.25));
        quickGraphPopup?.addEventListener('pointerdown', event => { if (event.target === quickGraphPopup) closeQuickGraph(); });
        document.addEventListener('keydown', event => {
          // These keys belong to the quick graph only while it is open.
          if (!quickGraphState) return;
          if (event.key === 'Escape' || event.key === ' ') {
            event.preventDefault(); event.stopImmediatePropagation();
            closeQuickGraph();
            return;
          }
          if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
          // QWERTY: `=` zooms in, `-` zooms out (no shift needed).
          if (event.key === '=') { event.preventDefault(); event.stopImmediatePropagation(); zoomQuickGraphCentered(0.8); }
          else if (event.key === '-') { event.preventDefault(); event.stopImmediatePropagation(); zoomQuickGraphCentered(1.25); }
        }, true);
        window.addEventListener('resize', () => { if (quickGraphState) drawQuickGraph(); });

        // Accent line numbers for note rows that can be graphed.
        const noteLineGutter = document.querySelector('#note-line-numbers');
        function graphableLineIndexes() {
          const documentState = mathliveAdapter.readDocument(field);
          if (documentState.status !== 'ok') return [];
          const rows = documentState.rows;
          const angleUnit = document.querySelector('#graph-angle-unit')?.value || 'radians';
          const indexes = [];
          const params = defaultGraphParams(rows);
          const substitutedRows = rows.map(row => substituteGraphParams(graphLatexAliases(normalizeGraphLetters(repairBareFunctionNames(String(row || '')))), params));
          const { values: graphDefinitions, definitionRows } = noteGraphDefinitions(rows);
          rows.forEach((row, index) => {
            const text = String(row || '').trim();
            if (!text) return;
            // A row that is only prose is not graphable, even if the
            // classifier manages to parse a stray symbol out of it.
            const withoutText = text.replace(/\\(?:text|textrm|textnormal|textbf|textit|mathrm|mathit|operatorname)\s*\{[^{}]*\}/g, '').replace(/\\[A-Za-z]+/g, '').replace(/[{}\s]/g, '');
            if (!withoutText) return;
            if (definitionRows.has(index) || graphRowHasDefinedSubject(text, graphDefinitions)) return;
            if (undefinedGraphLetters(substitutedRows[index], rows).length) return;
            let classified = null;
            try { classified = classifyGraphText(substitutedRows[index], substitutedRows, angleUnit); } catch (_) { classified = null; }
            if (classified?.status === 'ok' && ((classified.functions || []).length || (classified.dataSets || []).length)) indexes.push(index);
          });
          return indexes;
        }
        // Tint the selected note rows by styling MathLive's rendered row
        // elements in place: no extra DOM, so line numbering cannot shift.
        function applyLineSelectionTint() {
          const root = field.shadowRoot;
          if (!root) return;
          const rowCount = mathliveAdapter.readDocument(field).rows?.length || 0;
          if (!rowCount) return;
          const selectors = '.ML__mtable.ML__multiline_environment, .ML__mtable.ML__align_environment, .ML__mtable.ML__gather_environment, .ML__mtable.ML__eqnarray_environment';
          let list = null;
          for (const table of root.querySelectorAll(selectors)) {
            const columns = [...table.children].filter(child => [...child.classList].some(name => name.startsWith('col-align-')));
            for (const column of columns) {
              const candidates = [...column.querySelectorAll('.ML__vlist')]
                .filter(item => item.children.length === rowCount)
                .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
              if (candidates[0]) { list = candidates[0]; break; }
            }
            if (list) break;
          }
          if (!list) return;
          [...list.children].forEach((child, index) => {
            const selected = graphableSelection.has(index);
            child.style.background = selected ? 'rgba(255, 214, 10, .16)' : '';
            child.style.borderRadius = selected ? '3px' : '';
          });
        }
        function annotateNoteLineNumbers() {
          if (!noteLineGutter || document.body.classList.contains('home-active')) return;
          const labels = [...noteLineGutter.querySelectorAll('.note-line-number')];
          if (!labels.length) return;
          const graphable = new Set(graphableLineIndexes());
          for (const index of [...graphableSelection]) if (!graphable.has(index)) graphableSelection.delete(index);
          labels.forEach((label, index) => {
            const isGraphable = graphable.has(index);
            label.classList.toggle('is-graphable', isGraphable);
            label.classList.toggle('is-selected', graphableSelection.has(index));
            if (isGraphable) {
              label.setAttribute('role', 'button');
              label.setAttribute('tabindex', '0');
              label.setAttribute('title', graphableSelection.has(index) ? 'Open combined graph for the selected lines' : 'Select line for graphing');
              label.setAttribute('aria-label', graphableSelection.has(index) ? `Open combined graph including line ${index + 1}` : `Select line ${index + 1} for graphing`);
              label.dataset.line = String(index);
            } else {
              label.removeAttribute('role'); label.removeAttribute('tabindex'); label.removeAttribute('title'); label.removeAttribute('aria-label');
              delete label.dataset.line;
            }
          });
          applyLineSelectionTint();
        }
        if (noteLineGutter) {
          const activateLine = index => {
            if (!Number.isInteger(index)) return;
            // Left click graphs the line; when lines were right-click
            // selected, it graphs all of them together.
            const rowsToGraph = graphableSelection.has(index)
              ? [...graphableSelection].sort((a, b) => a - b)
              : [index];
            graphableSelection.clear();
            annotateNoteLineNumbers();
            openQuickGraph(rowsToGraph);
          };
          noteLineGutter.addEventListener('contextmenu', event => {
            const label = event.target.closest?.('.note-line-number.is-graphable');
            if (!label) return;
            event.preventDefault();
            const index = Number(label.dataset.line);
            if (graphableSelection.has(index)) graphableSelection.delete(index);
            else graphableSelection.add(index);
            annotateNoteLineNumbers();
          });
          noteLineGutter.addEventListener('click', event => {
            const label = event.target.closest?.('.note-line-number.is-graphable');
            if (label) { activateLine(Number(label.dataset.line)); return; }
            if (event.target.closest?.('.note-line-number')) return;
            // Clicking the empty gutter margin selects the line.
            const rect = noteLineGutter.getBoundingClientRect();
            const y = event.clientY - rect.top;
            let best = -1, bestDistance = Infinity;
            [...noteLineGutter.querySelectorAll('.note-line-number')].forEach((item, index) => {
              const top = parseFloat(item.style.top) || 0;
              const distance = Math.abs(top - y);
              if (distance < bestDistance) { bestDistance = distance; best = index; }
            });
            if (best < 0 || bestDistance > 40) return;
            if (graphableSelection.has(best)) graphableSelection.delete(best);
            else graphableSelection.add(best);
            annotateNoteLineNumbers();
          });
          noteLineGutter.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            const label = event.target.closest?.('.note-line-number.is-graphable');
            if (!label) return;
            event.preventDefault();
            activateLine(Number(label.dataset.line));
          });
          document.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !graphableSelection.size || quickGraphState) return;
            graphableSelection.clear();
            annotateNoteLineNumbers();
          }, true);
          if (typeof MutationObserver === 'function') {
            new MutationObserver(() => annotateNoteLineNumbers()).observe(noteLineGutter, { childList: true });
          }
        }

        function setOutputTab(name) {
          const allowed = ['latex', 'graph', 'autosolve', 'variables', 'console', 'functions'];
          activeOutputTab = allowed.includes(name) ? name : 'latex';
          document.querySelectorAll('[data-output-tab]').forEach(button => button.setAttribute('aria-selected', String(button.dataset.outputTab === activeOutputTab)));
          window.clearTimeout(ideRefreshTimer);
          ideRefreshTimer = 0;
          refreshIdePanels();
        }
        let idePreviewSource = null;
        function renderLatexPreview(container, rows) {
          const displayRows = rows.map(row => mathliveAdapter.stripAutosolveAnswerMarkers(row || ''));
          const key = `${displayRows.length}\u0000${displayRows.join('\u0001')}`;
          if (container._previewKey === key && Array.isArray(container._previewRows) && container._previewRows.length === displayRows.length) return;
          const previous = Array.isArray(container._previewRows) ? container._previewRows : [];
          const nextRows = [];
          displayRows.forEach((row, index) => {
            let entry = previous[index];
            if (!entry || entry.line.dataset.previewMode !== 'latex-source') {
              const line = document.createElement('div'); line.className = 'ide-latex-row'; line.dataset.previewMode = 'latex-source';
              const gutter = document.createElement('button'); gutter.type = 'button'; gutter.className = 'ide-latex-line-number ide-latex-gutter-button';
              const code = document.createElement('code'); code.className = 'ide-latex-code'; code.dir = 'ltr';
              const copyButton = document.createElement('button'); copyButton.type = 'button'; copyButton.className = 'ide-latex-copy-button'; copyButton.textContent = 'Copy';
              line.append(gutter, code, copyButton);
              entry = { line, gutter, code, copyButton, text: null };
              gutter.addEventListener('click', () => jumpToNoteLine(Number(gutter.dataset.line) || index + 1));
              copyButton.addEventListener('click', () => { void copyTextToClipboard(entry.text || ''); });
            }
            nextRows.push(entry);
            entry.gutter.textContent = String(index + 1);
            entry.gutter.dataset.line = String(index + 1);
            entry.gutter.setAttribute('aria-label', `Go to line ${index + 1}`);
            entry.gutter.title = `Go to line ${index + 1}`;
            entry.copyButton?.setAttribute('aria-label', `Copy LaTeX for line ${index + 1}`);
            if (entry.text !== row) {
              entry.text = row;
              const trimmed = row.trim();
              // Each main-notepad row is one LaTeX math line. Display the
              // actual LaTeX source instead of wrapping it in MathLive fields.
              entry.code.textContent = trimmed || '\\text{}';
              entry.line.dataset.empty = trimmed ? 'false' : 'true';
              entry.code.setAttribute('aria-label', trimmed ? `Line ${index + 1} LaTeX` : `Line ${index + 1} empty`);
            }
          });
          container.replaceChildren(...nextRows.map(entry => entry.line));
          container._previewRows = nextRows;
          container._previewKey = key;
        }
        function createIdeGraphWorkspace() {
          const view = document.createElement('div');
          view.className = 'ide-generated-view ide-graph-workspace';
          const graphCanvasWrap = document.createElement('div');
          graphCanvasWrap.className = 'ide-graph-canvas-wrap';
          const canvas = document.createElement('canvas');
          canvas.className = 'ide-graph-canvas'; canvas.width = 1200; canvas.height = 520;
          canvas.setAttribute('aria-label', 'Preview graph of equations in this subset');
          graphCanvasWrap.append(canvas);
          view.append(graphCanvasWrap);
          view._graphModel = { functions: [], dataSets: [] };
          view._graphDraw = () => {
            const model = view._graphModel;
            const rect = graphCanvasWrap.getBoundingClientRect();
            const width = Math.max(1, Math.round(rect.width)); const height = Math.max(1, Math.round(rect.height));
            if (rect.width < 2 || rect.height < 2) return;
            const sizeKey = `${width}x${height}`;
            if (view._graphDrawnModel === model && view._graphDrawnSize === sizeKey) return;
            if (canvas.width !== width) canvas.width = width;
            if (canvas.height !== height) canvas.height = height;
            view._graphDrawnModel = model; view._graphDrawnSize = sizeKey;
            // Preview-only: keep the canvas visible with a quiet grid, no
            // axis numbers/labels, and no empty-state message.
            plotGraph(canvas, { functions: model.functions, dataSets: model.dataSets, range: { xmin: -10, xmax: 10, ymin: -10, ymax: 10 }, appearance: { grid: true, labels: false } });
          };
          if (typeof ResizeObserver === 'function') {
            view._graphResizeObserver = new ResizeObserver(() => view._graphDraw());
            view._graphResizeObserver.observe(graphCanvasWrap);
          }
          return view;
        }
        function updateIdeGraphWorkspace(view, rows) {
          const functions = []; const dataSets = [];
          const graphSources = rows.filter(Boolean);
          const angleUnit = document.querySelector('#graph-angle-unit')?.value || 'radians';
          const graphLine = globalThis.MathNoteGraphLine;
          const classifyOptions = graphLine ? graphClassifyOptions(rows, angleUnit) : null;
          graphSources.forEach((row) => {
            const source = String(row || '').trim(); if (!source) return;
            // Build note function context once per refresh instead of once per row.
            const classified = graphLine && classifyOptions ? graphLine.classify(source, classifyOptions) : classifyGraphText(source, rows, angleUnit);
            if (classified?.status !== 'ok') return;
            (classified.functions || []).forEach(fn => functions.push({ ...fn, color: fn.color || ['#70c7ff', '#f4a261', '#c4a1ff', '#8bd49c'][functions.length % 4] }));
            dataSets.push(...(classified.dataSets || []));
          });
          view._graphModel = { functions, dataSets };
          view._graphDrawnModel = null;
          const canvas = view.querySelector('.ide-graph-canvas');
          if (canvas) canvas.style.setProperty('display', 'block', 'important');
          view._graphDraw?.();
        }
        function createIdeVariablesWorkspace() {
          const view = document.createElement('div');
          view.className = 'ide-generated-view ide-variables-view';
          return view;
        }
        function renderVariablesBoard(view) {
          const state = currentVariableState();
          const active = state.activeList;
          const signature = `${currentId || ''}|${active.map(def => `${def.rowIndex}:${def.variable}:${def.source}`).join('|')}|${(state.rows || []).join('\u0001')}|sel:${variablesSelectedVariable}`;
          if (view.dataset.signature === signature && view.childElementCount) return;
          view.dataset.signature = signature;
          view.replaceChildren();
          if (!view._variablesEscBound) {
            view._variablesEscBound = true;
            view.addEventListener('keydown', event => {
              if (event.key !== 'Escape' || !variablesSelectedVariable) return;
              variablesSelectedVariable = '';
              clearNoteLineHighlights();
              view.dataset.signature = '';
              renderVariablesBoard(view);
            });
          }
          if (!active.length) {
            const empty = document.createElement('div');
            empty.className = 'ide-panel-empty';
            empty.textContent = 'No variables yet. Add a definition such as (x==y) to a note line.';
            view.append(empty);
            return;
          }
          const grid = document.createElement('div'); grid.className = 'ide-variables-grid';
          for (const def of active) {
            const entry = document.createElement('label'); entry.className = 'ide-variable-entry';
            entry.dataset.variable = def.variable; entry.dataset.line = String(def.rowIndex + 1);
            const prefix = document.createElement('span'); prefix.className = 'ide-variable-line';
            prefix.textContent = `Line ${def.rowIndex + 1} :`;
            const input = document.createElement('input'); input.type = 'text'; input.className = 'ide-variable-input';
            const original = `${def.displayName || def.variable} = ${def.displayValue}`;
            input.value = original; input.spellcheck = false; input.autocomplete = 'off';
            input.setAttribute('aria-label', `Variable ${def.variable} on line ${def.rowIndex + 1}`);
            let busy = false;
            const commit = (refocus = false) => {
              if (busy) return;
              const raw = input.value.trim();
              if (raw === original) return;
              busy = true;
              const result = applyVariableBoardEdit(def, raw);
              if (!result.ok) {
                busy = false;
                showVariableError(result.error);
                recordConsoleEntry('error', `Line ${def.rowIndex + 1}: Variable edit failed [${raw}]`, { line: def.rowIndex + 1, tab: 'variables', action: 'variable-edit' });
                input.value = original;
                return;
              }
              if (refocus) requestAnimationFrame(() => document.querySelector(`.ide-variable-entry[data-variable="${result.variable}"] .ide-variable-input`)?.focus());
            };
            input.addEventListener('keydown', event => {
              if (event.key === 'Enter') { event.preventDefault(); commit(true); }
              else if (event.key === 'Escape') { event.preventDefault(); input.value = original; input.blur(); }
            });
            input.addEventListener('blur', () => commit(false));
            const dependents = referencedVariableLines(state.rows, def.variable, { isFunction: Boolean(def.isFunction), afterIndex: def.rowIndex });
            const usage = document.createElement('span');
            usage.className = `ide-variable-usage${dependents.length ? ' is-used' : ' is-unused'}`;
            usage.textContent = dependents.length ? (dependents.length === 1 ? 'used by 1 line' : `used by ${dependents.length} lines`) : 'unused';
            entry.append(prefix, input, usage);
            const selectVariable = () => {
              if (variablesSelectedVariable === def.variable) {
                variablesSelectedVariable = '';
                clearNoteLineHighlights();
              } else {
                variablesSelectedVariable = def.variable;
                highlightNoteLines(dependents, 'is-var-highlight', 0);
              }
              view.dataset.signature = '';
              renderVariablesBoard(view);
              requestAnimationFrame(() => {
                view.querySelector(`.ide-variable-entry[data-variable="${def.variable}"] .ide-variable-input`)?.focus();
              });
            };
            prefix.addEventListener('click', event => { event.preventDefault(); selectVariable(); });
            usage.addEventListener('click', event => { event.preventDefault(); selectVariable(); });
            if (variablesSelectedVariable === def.variable) {
              const detail = document.createElement('div');
              detail.className = 'ide-variable-detail';
              if (dependents.length) {
                detail.append(document.createTextNode(`Used on lines ${dependents.join(', ')}: `));
                for (const line of dependents) {
                  const jump = document.createElement('button');
                  jump.type = 'button';
                  jump.className = 'ide-variable-detail-button';
                  jump.textContent = `line ${line}`;
                  jump.setAttribute('aria-label', `Go to line ${line}, which uses ${def.displayName || def.variable}`);
                  jump.addEventListener('click', event => {
                    event.preventDefault();
                    event.stopPropagation();
                    jumpToNoteLine(line);
                  });
                  detail.append(jump);
                }
              } else {
                detail.textContent = 'Not used anywhere yet.';
              }
              entry.append(detail);
            }
            grid.append(entry);
          }
          view.append(grid);
        }
        let consoleSearchTerm = '';
        let consoleLevelFilter = 'all';
        let consoleRelativeTimerStarted = false;
        function consoleLevelLabel(level) { return level === 'error' ? 'ERROR' : level === 'warn' ? 'WARN' : 'INFO'; }
        function consoleEntryPlainLine(entry) {
          const lines = [`${formatConsoleTime(entry.at)} [${consoleLevelLabel(entry.level)}] ${entry.text}`];
          if (entry.input) lines.push(`  -> ${entry.input}`);
          if (entry.output) lines.push(`  <- ${entry.output}`);
          if (entry.action) lines.push(`  (${entry.action})`);
          return lines.join('\n');
        }
        function consoleLineElement(entry, { clickable = true } = {}) {
          const canJump = clickable && Number.isInteger(entry.line);
          const line = document.createElement(canJump ? 'button' : 'div');
          if (canJump) {
            line.type = 'button';
            line.setAttribute('aria-label', `Go to line ${entry.line}: ${entry.text}`);
            line.addEventListener('click', () => jumpToNoteLine(entry.line));
          }
          line.className = `ide-console-line level-${entry.level || 'info'}${entry.level === 'error' ? ' is-error' : ''}${entry.level === 'warn' ? ' is-warn' : ''}${canJump ? ' is-clickable' : ''}`;
          line.title = consoleTimeTitle(entry);
          const time = document.createElement('span');
          time.className = 'console-time';
          time.textContent = consoleTimeLabel(entry);
          const badge = document.createElement('span');
          badge.className = 'console-badge';
          badge.textContent = consoleLevelLabel(entry.level);
          const text = document.createElement('span');
          text.className = 'console-text';
          text.textContent = entry.text;
          line.append(time, badge, text);
          if (entry.input) {
            const io = document.createElement('span');
            io.className = 'console-io';
            io.textContent = `→ ${entry.input}`;
            line.append(io);
          }
          if (entry.output) {
            const io = document.createElement('span');
            io.className = 'console-io';
            io.textContent = `← ${entry.output}`;
            line.append(io);
          }
          if (entry.action) {
            const chip = document.createElement('span');
            chip.className = 'console-action-chip';
            chip.textContent = entry.action;
            line.append(chip);
          }
          return line;
        }
        function startConsoleRelativeTimer() {
          if (consoleRelativeTimerStarted) return;
          consoleRelativeTimerStarted = true;
          window.setInterval(() => {
            const panel = document.querySelector('#ide-bottom-panel');
            const visible = Boolean(panel && !panel.hidden && !document.body.classList.contains('console-hidden') && activeOutputTab === 'console');
            if (!visible || !consoleRelativeTime) return;
            consoleTimeTick++;
            scheduleIdeRefresh(0);
          }, 30000);
        }
        function ensureConsoleToolbar(view) {
          if (view._consoleRefs) return view._consoleRefs;
          const toolbar = document.createElement('div');
          toolbar.className = 'console-toolbar';
          toolbar.setAttribute('role', 'toolbar');
          toolbar.setAttribute('aria-label', 'Console tools');
          const search = document.createElement('input');
          search.type = 'search';
          search.className = 'console-search';
          search.placeholder = 'Search console…';
          search.setAttribute('aria-label', 'Search console');
          search.value = consoleSearchTerm;
          search.addEventListener('input', () => {
            consoleSearchTerm = search.value;
            view.dataset.signature = '';
            renderConsoleView(view);
          });
          const levels = document.createElement('div');
          levels.className = 'console-levels';
          levels.setAttribute('role', 'group');
          levels.setAttribute('aria-label', 'Filter by level');
          const levelButtons = {};
          for (const [value, label] of [['all', 'All'], ['info', 'Info'], ['warn', 'Warnings'], ['error', 'Errors']]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'console-level-button';
            button.dataset.level = value;
            button.textContent = label;
            button.setAttribute('aria-pressed', String(consoleLevelFilter === value));
            button.setAttribute('aria-label', `Show ${label.toLowerCase()} entries`);
            button.addEventListener('click', () => {
              consoleLevelFilter = value;
              for (const candidate of Object.values(levelButtons)) candidate.setAttribute('aria-pressed', String(candidate === button));
              view.dataset.signature = '';
              renderConsoleView(view);
            });
            levelButtons[value] = button;
            levels.append(button);
          }
          const timeButton = document.createElement('button');
          timeButton.type = 'button';
          timeButton.className = 'console-tool-button';
          timeButton.textContent = 'Relative time';
          timeButton.setAttribute('aria-pressed', String(consoleRelativeTime));
          timeButton.title = 'Toggle between clock and relative timestamps';
          timeButton.addEventListener('click', () => {
            consoleRelativeTime = !consoleRelativeTime;
            try { localStorage.setItem('math-notepad-console-relative-v1', String(consoleRelativeTime)); } catch (_) {}
            timeButton.setAttribute('aria-pressed', String(consoleRelativeTime));
            view.dataset.signature = '';
            renderConsoleView(view);
          });
          const copyButton = document.createElement('button');
          copyButton.type = 'button';
          copyButton.className = 'console-tool-button';
          copyButton.textContent = 'Copy log';
          copyButton.addEventListener('click', () => {
            void copyTextToClipboard(consoleEntries.map(consoleEntryPlainLine).join('\n'));
          });
          const exportButton = document.createElement('button');
          exportButton.type = 'button';
          exportButton.className = 'console-tool-button';
          exportButton.textContent = 'Export';
          exportButton.addEventListener('click', () => {
            try {
              const blob = new Blob([consoleEntries.map(consoleEntryPlainLine).join('\n')], { type: 'text/plain' });
              const url = URL.createObjectURL(blob);
              const anchor = document.createElement('a');
              anchor.href = url;
              anchor.download = 'catalyst-console.txt';
              document.body.append(anchor);
              anchor.click();
              anchor.remove();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            } catch (_) {}
          });
          const clearButton = document.createElement('button');
          clearButton.type = 'button';
          clearButton.className = 'console-tool-button';
          clearButton.textContent = 'Clear';
          clearButton.setAttribute('aria-label', 'Clear console entries for this note');
          clearButton.addEventListener('click', () => {
            if (!consoleEntries.length) return;
            if (!window.confirm(`Clear ${consoleEntries.length} console ${consoleEntries.length === 1 ? 'entry' : 'entries'} for this note?`)) return;
            consoleEntries = [];
            persistConsoleEntries();
            view.dataset.signature = '';
            renderConsoleView(view);
          });
          toolbar.append(search, levels, timeButton, copyButton, exportButton, clearButton);
          view._consoleRefs = { toolbar, search, levelButtons, timeButton };
          return view._consoleRefs;
        }
        function renderConsoleView(view) {
          startConsoleRelativeTimer();
          try { loadConsoleEntries(); } catch (_) {}
          const refs = ensureConsoleToolbar(view);
          if (!refs.toolbar.isConnected) view.prepend(refs.toolbar);
          let list = view.querySelector('.ide-console-list');
          if (!list) {
            list = document.createElement('div');
            list.className = 'ide-console-list';
            refs.toolbar.after(list);
          }
          let empty = view.querySelector('.ide-console-empty');
          if (!empty) {
            empty = document.createElement('div');
            empty.className = 'ide-panel-empty ide-console-empty';
            list.after(empty);
          }
          const counts = { all: consoleEntries.length, info: 0, warn: 0, error: 0 };
          for (const entry of consoleEntries) counts[entry.level === 'warn' || entry.level === 'error' ? entry.level : 'info']++;
          const labels = { all: 'All', info: 'Info', warn: 'Warnings', error: 'Errors' };
          for (const [value, button] of Object.entries(refs.levelButtons)) {
            button.textContent = `${labels[value]} (${counts[value] || 0})`;
            button.setAttribute('aria-pressed', String(consoleLevelFilter === value));
          }
          const term = consoleSearchTerm.trim().toLowerCase();
          const filtered = consoleEntries.filter(entry => {
            const level = entry.level === 'warn' || entry.level === 'error' ? entry.level : 'info';
            if (consoleLevelFilter !== 'all' && level !== consoleLevelFilter) return false;
            if (!term) return true;
            const haystack = `${entry.text || ''} ${entry.input || ''} ${entry.output || ''} ${entry.action || ''} ${level}`.toLowerCase();
            return haystack.includes(term);
          });
          const signature = [consoleEntries.length, consoleEntries[0]?.id || '', consoleEntries[consoleEntries.length - 1]?.id || '', consoleLevelFilter, term, consoleRelativeTime ? 'rel' : 'abs', consoleTimeTick].join('|');
          if (view.dataset.signature === signature) return;
          const content = document.querySelector('#ide-bottom-content');
          const shouldStick = !content || content.scrollTop + content.clientHeight >= content.scrollHeight - 36 || list.scrollTop + list.clientHeight >= list.scrollHeight - 36;
          view.dataset.signature = signature;
          list.replaceChildren();
          if (!consoleEntries.length) {
            empty.hidden = false;
            empty.textContent = 'No console messages yet.';
          } else if (!filtered.length) {
            empty.hidden = false;
            empty.textContent = 'No console entries match the current filter.';
          } else {
            empty.hidden = true;
            const fragment = document.createDocumentFragment();
            for (const entry of filtered) fragment.append(consoleLineElement(entry));
            list.append(fragment);
          }
          if (shouldStick) requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
        }
        function syncOutputTabButtons() {
          const graphMode = tabKind(activeNoteTab()) === 'graph';
          document.querySelectorAll('[data-output-tab]').forEach(button => {
            const name = button.dataset.outputTab;
            const graphTab = name === 'functions';
            const available = graphMode ? ['latex', 'console', 'functions'].includes(name) : ['latex', 'graph', 'autosolve', 'variables', 'console'].includes(name);
            button.hidden = !available;
            button.setAttribute('aria-selected', String(available && name === activeOutputTab));
            if (graphTab) button.setAttribute('aria-hidden', String(!graphMode));
          });
        }
        function renderGraphOutputPanels(content) {
          const preview = document.querySelector('#ide-latex-preview');
          if (preview) preview.hidden = true;
          content.querySelectorAll('.ide-generated-view').forEach(node => node.remove());
          const tab = activeGraphTab();
          const graph = tab && ensureGraphTabState(tab);
          if (!graph) return;
          const view = document.createElement('div');
          view.className = `ide-generated-view ide-graph-console is-${activeOutputTab}`;
          if (activeOutputTab === 'latex') {
            const toolbar = document.createElement('div');
            toolbar.className = 'ide-latex-toolbar';
            const count = document.createElement('span');
            count.className = 'ide-latex-count';
            count.textContent = `${graph.rows.length} ${graph.rows.length === 1 ? 'row' : 'rows'}`;
            const copyAll = document.createElement('button');
            copyAll.type = 'button';
            copyAll.className = 'console-tool-button';
            copyAll.textContent = 'Copy all';
            copyAll.setAttribute('aria-label', 'Copy the whole graph as display-lines LaTeX');
            copyAll.addEventListener('click', () => {
              void copyTextToClipboard(graph.rows.length ? `\\displaylines{${graph.rows.map(row => String(row.latex || '')).join('\\\\')}}` : '');
            });
            toolbar.append(count, copyAll);
            view.append(toolbar);
            graph.rows.forEach((row, index) => {
              const line = document.createElement('div'); line.className = 'ide-latex-row';
              const gutter = document.createElement('button'); gutter.type = 'button'; gutter.className = 'ide-latex-line-number ide-latex-gutter-button';
              gutter.textContent = String(index + 1);
              gutter.setAttribute('aria-label', `Go to graph expression ${index + 1}`);
              gutter.addEventListener('click', () => {
                const input = document.querySelector(`#graph-expression-rows .graph-expression-row[data-row-id="${row.id}"] math-field`);
                if (input) focusGraphExpression(input);
              });
              const code = document.createElement('code'); code.className = 'ide-latex-code'; code.textContent = String(row.latex || '').trim() || '\\text{}';
              const copyButton = document.createElement('button'); copyButton.type = 'button'; copyButton.className = 'ide-latex-copy-button'; copyButton.textContent = 'Copy';
              copyButton.setAttribute('aria-label', `Copy LaTeX for graph expression ${index + 1}`);
              copyButton.addEventListener('click', () => { void copyTextToClipboard(String(row.latex || '')); });
              line.append(gutter, code, copyButton); view.append(line);
            });
          } else if (activeOutputTab === 'console') {
            const list = document.createElement('div'); list.className = 'ide-console-list';
            for (const entry of consoleEntries) {
              list.append(consoleLineElement(entry, { clickable: false }));
            }
            if (!consoleEntries.length) { const empty = document.createElement('div'); empty.className = 'ide-panel-empty'; empty.textContent = 'No console messages yet.'; view.append(empty); }
            else view.append(list);
          } else if (activeOutputTab === 'functions') {
            const rowsLatex = graph.rows.map(row => String(row.latex || ''));
            graph.rows.forEach((row, index) => {
              const text = String(row.latex || '').trim();
              if (!text) return;
              let classified = null;
              try { classified = classifyGraphText(text, rowsLatex, 'radians'); } catch (_) { classified = null; }
              const color = graph.rows[index].color || graphRowColor(index);
              const line = document.createElement('div');
              line.className = 'ide-function-line';
              const prefix = document.createElement('button');
              prefix.type = 'button';
              prefix.className = 'ide-function-prefix ide-function-jump';
              prefix.setAttribute('aria-label', `Go to graph expression ${index + 1}`);
              prefix.title = `Go to graph expression ${index + 1}`;
              prefix.addEventListener('click', () => {
                const input = document.querySelector(`#graph-expression-rows .graph-expression-row[data-row-id="${row.id}"] math-field`);
                if (input) focusGraphExpression(input);
              });
              const copyButton = document.createElement('button');
              copyButton.type = 'button';
              copyButton.className = 'ide-latex-copy-button';
              copyButton.textContent = 'Copy';
              copyButton.setAttribute('aria-label', `Copy LaTeX for graph expression ${index + 1}`);
              copyButton.addEventListener('click', () => { void copyTextToClipboard(String(row.latex || '')); });
              if (classified?.status === 'ok' && (classified.dataSets || []).length) {
                prefix.textContent = `line ${index + 1} (data set): `;
                const points = (classified.dataSets || []).flatMap(set => set.points || []).map(([x, y]) => `(${x},${y})`).join(' ');
                const body = document.createElement('span'); body.className = 'ide-function-body'; body.textContent = points || text;
                const chip = document.createElement('span'); chip.className = 'ide-function-color'; chip.textContent = ` [color=${color}]`; chip.style.color = color;
                line.append(prefix, body, chip);
              } else if (classified?.status === 'ok' && (classified.functions || []).length) {
                const first = classified.functions[0];
                prefix.textContent = `line ${index + 1} (${first.inequality ? 'inequality' : 'function'}): `;
                const body = document.createElement('span'); body.className = 'ide-function-body'; body.textContent = graphEquationDisplayLatex(first);
                const chip = document.createElement('span'); chip.className = 'ide-function-color'; chip.textContent = ` [color=${color}]`; chip.style.color = color;
                line.append(prefix, body, chip);
              } else {
                prefix.textContent = `line ${index + 1} (invalid): `;
                const body = document.createElement('span'); body.className = 'ide-function-body'; body.textContent = text;
                const reason = classified?.error || classified?.message || 'Could not classify this expression as a graph.';
                const badge = document.createElement('span');
                badge.className = 'console-badge ide-function-warn';
                badge.textContent = 'WARN';
                badge.title = reason;
                const reasonText = document.createElement('span');
                reasonText.className = 'ide-function-warn-reason';
                reasonText.textContent = reason;
                line.append(prefix, body, badge, reasonText);
              }
              line.append(copyButton);
              view.append(line);
            });
            if (!view.childElementCount) { const empty = document.createElement('div'); empty.className = 'ide-panel-empty'; empty.textContent = 'No functions yet. Type an expression in the graph sidebar.'; view.append(empty); }
          }
          content.append(view);
        }
        function refreshIdePanels() {
          const preview = document.querySelector('#ide-latex-preview');
          const content = document.querySelector('#ide-bottom-content');
          const latexSource = document.querySelector('#ide-latex-source');
          const graphMode = tabKind(activeNoteTab()) === 'graph';
          if (graphMode) {
            if (!['latex', 'console', 'functions'].includes(activeOutputTab)) activeOutputTab = 'latex';
          } else if (activeOutputTab === 'functions') {
            activeOutputTab = 'latex';
          }
          syncOutputTabButtons();
          const staleLatexToolbar = content?.querySelector('.ide-latex-toolbar');
          if (staleLatexToolbar && !(activeOutputTab === 'latex' && !graphMode)) staleLatexToolbar.remove();
          if (content && graphMode) {
            content.dataset.output = activeOutputTab;
            if (latexSource) latexSource.hidden = true;
            renderGraphOutputPanels(content);
            return;
          }
          const source = field.value || '\\displaylines{}';
          const rows = mathliveAdapter.splitTopLevelRows(mathliveAdapter.unwrapDisplayLines(source));
          if (content) content.dataset.output = activeOutputTab;
          if (latexSource) {
            latexSource.textContent = rows.join('\n\n');
            latexSource.hidden = true;
          }
          if (!content) return;
          const removeViews = (keep = null) => content.querySelectorAll('.ide-generated-view').forEach(node => {
            if (node === keep) return;
            node._graphResizeObserver?.disconnect();
            node.remove();
          });
          if (activeOutputTab === 'latex') {
            removeViews();
            let latexToolbar = content.querySelector('.ide-latex-toolbar');
            if (!latexToolbar) {
              latexToolbar = document.createElement('div');
              latexToolbar.className = 'ide-latex-toolbar';
              const count = document.createElement('span');
              count.className = 'ide-latex-count';
              count.setAttribute('aria-live', 'polite');
              const copyAll = document.createElement('button');
              copyAll.type = 'button';
              copyAll.className = 'console-tool-button';
              copyAll.textContent = 'Copy all';
              copyAll.setAttribute('aria-label', 'Copy the whole note as display-lines LaTeX');
              copyAll.addEventListener('click', () => {
                const allRows = latexToolbar._rows || [];
                void copyTextToClipboard(allRows.length ? `\\displaylines{${allRows.join('\\\\')}}` : '');
              });
              latexToolbar.append(count, copyAll);
              latexToolbar._countEl = count;
              content.insertBefore(latexToolbar, preview);
            }
            latexToolbar._rows = rows;
            latexToolbar._countEl.textContent = `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`;
            if (preview) {
              preview.hidden = false;
              if (preview.dataset.mode !== 'rows') {
                preview.replaceChildren();
                preview.dataset.mode = 'rows';
                preview._previewKey = '';
                preview._previewRows = [];
              }
              renderLatexPreview(preview, rows);
            }
            return;
          }
          if (preview) preview.hidden = true;
          if (activeOutputTab === 'autosolve') {
            const existing = content.querySelector('.ide-repl-view');
            const view = existing || createIdeReplWorkspace();
            removeViews(view);
            if (!view.isConnected) content.append(view);
            renderRepl(view);
            return;
          }
          if (activeOutputTab === 'variables') {
            const existing = content.querySelector('.ide-variables-view');
            const view = existing || createIdeVariablesWorkspace();
            removeViews(view);
            if (!view.isConnected) content.append(view);
            renderVariablesBoard(view);
            return;
          }
          if (activeOutputTab === 'console') {
            const existing = content.querySelector('.ide-console-view');
            const view = existing || (() => { const node = document.createElement('div'); node.className = 'ide-generated-view ide-console-view'; return node; })();
            removeViews(view);
            if (!view.isConnected) content.append(view);
            renderConsoleView(view);
            return;
          }
          const existing = content.querySelector('.ide-graph-workspace');
          const view = existing || createIdeGraphWorkspace();
          removeViews(view);
          if (!view.isConnected) content.append(view);
          updateIdeGraphWorkspace(view, rows);
        }
        // ---- Auto Solve REPL (the Auto Solve tab) ----
        // A persistent single-input REPL: history anchored above a pinned
        // input line. The view element is reused across refreshes so typing
        // in the note never steals focus from (or loses) the REPL input.
        const replStorageKey = 'math-notepad-repl-history-v1';
        let replLoadedNoteId = null;
        let replInputHistory = [];
        let replHistoryCursor = -1;
        let replHistoryDraft = '';
        let replAngleOverride = '';
        const replExchangesByNote = {};
        const replResultsByNote = {};
        function replNoteKey() { return currentId || 'draft'; }
        function replExchanges() { return replExchangesByNote[replNoteKey()] ||= []; }
        function replResults() { return replResultsByNote[replNoteKey()] ||= []; }
        function replAngleUnit() {
          const select = document.querySelector('#graph-angle-unit');
          if (select?.value === 'degrees') return 'deg';
          if (select?.value === 'radians') return 'rad';
          return replAngleOverride || 'deg';
        }
        function setReplAngleUnit(unit) {
          const normalized = unit === 'deg' || unit === 'degrees' ? 'deg' : 'rad';
          replAngleOverride = normalized;
          const select = document.querySelector('#graph-angle-unit');
          if (select) select.value = normalized === 'deg' ? 'degrees' : 'radians';
          return normalized;
        }
        function loadReplInputHistory() {
          if (replLoadedNoteId === currentId) return;
          replLoadedNoteId = currentId;
          replHistoryCursor = -1;
          replHistoryDraft = '';
          const all = readStoredJson(replStorageKey, {});
          replInputHistory = currentId && Array.isArray(all[currentId])
            ? all[currentId].filter(value => typeof value === 'string').slice(-50)
            : [];
        }
        function persistReplInputHistory() {
          if (!currentId) return;
          const all = readStoredJson(replStorageKey, {});
          all[currentId] = replInputHistory.slice(-50);
          try { localStorage.setItem(replStorageKey, JSON.stringify(all)); } catch (_) {}
        }
        function pushReplExchange(exchange) {
          const entry = { ...exchange, id: makeId() };
          const list = replExchanges();
          list.push(entry);
          if (list.length > 200) list.splice(0, list.length - 200);
          return entry;
        }
        function replPlainToLatex(text) {
          // The REPL input is plain text, while the engine expects the
          // LaTeX-ish form MathLive produces. Translate the common
          // function spellings: sqrt(2) -> \sqrt{2}, sin(x) -> \sin(x).
          const convertRoots = value => {
            let result = ''; let index = 0;
            while (index < value.length) {
              const match = value.slice(index).match(/^(sqrt|cbrt)\s*\(/i);
              if (!match) { result += value[index++]; continue; }
              const openIndex = index + match[0].length - 1;
              let depth = 0, end = -1;
              for (let cursor = openIndex; cursor < value.length; cursor++) {
                if (value[cursor] === '(') depth++;
                else if (value[cursor] === ')' && --depth === 0) { end = cursor; break; }
              }
              if (end < 0) { result += value.slice(index); break; }
              const inner = convertRoots(value.slice(openIndex + 1, end));
              result += match[1].toLowerCase() === 'sqrt' ? `\\sqrt{${inner}}` : `\\sqrt[3]{${inner}}`;
              index = end + 1;
            }
            return result;
          };
          let converted = convertRoots(String(text || ''));
          converted = converted.replace(/\b(sin|cos|tan|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp|abs|min|max)\s*(?=\()/gi, '\\$1');
          converted = converted.replace(/\bpi\b/g, '\\pi');
          return converted;
        }
        function replLatexToPlain(latex) {
          try {
            const spoken = globalThis.MathLive?.convertLatexToSpeakableText?.(latex);
            if (typeof spoken === 'string' && spoken.trim()) return spoken.trim();
          } catch (_) {}
          return String(latex || '')
            .replace(/\\left|\\right/g, '')
            .replace(/\\[A-Za-z]+/g, ' ')
            .replace(/[{}]/g, '')
            .replace(/\s+/g, ' ')
            .trim() || String(latex || '');
        }
        function replErrorExchange(text, message) {
          pushReplExchange({ kind: 'error', text: message });
          recordConsoleEntry('error', `REPL error [${message}]`, { tab: 'autosolve', action: 'repl-error', input: text, output: message });
        }
        function replAudit(text, output, action = 'repl-eval', level = 'info') {
          recordConsoleEntry(level, `REPL: ${text}`, { tab: 'autosolve', action, input: text, output });
        }
        function previewRowResult(raw, rowIndex, definitions, functions) {
          const adapter = globalThis.MathNoteMathLiveAdapter, engine = globalThis.MathNoteMathEngine;
          if (!adapter || !engine) return '';
          let row = String(raw || '').trim();
          if (!row) return '';
          row = adapter.stripAutosolveAnswerMarkers(row).trim();
          const trigger = adapter.findTrigger(row);
          if (!trigger || trigger.kind === 'pending-command') return '';
          const visibleRow = row.replace(/(?:==|\.==|=)\s*$/, '').trim();
          let expression = trigger.inlineExpression || visibleRow;
          if (trigger.kind === 'recommend' || trigger.kind === 'decimal') expression = trigger.inlineExpression || '';
          expression = expression.replace(/(?:\\text\{)?(?:==|\.==|=)\s*\}?\s*$/, '').trim();
          if (!expression || autoSolveSettings.enabled === false) return '';
          if (/^\s*[a-zA-Z]\s*\([^)]*\)\s*=/.test(expression)) return '';
          try {
            for (const [variable, definition] of Object.entries(definitions || {})) {
              expression = expression.replace(new RegExp(`(?<![A-Za-z\\\\])${variable}(?![A-Za-z])`, 'g'), `\\left(${definition.value}\\right)`);
            }
            const settings = { ...autoSolveSettings, angleUnit: replAngleUnit() };
            if (trigger.command?.actionId === 'series.sum' || trigger.command?.actionId === 'series.term') {
              const normalized = adapter.normalizeInput(expression, engine);
              if (normalized.status === 'ok') {
                const series = engine.evaluateSeries({ expression: normalized.latex, operation: trigger.command.actionId === 'series.sum' ? 'sum' : 'term', index: trigger.commandArgument?.index, context: { functions }, settings });
                if (series.status === 'success') return series.resultLatex || '';
              }
              return '';
            }
            const normalized = adapter.normalizeInput(expression, engine);
            if (normalized.status !== 'ok') return '';
            if (trigger.kind === 'decimal') {
              const decimal = engine.evaluate({ latex: normalized.latex, context: { functions }, mode: 'decimal', settings });
              return decimal.status === 'ok' ? (decimal.resultLatex || '') : '';
            }
            const analysis = engine.analyze({ expression: normalized.latex, sourceFormat: 'mathlive-latex', context: { functions }, settings });
            const actions = adapter.rankActions(analysis.actions || [], { decimals: autoSolveSettings.mode === 'decimal', expression: normalized.latex });
            const requested = trigger.command?.actionId;
            const action = actions.find(candidate => candidate.id === requested) || actions[0];
            if (!action) return '';
            const computed = engine.compute({ expression: normalized.latex, actionId: action.id, sourceFormat: 'mathlive-latex', context: { functions }, settings });
            const resolved = computed && typeof computed.then === 'function' ? null : computed;
            return resolved?.status === 'success' ? (resolved.resultLatex || '') : '';
          } catch (_) { return ''; }
        }
        function insertReplResult(view, result) {
          const adapter = globalThis.MathNoteMathLiveAdapter;
          if (!adapter || !result?.latex) return false;
          const doc = adapter.readDocument(field);
          if (doc.status !== 'ok') {
            replErrorExchange(result.input || '', 'The note could not be read, so the result was not inserted.');
            renderRepl(view);
            return false;
          }
          let triggerIndex = caretRowIndex();
          if (!Number.isInteger(triggerIndex) || triggerIndex < 0 || triggerIndex >= doc.rows.length) triggerIndex = doc.rows.length - 1;
          const rawRow = String(doc.rows[triggerIndex] || '');
          const trigger = adapter.findTrigger?.(rawRow);
          const rawInline = (trigger?.inlineExpression ?? adapter.stripAutosolveAnswerMarkers(rawRow)).trim();
          // Smart `=`: a note row like `2+2=` already ends with the equals
          // sign, so inserting the result must not produce `2+2==4`. Strip
          // one trailing `=` (a `==` trigger already excludes it) and let
          // insertResult add the single answer `=`.
          const hasTrailingEquals = /=\s*$/.test(rawInline) && !/==\s*$/.test(rawInline);
          const inlineExpression = hasTrailingEquals ? rawInline.replace(/=\s*$/, '').trim() : rawInline;
          // Equation-shaped results (`x=-1`): when the row already ends with
          // `=` or with that variable (`x+1=`, `y`), insert only the value so
          // the row reads `x+1=-1` / `y=2`; otherwise replace the row with
          // the whole equation instead of chaining `x+1=x=-1`.
          let smartLatex = String(result.latex || '').trim();
          let smartInline = inlineExpression || undefined;
          const equationMatch = smartLatex.match(/^([A-Za-z])\s*=\s*([\s\S]+)$/);
          if (equationMatch) {
            const answerVariable = equationMatch[1];
            const answerValue = equationMatch[2].trim();
            if (hasTrailingEquals || inlineExpression.trim().endsWith(answerVariable)) {
              smartLatex = answerValue;
            } else if (inlineExpression) {
              smartInline = undefined;
            }
          }
          let inserted;
          try {
            // insertResult replaces the field value; on a fresh field that
            // would overwrite the only undo snapshot MathLive keeps. Record
            // the current state first so one Ctrl/Cmd+Z undoes the insert.
            try { field._mathfield?.snapshot?.('repl-insert'); } catch (_) {}
            try { if (typeof field.snapshot === 'function') field.snapshot('repl-insert'); } catch (_) {}
            inserted = adapter.insertResult(field, { status: 'success', resultLatex: smartLatex }, {
              expectedValue: doc.value,
              noteId: currentId,
              getCurrentNoteId: () => currentId,
              rows: doc.rows,
              triggerIndex,
              inlineExpression: smartInline,
              wrapped: doc.wrapped,
              bareTrigger: Boolean(smartInline),
              resultOnly: false,
              expressionLatex: smartInline || ''
            });
          } catch (_) { inserted = { status: 'invalid', error: 'The result could not be inserted into the note.' }; }
          if (!inserted || inserted.status !== 'ok') {
            replErrorExchange(result.input || '', inserted?.error || 'The result could not be inserted. The note was left unchanged.');
            renderRepl(view);
            return false;
          }
          pushReplExchange({ kind: 'info', text: 'Inserted into the note.' });
          recordConsoleEntry('info', `REPL inserted result [${result.latex}]`, { tab: 'autosolve', action: 'repl-insert', input: result.input || '', output: result.latex });
          autosolveSuppression = null;
          showAutosolveFeedback();
          saveDraft(); scheduleDraftSave(0);
          if (typeof refreshIdePanels === 'function') refreshIdePanels();
          if (typeof updateIdeStatus === 'function') updateIdeStatus();
          try { field.focus(); } catch (_) {}
          return true;
        }
        function clearNoteVariablesForRepl() {
          const adapter = globalThis.MathNoteMathLiveAdapter;
          const doc = adapter?.readDocument(field);
          if (!doc || doc.status !== 'ok') return 0;
          const state = currentVariableState(doc.rows);
          if (!state.activeList.length) return 0;
          const rows = doc.rows.slice();
          for (const def of state.activeList) rows[def.rowIndex] = `${def.variable}=`;
          try {
            field.value = doc.wrapped ? `\\displaylines{${rows.join('\\\\')}}` : rows.join('\\\\');
          } catch (_) { return 0; }
          syncVariableDefinitions({ color: true, log: true });
          return state.activeList.length;
        }
        async function handleReplMath(view, text) {
          const adapter = globalThis.MathNoteMathLiveAdapter, engine = globalThis.MathNoteMathEngine;
          if (!adapter || !engine) { replErrorExchange(text, 'The Auto Solve engine is loading.'); return; }
          const results = replResults();
          let missing = null;
          let converted = replPlainToLatex(text);
          // In the LaTeX input `_` starts a subscript, so a bare `_{}` is how
          // a lone underscore arrives; treat it like `ans`.
          if (/_\{\s*\}/.test(converted)) {
            const last = results[results.length - 1];
            if (!last) missing = '_';
            else converted = converted.replace(/_\{\s*\}/g, `\\left(${last.latex}\\right)`);
          }
          const substituted = converted.replace(/\bans(\d*)\b|_/gi, (match, num) => {
            let index;
            if (match === '_') index = results.length - 1;
            else if (num) index = results.length - Number(num);
            else index = results.length - 1;
            const result = results[index];
            if (!result) { missing = match; return match; }
            return `\\left(${result.latex}\\right)`;
          });
          if (missing) {
            replErrorExchange(text, `"${missing}" has no result yet - evaluate an expression first, then it refers to that answer.`);
            return;
          }
          try {
            const state = currentVariableState();
            const rows = state.rows;
            const functions = adapter.readFunctionContext(rows, engine);
            let bound = new Set();
            try { bound = autosolveBoundVariables(substituted); } catch (_) {}
            let expression = substituted;
            for (const def of state.activeList) {
              if (def.isFunction || bound.has(def.variable)) continue;
              expression = expression.replace(new RegExp(`(?<![A-Za-z\\\\])${def.variable}(?![A-Za-z])`, 'g'), `\\left(${def.value}\\right)`);
            }
            const settings = { ...autoSolveSettings, angleUnit: replAngleUnit() };
            const normalized = adapter.normalizeInput(expression, engine);
            if (normalized.status !== 'ok') throw new Error(normalized.error || 'That expression contains text rather than one isolated math expression.');
            // Prefer a direct exact evaluation when it actually changes the
            // expression; fall back to the ranked Auto Solve actions for
            // equations, factoring, roots and the like.
            let exactLatex = '';
            try {
              let exact = engine.evaluate({ latex: normalized.latex, context: { functions }, mode: 'exact', settings });
              if (exact && typeof exact.then === 'function') exact = await exact;
              if (exact?.status === 'ok' && exact.resultLatex) exactLatex = String(exact.resultLatex).trim();
            } catch (_) {}
            let latex = '';
            let plain = '';
            let actionId = 'function.evaluate.exact';
            if (exactLatex && exactLatex.replace(/\s/g, '') !== normalized.latex.replace(/\s/g, '')) {
              latex = exactLatex;
              plain = replLatexToPlain(latex);
            } else {
              const analysis = engine.analyze({ expression: normalized.latex, sourceFormat: 'mathlive-latex', context: { functions }, settings });
              const actions = adapter.rankActions(analysis.actions || [], { decimals: autoSolveSettings.mode === 'decimal', expression: normalized.latex });
              const action = actions[0];
              if (!action) throw new Error(analysis.error || 'No verified action is available for that expression.');
              let computed = engine.compute({ expression: normalized.latex, actionId: action.id, sourceFormat: 'mathlive-latex', context: { functions }, settings });
              if (computed && typeof computed.then === 'function') computed = await computed;
              if (!computed || computed.status !== 'success' || !computed.resultLatex) {
                throw new Error(computed?.error || 'That expression could not be evaluated safely.');
              }
              latex = String(computed.resultLatex).trim();
              plain = computed.resultPlainText || replLatexToPlain(latex);
              actionId = action.id;
              // Exact forms like \sqrt{2} simplify to themselves, so the
              // engine reports "no change" and only offers a decimal. Show
              // the exact form as the result and let the decimal line below
              // carry the approximation.
              if (/^-?\d+(\.\d+)?$/.test(latex.replace(/\s/g, '')) && /\\/.test(normalized.latex)) {
                latex = normalized.latex.trim();
                plain = replLatexToPlain(latex);
              }
            }
            const result = { input: text, latex, plain, actionId };
            results.push(result);
            lastCopyableResultLatex = latex;
            pushReplExchange({ kind: 'result', input: text, latex, plain, actionId });
            if (!/^-?\d+(\.\d+)?$/.test(latex.replace(/\s/g, ''))) {
              try {
                let decimal = engine.evaluate({ latex: normalized.latex, context: { functions }, mode: 'decimal', settings });
                if (decimal && typeof decimal.then === 'function') decimal = await decimal;
                if (decimal?.status === 'ok' && decimal.resultLatex && decimal.resultLatex !== latex) {
                  pushReplExchange({ kind: 'decimal', input: text, latex: decimal.resultLatex, plain: decimal.resultLatex });
                }
              } catch (_) {}
            }
            replAudit(text, latex, 'repl-eval');
          } catch (error) {
            replErrorExchange(text, `Error: ${error?.message || 'That expression could not be evaluated.'}`);
          }
        }
        async function handleReplSubmission(view, text) {
          const lower = text.trim().toLowerCase().replace(/\s+/g, ' ');
          // The input is LaTeX: spaces collapse in math mode and commands
          // arrive as backslash sequences, so match commands on the compact
          // letter sequence ("clear vars" arrives as "clearvars").
          const compact = lower.replace(/\\[a-z]+/g, '').replace(/[^a-z]/g, '');
          if (lower === 'help' || compact === 'help') {
            pushReplExchange({ kind: 'info', text: 'Commands: vars, clear vars, copy, copy plain, deg, rad, history, help. ans and _ mean the last result; ans1, ans2 are earlier results. Type an expression and press Enter to evaluate it.' });
            replAudit(text, 'help', 'repl-eval');
            return;
          }
          if (lower === 'vars' || compact === 'vars') {
            const state = currentVariableState();
            const lines = state.activeList.map(def => `${def.displayName || def.variable} = ${def.displayValue}`);
            pushReplExchange({ kind: 'info', text: lines.length ? lines.join('\n') : 'No variables defined.' });
            replAudit(text, lines.join(', ') || '(none)', 'repl-eval');
            return;
          }
          if (lower === 'clear vars' || compact === 'clearvars') {
            const count = clearNoteVariablesForRepl();
            pushReplExchange({ kind: 'info', text: count ? `Cleared ${count} variable${count === 1 ? '' : 's'}.` : 'No variables to clear.' });
            replAudit(text, `cleared ${count}`, 'repl-eval');
            return;
          }
          if (lower === 'copy' || lower === 'copy plain' || compact === 'copy' || compact === 'copyplain') {
            const results = replResults();
            const last = results[results.length - 1];
            if (!last) { replErrorExchange(text, 'No result to copy yet.'); return; }
            const isPlain = lower === 'copy plain' || compact === 'copyplain';
            const value = isPlain ? (last.plain || replLatexToPlain(last.latex)) : last.latex;
            await copyTextToClipboard(value);
            pushReplExchange({ kind: 'info', text: isPlain ? 'Copied the last result as plain text.' : 'Copied the last result as LaTeX.' });
            replAudit(text, value, 'repl-eval');
            return;
          }
          if (lower === 'deg' || lower === 'rad' || compact === 'deg' || compact === 'rad') {
            const unit = setReplAngleUnit(compact === 'rad' || lower === 'rad' ? 'rad' : 'deg');
            pushReplExchange({ kind: 'info', text: `Angle unit set to ${unit}.` });
            replAudit(text, unit, 'repl-eval');
            return;
          }
          if (lower === 'history' || compact === 'history') {
            const inputs = replExchanges().filter(entry => entry.kind === 'input').slice(-10);
            pushReplExchange({ kind: 'info', text: inputs.length ? inputs.map((entry, index) => `${index + 1}. ${entry.input}`).join('\n') : 'No REPL history yet.' });
            replAudit(text, 'history', 'repl-eval');
            return;
          }
          const plainLetters = text.replace(/\\[A-Za-z]+/g, '').replace(/\s+/g, '');
          if (/^[A-Za-z]+$/.test(plainLetters) && plainLetters.length > 1 && !/^(sin|cos|tan|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|sqrt|exp|abs|min|max)$/i.test(plainLetters)) {
            replErrorExchange(text, 'Unknown command — try: vars, copy, deg, rad, help');
            return;
          }
          await handleReplMath(view, text);
        }
        async function submitRepl(view, input) {
          const text = String(input?.value || '').trim();
          if (!text) return; // empty submit is a no-op
          if (input) input.value = '';
          replHistoryCursor = -1;
          replHistoryDraft = '';
          if (replInputHistory[replInputHistory.length - 1] !== text) {
            replInputHistory.push(text);
            if (replInputHistory.length > 50) replInputHistory.splice(0, replInputHistory.length - 50);
            persistReplInputHistory();
          }
          pushReplExchange({ kind: 'input', input: text });
          await handleReplSubmission(view, text);
          if (view) view._replHistorySig = '';
          renderRepl(view);
          try { input?.focus(); } catch (_) {}
          // Keep the newest exchange in view after MathLive focus settles.
          const historyEl = view?._replRefs?.historyEl;
          if (historyEl) requestAnimationFrame(() => { historyEl.scrollTop = historyEl.scrollHeight; });
        }
        function createIdeReplWorkspace() {
          const view = document.createElement('div');
          view.className = 'ide-generated-view ide-repl-view';
          const header = document.createElement('div');
          header.className = 'repl-header';
          const angleGroup = document.createElement('div');
          angleGroup.className = 'repl-angle';
          angleGroup.setAttribute('role', 'group');
          angleGroup.setAttribute('aria-label', 'Angle unit');
          const degButton = document.createElement('button');
          degButton.type = 'button'; degButton.className = 'repl-angle-button'; degButton.dataset.angle = 'deg'; degButton.textContent = 'deg';
          degButton.setAttribute('aria-label', 'Degrees');
          const radButton = document.createElement('button');
          radButton.type = 'button'; radButton.className = 'repl-angle-button'; radButton.dataset.angle = 'rad'; radButton.textContent = 'rad';
          radButton.setAttribute('aria-label', 'Radians');
          for (const button of [degButton, radButton]) {
            button.addEventListener('click', () => { setReplAngleUnit(button.dataset.angle); renderRepl(view); });
          }
          angleGroup.append(degButton, radButton);
          const count = document.createElement('span');
          count.className = 'repl-count';
          count.setAttribute('aria-live', 'polite');
          const clearButton = document.createElement('button');
          clearButton.type = 'button';
          clearButton.className = 'repl-clear-button';
          clearButton.textContent = 'Clear';
          clearButton.setAttribute('aria-label', 'Clear REPL history');
          clearButton.addEventListener('click', () => {
            replExchangesByNote[replNoteKey()] = [];
            replResultsByNote[replNoteKey()] = [];
            view._replHistorySig = '';
            renderRepl(view);
          });
          const rightGroup = document.createElement('div');
          rightGroup.className = 'repl-header-right';
          rightGroup.append(clearButton, angleGroup);
          header.append(rightGroup);
          const history = document.createElement('div');
          history.className = 'repl-history';
          history.setAttribute('role', 'log');
          history.setAttribute('aria-label', 'REPL history');
          const form = document.createElement('form');
          form.className = 'repl-form';
          const prompt = document.createElement('span');
          prompt.className = 'repl-prompt';
          prompt.setAttribute('aria-hidden', 'true');
          prompt.textContent = '>';
          const input = document.createElement('math-field');
          input.className = 'repl-input';
          input.setAttribute('aria-label', 'Auto Solve REPL');
          input.setAttribute('math-virtual-keyboard-policy', 'manual');
          input.setAttribute('virtual-keyboard-mode', 'off');
          input.setAttribute('smart-mode', '');
          input.setAttribute('placeholder', '\\text{Type math…}');
          form.append(prompt, input, count);
          form.addEventListener('submit', event => { event.preventDefault(); void submitRepl(view, input); });
          const moveReplCaretToEnd = () => {
            try { input.focus(); input.position = input.lastOffset; } catch (_) {}
          };
          input.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
              event.preventDefault(); event.stopImmediatePropagation();
              void submitRepl(view, input);
              return;
            }
            if (event.key === 'Escape') {
              event.preventDefault(); event.stopImmediatePropagation();
              try { field.focus(); } catch (_) {}
              return;
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              const forward = event.key === 'ArrowDown';
              if (forward && replHistoryCursor < 0) return;
              if (!forward && !replInputHistory.length) return;
              event.preventDefault(); event.stopImmediatePropagation();
              if (!forward) {
                if (replHistoryCursor < 0) replHistoryDraft = input.value || '';
                if (replHistoryCursor < replInputHistory.length - 1) replHistoryCursor++;
                input.value = replInputHistory[replInputHistory.length - 1 - replHistoryCursor] || '';
              } else if (replHistoryCursor > 0) {
                replHistoryCursor--;
                input.value = replInputHistory[replInputHistory.length - 1 - replHistoryCursor] || '';
              } else {
                replHistoryCursor = -1;
                input.value = replHistoryDraft || '';
              }
              moveReplCaretToEnd();
              return;
            }
          }, true);
          view.append(header, form, history);
          view._replRefs = { input, historyEl: history, countEl: count, stripEl: null, degButton, radButton };
          return view;
        }
        function renderReplStrip(view) {
          const refs = view._replRefs;
          if (!refs?.stripEl) return; // calculator layout has no preview strip
          const adapter = globalThis.MathNoteMathLiveAdapter, engine = globalThis.MathNoteMathEngine;
          const strip = refs.stripEl;
          if (!adapter || !engine) {
            if (strip.dataset.signature !== 'loading') { strip.dataset.signature = 'loading'; strip.textContent = 'Auto Solve engine is loading.'; }
            return;
          }
          const state = adapter.readDocument(field);
          const rows = state.status === 'ok' ? state.rows : [];
          const caret = Number.isInteger(caretRowIndex()) ? caretRowIndex() : Math.max(0, rows.length - 1);
          const raw = String(rows[caret] || '');
          let definitions = {};
          try { definitions = readActiveDefinitions(); } catch (_) {}
          const defSig = Object.entries(definitions).map(([name, def]) => `${name}=${def.value || def.source || ''}`).join('|');
          const signature = `${currentId || ''}|${caret}|${raw}|${defSig}|${replAngleUnit()}`;
          if (strip.dataset.signature === signature && strip.childElementCount) return;
          strip.dataset.signature = signature;
          strip.replaceChildren();
          if (!raw.trim()) {
            const empty = document.createElement('span');
            empty.className = 'repl-strip-empty';
            empty.textContent = `Line ${caret + 1}: empty`;
            strip.append(empty);
            return;
          }
          const stripped = adapter.stripAutosolveAnswerMarkers(raw).trim();
          const visible = stripped.replace(/(?:==|\.==|=)\s*$/, '').trim();
          const line = document.createElement('div');
          line.className = 'repl-strip-row';
          const gutter = document.createElement('span');
          gutter.className = 'ide-auto-line-number';
          gutter.textContent = String(caret + 1);
          const left = document.createElement('math-field');
          left.setAttribute('read-only', '');
          left.setAttribute('virtual-keyboard-mode', 'off');
          left.className = 'ide-auto-math';
          left.value = visible || stripped;
          line.append(gutter, left);
          try {
            const functions = adapter.readFunctionContext(rows, engine);
            const resultLatex = previewRowResult(raw, caret, definitions, functions);
            if (resultLatex) {
              const equals = document.createElement('span');
              equals.className = 'ide-auto-equals';
              equals.textContent = '=';
              const resultField = document.createElement('math-field');
              resultField.setAttribute('read-only', '');
              resultField.setAttribute('virtual-keyboard-mode', 'off');
              resultField.className = 'ide-auto-math ide-auto-result';
              resultField.value = resultLatex;
              line.append(equals, resultField);
            }
          } catch (_) {}
          strip.append(line);
        }
        function renderRepl(view) {
          if (!view) return;
          loadReplInputHistory();
          const refs = view._replRefs;
          if (!refs) return;
          const unit = replAngleUnit();
          refs.degButton.setAttribute('aria-pressed', String(unit === 'deg'));
          refs.radButton.setAttribute('aria-pressed', String(unit === 'rad'));
          const results = replResults();
          refs.countEl.textContent = `${results.length} ${results.length === 1 ? 'result' : 'results'}`;
          renderReplStrip(view);
          const exchanges = replExchanges();
          const signature = exchanges.map(entry => entry.id).join(',');
          if (view._replHistorySig === signature && refs.historyEl.childElementCount) return;
          view._replHistorySig = signature;
          refs.historyEl.replaceChildren();
          const inner = document.createElement('div');
          inner.className = 'repl-history-inner';
          refs.historyEl.append(inner);
          if (!exchanges.length) {
            const empty = document.createElement('div');
            empty.className = 'ide-panel-empty';
            empty.textContent = 'No REPL runs yet. Type 2+3 above and press Enter.';
            inner.append(empty);
            return;
          }
          for (const entry of exchanges) {
            if (entry.kind === 'input') {
              const line = document.createElement('div');
              line.className = 'repl-line repl-input-line';
              const promptSpan = document.createElement('span');
              promptSpan.className = 'repl-prompt';
              promptSpan.setAttribute('aria-hidden', 'true');
              promptSpan.textContent = '>';
              const math = document.createElement('math-field');
              math.setAttribute('read-only', '');
              math.setAttribute('virtual-keyboard-mode', 'off');
              math.className = 'ide-auto-math repl-input-history-math';
              math.value = entry.input || '';
              line.append(promptSpan, math);
              inner.append(line);
            } else if (entry.kind === 'result') {
              const line = document.createElement('div');
              line.className = 'repl-line repl-result-line';
              const math = document.createElement('math-field');
              math.setAttribute('read-only', '');
              math.setAttribute('virtual-keyboard-mode', 'off');
              math.className = 'ide-auto-math ide-auto-result';
              math.value = entry.latex || '';
              math.setAttribute('aria-label', `Result: ${entry.plain || entry.latex || ''}`);
              const actions = document.createElement('span');
              actions.className = 'repl-result-actions';
              const insertButton = document.createElement('button');
              insertButton.type = 'button';
              insertButton.className = 'repl-action-button';
              insertButton.textContent = 'Insert';
              insertButton.setAttribute('aria-label', 'Insert result into the note at the caret');
              insertButton.addEventListener('click', () => insertReplResult(view, entry));
              const copyButton = document.createElement('button');
              copyButton.type = 'button';
              copyButton.className = 'repl-action-button';
              copyButton.textContent = 'Copy';
              copyButton.setAttribute('aria-label', 'Copy result as LaTeX');
              copyButton.addEventListener('click', () => { void copyTextToClipboard(entry.latex || ''); });
              actions.append(insertButton, copyButton);
              line.append(math, actions);
              inner.append(line);
            } else if (entry.kind === 'decimal') {
              const line = document.createElement('div');
              line.className = 'repl-line repl-decimal-line';
              line.textContent = `≈ ${entry.plain || entry.latex || ''}`;
              inner.append(line);
            } else if (entry.kind === 'error') {
              const line = document.createElement('div');
              line.className = 'repl-line is-error';
              line.textContent = entry.text || '';
              inner.append(line);
            } else {
              const line = document.createElement('div');
              line.className = 'repl-line repl-info-line';
              line.textContent = entry.text || '';
              inner.append(line);
            }
          }
          requestAnimationFrame(() => { refs.historyEl.scrollTop = refs.historyEl.scrollHeight; });
        }
        function updateIdeStatus() {
          let rows, plain;
          const graph = activeGraphTab() && ensureGraphTabState(activeGraphTab());
          if (graph) {
            rows = graph.rows.map(row => String(row.latex || ''));
            plain = rows.join(' ').replace(/\\[A-Za-z]+/g, ' ').replace(/[{}_^]/g, ' ').trim();
          } else {
            const latex = String(field.value || '');
            plain = latex.replace(/\\[A-Za-z]+/g, ' ').replace(/[{}_^]/g, ' ').trim();
            rows = globalThis.MathNoteMathLiveAdapter?.readDocument(field)?.rows || latex.split(/\\\\/);
          }
          let definedVariables = 0;
          try { definedVariables = currentVariableState().activeList.length; } catch (_) { definedVariables = Object.keys(readActiveDefinitions?.() || {}).length; }
          const errors = ['#autosolve-feedback','#graph-line-status','#variable-limit-error'].filter(selector=>{const node=document.querySelector(selector);return node&&!node.hidden&&node.textContent.trim();}).length;
          document.querySelector('#ide-error-count').textContent = `${errors} ${errors === 1 ? 'issue' : 'issues'}`;
          // Count every line up to the last one that has math: blank rows in
          // the middle still count, trailing blank rows do not.
          let lastContentLine = -1;
          rows.forEach((row, index) => { if (String(row).trim()) lastContentLine = index; });
          document.querySelector('#ide-line-count').textContent = `${Math.max(1, lastContentLine + 1)} lines`;
          document.querySelector('#ide-word-count').textContent = `${plain ? plain.split(/\s+/).length : 0} words`;
          document.querySelector('#ide-variable-count').textContent = `${definedVariables} defined`;
          document.querySelector('#ide-widget-count').textContent = `${widgets.length} attachments`;
        }

        const definitionStorageKey = 'math-notepad-active-definitions-v1';
        const seenDefinitionPrompts = new Set();
        let definitionPrompt = null;
        let definitionPromptTimer = null;
        function readActiveDefinitions() {
          const all = readStoredJson(definitionStorageKey, {});
          return all[currentId] && typeof all[currentId] === 'object' ? all[currentId] : {};
        }
        function writeActiveDefinitions(definitions) {
          const all = readStoredJson(definitionStorageKey, {});
          all[currentId] = definitions;
          try { localStorage.setItem(definitionStorageKey, JSON.stringify(all)); } catch (_) {}
        }
        let consolePersistTimer = 0;
        let consoleStatusTimer = 0;
        function loadConsoleEntries() {
          if (consoleLoadedNoteId === currentId) return;
          consoleLoadedNoteId = currentId;
          const all = readStoredJson(consoleStorageKey, {});
          consoleEntries = currentId && Array.isArray(all[currentId])
            ? all[currentId].filter(entry => entry && typeof entry.text === 'string')
            : [];
        }
        function persistConsoleEntries() {
          if (consolePersistTimer) { window.clearTimeout(consolePersistTimer); consolePersistTimer = 0; }
          if (!currentId) return;
          const all = readStoredJson(consoleStorageKey, {});
          all[currentId] = consoleEntries.slice(-400);
          try { localStorage.setItem(consoleStorageKey, JSON.stringify(all)); } catch (_) {}
        }
        function schedulePersistConsoleEntries() {
          if (consolePersistTimer) return;
          consolePersistTimer = window.setTimeout(() => { consolePersistTimer = 0; persistConsoleEntries(); }, 450);
        }
        function scheduleConsoleStatusUpdate() {
          if (consoleStatusTimer) return;
          consoleStatusTimer = window.setTimeout(() => { consoleStatusTimer = 0; updateIdeStatus(); }, 120);
        }
        let consoleRelativeTime = false;
        try { consoleRelativeTime = localStorage.getItem('math-notepad-console-relative-v1') === 'true'; } catch (_) {}
        let consoleTimeTick = 0; // bumped every 30s while the panel is visible
        function formatConsoleTime(at) {
          const date = new Date(at);
          if (Number.isNaN(date.getTime())) return '';
          const pad = value => String(value).padStart(2, '0');
          return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
        }
        function formatConsoleRelative(at) {
          const diff = Math.max(0, Date.now() - Number(at || 0));
          const seconds = Math.floor(diff / 1000);
          if (seconds < 10) return 'just now';
          if (seconds < 60) return `${seconds}s ago`;
          const minutes = Math.floor(seconds / 60);
          if (minutes < 60) return `${minutes}m ago`;
          const hours = Math.floor(minutes / 60);
          if (hours < 24) return `${hours}h ago`;
          return `${Math.floor(hours / 24)}d ago`;
        }
        function consoleTimeLabel(entry) {
          return consoleRelativeTime ? formatConsoleRelative(entry.at) : formatConsoleTime(entry.at);
        }
        function consoleTimeTitle(entry) {
          return consoleRelativeTime ? formatConsoleTime(entry.at) : formatConsoleRelative(entry.at);
        }
        function copyTextToClipboard(text) {
          const value = String(text || '');
          const done = () => { try { showAutosolveFeedback('Copied.'); } catch (_) {} };
          if (navigator.clipboard?.writeText) {
            return navigator.clipboard.writeText(value).then(done).catch(() => {
              fallbackCopy();
              done();
            });
          }
          fallbackCopy();
          done();
          return Promise.resolve();
          function fallbackCopy() {
            try {
              const area = document.createElement('textarea');
              area.value = value;
              area.setAttribute('readonly', '');
              area.style.position = 'fixed'; area.style.opacity = '0';
              document.body.append(area);
              area.select();
              document.execCommand('copy');
              area.remove();
            } catch (_) {}
          }
        }
        let jumpHighlightTimer = 0;
        function highlightNoteLines(lines, className = 'is-jump-highlight', duration = 1800) {
          try { updateEditorLineRhythm(); } catch (_) {}
          const labels = [...document.querySelectorAll('#note-line-numbers .note-line-number')];
          labels.forEach(label => label.classList.remove('is-jump-highlight', 'is-var-highlight'));
          (lines || []).forEach(line => labels[Number(line) - 1]?.classList.add(className));
          window.clearTimeout(jumpHighlightTimer);
          if (duration > 0) {
            jumpHighlightTimer = window.setTimeout(() => {
              labels.forEach(label => label.classList.remove('is-jump-highlight', 'is-var-highlight'));
            }, duration);
          }
        }
        function clearNoteLineHighlights() {
          window.clearTimeout(jumpHighlightTimer);
          document.querySelectorAll('#note-line-numbers .note-line-number.is-jump-highlight, #note-line-numbers .note-line-number.is-var-highlight')
            .forEach(label => label.classList.remove('is-jump-highlight', 'is-var-highlight'));
        }
        // Move the MathLive caret to a 1-based note line, focus the field,
        // and briefly highlight the row. Shared by Console, LaTeX, Variables
        // and Functions navigation.
        function jumpToNoteLine(lineNumber) {
          const line = Number(lineNumber);
          if (!Number.isInteger(line) || line < 1) return false;
          try {
            if (tabKind(activeNoteTab()) !== 'note') {
              const noteTab = (noteTabs || []).find(tab => tabKind(tab) === 'note');
              if (noteTab) switchNoteTab(noteTab.id);
            }
          } catch (_) {}
          try {
            document.body.classList.remove('home-active');
            const screen = document.querySelector('#home-screen');
            if (screen) screen.hidden = true;
            const editor = document.querySelector('#editor-view');
            if (editor) editor.hidden = false;
          } catch (_) {}
          try {
            field.focus();
            const ranges = typeof mathliveRowOffsetRanges === 'function' ? mathliveRowOffsetRanges(field) : null;
            const range = ranges?.[line - 1];
            if (range) field.position = range.start;
            else {
              const doc = mathliveAdapter.readDocument(field);
              if (doc.status === 'ok') {
                let position = doc.wrapped ? '\\displaylines{'.length : 0;
                for (let index = 0; index < line - 1 && index < doc.rows.length; index++) position += doc.rows[index].length + 2;
                field.position = Math.min(position, field.lastOffset ?? position);
              }
            }
          } catch (_) {}
          scheduleCaretScroll();
          highlightNoteLines([line]);
          return true;
        }
        // 1-based lines after `afterIndex` (0-based definition row) that
        // reference a variable. Bound occurrences (d/dx, integrals, function
        // parameters) never count as references.
        function referencedVariableLines(rows, variable, { isFunction = false, afterIndex = -1 } = {}) {
          const lines = [];
          const pattern = isFunction
            ? new RegExp(`(?<![A-Za-z])${variable}\\s*\\(`)
            : new RegExp(`(?<![A-Za-z])${variable}(?![A-Za-z])`);
          (rows || []).forEach((row, index) => {
            if (index <= afterIndex) return;
            try { if (autosolveBoundVariables(row).has(variable)) return; } catch (_) {}
            const text = String(row || '')
              .replace(/\\(?:text|mathrm|operatorname|textrm|textbf|textit)\s*\{[^}]*\}/g, ' ')
              .replace(/\\[A-Za-z]+/g, ' ')
              .replace(/\\./g, ' ');
            if (pattern.test(text)) lines.push(index + 1);
          });
          return lines;
        }
        function recordConsoleEntry(level, text, extra = {}) {
          const message = String(text || '').trim();
          if (!message) return;
          if (!currentId && hasDraftContent()) { try { saveDraft(); } catch (_) {} }
          if (consoleLoadedNoteId !== currentId) {
            if (currentId === null) { consoleLoadedNoteId = null; consoleEntries = []; }
            else loadConsoleEntries();
          }
          const normalizedLevel = ['info', 'warn', 'error'].includes(level) ? level : 'info';
          const lineMatch = message.match(/^Line (\d+):/);
          const entryLine = Number.isInteger(extra.line) ? extra.line : (lineMatch ? Number(lineMatch[1]) : null);
          const entry = { id: makeId(), at: Date.now(), level: normalizedLevel, text: message };
          if (Number.isInteger(entryLine)) entry.line = entryLine;
          if (extra.tab) entry.tab = String(extra.tab);
          if (extra.action) entry.action = String(extra.action);
          if (typeof extra.input === 'string' && extra.input) entry.input = extra.input;
          if (typeof extra.output === 'string' && extra.output) entry.output = extra.output;
          if (Array.isArray(extra.vars) && extra.vars.length) entry.vars = extra.vars;
          if (extra.meta && typeof extra.meta === 'object' && !Array.isArray(extra.meta)) entry.meta = extra.meta;
          consoleEntries.push(entry);
          if (consoleEntries.length > 400) consoleEntries = consoleEntries.slice(-400);
          schedulePersistConsoleEntries();
          if (activeOutputTab === 'console') {
            // Only touch the console DOM while it is visible; batch rapid
            // bursts so logging never blocks typing.
            scheduleIdeRefresh(60);
          }
          scheduleConsoleStatusUpdate();
        }
        function recordAutosolveFailure(message) {
          let line = 1;
          try {
            const rows = mathliveAdapter.splitTopLevelRows(mathliveAdapter.unwrapDisplayLines(field.value || ''));
            let index = typeof caretRowIndex === 'function' ? caretRowIndex() : null;
            const hasTrigger = row => Boolean(row && mathliveAdapter.findTrigger?.(row));
            if (!Number.isInteger(index) || index < 0 || index >= rows.length || !hasTrigger(rows[index])) {
              let triggerIndex = -1;
              for (let i = rows.length - 1; i >= 0; i--) if (hasTrigger(rows[i])) { triggerIndex = i; break; }
              if (triggerIndex >= 0) index = triggerIndex;
              else {
                index = rows.length - 1; while (index >= 0 && !rows[index].trim()) index--;
              }
            }
            line = Math.max(1, index + 1);
          } catch (_) {}
          const key = `${currentId || ''}|${line}|${message}`;
          if (key === lastAutosolveFailureKey) return;
          lastAutosolveFailureKey = key;
          recordConsoleEntry('error', `Line ${line}: Auto solve failed [${message}]`, { line, tab: 'autosolve', action: 'auto-solve' });
        }
        function resetVariableTracking() {
          variableSnapshot = new Map();
          variableTrackingSilent = true;
          variableOverflowKey = '';
          variableWarnKeys.clear();
          clearVariableError(false);
        }
        function variableColorOf(row) {
          const match = String(row || '').trim().match(/^\\textcolor\{([^{}]+)\}\{[\s\S]*\}$/);
          return match ? match[1].trim() : null;
        }
        function stripBlueWrapper(row) {
          let clean = mathliveAdapter.stripAutosolveAnswerMarkers(row).trim();
          for (let pass = 0; pass < 8; pass++) {
            const match = clean.match(/^\\textcolor\{[^{}]+\}\{([\s\S]*)\}$/);
            if (!match) break;
            clean = match[1].trim();
          }
          return clean;
        }
        function isBlueWrapped(row) {
          return Boolean(variableColorOf(row));
        }
        // Matches `let`, `\text{let}`, and `letx=1` (MathLive often drops the
        // space). Returns the text after the keyword, or null.
        function letKeywordTail(row) {
          const clean = stripBlueWrapper(row).trim();
          const match = clean.match(/^(?:\\text\{\s*let\s*\}|\\mathrm\{\s*let\s*\}|\\operatorname\{\s*let\s*\}|let)\s*([\s\S]*)$/i);
          return match ? match[1].trim() : null;
        }
        function balancedLatexDelimiters(value) {
          let braces = 0, parens = 0;
          for (let i = 0; i < value.length; i++) {
            const ch = value[i];
            if (ch === '\\') { i++; continue; }
            if (ch === '{') braces++;
            else if (ch === '}') { if (--braces < 0) return false; }
            else if (ch === '(') parens++;
            else if (ch === ')') { if (--parens < 0) return false; }
          }
          return braces === 0 && parens === 0;
        }
        function parseLetAssignment(row) {
          const clean = stripBlueWrapper(row);
          if (!clean) return null;
          const latex = clean.replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').trim();
          // A function definition such as f(x)=x^2+3x is a Let definition
          // too: it is displayed in the Variables board and expanded by the
          // math engine, while its parameter stays bound to the function.
          const fn = latex.match(/^([A-Za-z])\s*\(\s*([A-Za-z])\s*\)\s*=\s*([\s\S]+)$/);
          if (fn) {
            const value = fn[3].trim();
            if (value && !/==/.test(value) && balancedLatexDelimiters(value)) {
              const displayValue = value.replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').replace(/\s+/g, ' ').trim();
              return { variable: fn[1], parameter: fn[2], displayName: `${fn[1]}(${fn[2]})`, value, displayValue, source: `${fn[1]}(${fn[2]})=${value}`, isFunction: true };
            }
            return null;
          }
          let match = latex.match(/^([A-Za-z])\s*=\s*([\s\S]+)$/);
          let variable = match?.[1];
          let rawValue = match?.[2];
          if (!match) {
            // `x+1=y` defines y as x+1.
            const reverse = latex.match(/^([\s\S]+?)\s*=\s*([A-Za-z])$/);
            if (reverse && !new RegExp(`(^|[^A-Za-z\\\\])${reverse[2]}([^A-Za-z]|$)`).test(reverse[1])) {
              match = reverse; variable = reverse[2]; rawValue = reverse[1];
            }
          }
          if (!match) return null;
          const value = rawValue.trim();
          if (!value || /==/.test(value)) return null;
          if (!balancedLatexDelimiters(value)) return null;
          const displayValue = value.replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').replace(/\s+/g, ' ').trim();
          return { variable, value, displayValue, source: `${variable}=${value}` };
        }
        // A `Let` row opens a definition block; every non-empty row below it is
        // part of the block, and the first empty row closes it.
        function letBlockState(rows) {
          const definitions = [];
          const blockRows = new Set();
          const blocks = [];
          let block = null;
          (rows || []).forEach((row, index) => {
            const clean = stripBlueWrapper(row).trim();
            const letTail = letKeywordTail(row);
            if (!block) {
              if (letTail !== null) {
                block = { start: index, end: index };
                blockRows.add(index);
                // `let x=1` on one line defines x immediately.
                if (letTail) {
                  const parsed = parseLetAssignment(letTail);
                  if (parsed) definitions.push({ ...parsed, rowIndex: index, occurrence: 0, colored: Boolean(variableColorOf(row)), rawRow: row, fromLet: true });
                }
              }
              return;
            }
            if (!clean) { blocks.push(block); block = null; return; }
            blockRows.add(index);
            block.end = index;
            // Another `let x=2` inside the block redefines x from here on.
            const nestedTail = letKeywordTail(row);
            if (nestedTail !== null) {
              if (nestedTail) {
                const parsedNested = parseLetAssignment(nestedTail);
                if (parsedNested) definitions.push({ ...parsedNested, rowIndex: index, occurrence: 0, colored: Boolean(variableColorOf(row)), rawRow: row, fromLet: true });
              }
              return;
            }
            const parsed = parseLetAssignment(clean);
            if (parsed) definitions.push({ ...parsed, rowIndex: index, occurrence: 0, colored: Boolean(variableColorOf(row)), rawRow: row, fromLet: true });
          });
          if (block) blocks.push(block);
          return { definitions, blockRows, blocks };
        }
        // Rows that still carry a full-row \textcolor wrapper from an earlier
        // Let block but are no longer inside one (for example after a blank
        // row was inserted above them). =LET saved-variable rows wrap only the
        // variable itself and ordinary definitions keep their blue marker, so
        // neither is included here.
        function staleLetColorRowIndexes(rows, letState = letBlockState(rows)) {
          const stale = [];
          (rows || []).forEach((row, index) => {
            if (letState.blockRows.has(index)) return;
            if (!/^\s*\\textcolor\{[^{}]+\}\{[\s\S]*\}\s*$/.test(String(row || '').trim())) return;
            if (parseVariableAssignment(row)) return;
            if (letKeywordTail(row) !== null) return;
            stale.push(index);
          });
          return stale;
        }
        function parseVariableAssignment(row) {
          // `x+1=\textcolor{accent}{y}` is a variable saved with =LET.
          const saved = String(row || '').match(/^([\s\S]+?)=\s*\\textcolor\{[^{}]+\}\{\s*([A-Za-z])\s*\}\s*$/);
          if (saved) {
            const value = saved[1].trim();
            if (value && !/==/.test(value)) {
              const displayValue = value.replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').replace(/\s+/g, ' ').trim();
              return { variable: saved[2], value, displayValue, source: `${saved[2]}=${value}`, saved: true };
            }
          }
          const clean = stripBlueWrapper(row);
          if (!clean) return null;
          let latex = clean.replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').trim();
          latex = latex.replace(/\\[,;:!]/g, ' ').replace(/\\(?:quad|qquad|enspace|thinspace|space)(?![A-Za-z])/g, ' ').replace(/\s+/g, ' ').trim();
          const match = latex.match(/^\(\s*([A-Za-z])\s*==\s*([\s\S]+?)\s*\)$/);
          if (!match) return null;
          const value = match[2].trim();
          if (!value || /==/.test(value)) return null;
          let braces = 0, parens = 0;
          for (let i = 0; i < value.length; i++) {
            const ch = value[i];
            if (ch === '\\') { i++; continue; }
            if (ch === '{') braces++;
            else if (ch === '}') { if (--braces < 0) return null; }
            else if (ch === '(') parens++;
            else if (ch === ')') { if (--parens < 0) return null; }
          }
          if (braces !== 0 || parens !== 0) return null;
          const displayValue = value.replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').replace(/\s+/g, ' ').trim();
          return { variable: match[1], value, displayValue, source: clean };
        }
        function definitionRows(rows = mathliveAdapter.splitTopLevelRows(mathliveAdapter.unwrapDisplayLines(field.value || ''))) {
          const occurrences = new Map();
          const parsedRows = rows.map((row, index) => {
            const parsed = parseVariableAssignment(row);
            if (!parsed) return null;
            const identity = `${parsed.variable}:${parsed.source}`;
            const occurrence = occurrences.get(identity) || 0;
            occurrences.set(identity, occurrence + 1);
            return { variable: parsed.variable, value: parsed.value, displayValue: parsed.displayValue, rowIndex: index, source: parsed.source, occurrence };
          }).filter(Boolean);
          const letDefinitions = letBlockState(rows).definitions.map(def => ({
            variable: def.variable, value: def.value, displayValue: def.displayValue,
            displayName: def.displayName, parameter: def.parameter, isFunction: Boolean(def.isFunction),
            rowIndex: def.rowIndex, source: def.source, occurrence: 0, fromLet: true
          }));
          return [...parsedRows, ...letDefinitions].sort((a, b) => a.rowIndex - b.rowIndex);
        }
        function currentVariableState(providedRows) {
          const documentState = mathliveAdapter.readDocument(field);
          const rows = providedRows || (documentState.status === 'ok' ? documentState.rows : []);
          const occurrences = new Map();
          const definitions = [];
          const letState = letBlockState(rows);
          const letByRow = new Map(letState.definitions.map(def => [def.rowIndex, def]));
          rows.forEach((row, index) => {
            const letDefinition = letByRow.get(index);
            if (letDefinition) {
              definitions.push({ ...letDefinition, colored: isBlueWrapped(row), rawRow: row });
              return;
            }
            const parsed = parseVariableAssignment(row);
            if (!parsed) return;
            const identity = `${parsed.variable}:${parsed.source}`;
            const occurrence = occurrences.get(identity) || 0;
            occurrences.set(identity, occurrence + 1);
            definitions.push({ ...parsed, rowIndex: index, occurrence, colored: isBlueWrapped(row) || Boolean(parsed.saved), rawRow: row });
          });
          const distinct = [];
          for (const def of definitions) if (!distinct.includes(def.variable)) distinct.push(def.variable);
          // A variable defined more than once (e.g. x=1 then x=c in a Let
          // block) is ambiguous: exclude it from Auto Solve instead of
          // silently letting one definition shadow the other.
          const definitionCounts = new Map();
          for (const def of definitions) definitionCounts.set(def.variable, (definitionCounts.get(def.variable) || 0) + 1);
          const conflicts = distinct.filter(variable => definitionCounts.get(variable) > 1);
          const allowedVariables = new Set(distinct.filter(variable => !conflicts.includes(variable)).slice(0, MAX_ACTIVE_VARIABLES));
          const activeByVariable = new Map();
          const activeOrder = [];
          const overflow = [];
          for (const def of definitions) {
            if (conflicts.includes(def.variable)) continue;
            if (!allowedVariables.has(def.variable)) { overflow.push(def); continue; }
            if (!activeByVariable.has(def.variable)) activeOrder.push(def.variable);
            activeByVariable.set(def.variable, def);
          }
          const activeList = activeOrder.map(variable => activeByVariable.get(variable)).sort((a, b) => a.rowIndex - b.rowIndex);
          return { documentState, rows, definitions, activeByVariable, activeList, overflow, distinct, allowedVariables, letState, conflicts };
        }
        function showVariableError(message) {
          const node = document.querySelector('#variable-limit-error');
          if (!node) return;
          const changed = node.textContent !== message || node.hidden;
          node.textContent = message;
          node.hidden = !message;
          if (changed) updateIdeStatus();
        }
        function clearVariableError(updateStatus = true) {
          const node = document.querySelector('#variable-limit-error');
          if (!node || node.hidden) return;
          node.textContent = ''; node.hidden = true;
          if (updateStatus) updateIdeStatus();
        }
        function mathliveRowOffsetRanges(mathfield) {
          try {
            const model = mathfield._mathfield?.model || mathfield.model;
            const rows = model?.root?.rows;
            if (!rows || typeof model.offsetOf !== 'function') return null;
            const ranges = [];
            for (const row of rows) {
              let start = Infinity, end = -Infinity;
              const cells = Array.isArray(row) ? row : [row];
              for (const cell of cells) {
                const atoms = Array.isArray(cell) ? cell : [cell];
                for (const atom of atoms) {
                  if (!atom) continue;
                  const atomStart = model.offsetOf(atom);
                  const atomEnd = model.offsetOf(atom.lastChild || atom);
                  if (Number.isFinite(atomStart) && atomStart >= 0) start = Math.min(start, atomStart);
                  if (Number.isFinite(atomEnd) && atomEnd >= 0) end = Math.max(end, atomEnd);
                  else if (Number.isFinite(atomStart) && atomStart >= 0) end = Math.max(end, atomStart);
                }
              }
              ranges.push(start === Infinity ? null : { start, end: end + 1 });
            }
            return ranges;
          } catch (_) { return null; }
        }
        function colorVariableRows(allowedVariables) {
          let documentState = mathliveAdapter.readDocument(field);
          if (documentState.status !== 'ok') return;
          const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2878ff';
          let letState = letBlockState(documentState.rows);
          // A row pushed out of a Let block keeps its accent wrapper until it
          // is explicitly removed. Strip those stale wrappers right away.
          const staleRows = staleLetColorRowIndexes(documentState.rows, letState);
          if (staleRows.length) {
            const strippedRows = documentState.rows.slice();
            for (const index of staleRows) strippedRows[index] = stripBlueWrapper(strippedRows[index]);
            const savedPosition = Number.isInteger(field.position) ? field.position : null;
            variableColoring = true;
            try {
              field.value = documentState.wrapped ? `\\displaylines{${strippedRows.join('\\\\')}}` : strippedRows.join('\\\\');
              if (savedPosition !== null) field.position = Math.min(savedPosition, field.lastOffset ?? savedPosition);
            } catch (_) {} finally { window.setTimeout(() => { variableColoring = false; }, 30); }
            const refreshed = mathliveAdapter.readDocument(field);
            if (refreshed.status !== 'ok') return;
            documentState = refreshed;
            letState = letBlockState(documentState.rows);
          }
          const targetColors = new Map();
          documentState.rows.forEach((row, index) => {
            const parsed = parseVariableAssignment(row);
            // =LET rows already carry their own accent marker.
            if (parsed && !parsed.saved && allowedVariables.has(parsed.variable) && !isBlueWrapped(row)) targetColors.set(index, 'blue');
          });
          // Everything in a `Let` block gets the accent color, from the
          // keyword through the last row before the terminating empty line.
          for (const index of letState.blockRows) if (!targetColors.has(index)) targetColors.set(index, accent);
          if (typeof field.applyStyle !== 'function') {
            // Fallback for environments without MathLive style commands.
            const rows = documentState.rows.slice();
            let changed = false;
            for (const [index, color] of targetColors) {
              if (isBlueWrapped(rows[index])) continue;
              rows[index] = `\\textcolor{${color}}{${rows[index]}}`; changed = true;
            }
            if (!changed) return;
            const body = rows.join('\\\\');
            const savedPosition = Number.isInteger(field.position) ? field.position : null;
            try {
              field.value = `\\displaylines{${body}}`;
              if (savedPosition !== null) field.position = Math.min(savedPosition, field.lastOffset ?? savedPosition);
            } catch (_) {}
            return;
          }
          const undoHost = field._mathfield;
          const undoManager = undoHost?.undoManager;
          const undoModel = undoHost?.model;
          const undoBaseIndex = undoManager && Array.isArray(undoManager.stack) ? undoManager.index : -1;
          variableColoring = true;
          try {
          for (const targetIndex of [...targetColors.keys()].sort((a, b) => b - a)) {
            const doc = mathliveAdapter.readDocument(field);
            if (doc.status !== 'ok') break;
            const rows = doc.rows;
            if (targetIndex >= rows.length || isBlueWrapped(rows[targetIndex])) continue;
            const ranges = mathliveRowOffsetRanges(field);
            let range = ranges && ranges.length === rows.length ? ranges[targetIndex] : null;
            if (!range) {
              let start = doc.wrapped ? '\\displaylines{'.length : 0;
              for (let i = 0; i < targetIndex; i++) start += rows[i].length + 2;
              range = { start, end: start + rows[targetIndex].length };
            }
            const savedPosition = Number.isInteger(field.position) ? field.position : null;
            let savedSelection = null;
            try { savedSelection = field.selection ? JSON.parse(JSON.stringify(field.selection)) : null; } catch (_) {}
            try {
              field.applyStyle({ color: targetColors.get(targetIndex) }, { range: [range.start, range.end] });
            } catch (_) { break; }
            try {
              if (savedPosition !== null && field.position !== savedPosition) field.position = Math.min(savedPosition, field.lastOffset ?? savedPosition);
              if (savedSelection && JSON.stringify(field.selection) !== JSON.stringify(savedSelection)) field.selection = savedSelection;
            } catch (_) {}
          }
          } finally { window.setTimeout(() => { variableColoring = false; }, 30); }
          // Styling is a presentation-only change: fold MathLive's color
          // snapshots into the existing undo entry so Cmd/Ctrl+Z still undoes
          // the user's last typing action instead of stripping the blue color
          // and having the debounced detector immediately re-apply it.
          if (undoManager && undoModel && undoBaseIndex >= 0 && Array.isArray(undoManager.stack)) {
            try {
              undoManager.stack.length = undoBaseIndex + 1;
              undoManager.index = undoBaseIndex;
              if (typeof undoModel.getState === 'function') undoManager.stack[undoBaseIndex] = undoModel.getState();
              undoManager.lastOp = '';
              const normalizeForUndo = value => {
                if (Array.isArray(value)) return value.map(normalizeForUndo);
                if (!value || typeof value !== 'object') return value;
                const normalized = {};
                for (const [name, child] of Object.entries(value)) {
                  if (name === 'color' || name === 'verbatimColor' || name === 'backgroundColor' || name === 'verbatimBackgroundColor') continue;
                  const next = normalizeForUndo(child);
                  if (name === 'style' && next && typeof next === 'object' && !Array.isArray(next) && !Object.keys(next).length) continue;
                  normalized[name] = next;
                }
                // A smart-fence placeholder `?` renders like the matching closing
                // delimiter, so treat both states as the same logical math.
                if (normalized.rightDelim === '?') {
                  const matchingClose = { '(': ')', '[': ']', '\{': '\}', '|': '|', '\langle': '\rangle' };
                  if (matchingClose[normalized.leftDelim]) normalized.rightDelim = matchingClose[normalized.leftDelim];
                }
                return normalized;
              };
              const logicalStateKey = state => {
                try { return JSON.stringify(normalizeForUndo(state?.content)); } catch (_) { return ''; }
              };
              const topKey = logicalStateKey(undoManager.stack[undoManager.index]);
              // Drop trailing no-op snapshots (for example smart-fence closing
              // or selection-only states) that serialize to the same logical
              // content, so one undo immediately changes the math.
              while (undoManager.index > 0 && topKey && logicalStateKey(undoManager.stack[undoManager.index - 1]) === topKey) {
                undoManager.stack.splice(undoManager.index - 1, 1);
                undoManager.index -= 1;
              }
            } catch (_) {}
          }
        }
        function applyVariableBoardEdit(def, raw) {
          const match = String(raw || '').trim().match(/^([A-Za-z])(?:\s*\(\s*([A-Za-z])\s*\))?\s*=\s*([\s\S]+)$/);
          if (!match) return { ok: false, error: `Line ${def.rowIndex + 1}: Enter a variable as x = value.` };
          const variable = match[1];
          const parameter = match[2] || null;
          const value = match[3].trim();
          if (!value || /==/.test(value)) return { ok: false, error: `Line ${def.rowIndex + 1}: Enter a variable as x = value.` };
          const doc = mathliveAdapter.readDocument(field);
          if (doc.status !== 'ok') return { ok: false, error: 'Could not read the current note.' };
          const state = currentVariableState(doc.rows);
          let target = state.activeByVariable.get(def.variable);
          if (!target || target.rowIndex !== def.rowIndex) {
            const byRow = state.definitions.find(item => item.rowIndex === def.rowIndex && state.allowedVariables.has(item.variable));
            if (byRow) target = byRow;
          }
          if (!target) return { ok: false, error: `Line ${def.rowIndex + 1}: This variable definition is no longer in the note.` };
          if (variable !== target.variable && state.activeByVariable.size >= MAX_ACTIVE_VARIABLES && !state.activeByVariable.has(variable)) {
            return { ok: false, error: `Only ${MAX_ACTIVE_VARIABLES} variables are allowed. Remove a variable before adding ${variable}.` };
          }
          if (variable !== target.variable && state.activeByVariable.has(variable)) {
            const other = state.activeByVariable.get(variable);
            if (other.rowIndex !== target.rowIndex) return { ok: false, error: `Line ${target.rowIndex + 1}: Variable ${variable} is already defined on line ${other.rowIndex + 1}.` };
          }
          const rows = doc.rows.slice();
          const rowIndex = target.rowIndex;
          const isLetRow = Boolean(target.fromLet)
            || letBlockState(doc.rows).definitions.some(def => def.rowIndex === rowIndex);
          rows[rowIndex] = isLetRow
            ? (parameter ? `${variable}(${parameter})=${value}` : `${variable}=${value}`)
            : `\\textcolor{blue}{\\left(${variable}==${value}\\right)}`;
          const body = rows.join('\\\\');
          const savedPosition = Number.isInteger(field.position) ? field.position : null;
          try {
            field.value = doc.wrapped ? `\\displaylines{${body}}` : body;
            if (savedPosition !== null) field.position = Math.min(savedPosition, field.lastOffset ?? savedPosition);
          } catch (_) { return { ok: false, error: 'The variable could not be updated in the note.' }; }
          clearVariableError(false);
          variablesBoardSignature = '';
          syncVariableDefinitions({ color: true, log: true });
          scheduleIdeRefresh(0);
          scheduleDraftSave(0);
          return { ok: true, variable };
        }
        function syncVariableDefinitions({ color = true, log = true } = {}) {
          const documentState = mathliveAdapter.readDocument(field);
          if (documentState.status !== 'ok') return;
          let state = currentVariableState(documentState.rows);
          if (color) {
            const needsColor = state.definitions.some(def => state.allowedVariables.has(def.variable) && !def.colored)
              || [...(state.letState?.blockRows || [])].some(index => !isBlueWrapped(state.rows[index]))
              || staleLetColorRowIndexes(state.rows, state.letState).length > 0;
            if (needsColor) {
              colorVariableRows(state.allowedVariables);
              const refreshed = mathliveAdapter.readDocument(field);
              if (refreshed.status === 'ok') state = currentVariableState(refreshed.rows);
              // Definitions changed, so recompute an open/queued Auto Solve
              // request with the new variable values.
              autosolveSuppression = null;
              window.setTimeout(() => { autosolveSuppression = null; try { evaluateAutosolveTrigger(); } catch (_) {} }, 80);
            }
          }
          const overflowDef = state.overflow[0] || null;
          const overflowKey = state.overflow.map(def => `${def.rowIndex}:${def.source}`).join('|');
          const conflictVariable = state.conflicts?.[0] || null;
          const conflictLines = conflictVariable
            ? state.definitions.filter(def => def.variable === conflictVariable).map(def => def.rowIndex + 1)
            : [];
          const conflictKey = conflictVariable ? `${conflictVariable}:${conflictLines.join(',')}` : '';
          if (conflictVariable) {
            showVariableError(`Variable ${conflictVariable} is defined more than once (lines ${conflictLines.join(', ')}). Remove a duplicate definition.`);
            if (log && !variableTrackingSilent && conflictKey !== variableOverflowKey) {
              recordConsoleEntry('error', `Duplicate variable definition [${conflictVariable}: lines ${conflictLines.join(', ')}]`);
            }
          } else if (overflowDef) {
            showVariableError(`Line ${overflowDef.rowIndex + 1}: Only ${MAX_ACTIVE_VARIABLES} variables are allowed. "${overflowDef.variable} = ${overflowDef.displayValue}" was not added.`);
            if (log && !variableTrackingSilent && overflowKey !== variableOverflowKey) {
              recordConsoleEntry('error', `Line ${overflowDef.rowIndex + 1}: Variable limit reached [${overflowDef.variable} = ${overflowDef.displayValue}; maximum ${MAX_ACTIVE_VARIABLES} variables]`);
            }
          } else {
            clearVariableError(false);
          }
          variableOverflowKey = conflictVariable ? conflictKey : overflowKey;
          const stored = {};
          for (const [variable, def] of state.activeByVariable) {
            stored[variable] = { value: def.value, source: def.source, rowIndex: def.rowIndex, occurrence: def.occurrence, displayValue: def.displayValue };
          }
          if (currentId) {
            const existing = readActiveDefinitions();
            if (JSON.stringify(existing) !== JSON.stringify(stored)) writeActiveDefinitions(stored);
          }
          const nextSnapshot = new Map();
          for (const def of state.activeList) nextSnapshot.set(def.variable, { line: def.rowIndex + 1, rowIndex: def.rowIndex, variable: def.variable, value: def.displayValue, display: `${def.displayName || def.variable} = ${def.displayValue}`, source: def.source });
          if (log && !variableTrackingSilent) {
            const matchedOld = new Set(), matchedNew = new Set();
            for (const [variable, now] of nextSnapshot) {
              const old = variableSnapshot.get(variable);
              if (!old) continue;
              matchedOld.add(variable); matchedNew.add(variable);
              if (old.display !== now.display) recordConsoleEntry('info', `Line ${now.line}: New variable change [${old.display} TO ${now.display}]`, { line: now.line, tab: 'variables', action: 'variable-change', vars: [{ name: variable, from: old.value ?? old.display, to: now.value ?? now.display }] });
            }
            const remainingOld = [...variableSnapshot.entries()].filter(([variable]) => !matchedOld.has(variable));
            const remainingNew = [...nextSnapshot.entries()].filter(([variable]) => !matchedNew.has(variable));
            for (const [oldVariable, old] of [...remainingOld]) {
              const match = remainingNew.find(([, now]) => now.rowIndex === old.rowIndex);
              if (!match) continue;
              const [newVariable, now] = match;
              const oldIndex = remainingOld.findIndex(([variable]) => variable === oldVariable);
              const newIndex = remainingNew.findIndex(([variable]) => variable === newVariable);
              remainingOld.splice(oldIndex, 1); remainingNew.splice(newIndex, 1);
              recordConsoleEntry('info', `Line ${now.line}: New variable change [${old.display} TO ${now.display}]`, { line: now.line, tab: 'variables', action: 'variable-change', vars: [{ name: newVariable, from: old.value ?? old.display, to: now.value ?? now.display }] });
            }
            for (const [, old] of remainingOld) recordConsoleEntry('info', `Line ${old.line}: Variable removed [${old.display}]`, { line: old.line, tab: 'variables', action: 'variable-change', vars: [{ name: old.variable || '', from: old.value ?? old.display, to: '' }] });
            for (const [variable, now] of remainingNew) recordConsoleEntry('info', `Line ${now.line}: New variable [${now.display}]`, { line: now.line, tab: 'variables', action: 'variable-change', vars: [{ name: variable, from: '', to: now.value ?? now.display }] });
            // Warn producers (one per variable per state change, deduped):
            // unused variables, and undefined variables used on a `==` line.
            for (const def of state.activeList) {
              const usedLines = referencedVariableLines(state.rows, def.variable, { isFunction: Boolean(def.isFunction), afterIndex: def.rowIndex });
              const unusedKey = `unused:${currentId || ''}:${def.variable}:${def.rowIndex}`;
              if (!usedLines.length) {
                if (!variableWarnKeys.has(unusedKey)) {
                  variableWarnKeys.add(unusedKey);
                  recordConsoleEntry('warn', `Line ${def.rowIndex + 1}: Variable ${def.displayName || def.variable} is defined but never used`, { line: def.rowIndex + 1, tab: 'variables', action: 'variable-unused' });
                }
              } else variableWarnKeys.delete(unusedKey);
            }
            try {
              const definedNames = new Set(state.activeList.map(def => def.variable));
              const functionNames = new Set(Object.keys(mathliveAdapter.readFunctionContext?.(state.rows, globalThis.MathNoteMathEngine) || {}));
              state.rows.forEach((row, rowIndex) => {
                if (!row || !mathliveAdapter.findTrigger?.(row)) return;
                let bound = new Set();
                try { bound = autosolveBoundVariables(row); } catch (_) {}
                const text = String(row)
                  .replace(/\\(?:text|mathrm|operatorname|textrm|textbf|textit)\s*\{[^}]*\}/g, ' ')
                  .replace(/\\[A-Za-z]+/g, ' ')
                  .replace(/\\./g, ' ');
                for (const match of text.matchAll(/(?<![A-Za-z])([A-Za-z])(?![A-Za-z])/g)) {
                  const name = match[1];
                  if (definedNames.has(name) || functionNames.has(name) || bound.has(name) || name === 'e') continue;
                  const warnKey = `undefined:${currentId || ''}:${name}:${rowIndex + 1}`;
                  if (variableWarnKeys.has(warnKey)) continue;
                  variableWarnKeys.add(warnKey);
                  recordConsoleEntry('warn', `Line ${rowIndex + 1}: Variable ${name} is used but not defined`, { line: rowIndex + 1, tab: 'variables', action: 'variable-undefined' });
                }
              });
            } catch (_) {}
          }
          variableSnapshot = nextSnapshot;
          variableTrackingSilent = false;
          variablesBoardSignature = '';
          updateIdeStatus();
          if (activeOutputTab === 'variables') refreshIdePanels();
        }
        function renderNoteDefinitions() {
          const panel=document.querySelector('#note-definitions');
          if (!panel) return;
          panel.replaceChildren(); panel.hidden=true;
        }
        // =LET saves the line above as a variable. Either side may be the name
        // (`x+1=y` or `y=x+1`), or name it explicitly with `=LET(y)` after any
        // line. The =LET row is removed and the `=y` part is highlighted.
        function applyLetCommand() {
          const doc = mathliveAdapter.readDocument(field);
          if (doc.status !== 'ok') return false;
          const rows = doc.rows.slice();
          const readLetRow = row => {
            const stripped = stripBlueWrapper(row).replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').replace(/[{}\s]/g, '');
            const match = stripped.match(/^=LET(?:\(([A-Za-z])\))?$/i);
            return match ? { variable: match[1] || null } : null;
          };
          let letIndex = caretRowIndex();
          if (!Number.isInteger(letIndex) || !readLetRow(rows[letIndex] || '')) {
            letIndex = rows.length - 1;
            while (letIndex >= 0 && !readLetRow(rows[letIndex] || '')) letIndex--;
          }
          if (letIndex < 0) return false;
          const requested = readLetRow(rows[letIndex] || '')?.variable || null;
          let sourceIndex = letIndex - 1;
          while (sourceIndex >= 0 && !String(rows[sourceIndex]).trim()) sourceIndex--;
          if (sourceIndex < 0) { showAutosolveFeedback('Use =LET after a line, or write =LET(y) to name the variable.'); return false; }
          const source = stripBlueWrapper(rows[sourceIndex]).trim();
          const sides = source.match(/^([\s\S]+?)=([\s\S]+)$/);
          const left = sides ? sides[1].trim() : source;
          const right = sides ? sides[2].trim() : '';
          const single = value => /^[A-Za-z]$/.test(value);
          let variable = requested;
          let expression = '';
          if (variable) {
            expression = sides ? (single(right) ? left : single(left) ? right : source) : source;
          } else if (sides) {
            if (single(right) && !single(left)) { variable = right; expression = left; }
            else if (single(left) && !single(right)) { variable = left; expression = right; }
            else if (single(right)) { variable = right; expression = left; }
          }
          if (!variable || !expression || /==/.test(expression)) {
            showAutosolveFeedback('Use =LET after a line like x+1=y or y=x+1, or write =LET(y) to name the variable.');
            return false;
          }
          const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2878ff';
          rows[sourceIndex] = `${expression}=\\textcolor{${accent}}{${variable}}`;
          rows.splice(letIndex, 1);
          const savedPosition = Number.isInteger(field.position) ? field.position : null;
          try {
            field.value = doc.wrapped ? `\\displaylines{${rows.join('\\\\')}}` : rows.join('\\\\');
            if (savedPosition !== null) field.position = Math.min(savedPosition, field.lastOffset ?? savedPosition);
          } catch (_) { return false; }
          autosolveSuppression = null;
          // The =LET row was removed, so any answer state from an earlier
          // solve now points at shifted rows. Drop it instead of letting it
          // block the next `y==`.
          lastAutosolveState = null;
          autosolvePendingRequest = null;
          variableSnapshot = new Map();
          variablesBoardSignature = '';
          recordConsoleEntry('info', `Saved variable [${variable} = ${expression}]`);
          scheduleDefinitionPromptDetection();
          scheduleIdeRefresh(0);
          return true;
        }
        // =RESET(all) / =RESET(y,x): clears earlier variable definitions by
        // emptying their values (x=22 becomes x=) up to the reset line.
        function applyResetCommands() {
          const doc = mathliveAdapter.readDocument(field);
          if (doc.status !== 'ok') return false;
          const rows = doc.rows;
          let resetIndex = -1, resetVars = null;
          rows.forEach((row, index) => {
            const clean = stripBlueWrapper(row)
              .replace(/\\left\s*/g, '').replace(/\\right\s*/g, '')
              .replace(/[{}]/g, '').replace(/\s+/g, '');
            const match = clean.match(/^=RESET\((.*)\)$/i);
            if (!match) return;
            resetIndex = index;
            const arg = match[1].toLowerCase();
            resetVars = arg === 'all' ? 'all' : arg.split(',').map(value => value.trim()).filter(value => /^[a-z]$/.test(value));
          });
          if (resetIndex < 0 || !resetVars || (!Array.isArray(resetVars) && resetVars !== 'all') || (Array.isArray(resetVars) && !resetVars.length)) return false;
          const affected = name => resetVars === 'all' || resetVars.includes(name.toLowerCase());
          let changed = false;
          for (let index = 0; index < resetIndex; index++) {
            const clean = stripBlueWrapper(rows[index]).trim();
            const direct = clean.match(/^([A-Za-z])\s*=\s*(.+)$/);
            const reverse = clean.match(/^.+=\s*([A-Za-z])\s*$/);
            const saved = clean.match(/^.+=\s*\\textcolor\{[^{}]+\}\{\s*([A-Za-z])\s*\}$/);
            if (direct && affected(direct[1]) && direct[2].replace(/=/g, '').trim()) { rows[index] = `${direct[1]}=`; changed = true; }
            else if (saved && affected(saved[1])) { rows[index] = `${saved[1]}=`; changed = true; }
            else if (!direct && reverse && affected(reverse[1])) { rows[index] = `${reverse[1]}=`; changed = true; }
          }
          if (!changed) return false;
          // Like every =function, the command line removes itself and the
          // caret lands on the next line.
          rows.splice(resetIndex, 1);
          const body = rows.join('\\\\');
          const prefixLength = doc.wrapped ? '\\displaylines{'.length : 0;
          let nextCaret = prefixLength;
          for (let index = 0; index < resetIndex && index < rows.length; index++) nextCaret += rows[index].length + 2;
          const undoHost = field._mathfield;
          const undoManager = undoHost?.undoManager;
          const undoModel = undoHost?.model;
          const undoBaseIndex = undoManager && Array.isArray(undoManager.stack) ? undoManager.index : -1;
          try {
            field.value = doc.wrapped ? `\\displaylines{${body}}` : body;
            // Set the caret after MathLive re-renders: lastOffset is stale
            // right after the assignment and used to clamp us to the line above.
            requestAnimationFrame(() => {
              try {
                const max = Number(field.lastOffset);
                field.position = Number.isFinite(max) ? Math.min(nextCaret, max) : nextCaret;
              } catch (_) {}
            });
          } catch (_) { return false; }
          // Fold the reset into the entry for the typed =RESET row so one undo
          // returns to the state before the command (never back into a loop
          // where the restored command runs again).
          if (undoManager && undoModel && undoBaseIndex >= 0 && Array.isArray(undoManager.stack)) {
            try {
              undoManager.stack.length = undoBaseIndex + 1;
              undoManager.index = undoBaseIndex;
              if (typeof undoModel.getState === 'function') undoManager.stack[undoBaseIndex] = undoModel.getState();
              undoManager.lastOp = '';
            } catch (_) {}
          }
          variableSnapshot = new Map();
          variablesBoardSignature = '';
          recordConsoleEntry('info', `Variables reset [${resetVars === 'all' ? 'all' : resetVars.join(', ')}]`);
          return true;
        }
        function detectDefinitionPrompt() {
          renderNoteDefinitions();
          applyResetCommands();
          syncVariableDefinitions({ color: true, log: true });
        }
        function scheduleDefinitionPromptDetection() {
          clearTimeout(definitionPromptTimer);
          definitionPromptTimer=window.setTimeout(detectDefinitionPrompt,420);
        }
        // Definitions are now auto-pinned from (x==y) note rows; the legacy
        // note-wide prompt controls remain inert so settings and keyboard
        // handlers continue to have a stable state object.
        function showDefinitionPrompt() {}

        function nextCreatedAt() {
          return Math.max(Date.now(),...notes.map(note=>(note.createdAt||0)+1));
        }

        function hasDraftContent() {
          const math = field.value.replace(/^\\displaylines\{/, '').replace(/\}$/, '').replace(/\\/g, '').trim();
          return Boolean(titleInput.value.trim() || math || widgets.length);
        }

        function writeNotes() {
          const snapshot=JSON.parse(JSON.stringify(notes)),savedAt=Date.now();
          let localSaved=true;
          try { localStorage.setItem(notesKey, JSON.stringify(snapshot));localStorage.setItem(notesKey+'-saved-at',String(savedAt)); } catch (_) { localSaved=false; }
          writeDurableStorage('notes',snapshot).then(()=>{saveStatus.textContent='Saved automatically';}).catch(()=>{saveStatus.textContent='Save failed — Safari blocked browser storage';});
          return localSaved;
        }

        function writeFolders() {
          try { localStorage.setItem(foldersKey, JSON.stringify(folders)); return true; }
          catch (_) { return false; }
        }

        function permanentlyDeleteEnabled() { return localStorage.getItem(permanentDeleteKey)==='true'; }
        function folderIsTrashed(folder) {
          let current=folder;
          while(current){if(current.deletedAt)return true;current=folders.find(item=>item.id===current.parentId);}
          return false;
        }
        function noteIsTrashed(note) {
          if(note.deletedAt)return true;
          const folder=folders.find(item=>item.id===note.folderId);
          return Boolean(folder&&folderIsTrashed(folder));
        }
        function permanentlyDeleteFolder(folderId) {
          const descendants=new Set([folderId]);
          let changed=true;
          while(changed){changed=false;for(const folder of folders)if(folder.parentId&&descendants.has(folder.parentId)&&!descendants.has(folder.id)){descendants.add(folder.id);changed=true;}}
          folders=folders.filter(folder=>!descendants.has(folder.id));
          notes=notes.filter(note=>!descendants.has(note.folderId));
        }
        function setTrashStatus(kind,item,deleteForever=false) {
          if(deleteForever||permanentlyDeleteEnabled()){
            if(kind==='note')notes=notes.filter(note=>note.id!==item.id);
            else permanentlyDeleteFolder(item.id);
          }else item.deletedAt=Date.now();
          writeNotes();writeFolders();renderTree();renderTrashItems();
          if(settingsDialog.open&&document.querySelector('[data-settings-page="folders"]:not([hidden])'))renderSettingsCollections();
        }
        function renderTrashItems() {
          trashItems.replaceChildren();
          const deletedNotes=notes.filter(note=>note.deletedAt).map(note=>({kind:'Note',item:note}));
          const deletedFolders=folders.filter(folder=>folder.deletedAt).map(folder=>({kind:'Folder',item:folder}));
          const entries=[...deletedFolders,...deletedNotes].sort((a,b)=>(b.item.deletedAt||0)-(a.item.deletedAt||0));
          if(!entries.length){const empty=document.createElement('p');empty.className='widget-note';empty.textContent='Trash is empty.';trashItems.append(empty);return;}
          for(const {kind,item} of entries){
            const row=document.createElement('div');row.className='trash-row';
            const label=document.createElement('span');label.textContent=`${kind}: ${item.name||item.title||'Untitled note'}`;
            const actions=document.createElement('div');actions.className='trash-row-actions';
            const restore=document.createElement('button');restore.type='button';restore.className='ui-button';restore.textContent='Restore';restore.addEventListener('click',()=>{item.deletedAt=null;writeNotes();writeFolders();renderTree();renderTrashItems();});
            const remove=document.createElement('button');remove.type='button';remove.className='ui-button danger-button';remove.textContent='Delete';remove.addEventListener('click',()=>setTrashStatus(kind==='Note'?'note':'folder',item,true));
            actions.append(restore,remove);row.append(label,actions);trashItems.append(row);
          }
        }

        function saveDraft() {
          const value = field.value;
          const latex = value || '\\displaylines{}';
          ensureNoteTabs(latex);
          const hadCurrentId = Boolean(currentId);
          if (!currentId && hasDraftContent()) currentId = makeId();
          if (!hadCurrentId && currentId) {
            // A new draft just received its note id during autosave. Any Auto
            // Solve request captured before that id existed still belongs to
            // this same note, so adopt the id instead of treating it as stale.
            for (const request of [autosolveMenuState, autosolvePendingRequest]) {
              if (request?.snapshot && request.snapshot.noteId === null) request.snapshot.noteId = currentId;
            }
            if (consoleLoadedNoteId !== currentId) { consoleLoadedNoteId = currentId; persistConsoleEntries(); }
            const existingDefinitions = readStoredJson(definitionStorageKey, {});
            if (!existingDefinitions[currentId]) {
              const stateForDraft = currentVariableState();
              const storedDefinitions = {};
              for (const [variable, def] of stateForDraft.activeByVariable) storedDefinitions[variable] = { value: def.value, source: def.source, rowIndex: def.rowIndex, occurrence: def.occurrence, displayValue: def.displayValue };
              if (Object.keys(storedDefinitions).length) writeActiveDefinitions(storedDefinitions);
            }
          }
          const state = { id: currentId, title: titleInput.value, latex: value, tabs: noteTabs, activeTabId, activeOutputTab, widgets };
          saveStatus.textContent = currentId ? 'Saved automatically' : 'Draft saved';
          try {
            localStorage.setItem(currentKey, JSON.stringify(state));
            localStorage.setItem(currentKey+'-saved-at',String(Date.now()));
            localStorage.setItem(oldDraftKey, value);
          } catch (_) {}
          writeDurableStorage('current',state).then(()=>{saveStatus.textContent=currentId?'Saved automatically':'Draft saved';}).catch(()=>{saveStatus.textContent='Save failed — Safari blocked browser storage';});

          if (currentId) {
            const index = notes.findIndex(note => note.id === currentId);
            const previous = index >= 0 ? notes[index] : null;
            const note = { ...previous, id: currentId, title: currentTitle(), latex, tabs: noteTabs, activeTabId, activeOutputTab, widgets, folderId: previous?.folderId ?? activeFolderId ?? null, createdAt: previous?.createdAt || nextCreatedAt(), updatedAt: Date.now() };
            if (index >= 0) notes[index] = note; else notes.unshift(note);
            writeNotes();
            renderTree();
          }
        }

        function saveNote() {
          ensureNoteTabs();
          const latex = field.value || '\\displaylines{}';
          const index = notes.findIndex(note => note.id === currentId);
          const previous = index >= 0 ? notes[index] : null;
          const note = {
            id: currentId || makeId(),
            title: currentTitle(),
            latex,
            tabs: noteTabs,
            activeTabId,
            activeOutputTab,
            widgets,
            folderId: previous?.folderId ?? activeFolderId ?? null,
            createdAt: previous?.createdAt || nextCreatedAt(),
            updatedAt: Date.now()
          };
          currentId = note.id;
          if (!notes.some(entry => entry.id === note.id)) notes.unshift(note);
          if (index >= 0) notes[index] = note;
          else notes.unshift(note);
          titleInput.value = note.title;
          saveStatus.textContent = 'Saved automatically';
          writeNotes();
          saveDraft();
          renderTree();
        }

        function restoreFieldLatex(latex) {
          // MathLive can ignore a value assigned before the field has
          // finished its first render (notably while the Home screen is
          // showing). Retry briefly while the field is still empty.
          const target = typeof latex === 'string' ? latex : '';
          if (!target) return;
          let attempts = 0;
          const attempt = () => {
            try { if (!field.value) field.value = target; } catch (_) {}
            if (!field.value && ++attempts < 6) window.setTimeout(attempt, 120);
          };
          attempt();
        }
        function openNote(note) {
          resetTabHistory();
          dismissAutosolveMenu('note-switch');
          lastAutosolveState = null;
          closeHome();
          setConsoleVisible(false);
          currentId = note.id;
          consoleLoadedNoteId = null; loadConsoleEntries(); resetVariableTracking(); lastAutosolveFailureKey = '';
          activeFolderId = note.folderId || null;
          titleInput.value = note.title;
          noteTabs = Array.isArray(note.tabs) && note.tabs.length ? JSON.parse(JSON.stringify(note.tabs)) : [{ id: makeId(), title: 'Main', latex: note.latex || '\\displaylines{}' }];
          activeTabId = note.activeTabId || noteTabs[0].id;
          activeOutputTab = note.activeOutputTab || 'latex';
          field.value = noteTabs.find(tab => tab.id === activeTabId)?.latex || note.latex || '\\displaylines{}';
          updateEditorLineRhythm();
          widgets = Array.isArray(note.widgets) ? note.widgets : [];
          renderWidgets();
          setOutputTab(activeOutputTab); applyActiveTab();
          restoreFieldLatex(noteTabs.find(tab => tab.id === activeTabId)?.latex || note.latex || '');
          saveStatus.textContent = 'Saved';
          try { localStorage.setItem(currentKey, JSON.stringify({ id: currentId, title: titleInput.value, latex: field.value, tabs: noteTabs, activeTabId, activeOutputTab, widgets })); } catch (_) {}
          renderTree();
          document.body.classList.remove('sidebar-collapsed','sidebar-compact');syncSidebarButton();collapseToolsSidebar();
          focusEditor();
          window.setTimeout(detectDefinitionPrompt, 0);
        }

        function newNote() {
          resetTabHistory();
          dismissAutosolveMenu('note-switch');
          lastAutosolveState = null;
          activeFolderId=null;
          closeHome();
          setConsoleVisible(false);
          window.scrollTo({top:0,behavior:'auto'});
          currentId = null;
          consoleLoadedNoteId = null; consoleEntries = []; lastAutosolveFailureKey = ''; resetVariableTracking(); variableTrackingSilent = false;
          titleInput.value = '';
          field.value = '\\displaylines{}';
          noteTabs = [{ id: makeId(), title: 'Main', latex: field.value }]; activeTabId = noteTabs[0].id; activeOutputTab = 'latex';
          updateEditorLineRhythm();
          widgets = [];
          renderWidgets();
          setOutputTab(activeOutputTab); applyActiveTab();
          saveStatus.textContent = 'New draft';
          saveDraft();
          document.body.classList.remove('sidebar-collapsed','sidebar-compact');syncSidebarButton();collapseToolsSidebar();
          focusEditor();
        }
        // Keep the Home card connected directly to the same note-creation
        // flow used elsewhere in the app, even before the grid is refreshed.
        window.mathNotepadStartNewNote = newNote;

        function leaveCurrentNote() {
          resetTabHistory();
          dismissAutosolveMenu('note-switch');
          lastAutosolveState = null;
          currentId=null;consoleLoadedNoteId=null;consoleEntries=[];lastAutosolveFailureKey='';resetVariableTracking();titleInput.value='';field.value='\\displaylines{}';noteTabs=[];activeTabId=null;widgets=[];renderWidgets();applyActiveTab({persist:false});
          try{localStorage.removeItem(currentKey);localStorage.removeItem(currentKey+'-saved-at');}catch(_){}
          removeDurableStorage('current').catch(()=>{});
          updateEditorLineRhythm();
          if(localStorage.getItem(noHomepageKey)==='true'){
            const last=notes.filter(note=>!noteIsTrashed(note)).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0];
            if(last)openNote(last);else newNote();
          }else showHome();
        }

        function trashNote(note) {
          const wasCurrent=note.id===currentId;
          setTrashStatus('note',note);
          if(wasCurrent)leaveCurrentNote();
        }

        function openRenameNote(note) {
          const dialog=document.querySelector('#rename-note-dialog'),input=document.querySelector('#rename-note-input');
          if(!dialog||!input)return;
          renameNoteTarget=note.id;input.value=note.title||'Untitled note';dialog.showModal();requestAnimationFrame(()=>{input.focus();input.select();});
        }

        function moveNoteToFolder(note, folderId) {
          if(folderId&&!folders.some(folder=>folder.id===folderId&&!folderIsTrashed(folder)))return;
          note.folderId=folderId||null;note.updatedAt=Date.now();writeNotes();renderTree();
        }

        function makeNoteRow(note) {
          const row = document.createElement('div');
          row.className = 'note-row';
          row.draggable = true;
          row.setAttribute('aria-current', String(note.id === currentId));
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'note-open';
          button.textContent = note.title || 'Untitled note';
          button.title = button.textContent;
          button.addEventListener('click', () => openNote(note));
          const menu=document.createElement('details');menu.className='note-row-menu popover-menu';
          const summary=document.createElement('summary');summary.textContent='⋯';summary.setAttribute('aria-label','Note options');
          const menuContent=document.createElement('div');menuContent.className='popover-menu-content';
          const placeNoteMenu=()=>{if(!menu.open)return;const rect=summary.getBoundingClientRect(),height=menuContent.getBoundingClientRect().height||160,width=menuContent.getBoundingClientRect().width||190;menuContent.style.position='fixed';menuContent.style.zIndex='1000';menuContent.style.right='auto';menuContent.style.bottom='auto';menuContent.style.left=Math.max(8,Math.min(window.innerWidth-width-8,rect.right-width))+'px';menuContent.style.top=Math.max(8,Math.min(window.innerHeight-height-8,rect.bottom+6))+'px';};
          menu.addEventListener('toggle',()=>{if(menu.open)requestAnimationFrame(placeNoteMenu);else moveMenu.open=false;});
          const rename=document.createElement('button');rename.type='button';rename.className='ui-button';rename.textContent='Rename…';rename.addEventListener('click',event=>{event.stopPropagation();menu.open=false;openRenameNote(note);});
          const moveMenu=document.createElement('details');moveMenu.className='note-move-menu';
          const moveSummary=document.createElement('summary');moveSummary.textContent='Move to…';
          const moveChoices=document.createElement('div');moveChoices.className='note-move-choices';
          moveMenu.addEventListener('toggle',()=>{if(!moveMenu.open)return;requestAnimationFrame(()=>{const rect=moveSummary.getBoundingClientRect(),width=Math.min(220,window.innerWidth-16),height=Math.min(moveChoices.getBoundingClientRect().height||180,window.innerHeight-16),right=rect.right+width+8<=window.innerWidth-8,left=right?rect.right+4:Math.max(8,rect.left-width-4);moveChoices.style.position='fixed';moveChoices.style.zIndex='1001';moveChoices.style.top=Math.max(8,Math.min(window.innerHeight-height-8,rect.top))+'px';moveChoices.style.left=left+'px';});});
          const addMoveChoice=(label,folderId)=>{const choice=document.createElement('button');choice.type='button';choice.className='ui-button';choice.textContent=label;choice.setAttribute('aria-current',String((note.folderId||null)===(folderId||null)));choice.addEventListener('click',event=>{event.stopPropagation();moveNoteToFolder(note,folderId);menu.open=false;});moveChoices.append(choice);};
          addMoveChoice('Unfiled Notes',null);
          for(const folder of folders.filter(item=>!folderIsTrashed(item)).sort(sortByName))addMoveChoice(folder.name,folder.id);
          moveMenu.append(moveSummary,moveChoices);
          const remove=document.createElement('button');remove.type='button';remove.className='ui-button danger-button';remove.textContent=permanentlyDeleteEnabled()?'Delete permanently':'Move to Trash';remove.addEventListener('click',event=>{event.stopPropagation();menu.open=false;trashNote(note);});
          menuContent.append(rename,moveMenu,remove);menu.append(summary,menuContent);row.append(button,menu);
          row.addEventListener('dragstart', event => beginDrag(event, 'note', note.id));
          row.addEventListener('dragend', () => row.classList.remove('dragging'));
          addDropBehavior(row, note.folderId || null, !note.folderId);
          return row;
        }

        function makeFolderNode(folder) {
          const group = document.createElement('div');
          group.className = 'folder-group';
          const row = document.createElement('div');
          row.className = 'folder-row';
          row.draggable = true;
          const toggle = document.createElement('button');
          toggle.type = 'button';
          toggle.className = 'folder-toggle';
          toggle.textContent = folder.expanded === false ? '›' : '⌄';
          toggle.setAttribute('aria-expanded', String(folder.expanded !== false));
          toggle.setAttribute('aria-label', `${folder.expanded === false ? 'Expand' : 'Collapse'} ${folder.name}`);
          toggle.addEventListener('click', () => {
            folder.expanded = folder.expanded === false;
            writeFolders();
            renderTree();
          });
          const name = document.createElement('button');
          name.type = 'button';
          name.className = 'folder-title';
          name.textContent = folder.name;
          name.title = folder.name;
          name.addEventListener('click', () => {
            folder.expanded = folder.expanded === false;
            writeFolders();
            renderTree();
          });
          const add = document.createElement('button');
          add.type = 'button';
          add.className = 'folder-add';
          add.textContent = '+';
          add.title = `Create a subfolder in ${folder.name}`;
          add.setAttribute('aria-label', add.title);
          add.addEventListener('click', () => openFolderDialog(folder.id));
          const menu=document.createElement('details');menu.className='note-row-menu popover-menu';
          const summary=document.createElement('summary');summary.textContent='⋯';summary.setAttribute('aria-label','Folder options');
          const menuContent=document.createElement('div');menuContent.className='popover-menu-content';
          const remove=document.createElement('button');remove.type='button';remove.className='ui-button danger-button';remove.textContent=permanentlyDeleteEnabled()?'Delete permanently':'Move folder to Trash';remove.addEventListener('click',event=>{event.stopPropagation();menu.open=false;if(!permanentlyDeleteEnabled()||window.confirm(`Permanently delete “${folder.name}” and everything inside it?`))setTrashStatus('folder',folder);});
          menuContent.append(remove);menu.append(summary,menuContent);
          row.append(toggle, name, add, menu);
          row.addEventListener('dragstart', event => beginDrag(event, 'folder', folder.id));
          row.addEventListener('dragend', () => row.classList.remove('dragging'));
          addDropBehavior(row, folder.id, false);
          group.append(row);

          if (folder.expanded !== false) {
            const children = document.createElement('div');
            children.className = 'folder-children';
            folders.filter(child => child.parentId === folder.id && !child.deletedAt && folderVisibleForFilters(child)).sort(sortByName).forEach(child => children.append(makeFolderNode(child)));
            notes.filter(note => note.folderId === folder.id && !noteIsTrashed(note)&&noteMatches(note)).sort(sortByCreated).forEach(note => children.append(makeNoteRow(note)));
            group.append(children);
          }
          return group;
        }

        function sortByName(a, b) { return String(a.name).localeCompare(String(b.name)); }
        function sortByCreated(a, b) { return (a.createdAt || 0) - (b.createdAt || 0); }

        function renderTree() {
          folderTree.replaceChildren();
          unfiledList.replaceChildren();
          const roots = folders.filter(folder => !folder.parentId && !folder.deletedAt && folderVisibleForFilters(folder));
          roots.sort(sortByName).forEach(folder => folderTree.append(makeFolderNode(folder)));
          folderTree.append(document.querySelector('#unfiled-heading'));
          notes.filter(note => !noteIsTrashed(note)&&(!note.folderId || !folders.some(folder => folder.id === note.folderId)) && noteMatches(note)).sort(sortByCreated).forEach(note => folderTree.append(makeNoteRow(note)));
          if(settingsDialog.open&&document.querySelector('[data-settings-page="folders"]:not([hidden])'))renderSettingsCollections();
          renderHomeDocuments();
        }

        function renderHomeDocuments() {
          const grid=document.querySelector('#home-documents');
          if(!grid)return;
          const query=(document.querySelector('#home-search')?.value||'').trim().toLocaleLowerCase();
          const selectedKind=document.querySelector('#home-kind-filter')?.dataset.value||'all';
          const cards=notes.filter(note=>{
            if(noteIsTrashed(note))return false;
            const hasKind=(note.widgets||[]).some(widget=>widget.type===selectedKind);
            if(selectedKind!=='all'&&!hasKind)return false;
            return !query||`${note.title||''} ${note.latex||''}`.toLocaleLowerCase().includes(query);
          }).sort((a,b)=>(b.updatedAt||b.createdAt||0)-(a.updatedAt||a.createdAt||0));
          const fresh=grid.querySelector('#home-new-note')||document.createElement('button');
          fresh.id='home-new-note';
          fresh.type='button';
          fresh.className='home-document new-document';
          fresh.setAttribute('aria-label','New note');
          if(!fresh.querySelector('.document-preview'))fresh.innerHTML='<span class="document-preview"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span><strong>New note</strong><small>Create a blank math note</small>';
          fresh.onclick=event=>{event.preventDefault();window.mathNotepadStartNewNote?.();};
          grid.replaceChildren(fresh);
          for(const note of cards){
            const card=document.createElement('article');card.className='home-document home-note-card';
            const open=document.createElement('button');open.type='button';open.className='home-document-open';
            const preview=document.createElement('span');preview.className='document-preview math-document-preview';
            const cleanLatex=mathliveAdapter.stripAutosolveAnswerMarkers(mathliveAdapter.unwrapDisplayLines(note.latex||'')).trim();
            if(cleanLatex){
              const mathPreview=document.createElement('math-field');
              mathPreview.className='document-math-preview';
              mathPreview.setAttribute('read-only','');
              mathPreview.setAttribute('math-virtual-keyboard-policy','manual');
              mathPreview.setAttribute('tabindex','-1');
              mathPreview.setAttribute('aria-hidden','true');
              mathPreview.value=`\\displaylines{${cleanLatex}}`;
              preview.append(mathPreview);
            }else preview.textContent='Math note';
            const title=document.createElement('strong');title.textContent=note.title||'Untitled note';
            const date=document.createElement('small');date.textContent=new Date(note.updatedAt||note.createdAt||Date.now()).toLocaleDateString();
            open.append(preview,title,date);
            const menu=document.createElement('details');menu.className='popover-menu home-card-menu';
            const summary=document.createElement('summary');summary.textContent='⋯';summary.setAttribute('aria-label',`More actions for ${note.title||'Untitled note'}`);summary.title='More';
            const actions=document.createElement('div');actions.className='popover-menu-content';
            const importButton=document.createElement('button');importButton.type='button';importButton.className='ui-button';importButton.textContent='Import note';importButton.addEventListener('click',()=>{menu.open=false;filePicker.click();});
            const exportButton=document.createElement('button');exportButton.type='button';exportButton.className='ui-button';exportButton.textContent='Export TeX';exportButton.addEventListener('click',()=>{menu.open=false;downloadTexFor(note);});
            const removeButton=document.createElement('button');removeButton.type='button';removeButton.className='ui-button danger-button';removeButton.textContent=permanentlyDeleteEnabled()?'Delete permanently':'Move to Trash';removeButton.addEventListener('click',event=>{event.stopPropagation();menu.open=false;trashNote(note);});
            actions.append(importButton,exportButton,removeButton);menu.append(summary,actions);card.append(open,menu);
            card.addEventListener('click',event=>{
              if(event.target?.closest?.('.home-card-menu'))return;
              event.preventDefault();
              openNote(note);
            },true);
            grid.append(card);
          }
          if(selectedKind!=='all'&&cards.length===0){
            const empty=document.createElement('p');empty.className='home-folder-empty';
            empty.textContent=selectedKind==='graph'?'No notes with graphs yet.':'No notes with drawings yet.';
            grid.append(empty);
          }
        }

        function refreshNotesFromStorage(){
          const stored=readStoredJson(notesKey, []);
          if(!Array.isArray(stored))return;
          notes=stored;
          if(document.body.classList.contains('home-active'))renderHomeDocuments();
        }

        function noteMatches(note) {
          if (!libraryFilter) return true;
          const text = `${note.title || ''} ${note.latex || ''} ${(note.widgets || []).map(widget => widget.type === 'drawing' ? drawingFacts(drawingModel(widget)).join(' ') : widget.type==='question' ? (widget.question||'') : widget.type==='autodraw' ? autoDrawWidgetShapeEntries(widget).map(entry => `${autoDrawDef(entry.shapeId)?.name || 'Auto Draw'} ${Object.values(entry.specs || {}).join(' ')}`).join(' ') : `${(widget.functions || []).map(fn => fn.expression).join(' ')} ${(widget.dataSets || []).map(set => `${set.label} ${(set.points||[]).join(' ')}`).join(' ')}`).join(' ')}`;
          return text.toLocaleLowerCase().includes(libraryFilter.toLocaleLowerCase());
        }

        function folderTreeHasNote(folderId) {
          return notes.some(note => note.folderId === folderId && !noteIsTrashed(note) && noteMatches(note)) || folders.some(child => child.parentId === folderId && !child.deletedAt && folderTreeHasNote(child.id));
        }

        function folderTreeHasName(folderId) {
          const folder = folders.find(item => item.id === folderId);
          return Boolean(folder && String(folder.name).toLocaleLowerCase().includes(libraryFilter.toLocaleLowerCase())) || folders.some(child => child.parentId === folderId && !child.deletedAt && folderTreeHasName(child.id));
        }

        function folderVisibleForFilters(folder) {
          return !folder.deletedAt && (!libraryFilter || folderTreeHasNote(folder.id)||folderTreeHasName(folder.id));
        }

        function beginDrag(event, kind, id) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', JSON.stringify({ kind, id }));
          event.currentTarget.classList.add('dragging');
        }

        function addDropBehavior(element, folderId, isRoot) {
          element.addEventListener('dragover', event => {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            element.classList.add('drop-target');
          });
          element.addEventListener('dragleave', event => {
            if (!element.contains(event.relatedTarget)) element.classList.remove('drop-target');
          });
          element.addEventListener('drop', event => {
            event.preventDefault();
            event.stopPropagation();
            element.classList.remove('drop-target');
            let item;
            try { item = JSON.parse(event.dataTransfer.getData('text/plain')); } catch (_) { return; }
            if (item.kind === 'note') {
              const note = notes.find(entry => entry.id === item.id);
              if (!note) return;
              note.folderId = isRoot ? null : folderId;
              note.updatedAt = Date.now();
              writeNotes();
              renderTree();
            } else if (item.kind === 'folder') {
              const folder = folders.find(entry => entry.id === item.id);
              if (!folder || folder.id === folderId || (folderId && isInsideFolder(folderId, folder.id))) return;
              folder.parentId = isRoot ? null : folderId;
              folder.expanded = true;
              const parent = folders.find(entry => entry.id === folderId);
              if (parent) parent.expanded = true;
              writeFolders();
              renderTree();
            }
          });
        }

        function isInsideFolder(folderId, possibleAncestorId) {
          let current = folders.find(folder => folder.id === folderId);
          while (current) {
            if (current.id === possibleAncestorId) return true;
            current = folders.find(folder => folder.id === current.parentId);
          }
          return false;
        }

        function openFolderDialog(parentId = null) {
          folderParentForDialog = parentId;
          const parent = folders.find(folder => folder.id === parentId);
          folderDialogTitle.textContent = parent ? `New subfolder in ${parent.name}` : 'New folder';
          folderNameInput.value = '';
          document.querySelector('#folder-save-error').hidden=true;
          folderDialog.showModal();
          requestAnimationFrame(() => folderNameInput.focus());
        }
        // Publish the two Home actions from inside the MathLive initialization
        // scope; these controls are rendered outside the editor's sidebar.
        window.mathNotepadCreateFolder=()=>openFolderDialog();
        document.querySelector('#cancel-folder').onclick=event=>{event.preventDefault();event.stopPropagation();folderDialog.close();};
        const createFolderFromDialog=async event=>{
          event.preventDefault();
          event.stopPropagation();
          const name=folderNameInput.value.trim();
          if(!name){folderNameInput.focus();return;}
          const folder={id:makeId(),name,parentId:folderParentForDialog,expanded:true,createdAt:Date.now()};
          folders.push(folder);
          const parent=folders.find(item=>item.id===folderParentForDialog);
          if(parent)parent.expanded=true;
          activeFolderId=folder.id;
          if(!await writeFolders()){
            folders=folders.filter(item=>item.id!==folder.id);
            activeFolderId=null;
            const error=document.querySelector('#folder-save-error');
            error.textContent='Could not save this folder in browser storage. Check available storage and try again.';
            error.hidden=false;
            return;
          }
          folderDialog.close();
          renderTree();
          renderHomeDocuments();
        };
        document.querySelector('#create-folder').onclick=createFolderFromDialog;
        folderForm.addEventListener('submit',createFolderFromDialog);

        function focusEditor() {
          if (document.body.classList.contains('graph-tab-active')) return;
          requestAnimationFrame(() => {
            if(!normalWritingMode&&field.mode!=='math')try{field.executeCommand(['switchMode','math']);}catch(_){}
            field.focus();
            try { field.executeCommand('moveToMathfieldEnd'); } catch (_) {}
            requestAnimationFrame(scheduleCaretScroll);
          });
        }

        function isMobileLayout() {
          return window.matchMedia('(max-width: 760px)').matches;
        }

        function syncSidebarButton() {
          document.body.classList.remove('sidebar-collapsed','sidebar-compact','sidebar-open');
        }

        function syncUtilitiesButton() {
          const expanded=document.body.classList.contains('utilities-open'),button=document.querySelector('#utilities-toggle');
          button.setAttribute('aria-expanded',String(expanded));button.setAttribute('aria-label',expanded?'Collapse tools sidebar':'Open tools sidebar');button.title=expanded?'Collapse tools':'Open tools';button.textContent=expanded?'›':'‹';
        }

        function collapseToolsSidebar() {
          document.body.classList.remove('utilities-open');syncUtilitiesButton();
        }

        function collapseFileSidebar() {
          document.body.classList.add('sidebar-compact');document.body.classList.remove('sidebar-collapsed','sidebar-open');
          librarySearch.value='';libraryFilter='';folderFilter='';noteFilter='';renderTree();syncSidebarButton();
        }

        function closeMobileUtilities() {
          if(isMobileLayout())document.body.classList.remove('utilities-open');
          syncUtilitiesButton();
        }

        function closeMobileSidebar() {
          if (isMobileLayout()&&document.body.classList.contains('sidebar-open')) {collapseFileSidebar();return;}
          syncSidebarButton();
        }

        field.inlineShortcuts = {
          ...field.inlineShortcuts,
          theta: '\\theta',
          pi: '\\pi',
          sqrt: '\\sqrt',
          sin: '\\sin',
          cos: '\\cos',
          tan: '\\tan'
        };
        field.onInlineShortcut = (_mathfield, typed) => typed === 'root' ? '\\sqrt' : '';

        function downloadTex() {
          const source = field.value || '\\displaylines{}';
          const displayLines = source.match(/^\\displaylines\{([\s\S]*)\}$/);
          const mathBody = displayLines
            ? `\\begin{gather*}${displayLines[1]}\\end{gather*}`
            : `\\begin{gather*}${source}\\end{gather*}`;
          const documentText = [
            '\\documentclass{article}',
            '\\usepackage{amsmath}',
            '\\begin{document}',
            mathBody,
            '\\end{document}',
            ''
          ].join('\n');
          const blob = new Blob([documentText], { type: 'application/x-tex;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          const safeTitle = currentTitle().replaceAll('/', '-').replace(/[<>:"\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim() || 'Untitled note';
          link.download = `${safeTitle}.tex`;
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        function downloadTexFor(note) {
          const source=note.latex||'\\displaylines{}';
          const displayLines=source.match(/^\\displaylines\{([\s\S]*)\}$/);
          const mathBody=displayLines?`\\begin{gather*}${displayLines[1]}\\end{gather*}`:`\\begin{gather*}${source}\\end{gather*}`;
          const blob=new Blob([['\\documentclass{article}','\\usepackage{amsmath}','\\begin{document}',mathBody,'\\end{document}',''].join('\n')],{type:'application/x-tex;charset=utf-8'});
          const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;
          const safeTitle=String(note.title||'Untitled note').replaceAll('/','-').replace(/[<>:"\\|?*\u0000-\u001f]/g,'-').replace(/\s+/g,' ').trim()||'Untitled note';
          link.download=`${safeTitle}.tex`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
        }

        const filePicker = document.createElement('input');
        filePicker.type = 'file';
        filePicker.accept = '.tex,.txt,text/plain';
        filePicker.hidden = true;
        document.body.append(filePicker);
        filePicker.addEventListener('change', async () => {
          const file = filePicker.files?.[0];
          if (!file) { focusEditor(); return; }
          try {
            const contents = await file.text();
            const displayMath = contents.match(/\\\[\s*([\s\S]*?)\s*\\\]/);
            const gather = contents.match(/\\begin\{gather\*\}([\s\S]*?)\\end\{gather\*\}/);
            const importedMath = gather
              ? `\\displaylines{${gather[1]}}`
              : (displayMath ? displayMath[1] : contents);
            field.value = importedMath.trim() || '\\displaylines{}';
            updateEditorLineRhythm();
            currentId = null;
            widgets = [];
            renderWidgets();
            titleInput.value = file.name.replace(/\.[^.]+$/, '');
            saveDraft();
            saveStatus.textContent = 'Imported draft';
            focusEditor();
          } catch (_) {}
          filePicker.value = '';
        });

        function noteEditorOwnsEvent(event) {
          const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
          if (path.includes(field) || document.activeElement === field) return true;
          const active = document.activeElement;
          const readOnlyMathField = Boolean(active?.matches?.('math-field') && active.hasAttribute('read-only'));
          const isEditableControl = !readOnlyMathField && active && active !== document.body && active !== document.documentElement && (
            active.matches?.('input,textarea,select,[contenteditable="true"]') ||
            (active.matches?.('math-field') && !active.hasAttribute('read-only')) ||
            active.isContentEditable
          );
          // Search, title, graph input and other editable controls keep their
          // own native select-all behavior.
          if (isEditableControl) return false;
          // Cmd/Ctrl+A anywhere else in the editor (a subset tab, the read-only
          // preview, the empty page background, etc.) must target only the
          // active subset's note math, never the surrounding UI text.
          if (document.body.classList.contains('home-active')) return false;
          if (!field.isConnected || document.querySelector('dialog[open]')) return false;
          const fieldRect = field.getBoundingClientRect();
          return fieldRect.width > 0 && fieldRect.height > 0;
        }
        window.addEventListener('keydown', event => {
          const command = event.metaKey || event.ctrlKey;
          const key = (event.key || '').toLowerCase();
          if (command && key === ' ') {
            event.preventDefault(); event.stopImmediatePropagation();
            if (commandPalette && commandPalette.open) { closeCommandPalette(); return; }
            const target = paletteTargetFromActive();
            if (!target) return; // only from a focused MathLive input
            commandPaletteTarget = target;
            openCommandPalette();
            return;
          }
          if (command && !event.shiftKey && !event.altKey && key === 'j') {
            if (document.body.classList.contains('home-active')) return;
            if (document.querySelector('dialog[open]')) return;
            const panel = document.querySelector('#ide-bottom-panel');
            if (!panel) return;
            event.preventDefault(); event.stopImmediatePropagation();
            const visible = !panel.hidden && !document.body.classList.contains('console-hidden');
            if (typeof setConsoleVisible === 'function') {
              setConsoleVisible(!visible);
              if (!visible) {
                refreshIdePanels();
                document.querySelector(`[data-output-tab="${activeOutputTab}"]`)?.focus();
              }
            } else {
              panel.hidden = visible;
              document.body.classList.toggle('console-hidden', visible);
            }
            return;
          }
          if (command && event.shiftKey && key === 'c') {
            if (!lastCopyableResultLatex) return;
            event.preventDefault(); event.stopImmediatePropagation();
            void copyTextToClipboard(lastCopyableResultLatex);
            return;
          }
          if (command && key === 'a' && noteEditorOwnsEvent(event)) {
            event.preventDefault(); event.stopImmediatePropagation(); selectActiveSubsetMath();
            return;
          }
          if (command && key === 's') {
            event.preventDefault(); event.stopImmediatePropagation();
            if (event.shiftKey) downloadTex();
            else { saveDraft(); saveStatus.textContent = currentId ? 'Saved automatically' : 'Draft saved'; }
          } else if (command && event.shiftKey && key === 'o') {
            event.preventDefault(); event.stopImmediatePropagation();
            filePicker.click();
          } else if (event.ctrlKey && !event.metaKey && (key === '/' || key === '?' || event.code === 'Slash')) {
            event.preventDefault(); event.stopImmediatePropagation();
            normalWritingMode = !normalWritingMode;
            field.executeCommand(['switchMode', normalWritingMode ? 'text' : 'math']);
            field.focus();
          }
        }, true);

        function currentRowIsEmpty() {
          try {
            if (!field.selectionIsCollapsed) return false;
            const caret = field.position;
            const left = mathliveAdapter.unwrapDisplayLines(field.getValue(0, caret, 'latex'));
            const right = mathliveAdapter.unwrapDisplayLines(field.getValue(caret, field.lastOffset, 'latex'));
            const current = `${mathliveAdapter.splitTopLevelRows(left).pop() || ''}${mathliveAdapter.splitTopLevelRows(right)[0] || ''}`;
            if (/\\begin\s*\{/.test(current)) return false;
            return current.replace(/\\text\{\s*\}/g, '').replace(/\s+/g, '') === '';
          } catch (_) {
            return false;
          }
        }

        function exitNestedMathGroup() {
          // MathLive owns nested caret groups; keep this hook
          // available for future structured math editing.
          try {
            if (!field.selectionIsCollapsed) return false;
            const beforePosition = field.position;
            const beforeDepth = field.getElementInfo(beforePosition)?.depth || 0;
            if (beforeDepth < 1) return false;

            field.executeCommand('moveAfterParent');
            const afterPosition = field.position;
            const afterDepth = field.getElementInfo(afterPosition)?.depth || 0;
            return afterPosition !== beforePosition && afterDepth < beforeDepth;
          } catch (_) {
            return false;
          }
        }

        function activeCaretBounds() {
          // Use the editor's caret position and row model for stable scrolling.
          try {
            const caret = field.shadowRoot?.querySelector('.ML__caret, .ML__text-caret, .ML__latex-caret');
            const bounds = caret?.getBoundingClientRect();
            if (bounds && bounds.height > 0) return { top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right, height: bounds.height };
          } catch (_) {}

          // If the caret marker is unavailable, use the current row's element.
          try {
            const bounds = field.getElementInfo(field.position)?.bounds;
            if (bounds && Number.isFinite(bounds.top) && Number.isFinite(bounds.bottom)) {
              return { top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right, height: Math.max(1, bounds.height || bounds.bottom - bounds.top) };
            }
          } catch (_) {}

          // Empty rows do not always have an element with bounds. Estimate
          // their position from the number of completed rows before the caret.
          try {
            const prefix = mathliveAdapter.unwrapDisplayLines(field.getValue(0, field.position, 'latex'));
            const rowIndex = Math.max(0, mathliveAdapter.splitTopLevelRows(prefix).length - 1);
            const fieldBounds = field.getBoundingClientRect();
            const style = getComputedStyle(field);
            const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--editor-line-height')) || 52;
            const top = fieldBounds.top + rowIndex * lineHeight;
            return { top, bottom: top + lineHeight, left: fieldBounds.left, right: fieldBounds.left, height: lineHeight };
          } catch (_) {
            return null;
          }
        }

        let caretScrollFrame = 0;
        let caretResizeTimer = 0;
        function scheduleCaretScroll() {
          if (caretScrollFrame) cancelAnimationFrame(caretScrollFrame);
          caretScrollFrame = requestAnimationFrame(() => {
            caretScrollFrame = requestAnimationFrame(() => {
              caretScrollFrame = 0;
              if (!field.hasFocus()) return;

              const bounds=activeCaretBounds();
              if (!bounds) return;
              const centerY = bounds.top + bounds.height / 2;
              const viewportHeight = window.innerHeight;
              // Leave the cursor at the top of a fresh note until it crosses
              // the viewport's center line. After that, keep the caret itself
              // on that center line.
              const hasScrolledIntoNote = window.scrollY > 8;
              const targetY = viewportHeight * 0.5;
              if (!hasScrolledIntoNote && centerY < targetY) return;
              const distance = centerY - targetY;
              if (Math.abs(distance) <= 8) return;

              window.scrollTo({
                top: Math.max(0, window.scrollY + distance),
                behavior: 'smooth'
              });
            });
          });
        }

        function showAutosolveFeedback(message = '') {
          const feedback = document.querySelector('#autosolve-feedback');
          feedback.textContent = message;
          feedback.hidden = !message;
          if (typeof updateIdeStatus === 'function') updateIdeStatus();
          if (message) {
            if (typeof recordAutosolveFailure === 'function') {
              try { recordAutosolveFailure(message); } catch (_) {}
            }
          } else if (typeof lastAutosolveFailureKey !== 'undefined') {
            try { lastAutosolveFailureKey = ''; } catch (_) {}
          }
        }

        // Variables bound by calculus or summation notation must never be
        // replaced by active Let values: `x` in \frac{d}{dx} or \int ... dx,
        // and `n` in \sum_{n=...} or \prod_{n=...}.
        function autosolveBoundVariables(source) {
          const bound = new Set();
          const text = String(source || '')
            .replace(/\\(?:mathrm|operatorname)\s*\{\s*d\s*\}/g, 'd')
            .replace(/\\[,;!]/g, '');
          for (const match of text.matchAll(/\\frac\s*\{\s*d(?:\s*\^\s*(?:\{\s*\d+\s*\}|\d+))?\s*\}\s*\{\s*d\s*\{?\s*([A-Za-z])\s*\}?(?:\s*\^\s*(?:\{\s*\d+\s*\}|\d+))?\s*\}/g)) bound.add(match[1]);
          if (/\\int(?![A-Za-z])/.test(text)) {
            for (const match of text.matchAll(/(^|[^A-Za-z\\])d\s*\{?\s*([A-Za-z])\s*\}?(?![A-Za-z])/g)) bound.add(match[2]);
          }
          for (const match of text.matchAll(/\\lim\s*_\s*\{?\s*([A-Za-z])(?![A-Za-z])/g)) bound.add(match[1]);
          for (const match of text.matchAll(/\\(?:sum|prod)(?![A-Za-z])\s*_\s*\{?\s*([A-Za-z])(?![A-Za-z])/g)) bound.add(match[1]);
          return bound;
        }

        // Rows may be wrapped in \textcolor{...}{...} by Let/definition
        // coloring. Function definitions are read from their plain math.
        function plainMathRows(rows) {
          return (rows || []).map(row => {
            let clean = String(row || '').trim();
            for (let pass = 0; pass < 8; pass++) {
              const match = clean.match(/^\\textcolor\{[^{}]+\}\{([\s\S]*)\}$/);
              if (!match) break;
              clean = match[1].trim();
            }
            return clean;
          });
        }

        function autosolveMenuElement() { return document.querySelector('#autosolve-menu'); }

        function caretRowIndex() {
          try {
            if (!Number.isInteger(field.position)) return null;
            // MathLive knows the exact offset range of every row. Its LaTeX
            // prefix output concatenates rows without their `\\` separators,
            // so the model is the only reliable way to tell which row holds
            // the caret in a multi-line note.
            const ranges = typeof mathliveRowOffsetRanges === 'function' ? mathliveRowOffsetRanges(field) : null;
            if (Array.isArray(ranges) && ranges.length) {
              for (let index = 0; index < ranges.length; index++) {
                const range = ranges[index];
                if (range && field.position < range.end) return index;
              }
              return ranges.length - 1;
            }
            const prefix = typeof field.getValue === 'function'
              ? field.getValue(0, field.position, 'latex')
              : String(field.value || '').slice(0, field.position);
            if (typeof prefix !== 'string') return null;
            // The prefix is a partial document: inside \displaylines{...} the
            // wrapper's closing brace is missing, so unwrapDisplayLines()
            // cannot strip it and its open brace would swallow every row
            // separator. Remove just the opening wrapper before splitting.
            const unwrapped = prefix.replace(/^\s*\\displaylines\s*\{/, '');
            return Math.max(0, mathliveAdapter.splitTopLevelRows(unwrapped).length - 1);
          } catch (_) { return null; }
        }

        function addMathRowBelowCaretRow() {
          try { field.executeCommand('addRowAfter'); } catch (_) { field.insert('\\\\'); }
          requestAnimationFrame(()=>{try{field.focus();}catch(_){}});
        }

        function positionAutosolveMenu() {
          const menu = autosolveMenuElement();
          if (!menu || menu.hidden) return;
          // Float over the top-right of the notepad, detached from the caret
          // row and never shifting the note content.
          const margin = window.innerWidth <= 640 ? 10 : 16;
          menu.style.left = 'auto';
          menu.style.right = `${margin}px`;
          menu.style.top = `${window.innerWidth <= 640 ? 54 : 62}px`;
          menu.style.bottom = 'auto';
          const hint = typeof menu.querySelector === 'function' ? menu.querySelector('#autosolve-menu-hint') : null;
          if (hint) {
            const actions = autosolveMenuState?.actions || [];
            const best = actions[autosolveMenuState?.activeIndex || 0] || actions[0];
            hint.textContent = autoSolveSettings.enterBest && best
              ? `↑↓ choose · Enter to accept · ${best.label}`
              : '↑↓ choose · Enter to accept';
          }
        }

        function dismissAutosolveMenu(reason = 'dismiss', focusField = false) {
          definitionPrompt = null;
          const state = autosolveMenuState || autosolvePendingRequest;
          if (state?.snapshot?.isRecommendation && ['input', 'escape', 'stale'].includes(reason)) {
            autosolveSuppression = {
              noteId: state.snapshot.noteId,
              triggerIndex: state.snapshot.triggerIndex,
              triggerText: state.snapshot.triggerText,
              triggerRow: state.snapshot.triggerRow
            };
          }
          if (reason === 'note-switch') autosolveSuppression = null;
          autosolveGeneration++;
          autosolvePendingRequest = null;
          autosolveMenuState = null;
          const menu = autosolveMenuElement();
          if (menu) menu.hidden = true;
          if (focusField) field.focus();
        }

        function autosolveSnapshotIsCurrent(snapshot, { requireCaret = true } = {}) {
          const adapter = globalThis.MathNoteMathLiveAdapter;
          if (!snapshot || currentId !== snapshot.noteId) return false;
          if (field.value !== snapshot.expectedValue) {
            // Variable coloring rewrites rows with \textcolor{...}{...} wrappers
            // after the snapshot was taken. That is presentation only, so
            // compare the logical rows instead of dismissing a valid solve.
            const normalizeForCompare = row => String(row || '').trim().replace(/^\\textcolor\{[^{}]+\}\{([\s\S]*)\}$/, '$1').trim();
            const currentDocument = adapter.readDocument(field);
            const sameRows = currentDocument.status === 'ok'
              && currentDocument.rows.length === snapshot.rows.length
              && currentDocument.rows.every((row, index) => normalizeForCompare(row) === normalizeForCompare(snapshot.rows[index]));
            if (!sameRows) return false;
            snapshot.expectedValue = field.value;
          }
          if (requireCaret) {
            const rowAtCaret = caretRowIndex();
            if (rowAtCaret !== null && rowAtCaret !== snapshot.triggerIndex) return false;
          }
          const currentDocument = adapter.readDocument(field);
          if (currentDocument.status !== 'ok' || currentDocument.rows[snapshot.triggerIndex] !== snapshot.triggerRow) return false;
          const currentTrigger = adapter.findTrigger(currentDocument.rows[snapshot.triggerIndex]);
          if (!currentTrigger || currentTrigger.triggerText !== snapshot.triggerText) return false;
          const currentExpression = adapter.readExpression(field, {
            document: currentDocument,
            rowIndex: snapshot.expressionIndex,
            inlineExpression: currentTrigger.inlineExpression
          });
          if (currentExpression.status !== 'ok' || currentExpression.expression !== snapshot.expression) return false;
          return true;
        }

        function showAutosolveRecommendations(snapshot, analysis) {
          if (!Array.isArray(analysis?.actions) || !analysis.actions.length) {
            showAutosolveFeedback(analysis?.error || 'No verified Auto Solve action is available for this expression. The note was left unchanged.');
            return;
          }
          const adapter = globalThis.MathNoteMathLiveAdapter;
          const rankedActions = adapter.rankActions(analysis.actions, {
            decimals: autoSolveSettings.mode==='decimal'||Boolean(autoSolveSettings.decimals), topic: analysis.topic, expression: snapshot.normalizedExpression
          });
          const actions=autoSolveSettings.allAnswers===false?rankedActions.slice(0,1):rankedActions;
          const menu = autosolveMenuElement();
          const list = document.querySelector('#autosolve-menu-actions');
          if (!menu || !list) return;
          autosolveGeneration++;
          autosolvePendingRequest = null;
          autosolveMenuState = { snapshot, actions, generation: autosolveGeneration };
          list.replaceChildren();
          for (const action of actions) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'autosolve-choice';
            button.setAttribute('aria-label', `Choose ${action.label}`);
            const label = document.createElement('span');
            label.className = 'autosolve-choice-label';
            label.textContent = action.label;
            const preview = document.createElement('span');
            preview.className = 'autosolve-choice-preview';
            const mathLive = globalThis.MathLive;
            const spokenPreview = typeof mathLive?.convertLatexToSpeakableText === 'function'
              ? mathLive.convertLatexToSpeakableText(action.preview)
              : action.preview;
            const renderedMath = document.createElement('math-span');
            renderedMath.className = 'autosolve-math-preview';
            renderedMath.textContent = action.preview;
            renderedMath.setAttribute('role', 'img');
            renderedMath.setAttribute('aria-label', `Preview: ${spokenPreview}`);
            preview.append(renderedMath);
            button.append(label, preview);
            button.addEventListener('click', () => selectAutosolveAction(action.id));
            button.addEventListener('pointerenter', () => {
              const buttons = list?.children ? Array.from(list.children) : [];
              const buttonIndex = buttons.indexOf(button);
              if (buttonIndex >= 0) setAutosolveActiveOption(buttonIndex);
            });
            list.append(button);
          }
          showAutosolveFeedback();
          menu.hidden = false;
          autosolveMenuState.activeIndex = 0;
          setAutosolveActiveOption(0);
        }

        // Arrow-key selection for the recommendation menu. Focus stays in the
        // math field, so the active option is tracked on the menu state and
        // mirrored onto the buttons.
        function setAutosolveActiveOption(index) {
          if (!autosolveMenuState) return;
          const actions = autosolveMenuState.actions || [];
          if (!actions.length) return;
          const next = Math.max(0, Math.min(actions.length - 1, Number(index) || 0));
          autosolveMenuState.activeIndex = next;
          const list = document.querySelector('#autosolve-menu-actions');
          const buttons = list?.children ? Array.from(list.children) : [];
          buttons.forEach((button, buttonIndex) => {
            const active = buttonIndex === next;
            try { button.classList?.toggle('is-active', active); } catch (_) {}
            try { button.setAttribute('aria-selected', String(active)); } catch (_) {}
            if (active) { try { button.scrollIntoView?.({ block: 'nearest' }); } catch (_) {} }
          });
          positionAutosolveMenu();
        }

        function insertAutosolveResult(snapshot, result, actionId) {
          const adapter = globalThis.MathNoteMathLiveAdapter;
          autosolveCommitting = true;
          // A bare expression (no `=`) gets only the simplified result; an
          // equation keeps its variable-equality answer. Either way the
          // original expression is not repeated in the inserted row.
          const loneVariable = /^\s*[A-Za-z]\s*$/.test(String(snapshot.inlineExpression || ''));
          const resultOnly = Boolean(snapshot.bareTrigger) && !loneVariable;
          let inserted;
          try {
            inserted = adapter.insertResult(field, result, {
              expectedValue: snapshot.expectedValue,
              noteId: snapshot.noteId,
              getCurrentNoteId: () => currentId,
              rows: snapshot.rows,
              triggerIndex: snapshot.triggerIndex,
              inlineExpression: snapshot.inlineExpression,
              wrapped: snapshot.wrapped,
              cursorBeforeRestore: snapshot.cursorBeforeRestore,
              restoredPreviousAutosolve: snapshot.restoredPreviousAutosolve,
              bareTrigger: Boolean(snapshot.bareTrigger),
              resultOnly,
              expressionLatex: snapshot.expression
            });
          } finally { autosolveCommitting = false; }
          if (inserted.status !== 'ok') {
            autosolveFadePending = false;
            showAutosolveFeedback(inserted.error || 'The result could not be inserted. The note was left unchanged.');
            return false;
          }
          const insertedDocument = adapter.readDocument(field);
          // Inline result-only answers replace the expression, so there is no
          // source row left to recalculate from. Other insertions keep the
          // replay state, including answers in the middle of a note.
          lastAutosolveState = resultOnly && snapshot.inlineExpression ? null : {
            triggerIndex: snapshot.triggerIndex,
            solveForTargetIndex: snapshot.solveForTargetIndex,
            inline: Boolean(snapshot.inlineExpression),
            triggerText: snapshot.triggerText,
            resultLatex: inserted.answerLatex,
            resultSuffix: inserted.resultSuffix,
            actionId: actionId || null,
            renderedValue: field.value,
            renderedRows: insertedDocument.status === 'ok' ? insertedDocument.rows : null
          };
          autosolveSuppression = null;
          if (result?.resultLatex) lastCopyableResultLatex = String(result.resultLatex);
          showAutosolveFeedback();
          updateEditorLineRhythm(); saveDraft(); scheduleCaretScroll();
          // field.value assignment does not emit an input event, so refresh
          // the LaTeX / Auto Solve / Graph panes explicitly after inserting.
          if (typeof refreshIdePanels === 'function') refreshIdePanels();
          if (typeof updateIdeStatus === 'function') updateIdeStatus();
          return true;
        }

        function computeAndInsertAction(snapshot, actionId) {
          const engine = globalThis.MathNoteMathEngine;
          if (!autosolveSnapshotIsCurrent(snapshot, { requireCaret: false })) {
            dismissAutosolveMenu('stale');
            return false;
          }
          const token = ++autosolveGeneration;
          autosolvePendingRequest = { snapshot, generation: token, isRecommendation: snapshot.isRecommendation };
          autoSolveBusy = true;
          const finish = result => {
            if (token !== autosolveGeneration || autosolvePendingRequest?.generation !== token) return false;
            if (!autosolveSnapshotIsCurrent(snapshot, { requireCaret: false })) {
              dismissAutosolveMenu('stale');
              return false;
            }
            if (result?.status !== 'success' || !result.resultLatex) {
              autosolvePendingRequest = null;
              showAutosolveFeedback(result?.error || 'The selected Auto Solve action could not be completed. The note was left unchanged.');
              return false;
            }
            autosolvePendingRequest = null;
            animateAutosolveResult();
            return insertAutosolveResult(snapshot, result, actionId);
          };
          const failed = error => {
            if (token === autosolveGeneration && autosolvePendingRequest?.generation === token) {
              autosolvePendingRequest = null;
              showAutosolveFeedback(error?.message || 'The selected Auto Solve action failed. The note was left unchanged.');
            }
            return false;
          };
          let calculation;
          try {
            calculation = engine.compute({
              expression: snapshot.normalizedExpression,
              sourceFormat: 'mathlive-latex',
              actionId,
              context: { functions: snapshot.functions },
              settings: autoSolveSettings
            });
          } catch (error) {
            autoSolveBusy = false;
            return failed(error);
          }
          if (calculation && typeof calculation.then === 'function') {
            return Promise.resolve(calculation).then(finish).catch(failed).finally(() => {
              autoSolveBusy = false;
              if (autosolveDeferredEvaluation) {
                autosolveDeferredEvaluation = false;
                window.setTimeout(evaluateAutosolveTrigger, 0);
              }
            });
          }
          try { return finish(calculation); }
          finally {
            autoSolveBusy = false;
            if (autosolveDeferredEvaluation) {
              autosolveDeferredEvaluation = false;
              window.setTimeout(evaluateAutosolveTrigger, 0);
            }
          }
        }

        function selectAutosolveAction(actionId) {
          const state = autosolveMenuState;
          if (!state || !state.actions.some(action => action.id === actionId)) return false;
          const snapshot = { ...state.snapshot, isRecommendation: true };
          if (!autosolveSnapshotIsCurrent(snapshot, { requireCaret: false })) {
            dismissAutosolveMenu('stale');
            return false;
          }
          const menu = autosolveMenuElement();
          if (menu) menu.hidden = true;
          autosolveMenuState = null;
          field.focus();
          return computeAndInsertAction(snapshot, actionId);
        }

        function handleAutosolveCaretChange() {
          const state = autosolveMenuState || autosolvePendingRequest;
          if (!state) return;
          if (!autosolveSnapshotIsCurrent(state.snapshot)) {
            dismissAutosolveMenu('cursor');
            return;
          }
          if (autosolveMenuState) positionAutosolveMenu();
        }

        function cancelAutosolveForInput(force = false) {
          // Coloring variable rows is presentation-only; its input events must
          // not dismiss a valid Auto Solve menu.
          if (typeof variableColoring !== 'undefined' && variableColoring) return;
          const activeRequest = autosolveMenuState || autosolvePendingRequest;
          if (!activeRequest) return;
          if (!force && activeRequest?.snapshot?.expectedValue === field.value) return;
          if (!autosolveCommitting && !autoSolveBusy && (autosolveMenuState || autosolvePendingRequest)) dismissAutosolveMenu('input');
          else if (!autosolveCommitting && autoSolveBusy) {
            dismissAutosolveMenu('input');
            autosolveDeferredEvaluation = true;
          }
        }

        function handleAutosolveEscape() {
          if (!autosolveMenuState && !autosolvePendingRequest && !definitionPrompt) return false;
          dismissAutosolveMenu('escape', true);
          return true;
        }

        function animateAutosolveResult() {
          if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
          autosolveFadePending = true;
        }

        field.addEventListener('render', () => {
          if (!autosolveFadePending) return;
          autosolveFadePending = false;
          const answer = field.shadowRoot?.getElementById('autosolve-answer');
          if (!answer || typeof answer.animate !== 'function') return;
          try {
            autosolveFadeAnimation?.cancel();
            autosolveFadeAnimation = answer.animate(
              [{ opacity: 0.15 }, { opacity: 1 }],
              { duration: 520, easing: 'ease-in-out' }
            );
          } catch (_) {}
        });

        // --- In-note statistics table wizard -------------------------------
        const STAT_QUESTION_CODES = ['FIRST', 'FINAL', 'RANGE', 'INTERVAL'];
        function parseStatisticsQuestionRow(row) {
          const clean = mathliveAdapter.stripAutosolveAnswerMarkers(String(row || ''))
            .replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').trim();
          const match = clean.match(/^=\s*([A-Za-z]+)\s*\?\s*\(([\s\S]*)\)\s*$/);
          if (!match) return null;
          const code = match[1].toUpperCase();
          if (!STAT_QUESTION_CODES.includes(code)) return null;
          return { code, answer: match[2].trim(), source: clean };
        }
        function cleanStatisticsAnswer(value) {
          return String(value || '')
            .replace(/\\placeholder\s*\{\s*\}/g, '')
            .replace(/\\square/g, '')
            .replace(/\\left\s*/g, '').replace(/\\right\s*/g, '')
            .replace(/[{}\s]/g, '')
            .trim();
        }
        function parseStatisticsNumber(value) {
          const clean = cleanStatisticsAnswer(value);
          if (!clean) return null;
          const normalized = globalThis.MathNoteMathEngine?.normalizeLatex?.(clean) ?? clean;
          const numeric = Number(String(normalized).replace(/[{}]/g, ''));
          return Number.isFinite(numeric) ? numeric : null;
        }
        function parseStatisticsRange(value) {
          const parts = String(value || '').split(/[,;]/).map(part => parseStatisticsNumber(part)).filter(part => part !== null);
          return parts.length >= 2 ? [parts[0], parts[1]] : null;
        }
        function statisticsQuestionName(code) {
          return code.charAt(0) + code.slice(1).toLowerCase();
        }
        function statisticsNiceStep(span) {
          const raw = Math.abs(Number(span)) / 8;
          if (!Number.isFinite(raw) || raw <= 0) return 1;
          const power = Math.pow(10, Math.floor(Math.log10(raw)));
          const fraction = raw / power;
          return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
        }
        function nextStatisticsQuestion(answers) {
          const asked = code => Object.prototype.hasOwnProperty.call(answers, code);
          const hasNumber = code => asked(code) && parseStatisticsNumber(answers[code]) !== null;
          const hasRange = () => parseStatisticsRange(answers.RANGE) !== null;
          if (!asked('FIRST')) return 'FIRST';
          if (!hasNumber('FIRST')) {
            if (hasRange()) return 'INTERVAL';
            if (!asked('RANGE')) return 'RANGE';
            if (!asked('INTERVAL')) return 'INTERVAL';
            return null;
          }
          if (!asked('FINAL')) return 'FINAL';
          if (!hasNumber('FINAL')) {
            if (hasRange()) return 'INTERVAL';
            if (!asked('RANGE')) return 'RANGE';
            if (!asked('INTERVAL')) return 'INTERVAL';
            return null;
          }
          if (!asked('INTERVAL')) return 'INTERVAL';
          return null;
        }
        function completeStatisticsAnswers(answers) {
          let first = parseStatisticsNumber(answers.FIRST);
          let final = parseStatisticsNumber(answers.FINAL);
          const range = parseStatisticsRange(answers.RANGE);
          let interval = parseStatisticsNumber(answers.INTERVAL);
          let defaultsNote = '';
          const provisional = interval && interval > 0 ? interval : 1;
          const bothMissing = first === null && final === null;
          if (first === null && range) first = Math.floor(range[0] / provisional) * provisional;
          if (final === null && range) final = Math.ceil(range[1] / provisional) * provisional;
          if (bothMissing) {
            first = 0; final = 10; defaultsNote = '\\text{(defaults: 0-10, h=1)}';
          } else if (first === null) first = final - 10;
          else if (final === null) final = first + 10;
          if (interval === null || interval <= 0) interval = bothMissing ? 1 : statisticsNiceStep(final - first);
          // Re-round range-derived endpoints now that h is known.
          if (range && parseStatisticsNumber(answers.FIRST) === null) first = Math.floor(range[0] / interval) * interval;
          if (range && parseStatisticsNumber(answers.FINAL) === null) final = Math.ceil(range[1] / interval) * interval;
          first = Math.round(first * 10000) / 10000;
          final = Math.round(final * 10000) / 10000;
          interval = Math.round(interval * 10000) / 10000;
          if (!(first < final) || !(interval > 0)) return { status: 'invalid', error: 'Check the values: first must be less than final and the interval positive.' };
          return { status: 'ok', first, final, interval, defaultsNote };
        }
        function buildStatisticsTableRow(id, first, final, interval, frequencies = []) {
          const stats = globalThis.MathNoteStatistics;
          const built = stats?.buildClasses(first, final, interval);
          if (!built || built.status !== 'ok') return { status: 'invalid', error: built?.error || 'Could not build the classes for this table.' };
          const classes = built.classes.map((cls, index) => ({ ...cls, freq: frequencies[index] ?? '' }));
          const summary = stats.tableSummary(classes, interval);
          const table = stats.buildTableLatex({
            id, first, final, interval,
            assumedMean: summary.assumedMean,
            classes: built.classes,
            frequencies,
            computed: summary.rows
          });
          if (typeof table !== 'string' || !table.trim()) return { status: 'invalid', error: 'Could not build the statistics table.' };
          return { status: 'ok', table };
        }
        function parseStatisticsTableRow(row) {
          const source = String(row || '');
          const idMatch = source.match(/\\htmlId\{(catalyst-stats-[^{}]+)\}\{/);
          if (!idMatch) return null;
          const id = idMatch[1];
          const params = id.match(/^catalyst-stats-\d+-f(-?[\d.]+)-l(-?[\d.]+)-h(-?[\d.]+)$/);
          if (!params) return { status: 'invalid', id, reason: 'The table id does not contain readable parameters.' };
          const first = Number(params[1]), final = Number(params[2]), interval = Number(params[3]);
          const arrayMatch = source.match(/\\begin\{array\}\{[^{}]*\}([\s\S]*?)\\end\{array\}/);
          if (!arrayMatch) return { status: 'invalid', id, reason: 'The table array is incomplete.' };
          const rows = [];
          for (const rawRow of arrayMatch[1].split(/\\\\/).map(part => part.replace(/\\hline/g, '').trim()).filter(Boolean)) {
            const cells = rawRow.split('&').map(cell => cell.trim());
            // The editor can append a placeholder-only row while typing; it
            // has no class label and is not a real table row.
            if (!cells[0]) continue;
            if (/\\text\{\s*Class\s*\}/.test(cells[0]) || /\\text\{\s*Total\s*\}/.test(cells[0])) continue;
            rows.push({ label: cells[0], cells });
          }
          const expected = Math.ceil((final - first) / interval);
          if (!Number.isFinite(expected) || rows.length !== expected) {
            return { status: 'invalid', id, first, final, interval, rows, reason: `Expected ${expected} class rows, found ${rows.length}.` };
          }
          return { status: 'ok', id, first, final, interval, rows };
        }
        function statisticsCellFrequency(cell) {
          const clean = String(cell || '').replace(/\\placeholder\s*\{\s*\}/g, '').replace(/\\square/g, '').replace(/[{}\s]/g, '');
          return globalThis.MathNoteStatistics?.parseFrequency(clean) ?? null;
        }
        function writeStatisticsRows(rows) {
          const documentState = mathliveAdapter.readDocument(field);
          const wrapped = documentState.status === 'ok' ? documentState.wrapped : /^\\displaylines\{/.test(field.value || '');
          const savedPosition = Number.isInteger(field.position) ? field.position : null;
          const body = rows.join('\\\\');
          // Multi-row notes must stay inside \displaylines; otherwise MathLive
          // models the whole body as one row and caret row detection breaks.
          field.value = wrapped || rows.length > 1 ? `\\displaylines{${body}}` : body;
          if (savedPosition !== null) field.position = Math.min(savedPosition, field.lastOffset ?? savedPosition);
          // Persist the wizard state so a reload restores the questions/table.
          if (typeof scheduleDraftSave === 'function') scheduleDraftSave();
        }
        function focusStatisticsPlaceholder(rowIndex) {
          try { field.focus(); } catch (_) {}
          try {
            const ranges = mathliveRowOffsetRanges(field);
            if (Number.isInteger(rowIndex) && ranges?.[rowIndex]) field.position = ranges[rowIndex].start;
            field.executeCommand('moveToNextPlaceholder');
          } catch (_) {}
        }
        function handleStatisticsQuestionSpace() {
          const documentState = mathliveAdapter.readDocument(field);
          if (documentState.status !== 'ok') return false;
          const rows = documentState.rows;
          const rowIndex = caretRowIndex();
          if (rowIndex === null) return false;
          const question = parseStatisticsQuestionRow(rows[rowIndex]);
          if (!question) return false;
          let blockStart = rowIndex, blockEnd = rowIndex;
          while (blockStart > 0 && parseStatisticsQuestionRow(rows[blockStart - 1])) blockStart--;
          while (blockEnd + 1 < rows.length && parseStatisticsQuestionRow(rows[blockEnd + 1])) blockEnd++;
          const before = rows.slice(0, blockStart);
          const after = rows.slice(blockEnd + 1);
          const finalized = rows.slice(blockStart, rowIndex)
            .concat([`=${statisticsQuestionName(question.code)}?(${cleanStatisticsAnswer(question.answer)})`]);
          const answers = {};
          for (const questionRow of finalized) {
            const parsed = parseStatisticsQuestionRow(questionRow);
            if (!parsed) continue;
            answers[parsed.code] = cleanStatisticsAnswer(parsed.answer) || null;
          }
          const next = nextStatisticsQuestion(answers);
          if (next) {
            writeStatisticsRows([...before, ...finalized, `=${statisticsQuestionName(next)}?(\\placeholder{})`, ...after]);
            focusStatisticsPlaceholder(before.length + finalized.length);
            return true;
          }
          const completed = completeStatisticsAnswers(answers);
          if (completed.status !== 'ok') { showAutosolveFeedback(completed.error); return true; }
          // The table is a real widget now, saved with the note through the
          // existing widgets array. The question rows are removed afterwards.
          widgets.push({
            type: 'statstable',
            id: makeId(),
            first: completed.first,
            final: completed.final,
            interval: completed.interval,
            frequencies: [],
            tableNumber: Math.max(0, ...widgets.filter(item => item.type === 'statstable').map(item => Number(item.tableNumber) || 0)) + 1,
            layoutSpan: 12,
            layoutRow: Math.max(0, ...attachmentCards().map(item => Number(item.layoutRow) || 0)) + 1,
            layoutColumn: 1
          });
          writeStatisticsRows([...before, ...(completed.defaultsNote ? [completed.defaultsNote] : []), ...after]);
          renderWidgets();
          saveDraft();
          return true;
        }
        let statisticsTableTimer = 0;
        function scheduleStatisticsTableRecompute() {
          window.clearTimeout(statisticsTableTimer);
          statisticsTableTimer = window.setTimeout(recomputeStatisticsTableAtCaret, 300);
        }
        function recomputeStatisticsTableAtCaret() {
          if (!Number.isInteger(field.position)) return;
          const documentState = mathliveAdapter.readDocument(field);
          if (documentState.status !== 'ok') return;
          const rowIndex = caretRowIndex();
          if (rowIndex === null) return;
          const row = documentState.rows[rowIndex] || '';
          if (!/\\htmlId\{catalyst-stats-/.test(row)) return;
          const parsed = parseStatisticsTableRow(row);
          if (!parsed || parsed.status !== 'ok') return;
          const frequencies = parsed.rows.map(entry => statisticsCellFrequency(entry.cells[1]));
          const built = buildStatisticsTableRow(parsed.id, parsed.first, parsed.final, parsed.interval, frequencies);
          if (!built || built.status !== 'ok' || built.table === row) return;
          // Semantic round-trip: never silently normalize changed content.
          const reparsed = parseStatisticsTableRow(built.table);
          if (reparsed?.status !== 'ok' || reparsed.rows.length !== parsed.rows.length
            || reparsed.rows.some((entry, index) => statisticsCellFrequency(entry.cells[1]) !== frequencies[index])) {
            const differing = reparsed?.status === 'ok'
              ? reparsed.rows.findIndex((entry, index) => statisticsCellFrequency(entry.cells[1]) !== frequencies[index])
              : -1;
            showAutosolveFeedback(differing >= 0
              ? `Statistics table round-trip changed at "${reparsed.rows[differing]?.label || `row ${differing + 1}`}"; the table was left untouched.`
              : 'Statistics table round-trip changed; the table was left untouched.');
            return;
          }
          const position = field.position;
          const nextRows = documentState.rows.slice();
          nextRows[rowIndex] = built.table;
          const body = nextRows.join('\\\\');
          const nextValue = documentState.wrapped || nextRows.length > 1 ? `\\displaylines{${body}}` : body;
          field.value = nextValue;
          if (position > field.lastOffset) { field.value = documentState.value; return; }
          field.position = position;
          scheduleDraftSave();
        }

        function evaluateAutosolveTrigger() {
          const adapter = globalThis.MathNoteMathLiveAdapter;
          const engine = globalThis.MathNoteMathEngine;
          if (autoSolveSettings.enabled === false) { dismissAutosolveMenu('disabled'); showAutosolveFeedback('Auto Solve is turned off in Settings.'); return; }
          if (autoSolveBusy || !adapter || !engine) return;
          let original = field.value || '';
          const documentState = adapter.readDocument(field);
          if (documentState.status !== 'ok') { showAutosolveFeedback(documentState.error); return; }
          const rows = documentState.rows;
          const cursorBeforeRestore = Number.isInteger(field.position) ? field.position : null;
          let restoredPreviousAutosolve = false;
          let replayActionId = null;
          // Keep the existing live-recalculation behavior when an answer's source changes.
          if (lastAutosolveState && original !== lastAutosolveState.renderedValue) {
            const state = lastAutosolveState;
            const normalizeForCompare = row => String(row || '').trim().replace(/^\\textcolor\{[^{}]+\}\{([\s\S]*)\}$/, '$1').trim();
            const row = rows[state.triggerIndex] || '';
            let restored = false;
            // The answer can live on any row, not only the final one. Replay
            // only when the content above it changed (a source edit). Pressing
            // Enter adds rows below, and editing the answer itself must never
            // re-run the solve.
            const rowMatchesAnswer = state.inline
              ? Boolean(state.resultSuffix) && row.endsWith(state.resultSuffix)
              : row.trim() === state.resultLatex;
            const previousRows = Array.isArray(state.renderedRows) ? state.renderedRows : null;
            const sourceAboveChanged = previousRows
              ? previousRows.slice(0, state.triggerIndex).some((old, index) => normalizeForCompare(old) !== normalizeForCompare(rows[index] || ''))
              : rows.length === state.triggerIndex + 1;
            if (rowMatchesAnswer && sourceAboveChanged) {
              rows[state.triggerIndex] = state.inline
                ? row.slice(0, -state.resultSuffix.length) + state.triggerText
                : state.triggerText;
              restored = true;
            }
            lastAutosolveState = null;
            if (restored) {
              replayActionId = state.actionId;
              restoredPreviousAutosolve = true;
              const rebuilt = rows.join('\\\\');
              original = documentState.wrapped ? `\\displaylines{${rebuilt}}` : rebuilt;
              field.value = original;
              original = field.value || original;
            }
          }
          // Prefer the exact caret row, then the nearest non-empty row above
          // it (for example right after pressing Enter). Only when neither has
          // a trigger fall back to the last non-empty row, which keeps stale
          // MathLive caret offsets from hiding an existing trigger.
          let triggerIndex = caretRowIndex();
          let trigger = triggerIndex === null ? null : adapter.findTrigger(rows[triggerIndex] || '');
          if (!trigger && triggerIndex !== null) {
            let above = triggerIndex - 1;
            while (above >= 0 && !rows[above].trim()) above--;
            if (above >= 0) {
              const aboveTrigger = adapter.findTrigger(rows[above]);
              if (aboveTrigger) { triggerIndex = above; trigger = aboveTrigger; }
            }
          }
          if (!trigger) {
            let last = rows.length - 1;
            while (last >= 0 && !rows[last].trim()) last--;
            const lastTrigger = last >= 0 ? adapter.findTrigger(rows[last]) : null;
            if (lastTrigger) { triggerIndex = last; trigger = lastTrigger; }
          }
          if (triggerIndex === null || triggerIndex < 0) return;
          if (!trigger) { autosolveSuppression = null; dismissAutosolveMenu('trigger-removed'); showAutosolveFeedback(); return; }
          if (autosolveSuppression && (trigger.kind !== 'recommend' || autosolveSuppression.noteId !== currentId || autosolveSuppression.triggerIndex !== triggerIndex || autosolveSuppression.triggerText !== trigger.triggerText)) autosolveSuppression = null;
          // A dismissed menu stays suppressed only while its trigger row is
          // unchanged. Replacing the row (or running =LET) must not block the
          // next == request.
          if (autosolveSuppression && autosolveSuppression.triggerRow !== undefined) {
            const normalizeForSuppression = row => String(row || '').trim().replace(/^\\textcolor\{[^{}]+\}\{([\s\S]*)\}$/, '$1').trim();
            if (normalizeForSuppression(autosolveSuppression.triggerRow) !== normalizeForSuppression(rows[triggerIndex])) autosolveSuppression = null;
          }
          if (autosolveMenuState) {
            // Ignore presentation-only color wrappers when deciding whether
            // the open menu still describes this request.
            const normalizeForCompare = row => String(row || '').trim().replace(/^\\textcolor\{[^{}]+\}\{([\s\S]*)\}$/, '$1').trim();
            const snapshot = autosolveMenuState.snapshot;
            const sameRows = Array.isArray(snapshot.rows) && snapshot.rows.length === rows.length
              && snapshot.rows.every((row, index) => normalizeForCompare(row) === normalizeForCompare(rows[index]));
            const sameMenuRequest = snapshot.noteId === currentId
              && snapshot.triggerIndex === triggerIndex
              && (snapshot.expectedValue === original || sameRows);
            if (!sameMenuRequest) dismissAutosolveMenu('stale');
            else snapshot.expectedValue = original;
          }
          if (trigger.code === 'LET') { dismissAutosolveMenu('command'); showAutosolveFeedback(); applyLetCommand(); return; }
          if (trigger.code === 'RESET') { dismissAutosolveMenu('command'); showAutosolveFeedback(); applyResetCommands(); return; }
          // =INSERT(type) opens an in-note object wizard. Statistics table
          // questions are answered in the note and never sent to the engine.
          if (trigger.code === 'INSERT') {
            dismissAutosolveMenu('command');
            showAutosolveFeedback();
            const insertType = String(trigger.commandArgument?.insertType || '').replace(/[\s-]+/g, '');
            if (!trigger.commandArgument) { showAutosolveFeedback(trigger.error || 'Use =INSERT(statistics).'); return; }
            if (insertType !== 'statistics' && insertType !== 'statisticstable') { showAutosolveFeedback(`Unknown insert type: ${trigger.commandArgument.insertType}`); return; }
            const nextRows = rows.slice();
            nextRows[triggerIndex] = '=First?(\\placeholder{})';
            writeStatisticsRows(nextRows);
            focusStatisticsPlaceholder(triggerIndex);
            return;
          }
          if (trigger.kind === 'stats-question') {
            dismissAutosolveMenu('command');
            showAutosolveFeedback();
            return;
          }
          if (trigger.kind === 'pending-command') {
            dismissAutosolveMenu('command-incomplete');
            showAutosolveFeedback();
            return;
          }
          if (trigger.kind === 'unknown-command' || trigger.kind === 'invalid-command' || trigger.kind === 'unavailable-command') {
            dismissAutosolveMenu('command');
            showAutosolveFeedback(trigger.error || `Unknown Auto Solve command =${trigger.code}. The note was left unchanged.`);
            return;
          }
          const inlineExpression = trigger.inlineExpression;
          let expressionIndex = inlineExpression ? triggerIndex : triggerIndex - 1;
          // A bare variable target can sit before `==`, or below it when the
          // user inserts a solve row between an equation and its target.
          // In either case, the target row is not itself an equation.
          let solveForVariable = null;
          let solveForTargetIndex = null;
          if (trigger.kind === 'recommend' && !inlineExpression) {
            const normalizeTargetRow = row => adapter.stripAutosolveAnswerMarkers(row || '')
              .replace(/\\textcolor\{blue\}\{([\s\S]*)\}/, '$1')
              .replace(/\\left\s*/g, '').replace(/\\right\s*/g, '').replace(/\s+/g, '');
            let targetIndex = triggerIndex - 1;
            let targetMatch = normalizeTargetRow(rows[targetIndex]).match(/^([A-Za-z])=$/);
            if (!targetMatch) {
              targetIndex = triggerIndex + 1;
              targetMatch = normalizeTargetRow(rows[targetIndex]).match(/^([A-Za-z])=$/);
            }
            if (targetMatch) {
              solveForVariable = targetMatch[1];
              solveForTargetIndex = targetIndex;
              expressionIndex = targetIndex < triggerIndex ? triggerIndex - 2 : triggerIndex - 1;
              if (expressionIndex < 0 || !String(rows[expressionIndex] || '').trim()) {
                dismissAutosolveMenu('solvefor-missing-source');
                showAutosolveFeedback(`Solve for ${solveForVariable}: there is no equation on the line above the target row. The note was left unchanged.`);
                return;
              }
            }
          }
          const extracted = solveForVariable
            ? { status: 'ok', expression: adapter.stripAutosolveAnswerMarkers(rows[expressionIndex]).trim(), document: documentState, rowIndex: expressionIndex }
            : adapter.readExpression(field, {
                document: documentState, rowIndex: expressionIndex, inlineExpression
              });
          if (extracted.status !== 'ok') {
            showAutosolveFeedback(inlineExpression ? 'Auto Solve needs an expression before the trigger.' : 'Auto Solve needs an expression on the line immediately above the trigger.');
            return;
          }
          let solveExpression = extracted.expression;
          const inlineDefinition = inlineExpression?.match(/^\s*([a-z])\s*=\s*(.+)$/i);
          if (inlineDefinition) {
            const variable = inlineDefinition[1], value = inlineDefinition[2];
            const definitionRowIndexes = new Set(definitionRows(rows).map(definition => definition.rowIndex));
            let foundEquation = false;
            for (let index=triggerIndex-1; index>=0; index--) {
              const previous=rows[index].trim();
              if(!definitionRowIndexes.has(index) && previous.includes('=') && new RegExp(`(^|[^A-Za-z\\\\])${variable}(?![A-Za-z])`).test(previous)) { solveExpression=previous; expressionIndex=index; foundEquation=true; break; }
            }
            if (!foundEquation) {
              dismissAutosolveMenu('invalid-definition-target');
              showAutosolveFeedback(`Cannot use ${variable}=${value} here: there is no earlier equation containing ${variable}.`);
              return;
            }
            solveExpression=solveExpression.replace(new RegExp(`(?<![A-Za-z\\\\])${variable}(?![A-Za-z])`,'g'),`\\left(${value}\\right)`);
          }
          // Only use note-wide definitions whose source row still exists in
          // this note. A stale localStorage definition must never turn an
          // underdetermined equation such as x+y=21 into a made-up value for y.
          const storedDefinitions=readActiveDefinitions();
          const visibleDefinitions=definitionRows(rows);
          // Legacy (non-Let) definitions keep the stored/conflict behavior.
          const legacyCounts=new Map();
          for(const candidate of visibleDefinitions) {
            if(candidate.fromLet) continue;
            legacyCounts.set(candidate.variable,(legacyCounts.get(candidate.variable)||0)+1);
          }
          const duplicateLegacy=[...legacyCounts].find(([, count])=>count>1);
          if(duplicateLegacy){
            dismissAutosolveMenu('conflicting-definition');
            showAutosolveFeedback(`Conflicting definition for ${duplicateLegacy[0]}: it is defined more than once. Choose which definition is active before solving.`);
            return;
          }
          const activeDefinitions=Object.fromEntries(Object.entries(storedDefinitions).filter(([variable,definition])=>
            visibleDefinitions.some(candidate=>!candidate.fromLet&&candidate.variable===variable&&candidate.source===definition.source)
          ));
          // Let definitions are positional: only rows above this trigger
          // apply, the latest one wins, and values chain forward so
          // `x+1=y` sees the x defined above it (not a later Let).
          const scopedDefinitions=new Map();
          for(const candidate of visibleDefinitions) {
            if(!candidate.fromLet||candidate.rowIndex>=triggerIndex) continue;
            // Function definitions keep their parameter bound; the math
            // engine expands f(x) with the call argument instead.
            if(candidate.isFunction) continue;
            let value=String(candidate.value);
            for(const [name, resolved] of scopedDefinitions) {
              value=value.replace(new RegExp(`(?<![A-Za-z\\\\])${name}(?![A-Za-z])`,'g'),`\\left(${resolved.value}\\right)`);
            }
            scopedDefinitions.set(candidate.variable,{...candidate,value});
          }
          for(const [variable, definition] of scopedDefinitions) {
            activeDefinitions[variable]={ value:definition.value, source:definition.source, displayValue:definition.displayValue, rowIndex:definition.rowIndex };
          }
          const directAssignment=definitionRows([solveExpression])[0];
          if (directAssignment && activeDefinitions[directAssignment.variable]) {
            const normalizeValue=value=>globalThis.MathNoteMathEngine?.normalizeLatex(value)?.replace(/\s+/g,'')||value.replace(/\s+/g,'');
            if (normalizeValue(directAssignment.value)!==normalizeValue(activeDefinitions[directAssignment.variable].value)) {
              dismissAutosolveMenu('conflicting-definition');
              showAutosolveFeedback(`Conflicting definition for ${directAssignment.variable}: this equation says ${directAssignment.variable}=${directAssignment.value}, while the note-wide value is ${activeDefinitions[directAssignment.variable].value}. Choose which definition is active before solving.`);
              return;
            }
          }
          const boundVariables = autosolveBoundVariables(solveExpression);
          for(const [variable,definition] of Object.entries(activeDefinitions)) {
            if(inlineDefinition&&inlineDefinition[1]===variable)continue;
            if(boundVariables.has(variable))continue;
            solveExpression=solveExpression.replace(new RegExp(`(?<![A-Za-z\\\\])${variable}(?![A-Za-z])`,'g'),`\\left(${definition.value}\\right)`);
          }
          const isSeriesCommand=['series.sum','series.term'].includes(trigger.command?.actionId);
          const input = isSeriesCommand?{status:'ok',latex:solveExpression.trim()}:adapter.normalizeInput(solveExpression, engine);
          if (input.status !== 'ok') { showAutosolveFeedback(input.error); return; }
          const functions = adapter.readFunctionContext(plainMathRows(rows), engine);
          if (input.latex.includes('=')) {
            const check = engine.analyze({ expression: input.latex, sourceFormat: 'mathlive-latex', context: { functions }, settings: autoSolveSettings });
            const equationAction = check.actions?.find(action => action.id === 'equation.simplify.exact');
            const preview = String(equationAction?.preview || '').replace(/\s+/g, '');
            if (/^0=/.test(preview) && !/^0=(?:0(?:\.0*)?|\\(?:frac|dfrac)\{0\})$/.test(preview)) {
              dismissAutosolveMenu('inconsistent-equation');
              showAutosolveFeedback(`This value makes the equation inconsistent (${equationAction.preview}). Check the value or choose an equation that agrees with it.`);
              return;
            }
          }
          const snapshot = {
            noteId: currentId, expectedValue: original, wrapped: documentState.wrapped,
            rows: rows.slice(), triggerIndex, triggerRow: rows[triggerIndex], triggerText: trigger.triggerText || '==',
            inlineExpression, expressionIndex, expression: extracted.expression, normalizedExpression: input.latex,
            functions, cursorBeforeRestore, restoredPreviousAutosolve, isRecommendation: trigger.kind === 'recommend',
            bareTrigger: trigger.kind === 'recommend' || trigger.kind === 'decimal',
            solveForTargetIndex
          };
          if (trigger.kind === 'recommend') {
            if (autosolveSuppression && autosolveSuppression.noteId === currentId && autosolveSuppression.triggerIndex === triggerIndex && autosolveSuppression.triggerText === trigger.triggerText) {
              showAutosolveFeedback();
              return;
            }
            if (solveForVariable) {
              const solved = engine.solveForLinear({ expression: input.latex, variable: solveForVariable });
              if (solved.status !== 'ok' || !solved.resultLatex) {
                dismissAutosolveMenu('solvefor-unsupported');
                const detail = /not linear/.test(solved.error || '')
                  ? `this equation is not linear in ${solveForVariable}, so it cannot be arranged as ${solveForVariable}=…`
                  : (solved.error || 'this equation does not determine the requested variable');
                showAutosolveFeedback(`Cannot solve for ${solveForVariable}: ${detail}. The note was left unchanged.`);
                return;
              }
              const substituted = solveExpression.replace(new RegExp(`(?<![A-Za-z\\\\])${solveForVariable}(?![A-Za-z])`, 'g'), `\\left(${solved.resultLatex}\\right)`);
              const check = engine.analyze({ expression: substituted, sourceFormat: 'mathlive-latex', context: { functions }, settings: autoSolveSettings });
              const checkAction = check.actions?.find(action => action.id === 'equation.simplify.exact');
              const preview = String(checkAction?.preview || '').replace(/\s+/g, '');
              const sides = preview.split('=');
              const verified = preview === '0' || /^0=(?:0(?:\.0*)?|\\(?:frac|dfrac)\{0\})$/.test(preview) || (sides.length === 2 && sides[0] === sides[1]);
              if (!verified) {
                dismissAutosolveMenu('solvefor-unverified');
                showAutosolveFeedback(`Solving for ${solveForVariable} could not be verified by substitution, so no result was inserted. The note was left unchanged.`);
                return;
              }
              animateAutosolveResult();
              insertAutosolveResult(snapshot, { status: 'success', resultLatex: `${solveForVariable}=${solved.resultLatex}` }, 'equation.solve.exact');
              return;
            }
            const analysis = engine.analyze({ expression: input.latex, sourceFormat: 'mathlive-latex', context: { functions }, settings: autoSolveSettings });
            if (!['ready', 'ambiguous'].includes(analysis.status) || !analysis.actions.length) {
              dismissAutosolveMenu('unsupported');
              const explanation = !analysis.error || /no meaningful simplification/i.test(analysis.error)
                ? 'No verified Auto Solve action is available for this expression. The note was left unchanged.'
                : /^(?:Undefined|The limit)/.test(analysis.error)
                  ? analysis.error
                  : `${analysis.error} The note was left unchanged.`;
              showAutosolveFeedback(explanation);
              return;
            }
            if (replayActionId) {
              if (analysis.actions.some(action => action.id === replayActionId)) {
                computeAndInsertAction({ ...snapshot, replay: true }, replayActionId);
              } else {
                showAutosolveFeedback('The previously selected action is no longer available for this expression. Choose an action again.');
              }
              return;
            }
            showAutosolveRecommendations(snapshot, analysis);
            return;
          }
          if (trigger.kind === 'decimal') {
            dismissAutosolveMenu('decimal-trigger');
            const result = engine.evaluate({ latex: input.latex, context: { functions }, mode: 'decimal', settings: { ...autoSolveSettings, exactTrig: autoSolveSettings.exactTrig } });
            if (result.status !== 'ok' || !result.resultLatex) {
              showAutosolveFeedback(result.explanation || 'Auto Solve could not calculate this expression. The note was left unchanged.');
              return;
            }
            animateAutosolveResult();
            insertAutosolveResult(snapshot, result, 'expression.simplify.decimal');
            return;
          }
          const command = trigger.command;
          if(command?.actionId==='series.sum'||command?.actionId==='series.term'){
            const result=engine.evaluateSeries({expression:input.latex,operation:command.actionId==='series.sum'?'sum':'term',index:trigger.commandArgument?.index,context:{functions},settings:autoSolveSettings});
            if(result.status!=='success'){
              dismissAutosolveMenu('series-error');
              showAutosolveFeedback(result.error||'The series could not be evaluated.');
              return;
            }
            insertAutosolveResult(snapshot,result,command.actionId);
            return;
          }
          if (!command?.actionId) {
            showAutosolveFeedback(`=${trigger.code} is not connected to a supported calculation. The note was left unchanged.`);
            return;
          }
          const analysis = engine.analyze({ expression: input.latex, sourceFormat: 'mathlive-latex', context: { functions }, settings: autoSolveSettings });
          if (!analysis.actions.some(action => action.id === command.actionId)) {
            let explanation = analysis.error;
            if (trigger.code === 'SOLVE') explanation = 'The current engine solves equations only when one variable can be identified clearly.';
            showAutosolveFeedback(explanation || `=${trigger.code} is not available for this expression. The note was left unchanged.`);
            return;
          }
          computeAndInsertAction(snapshot, command.actionId);
        }

        function noteContextForSolver() {
          const equations = mathliveAdapter.splitTopLevelRows(mathliveAdapter.unwrapDisplayLines(field.value || ''))
            .map(line => line.trim()).filter(Boolean).join('; ');
          const annotations = widgets.map(widget => {
            if (widget.type === 'drawing') {
              const model=drawingModel(widget),unit=unitPixelSize(model);
              const geometry=(model.objects||[]).filter(object=>!['ink','text'].includes(object.kind)).map(object=>({shape:object.autoKind||object.kind,notToScale:Boolean(object.schematic),vertices:objectVerticesWorld(object).map(point=>[Number(((point.x-model.view.cx)/unit).toPrecision(5)),Number(((point.y-model.view.cy)/unit).toPrecision(5))]),enteredSides:object.edgeValues||[],enteredAngles:object.angleValues||{},labels:object.customLabels||{}}));
              return `Diagram measurements: ${drawingFacts(model).join('; ')}. Recorded diagram geometry in canvas units (manual sketches are unscaled): ${JSON.stringify(geometry)}`;
            }
            if (widget.type === 'graph') return `Graph axis range: x=${JSON.stringify(widget.range?.xmin??-10)}..${JSON.stringify(widget.range?.xmax??10)}, y=${JSON.stringify(widget.range?.ymin??-10)}..${JSON.stringify(widget.range?.ymax??10)}; graph functions y=f(x): ${(widget.functions || []).map(entry => entry.expression).join(', ') || 'none'}; data sets: ${(widget.dataSets || []).map(entry => `${entry.label || 'data'}: ${(entry.points||[]).map(point => point.join(',')).join('; ')}`).join(' | ') || 'none'}`;
            if (widget.type === 'question') return `Question: ${widget.question||'(empty)'}`;
            if (widget.type === 'autodraw') {
              const scenes = autoDrawWidgetShapeEntries(widget).map(entry => {
                const result = autoDrawBuild({ shapeId: entry.shapeId, specs: entry.specs || {}, lengthUnit: entry.lengthUnit || 'cm', areaUnit: entry.areaUnit || 'cm²' });
                if (result.status !== 'ok') return '';
                const facts = [...result.shape.measurements.sides, ...result.shape.measurements.angles, ...result.shape.measurements.other].map(item => `${item.label} = ${item.value}`);
                return `${result.shape.name}: ${facts.join('; ')}`;
              }).filter(Boolean);
              return scenes.length ? `Auto Draw scene: ${scenes.join('. ')}` : '';
            }
            return '';
          }).filter(Boolean).join('. ');
          return [`Note title: ${currentTitle()}`, `Equations and normal writing: ${equations || '(none)'}`, annotations].filter(Boolean).join('. ');
        }

        function setUtilityTab(name) {
          document.querySelectorAll('[data-utility-tab]').forEach(tab=>tab.setAttribute('aria-selected',String(tab.dataset.utilityTab===name)));
          document.querySelectorAll('[data-utility-panel]').forEach(panel=>{panel.hidden=panel.dataset.utilityPanel!==name;});
          document.body.classList.add('utilities-open');syncUtilitiesButton();
        }

        let settingsHistory = ['general'];
        let settingsHistoryIndex = 0;
        function syncSettingsHistoryButtons() {
          const back = document.querySelector('#settings-back');
          const forward = document.querySelector('#settings-forward');
          if (back) back.disabled = settingsHistoryIndex <= 0;
          if (forward) forward.disabled = settingsHistoryIndex >= settingsHistory.length - 1;
        }
        function setSettingsTab(name, { record = true } = {}) {
          document.querySelectorAll('[data-settings-tab]').forEach(tab=>tab.setAttribute('aria-selected',String(tab.dataset.settingsTab===name)));
          document.querySelectorAll('[data-settings-page]').forEach(panel=>{panel.hidden=panel.dataset.settingsPage!==name;});
          const headings={general:'General & Math',autosolve:'Auto Solve',customization:'Appearance',folders:'Folders & Notes',extras:'Extras',advanced:'Advanced',about:'About',legal:'Legal'};
          const label=headings[name]||'General & Math';
          const sectionTitle=document.querySelector('#settings-section-title');
          if(sectionTitle)sectionTitle.textContent=label;
          const title=document.querySelector('#settings-title');
          if(title)title.textContent=label;
          if(record&&settingsHistory[settingsHistoryIndex]!==name){
            settingsHistory=settingsHistory.slice(0,settingsHistoryIndex+1);
            settingsHistory.push(name);
            settingsHistoryIndex=settingsHistory.length-1;
          }
          syncSettingsHistoryButtons();
          if(name==='folders')renderSettingsCollections();
        }
        function navigateSettingsHistory(direction) {
          const next=settingsHistoryIndex+direction;
          if(next<0||next>=settingsHistory.length)return;
          settingsHistoryIndex=next;
          setSettingsTab(settingsHistory[settingsHistoryIndex],{record:false});
        }

        function renderSettingsCollections() {
          settingsFolderList.replaceChildren();settingsNoteList.replaceChildren();
          const addEmpty=(container,message)=>{const empty=document.createElement('p');empty.className='widget-note';empty.textContent=message;container.append(empty);};
          const activeFolders=folders.filter(folder=>!folder.deletedAt),activeNotes=notes.filter(note=>!noteIsTrashed(note));
          if(!activeFolders.length)addEmpty(settingsFolderList,'No folders yet. Create one from the left sidebar.');
          for(const folder of [...activeFolders].sort(sortByName)){
            const row=document.createElement('div');row.className='settings-collection-row settings-folder-row';
            const name=document.createElement('input');name.type='text';name.value=folder.name;name.maxLength=80;name.setAttribute('aria-label','Folder name');
            name.addEventListener('change',()=>{const value=name.value.trim();if(value){folder.name=value;writeFolders();renderTree();}else name.value=folder.name;});
            const remove=document.createElement('button');remove.type='button';remove.className='ui-button danger-button';remove.textContent='Delete';remove.setAttribute('aria-label','Delete folder '+folder.name);
            remove.textContent=permanentlyDeleteEnabled()?'Delete permanently':'Move to Trash';
            remove.addEventListener('click',()=>{if(!window.confirm(`Move “${folder.name}” and its contents to Trash?`))return;setTrashStatus('folder',folder);});
            row.append(name,remove);settingsFolderList.append(row);
          }
          if(!activeNotes.length)addEmpty(settingsNoteList,'No saved notes yet.');
          for(const note of [...activeNotes].sort(sortByCreated)){
            const row=document.createElement('div');row.className='settings-collection-row';
            const name=document.createElement('input');name.type='text';name.value=note.title||'Untitled note';name.maxLength=100;name.setAttribute('aria-label','Note title');
            name.addEventListener('change',()=>{const value=name.value.trim()||'Untitled note';note.title=value;if(note.id===currentId)titleInput.value=value;writeNotes();renderTree();saveDraft();});
            const open=document.createElement('button');open.type='button';open.className='ui-button';open.textContent='Open';open.addEventListener('click',()=>{openNote(note);settingsDialog.close();});
            const remove=document.createElement('button');remove.type='button';remove.className='ui-button danger-button';remove.textContent=permanentlyDeleteEnabled()?'Delete permanently':'Move to Trash';remove.addEventListener('click',()=>{if(!window.confirm(`Move “${note.title||'Untitled note'}” to Trash?`))return;trashNote(note);});
            row.append(name,open,remove);settingsNoteList.append(row);
          }
        }

        function applyVisualSettings() {
          const theme=localStorage.getItem(themeKey)||'amoled',view=localStorage.getItem(viewModeKey)||'simple',primary=localStorage.getItem(primaryColorKey)||'blue';
          const colors={blue:['#2878ff','#1764e8'],red:['#e5484d','#c9323a'],green:['#17a673','#11845b'],white:['#f0f0f0','#d5d5d5']};
          const [accent,hover]=colors[primary]||colors.blue;
          document.documentElement.style.setProperty('--accent',accent);document.documentElement.style.setProperty('--accent-hover',hover);
          document.body.dataset.theme=theme;document.body.dataset.view=view;document.body.dataset.primary=primary;page.classList.remove('paper-lined');
          const storedMotion=localStorage.getItem(motionKey)==='subtle'?'subtle':'off';
          const motion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'off':storedMotion;
          document.body.dataset.motion=motion;
          const motionSelect=document.querySelector('#motion-mode');if(motionSelect)motionSelect.value=motion;
          document.querySelector('#theme-mode').value=theme;document.querySelector('#primary-color').value=primary;document.querySelector('#view-mode').value=view;
          document.querySelector('#permanent-delete').checked=permanentlyDeleteEnabled();
          document.querySelector('#no-homepage').checked=localStorage.getItem(noHomepageKey)==='true';
          renderAutoSolveSettings();
        }

        function showHome() {
          homeScreen.hidden=false;document.body.classList.remove('sidebar-collapsed','sidebar-compact','sidebar-open','utilities-open');document.body.classList.add('home-active');renderHomeDocuments();syncSidebarButton();syncUtilitiesButton();
          refreshNotesFromStorage();
        }

        function closeHome() {
          homeScreen.hidden=true;document.body.classList.remove('home-active');
          try{localStorage.setItem('math-notepad-home-seen-v1','true');}catch(_){}
        }

        function setupDialogCloseButtons() {
          for(const dialog of document.querySelectorAll('dialog')){
            dialog.addEventListener('click',event=>{if(event.target===dialog&&dialog.id!=='auto-draw-dialog')dialog.close();});
            dialog.addEventListener('close',()=>{
              if(document.body.classList.contains('home-active'))return;
              if(document.querySelector('dialog[open]'))return;
              focusEditor();
            });
            if(dialog.id==='auto-draw-workspace-dialog')continue;
            const form=dialog.querySelector('form');if(!form||form.querySelector('.dialog-close,[data-dialog-close]'))continue;
            const close=document.createElement('button');close.type='button';close.className='ui-button danger-button dialog-close';close.textContent='×';close.setAttribute('aria-label','Close menu');
            close.addEventListener('click',()=>dialog.close());form.prepend(close);
          }
          document.addEventListener('pointerdown',event=>{
            for(const menu of document.querySelectorAll('details[open]'))if(!menu.contains(event.target))menu.open=false;
          });
          for(const button of document.querySelectorAll('button.ui-button')){
            if(button.classList.contains('tool-sidebar-button'))continue;
            const label=button.textContent.trim();
            if(/^(cancel|close|remove|discard|delete|clear)/i.test(label))button.classList.add('danger-button');
            else if(/^(continue|ok|apply|create|add|save|send|plot|ask|update|import|export|math|draw|graph)/i.test(label))button.classList.add('primary-button');
          }
        }

        function updateEditorLineRhythm() {
          const rows=mathliveAdapter.splitTopLevelRows(mathliveAdapter.unwrapDisplayLines(field.value||''));let lineHeight=52;
          for(const row of rows){const fractions=(row.match(/\\(?:dfrac|tfrac|frac)\b/g)||[]).length,hasTallRoot=/\\sqrt\b/.test(row),hasLargeOperator=/\\(?:sum|int|prod|bigcup|bigcap)\b/.test(row);
            if(fractions)lineHeight=Math.max(lineHeight,fractions>1?88:70);
            if(hasTallRoot)lineHeight=Math.max(lineHeight,70);
            if(hasLargeOperator)lineHeight=Math.max(lineHeight,82);
          }
          document.documentElement.style.setProperty('--editor-line-height',lineHeight+'px');
        }

        function geometryDefinition(shape, dimensions) {
          const numberAt = (index, fallback = 5) => {
            const value = Number.parseFloat(String(dimensions?.[index] ?? '').replace(',', '.'));
            return Number.isFinite(value) && value > 0 ? value : fallback;
          };
          if (shape === 'segment') {
            const length = numberAt(0);
            return { points: [{ x: 0, y: 0 }, { x: length, y: 0 }], edgeLabels: [dimensions?.[0] || String(length)], vertices: [0, 1] };
          }
          if (shape === 'triangle') {
            const supplied = dimensions?.map(value => Number.parseFloat(String(value ?? '').replace(',', '.'))) || [];
            const unit = supplied.find(value => Number.isFinite(value) && value > 0) || 5;
            const a = Number.isFinite(supplied[0]) && supplied[0] > 0 ? supplied[0] : unit;
            const b = Number.isFinite(supplied[1]) && supplied[1] > 0 ? supplied[1] : unit;
            const c = Number.isFinite(supplied[2]) && supplied[2] > 0 ? supplied[2] : unit;
            if (a + b <= c || a + c <= b || b + c <= a) return null;
            const x = (a * a + c * c - b * b) / (2 * a);
            const y = Math.sqrt(Math.max(0, c * c - x * x));
            return { points: [{ x: 0, y: 0 }, { x: a, y: 0 }, { x, y }], edgeLabels: [dimensions?.[0] || String(a), dimensions?.[1] || String(b), dimensions?.[2] || String(c)], vertices: [0, 1, 2] };
          }
          if (shape === 'rectangle') {
            const enteredW = Number.parseFloat(String(dimensions?.[0] ?? '').replace(',', '.'));
            const enteredH = Number.parseFloat(String(dimensions?.[1] ?? '').replace(',', '.'));
            const w = Number.isFinite(enteredW) && enteredW > 0 ? enteredW : (Number.isFinite(enteredH) && enteredH > 0 ? enteredH * 8 / 5 : 8);
            const h = Number.isFinite(enteredH) && enteredH > 0 ? enteredH : (Number.isFinite(enteredW) && enteredW > 0 ? enteredW * 5 / 8 : 5);
            return { points: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], edgeLabels: [dimensions?.[0] || String(w), dimensions?.[1] || String(h), dimensions?.[0] || String(w), dimensions?.[1] || String(h)], vertices: [0, 1, 2, 3] };
          }
          if (shape === 'square') {
            const side = numberAt(0);
            return { points: [{ x: 0, y: 0 }, { x: side, y: 0 }, { x: side, y: side }, { x: 0, y: side }], edgeLabels: Array(4).fill(dimensions?.[0] || String(side)), vertices: [0, 1, 2, 3] };
          }
          if (shape === 'circle') return { circle: true, radius: numberAt(0), radiusLabel: dimensions?.[0] || '5' };
          return null;
        }

        function removeWidget(id) {
          widgets = widgets.filter(widget => widget.id !== id);
          renderWidgets();
          saveDraft();
          syncQuestionButton();
        }

        function recordWidgetUndo(widget) {
          if(!widget?.id)return;
          const history=widgetHistory.get(widget.id)||{undo:[],redo:[]};
          history.undo.push(JSON.parse(JSON.stringify(widget)));history.redo=[];
          if(history.undo.length>60)history.undo.shift();widgetHistory.set(widget.id,history);
        }
        function stepWidgetHistory(widgetId,direction) {
          const index=widgets.findIndex(item=>item.id===widgetId),history=widgetHistory.get(widgetId);if(index<0||!history)return;
          const from=direction==='undo'?history.undo:history.redo,to=direction==='undo'?history.redo:history.undo,snapshot=from.pop();if(!snapshot)return;
          to.push(JSON.parse(JSON.stringify(widgets[index])));widgets[index]=snapshot;widgetHistory.set(widgetId,history);renderWidgets();saveDraft();
        }
        function sizeCanvasForSpecs(model,specs) {
          const candidates=[];
          for(const [key,value] of Object.entries(specs||{})){
            if(['showHeight','sides','angleA','angleB','angleC'].includes(key))continue;
            const dimension=parseDimension(value,key==='area'?'area':'length');if(dimension)candidates.push(key==='area'?Math.sqrt(dimension.value):dimension.value);
          }
          const requested=Math.max(0,...candidates)*2.1;
          const size=Object.entries(CANVAS_CAPACITIES).find(([,capacity])=>capacity>=Math.max(100,requested))?.[0]||'extra-large';
          const nextCapacity=CANVAS_CAPACITIES[size];if(nextCapacity<=canvasCapacity(model))return;
          const newUnit=(DRAW_H-80)/nextCapacity;scaleDrawingModel(model,newUnit/unitPixelSize(model));model.canvasSize=size;model.unitPx=newUnit;
          setModelView(model,model.view?.zoom||1,DRAW_W/2,DRAW_H/2);
        }
        function fitModelToObjects(model) {
          const points=[];
          for(const object of model.objects||[]){const w=Math.max(8,object.w||16),h=Math.max(8,object.h||16);for(const point of [{x:-w/2,y:-h/2},{x:w/2,y:-h/2},{x:w/2,y:h/2},{x:-w/2,y:h/2}])points.push(worldPoint(object,point));}
          if(!points.length)return;
          const xs=points.map(point=>point.x),ys=points.map(point=>point.y),left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys),width=Math.max(1,right-left),height=Math.max(1,bottom-top);
          const fit=Math.min(DRAW_W*.86/width,(DRAW_W/drawingViewportAspect(drawingCanvas))*.86/height),zoom=Math.max(.1,Math.min(model.view?.zoom||1,fit));
          setModelView(model,zoom,(left+right)/2,(top+bottom)/2);
        }
        function restoreDrawingDefaults(widget) {
          const previousDraft=drawingDraft,previousCount=autoPolygonCount.value,candidate=JSON.parse(JSON.stringify(widget));
          try{
            drawingDraft=candidate;
            candidate.objects=(candidate.objects||[]).map(object=>{
              const specs=object.defaultAutoSpecs;if(!object.autoShape||!specs)return object;
              autoPolygonCount.value=specs.sides||'5';const restored=buildAutoShape(object.autoShape,specs);
              restored.id=object.id;restored.cx=object.cx;restored.cy=object.cy;restored.rotation=object.rotation||0;restored.vertexLabels=object.vertexLabels||restored.vertexLabels;restored.customLabels=object.customLabels||{};restored.defaultAutoSpecs=specs;restored.autoAngleUnit=object.autoAngleUnit||'degrees';return restored;
            });
            if(!(widget.objects||[]).some(object=>object.autoShape)&&widget.initialObjects)candidate.objects=JSON.parse(JSON.stringify(widget.initialObjects));
            if(!(widget.objects||[]).some(object=>object.autoShape)&&widget.initialErasures)candidate.erasures=JSON.parse(JSON.stringify(widget.initialErasures));
            recordWidgetUndo(widget);Object.assign(widget,{objects:candidate.objects,erasures:candidate.erasures,canvasSize:candidate.canvasSize,unitPx:candidate.unitPx,view:candidate.view});delete widget.factOverrides;widget.customFacts=[];saveDraft();renderWidgets();
          }catch(_){/* Keep the current valid diagram if a legacy default cannot be rebuilt. */}
          finally{drawingDraft=previousDraft;autoPolygonCount.value=previousCount;}
        }
        function widgetPlacementButton(widget) {
          const button=document.createElement('button');button.type='button';button.className='ui-button widget-placement-button';
          button.textContent=widget.inSidebar?'Move to note':'Move to tools';
          button.addEventListener('click',()=>{widget.inSidebar=!widget.inSidebar;renderWidgets();saveDraft();if(widget.inSidebar){setUtilityTab(widget.type==='graph'?'graphs':'drawings');if(widget.type==='question')setUtilityTab('drawings');}});
          return button;
        }

        const SVG_NS = 'http://www.w3.org/2000/svg';
        const GEOMETRY_ENGINE = globalThis.MathNotepadGeometryEngine || null;
        const DRAW_GEOMETRY = GEOMETRY_ENGINE || globalThis.MathNotepadDrawingGeometry;
        const LINE_ROTATION_SNAP_DEGREES = [...Array.from({length:36},(_,index)=>index*5),7.5,22.5,67.5,112.5,157.5];
        let angleSnapLabel = '';
        const SNAP_STATE = { endpoints:true,midpoints:true,centers:true,edges:true,intersections:true,grid:false,angles:true,parallel:true,perpendicular:true,alignments:true,tangents:true };
        let drawingSnapGeometryCache=null;
        const DRAW_W = 1000, DRAW_H = 600, GRID_UNIT = 25;
        const CANVAS_CAPACITIES = { small: 100, medium: 500, large: 1000, 'extra-large': 10000 };
        const AUTO_DRAW_HELP = {
          circle: 'Enter any one of radius, circumference, or area. Numeric values draw to scale; a variable makes a labeled schematic.',
          rectangle: 'Use side A and side B, area plus one side, or perimeter plus one side. Opposite sides are equal.',
          square: 'Enter a side, perimeter, or area. All four sides are equal.',
          parallelogram: 'Use a base, adjacent side, and angle; base + height also needs a side or angle to determine the slant. Base and height alone cannot fix the shape.',
          rhombus: 'Enter a side plus height, area, or angle; height + area and perimeter + area also work. Sides stay equal.',
          triangle: 'Use three sides, two angles and one side, or base and height. Base + height makes an illustrative schematic because the slant and side lengths are still unknown.',
          isosceles: 'Use base and height, base and equal side, area and base, or perimeter and base.',
          'right-triangle': 'Use base and height, hypotenuse and one leg, area and one leg, or a leg plus an acute angle.',
          'obtuse-triangle': 'Use base and height, three sides that make an obtuse triangle, or two base angles and a side. With base and height, the apex is placed so one angle is obtuse.',
          equilateral: 'Enter any one of side, perimeter, area, or height. All sides and angles are derived.',
          'regular-polygon': 'Enter a side, perimeter, area, apothem, or circumradius. Choose 5–10 sides.'
        };
        const AUTO_DRAW_FIELDS = {
          circle:['radius','circumference','area'],
          rectangle:['sideA','sideB','area','perimeter'],
          square:['sideA','area','perimeter'],
          parallelogram:['sideB','base','height','angleA','area','perimeter'],
          rhombus:['sideA','height','angleA','area','perimeter'],
          triangle:['sideB','sideC','base','height','area','perimeter','angleA','angleB','angleC'],
          isosceles:['sideA','base','height','area','perimeter','angleA'],
          'right-triangle':['base','height','hypotenuse','area','perimeter','angleA'],
          'obtuse-triangle':['sideB','sideC','base','height','area','perimeter','angleA','angleB','angleC'],
          equilateral:['sideA','height','area','perimeter'],
          'regular-polygon':['sideA','radius','apothem','area','perimeter']
        };
        function canvasCapacity(model) { return CANVAS_CAPACITIES[model?.canvasSize] || CANVAS_CAPACITIES.small; }
        function unitPixelSize(model) { return Number.isFinite(model?.unitPx) && model.unitPx > 0 ? model.unitPx : GRID_UNIT; }
        function screenCoordinateSize(svg, pixels) {
          const view=svg?.viewBox?.baseVal,rect=svg?.getBoundingClientRect?.();
          return pixels*(view?.width||DRAW_W)/(rect?.width||DRAW_W);
        }
        function drawingViewportAspect(svg=drawingCanvas) {
          const rect=svg?.getBoundingClientRect?.(),aspect=rect?.width>0&&rect?.height>0?rect.width/rect.height:DRAW_W/DRAW_H;
          return Number.isFinite(aspect)&&aspect>0?aspect:DRAW_W/DRAW_H;
        }
        function viewForModel(model,svg=drawingCanvas) {
          const zoom=Math.max(.1,Math.min(100,Number(model?.view?.zoom)||1)),width=DRAW_W/zoom,height=width/drawingViewportAspect(svg);
          const centerX=Number.isFinite(Number(model?.view?.cx))?Number(model.view.cx):DRAW_W/2,centerY=Number.isFinite(Number(model?.view?.cy))?Number(model.view.cy):DRAW_H/2;
          const x=centerX-width/2,y=centerY-height/2;
          return {x,y,width,height,cx:centerX,cy:centerY,zoom};
        }
        function setModelView(model, zoom=model?.view?.zoom||1, cx=model?.view?.cx||DRAW_W/2, cy=model?.view?.cy||DRAW_H/2, svg=drawingCanvas) {
          const z=Math.max(.1,Math.min(100,Number(zoom)||1)),centerX=Number(cx),centerY=Number(cy);
          model.view={zoom:z,cx:Number.isFinite(centerX)?centerX:DRAW_W/2,cy:Number.isFinite(centerY)?centerY:DRAW_H/2};
        }
        function scaleDrawingModel(model, factor) {
          const scalePoint=p=>({x:DRAW_W/2+(p.x-DRAW_W/2)*factor,y:DRAW_H/2+(p.y-DRAW_H/2)*factor});
          for(const object of model.objects||[]){object.cx=DRAW_W/2+(object.cx-DRAW_W/2)*factor;object.cy=DRAW_H/2+(object.cy-DRAW_H/2)*factor;object.w*=factor;object.h*=factor;if(object.customPoints)object.customPoints=object.customPoints.map(p=>({x:p.x*factor,y:p.y*factor}));if(object.points)object.points=object.points.map(scalePoint);}
          for(const erasure of model.erasures||[]){erasure.points=(erasure.points||[]).map(scalePoint);erasure.width=(erasure.width||26)*factor;}
        }
        function updateCanvasControls() {
          if(!drawingDraft)return;
          canvasSizeSelect.value=drawingDraft.canvasSize||'small';canvasZoomInput.value=String(Math.round((drawingDraft.view?.zoom||1)*100));canvasZoomValue.value=canvasZoomValue.textContent=canvasZoomInput.value+'%';
        }
        function svgElement(tag, attrs = {}) {
          const node = document.createElementNS(SVG_NS, tag);
          Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
          return node;
        }
        function worldPoint(object, point) {
          if (GEOMETRY_ENGINE) return GEOMETRY_ENGINE.worldPoint(object, point);
          const angle = (object.rotation || 0) * Math.PI / 180;
          return { x: object.cx + point.x * Math.cos(angle) - point.y * Math.sin(angle), y: object.cy + point.x * Math.sin(angle) + point.y * Math.cos(angle) };
        }
        function localPoint(object, point) {
          if (GEOMETRY_ENGINE) return GEOMETRY_ENGINE.localPoint(object, point);
          const angle = -(object.rotation || 0) * Math.PI / 180, dx = point.x - object.cx, dy = point.y - object.cy;
          return { x: dx * Math.cos(angle) - dy * Math.sin(angle), y: dx * Math.sin(angle) + dy * Math.cos(angle) };
        }
        function objectVertices(object) {
          if (GEOMETRY_ENGINE) return GEOMETRY_ENGINE.verticesForObject(object);
          const w = Math.max(1, object.w || 1), h = Math.max(1, object.h || 1);
          if (object.kind === 'circle' || object.kind === 'cylinder') return [];
          if (object.kind === 'line') return [{ x: -w / 2, y: 0 }, { x: w / 2, y: 0 }];
          if (object.kind === 'square' || object.kind === 'rectangle') return [{ x: -w/2, y: -h/2 }, { x:w/2,y:-h/2 }, {x:w/2,y:h/2}, {x:-w/2,y:h/2}];
          if (object.kind === 'triangle'||object.kind === 'isosceles') return [{x:0,y:-h/2},{x:w/2,y:h/2},{x:-w/2,y:h/2}];
          if (object.kind === 'equilateral') return [{x:0,y:-h/2},{x:w/2,y:h/2},{x:-w/2,y:h/2}];
          if (object.kind === 'right-triangle') return [{x:-w/2,y:-h/2},{x:-w/2,y:h/2},{x:w/2,y:h/2}];
          if (object.kind === 'rhombus') return [{x:-w/2,y:-h/2},{x:w/6,y:-h/2},{x:w/2,y:h/2},{x:-w/6,y:h/2}];
          if (object.kind === 'parallelogram') return [{x:-w*.3,y:-h/2},{x:w/2,y:-h/2},{x:w*.3,y:h/2},{x:-w/2,y:h/2}];
          if (object.kind === 'cylinder') return [{x:-w/2,y:-h/2},{x:w/2,y:-h/2},{x:w/2,y:h/2},{x:-w/2,y:h/2}];
          if (object.kind === 'custom') return object.customPoints || [];
          return [];
        }
        function objectName(index) {
          let n = index, label = '';
          do { label = String.fromCharCode(65 + n % 26) + label; n = Math.floor(n / 26) - 1; } while (n >= 0);
          return label;
        }
        function nextVertexIndex() {
          return widgets.filter(item => item.type === 'drawing').reduce((sum, item) => sum + (item.objects || []).reduce((n, object) => n + objectVertices(object).length, 0), 0)
            + (drawingDraft?.objects || []).reduce((n, object) => n + objectVertices(object).length, 0);
        }
        function newShape(kind, cx, cy, w, h) {
          const ratio = kind === 'equilateral' ? Math.sqrt(3) / 2 : 1;
          if (kind === 'square' || kind === 'circle') h = w = Math.max(10, Math.min(w, h));
          if (kind === 'equilateral') { w = Math.max(w, h / ratio); h = w * ratio; }
          if (kind === 'rhombus') h = w / Math.sqrt(3);
          const object = { id: makeId(), kind, cx, cy, w: Math.max(10,w), h: Math.max(10,h), rotation: 0, edgeValues: [], angleValues: {}, customLabels: {}, autoLabels: true };
          const vertexCount = objectVertices(object).length;
          const start = nextVertexIndex();
          object.vertexLabels = Array.from({length: vertexCount}, (_, i) => objectName(start + i));
          return object;
        }
        function migrateDrawing(widget) {
          if (Array.isArray(widget.objects)) {
            widget.erasures ||= []; widget.canvasSize ||= 'small';widget.snapSettings||={};
            widget.selectedColor ||= '#f4f4f5';widget.colorTarget||='stroke';
            widget.dynamicDimensions ??= false;
            widget.angleAnnotations ||= [];
            for (const object of widget.objects) {
              object.strokeColor ||= '#f4f4f5';
              object.fillColor ??= null;
              object.customLabels ||= {};
              object.edgeValues ||= [];
              object.angleValues ||= {};
            }
            if(!widget.unitPx){scaleDrawingModel(widget,((DRAW_H-80)/CANVAS_CAPACITIES[widget.canvasSize])/GRID_UNIT);widget.unitPx=(DRAW_H-80)/CANVAS_CAPACITIES[widget.canvasSize];}
            setModelView(widget); return widget;
          }
          widget.objects = []; widget.erasures = [];widget.snapSettings||={};
          widget.angleAnnotations ||= [];widget.canvasSize ||= 'small'; widget.unitPx ||= (DRAW_H-80)/CANVAS_CAPACITIES[widget.canvasSize];
          widget.dynamicDimensions ??= false; widget.selectedColor ||= '#f4f4f5';widget.colorTarget||='stroke'; setModelView(widget);
          if (widget.mode === 'freehand') {
            for (const stroke of widget.strokes || []) if (stroke.points?.length) widget.objects.push({ id: makeId(), kind: 'ink', cx:0, cy:0, w:DRAW_W, h:DRAW_H, rotation:0, points: stroke.points, width: stroke.width || 4 });
            for (const label of widget.labels || []) widget.objects.push({ id: makeId(), kind: 'text', cx: label.x, cy: label.y, text: label.text, w: 120, h: 26, rotation: 0 });
          } else {
            const legacy = geometryDefinition(widget.shape, widget.dimensions);
            if (legacy?.circle) { const circle=newShape('circle',DRAW_W/2,DRAW_H/2,220,220);circle.edgeValues=[legacy.radiusLabel];widget.objects.push(circle); }
            else if (legacy?.points?.length) {
              const xs = legacy.points.map(p => p.x), ys = legacy.points.map(p => p.y), minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
              const factor=unitPixelSize(widget),w = Math.max(10, (maxX-minX)*factor), h = Math.max(10, (maxY-minY)*factor);
              const obj = newShape('custom', DRAW_W/2, DRAW_H/2, w, h);
              obj.customPoints = legacy.points.map(p => ({x:(p.x-(minX+maxX)/2)*factor,y:(p.y-(minY+maxY)/2)*factor}));
              obj.edgeValues = legacy.edgeLabels || [];
              obj.vertexLabels=Array.from({length:obj.customPoints.length},(_,i)=>objectName(i));
              widget.objects.push(obj);
            }
          }
          return widget;
        }
        function drawingModel(widget) {
          return migrateDrawing(widget);
        }
        function copyDrawingState() { return JSON.parse(JSON.stringify({objects:drawingDraft.objects,erasures:drawingDraft.erasures,angleAnnotations:drawingDraft.angleAnnotations,autoLabel:drawingDraft.autoLabel,canvasSize:drawingDraft.canvasSize,unitPx:drawingDraft.unitPx,view:drawingDraft.view,dynamicDimensions:drawingDraft.dynamicDimensions,selectedColor:drawingDraft.selectedColor,colorTarget:drawingDraft.colorTarget,snapSettings:drawingDraft.snapSettings,armedLineLength:drawingDraft.armedLineLength})); }
        function pushDrawingUndo() {
          drawingUndo.push(copyDrawingState());
          drawingRedo=[];
          if (drawingUndo.length > 80) drawingUndo.shift();
        }
        function drawingPoint(event) {
          const p = drawingCanvas.createSVGPoint(); p.x = event.clientX; p.y = event.clientY;
          const transformed = p.matrixTransform(drawingCanvas.getScreenCTM().inverse());
          return {x: transformed.x, y: transformed.y};
        }
        function drawingSnapGeometry(){
          if(drawingSnapGeometryCache)return drawingSnapGeometryCache;
          const segments=[],circles=drawingDraft.objects.filter(object=>object.kind==='circle');
          for(const object of drawingDraft.objects){if(['circle','ink','text'].includes(object.kind))continue;let points=objectVerticesWorld(object);if(object.kind==='cylinder')points=[worldPoint(object,{x:-object.w/2,y:-object.h/2}),worldPoint(object,{x:object.w/2,y:-object.h/2}),worldPoint(object,{x:object.w/2,y:object.h/2}),worldPoint(object,{x:-object.w/2,y:object.h/2})];const count=points.length>2?points.length:points.length-1;for(let i=0;i<count;i++)segments.push({a:points[i],b:points[(i+1)%points.length],object});}
          const intersections=[];
          if(SNAP_STATE.intersections){
            for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){if(segments[i].object.id===segments[j].object.id)continue;const crossing=DRAW_GEOMETRY.segmentIntersection(segments[i].a,segments[i].b,segments[j].a,segments[j].b);if(crossing)intersections.push({point:crossing,objectIds:[segments[i].object.id,segments[j].object.id]});}
            for(const segment of segments)for(const circle of circles){const dx=segment.b.x-segment.a.x,dy=segment.b.y-segment.a.y,fx=segment.a.x-circle.cx,fy=segment.a.y-circle.cy,r=circle.w/2,A=dx*dx+dy*dy,B=2*(fx*dx+fy*dy),C=fx*fx+fy*fy-r*r,disc=B*B-4*A*C;if(A&&disc>=0)for(const t of [(-B-Math.sqrt(disc))/(2*A),(-B+Math.sqrt(disc))/(2*A)])if(t>=0&&t<=1)intersections.push({point:{x:segment.a.x+t*dx,y:segment.a.y+t*dy},objectIds:[segment.object.id,circle.id]});}
            for(let i=0;i<circles.length;i++)for(let j=i+1;j<circles.length;j++){const a=circles[i],b=circles[j],dx=b.cx-a.cx,dy=b.cy-a.cy,d=Math.hypot(dx,dy),r0=a.w/2,r1=b.w/2;if(!d||d>r0+r1||d<Math.abs(r0-r1))continue;const along=(r0*r0-r1*r1+d*d)/(2*d),height=Math.sqrt(Math.max(0,r0*r0-along*along)),mx=a.cx+dx*along/d,my=a.cy+dy*along/d,ox=-dy*height/d,oy=dx*height/d;intersections.push({point:{x:mx+ox,y:my+oy},objectIds:[a.id,b.id]},{point:{x:mx-ox,y:my-oy},objectIds:[a.id,b.id]});}
          }
          drawingSnapGeometryCache={segments,circles,intersections};return drawingSnapGeometryCache;
        }
        function drawingSegments(exceptId){return drawingSnapGeometry().segments.filter(segment=>segment.object.id!==exceptId);}
        function snapPoint(point,exceptId,radius=18){
          radius=screenCoordinateSize(drawingCanvas,radius);let best=point,bestDistance=radius,bestType='';
          const consider=(candidate,type)=>{const distance=Math.hypot(candidate.x-point.x,candidate.y-point.y);if(distance<bestDistance){best=candidate;bestDistance=distance;bestType=type;}};
          if(SNAP_STATE.grid){const step=unitPixelSize(drawingDraft),gridPoint={x:Math.round(point.x/step)*step,y:Math.round(point.y/step)*step};consider(gridPoint,'grid');}
          for(const object of drawingDraft.objects){if(object.id===exceptId||['ink','text'].includes(object.kind))continue;
            const vertices=objectVerticesWorld(object);if(SNAP_STATE.endpoints)vertices.forEach(vertex=>consider(vertex,'endpoint'));
            if(SNAP_STATE.centers)consider({x:object.cx,y:object.cy},'center');
            let points=vertices;if(object.kind==='cylinder')points=[worldPoint(object,{x:-object.w/2,y:-object.h/2}),worldPoint(object,{x:object.w/2,y:-object.h/2}),worldPoint(object,{x:object.w/2,y:object.h/2}),worldPoint(object,{x:-object.w/2,y:object.h/2})];
            if(object.kind==='circle'||object.kind==='ellipse'){
              const dx=point.x-object.cx,dy=point.y-object.cy,length=Math.hypot(dx,dy)||1,radial=object.kind==='ellipse'&&GEOMETRY_ENGINE?GEOMETRY_ENGINE.ellipseBoundaryPoint(object,point):{x:object.cx+dx/length*object.w/2,y:object.cy+dy/length*object.h/2};
              if(SNAP_STATE.edges)consider(radial,'edge');
              if(SNAP_STATE.midpoints)for(const [sx,sy] of [[1,0],[-1,0],[0,1],[0,-1]])consider({x:object.cx+sx*object.w/2,y:object.cy+sy*object.w/2},'midpoint');
              continue;
            }
            const count=points.length>2?points.length:points.length-1;
            for(let i=0;i<count;i++){const a=points[i],b=points[(i+1)%points.length];if(SNAP_STATE.midpoints)consider({x:(a.x+b.x)/2,y:(a.y+b.y)/2},'midpoint');if(SNAP_STATE.edges){const q=DRAW_GEOMETRY.nearestPointOnSegment(point,a,b);consider(q,'edge');}}
          }
          if(SNAP_STATE.alignments){
            // Offer one-axis alignments as separate candidates. Combining the
            // nearest X from one object with the nearest Y from another made a
            // point snap to two unrelated surrounding lines at once.
            for(const object of drawingDraft.objects){
              if(object.id===exceptId||['ink','text'].includes(object.kind))continue;
              const points=objectVerticesWorld(object),xs=[object.cx,...points.map(p=>p.x)],ys=[object.cy,...points.map(p=>p.y)];
              for(const x of xs)if(Math.abs(x-point.x)<radius)consider({x,y:point.y},'alignment-x');
              for(const y of ys)if(Math.abs(y-point.y)<radius)consider({x:point.x,y},'alignment-y');
            }
          }
          if(SNAP_STATE.intersections)for(const candidate of drawingSnapGeometry().intersections)if(!candidate.objectIds.includes(exceptId))consider(candidate.point,'intersection');
          snapIndicator=bestDistance<radius?{point:best,distance:bestDistance,type:bestType}:null;return best;
        }
        function snapLinePoint(point,exceptId,radius=18){
          // Line creation/endpoint editing gets one target: the closest point
          // on one existing line. Do not independently snap the other end to
          // nearby shapes, intersections, or a second line.
          radius=screenCoordinateSize(drawingCanvas,radius);
          let best=point,bestDistance=radius,bestObjectId=null,bestType='';
          const consider=(candidate,object,type)=>{const distance=Math.hypot(candidate.x-point.x,candidate.y-point.y);if(distance<bestDistance){best=candidate;bestDistance=distance;bestObjectId=object.id;bestType=type;}};
          if(SNAP_STATE.endpoints||SNAP_STATE.edges){
            for(const object of drawingDraft.objects){
              if(object.id===exceptId||object.kind!=='line')continue;
              const [a,b]=objectVerticesWorld(object);
              if(SNAP_STATE.endpoints){consider(a,object,'line-endpoint');consider(b,object,'line-endpoint');}
              if(SNAP_STATE.edges)consider(DRAW_GEOMETRY.nearestPointOnSegment(point,a,b),object,'line-edge');
            }
          }
          snapIndicator=bestObjectId?{point:best,distance:bestDistance,type:bestType,objectId:bestObjectId}:null;
          return best;
        }
        function snapLineDirection(start,end,exceptId){
          const dx=end.x-start.x,dy=end.y-start.y,length=Math.hypot(dx,dy);if(length<1)return end;snapIndicator=null;let angle=Math.atan2(dy,dx),bestAngle=angle,bestDelta=Infinity,bestLabel='';
          const offer=(candidate,label,tolerance=4*Math.PI/180)=>{const delta=Math.atan2(Math.sin(angle-candidate),Math.cos(angle-candidate));if(Math.abs(delta)<Math.min(bestDelta,tolerance)){bestDelta=Math.abs(delta);bestAngle=angle-delta;bestLabel=label;}};
          if(SNAP_STATE.angles){const snapped=DRAW_GEOMETRY.snapAngle(angle,LINE_ROTATION_SNAP_DEGREES,3.5*Math.PI/180);if(snapped.snapped)offer(snapped.radians,`${niceNumber(((snapped.radians*180/Math.PI)%360+360)%360)}°`,3.5*Math.PI/180);}
          const segments=drawingSegments(exceptId),midpoint={x:(start.x+end.x)/2,y:(start.y+end.y)/2},distanceToSegment=(point,segment)=>{const nearest=DRAW_GEOMETRY.nearestPointOnSegment(point,segment.a,segment.b);return Math.hypot(nearest.x-point.x,nearest.y-point.y);};
          let reference=null,referenceDistance=screenCoordinateSize(drawingCanvas,18);
          for(const segment of segments){
            const distance=Math.min(distanceToSegment(start,segment),distanceToSegment(midpoint,segment),distanceToSegment(end,segment));
            if(distance<referenceDistance){reference=segment;referenceDistance=distance;}
          }
          // Parallel/perpendicular snapping uses only the single closest
          // nearby segment. Other lines remain independent and are never
          // pulled into this gesture.
          if(reference){const base=Math.atan2(reference.b.y-reference.a.y,reference.b.x-reference.a.x);if(SNAP_STATE.parallel)offer(base,'Parallel');if(SNAP_STATE.perpendicular)offer(base+Math.PI/2,'Perpendicular');}
          if(SNAP_STATE.tangents)for(const object of drawingDraft.objects){if(object.id===exceptId||object.kind!=='circle')continue;const dx=start.x-object.cx,dy=start.y-object.cy,distance=Math.hypot(dx,dy),radius=object.w/2;if(distance<radius)continue;const radial=Math.atan2(dy,dx),offset=Math.acos(Math.max(-1,Math.min(1,radius/distance)));offer(radial+offset,'Tangent');offer(radial-offset,'Tangent');}
          if(bestDelta<Infinity){snapIndicator={point:{x:start.x+Math.cos(bestAngle)*length,y:start.y+Math.sin(bestAngle)*length},type:'angle',angleLabel:bestLabel};return DRAW_GEOMETRY.pointAt(start,length,bestAngle);}
          return end;
        }
        function createDrawingSvg(parent, object, selected, autoLabels = true, svg = drawingCanvas, isEditor = false) {
          const group = svgElement('g', {transform:'translate('+object.cx+' '+object.cy+') rotate('+(object.rotation||0)+')', 'data-object-id':object.id});
          const add = (node, closed = false) => { node.setAttribute('stroke',object.strokeColor||'#f4f4f5'); node.setAttribute('stroke-width','3'); node.setAttribute('fill',closed?(object.fillColor||'none'):'none'); node.setAttribute('vector-effect','non-scaling-stroke'); group.append(node); return node; };
          if (object.kind === 'line') {
            const a=objectVertices(object)[0], b=objectVertices(object)[1];
            add(svgElement('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y}));
            const hit=svgElement('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'transparent','stroke-width':22});
            hit.setAttribute('pointer-events','stroke'); hit.dataset.objectId=object.id; group.append(hit);
          } else if (object.kind === 'circle' || object.kind === 'ellipse') {
            add(svgElement('ellipse',{cx:0,cy:0,rx:object.w/2,ry:object.h/2}),true);
            const hit=svgElement('ellipse',{cx:0,cy:0,rx:object.w/2,ry:object.h/2,stroke:'transparent','stroke-width':22,'pointer-events':'stroke'});hit.dataset.objectId=object.id;group.append(hit);
            group.append(svgElement('circle',{cx:0,cy:0,r:screenCoordinateSize(svg,3),fill:'#fff','pointer-events':'none'}));
            if(object.showRadiusLine){group.append(svgElement('line',{x1:0,y1:0,x2:object.w/2,y2:0,stroke:'#777','stroke-width':1.5,'stroke-dasharray':'5 4','vector-effect':'non-scaling-stroke','pointer-events':'none'}));}
          }
          else if (object.kind === 'cylinder') {
            const rx=object.w/2, ry=Math.max(8,object.w*.13), top=-object.h/2, bottom=object.h/2;
            add(svgElement('path',{d:'M '+(-rx)+' '+top+' A '+rx+' '+ry+' 0 1 0 '+rx+' '+top+' A '+rx+' '+ry+' 0 1 0 '+(-rx)+' '+top+' M '+(-rx)+' '+top+' V '+bottom+' M '+rx+' '+top+' V '+bottom+' M '+(-rx)+' '+bottom+' A '+rx+' '+ry+' 0 0 0 '+rx+' '+bottom}));
          } else {
            const pts=objectVertices(object);
            const path=pts.map((p,i)=>(i?'L':'M')+' '+p.x+' '+p.y).join(' ') + (object.kind==='line'?'':' Z');
            add(svgElement('path',{d:path}),object.kind!=='line'&&object.kind!=='ink');
            if (object.kind !== 'custom') {
              const hit=svgElement('path',{d:path,stroke:'transparent','stroke-width':22,'pointer-events':'stroke'});
              hit.dataset.objectId=object.id; group.append(hit);
            }
          }
          if (object.kind === 'ink') {
            group.replaceChildren();
            const points=object.points||[];
            if (points.length) {
              const path=svgElement('path',{d:points.map((p,i)=>(i?'L':'M')+' '+p.x+' '+p.y).join(' '),fill:'none',stroke:object.strokeColor||object.color||'#f2f2f5','stroke-width':object.width||4,'stroke-linecap':'round','stroke-linejoin':'round','data-object-id':object.id});
              group.append(path);
            }
          }
          if (object.kind === 'text') {
            group.replaceChildren();
            const w=Math.max(48,object.w||150),h=Math.max(30,object.h||64),foreign=svgElement('foreignObject',{x:-w/2,y:-h/2,width:w,height:h,'data-object-id':object.id});
            if(isEditor){
              const box=document.createElementNS('http://www.w3.org/1999/xhtml','div');box.style.cssText='width:100%;height:100%;display:flex;flex-direction:column;border:1px solid '+(selected?'#4387ff':'#3b3b3b')+';border-radius:5px;background:#050505d9;color:#fff;overflow:hidden;';
              const head=document.createElementNS('http://www.w3.org/1999/xhtml','div');head.className='drawing-textbox-head';head.style.cssText='height:13px;flex:none;background:#222;cursor:move;';
              const input=document.createElementNS('http://www.w3.org/1999/xhtml','textarea');input.className='drawing-textarea';input.setAttribute('aria-label','Diagram text box');input.value=object.text||'';input.readOnly=!selected;input.style.fontSize=screenCoordinateSize(svg,14)+'px';input.style.flex='1';input.style.boxSizing='border-box';
              input.addEventListener('pointerdown',event=>{if(selected&&!(event.ctrlKey||event.metaKey)&&event.button!==2)event.stopPropagation();});
              input.addEventListener('input',()=>{object.text=input.value;});
              let textBeforeFocus='';let historyBeforeFocus=null;
              input.addEventListener('focus',()=>{textBeforeFocus=input.value;historyBeforeFocus=copyDrawingState();});
              input.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();input.blur();}else if((event.metaKey||event.ctrlKey)&&event.key==='Enter'){event.preventDefault();input.blur();}});
              input.addEventListener('blur',()=>{object.text=input.value;if(input.value!==textBeforeFocus&&historyBeforeFocus){drawingUndo.push(historyBeforeFocus);if(drawingUndo.length>80)drawingUndo.shift();drawingRedo=[];}saveDraft();});
              box.append(head,input);foreign.append(box);
            }else{
              const box=document.createElementNS('http://www.w3.org/1999/xhtml','div');box.textContent=object.text||'';box.style.cssText='width:100%;height:100%;box-sizing:border-box;padding:5px 7px;color:#fff;font:'+screenCoordinateSize(svg,14)+'px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;white-space:pre-wrap;overflow:hidden;overflow-wrap:anywhere;pointer-events:none;';
              foreign.setAttribute('pointer-events','none');box.style.background='transparent';
              foreign.append(box);
            }
            group.append(foreign);
          }
          if(object.heightSegment){const {start,end,label}=object.heightSegment;group.append(svgElement('line',{x1:start.x,y1:start.y,x2:end.x,y2:end.y,stroke:'#83b5ff','stroke-width':2,'stroke-dasharray':'7 5','vector-effect':'non-scaling-stroke','pointer-events':'none'}));const t=svgElement('text',{x:(start.x+end.x)/2+screenCoordinateSize(svg,5),y:(start.y+end.y)/2,fill:'#a9caff','font-size':screenCoordinateSize(svg,14),'pointer-events':'none'});t.textContent=label||'h';group.append(t);}
          object.edgeValues ||= [];
          const verts=objectVertices(object);
          for (let i=0;i<verts.length-1+(verts.length>2?1:0);i++) {
            const a=verts[i], b=verts[(i+1)%verts.length], dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)||1;
            let value=object.edgeValues[i];
            if (!value && object.autoKind && !object.schematic) value=displayEdgeLength(object,i);
            if (value) {
              const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
              const worldA=worldPoint(object,a),worldB=worldPoint(object,b),worldMid=worldPoint(object,mid);
              let angle=Math.atan2(worldB.y-worldA.y,worldB.x-worldA.x)*180/Math.PI;
              while(angle>90)angle-=180; while(angle< -90)angle+=180;
              if(Math.abs(angle)>75)angle=0;
              const localAngle=angle-(object.rotation||0),nx=-dy/length,ny=dx/length;
              const outward=(nx*(mid.x)+ny*(mid.y))<0?-1:1,offset=screenCoordinateSize(svg,14)*outward;
              const t=svgElement('text',{x:mid.x+nx*offset,y:mid.y+ny*offset,fill:'#ddd','font-size':screenCoordinateSize(svg,14),'text-anchor':'middle','dominant-baseline':'central','data-object-id':object.id,transform:'rotate('+localAngle+' '+(mid.x+nx*offset)+' '+(mid.y+ny*offset)+')'});
              t.textContent=value; group.append(t);
            }
          }
          if(object.kind==='circle'&&(object.edgeValues?.[0]||object.schematic)){const x=object.w*.25,y=-screenCoordinateSize(svg,18),t=svgElement('text',{x,y,fill:'#ddd','font-size':screenCoordinateSize(svg,14),'data-object-id':object.id,transform:'rotate('+(-(object.rotation||0))+' '+x+' '+y+')'});t.textContent=object.schematic?(object.circleAnnotation||'r = r'):'r = '+object.edgeValues[0];group.append(t);}
          if(object.kind==='cylinder'){
            if(object.edgeValues?.[0]){const t=svgElement('text',{x:0,y:-object.h/2-screenCoordinateSize(svg,8),fill:'#ddd','font-size':screenCoordinateSize(svg,14),'text-anchor':'middle','data-object-id':object.id});t.textContent='d = '+object.edgeValues[0];group.append(t);}
            if(object.edgeValues?.[1]){const t=svgElement('text',{x:object.w/2+screenCoordinateSize(svg,8),y:0,fill:'#ddd','font-size':screenCoordinateSize(svg,14),'data-object-id':object.id});t.textContent='h = '+object.edgeValues[1];group.append(t);}
          }
          if(object.areaValue){const label='Area = '+object.areaValue,fontSize=screenCoordinateSize(svg,14),x=0,y=object.kind==='circle'?object.h*.28:0,width=Math.max(screenCoordinateSize(svg,76),label.length*fontSize*.62+screenCoordinateSize(svg,12)),height=fontSize*1.65,rotation=-(object.rotation||0),plate=svgElement('rect',{x:x-width/2,y:y-height/2,width,height,rx:screenCoordinateSize(svg,4),fill:'#030303','fill-opacity':'.94','pointer-events':'none',transform:'rotate('+rotation+' '+x+' '+y+')'}),t=svgElement('text',{x,y,fill:'#fff','font-size':fontSize,'text-anchor':'middle','dominant-baseline':'central','data-object-id':object.id,'pointer-events':'none',transform:'rotate('+rotation+' '+x+' '+y+')'});t.textContent=label;group.append(plate,t);}
          if(object.label){const t=svgElement('text',{x:0,y:object.kind==='line'?-screenCoordinateSize(svg,12):-object.h/2-screenCoordinateSize(svg,12),fill:'#dceaff','font-size':screenCoordinateSize(svg,13),'text-anchor':'middle','dominant-baseline':'central','pointer-events':'none'});t.textContent=object.label;group.append(t);}
          Object.entries(object.angleValues||{}).forEach(([key,value])=>{if(anglePreviewDirty&&activeDrawTool==='angle'&&drawingTarget?.type==='polygon-angle'&&drawingTarget.objectId===object.id&&Number(key)===drawingTarget.index)return;drawAngleAnnotation(group,object,Number(key),value,svg);});
          parent.append(group);
          if (selected) drawSelectionHandles(parent,object);
        }
        function drawAngleAnnotation(group, object, index, label, svg=drawingCanvas) {
          const points=objectVertices(object); if(points.length<3) return;
          const prev=points[(index+points.length-1)%points.length], v=points[index], next=points[(index+1)%points.length];
          const a={x:prev.x-v.x,y:prev.y-v.y}, b={x:next.x-v.x,y:next.y-v.y};
          const actual=angleFromGeometry(object,index);drawAngleArc(group,v,a,b,Number.isFinite(actual)?niceNumber(actual)+'°':label,svg);
        }
        function drawSelectionHandles(parent, object) {
          const w=object.w||40,h=object.h||40,svg=drawingCanvas,grip=screenCoordinateSize(svg,6),turn=screenCoordinateSize(svg,28);
          const box=svgElement('rect',{x:-w/2,y:-h/2,width:w,height:h,class:'selection-box'});
          box.setAttribute('transform','translate('+object.cx+' '+object.cy+') rotate('+(object.rotation||0)+')'); parent.append(box);
          const dimensionsLocked=Boolean(object.proportioned||(object.autoShape&&!object.schematic));
          const points=object.kind==='line'?{e:[w/2,0],w:[-w/2,0]}:(dimensionsLocked?{}:{nw:[-w/2,-h/2],n:[0,-h/2],ne:[w/2,-h/2],e:[w/2,0],se:[w/2,h/2],s:[0,h/2],sw:[-w/2,h/2],w:[-w/2,0]});
          Object.entries(points).forEach(([key,p])=>{const q=worldPoint(object,{x:p[0],y:p[1]});const c=svgElement('circle',{cx:q.x,cy:q.y,r:grip,class:'resize-handle'});c.dataset.handle=key;c.dataset.objectId=object.id;parent.append(c);});
          const rot=worldPoint(object,{x:0,y:-h/2-turn}); parent.append(svgElement('line',{x1:worldPoint(object,{x:0,y:-h/2}).x,y1:worldPoint(object,{x:0,y:-h/2}).y,x2:rot.x,y2:rot.y,stroke:'#aaa','stroke-width':1.5}));
          const circle=svgElement('circle',{cx:rot.x,cy:rot.y,r:grip+1,class:'rotation-handle'});circle.dataset.handle='rotate';circle.dataset.objectId=object.id;parent.append(circle);
        }
        function createEraserMask(svg, model) {
          const bounds=svg.viewBox.baseVal,view={x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height},maskId='diagram-mask-'+makeId(),defs=svgElement('defs'), mask=svgElement('mask',{id:maskId,x:view.x,y:view.y,width:view.width,height:view.height,maskUnits:'userSpaceOnUse'});
          mask.append(svgElement('rect',{x:view.x,y:view.y,width:view.width,height:view.height,fill:'white'}));
          for(const stroke of model.erasures||[]) if(stroke.points?.length) mask.append(svgElement('path',{d:stroke.points.map((p,i)=>(i?'L':'M')+' '+p.x+' '+p.y).join(' '),fill:'none',stroke:'black','stroke-width':stroke.width||26,'stroke-linecap':'round','stroke-linejoin':'round'}));
          defs.append(mask);svg.append(defs);return 'url(#'+maskId+')';
        }
        function renderDiagram(svg, widget, isEditor = false) {
          const model=isEditor?drawingDraft:drawingModel(widget);
          const view=viewForModel(model,svg);
          if(isEditor){svg.style.inset='-75%';svg.style.width='250%';svg.style.height='250%';}
          const overscanX=isEditor?view.width*.75:0,overscanY=isEditor?view.height*.75:0,renderView={x:view.x-overscanX,y:view.y-overscanY,width:view.width+overscanX*2,height:view.height+overscanY*2};
          svg.setAttribute('viewBox',renderView.x+' '+renderView.y+' '+renderView.width+' '+renderView.height);
          svg.replaceChildren();
          const gridLeft=renderView.x,gridTop=renderView.y,gridRight=renderView.x+renderView.width,gridBottom=renderView.y+renderView.height;
          const bg=svgElement('rect',{x:gridLeft,y:gridTop,width:renderView.width,height:renderView.height,fill:'#030303','pointer-events':'all'});svg.append(bg);
          const px=unitPixelSize(model),zoom=view.zoom,desired=Math.max(px,screenCoordinateSize(svg,12)),power=Math.pow(10,Math.floor(Math.log10(desired/px))),minor=px*[1,2,5,10].find(n=>n*power>=desired/px)||px*power*10;
          const grid=svgElement('g',{stroke:'#111','stroke-width':screenCoordinateSize(svg,1)});
          const firstX=Math.floor(gridLeft/minor)*minor,firstY=Math.floor(gridTop/minor)*minor;
          for(let x=firstX;x<=gridRight;x+=minor)grid.append(svgElement('line',{x1:x,y1:gridTop,x2:x,y2:gridBottom}));
          for(let y=firstY;y<=gridBottom;y+=minor)grid.append(svgElement('line',{x1:gridLeft,y1:y,x2:gridRight,y2:y}));
          const majorGrid=svgElement('g',{stroke:'#242424','stroke-width':screenCoordinateSize(svg,1.2)}),major=minor*4;
          for(let x=Math.floor(gridLeft/major)*major;x<=gridRight;x+=major)majorGrid.append(svgElement('line',{x1:x,y1:gridTop,x2:x,y2:gridBottom}));
          for(let y=Math.floor(gridTop/major)*major;y<=gridBottom;y+=major)majorGrid.append(svgElement('line',{x1:gridLeft,y1:y,x2:gridRight,y2:y}));
          svg.append(grid,majorGrid);
          const mask=createEraserMask(svg,model), layer=svgElement('g',{mask:mask});svg.append(layer);
          for(const object of model.objects||[])createDrawingSvg(layer,object,isEditor&&(object.id===selectedObjectId||selectedObjectIds.has(object.id)),model.autoLabel!==false,svg,isEditor);
          if(isEditor&&['create','freehand'].includes(editorGesture?.type||'')&&editorGesture.object&&!model.objects.some(o=>o.id===editorGesture.object.id))createDrawingSvg(layer,editorGesture.object,false,model.autoLabel!==false,svg,true);
          drawCanonicalLabels(svg,model);
          for(const annotation of model.angleAnnotations||[]){if(anglePreviewDirty&&activeDrawTool==='angle'&&drawingTarget?.type==='line-angle'&&annotation.first?.objectId===drawingTarget.first?.objectId&&annotation.second?.objectId===drawingTarget.second?.objectId)continue;drawLineAngleAnnotation(svg,model,annotation);}
          if(isEditor&&activeDrawTool==='angle')drawSelectedAnglePreview(svg,model);
          if(isEditor&&angleHover){
            const object=model.objects.find(item=>item.id===angleHover.objectId),points=object&&objectVertices(object);
            if(object&&points?.length>=3){const i=angleHover.index,v=worldPoint(object,points[i]),a=worldPoint(object,points[(i+points.length-1)%points.length]),b=worldPoint(object,points[(i+1)%points.length]);svg.append(svgElement('path',{d:`M ${a.x} ${a.y} L ${v.x} ${v.y} L ${b.x} ${b.y}`,fill:'none',stroke:'#4b91ff','stroke-width':3,'vector-effect':'non-scaling-stroke','pointer-events':'none'}));svg.append(svgElement('circle',{cx:v.x,cy:v.y,r:screenCoordinateSize(svg,8),fill:'#4b91ff55',stroke:'#78adff','stroke-width':2,'vector-effect':'non-scaling-stroke','pointer-events':'none'}));}
            else if(angleHover.type==='line'){const a=model.objects.find(item=>item.id===angleHover.first.objectId),b=model.objects.find(item=>item.id===angleHover.second.objectId);if(a&&b){const p=worldPoint(a,objectVertices(a)[angleHover.first.index]),ap=worldPoint(a,objectVertices(a)[1-angleHover.first.index]),bp=worldPoint(b,objectVertices(b)[1-angleHover.second.index]);svg.append(svgElement('path',{d:`M ${ap.x} ${ap.y} L ${p.x} ${p.y} L ${bp.x} ${bp.y}`,fill:'none',stroke:'#4b91ff','stroke-width':3,'vector-effect':'non-scaling-stroke','pointer-events':'none'}));svg.append(svgElement('circle',{cx:p.x,cy:p.y,r:screenCoordinateSize(svg,8),fill:'#4b91ff55',stroke:'#78adff','stroke-width':2,'vector-effect':'non-scaling-stroke','pointer-events':'none'}));}}
          }
          if(isEditor&&editorGesture?.type==='marquee'&&editorGesture.current){const a=editorGesture.start,b=editorGesture.current,x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),width=Math.abs(b.x-a.x),height=Math.abs(b.y-a.y);svg.append(svgElement('rect',{x,y,width,height,fill:'#2878ff','fill-opacity':'.14',stroke:'#4387ff','stroke-width':screenCoordinateSize(svg,1.5),'stroke-dasharray':`${screenCoordinateSize(svg,5)} ${screenCoordinateSize(svg,3)}`,'pointer-events':'none'}));}
          if(isEditor&&snapIndicator?.point){const p=snapIndicator.point,r=screenCoordinateSize(svg,7);svg.append(svgElement('circle',{cx:p.x,cy:p.y,r,fill:'#2878ff33',stroke:'#7fb0ff','stroke-width':2,'vector-effect':'non-scaling-stroke','pointer-events':'none'}));svg.append(svgElement('path',{d:`M ${p.x-r*1.8} ${p.y} H ${p.x+r*1.8} M ${p.x} ${p.y-r*1.8} V ${p.y+r*1.8}`,stroke:'#7fb0ff','stroke-width':1.5,'vector-effect':'non-scaling-stroke','pointer-events':'none'}));if(snapIndicator.angleLabel){const label=svgElement('text',{x:p.x+screenCoordinateSize(svg,10),y:p.y-screenCoordinateSize(svg,12),fill:'#dceaff','font-size':screenCoordinateSize(svg,13),'paint-order':'stroke','stroke':'#050505','stroke-width':screenCoordinateSize(svg,3),'pointer-events':'none'});label.textContent=snapIndicator.angleLabel;svg.append(label);}}
        }
        function drawLineAngleAnnotation(svg,model,annotation) {
          const first=model.objects.find(item=>item.id===annotation.first?.objectId),second=model.objects.find(item=>item.id===annotation.second?.objectId);if(!first||!second)return;
          const point=worldPoint(first,objectVertices(first)[annotation.first.index]),a=worldPoint(first,objectVertices(first)[1-annotation.first.index]),b=worldPoint(second,objectVertices(second)[1-annotation.second.index]);
          const va={x:a.x-point.x,y:a.y-point.y},vb={x:b.x-point.x,y:b.y-point.y},angle=Math.acos(Math.max(-1,Math.min(1,(va.x*vb.x+va.y*vb.y)/(Math.hypot(va.x,va.y)*Math.hypot(vb.x,vb.y)))))*180/Math.PI;
          if(Number.isFinite(angle))drawAngleArc(svg,point,va,vb,niceNumber(angle)+'°');
        }
        function drawSelectedAnglePreview(svg,model){
          const target=drawingTarget,input=document.querySelector('#angle-edit-value');if(!target||!['polygon-angle','line-angle'].includes(target.type))return;
          let vertex,rayA,rayB,actual=NaN,hasSaved=false;
          if(target.type==='polygon-angle'){
            const object=model.objects.find(item=>item.id===target.objectId),points=object&&objectVertices(object);if(!object||!points||target.index<0||target.index>=points.length)return;
            const i=target.index,prev=points[(i+points.length-1)%points.length],next=points[(i+1)%points.length],corner=points[i];vertex=worldPoint(object,corner);const a=worldPoint(object,prev),b=worldPoint(object,next);rayA={x:a.x-vertex.x,y:a.y-vertex.y};rayB={x:b.x-vertex.x,y:b.y-vertex.y};actual=angleFromGeometry(object,i);hasSaved=Boolean(object.angleValues?.[i]);
          }else{
            const first=model.objects.find(item=>item.id===target.first?.objectId),second=model.objects.find(item=>item.id===target.second?.objectId);if(!first||!second)return;
            vertex=worldPoint(first,objectVertices(first)[target.first.index]);const a=worldPoint(first,objectVertices(first)[1-target.first.index]),b=worldPoint(second,objectVertices(second)[1-target.second.index]);rayA={x:a.x-vertex.x,y:a.y-vertex.y};rayB={x:b.x-vertex.x,y:b.y-vertex.y};actual=Math.acos(Math.max(-1,Math.min(1,(rayA.x*rayB.x+rayA.y*rayB.y)/(Math.hypot(rayA.x,rayA.y)*Math.hypot(rayB.x,rayB.y)))))*180/Math.PI;hasSaved=(model.angleAnnotations||[]).some(item=>item.first?.objectId===target.first.objectId&&item.second?.objectId===target.second.objectId);
          }
          if(hasSaved&&!anglePreviewDirty)return;
          const raw=input.value.trim(),valid=raw.match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:°|deg(?:rees?)?)?$/i),label=anglePreviewDirty&&valid?(valid[0].match(/(?:°|deg)/i)?raw:raw+'°'):(Number.isFinite(actual)?niceNumber(actual)+'°':raw);
          if(label)drawAngleArc(svg,vertex,rayA,rayB,label);
        }
        function drawAngleArc(parent,vertex,rayA,rayB,label,svg=drawingCanvas){
          const la=Math.hypot(rayA.x,rayA.y),lb=Math.hypot(rayB.x,rayB.y);if(!la||!lb)return;
          const ua={x:rayA.x/la,y:rayA.y/la},ub={x:rayB.x/lb,y:rayB.y/lb},theta=Math.acos(Math.max(-1,Math.min(1,ua.x*ub.x+ua.y*ub.y))),cross=ua.x*ub.y-ua.y*ub.x;
          const fontBase=screenCoordinateSize(svg,14),pad=screenCoordinateSize(svg,5),textWidth=Math.max(fontBase*2,String(label).length*fontBase*.64),sinHalf=Math.max(.025,Math.sin(theta/2)),strokeWidth=screenCoordinateSize(svg,2.4),shortestRay=Math.min(la,lb),maximum=Math.min(screenCoordinateSize(svg,280),Math.max(0,shortestRay-strokeWidth)*.82),minimum=Math.min(screenCoordinateSize(svg,24),maximum),requested=(textWidth/2+pad)/(.7*sinHalf),r=Math.min(Math.max(minimum,requested),maximum);
          // The arc radius must never exceed either side of the corner. Keep a
          // little clearance for the stroke so shrinking a shape also shrinks
          // its angle arc instead of letting it run past the endpoints.
          if(r<=0)return;
          const start={x:vertex.x+ua.x*r,y:vertex.y+ua.y*r},end={x:vertex.x+ub.x*r,y:vertex.y+ub.y*r},sweep=cross<0?0:1;
          parent.append(svgElement('path',{d:`M ${start.x} ${start.y} A ${r} ${r} 0 0 ${sweep} ${end.x} ${end.y}`,fill:'none',stroke:'#b7d2ff','stroke-width':2.4,'vector-effect':'non-scaling-stroke','pointer-events':'none'}));
          let bis={x:ua.x+ub.x,y:ua.y+ub.y},bisLength=Math.hypot(bis.x,bis.y);if(bisLength<1e-6){bis={x:-ua.y,y:ua.x};bisLength=1;}
          const labelRadius=r*.7,available=2*labelRadius*sinHalf,fontSize=Math.min(fontBase,available/Math.max(2,String(label).length*.68)),center={x:vertex.x+bis.x/bisLength*labelRadius,y:vertex.y+bis.y/bisLength*labelRadius};
          // Suppress an unreadably tiny value rather than letting its text spill
          // past the short sides when the user shrinks the shape.
          if(fontSize>=screenCoordinateSize(svg,8)){
            const text=svgElement('text',{x:center.x,y:center.y,fill:'#ffffff','font-size':fontSize,'font-weight':'700','font-family':'Arial, sans-serif','text-anchor':'middle','dominant-baseline':'middle','paint-order':'stroke','stroke':'#050505','stroke-width':screenCoordinateSize(svg,2),'stroke-linejoin':'round','pointer-events':'none','style':'fill:#ffffff!important;color:#ffffff!important;opacity:1;visibility:visible;'});
            text.textContent=String(label??'');text.style.setProperty('fill','#fff','important');parent.append(text);
          }
        }
        function canonicalVertices(model,tolerance=8) {
          const grouped=GEOMETRY_ENGINE?GEOMETRY_ENGINE.groupVertices(model.objects||[],tolerance):null;
          const groups=grouped?grouped.map(group=>({x:group.x,y:group.y,custom:null,items:group.items.map(item=>{const custom=item.object.customLabels?.[item.index]||null;return {object:item.object,index:item.index,point:item.point,custom,automatic:model.autoLabel!==false&&item.object.autoLabels!==false,label:custom||item.object.vertexLabels?.[item.index]||''};})})):(()=>{const fallback=[];
            for(const object of model.objects||[]) objectVertices(object).forEach((p,index)=>{
              const point=worldPoint(object,p),custom=object.customLabels?.[index],automatic=model.autoLabel!==false&&object.autoLabels!==false;
              let group=fallback.find(item=>Math.hypot(item.x-point.x,item.y-point.y)<=tolerance);
              if(!group){group={x:point.x,y:point.y,items:[],custom:null};fallback.push(group);}
              group.items.push({object,index,point,custom,automatic,label:custom||object.vertexLabels?.[index]||''});
              if(custom)group.custom=custom;
            });
            return fallback;})();
          for(const group of groups)group.custom=group.items.find(item=>item.custom)?.custom||null;
          groups.forEach(group=>{group.label=group.custom||group.items.find(item=>item.automatic)?.label||'';});
          return groups;
        }
        function drawCanonicalLabels(svg,model) {
          const groups=canonicalVertices(model,screenCoordinateSize(svg,10)).filter(item=>item.label),placed=[];
          const reservedAreas=(model.objects||[]).filter(object=>object.areaValue).map(object=>{
            const label='Area = '+object.areaValue,size=screenCoordinateSize(svg,14),local={x:0,y:object.kind==='circle'?object.h*.28:0},center=worldPoint(object,local),width=Math.max(screenCoordinateSize(svg,76),label.length*size*.62+screenCoordinateSize(svg,12)),height=size*1.65;
            return {left:center.x-width/2,right:center.x+width/2,top:center.y-height/2,bottom:center.y+height/2};
          });
          const size=screenCoordinateSize(svg,15),gap=screenCoordinateSize(svg,6),candidates=[[1,-1],[1,1],[-1,-1],[-1,1],[0,-1],[0,1],[1,0],[-1,0]];
          for(const group of groups){
            const textWidth=Math.max(size*1.1,group.label.length*size*.65);let best=null,bestScore=-Infinity;
            for(const [sx,sy] of candidates){const x=group.x+sx*(textWidth/2+gap),y=group.y+sy*(size+gap),box={left:x-textWidth/2,right:x+textWidth/2,top:y-size,bottom:y+size/4};let score=0;
              for(const other of placed)if(box.left<other.right&&box.right>other.left&&box.top<other.bottom&&box.bottom>other.top)score-=200;
              for(const area of reservedAreas)if(box.left<area.right&&box.right>area.left&&box.top<area.bottom&&box.bottom>area.top)score-=250;
              for(const object of model.objects||[])for(const [a,b] of objectEdgePairs(object)){const p1=worldPoint(object,a),p2=worldPoint(object,b);if(pointNearSegment({x,y},p1,p2,screenCoordinateSize(svg,12)))score-=15;}
              score+=(sy<0?1:0)+(sx>0?.2:0);if(score>bestScore){bestScore=score;best={x,y,box};}
            }
            if(!best)continue;placed.push(best.box);
            const text=svgElement('text',{x:best.x,y:best.y,fill:'#fff','font-size':size,'text-anchor':'middle','dominant-baseline':'central','pointer-events':'none'});text.textContent=group.label;svg.append(text);
          }
        }
        function objectEdgePairs(object){const pts=objectVertices(object),n=pts.length>2?pts.length:Math.max(0,pts.length-1);return Array.from({length:n},(_,i)=>[pts[i],pts[(i+1)%pts.length]]);}
        function pointNearSegment(p,a,b,tol){const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy||1,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/len));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)<tol;}
        function objectVerticesWorld(object) { return objectVertices(object).map(p=>worldPoint(object,p)); }
        function nearestVertex(point, tolerance=24) {
          tolerance=screenCoordinateSize(drawingCanvas,tolerance);
          let best=null,distance=tolerance;
          for(const object of drawingDraft.objects)objectVerticesWorld(object).forEach((p,index)=>{const d=Math.hypot(p.x-point.x,p.y-point.y);if(d<distance){best={object,index,point:p};distance=d;}});
          return best;
        }
        function connectedLineJointAt(point,tolerance=28){
          const radius=screenCoordinateSize(drawingCanvas,tolerance),clusterRadius=screenCoordinateSize(drawingCanvas,12),ends=[];
          for(const object of drawingDraft.objects)if(object.kind==='line')objectVerticesWorld(object).forEach((p,index)=>{if(Math.hypot(p.x-point.x,p.y-point.y)<=radius)ends.push({objectId:object.id,index,point:p});});
          let best=null,bestDistance=radius;
          for(const seed of ends){const group=ends.filter(item=>Math.hypot(item.point.x-seed.point.x,item.point.y-seed.point.y)<=clusterRadius),unique=[...new Map(group.map(item=>[item.objectId,item])).values()];if(unique.length!==2)continue;const center={x:group.reduce((sum,item)=>sum+item.point.x,0)/group.length,y:group.reduce((sum,item)=>sum+item.point.y,0)/group.length},distance=Math.hypot(center.x-point.x,center.y-point.y);if(distance<bestDistance){bestDistance=distance;best={first:unique[0],second:unique[1],point:center};}}
          return best;
        }
        function nearestEdge(point, tolerance=22) {
          tolerance=screenCoordinateSize(drawingCanvas,tolerance);
          let best=null,distance=tolerance;
          for(const object of drawingDraft.objects){const points=objectVerticesWorld(object),count=points.length>2?points.length:points.length-1;
            if(object.kind==='circle'){
              const d=Math.hypot(point.x-object.cx,point.y-object.cy),delta=Math.abs(d-object.w/2);
              if(delta<distance){best={object,index:0,point};distance=delta;} continue;
            }
            if(object.kind==='cylinder'){
              const p=localPoint(object,point),side=Math.abs(Math.abs(p.x)-object.w/2);
              const cap=Math.abs(Math.abs(p.y)-object.h/2);
              if(side<distance&&Math.abs(p.y)<object.h/2){best={object,index:1,point};distance=side;}
              else if(cap<distance&&Math.abs(p.x)<object.w/2){best={object,index:0,point};distance=cap;}
              continue;
            }
            for(let i=0;i<count;i++){const a=points[i],b=points[(i+1)%points.length],dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy||1,t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/len)),q={x:a.x+t*dx,y:a.y+t*dy},d=Math.hypot(q.x-point.x,q.y-point.y);if(d<distance){best={object,index:i,a,b,point:q};distance=d;}}
          }return best;
        }
        function shapeAtPoint(point) {
          for(const object of [...drawingDraft.objects].reverse()) {
            if(object.kind==='circle'&&Math.hypot(point.x-object.cx,point.y-object.cy)<=object.w/2)return object;
            if(object.kind==='ellipse'){const local=localPoint(object,point),rx=Math.max(1,object.w/2),ry=Math.max(1,object.h/2);if((local.x/rx)**2+(local.y/ry)**2<=1)return object;}
            if(object.kind==='cylinder'&&Math.abs(point.x-object.cx)<=object.w/2&&Math.abs(point.y-object.cy)<=object.h/2)return object;
            const local=localPoint(object,point);
            if(object.kind==='line'&&nearestEdge(point,18)?.object===object)return object;
            if(object.kind!=='line'&&object.kind!=='circle'&&object.kind!=='cylinder'){
              const vertices=objectVertices(object);let inside=false;
              for(let i=0,j=vertices.length-1;i<vertices.length;j=i++){
                const a=vertices[i],b=vertices[j];if(((a.y>local.y)!==(b.y>local.y))&&(local.x<(b.x-a.x)*(local.y-a.y)/(b.y-a.y)+a.x))inside=!inside;
              }
              if(inside)return object;
            }
          }
          return null;
        }
        function niceNumber(value) { return String(Number(value.toPrecision(4))); }
        function parseDimension(value, kind = 'length') {
          const normalized=String(value||'').trim().replace(/([a-zA-Z]+)2$/,'$1²').replace(/([a-zA-Z]+)3$/,'$1³');
          const match=normalized.match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+))\s*([a-zA-Z]+(?:(?:²|³|\^[23]))?)?$/);
          if(!match||Number(match[1])<=0)return null;
          const unit=match[2]||'units',isArea=/(?:²|\^2)$/.test(unit),isVolume=/(?:³|\^3)$/.test(unit);
          const baseUnit=unit.replace(/(?:²|³|\^[23])$/,'').toLowerCase();
          if(!['units','u','mm','millimeter','millimeters','cm','centimeter','centimeters','m','meter','meters','km','kilometer','kilometers','in','inch','inches','ft','foot','feet','yd','yard','yards','mi','mile','miles'].includes(baseUnit))return null;
          if(kind==='length'&&(isArea||isVolume))return null;
          if(kind==='area'&&isVolume)return null;
          if(kind==='area'&&unit!=='units'&&!isArea)return null;
          return {value:Number(match[1]),unit};
        }
        function looksLikeNumericMeasurement(value) {
          const normalized=String(value||'').trim().replace(/([a-zA-Z]+)2$/,'$1²').replace(/([a-zA-Z]+)3$/,'$1³');
          const match=normalized.match(/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)\s*([a-zA-Z]+(?:(?:²|³|\^[23]))?)?$/);
          if(!match)return false;
          const unit=(match[1]||'').replace(/(?:²|³|\^[23])$/,'').toLowerCase();
          return !unit||['u','units','mm','millimeter','millimeters','cm','centimeter','centimeters','m','meter','meters','km','kilometer','kilometers','in','inch','inches','ft','foot','feet','yd','yard','yards','mi','mile','miles'].includes(unit);
        }
        function edgeModelLength(object,index,model=drawingDraft) {
          const unit=unitPixelSize(model);
          if(object.kind==='circle')return object.w/(2*unit);
          if(object.kind==='cylinder')return index===0?object.w/unit:object.h/unit;
          const points=objectVertices(object),a=points[index],b=points[(index+1)%points.length];return a&&b?(GEOMETRY_ENGINE?GEOMETRY_ENGINE.edgeLengths(points)[index]||0:Math.hypot(b.x-a.x,b.y-a.y))/unit:0;
        }
        function displayEdgeLength(object,index,model=drawingDraft) {
          if(object.kind==='circle'||object.kind==='cylinder'){
            const explicit=parseDimension(object.edgeValues?.[index]);if(explicit)return object.edgeValues[index];
            const scaleIndex=(object.edgeValues||[]).findIndex(Boolean);
            if(scaleIndex>=0){const base=parseDimension(object.edgeValues[scaleIndex]);return niceNumber(edgeModelLength(object,index,model)*base.value/edgeModelLength(object,scaleIndex,model))+' '+base.unit;}
            return niceNumber(edgeModelLength(object,index,model))+' '+(object.autoUnit||'units');
          }
          const points=objectVertices(object),count=points.length>2?points.length:points.length-1;
          if(index>=count)return '';
          const explicit=parseDimension(object.edgeValues?.[index]);
          if(explicit)return object.edgeValues[index];
          const scaleIndex=(object.edgeValues||[]).findIndex(Boolean);
          if(scaleIndex>=0){const base=parseDimension(object.edgeValues[scaleIndex]),baseLength=edgeModelLength(object,scaleIndex,model);return niceNumber(edgeModelLength(object,index,model)*base.value/baseLength)+' '+base.unit;}
          return niceNumber(edgeModelLength(object,index,model))+' '+(object.autoUnit||'units');
        }
        function polygonArea(object,model=drawingDraft) {
          const points=objectVertices(object);if(points.length<3)return 0;
          const unit=unitPixelSize(model);return (GEOMETRY_ENGINE?GEOMETRY_ENGINE.polygonArea(points):Math.abs(points.reduce((sum,p,i)=>{const n=points[(i+1)%points.length];return sum+p.x*n.y-n.x*p.y;},0))/2)/(unit*unit);
        }
        function angleFromGeometry(object,index) {
          const points=objectVertices(object);if(points.length<3)return NaN;
          if(GEOMETRY_ENGINE)return GEOMETRY_ENGINE.angleAtPoints(points,index);
          const p=points[index],a=points[(index+points.length-1)%points.length],b=points[(index+1)%points.length];
          const u={x:a.x-p.x,y:a.y-p.y},v={x:b.x-p.x,y:b.y-p.y},den=Math.hypot(u.x,u.y)*Math.hypot(v.x,v.y);
          return den?Math.acos(Math.max(-1,Math.min(1,(u.x*v.x+u.y*v.y)/den)))*180/Math.PI:NaN;
        }
        function canonicalNameMap(widget) {
          const names=new Map();
          for(const group of canonicalVertices(widget,8))for(const item of group.items)names.set(item.object.id+':'+item.index,group.label||item.label||objectName(item.index));
          return names;
        }
        function drawingFacts(widget) {
          const lines=[];
          const canonicalNames=canonicalNameMap(widget);
          for(const object of widget.objects||[]) {
            if(object.kind==='ink')continue;
            if(object.kind==='text'){if(object.text)lines.push('Drawing text: '+object.text);continue;}
            if(object.schematic){
              lines.push((object.autoKind||'Shape')+' — schematic, not to scale');
              for(const fact of object.autoFacts||[])lines.push(fact);
              continue;
            }
            if(object.autoKind) lines.push('Shape: '+object.autoKind+(object.autoSpecs?.height?' (height '+object.autoSpecs.height+')':''));
            if(object.autoSpecs?.height) lines.push('Height = '+object.autoSpecs.height);
            else if(object.heightSegment) lines.push('Height = '+object.heightSegment.label);
            const points=objectVertices(object),labels=object.vertexLabels||[];
            const name=i=>canonicalNames.get(object.id+':'+i)||object.customLabels?.[i]||labels[i]||objectName(i);
            const count=points.length>2?points.length:points.length-1;
            let perimeter=0;
            const hasMeasuredProportion=Boolean(object.autoKind||object.proportioned||object.edgeValues?.some(Boolean));
            for(let i=0;i<count;i++){const length=edgeModelLength(object,i,widget);perimeter+=length;if(hasMeasuredProportion&&(object.autoKind||object.proportioned||object.edgeValues?.[i]))lines.push(name(i)+name((i+1)%points.length)+' = '+displayEdgeLength(object,i,widget));}
            let angleMismatch=false;
            if(points.length>=3&&(object.autoKind||Object.keys(object.angleValues||{}).length))points.forEach((_,index)=>{
              const actual=angleFromGeometry(object,index),value=object.angleValues?.[index],entered=Number.parseFloat(String(value||'').replace('°',''));
              const angleName='∠'+name((index+points.length-1)%points.length)+name(index)+name((index+1)%points.length);
              lines.push(angleName+' = '+(value||'≈ '+niceNumber(actual)+'° (drawn)'));
              if(value&&Number.isFinite(actual)&&Number.isFinite(entered)&&Math.abs(actual-entered)>2)angleMismatch=true;
            });
            if(angleMismatch)lines.push('Check angle labels against the drawn corner angles.');
            const measured=(object.edgeValues||[]).map((value,index)=>({index,parsed:parseDimension(value)})).filter(item=>item.parsed);
            let sideMismatch=false;
            if(measured.length>1){const ref=measured[0],refLength=edgeModelLength(object,ref.index,widget);for(const item of measured.slice(1)){if(item.parsed.unit===ref.parsed.unit&&Math.abs(item.parsed.value-edgeModelLength(object,item.index,widget)*ref.parsed.value/refLength)>Math.max(.02,item.parsed.value*.025))sideMismatch=true;}}
            if(object.proportioned&&measured.length===1&&Math.abs(measured[0].parsed.value-edgeModelLength(object,measured[0].index,widget))>Math.max(.02,measured[0].parsed.value*.025))sideMismatch=true;
            if(sideMismatch)lines.push('Check side values: the entered lengths do not match the drawn proportions.');
            if(points.length>=3&&(object.autoKind||object.areaValue)){const explicit=(object.edgeValues||[]).find(Boolean),parsed=parseDimension(explicit),area=polygonArea(object,widget)*(parsed?parsed.value/edgeModelLength(object,(object.edgeValues||[]).findIndex(Boolean),widget):1)**2,shapeName=points.map((_,i)=>name(i)).join(''),areaName=points.length===3?'△'+shapeName:(object.kind==='square'?'□':'')+shapeName,unit=parsed?.unit||object.autoUnit||'units';lines.push('Area '+areaName+' = '+(object.areaValue||niceNumber(area)+' '+unit+'²'));if(hasMeasuredProportion)lines.push('Perimeter = '+niceNumber(perimeter*(parsed?parsed.value/edgeModelLength(object,(object.edgeValues||[]).findIndex(Boolean),widget):1))+' '+(parsed?.unit||object.autoUnit||'units'));}
            if(object.kind==='circle'&&(object.autoKind||object.edgeValues?.[0]||object.schematic)){
              const radius=displayEdgeLength(object,0,widget),parsed=parseDimension(object.edgeValues?.[0]),radiusValue=parsed?parsed.value:object.w/(2*unitPixelSize(widget)),unit=parsed?parsed.unit:object.autoUnit||'units';
              lines.push('Circle radius = '+radius, 'Diameter = '+niceNumber(radiusValue*2)+' '+unit, 'Circumference = '+niceNumber(2*Math.PI*radiusValue)+' '+unit, 'Area of circle = '+(object.areaValue||niceNumber(Math.PI*radiusValue*radiusValue)+' '+unit+'²'));
            }
            if(object.kind==='cylinder'&&(object.autoKind||object.edgeValues?.length)){
              const diameter=displayEdgeLength(object,0,widget),height=displayEdgeLength(object,1,widget),p=parseDimension(object.edgeValues?.[0]||object.edgeValues?.[1]);
              const scale=p?p.value/edgeModelLength(object,(object.edgeValues?.[0]?0:1),widget):1,r=object.w/(2*unitPixelSize(widget))*scale,h=object.h/unitPixelSize(widget)*scale,unit=p?p.unit:object.autoUnit||'units';
              lines.push('Cylinder diameter = '+diameter+'; height = '+height+'; volume = '+(object.volumeValue||niceNumber(Math.PI*r*r*h)+' '+unit+'³'));
            }
          }
          for(const annotation of widget.angleAnnotations||[]){
            const first=widget.objects.find(item=>item.id===annotation.first?.objectId),second=widget.objects.find(item=>item.id===annotation.second?.objectId);if(!first||!second)continue;
            const nameMap=canonicalNameMap(widget),name=(object,index)=>nameMap.get(object.id+':'+index)||object.vertexLabels?.[index]||objectName(index),corner=name(first,annotation.first.index),start=name(first,1-annotation.first.index),end=name(second,1-annotation.second.index);
            lines.push(`∠${start}${corner}${end} = ${annotation.value}`);
          }
          if(!lines.length)lines.push('No measured shapes yet.');
          return [...lines.map((line,index)=>widget.factOverrides?.[index] ?? line),...(widget.customFacts||[]).map(fact=>`${fact.label||'Note'} = ${fact.value||''}`)];
        }

        function applyDrawingFact(widget,label,value) {
          const normalized=String(label).trim(),text=String(value).trim();let applyValue=text;
          if(!text)return 'Enter a value before applying it to the shape.';
          let target=null,key=null;
          for(const object of widget.objects||[]){
            if(!object.autoShape)continue;
            const vertices=objectVertices(object),names=canonicalNameMap(widget),name=i=>names.get(object.id+':'+i)||object.vertexLabels?.[i]||objectName(i);
            const edgeCount=vertices.length>2?vertices.length:vertices.length-1;
            const edgeIndex=Array.from({length:edgeCount},(_,i)=>i).find(i=>(name(i)+name((i+1)%vertices.length))===normalized);
            if(edgeIndex!==undefined){target=object;const shape=object.autoShape;key=shape==='rectangle'?(edgeIndex%2===0?'sideA':'sideB'):shape==='parallelogram'?(edgeIndex%2===0?'base':'sideB'):shape==='right-triangle'?(edgeIndex===0?'base':edgeIndex===1?'height':'hypotenuse'):shape==='isosceles'?(edgeIndex===0?'base':'sideB'):shape==='triangle'||shape==='obtuse-triangle'?(edgeIndex===0?'base':edgeIndex===1?'sideB':'sideC'):(shape==='square'||shape==='rhombus'||shape==='equilateral'||shape==='regular-polygon'?'sideA':null);break;}
            if(normalized.startsWith('∠')){const middle=normalized.slice(2,-1),vertex=vertices.findIndex((_,i)=>name(i)===middle);if(vertex>=0){target=object;key=['angleA','angleB','angleC'][vertex]||null;break;}}
            if(/^area\b/i.test(normalized)&&(vertices.length>=3||object.kind==='circle')){target=object;key='area';break;}
            if(/^perimeter\b/i.test(normalized)&&vertices.length>=3){target=object;key='perimeter';break;}
            if(/^circle radius\b/i.test(normalized)&&object.kind==='circle'){target=object;key='radius';break;}
            if(/^circumference\b/i.test(normalized)&&object.kind==='circle'){target=object;key='circumference';break;}
            if(/^diameter\b/i.test(normalized)&&object.kind==='circle'){const diameter=parseDimension(text);if(!diameter)return 'Enter a positive diameter with a measurement unit.';target=object;key='radius';applyValue=niceNumber(diameter.value/2)+' '+diameter.unit;break;}
            if(/^height\b/i.test(normalized)){target=object;key='height';break;}
          }
          if(!target||!key)return 'This value is not attached to a measured Auto Draw shape. Turn off “Apply values to shape” to keep it as a custom fact.';
          const specs={...(target.autoSpecs||{})};specs[key]=applyValue;
          const previousDraft=drawingDraft,previousPolygonCount=autoPolygonCount.value,candidate=JSON.parse(JSON.stringify(widget));
          try{
            drawingDraft=candidate;sizeCanvasForSpecs(candidate,specs);if(specs.sides)autoPolygonCount.value=specs.sides;
            const scaledTarget=candidate.objects.find(object=>object.id===target.id),rebuilt=buildAutoShape(target.autoShape,specs);rebuilt.id=target.id;rebuilt.cx=scaledTarget?.cx??target.cx;rebuilt.cy=scaledTarget?.cy??target.cy;rebuilt.rotation=scaledTarget?.rotation||target.rotation||0;rebuilt.vertexLabels=scaledTarget?.vertexLabels||target.vertexLabels||rebuilt.vertexLabels;rebuilt.customLabels=scaledTarget?.customLabels||target.customLabels||{};
            rebuilt.defaultAutoSpecs=target.defaultAutoSpecs||target.autoSpecs;rebuilt.autoAngleUnit=target.autoAngleUnit||'degrees';
            candidate.objects=candidate.objects.map(object=>object.id===target.id?rebuilt:object);fitModelToObjects(candidate);
            recordWidgetUndo(widget);widget.objects=candidate.objects;widget.canvasSize=candidate.canvasSize;widget.unitPx=candidate.unitPx;widget.view=candidate.view;delete widget.factOverrides;return '';
          }catch(error){return error.message||'That value cannot be placed on this shape.';}
          finally{drawingDraft=previousDraft;autoPolygonCount.value=previousPolygonCount;}
        }

        function renderEditableDrawingFacts(widget,container,onChange,applyToggle=null,errorNode=null) {
          container.replaceChildren();const facts=drawingFacts(widget),baseCount=facts.length-(widget.customFacts||[]).length,entries=facts.map((line,index)=>({line,index}));
          const isLine=line=>/^[A-Z]+[A-Z]+\s*=/.test(line),groups=[['Lines',entries.filter(item=>isLine(item.line))],['Angles',entries.filter(item=>item.line.startsWith('∠'))],['Other details',entries.filter(item=>!isLine(item.line)&&!item.line.startsWith('∠'))]];
          for(const [title,items] of groups){if(!items.length)continue;const section=document.createElement('section');section.className='fact-category';const heading=document.createElement('h4');heading.textContent=title;section.append(heading);
            for(const {line,index} of items){const equals=line.indexOf('='),labelText=(equals>=0?line.slice(0,equals):'Note').trim(),valueText=equals>=0?line.slice(equals+1).trim():line;const row=document.createElement('label');row.className='fact-row';const name=document.createElement('span');name.textContent=labelText;const input=document.createElement('input');input.type='text';let immutableUnit='';
                if(index<baseCount){const angleMatch=valueText.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(°|deg(?:rees?)?|rad(?:ians?)?|grad(?:ians?)?)$/i),dimension=parseDimension(valueText,/^area\b/i.test(labelText)?'area':'length');if(angleMatch){input.value=angleMatch[1];immutableUnit=angleMatch[2];}else if(dimension){input.value=String(dimension.value);immutableUnit=dimension.unit;}}
                if(!input.value)input.value=valueText;
                const originalInputValue=input.value;
                input.setAttribute('aria-label','Value for '+labelText);let unitLabel=null;if(immutableUnit){unitLabel=document.createElement('span');unitLabel.className='fact-unit';unitLabel.textContent=immutableUnit;unitLabel.setAttribute('aria-label','Fixed measurement unit');}
                input.addEventListener('change',()=>{
                const proposed=input.value.trim()+(immutableUnit?' '+immutableUnit:'');
                if(errorNode)errorNode.textContent='';
                const customIndex=index-baseCount;
                if(applyToggle?.checked){const error=applyDrawingFact(widget,labelText,proposed);if(error){if(errorNode)errorNode.textContent=error;row.dataset.warning='true';input.value=originalInputValue;return;}row.dataset.warning='false';}
                else {recordWidgetUndo(widget);widget.factOverrides||={};widget.factOverrides[index]=`${labelText} = ${proposed}`;}
                if(customIndex>=0&&(widget.customFacts||[])[customIndex])widget.customFacts[customIndex].value=proposed;
                onChange?.();if(container.isConnected)renderEditableDrawingFacts(widget,container,onChange,applyToggle,errorNode);
              });row.append(name,input);if(unitLabel)row.append(unitLabel);section.append(row);}
            container.append(section);
          }
          const addRow=document.createElement('div');addRow.className='widget-controls';
          const labelInput=document.createElement('input');labelInput.type='text';labelInput.placeholder='AC';labelInput.setAttribute('aria-label','Custom fact label');
          const valueInput=document.createElement('input');valueInput.type='text';valueInput.placeholder='Value';valueInput.setAttribute('aria-label','Custom fact value');
          const add=document.createElement('button');add.type='button';add.className='ui-button';add.textContent='＋ Add value';add.addEventListener('click',()=>{const label=labelInput.value.trim(),value=valueInput.value.trim();if(!label||!value){if(errorNode)errorNode.textContent='Enter both a label and a value.';return;}widget.customFacts||=[];widget.customFacts.push({label,value});if(applyToggle?.checked){const error=applyDrawingFact(widget,label,value);if(error){widget.customFacts.pop();if(errorNode)errorNode.textContent=error;return;}}if(errorNode)errorNode.textContent='';onChange?.();if(container.isConnected)renderEditableDrawingFacts(widget,container,onChange,applyToggle,errorNode);});
          addRow.append(labelInput,valueInput,add);container.append(addRow);
        }
        function autoSpecsFromForm() {
          const allowed=new Set(AUTO_DRAW_FIELDS[autoShapeSelect.value]||[]);
          const lengthUnit=document.querySelector('#auto-length-unit').value,areaUnit=document.querySelector('#auto-area-unit').value,angleUnit=document.querySelector('#auto-angle-unit').value;
          const specs=Object.fromEntries([...autoDrawForm.querySelectorAll('[data-auto-spec]')].filter(input=>allowed.has(input.dataset.autoSpec)).map(input=>{
            const key=input.dataset.autoSpec,value=input.value.trim();if(!value)return[key,''];
            if(['angleA','angleB','angleC'].includes(key)&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)){
              const number=Number(value),degrees=angleUnit==='radians'?number*180/Math.PI:angleUnit==='gradians'?number*.9:number;return[key,niceNumber(degrees)+'°'];
            }
            if(/^[+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))return[key,value+' '+(key==='area'?areaUnit:lengthUnit)];
            return[key,value];
          }).filter(([,value])=>value));
          if(document.querySelector('#auto-show-height').checked)specs.showHeight='true';if(autoShapeSelect.value==='regular-polygon')specs.sides=autoPolygonCount.value;return specs;
        }
        function parseAutoAngle(value) {
          if(!value)return null;const match=String(value).trim().match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:°|deg(?:rees?)?)?$/i);return match?Number(match[1]):null;
        }
        function autoNumeric(specs,key,kind='length') {const value=specs[key];if(!value)return null;const d=parseDimension(value,kind);return d?.value??null;}
        function autoSchematic(shape,specs,unit,capacity) {
          const raw=Object.entries(specs).filter(([key])=>!['showHeight','sides'].includes(key)).map(([key,value])=>key.replace(/[A-Z]/g,letter=>' '+letter.toLowerCase())+' = '+value);
          if(!raw.length)throw new Error('Add enough measurements to determine a shape, or enter a variable such as x to make a schematic.');
          let points;
          if(shape==='circle')points=[];
          else if(shape==='square')points=[{x:-7,y:-7},{x:7,y:-7},{x:7,y:7},{x:-7,y:7}];
          else if(shape==='rectangle')points=[{x:-8,y:-5},{x:8,y:-5},{x:8,y:5},{x:-8,y:5}];
          else if(shape==='parallelogram'||shape==='rhombus'){const side=10,angle=(parseAutoAngle(specs.angleA)||60)*Math.PI/180,vx=side*Math.cos(angle),vy=side*Math.sin(angle);points=centerPoints([{x:0,y:0},{x:side,y:0},{x:side+vx,y:vy},{x:vx,y:vy}]);}
          else if(shape==='regular-polygon')points=regularPolygonPoints(Number(autoPolygonCount.value)||5,8);
          else if(shape==='right-triangle')points=[{x:-8,y:6},{x:8,y:6},{x:8,y:-6}];
          else if(shape==='isosceles'||shape==='equilateral')points=[{x:-8,y:4.62},{x:8,y:4.62},{x:0,y:-9.24}];
          else if(shape==='obtuse-triangle')points=[{x:-8,y:4},{x:8,y:4},{x:14,y:-8}];
          else if(parseAutoAngle(specs.angleA)!==null&&parseAutoAngle(specs.angleB)!==null&&parseAutoAngle(specs.angleA)+parseAutoAngle(specs.angleB)<180){const base=16,A=parseAutoAngle(specs.angleA),B=parseAutoAngle(specs.angleB),third=180-A-B,s=base*Math.sin(A*Math.PI/180)/Math.sin(third*Math.PI/180),height=s*Math.sin(B*Math.PI/180);points=[{x:-base/2,y:height/3},{x:base/2,y:height/3},{x:base/2-s*Math.cos(B*Math.PI/180),y:-2*height/3}];}
          else points=[{x:-8,y:5},{x:8,y:5},{x:2,y:-7}];
          if(shape==='circle'){
            const radius=Number(unitPixelSize(drawingDraft))*8,object=newShape('circle',viewForModel(drawingDraft).cx,viewForModel(drawingDraft).cy,radius*2,radius*2);
            object.edgeValues=[specs.radius||''];object.circleAnnotation=specs.radius?'r = '+specs.radius:specs.circumference?'C = '+specs.circumference:specs.area?'A = '+specs.area:'r = r';object.showRadiusLine=true;object.schematic=true;object.autoKind='Circle';object.autoShape=shape;object.autoSpecs=specs;object.autoFacts=raw;object.autoUnit=unit;return object;
          }
          return autoPolygonObject(shape,points,specs,unit,true,raw);
        }
        function regularPolygonPoints(n,radius) {if(GEOMETRY_ENGINE)return GEOMETRY_ENGINE.regularPolygonPoints(n,radius);return Array.from({length:n},(_,i)=>{const angle=-Math.PI/2+i*2*Math.PI/n;return{x:radius*Math.cos(angle),y:radius*Math.sin(angle)};});}
        function autoPolygonObject(shape,points,specs,unit,schematic=false,facts=[]) {
          const unitPx=unitPixelSize(drawingDraft),scaled=points.map(p=>({x:p.x*unitPx,y:p.y*unitPx})),xs=scaled.map(p=>p.x),ys=scaled.map(p=>p.y),cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2,view=viewForModel(drawingDraft);
          const centered=scaled.map(p=>({x:p.x-cx,y:p.y-cy})),w=Math.max(10,Math.max(...xs)-Math.min(...xs)),h=Math.max(10,Math.max(...ys)-Math.min(...ys));
          const edgeCount=points.length,edgeValues=Array(edgeCount).fill('');
          if(shape==='rectangle'){edgeValues[0]=specs.sideA||specs.base||'';edgeValues[1]=specs.sideB||specs.height||'';edgeValues[2]=edgeValues[0];edgeValues[3]=edgeValues[1];}
          if(shape==='square')edgeValues.fill(specs.sideA||specs.base||'');
          if(['triangle','isosceles','right-triangle','obtuse-triangle','equilateral'].includes(shape)){
            edgeValues[0]=specs.base||specs.sideA||'';edgeValues[1]=specs.sideB||'';edgeValues[2]=specs.sideC||'';
            if(shape==='isosceles')edgeValues[1]=edgeValues[2]=specs.sideA||specs.sideB||'';
            if(shape==='equilateral')edgeValues.fill(specs.sideA||specs.base||'');
          }
          if(shape==='parallelogram'){edgeValues[0]=specs.base||specs.sideA||'';edgeValues[1]=specs.sideB||'';edgeValues[2]=edgeValues[0];edgeValues[3]=edgeValues[1];}
          if(shape==='rhombus')edgeValues.fill(specs.sideA||specs.base||'');
          if(shape==='regular-polygon'&&specs.sideA)edgeValues.fill(specs.sideA);
          const names=Array.from({length:edgeCount},(_,i)=>objectName(nextVertexIndex()+i));
          const object={id:makeId(),kind:'custom',autoKind:shape,autoShape:shape, cx:view.cx,cy:view.cy,w,h,rotation:0,customPoints:centered,edgeValues,angleValues:{},customLabels:{},vertexLabels:names,autoLabels:true,autoUnit:unit,schematic,autoSpecs:specs,autoFacts:facts};
          if(specs.showHeight==='true'&&centered.length>=3){const a=centered[0],b=centered[1],p=centered[centered.length===4?3:2],dx=b.x-a.x,dy=b.y-a.y,t=((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1),foot={x:a.x+t*dx,y:a.y+t*dy},heightValue=Math.hypot(p.x-foot.x,p.y-foot.y)/unitPx;object.heightSegment={start:p,end:foot,label:specs.height||niceNumber(heightValue)+' '+unit};}
          if(specs.area)object.areaValue=specs.area;
          const maxSide=Math.max(w,h)/unitPx;
          if(maxSide>canvasCapacity(drawingDraft)+1e-7)throw new Error('This shape is larger than the selected canvas capacity. Choose a larger capacity or use smaller measurements.');
          return object;
        }
        function autoTriangleFromSides(a,b,c) {
          if(a+b<=c||a+c<=b||b+c<=a)throw new Error('Those three side lengths cannot make a triangle.');
          const x=(c*c+a*a-b*b)/(2*a),h=Math.sqrt(Math.max(0,c*c-x*x)),points=[{x:-a/2,y:h/3},{x:a/2,y:h/3},{x:x-a/2,y:-2*h/3}];
          return points;
        }
        function centerPoints(points) {const xs=points.map(p=>p.x),ys=points.map(p=>p.y),cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;return points.map(p=>({x:p.x-cx,y:p.y-cy}));}
        function buildAutoShape(shape,specs) {
          const fields=Object.entries(specs).filter(([key])=>!['showHeight','sides'].includes(key)),angleKeys=['angleA','angleB','angleC'],numbers={};
          const insufficient=()=>{const provided=Object.keys(specs).filter(key=>key!=='showHeight');const needs={circle:'radius, circumference, or area',square:'side A, perimeter, or area',rectangle:'two adjacent sides, or an area/perimeter plus one side',parallelogram:'a base, adjacent side, and angle; or base + height + a side or angle',rhombus:'a side plus angle/height/area, height + area, or perimeter + area',triangle:'three sides, base + height (schematic), or a side with two angles',isosceles:'base and height, base and an equal side, or area/perimeter plus a side', 'right-triangle':'two legs, hypotenuse and one leg, or a leg with height/area/angle','obtuse-triangle':'base and height that make an obtuse triangle, three sides, or a side with two angles',equilateral:'side, perimeter, area, or height','regular-polygon':'side count plus side, perimeter, area, apothem, or radius'};throw new Error(`Not enough information for this ${shape.replaceAll('-',' ')}. You entered ${provided.length?provided.join(', '):'no measurements'}. Add ${needs[shape]||'more dimensions'} or enter a variable to create a not-to-scale schematic.`);};
          if(shape==='regular-polygon'&&(Number(autoPolygonCount.value)<5||Number(autoPolygonCount.value)>10||!Number.isInteger(Number(autoPolygonCount.value))))throw new Error('Choose a regular polygon with 5 to 10 sides.');
          for(const [key,value] of fields){if(angleKeys.includes(key)){const n=parseAutoAngle(value);if(n!==null)numbers[key]=n;continue;}const kind=key==='area'?'area':'length',n=autoNumeric(specs,key,kind);if(n!==null)numbers[key]=n;}
          for(const key of angleKeys)if(numbers[key]!==undefined&&(numbers[key]<=0||numbers[key]>=180))throw new Error('Enter angle values greater than 0° and less than 180°.');
          const lengthKeys=['sideA','sideB','sideC','base','height','hypotenuse','radius','circumference','perimeter','apothem'];
          const units=lengthKeys.map(key=>{const val=specs[key];if(!val)return null;const d=parseDimension(val);return d?.unit||(/^[+]?(?:\d|\.)/.test(val)?'units':null);}).filter(Boolean);
          const areaUnit=specs.area?parseDimension(specs.area,'area')?.unit?.replace(/(?:²|\^2)$/,''):null;
          const unit=units[0]||areaUnit||'units';
          if(units.some(value=>value!==unit)||areaUnit&&areaUnit!==unit)throw new Error('Use the same measurement unit throughout (for example, all cm).');
          const malformed=fields.find(([key,value])=>angleKeys.includes(key)?/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:°|deg(?:rees?)?)?$/i.test(value)&&parseAutoAngle(value)===null:looksLikeNumericMeasurement(value)&&!parseDimension(value,key==='area'?'area':'length'));
          if(malformed)throw new Error(`${malformed[0].replace(/[A-Z]/g,letter=>' '+letter.toLowerCase())} must be a positive ${angleKeys.includes(malformed[0])?'angle under 180°':'measurement with a valid unit'}. Use a variable such as x for an unknown value.`);
          if(fields.some(([key,value])=>angleKeys.includes(key)?parseAutoAngle(value)===null:!parseDimension(value,key==='area'?'area':'length'))){return autoSchematic(shape,specs,unit,canvasCapacity(drawingDraft));}
          const val=key=>numbers[key]??null,area=val('area'),perim=val('perimeter');let points=null,object=null,proportionalOnly=false;
          if(shape==='circle'){
            const circumference=val('circumference')??perim;let r=val('radius');if(r===null&&circumference!==null)r=circumference/(2*Math.PI);if(r===null&&area!==null)r=Math.sqrt(area/Math.PI);
            if(r===null)return insufficient();
            if(val('radius')!==null&&circumference!==null&&Math.abs(2*Math.PI*val('radius')-circumference)>Math.max(.02,circumference*.02))throw new Error('Radius and circumference do not agree.');
            if(val('radius')!==null&&area!==null&&Math.abs(Math.PI*val('radius')**2-area)>Math.max(.02,area*.02))throw new Error('Radius and area do not agree.');
            if(circumference!==null&&area!==null&&Math.abs(Math.PI*(circumference/(2*Math.PI))**2-area)>Math.max(.02,area*.02))throw new Error('Circumference and area do not agree.');
            object=newShape('circle',viewForModel(drawingDraft).cx,viewForModel(drawingDraft).cy,2*r*unitPixelSize(drawingDraft),2*r*unitPixelSize(drawingDraft));object.edgeValues=[niceNumber(r)+' '+unit];object.showRadiusLine=true;object.autoUnit=unit;object.autoKind='Circle';object.autoShape=shape;object.autoSpecs=specs;object.areaValue=niceNumber(Math.PI*r*r)+' '+unit+'²';
            if(2*r>canvasCapacity(drawingDraft))throw new Error('This circle is larger than the selected canvas capacity. Choose a larger capacity or use a smaller radius.');return object;
          }
          if(shape==='square'){
            let side=val('sideA')??val('base');if(side===null&&perim!==null)side=perim/4;if(side===null&&area!==null)side=Math.sqrt(area);
            if(side===null&&['angleA','angleB','angleC'].some(key=>val(key)!==null)){side=20;proportionalOnly=true;}
            if(side===null)return insufficient();if(area!==null&&Math.abs(side*side-area)>Math.max(.02,area*.02))throw new Error('Square side and area do not agree.');if(perim!==null&&Math.abs(side*4-perim)>Math.max(.02,perim*.02))throw new Error('Square side and perimeter do not agree.');points=[{x:-side/2,y:-side/2},{x:side/2,y:-side/2},{x:side/2,y:side/2},{x:-side/2,y:side/2}];
          } else if(shape==='rectangle'){
            let a=val('sideA')??val('base'),b=val('sideB')??val('height');
            if(a!==null&&b===null&&area!==null)b=area/a;if(b!==null&&a===null&&area!==null)a=area/b;
            if(a!==null&&b===null&&perim!==null)b=perim/2-a;if(b!==null&&a===null&&perim!==null)a=perim/2-b;
            if(a===null&&b===null&&area!==null&&perim!==null){const half=perim/2,disc=half*half-4*area;if(disc<0)throw new Error('Area and perimeter do not fit a rectangle.');a=(half+Math.sqrt(disc))/2;b=(half-Math.sqrt(disc))/2;}
            if(a===null||b===null)return insufficient();if(a<=0||b<=0)throw new Error('Rectangle side lengths must be positive.');if(area!==null&&Math.abs(a*b-area)>Math.max(.02,area*.02))throw new Error('Rectangle sides and area do not agree.');if(perim!==null&&Math.abs(2*(a+b)-perim)>Math.max(.02,perim*.02))throw new Error('Rectangle sides and perimeter do not agree.');points=[{x:-a/2,y:-b/2},{x:a/2,y:-b/2},{x:a/2,y:b/2},{x:-a/2,y:b/2}];
          } else if(shape==='parallelogram'||shape==='rhombus'){
            let base=val('base')??val('sideA'),side=shape==='rhombus'?base:val('sideB'),theta=val('angleA');
            let h=val('height');if(h===null&&area!==null&&base!==null)h=area/base;
            if(shape==='parallelogram'&&side===null&&perim!==null&&base!==null)side=perim/2-base;
            if(shape==='parallelogram'&&side===null&&h!==null&&theta!==null&&Math.sin(theta*Math.PI/180)>0)side=h/Math.sin(theta*Math.PI/180);
            if(shape==='rhombus'&&base===null&&perim!==null){base=perim/4;side=base;}
            if(shape==='rhombus'&&base===null&&area!==null&&h!==null){base=area/h;side=base;}
            if(shape==='rhombus'&&side===null)side=base;
            if(h===null&&area!==null&&base!==null)h=area/base;
            if(theta===null&&h!==null&&side!==null&&h<=side)theta=Math.asin(h/side)*180/Math.PI;
            if(base===null||side===null||theta===null)return insufficient();if(theta<=0||theta>=180||Math.sin(theta*Math.PI/180)*side<=0)throw new Error('Enter a valid interior angle and compatible side and height values.');
            if(h!==null&&h>side+Math.max(.02,side*.02))throw new Error('The entered height cannot be longer than the adjacent side. Add or correct the angle/side values.');
            const vx=side*Math.cos(theta*Math.PI/180),vy=side*Math.sin(theta*Math.PI/180);if(area!==null&&Math.abs(base*vy-area)>Math.max(.02,area*.02))throw new Error('The entered area does not match these side and angle values.');if(perim!==null&&Math.abs(2*(base+side)-perim)>Math.max(.02,perim*.02))throw new Error('The entered perimeter does not match these side values.');if(val('height')!==null&&Math.abs(vy-val('height'))>Math.max(.02,val('height')*.02))throw new Error('Height does not match the entered side and angle.');points=centerPoints([{x:0,y:0},{x:base,y:0},{x:base+vx,y:vy},{x:vx,y:vy}]);
          } else if(shape==='regular-polygon'){
            const n=Number(autoPolygonCount.value)||5;if(n<5||n>10)throw new Error('Choose a regular polygon with 5 to 10 sides.');let side=val('sideA')??val('base'),radius=val('radius'),apothem=val('apothem');
            if(side===null&&perim!==null)side=perim/n;if(side===null&&area!==null&&apothem!==null)side=2*area/(n*apothem);
            if(side===null&&area!==null)side=Math.sqrt(4*area*Math.tan(Math.PI/n)/n);
            if(side===null&&apothem!==null)side=2*apothem*Math.tan(Math.PI/n);
            if(side===null&&radius!==null)side=2*radius*Math.sin(Math.PI/n);
            radius=side!==null?side/(2*Math.sin(Math.PI/n)):null;
            if(val('radius')!==null&&radius!==null&&Math.abs(val('radius')-radius)>Math.max(.02,radius*.02))throw new Error('The entered radius does not match this polygon.');
            if(apothem!==null&&radius!==null&&Math.abs(apothem-radius*Math.cos(Math.PI/n))>Math.max(.02,apothem*.02))throw new Error('The entered apothem does not match this polygon.');
            if(side!==null&&area!==null&&Math.abs(n*side*side/(4*Math.tan(Math.PI/n))-area)>Math.max(.02,area*.02))throw new Error('The entered area does not match this polygon side count and side length.');
            if(side!==null&&perim!==null&&Math.abs(n*side-perim)>Math.max(.02,perim*.02))throw new Error('The entered perimeter does not match this polygon side count and side length.');
            if(radius===null)return insufficient();points=regularPolygonPoints(n,radius);
          } else {
            const equilateral=shape==='equilateral',right=shape==='right-triangle',iso=shape==='isosceles',obtuse=shape==='obtuse-triangle';
            let a=val('sideA'),b=val('sideB'),c=val('sideC'),base=val('base')??a,h=val('height'),hyp=val('hypotenuse'),A=val('angleA'),B=val('angleB'),C=val('angleC');
            if(a===null)a=base;
            if(h===null&&area!==null&&base!==null)h=2*area/base;
            if(equilateral){let side=a??base;if(side===null&&perim!==null)side=perim/3;if(side===null&&area!==null)side=Math.sqrt(4*area/Math.sqrt(3));if(side===null&&h!==null)side=2*h/Math.sqrt(3);if(side===null&&[A,B,C].some(value=>value!==null)){side=20;proportionalOnly=true;}if(side===null)return insufficient();points=[{x:-side/2,y:Math.sqrt(3)*side/6},{x:side/2,y:Math.sqrt(3)*side/6},{x:0,y:-Math.sqrt(3)*side/3}];}
            else if(right){
              if(hyp!==null&&a!==null&&h===null)h=Math.sqrt(Math.max(0,hyp*hyp-a*a));else if(hyp!==null&&h!==null&&a===null)a=Math.sqrt(Math.max(0,hyp*hyp-h*h));
              if(a===null)a=base;if(h===null&&area!==null&&a)h=2*area/a;
              if(A!==null&&(A<=0||A>=90))throw new Error('A right triangle’s entered acute angle must be greater than 0° and less than 90°.');
              if(A!==null&&a!==null&&h===null)h=a*Math.tan(A*Math.PI/180);if(A!==null&&h!==null&&a===null)a=h/Math.tan(A*Math.PI/180);
              if(a===null||h===null)return insufficient();if(a<=0||h<=0||hyp!==null&&hyp<=Math.max(a,h))throw new Error('A right triangle needs two positive legs, or a hypotenuse longer than its known leg.');
              const diagonal=Math.hypot(a,h);if(hyp!==null&&Math.abs(hyp-diagonal)>Math.max(.02,hyp*.02))throw new Error('The hypotenuse does not match the two legs.');
              if(perim!==null&&Math.abs(a+h+diagonal-perim)>Math.max(.02,perim*.02))throw new Error('The entered perimeter does not match these two legs and hypotenuse.');
              points=[{x:-a/2,y:h/2},{x:a/2,y:h/2},{x:a/2,y:-h/2}];
            } else if(iso){
              base=val('base')??a;let equal=val('sideB')??val('sideC')??(specs.base?val('sideA'):null);if(equal===null&&perim!==null&&base!==null)equal=(perim-base)/2;if(equal!==null&&base!==null&&equal<base/2)throw new Error('An isosceles side cannot be shorter than half the base.');if(h===null&&equal!==null&&base!==null)h=Math.sqrt(equal*equal-base*base/4);if(h===null&&area!==null&&base!==null)h=2*area/base;if(h===null&&base!==null&&A!==null&&A<90)h=base/2*Math.tan(A*Math.PI/180);
              if(base===null||h===null)return insufficient();points=[{x:-base/2,y:h/3},{x:base/2,y:h/3},{x:0,y:-2*h/3}];
            } else if(base!==null&&h!==null&&(A!==null||B!==null)){
              if(A!==null&&B!==null&&A+B>=180)throw new Error('The two base angles must add to less than 180°.');
              const fromA=A!==null?h/Math.tan(A*Math.PI/180):null,fromB=B!==null?base-h/Math.tan(B*Math.PI/180):null;
              if(A!==null&&B!==null&&Math.abs(fromA-fromB)>Math.max(.02,base*.02))throw new Error('The base, height, and two base angles do not agree. Check one of these values.');
              const offset=fromA??fromB;if(!Number.isFinite(offset))throw new Error('The entered angle cannot determine a finite triangle shape.');
              points=[{x:-base/2,y:h/3},{x:base/2,y:h/3},{x:-base/2+offset,y:-2*h/3}];
            } else if((h!==null&&base!==null)||(area!==null&&base!==null)||(area!==null&&val('height')!==null)){
              if(base===null&&area!==null&&val('height')!==null){base=2*area/val('height');h=val('height');}
              if(h===null&&area!==null&&base!==null)h=2*area/base;
              if(area!==null&&Math.abs(area-base*h/2)>Math.max(.02,area*.02))throw new Error('Base and height do not match the entered area.');const apexX=obtuse?base*1.25:0;points=[{x:-base/2,y:h/3},{x:base/2,y:h/3},{x:apexX-base/2,y:-2*h/3}];
              proportionalOnly=true;}
            else if(a!==null&&b!==null&&c!==null){points=autoTriangleFromSides(a,b,c);}
            else if(base!==null&&A!==null&&B!==null){if(A+B>=180||A<=0||B<=0)throw new Error('Two triangle angles must be positive and add to less than 180°.');const s=base*Math.sin(A*Math.PI/180)/Math.sin((180-A-B)*Math.PI/180);h=s*Math.sin(B*Math.PI/180);points=[{x:-base/2,y:h/3},{x:base/2,y:h/3},{x:base/2-s*Math.cos(B*Math.PI/180),y:-2*h/3}];}
            else if(base===null&&A!==null&&B!==null){if(A+B>=180||A<=0||B<=0)throw new Error('Two triangle angles must be positive and add to less than 180°.');base=20;const third=180-A-B,s=base*Math.sin(A*Math.PI/180)/Math.sin(third*Math.PI/180),height=s*Math.sin(B*Math.PI/180);points=[{x:-base/2,y:height/3},{x:base/2,y:height/3},{x:base/2-s*Math.cos(B*Math.PI/180),y:-2*height/3}];proportionalOnly=true;}
            else if(area!==null&&base!==null){h=2*area/base;points=[{x:-base/2,y:h/3},{x:base/2,y:h/3},{x:0,y:-2*h/3}];}
            if(!points)return insufficient();
            if(obtuse&&points){const sides=[Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y),Math.hypot(points[2].x-points[1].x,points[2].y-points[1].y),Math.hypot(points[0].x-points[2].x,points[0].y-points[2].y)].sort((x,y)=>x-y);if(sides[2]*sides[2]<=sides[0]*sides[0]+sides[1]*sides[1])throw new Error('These measurements make a non-obtuse triangle. Adjust a side or angle.');}
          }
          const kind=shape==='square'?'square':shape==='rectangle'?'rectangle':shape==='rhombus'?'rhombus':shape==='parallelogram'?'parallelogram':shape;
          if(!proportionalOnly){const areaFromPoints=Math.abs(points.reduce((sum,p,i)=>{const next=points[(i+1)%points.length];return sum+p.x*next.y-next.x*p.y;},0))/2,perimeterFromPoints=points.reduce((sum,p,i)=>{const next=points[(i+1)%points.length];return sum+Math.hypot(next.x-p.x,next.y-p.y);},0);if(area!==null&&Math.abs(areaFromPoints-area)>Math.max(.02,area*.02))throw new Error('The supplied area does not agree with the other measurements.');if(perim!==null&&Math.abs(perimeterFromPoints-perim)>Math.max(.02,perim*.02))throw new Error('The supplied perimeter does not agree with the other measurements.');}
          const angleAt=(index)=>{const p=points[index],a=points[(index+points.length-1)%points.length],b=points[(index+1)%points.length],u={x:a.x-p.x,y:a.y-p.y},v={x:b.x-p.x,y:b.y-p.y},den=Math.hypot(u.x,u.y)*Math.hypot(v.x,v.y);return den?Math.acos(Math.max(-1,Math.min(1,(u.x*v.x+u.y*v.y)/den)))*180/Math.PI:NaN;};
          for(const [index,key] of ['angleA','angleB','angleC'].entries())if(val(key)!==null&&points.length>index&&Math.abs(angleAt(index)-val(key))>1.5)throw new Error('The entered '+key.replace('angle','angle ')+' does not match this shape.');
          let expectedEdges=[];
          if(shape==='square')expectedEdges=[specs.sideA||specs.base,specs.sideB,specs.sideC];
          else if(shape==='rectangle')expectedEdges=[specs.sideA||specs.base,specs.sideB||specs.height];
          else if(shape==='rhombus')expectedEdges=[specs.sideA||specs.base];
          else if(shape==='parallelogram')expectedEdges=[specs.base||specs.sideA,specs.sideB];
          else if(shape==='equilateral')expectedEdges=[specs.sideA||specs.base];
          else if(shape==='isosceles')expectedEdges=[specs.base||specs.sideA,specs.base?specs.sideA:specs.sideB||specs.sideC];
          else if(shape==='right-triangle')expectedEdges=[specs.base||specs.sideA,specs.height||specs.sideB,specs.hypotenuse];
          else if(shape==='triangle'||shape==='obtuse-triangle')expectedEdges=[specs.base||specs.sideA,specs.sideB,specs.sideC];
          else if(shape==='regular-polygon')expectedEdges=[specs.sideA||specs.base];
          for(let index=0;index<expectedEdges.length;index++){const entered=parseDimension(expectedEdges[index]);if(entered&&points[index]){const next=points[(index+1)%points.length],actual=Math.hypot(next.x-points[index].x,next.y-points[index].y);if(Math.abs(actual-entered.value)>Math.max(.02,entered.value*.02))throw new Error('The entered side measurements do not match the other values.');}}
          const schematicFacts=fields.map(([key,value])=>key.replace(/[A-Z]/g,letter=>' '+letter.toLowerCase())+' = '+value);
          const knownTriangleBase=autoNumeric(specs,'base')??autoNumeric(specs,'sideA'),knownTriangleHeight=autoNumeric(specs,'height');
          if(proportionalOnly&&['triangle','obtuse-triangle'].includes(shape)&&knownTriangleBase!==null&&knownTriangleHeight!==null&&autoNumeric(specs,'area','area')===null)schematicFacts.push('Area = '+niceNumber(knownTriangleBase*knownTriangleHeight/2)+' '+unit+'²');
          object=autoPolygonObject(kind,points,specs,unit,proportionalOnly,schematicFacts);
          if(shape==='square')object.edgeValues.fill(specs.sideA||specs.base||'');
          if(shape==='rhombus')object.edgeValues.fill(specs.sideA||specs.base||'');
          if(shape==='equilateral')object.edgeValues.fill(specs.sideA||specs.base||'');
          if(shape==='isosceles'){object.edgeValues[0]=specs.base||specs.sideA||'';object.edgeValues[1]=specs.sideB||specs.sideA||'';object.edgeValues[2]=specs.sideB||specs.sideA||'';}
          if(shape==='right-triangle'){object.edgeValues[0]=specs.base||specs.sideA||'';object.edgeValues[1]=specs.height||specs.sideB||'';object.edgeValues[2]=specs.hypotenuse||'';}
          if(shape==='obtuse-triangle'){object.edgeValues[0]=specs.base||'';object.edgeValues[1]=specs.sideB||'';object.edgeValues[2]=specs.sideC||'';}
          object.autoKind=shape.replace(/-/g,' ');
          if(area!==null)object.areaValue=specs.area;
          if(shape==='equilateral')object.angleValues={0:'60°',1:'60°',2:'60°'};
          for(const [i,key] of ['angleA','angleB','angleC'].entries())if(val(key)!==null)object.angleValues[i]=niceNumber(val(key))+'°';
          return object;
        }
        function updateAutoDrawPreview() {
          if(!autoDrawPreview||!drawingDraft)return;
          const previousDraft=drawingDraft,previousCount=autoPolygonCount.value,previewModel=JSON.parse(JSON.stringify(drawingDraft));
          try{
            drawingDraft=previewModel;const specs=autoSpecsFromForm();sizeCanvasForSpecs(previewModel,specs);const object=buildAutoShape(autoShapeSelect.value,specs);
            previewModel.objects=[object];previewModel.erasures=[];const dimension=Math.max(object.w||0,object.h||0),zoom=Math.max(1,Math.min(100,Math.min(DRAW_W*.72/Math.max(1,dimension),DRAW_H*.72/Math.max(1,object.h||dimension))));setModelView(previewModel,zoom,DRAW_W/2,DRAW_H/2);renderDiagram(autoDrawPreview,previewModel,false);
          }catch(_){
            renderDiagram(autoDrawPreview,{type:'drawing',autoLabel:false,objects:[],erasures:[],canvasSize:'small',unitPx:(DRAW_H-80)/100,view:{zoom:1,cx:DRAW_W/2,cy:DRAW_H/2}},false);
            const message=svgElement('text',{x:DRAW_W/2,y:DRAW_H/2,fill:'#777','font-size':'20','text-anchor':'middle','dominant-baseline':'central'});message.textContent='Enter enough information to preview the shape';autoDrawPreview.append(message);
          }finally{drawingDraft=previousDraft;autoPolygonCount.value=previousCount;}
        }
        function refreshAutoDrawHelp() {
          const shape=autoShapeSelect.value;autoDrawHelp.textContent=AUTO_DRAW_HELP[shape]||'Enter any measurements you know. Leave unknown values blank; variables create a schematic.';
          const allowed=new Set(AUTO_DRAW_FIELDS[shape]||[]);for(const label of autoDrawForm.querySelectorAll('[data-auto-field]'))label.hidden=!allowed.has(label.dataset.autoField);
          document.querySelector('#auto-show-height-control').hidden=!['parallelogram','rhombus','triangle','isosceles','right-triangle','obtuse-triangle'].includes(shape);
          autoPolygonCountRow.hidden=shape!=='regular-polygon';autoDrawFeedback.textContent='';autoDrawFeedback.dataset.error='false';updateAutoDrawPreview();
        }
        function openAutoDraw(existing=null) {
          if(!drawingDraft)return;autoEditingObjectId=existing?.id||null;autoDrawForm.reset();document.querySelector('#auto-length-unit').dataset.previousUnit=document.querySelector('#auto-length-unit').value;autoShapeSelect.value=existing?.autoShape||existing?.autoKind?.toLowerCase().replaceAll(' ','-')||'circle';
          if(![...autoShapeSelect.options].some(option=>option.value===autoShapeSelect.value))autoShapeSelect.value='triangle';
          if(existing?.autoSpecs){for(const [key,value] of Object.entries(existing.autoSpecs)){const input=autoDrawForm.querySelector(`[data-auto-spec="${key}"]`);if(input)input.value=value;}}
          const lengthSelect=document.querySelector('#auto-length-unit'),areaSelect=document.querySelector('#auto-area-unit');
          const unitAliases={millimeter:'mm',millimeters:'mm',centimeter:'cm',centimeters:'cm',meter:'m',meters:'m',kilometer:'km',kilometers:'km',inch:'in',inches:'in',foot:'ft',feet:'ft'},storedLengthUnit=unitAliases[existing?.autoUnit]||existing?.autoUnit;
          if(storedLengthUnit&&[...lengthSelect.options].some(option=>option.value===storedLengthUnit)){lengthSelect.value=storedLengthUnit;areaSelect.value=storedLengthUnit+'²';}
          if(existing?.autoAngleUnit)document.querySelector('#auto-angle-unit').value=existing.autoAngleUnit;
          const areaDimension=parseDimension(existing?.autoSpecs?.area,'area');if(areaDimension&&[...areaSelect.options].some(option=>option.value===areaDimension.unit))areaSelect.value=areaDimension.unit;
          lengthSelect.dataset.previousUnit=lengthSelect.value;areaSelect.dataset.previousUnit=areaSelect.value;document.querySelector('#auto-angle-unit').dataset.previousUnit=document.querySelector('#auto-angle-unit').value;
          const aliases={rectangle:{sideA:'base',sideB:'height'},square:{sideA:'base'},parallelogram:{base:'sideA'},rhombus:{sideA:'base'},triangle:{base:'sideA'},isosceles:{base:'sideA'},'right-triangle':{base:'sideA',height:'sideB'},'obtuse-triangle':{base:'sideA'},equilateral:{sideA:'base'},'regular-polygon':{sideA:'base'}}[autoShapeSelect.value]||{};
          for(const [target,legacy] of Object.entries(aliases)){const input=autoDrawForm.querySelector(`[data-auto-spec="${target}"]`),oldValue=existing?.autoSpecs?.[legacy];if(input&&!input.value&&oldValue)input.value=oldValue;}
          document.querySelector('#auto-show-height').checked=existing?.autoSpecs?.showHeight==='true'||Boolean(existing?.heightSegment);
          document.querySelector('#auto-shape-catalog').hidden=Boolean(existing);
          document.querySelector('#auto-shape-details').hidden=!existing;
          autoDrawForm.querySelector('[type="submit"]').disabled=!existing;
          document.querySelector('#auto-draw-title').textContent=existing?'Edit Auto Draw measurements':'Auto draw a shape';
          autoDrawForm.querySelector('[type="submit"]').textContent=existing?'Update shape':'Create shape';
          autoPolygonCount.value=existing?.autoSpecs?.sides||'5';refreshAutoDrawHelp();autoDrawDialog.showModal();requestAnimationFrame(updateAutoDrawPreview);
        }
        function createAutoDrawing() {
          const shape=autoShapeSelect.value,specs=autoSpecsFromForm(),previousDraft=drawingDraft,candidate=JSON.parse(JSON.stringify(drawingDraft));let object;
          try{drawingDraft=candidate;sizeCanvasForSpecs(candidate,specs);object=buildAutoShape(shape,specs);}
          catch(error){drawingDraft=previousDraft;autoDrawFeedback.textContent=error.message||'Those measurements do not determine a valid shape.';autoDrawFeedback.dataset.error='true';return;}
          const previous=autoEditingObjectId?candidate.objects.find(item=>item.id===autoEditingObjectId):null;
          object.defaultAutoSpecs=previous?.defaultAutoSpecs||previous?.autoSpecs||JSON.parse(JSON.stringify(specs));object.autoAngleUnit=document.querySelector('#auto-angle-unit').value;
          if(previous){object.id=previous.id;object.cx=previous.cx;object.cy=previous.cy;object.rotation=previous.rotation||0;object.vertexLabels=previous.vertexLabels||object.vertexLabels;object.customLabels=previous.customLabels||{};candidate.objects=candidate.objects.map(item=>item.id===previous.id?object:item);}
          else candidate.objects.push(object);
          drawingDraft=previousDraft;pushDrawingUndo();drawingDraft=candidate;
          selectedObjectId=object.id;selectedObjectIds=new Set([object.id]);selectedShapeType=null;autoEditingObjectId=null;
          fitModelToObjects(drawingDraft);updateCanvasControls();updateDrawingReadout();
          document.querySelector('#draw-status').textContent=object.schematic?'Added a schematic, not-to-scale '+object.autoKind+'.':'Added a measured '+object.autoKind+'.';autoDrawDialog.close();
        }

        /* --- Auto Draw workspace (note-level shapes) --- */
        const autoDrawEngine = () => AUTO_DRAW_ENGINE;
        const autoDrawDef = shapeId => autoDrawEngine()?.SHAPE_BY_ID?.[shapeId] || null;
        const autoDrawFieldDef = key => autoDrawEngine()?.FIELDS?.[key] || { label: key, kind: 'text' };
        const autoDrawHasMeasurements = tab => Boolean(tab && Object.entries(tab.specs || {}).some(([key, value]) => key !== 'sides' && String(value || '').trim()));
        function autoDrawActiveTab() { return autoDrawTabs.find(tab => tab.id === autoDrawActiveTabId) || null; }
        function autoDrawShapeTitle(tab, allTabs = autoDrawTabs) {
          const def = autoDrawDef(tab?.shapeId); if (!def) return 'Shape';
          const same = allTabs.filter(item => item.shapeId === tab.shapeId);
          if (same.length < 2) return def.name;
          return def.name + ' ' + (same.indexOf(tab) + 1);
        }
        function autoDrawTabTitle(tab) { return autoDrawShapeTitle(tab, autoDrawTabs); }
        function autoDrawReserveTabId(id) {
          const match = /^autodraw-tab-(\d+)$/.exec(String(id || ''));
          if (match) autoDrawTabCounter = Math.max(autoDrawTabCounter, Number(match[1]));
        }
        function autoDrawCreateTab(shapeId, values = {}) {
          const def = autoDrawDef(shapeId);
          const specs = { ...(values.specs || {}) };
          if (def?.fields.includes('sides') && !specs.sides) specs.sides = '5';
          let id = values.id && !autoDrawTabs.some(tab => tab.id === values.id) ? String(values.id) : '';
          if (!id) id = 'autodraw-tab-' + (++autoDrawTabCounter);
          autoDrawReserveTabId(id);
          return {
            id,
            shapeId,
            specs,
            lengthUnit: values.lengthUnit || 'cm',
            areaUnit: values.areaUnit || autoDrawEngine()?.areaUnitFor(values.lengthUnit || 'cm') || 'cm²',
            showVertex: values.showVertex !== false,
            showSide: Boolean(values.showSide),
            showAngle: Boolean(values.showAngle),
            offset: values.offset ? { x: Number(values.offset.x) || 0, y: Number(values.offset.y) || 0 } : null,
            placed: values.placed !== undefined ? Boolean(values.placed) : Boolean(values.offset)
          };
        }
        function autoDrawBuild(tab) {
          if (!tab || !autoDrawEngine()) return { status: 'blank' };
          return autoDrawEngine().buildShape(tab.shapeId, tab.specs, { lengthUnit: tab.lengthUnit, areaUnit: tab.areaUnit });
        }
        function autoDrawUnitScale(tab) {
          return autoDrawEngine()?.convertLength(1, tab?.lengthUnit || 'cm', 'cm') || 1;
        }
        function autoDrawRegistryReset(labels = null) {
          const ownLabels = labels && typeof labels === 'object' ? { ...labels } : {};
          let nextIndex = 0;
          for (const value of Object.values(ownLabels)) nextIndex = Math.max(nextIndex, Number(value) + 1);
          autoDrawVertexRegistry = { ownLabels, nextIndex };
        }
        function autoDrawRegistrySnapshot() {
          const ids = new Set(autoDrawTabs.map(tab => tab.id));
          return Object.fromEntries(Object.entries(autoDrawVertexRegistry.ownLabels).filter(([key]) => ids.has(key.slice(0, key.lastIndexOf(':')))));
        }
        function autoDrawEntryCanvasBounds(entry) {
          const scale = autoDrawUnitScale(entry.tab), bounds = entry.shape.bounds;
          return { minX: bounds.minX * scale + entry.offset.x, minY: bounds.minY * scale + entry.offset.y, maxX: bounds.maxX * scale + entry.offset.x, maxY: bounds.maxY * scale + entry.offset.y };
        }
        function autoDrawShapeView(entry, view) {
          return { ...view, scale: view.scale * autoDrawUnitScale(entry.tab) };
        }
        function autoDrawTranslatedShape(shape, offset) {
          const dx = Number(offset?.x) || 0, dy = Number(offset?.y) || 0;
          const move = point => point ? { x: point.x + dx, y: point.y + dy } : point;
          const translatePart = part => {
            const next = { ...part };
            if (part.points) next.points = part.points.map(move);
            if (part.a) next.a = move(part.a);
            if (part.b) next.b = move(part.b);
            if (part.cx != null) next.cx = part.cx + dx;
            if (part.cy != null) next.cy = part.cy + dy;
            return next;
          };
          const bounds = shape.bounds ? { minX: shape.bounds.minX + dx, minY: shape.bounds.minY + dy, maxX: shape.bounds.maxX + dx, maxY: shape.bounds.maxY + dy, width: shape.bounds.width, height: shape.bounds.height } : null;
          const heightSegment = shape.heightSegment ? { ...shape.heightSegment, start: move(shape.heightSegment.start), end: move(shape.heightSegment.end) } : null;
          return {
            ...shape,
            parts: (shape.parts || []).map(translatePart),
            vertices: (shape.vertices || []).map(move),
            guides: (shape.guides || []).map(guide => ({ ...guide, a: move(guide.a), b: move(guide.b) })),
            angles: (shape.angles || []).map(angle => ({ ...angle, vertex: move(angle.vertex), a: move(angle.a), b: move(angle.b) })),
            center: shape.center ? move(shape.center) : shape.center,
            heightSegment,
            bounds
          };
        }
        function autoDrawCanvasPoint(point, unitScale, offset) {
          return { x: point.x * unitScale + offset.x, y: point.y * unitScale + offset.y };
        }
        function autoDrawShapeEdges(entry) {
          const unitScale = autoDrawUnitScale(entry.tab), offset = entry.offset, edges = [];
          const add = (a, b, kind) => { if (a && b && Math.hypot(b.x - a.x, b.y - a.y) > 1e-9) edges.push({ a, b, kind, shapeId: entry.tab.id }); };
          for (const part of entry.shape.parts || []) {
            if (part.points?.length) {
              const points = part.points.map(point => autoDrawCanvasPoint(point, unitScale, offset));
              for (let index = 0; index < points.length - 1; index++) add(points[index], points[index + 1], 'outline');
              if (part.closed) add(points[points.length - 1], points[0], 'outline');
            } else if (part.type === 'line') {
              add(autoDrawCanvasPoint(part.a, unitScale, offset), autoDrawCanvasPoint(part.b, unitScale, offset), 'outline');
            } else if (part.type === 'arc') {
              const points = (part.points || []).map(point => autoDrawCanvasPoint(point, unitScale, offset));
              for (let index = 0; index < points.length - 1; index++) add(points[index], points[index + 1], 'outline');
            } else if (part.type === 'circle') {
              const center = autoDrawCanvasPoint({ x: part.cx, y: part.cy }, unitScale, offset), radius = part.r * unitScale;
              for (let index = 0; index < 48; index++) {
                const angleA = index / 48 * Math.PI * 2, angleB = (index + 1) / 48 * Math.PI * 2;
                add({ x: center.x + Math.cos(angleA) * radius, y: center.y + Math.sin(angleA) * radius }, { x: center.x + Math.cos(angleB) * radius, y: center.y + Math.sin(angleB) * radius }, 'outline');
              }
            }
          }
          for (const guide of entry.shape.guides || []) {
            if (guide.invisible) continue;
            add(autoDrawCanvasPoint(guide.a, unitScale, offset), autoDrawCanvasPoint(guide.b, unitScale, offset), 'guide');
          }
          return edges;
        }
        function autoDrawSceneGeometry(entries, view, registry) {
          const engine = autoDrawEngine(); if (!engine) return { points: [], edges: [], clusters: [], labelByKey: {} };
          const points = [], edges = [];
          for (const entry of entries) {
            const unitScale = autoDrawUnitScale(entry.tab), offset = entry.offset;
            (entry.shape.vertices || []).forEach((vertex, vertexIndex) => points.push({ key: entry.tab.id + ':' + vertexIndex, shapeId: entry.tab.id, vertexIndex, point: autoDrawCanvasPoint(vertex, unitScale, offset) }));
            edges.push(...autoDrawShapeEdges(entry));
          }
          const tolerance = AUTO_DRAW_MERGE_TOLERANCE_PX / Math.max(1e-6, view.scale);
          const result = engine.buildVertexLabelRegistry(points, { tolerance, ownLabels: registry.ownLabels, nextIndex: registry.nextIndex, edges: edges.filter(edge => edge.kind === 'outline'), sequence: autoDrawLabelSequence() });
          registry.ownLabels = result.ownLabels; registry.nextIndex = result.nextIndex;
          const labelByKey = {};
          for (const cluster of result.clusters) for (const key of cluster.memberKeys) labelByKey[key] = cluster;
          return { points, edges, clusters: result.clusters, labelByKey };
        }
        function autoDrawSceneObstacles(scene, view) {
          const engine = autoDrawEngine(); if (!engine) return [];
          return scene.edges.map(edge => [engine.project(edge.a, view), engine.project(edge.b, view)]);
        }
        function autoDrawPlaceNewShape(tab, shape) {
          const others = [];
          for (const other of autoDrawTabs) {
            if (other.id === tab.id) continue;
            const result = autoDrawBuild(other);
            if (result.status !== 'ok' || !other.offset) continue;
            others.push(autoDrawEntryCanvasBounds({ tab: other, shape: result.shape, offset: other.offset }));
          }
          const scale = autoDrawUnitScale(tab);
          const shapeBounds = { minX: shape.bounds.minX * scale, minY: shape.bounds.minY * scale, maxX: shape.bounds.maxX * scale, maxY: shape.bounds.maxY * scale };
          if (!others.length) return { x: 0, y: 0 };
          const minX = Math.min(...others.map(item => item.minX)), minY = Math.min(...others.map(item => item.minY));
          const maxX = Math.max(...others.map(item => item.maxX)), maxY = Math.max(...others.map(item => item.maxY));
          const occupiedWidth = Math.max(1, maxX - minX), occupiedHeight = Math.max(1, maxY - minY);
          const gap = Math.max(1, Math.min(10, Math.max(occupiedWidth, occupiedHeight) * .12));
          if (occupiedWidth <= occupiedHeight * 1.8) {
            return { x: maxX + gap - shapeBounds.minX, y: (minY + maxY) / 2 - (shapeBounds.minY + shapeBounds.maxY) / 2 };
          }
          return { x: (minX + maxX) / 2 - (shapeBounds.minX + shapeBounds.maxX) / 2, y: maxY + gap - shapeBounds.minY };
        }
        function autoDrawEnsurePlacements() {
          for (const tab of autoDrawTabs) {
            const result = autoDrawBuild(tab);
            if (result.status !== 'ok') continue;
            if (!tab.placed || !tab.offset) { tab.offset = autoDrawPlaceNewShape(tab, result.shape); tab.placed = true; }
          }
        }
        function autoDrawDefinedEntries() {
          autoDrawEnsurePlacements();
          return autoDrawTabs.map(tab => {
            const result = autoDrawBuild(tab);
            return result.status === 'ok' ? { tab, shape: result.shape, offset: tab.offset || { x: 0, y: 0 } } : null;
          }).filter(Boolean);
        }
        function autoDrawCombinedBounds(entries) {
          if (!entries.length) return { minX: -1, minY: -1, maxX: 1, maxY: 1, width: 2, height: 2 };
          const bounds = entries.map(autoDrawEntryCanvasBounds);
          const minX = Math.min(...bounds.map(item => item.minX)), minY = Math.min(...bounds.map(item => item.minY));
          const maxX = Math.max(...bounds.map(item => item.maxX)), maxY = Math.max(...bounds.map(item => item.maxY));
          return { minX, minY, maxX, maxY, width: Math.max(1e-9, maxX - minX), height: Math.max(1e-9, maxY - minY) };
        }
        function autoDrawGetView(width, height, entries = autoDrawDefinedEntries()) {
          const shapeCount = entries.length;
          if (autoDrawView && autoDrawView.width === width && autoDrawView.height === height && autoDrawView.shapeCount === shapeCount) return autoDrawView;
          const bounds = autoDrawCombinedBounds(entries);
          let view = autoDrawEngine().computeView(bounds, width, height, 90);
          const zoom = Math.max(.25, Math.min(4, autoDrawWorkspaceZoom));
          if (zoom !== 1) {
            const scale = view.scale * zoom;
            const centerX = (bounds.minX + bounds.maxX) / 2, centerY = (bounds.minY + bounds.maxY) / 2;
            view = { ...view, scale, ox: width / 2 - centerX * scale, oy: height / 2 - centerY * scale };
          }
          autoDrawView = { ...view, width, height, shapeCount };
          return autoDrawView;
        }
        function autoDrawMathMarkup(latex) {
          const mathLive = globalThis.MathLive;
          if (mathLive?.convertLatexToMarkup) {
            try { return mathLive.convertLatexToMarkup(String(latex || '')); } catch (_) {}
          }
          return '<span>' + String(latex || '').replace(/\\angle/g, '∠').replace(/\^?\\circ/g, '°').replace(/[\\{}]/g, '') + '</span>';
        }
        function autoDrawMeasurementsInto(container, shape) {
          container.replaceChildren();
          if (!shape?.measurements) return;
          for (const [title, items] of [['Sides', shape.measurements.sides], ['Angles', shape.measurements.angles], ['Other', shape.measurements.other]]) {
            if (!items?.length) continue;
            const section = document.createElement('section'); section.className = 'auto-measure-section';
            const heading = document.createElement('h3'); heading.textContent = title; section.append(heading);
            for (const item of items) {
              const row = document.createElement('div'); row.className = 'auto-measure-row';
              const label = document.createElement('span'); label.textContent = item.label + ' = ';
              const value = document.createElement('span'); value.textContent = item.value;
              row.append(label, value); section.append(row);
            }
            container.append(section);
          }
        }
        function autoDrawTabIsSingle() { return autoDrawTabs.length === 1; }
        function renderAutoDrawTabs() {
          autoDrawTabsElement.replaceChildren();
          for (const tab of autoDrawTabs) {
            const titleText = autoDrawTabTitle(tab);
            const item = document.createElement('div'); item.className = 'auto-draw-tab'; item.dataset.tabId = tab.id;
            const selected = tab.id === autoDrawActiveTabId; item.setAttribute('aria-selected', String(selected)); item.setAttribute('role', 'tab');
            const switchButton = document.createElement('button'); switchButton.type = 'button'; switchButton.className = 'auto-draw-tab-switch'; switchButton.textContent = titleText; switchButton.title = titleText; switchButton.setAttribute('aria-label', 'Open ' + titleText);
            switchButton.addEventListener('click', () => { autoDrawActiveTabId = tab.id; renderAutoDrawWorkspace(); });
            const close = document.createElement('button'); close.type = 'button'; close.className = 'auto-draw-tab-close'; close.textContent = '×'; close.setAttribute('aria-label', 'Close ' + titleText); close.title = 'Close ' + titleText;
            close.addEventListener('click', event => { event.stopPropagation(); closeAutoDrawTab(tab.id); });
            item.append(switchButton, close); autoDrawTabsElement.append(item);
          }
          const selectedElement = autoDrawTabsElement.querySelector('[aria-selected="true"]');
          if (selectedElement) {
            const left = selectedElement.offsetLeft, right = left + selectedElement.offsetWidth;
            if (left < autoDrawTabsElement.scrollLeft) autoDrawTabsElement.scrollLeft = left;
            else if (right > autoDrawTabsElement.scrollLeft + autoDrawTabsElement.clientWidth) autoDrawTabsElement.scrollLeft = right - autoDrawTabsElement.clientWidth;
          }
          const atLimit = autoDrawTabs.length >= AUTO_DRAW_MAX_TABS;
          autoDrawNewTab.disabled = atLimit;
          autoDrawNewTab.title = atLimit ? 'Maximum 10 shape tabs. Close one to add another.' : 'New shape tab';
          autoDrawTabLimit.hidden = !atLimit;
        }
        function renderAutoDrawFields() {
          autoDrawDimensionFields.replaceChildren();
          const tab = autoDrawActiveTab();
          if (!tab) return;
          const def = autoDrawDef(tab.shapeId); if (!def) return;
          // Angles alone can define a shape up to scale: give it a default side.
          const seedLengthForAngles = () => {
            if (autoDrawBuild(tab).status === 'ok') return;
            const lengthKeys = def.fields.filter(key => autoDrawFieldDef(key).kind === 'length');
            const angleKeys = def.fields.filter(key => autoDrawFieldDef(key).kind === 'angle');
            const hasAngle = angleKeys.some(key => String(tab.specs[key] || '').trim());
            const hasLength = lengthKeys.some(key => String(tab.specs[key] || '').trim());
            if (hasAngle && !hasLength && lengthKeys.length) tab.specs[lengthKeys[0]] = '5';
          };
          const addSpecRow = (key, derived = null) => {
            const fieldDef = autoDrawFieldDef(key);
            const row = document.createElement('label');
            row.className = 'auto-draw-measure-input-row is-spec';
            const caption = document.createElement('span'); caption.className = 'auto-draw-measure-label'; caption.textContent = fieldDef.label;
            const input = document.createElement('math-field');
            input.className = 'auto-draw-measure-input';
            input.setAttribute('math-virtual-keyboard-policy', 'manual');
            input.setAttribute('virtual-keyboard-mode', 'off');
            input.setAttribute('smart-mode', '');
            input.setAttribute('aria-label', fieldDef.label);
            let suffix = '';
            if (derived) {
              // Fill the row with the value the engine computed for this shape
              // (area, height, radius, ...), while keeping it editable.
              const match = String(derived.value || '').match(/^([-+]?[\d.]+(?:[eE][-+]?\d+)?)\s*(.*)$/);
              if (match) { suffix = match[2] || ''; input.value = tab.specs[key] || match[1]; }
            }
            if (!input.value) input.value = tab.specs[key] || '';
            input.addEventListener('input', () => {
              tab.specs[key] = input.value;
              autoDrawCheckActiveFit = true;
              seedLengthForAngles();
              updateAutoDrawWorkspacePreview();
            });
            input.addEventListener('change', () => { window.setTimeout(() => { if (autoDrawBuild(tab).status === 'ok') renderAutoDrawFields(); }, 0); });
            row.append(caption, input);
            if (suffix) { const unit = document.createElement('span'); unit.className = 'auto-draw-measure-unit'; unit.textContent = suffix; row.append(unit); }
            autoDrawDimensionFields.append(row);
          };
          const result = autoDrawBuild(tab);
          if (result.status !== 'ok') {
            // Before the shape is solvable there are no measurements yet, so
            // fall back to the definition's own inputs.
            for (const key of def.fields) {
              if (autoDrawFieldDef(key).kind === 'coordinates') continue;
              addSpecRow(key);
            }
            return;
          }
          const shape = result.shape;
          const sequence = autoDrawLabelSequence();
          const letter = index => sequence[((Number(index) || 0) % sequence.length + sequence.length) % sequence.length];
          const lengthFields = def.fields.filter(key => autoDrawFieldDef(key).kind === 'length');
          const sideLike = lengthFields.filter(key => /^side[A-Z]?$/i.test(key));
          const edgePick = index => {
            if (sideLike.length > 1 && sideLike.length === (shape.sides || []).length) return sideLike[index];
            if (sideLike.length === 1) return sideLike[0];
            return lengthFields[0] || null;
          };
          const angleFields = def.fields.filter(key => autoDrawFieldDef(key).kind === 'angle');
          const anglePick = index => {
            if (angleFields.length > 1 && angleFields.length === (shape.angles || []).length) return angleFields[index];
            return angleFields[0] || null;
          };
          const usedSpecs = new Set();
          const addRow = ({ label, value, suffix = '', specKey = null, kind = 'length' }) => {
            if (specKey) usedSpecs.add(specKey);
            const row = document.createElement('label');
            row.className = `auto-draw-measure-input-row is-${kind}`;
            const caption = document.createElement('span'); caption.className = 'auto-draw-measure-label'; caption.textContent = label;
            const input = document.createElement('math-field');
            input.className = 'auto-draw-measure-input';
            input.setAttribute('math-virtual-keyboard-policy', 'manual');
            input.setAttribute('virtual-keyboard-mode', 'off');
            input.setAttribute('smart-mode', '');
            input.setAttribute('aria-label', `${label} ${kind === 'angle' ? 'angle in degrees' : 'length'}`);
            input.value = Number.isFinite(value) ? String(Number(value.toFixed(4))) : '';
            if (!specKey) {
              input.setAttribute('read-only', '');
              row.title = 'This value is derived from the shape definition.';
            } else {
              input.addEventListener('input', () => {
                const parsed = Number(String(input.value || '').replace(/[^0-9.eE+-]/g, ''));
                if (!Number.isFinite(parsed)) return;
                tab.specs[specKey] = String(parsed);
                autoDrawCheckActiveFit = true;
                updateAutoDrawWorkspacePreview();
              });
            }
            row.append(caption, input);
            if (suffix) { const unit = document.createElement('span'); unit.className = 'auto-draw-measure-unit'; unit.textContent = suffix; row.append(unit); }
            autoDrawDimensionFields.append(row);
          };
          (shape.sides || []).forEach((side, index) => {
            if (side.a == null || side.b == null) return;
            const a = shape.vertices[side.a], b = shape.vertices[side.b];
            if (!a || !b) return;
            addRow({ label: `${letter(side.a)}${letter(side.b)}`, value: Math.hypot(b.x - a.x, b.y - a.y), suffix: tab.lengthUnit, specKey: edgePick(index) });
          });
          (shape.angles || []).forEach((angle, index) => {
            addRow({ label: `∠${letter(angle.vertexIndex ?? index)}`, value: Number(angle.degrees), suffix: '°', specKey: anglePick(index), kind: 'angle' });
          });
          // Every spec the shape didn't expose as a side/angle still gets one
          // thin input row (radius, area, height, sides count, ...).
          for (const key of def.fields) {
            if (usedSpecs.has(key)) continue;
            if (autoDrawFieldDef(key).kind === 'coordinates') continue;
            const fieldDef = autoDrawFieldDef(key);
            const derived = (shape.other || []).find(item => String(item.label || '').toLowerCase().startsWith(String(fieldDef.label || '').toLowerCase()));
            addSpecRow(key, derived || null);
          }
        }
        function syncAutoDrawSidebar() {
          const tab = autoDrawActiveTab(), def = autoDrawDef(tab?.shapeId), single = autoDrawTabIsSingle();
          autoDrawShapeName.textContent = def?.name || 'Choose a shape';
          autoDrawShapeCategory.textContent = def ? (autoDrawEngine()?.CATEGORIES.find(item => item.id === def.category)?.name || '') : '';
          autoDrawLengthUnit.value = tab?.lengthUnit || 'cm';
          autoDrawAreaUnit.value = tab?.areaUnit || 'cm²';
          autoDrawShowVertex.checked = tab ? tab.showVertex : true;
          autoDrawShowSide.checked = Boolean(tab?.showSide && single);
          autoDrawShowAngle.checked = Boolean(tab?.showAngle && single);
          autoDrawShowSide.disabled = !single; autoDrawShowAngle.disabled = !single;
          for (const input of [autoDrawShowVertex, autoDrawShowSide, autoDrawShowAngle]) input.dispatchEvent(new Event('glisse-sync'));
          autoDrawSideLabelRow.title = single ? '' : 'Available with one shape tab.';
          autoDrawAngleLabelRow.title = single ? '' : 'Available with one shape tab.';
          autoDrawLabelLimitNote.hidden = single;
        }
        function renderAutoDrawWorkspace() {
          renderAutoDrawTabs(); syncAutoDrawSidebar(); renderAutoDrawFields();
          updateAutoDrawWorkspacePreview();
        }
        function updateAutoDrawWorkspacePreview() {
          const tab = autoDrawActiveTab();
          autoDrawMeasurements.replaceChildren();
          autoDrawError.textContent = '';
          let activeMessage = '';
          if (tab) {
            const result = autoDrawBuild(tab), def = autoDrawDef(tab.shapeId);
            if (result.status === 'ok') autoDrawMeasurementsInto(autoDrawMeasurements, result.shape);
            else if (result.status === 'error') autoDrawError.textContent = result.message || 'Those dimensions do not make a valid shape.';
            else activeMessage = result.status === 'incomplete' ? result.message : 'Enter dimensions to draw ' + (def?.name || 'a shape') + '.';
          }
          renderAutoDrawWorkspaceCanvas();
          const hasDefinedShape = autoDrawTabs.some(item => autoDrawBuild(item).status === 'ok');
          if (!autoDrawTabs.length) {
            autoDrawEmpty.hidden = false; autoDrawEmpty.textContent = 'Choose + to add a shape tab.';
          } else if (!hasDefinedShape && !autoDrawError.textContent) {
            autoDrawEmpty.hidden = false; autoDrawEmpty.textContent = activeMessage || 'Enter dimensions to draw a shape.';
          } else {
            autoDrawEmpty.hidden = true;
          }
          autoDrawAddNote.disabled = !autoDrawTabs.some(autoDrawHasMeasurements);
        }
        function autoDrawWorkspaceSize() {
          const rect = autoDrawCanvas.parentElement?.getBoundingClientRect();
          return { width: Math.max(260, rect?.width || 1000), height: Math.max(220, rect?.height || 600) };
        }
        function renderAutoDrawWorkspaceCanvas() {
          const { width, height } = autoDrawWorkspaceSize();
          autoDrawZoomValue.value = autoDrawZoomValue.textContent = Math.round(Math.max(.25, Math.min(4, autoDrawWorkspaceZoom)) * 100) + '%';
          autoDrawCanvas.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
          autoDrawCanvas.replaceChildren();
          autoDrawLabelLayer.replaceChildren();
          const entries = autoDrawDefinedEntries();
          if (!entries.length) return;
          let view = autoDrawGetView(width, height, entries);
          if (autoDrawCheckActiveFit) {
            autoDrawCheckActiveFit = false;
            const activeEntry = entries.find(entry => entry.tab.id === autoDrawActiveTabId);
            if (activeEntry && autoDrawWorkspaceZoom === 1) {
              const bounds = autoDrawEntryCanvasBounds(activeEntry);
              const left = bounds.minX * view.scale + view.ox, right = bounds.maxX * view.scale + view.ox;
              const top = bounds.minY * view.scale + view.oy, bottom = bounds.maxY * view.scale + view.oy;
              if (left < 8 || top < 8 || right > width - 8 || bottom > height - 8) {
                autoDrawView = null;
                view = autoDrawGetView(width, height, entries);
              }
            }
          }
          autoDrawRenderScene(autoDrawCanvas, autoDrawLabelLayer, entries, view, {
            registry: autoDrawVertexRegistry,
            selectedId: autoDrawActiveTabId,
            single: autoDrawTabIsSingle(),
            reserved: [{ left: 6, top: height - 60, right: 250, bottom: height - 6 }],
            snap: autoDrawDrag?.snap || null
          });
        }
        function autoDrawPath(points) { return points.map((point, index) => (index ? 'L' : 'M') + ' ' + point.x + ' ' + point.y).join(' '); }
        function autoDrawAngleArc(points, vertex, a, b, degrees, radius) {
          const u = { x: a.x - vertex.x, y: a.y - vertex.y }, v = { x: b.x - vertex.x, y: b.y - vertex.y };
          const start = Math.atan2(u.y, u.x), end = Math.atan2(v.y, v.x);
          let delta = end - start;
          while (delta <= -Math.PI) delta += Math.PI * 2;
          while (delta > Math.PI) delta -= Math.PI * 2;
          const sweep = degrees > 180 ? delta - Math.sign(delta || 1) * Math.PI * 2 : delta;
          const steps = Math.max(8, Math.round(Math.abs(sweep) / (Math.PI / 36)));
          points.push({ x: vertex.x + Math.cos(start) * radius, y: vertex.y + Math.sin(start) * radius });
          for (let i = 1; i <= steps; i++) {
            const angle = start + sweep * i / steps;
            points.push({ x: vertex.x + Math.cos(angle) * radius, y: vertex.y + Math.sin(angle) * radius });
          }
        }
        function paintAutoShape(svg, labelLayer, shape, width, height, options = {}) {
          const engine = autoDrawEngine(); if (!engine || !shape) return null;
          const padding = options.padding || 58;
          let view = engine.computeView(shape.bounds, width, height, padding);
          const zoom = Math.max(.1, Math.min(10, Number(options.zoom) || 1));
          if (zoom !== 1) {
            const scale = view.scale * zoom;
            const centerX = (shape.bounds.minX + shape.bounds.maxX) / 2, centerY = (shape.bounds.minY + shape.bounds.maxY) / 2;
            view = { ...view, scale, ox: width / 2 - centerX * scale, oy: height / 2 - centerY * scale };
          }
          svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
          return paintAutoShapeWithView(svg, labelLayer, shape, view, options, true);
        }
        function paintAutoShapeWithView(svg, labelLayer, shape, view, options = {}, clear = true) {
          const engine = autoDrawEngine(); if (!engine || !shape) return null;
          if (clear) {
            svg.replaceChildren();
            if (labelLayer) labelLayer.replaceChildren();
          }
          const project = point => engine.project(point, view);
          for (const part of shape.parts || []) {
            if (part.points?.length) {
              const points = part.points.map(project);
              const path = svgElement('path', { d: autoDrawPath(points) + (part.closed ? ' Z' : '') });
              path.setAttribute('class', part.role === 'sector' ? 'auto-draw-shape-fill' : 'auto-draw-shape-stroke');
              svg.append(path);
            } else if (part.type === 'circle') {
              const center = project({ x: part.cx, y: part.cy });
              svg.append(svgElement('circle', { cx: center.x, cy: center.y, r: part.r * view.scale, class: 'auto-draw-shape-stroke' }));
            } else if (part.type === 'arc') {
              const points = (part.points || []).map(project);
              if (points.length) svg.append(svgElement('path', { d: autoDrawPath(points), class: 'auto-draw-shape-stroke' }));
            } else if (part.type === 'line') {
              const a = project(part.a), b = project(part.b);
              svg.append(svgElement('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'auto-draw-shape-stroke' }));
            }
          }
          const shouldDrawGuide = guide => options.drawGuides !== false && (options.side || ['sector', 'arc'].includes(shape.kind));
          const samePoint = (a, b) => Math.hypot((a?.x || 0) - (b?.x || 0), (a?.y || 0) - (b?.y || 0)) < 1e-6;
          for (const guide of shape.guides || []) {
            if (guide.invisible || !shouldDrawGuide(guide)) continue;
            const duplicated = (shape.parts || []).some(part => part.type === 'line' && ((samePoint(part.a, guide.a) && samePoint(part.b, guide.b)) || (samePoint(part.a, guide.b) && samePoint(part.b, guide.a))));
            if (duplicated) continue;
            const a = project(guide.a), b = project(guide.b);
            svg.append(svgElement('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'auto-draw-guide' }));
          }
          if (options.drawAngleArcs !== false) for (const angle of shape.angles || []) {
            let vertex, a, b;
            if (angle.vertexIndex != null) {
              vertex = project(shape.vertices[angle.vertexIndex], view);
              a = project(shape.vertices[(angle.vertexIndex + shape.vertices.length - 1) % shape.vertices.length], view);
              b = project(shape.vertices[(angle.vertexIndex + 1) % shape.vertices.length], view);
            } else {
              vertex = project(angle.vertex, view); a = project(angle.a, view); b = project(angle.b, view);
            }
            const shortest = Math.min(Math.hypot(a.x - vertex.x, a.y - vertex.y), Math.hypot(b.x - vertex.x, b.y - vertex.y));
            const radius = Math.max(14, Math.min(46, shortest * .24));
            const points = [];
            autoDrawAngleArc(points, vertex, a, b, angle.degrees, radius);
            if (points.length > 1) svg.append(svgElement('path', { d: autoDrawPath(points), class: 'auto-draw-angle-arc' }));
          }
          if (options.vertex !== false) {
            for (const vertex of shape.vertices || []) {
              const point = project(vertex);
              svg.append(svgElement('circle', { cx: point.x, cy: point.y, r: 2.6, class: 'auto-draw-vertex-dot' }));
            }
          }
          if (!labelLayer) return null;
          const layout = engine.layoutLabels(shape, view, { vertex: options.vertex !== false, side: Boolean(options.side), angle: Boolean(options.angle), fontSize: options.fontSize || 15, reserved: options.reserved || [], occupied: options.occupied || [] });
          for (const label of layout.labels) {
            const div = document.createElement('div');
            div.className = 'auto-draw-label auto-draw-label-' + label.kind;
            div.style.left = label.x + 'px'; div.style.top = label.y + 'px';
            div.style.transform = 'translate(-50%,-50%)' + (label.rotation ? ' rotate(' + label.rotation + 'deg)' : '');
            div.innerHTML = autoDrawMathMarkup(label.latex);
            labelLayer.append(div);
            if (label.leader) svg.append(svgElement('line', { x1: label.leader.x1, y1: label.leader.y1, x2: label.leader.x2, y2: label.leader.y2, class: 'auto-draw-leader' }));
          }
          return layout;
        }
        function autoDrawRenderScene(svg, labelLayer, entries, view, options = {}) {
          const engine = autoDrawEngine(); if (!engine) return null;
          svg.setAttribute('viewBox', '0 0 ' + view.width + ' ' + view.height);
          svg.replaceChildren(); labelLayer.replaceChildren();
          const registry = options.registry || { ownLabels: {}, nextIndex: 0 };
          const scene = autoDrawSceneGeometry(entries, view, registry);
          const obstacles = autoDrawSceneObstacles(scene, view);
          const tabById = new Map(entries.map(entry => [entry.tab.id, entry.tab]));
          const shownClusters = scene.clusters.filter(cluster => cluster.memberKeys.some(key => tabById.get(key.slice(0, key.lastIndexOf(':')))?.showVertex !== false));
          const vertexLayout = engine.layoutPointLabels(shownClusters.map(cluster => ({ key: cluster.key, point: cluster.point, latex: cluster.latex })), view, {
            fontSize: 15, reserved: options.reserved || [], obstacles, leaderThreshold: 26
          });
          const occupied = [...(options.occupied || []), ...(vertexLayout.placedBoxes || [])];
          const selectedId = options.selectedId || null, single = Boolean(options.single);
          const ordered = [...entries].sort((a, b) => a.tab.id === selectedId ? 1 : b.tab.id === selectedId ? -1 : 0);
          for (const entry of ordered) {
            const selected = entry.tab.id === selectedId;
            const group = svgElement('g', { 'data-tab-id': entry.tab.id, 'data-offset-x': entry.offset.x, 'data-offset-y': entry.offset.y, class: 'auto-shape-instance' + (selected ? ' selected' : '') });
            svg.append(group);
            const labelGroup = document.createElement('div');
            labelGroup.className = 'auto-shape-label-instance' + (selected ? ' selected' : '');
            labelGroup.dataset.tabId = entry.tab.id;
            labelLayer.append(labelGroup);
            const unitScale = autoDrawUnitScale(entry.tab);
            const translated = autoDrawTranslatedShape(entry.shape, { x: entry.offset.x / unitScale, y: entry.offset.y / unitScale });
            const shapeView = autoDrawShapeView(entry, view);
            group.setAttribute('data-vertices', JSON.stringify((translated.vertices || []).map(vertex => { const point = engine.project(vertex, shapeView); return [Math.round(point.x * 100) / 100, Math.round(point.y * 100) / 100]; })));
            const layout = paintAutoShapeWithView(group, labelGroup, translated, shapeView, {
              vertex: false,
              side: entry.tab.showSide && single,
              angle: entry.tab.showAngle && single,
              drawGuides: true,
              fontSize: 15,
              reserved: options.reserved || [],
              occupied
            }, false);
            if (layout?.placedBoxes?.length) occupied.push(...layout.placedBoxes);
          }
          // Solid center dot inside a translucent halo for every vertex and
          // shape-to-shape intersection point.
          const dotGroup = svgElement('g', { class: 'auto-draw-vertex-dots' });
          for (const cluster of shownClusters) {
            const point = engine.project(cluster.point, view);
            dotGroup.append(svgElement('circle', { cx: point.x, cy: point.y, r: 7.5, class: 'auto-draw-vertex-halo' }));
            dotGroup.append(svgElement('circle', { cx: point.x, cy: point.y, r: 2.7, class: 'auto-draw-vertex-core' }));
          }
          svg.append(dotGroup);
          // Textbook notation: right-angle squares and equal-length ticks.
          const notationGroup = svgElement('g', { class: 'auto-draw-notation' });
          for (const entry of entries) {
            const shapeView = autoDrawShapeView(entry, view);
            for (const angle of entry.shape.angles || []) {
              if (Math.abs(Number(angle.degrees) - 90) > 0.01 || !angle.vertex || !angle.a || !angle.b) continue;
              const vertex = engine.project(angle.vertex, shapeView);
              const a = engine.project(angle.a, shapeView), b = engine.project(angle.b, shapeView);
              const unit = (from, to) => { const length = Math.hypot(to.x - from.x, to.y - from.y) || 1; return { x: (to.x - from.x) / length, y: (to.y - from.y) / length }; };
              const ua = unit(vertex, a), ub = unit(vertex, b);
              const size = 11;
              const p1 = { x: vertex.x + ua.x * size, y: vertex.y + ua.y * size };
              const p2 = { x: p1.x + ub.x * size, y: p1.y + ub.y * size };
              const p3 = { x: vertex.x + ub.x * size, y: vertex.y + ub.y * size };
              notationGroup.append(svgElement('path', { d: `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y} L ${p3.x} ${p3.y}`, class: 'auto-draw-right-angle' }));
            }
          }
          const lengthGroups = new Map();
          for (const edge of scene.edges) {
            if (edge.kind !== 'outline') continue;
            const length = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y);
            if (!Number.isFinite(length) || length < 1) continue;
            const key = String(Math.round(length));
            if (!lengthGroups.has(key)) lengthGroups.set(key, []);
            lengthGroups.get(key).push(edge);
          }
          const equalGroups = [...lengthGroups.entries()].filter(([, edges]) => edges.length >= 2).sort((a, b) => Number(a[0]) - Number(b[0]));
          equalGroups.slice(0, 12).forEach(([, edges], groupIndex) => {
            const tickCount = Math.min(3, groupIndex + 1);
            for (const edge of edges.slice(0, 24)) {
              const mid = { x: (edge.a.x + edge.b.x) / 2, y: (edge.a.y + edge.b.y) / 2 };
              const length = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y) || 1;
              const normal = { x: -(edge.b.y - edge.a.y) / length, y: (edge.b.x - edge.a.x) / length };
              const along = { x: (edge.b.x - edge.a.x) / length, y: (edge.b.y - edge.a.y) / length };
              for (let tick = 0; tick < tickCount; tick++) {
                const shift = (tick - (tickCount - 1) / 2) * 4;
                const center = { x: mid.x + along.x * shift, y: mid.y + along.y * shift };
                notationGroup.append(svgElement('line', {
                  x1: center.x - normal.x * 5, y1: center.y - normal.y * 5,
                  x2: center.x + normal.x * 5, y2: center.y + normal.y * 5,
                  class: 'auto-draw-equal-tick'
                }));
              }
            }
          });
          svg.append(notationGroup);
          const vertexGroup = document.createElement('div');
          vertexGroup.className = 'auto-shape-label-instance auto-draw-scene-vertex-labels';
          labelLayer.append(vertexGroup);
          for (const label of vertexLayout.labels) {
            const cluster = scene.clusters.find(item => item.key === label.key);
            if (!cluster) continue;
            const div = document.createElement('div');
            div.className = 'auto-draw-label auto-draw-label-vertex auto-draw-scene-vertex-label';
            div.style.left = label.x + 'px'; div.style.top = label.y + 'px'; div.style.transform = 'translate(-50%,-50%)';
            div.innerHTML = autoDrawMathMarkup(label.latex);
            div.dataset.vertexKey = cluster.key;
            div.dataset.memberKeys = cluster.memberKeys.join(',');
            div.dataset.memberCount = String(cluster.memberKeys.length);
            div.dataset.label = cluster.plain;
            div.dataset.tJunction = String(cluster.tJunction);
            div.dataset.hasLeader = String(Boolean(label.leader));
            div.title = 'Vertex ' + cluster.plain;
            vertexGroup.append(div);
            if (label.leader) svg.append(svgElement('line', { x1: label.leader.x1, y1: label.leader.y1, x2: label.leader.x2, y2: label.leader.y2, class: 'auto-draw-leader auto-draw-vertex-leader' }));
          }
          if (options.snap) {
            const point = engine.project(options.snap.point, view);
            const cue = svgElement('g', { class: 'auto-draw-snap-cue', 'data-snap-target': options.snap.targetKey || '', 'data-snap-vertex': String(options.snap.vertexIndex ?? '') });
            cue.append(svgElement('circle', { cx: point.x, cy: point.y, r: 9, class: 'auto-draw-snap-halo' }));
            cue.append(svgElement('circle', { cx: point.x, cy: point.y, r: 3.4, class: 'auto-draw-snap-dot' }));
            svg.append(cue);
          }
          return { scene, vertexLayout, registry };
        }
        function autoDrawPointInPolygon(point, points) {
          let inside = false;
          for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
            const a = points[i], b = points[j];
            if (((a.y > point.y) !== (b.y > point.y)) && (point.x < (b.x - a.x) * (point.y - a.y) / ((b.y - a.y) || 1e-9) + a.x)) inside = !inside;
          }
          return inside;
        }
        function autoDrawNearSegment(point, a, b, tolerance = 14) {
          const dx = b.x - a.x, dy = b.y - a.y, lengthSq = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
          return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)) <= tolerance;
        }
        function autoDrawHitShape(shape, point, view) {
          const engine = autoDrawEngine(); if (!engine) return false;
          const project = item => engine.project(item, view);
          const tolerance = 14;
          let inside = false, nearStroke = false;
          for (const part of shape.parts || []) {
            if (part.points?.length) {
              const points = part.points.map(project);
              if (part.closed && autoDrawPointInPolygon(point, points)) inside = true;
              for (let i = 0; i < points.length - 1; i++) if (autoDrawNearSegment(point, points[i], points[i + 1], tolerance)) nearStroke = true;
              if (part.closed && points.length && autoDrawNearSegment(point, points[points.length - 1], points[0], tolerance)) nearStroke = true;
            } else if (part.type === 'circle') {
              const center = project({ x: part.cx, y: part.cy });
              if (Math.hypot(point.x - center.x, point.y - center.y) <= part.r * view.scale + tolerance) inside = true;
            } else if (part.type === 'arc') {
              const points = (part.points || []).map(project);
              for (let i = 0; i < points.length - 1; i++) if (autoDrawNearSegment(point, points[i], points[i + 1], tolerance)) nearStroke = true;
            } else if (part.type === 'line') {
              if (autoDrawNearSegment(point, project(part.a), project(part.b), tolerance)) nearStroke = true;
            }
          }
          for (const guide of shape.guides || []) {
            if (guide.invisible) continue;
            if (autoDrawNearSegment(point, project(guide.a), project(guide.b), tolerance)) nearStroke = true;
          }
          for (const vertex of shape.vertices || []) {
            const projected = project(vertex);
            if (Math.hypot(point.x - projected.x, point.y - projected.y) <= tolerance + 4) nearStroke = true;
          }
          if (shape.kind === 'semicircle') {
            const arc = (shape.parts || []).find(part => part.type === 'arc');
            const center = project(shape.center || { x: 0, y: 0 });
            if (arc && Math.hypot(point.x - center.x, point.y - center.y) <= arc.r * view.scale + tolerance && point.y <= center.y + tolerance) inside = true;
          }
          return inside || nearStroke;
        }
        function autoDrawHitTest(point, view) {
          const entries = autoDrawDefinedEntries();
          const ordered = [...entries].sort((a, b) => a.tab.id === autoDrawActiveTabId ? 1 : b.tab.id === autoDrawActiveTabId ? -1 : 0);
          for (let index = ordered.length - 1; index >= 0; index--) {
            const entry = ordered[index], unitScale = autoDrawUnitScale(entry.tab);
            const translated = autoDrawTranslatedShape(entry.shape, { x: entry.offset.x / unitScale, y: entry.offset.y / unitScale });
            if (autoDrawHitShape(translated, point, autoDrawShapeView(entry, view))) return entry;
          }
          return null;
        }
        function autoDrawClampOffset(tab, offset, view, width, height) {
          const result = autoDrawBuild(tab); if (result.status !== 'ok') return offset;
          const scale = autoDrawUnitScale(tab), bounds = result.shape.bounds, margin = 28, next = { ...offset };
          const left = (bounds.minX * scale + next.x) * view.scale + view.ox, right = (bounds.maxX * scale + next.x) * view.scale + view.ox;
          const top = (bounds.minY * scale + next.y) * view.scale + view.oy, bottom = (bounds.maxY * scale + next.y) * view.scale + view.oy;
          const axisShift = (minimum, maximum, low, high) => {
            if (maximum - minimum <= high - low) {
              if (minimum < low) return low - minimum;
              if (maximum > high) return high - maximum;
              return 0;
            }
            if (maximum < low) return low - maximum;
            if (minimum > high) return high - minimum;
            return 0;
          };
          next.x += axisShift(left, right, margin, width - margin) / view.scale;
          next.y += axisShift(top, bottom, margin, height - margin) / view.scale;
          return next;
        }
        function autoDrawNearestOnSegment(point, a, b) {
          const dx = b.x - a.x, dy = b.y - a.y, lengthSq = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
          const nearest = { x: a.x + t * dx, y: a.y + t * dy };
          return { point: nearest, distance: Math.hypot(point.x - nearest.x, point.y - nearest.y) };
        }
        function autoDrawSnapTargets(entries, excludeTabId) {
          const targets = { vertices: [], edges: [] };
          for (const entry of entries) {
            if (entry.tab.id === excludeTabId) continue;
            const unitScale = autoDrawUnitScale(entry.tab), offset = entry.offset;
            (entry.shape.vertices || []).forEach((vertex, index) => targets.vertices.push({ targetKey: entry.tab.id + ':v:' + index, point: autoDrawCanvasPoint(vertex, unitScale, offset), shapeId: entry.tab.id }));
            let edgeIndex = 0;
            for (const edge of autoDrawShapeEdges(entry)) {
              if (edge.kind !== 'outline') continue;
              targets.edges.push({ targetKey: entry.tab.id + ':e:' + (edgeIndex++), a: edge.a, b: edge.b, shapeId: entry.tab.id });
            }
          }
        return targets;
        }
        function autoDrawStartDrag(event, entry, view) {
          const unitScale = autoDrawUnitScale(entry.tab);
          autoDrawDrag = {
            tabId: entry.tab.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
            startOffset: { ...entry.offset }, view, moved: false, snap: null, snapCooldown: false,
            vertexBases: (entry.shape.vertices || []).map(vertex => ({ x: vertex.x * unitScale, y: vertex.y * unitScale })),
            targets: autoDrawSnapTargets(autoDrawDefinedEntries(), entry.tab.id)
          };
          autoDrawPendingDrag = null;
          try { autoDrawCanvasWrap.setPointerCapture(event.pointerId); } catch (_) {}
          autoDrawCanvasWrap.classList.add('is-dragging');
        }
        function autoDrawAcquireSnap(drag, offset) {
          if (!autoDrawSnapEnabled) return null;
          const acquire = AUTO_DRAW_SNAP_RADIUS_PX / drag.view.scale;
          let best = null;
          drag.vertexBases.forEach((base, vertexIndex) => {
            const point = { x: base.x + offset.x, y: base.y + offset.y };
            for (const target of drag.targets.vertices) {
              const distance = Math.hypot(point.x - target.point.x, point.y - target.point.y);
              if (distance <= acquire && (!best || distance < best.distance - 1e-9)) best = { kind: 'vertex', vertexIndex, targetKey: target.targetKey, point: { ...target.point }, distance };
            }
            for (const edge of drag.targets.edges) {
              const nearest = autoDrawNearestOnSegment(point, edge.a, edge.b);
              if (nearest.distance <= acquire && (!best || nearest.distance < best.distance - 1e-6)) best = { kind: 'edge', vertexIndex, targetKey: edge.targetKey, point: nearest.point, distance: nearest.distance, segment: { a: edge.a, b: edge.b } };
            }
          });
          return best;
        }
        function autoDrawValidateSnap(drag, offset) {
          const snap = drag.snap; if (!snap) return null;
          const base = drag.vertexBases[snap.vertexIndex]; if (!base) return null;
          const point = { x: base.x + offset.x, y: base.y + offset.y };
          let targetPoint = snap.point;
          if (snap.kind === 'edge' && snap.segment) targetPoint = autoDrawNearestOnSegment(point, snap.segment.a, snap.segment.b).point;
          const distance = Math.hypot(point.x - targetPoint.x, point.y - targetPoint.y);
          return distance <= AUTO_DRAW_SNAP_RELEASE_PX / drag.view.scale ? { ...snap, point: targetPoint, distance } : null;
        }
        function autoDrawApplyDrag(sample) {
          const drag = autoDrawDrag; if (!drag) return;
          const tab = autoDrawTabs.find(item => item.id === drag.tabId); if (!tab) return;
          const { width, height } = autoDrawWorkspaceSize();
          const dx = (sample.clientX - drag.startX) / drag.view.scale, dy = (sample.clientY - drag.startY) / drag.view.scale;
          if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) drag.moved = true;
          let offset = autoDrawClampOffset(tab, { x: drag.startOffset.x + dx, y: drag.startOffset.y + dy }, drag.view, width, height);
          if (drag.snap) {
            const kept = autoDrawValidateSnap(drag, offset);
            if (kept) drag.snap = kept;
            else { drag.snap = null; drag.snapCooldown = true; }
          } else if (drag.snapCooldown) {
            drag.snapCooldown = false;
          } else {
            drag.snap = autoDrawAcquireSnap(drag, offset);
          }
          if (drag.snap) {
            const base = drag.vertexBases[drag.snap.vertexIndex];
            const delta = { x: drag.snap.point.x - (base.x + offset.x), y: drag.snap.point.y - (base.y + offset.y) };
            const snapped = autoDrawClampOffset(tab, { x: offset.x + delta.x, y: offset.y + delta.y }, drag.view, width, height);
            if (Math.hypot(snapped.x - (offset.x + delta.x), snapped.y - (offset.y + delta.y)) > 1e-6) drag.snap = null;
            offset = snapped;
          }
          tab.offset = offset; tab.placed = true;
          renderAutoDrawWorkspaceCanvas();
        }
        function autoDrawQueueDrag(event) {
          if (!autoDrawDrag || event.pointerId !== autoDrawDrag.pointerId) return;
          autoDrawPendingDrag = { clientX: event.clientX, clientY: event.clientY };
          if (autoDrawDragFrame) return;
          autoDrawDragFrame = requestAnimationFrame(() => {
            autoDrawDragFrame = 0;
            const sample = autoDrawPendingDrag; autoDrawPendingDrag = null;
            if (sample) autoDrawApplyDrag(sample);
          });
        }
        function autoDrawFinishDrag(event) {
          if (!autoDrawDrag || (event && event.pointerId !== autoDrawDrag.pointerId)) return;
          if (autoDrawDragFrame) { cancelAnimationFrame(autoDrawDragFrame); autoDrawDragFrame = 0; }
          autoDrawPendingDrag = null; autoDrawDrag = null;
          autoDrawCanvasWrap.classList.remove('is-dragging');
          try { if (event?.pointerId != null) autoDrawCanvasWrap.releasePointerCapture(event.pointerId); } catch (_) {}
          if (autoDrawWorkspaceDialog.open) renderAutoDrawWorkspaceCanvas();
        }
        function autoDrawMiniPreview(container, shapeId) {
          container.replaceChildren();
          const shape = autoDrawEngine()?.preview(shapeId);
          if (!shape) { const empty = document.createElement('span'); empty.className = 'widget-note'; empty.textContent = 'Preview unavailable'; container.append(empty); return; }
          const svg = svgElement('svg', { viewBox: '0 0 300 190', 'aria-hidden': 'true' });
          paintAutoShape(svg, null, shape, 300, 190, { padding: 26, vertex: false, side: false, angle: false, drawAngleArcs: (shape.vertices || []).length <= 4 });
          container.append(svg);
        }
        function renderAutoDrawChooser() {
          if (!autoDrawEngine()) return;
          autoDrawChooserOptions.replaceChildren();
          autoDrawChooserBack.hidden = autoDrawChooserStep === 'category';
          autoDrawShapeSearch.hidden = autoDrawChooserStep !== 'shape';
          if (autoDrawChooserStep === 'category') {
            document.querySelector('#auto-draw-chooser-title').textContent = 'New Auto Draw';
            const categories = autoDrawEngine().CATEGORIES;
            if (!categories.some(item => item.id === autoDrawChooserCategory)) autoDrawChooserCategory = categories[0]?.id || null;
            for (const category of categories) {
              const button = document.createElement('button'); button.type = 'button';
              button.className = 'auto-draw-type-choice' + (autoDrawChooserCategory === category.id ? ' selected' : '');
              button.dataset.category = category.id; button.setAttribute('role', 'option'); button.setAttribute('aria-selected', String(autoDrawChooserCategory === category.id));
              const strong = document.createElement('strong'); strong.textContent = category.name;
              const small = document.createElement('small'); small.textContent = category.description;
              button.append(strong, small);
              button.addEventListener('click', () => { autoDrawChooserCategory = category.id; autoDrawChooserShapeId = null; autoDrawShapeSearchTerm = ''; autoDrawShapeSearch.value = ''; renderAutoDrawChooser(); });
              autoDrawChooserOptions.append(button);
            }
            const category = categories.find(item => item.id === autoDrawChooserCategory) || categories[0];
            if (category) { autoDrawChooserCategory = category.id; autoDrawChooserDescription.textContent = category.description; autoDrawMiniPreview(autoDrawChooserPreview, category.preview); }
            document.querySelector('#auto-draw-chooser-choose').disabled = !autoDrawChooserCategory;
          } else {
            const category = autoDrawEngine().CATEGORIES.find(item => item.id === autoDrawChooserCategory);
            document.querySelector('#auto-draw-chooser-title').textContent = category?.name || 'Choose a shape';
            const query = autoDrawShapeSearchTerm.trim().toLowerCase();
            const shapes = autoDrawEngine().SHAPES.filter(shape => shape.category === autoDrawChooserCategory && shape.id !== 'irregular-polygon' && (!query || (shape.name + ' ' + shape.description).toLowerCase().includes(query)));
            if (!shapes.some(item => item.id === autoDrawChooserShapeId)) autoDrawChooserShapeId = shapes[0]?.id || null;
            for (const shape of shapes) {
              const button = document.createElement('button'); button.type = 'button';
              button.className = 'auto-draw-type-choice' + (autoDrawChooserShapeId === shape.id ? ' selected' : '');
              button.dataset.shapeId = shape.id; button.setAttribute('role', 'option'); button.setAttribute('aria-selected', String(autoDrawChooserShapeId === shape.id));
              const strong = document.createElement('strong'); strong.textContent = shape.name;
              const small = document.createElement('small'); small.textContent = shape.description;
              button.append(strong, small);
              button.addEventListener('click', () => { autoDrawChooserShapeId = shape.id; renderAutoDrawChooser(); });
              autoDrawChooserOptions.append(button);
            }
            if (!shapes.length) { const empty = document.createElement('p'); empty.className = 'widget-note'; empty.textContent = 'No shapes match that search.'; autoDrawChooserOptions.append(empty); }
            const shape = shapes.find(item => item.id === autoDrawChooserShapeId) || shapes[0];
            if (shape) { autoDrawChooserShapeId = shape.id; autoDrawChooserDescription.textContent = shape.description; autoDrawMiniPreview(autoDrawChooserPreview, shape.id); }
            else { autoDrawChooserDescription.textContent = 'Choose a shape to continue.'; autoDrawChooserPreview.replaceChildren(); }
            document.querySelector('#auto-draw-chooser-choose').disabled = !autoDrawChooserShapeId;
          }
        }
        function openAutoDrawChooser(mode = 'new') {
          if (!autoDrawEngine()) { autoDrawError.textContent = 'Auto Draw is still loading. Try again in a moment.'; return; }
          autoDrawChooserMode = mode;
          autoDrawChooserStep = 'category';
          autoDrawChooserCategory = null;
          autoDrawChooserShapeId = null;
          autoDrawShapeSearchTerm = '';
          autoDrawShapeSearch.value = '';
          renderAutoDrawChooser();
          if (!autoDrawChooserDialog.open) autoDrawChooserDialog.showModal();
        }
        function chooseAutoDrawShape() {
          if (autoDrawChooserStep === 'category') {
            if (!autoDrawChooserCategory) return;
            autoDrawChooserStep = 'shape';
            autoDrawChooserShapeId = null;
            renderAutoDrawChooser();
            autoDrawShapeSearch.focus();
            return;
          }
          if (!autoDrawChooserShapeId) return;
          const shapeId = autoDrawChooserShapeId;
          autoDrawChooserDialog.close();
          if (autoDrawChooserMode === 'add-tab' && autoDrawTabs.length < AUTO_DRAW_MAX_TABS) {
            const tab = autoDrawCreateTab(shapeId); autoDrawTabs.push(tab); autoDrawActiveTabId = tab.id;
            autoDrawWorkspaceZoom = 1; autoDrawView = null;
            renderAutoDrawWorkspace();
            return;
          }
          if (autoDrawChooserMode === 'new') {
            autoDrawTabs = [autoDrawCreateTab(shapeId)];
            autoDrawActiveTabId = autoDrawTabs[0].id;
            autoDrawEditingWidgetId = null;
            autoDrawRegistryReset();
            openAutoDrawWorkspace();
          }
        }
        function closeAutoDrawTab(tabId) {
          const index = autoDrawTabs.findIndex(tab => tab.id === tabId); if (index < 0) return;
          const tab = autoDrawTabs[index];
          if (autoDrawHasMeasurements(tab) && !window.confirm('Close “' + autoDrawTabTitle(tab) + '”? Its entered dimensions will be discarded.')) return;
          if (autoDrawDrag?.tabId === tabId) autoDrawFinishDrag();
          autoDrawTabs.splice(index, 1);
          if (autoDrawActiveTabId === tabId) autoDrawActiveTabId = autoDrawTabs[Math.min(index, autoDrawTabs.length - 1)]?.id || null;
          if (!autoDrawTabs.length) autoDrawRegistryReset();
          renderAutoDrawWorkspace();
        }
        function openAutoDrawWorkspace() {
          if (!autoDrawEngine()) return;
          // The chooser comes first; the Diagram tab is created only once a
          // shape has actually been chosen.
          if (pendingDiagramTab) { pendingDiagramTab = false; createDiagramTab(); }
          autoDrawWorkspaceZoom = 1; autoDrawView = null; autoDrawDrag = null;
          if (autoDrawWorkspaceDialog.open) {
            // Reuse the hidden workspace opened from a Diagram tab.
            autoDrawWorkspaceDialog.classList.remove('is-hidden');
            autoDrawWorkspaceDialog.style.display = '';
          } else {
            autoDrawWorkspaceDialog.showModal();
          }
          requestAnimationFrame(() => renderAutoDrawWorkspace());
        }
        function autoDrawWidgetShapeEntries(widget) {
          if (!widget || widget.type !== 'autodraw') return [];
          if (Array.isArray(widget.shapes)) {
            return widget.shapes.map((shape, index) => ({
              id: shape.id || `${widget.id}-shape-${index + 1}`,
              shapeId: shape.shapeId,
              specs: { ...(shape.specs || {}) },
              lengthUnit: shape.lengthUnit || 'cm',
              areaUnit: shape.areaUnit || autoDrawEngine()?.areaUnitFor(shape.lengthUnit || 'cm') || 'cm²',
              offset: { x: Number(shape.offset?.x) || 0, y: Number(shape.offset?.y) || 0 },
              showVertex: shape.showVertex !== false,
              showSide: Boolean(shape.showSide),
              showAngle: Boolean(shape.showAngle)
            }));
          }
          if (!widget.shapeId) return [];
          return [{
            id: `${widget.id}-shape-1`,
            shapeId: widget.shapeId,
            specs: { ...(widget.specs || {}) },
            lengthUnit: widget.lengthUnit || 'cm',
            areaUnit: widget.areaUnit || autoDrawEngine()?.areaUnitFor(widget.lengthUnit || 'cm') || 'cm²',
            offset: { x: Number(widget.offset?.x) || 0, y: Number(widget.offset?.y) || 0 },
            showVertex: widget.showVertex !== false,
            showSide: Boolean(widget.showSide),
            showAngle: Boolean(widget.showAngle)
          }];
        }
        function editAutoDrawWidget(widget) {
          const shapes = autoDrawWidgetShapeEntries(widget);
          autoDrawTabs = shapes.map(entry => autoDrawCreateTab(entry.shapeId, { id: entry.id, specs: entry.specs, lengthUnit: entry.lengthUnit, areaUnit: entry.areaUnit, showVertex: entry.showVertex, showSide: entry.showSide, showAngle: entry.showAngle, offset: entry.offset, placed: true }));
          autoDrawActiveTabId = autoDrawTabs.find(tab => tab.id === widget.activeShapeId)?.id || autoDrawTabs[0]?.id || null;
          autoDrawEditingWidgetId = widget.id;
          autoDrawRegistryReset(widget.vertexLabels || null);
          openAutoDrawWorkspace();
        }
        function autoDrawSavedShapeFromTab(tab) {
          return {
            id: tab.id, shapeId: tab.shapeId,
            specs: JSON.parse(JSON.stringify(tab.specs || {})),
            lengthUnit: tab.lengthUnit, areaUnit: tab.areaUnit,
            offset: { x: Number(tab.offset?.x) || 0, y: Number(tab.offset?.y) || 0 },
            showVertex: tab.showVertex !== false, showSide: Boolean(tab.showSide), showAngle: Boolean(tab.showAngle)
          };
        }
        function autoDrawSceneWidgetFromWorkspace() {
          return {
            type: 'autodraw', version: 2,
            shapes: autoDrawTabs.map(autoDrawSavedShapeFromTab),
            vertexLabels: autoDrawRegistrySnapshot(),
            activeShapeId: autoDrawActiveTabId,
            layoutSpan: 12
          };
        }
        function addAutoDrawToNote() {
          let defined = 0;
          for (const tab of autoDrawTabs) {
            if (!autoDrawHasMeasurements(tab)) continue;
            const result = autoDrawBuild(tab);
            if (result.status === 'error') {
              autoDrawActiveTabId = tab.id; renderAutoDrawWorkspace();
              autoDrawError.textContent = result.message || 'Those dimensions do not make a valid shape.';
              recordConsoleEntry('error', `Drawing failed [${autoDrawError.textContent}]`);
              return;
            }
            if (result.status === 'ok') defined++;
          }
          if (!defined) { autoDrawError.textContent = 'Define at least one shape before adding the scene to the note.'; recordConsoleEntry('error', `Drawing failed [${autoDrawError.textContent}]`); return; }
          const scene = autoDrawSceneWidgetFromWorkspace();
          const editingId = autoDrawEditingWidgetId;
          if (editingId) {
            const index = widgets.findIndex(widget => widget.id === editingId);
            if (index >= 0) {
              recordWidgetUndo(widgets[index]);
              widgets[index] = {
                ...scene, id: editingId,
                layoutSpan: widgets[index].layoutSpan, layoutRow: widgets[index].layoutRow,
                layoutColumn: widgets[index].layoutColumn, attachmentSize: widgets[index].attachmentSize,
                inSidebar: widgets[index].inSidebar
              };
            } else widgets.push({ ...scene, id: makeId() });
          } else widgets.push({ ...scene, id: makeId() });
          recordConsoleEntry('info', `Drawing ${editingId?'updated':'added'} [Auto Draw]`);
          renderWidgets(); saveDraft(); autoDrawWorkspaceDialog.close();
        }
        function autoDrawSceneEntriesFromShapes(shapes) {
          return (shapes || []).map(entry => {
            const tab = {
              id: entry.id, shapeId: entry.shapeId, specs: entry.specs || {},
              lengthUnit: entry.lengthUnit || 'cm', areaUnit: entry.areaUnit || 'cm²',
              showVertex: entry.showVertex !== false, showSide: Boolean(entry.showSide), showAngle: Boolean(entry.showAngle),
              offset: entry.offset || { x: 0, y: 0 }, placed: true
            };
            const result = autoDrawBuild(tab);
            return result.status === 'ok' ? { tab, shape: result.shape, offset: tab.offset } : null;
          }).filter(Boolean);
        }
        function autoDrawSceneMeasurementsInto(container, entries, scene) {
          container.replaceChildren();
          if (!entries.length) return;
          const seen = new Set(), allTabs = entries.map(entry => entry.tab);
          const plainFor = key => scene?.labelByKey?.[key]?.plain || '';
          for (const entry of entries) {
            const groups = { Sides: [], Angles: [], Other: [] };
            const add = (group, label, value) => {
              const key = group + '|' + label + '|' + value;
              if (seen.has(key)) return;
              seen.add(key); groups[group].push({ label, value });
            };
            entry.shape.measurements.sides.forEach((measurement, index) => {
              const side = entry.shape.sides?.[index];
              const label = side ? plainFor(entry.tab.id + ':' + side.a) + plainFor(entry.tab.id + ':' + side.b) : measurement.label;
              add('Sides', label, measurement.value);
            });
            entry.shape.measurements.angles.forEach(measurement => add('Angles', measurement.label, measurement.value));
            entry.shape.measurements.other.forEach(measurement => add('Other', measurement.label, measurement.value));
            if (!groups.Sides.length && !groups.Angles.length && !groups.Other.length) continue;
            const shapeSection = document.createElement('section'); shapeSection.className = 'auto-draw-scene-shape-measurements';
            const heading = document.createElement('h4'); heading.textContent = autoDrawShapeTitle(entry.tab, allTabs); shapeSection.append(heading);
            for (const groupName of ['Sides', 'Angles', 'Other']) {
              if (!groups[groupName].length) continue;
              const section = document.createElement('section'); section.className = 'auto-measure-section';
              const subheading = document.createElement('h3'); subheading.textContent = groupName; section.append(subheading);
              for (const item of groups[groupName]) {
                const row = document.createElement('div'); row.className = 'auto-measure-row';
                const label = document.createElement('span'); label.textContent = item.label + ' = ';
                const value = document.createElement('span'); value.textContent = item.value;
                row.append(label, value); section.append(row);
              }
              shapeSection.append(section);
            }
            container.append(shapeSection);
          }
        }
        function renderAutoDrawAttachment(widget, wrap, measurements) {
          const svg = wrap.querySelector('svg'), layer = wrap.querySelector('.autodraw-label-layer'); if (!svg || !layer) return;
          const shapes = autoDrawWidgetShapeEntries(widget);
          const entries = autoDrawSceneEntriesFromShapes(shapes);
          const width = Math.max(180, wrap.clientWidth || 560), height = Math.max(140, wrap.clientHeight || 280);
          if (!entries.length) {
            svg.replaceChildren(); layer.replaceChildren();
            measurements.replaceChildren();
            const message = document.createElement('p'); message.className = 'widget-message'; message.textContent = 'This Auto Draw scene has no defined shapes yet.'; measurements.append(message);
            return;
          }
          const view = autoDrawEngine().computeView(autoDrawCombinedBounds(entries), width, height, 44);
          const registry = { ownLabels: { ...(widget.vertexLabels || {}) }, nextIndex: 0 };
          for (const value of Object.values(registry.ownLabels)) registry.nextIndex = Math.max(registry.nextIndex, Number(value) + 1);
          const rendered = autoDrawRenderScene(svg, layer, entries, view, { registry, single: shapes.length === 1, reserved: [{ left: width - 26, top: height - 26, right: width, bottom: height }] });
          autoDrawSceneMeasurementsInto(measurements, entries, rendered?.scene);
          if (shapes.length > entries.length) {
            const note = document.createElement('p'); note.className = 'widget-note';
            note.textContent = (shapes.length - entries.length) + ' shape' + (shapes.length - entries.length === 1 ? '' : 's') + ' still need dimensions.';
            measurements.append(note);
          }
        }
        function autodrawCard(widget) {
          const card = document.createElement('section'); card.className = 'note-widget autodraw-card';
          const header = document.createElement('div'); header.className = 'widget-header';
          const titleGroup = document.createElement('div'); titleGroup.className = 'widget-title-group';
          const drag = document.createElement('button'); drag.textContent = '';
          const title = document.createElement('h3'); title.className = 'widget-title';
          const shapes = autoDrawWidgetShapeEntries(widget);
          title.textContent = shapes.length === 1 ? 'Auto Draw — ' + (autoDrawDef(shapes[0].shapeId)?.name || 'Shape') : 'Auto Draw scene';
          const actions = document.createElement('div'); actions.className = 'widget-controls autodraw-card-actions';
          const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'ui-button autodraw-card-edit'; edit.textContent = 'Edit'; edit.addEventListener('click', () => editAutoDrawWidget(widget));
          const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'ui-button danger-button autodraw-card-delete'; remove.textContent = 'Delete'; remove.addEventListener('click', () => removeWidget(widget.id));
          actions.append(edit, remove); titleGroup.append(drag, title); header.append(titleGroup, actions); makeWidgetDraggable(card, widget, drag);
          const cardBody = document.createElement('div'); cardBody.className = 'autodraw-card-body';
          const visual = document.createElement('div'); visual.className = 'widget-visual autodraw-card-preview';
          const wrap = document.createElement('div'); wrap.className = 'autodraw-canvas-wrap';
          wrap.append(svgElement('svg', { 'aria-label': 'Auto Draw scene' }));
          const layer = document.createElement('div'); layer.className = 'autodraw-label-layer'; wrap.append(layer);
          visual.append(wrap); makeWidgetResizable(card, visual, wrap, widget);
          const measurements = document.createElement('div'); measurements.className = 'auto-draw-measurements autodraw-card-measurements';
          cardBody.append(visual, measurements);
          card.append(header, cardBody);
          const render = () => renderAutoDrawAttachment(widget, wrap, measurements);
          requestAnimationFrame(render);
          if (typeof ResizeObserver !== 'undefined') {
            const observer = new ResizeObserver(() => { cancelAnimationFrame(wrap._autoDrawFrame); wrap._autoDrawFrame = requestAnimationFrame(render); });
            observer.observe(wrap); wrap._autoDrawObserver = observer;
          }
          return card;
        }

        function updateDrawingReadout() {
          if(!drawingDraft)return;
          renderEditableDrawingFacts(drawingDraft,drawingMeasureReadout,()=>saveDraft());
          const labelPanel=document.querySelector('#diagram-labels');labelPanel.replaceChildren(...drawingFacts(drawingDraft).map(line=>{const item=document.createElement('div');item.textContent=line;return item;}));
          renderDiagram(drawingCanvas,drawingDraft,true);
        }
        function syncDrawingPalette() {
          if(!drawingDraft)return;
          document.querySelectorAll('[data-draw-color]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.drawColor===(drawingDraft.selectedColor||'#f4f4f5'))));
          document.querySelectorAll('[data-color-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.colorMode===(drawingDraft.colorTarget||'stroke'))));
        }
        function syncArmedLineStatus() {
          const armed=drawingDraft?.armedLineLength;
          document.querySelector('#line-length-armed').textContent=armed?`Next line: ${armed.label} (click and drag to place)`:'';
        }
        function ensureEditablePolygon(object) {
          if(object.kind==='custom')return object.customPoints||[];
          const points=objectVertices(object).map(point=>({...point}));
          if(points.length<3)return null;
          object.kind='custom';object.customPoints=points;
          return points;
        }
        function setLineEndpoints(object,start,end) {
          const dx=end.x-start.x,dy=end.y-start.y;
          object.w=Math.max(.01,Math.hypot(dx,dy));object.rotation=Math.atan2(dy,dx)*180/Math.PI;
          object.cx=(start.x+end.x)/2;object.cy=(start.y+end.y)/2;
        }
        function applySelectedDimension(value) {
          const target=drawingTarget,parsed=parseDimension(value);
          if(!target||!['line-length','edge-length'].includes(target.type)){
            document.querySelector('#draw-status').textContent='Select a line or side, then edit its length here.';return false;
          }
          if(!parsed){document.querySelector('#draw-status').textContent='Enter a positive length and unit, such as 5 cm.';return false;}
          const object=drawingDraft.objects.find(item=>item.id===target.objectId);if(!object)return false;
          if(drawingDraft.dynamicDimensions!==false&&!['line','circle','cylinder','custom'].includes(object.kind)&&objectVertices(object).length<3){document.querySelector('#draw-status').textContent='This object does not support dynamic side-length edits.';return false;}
          if(drawingDraft.dynamicDimensions!==false&&!['line','circle','cylinder'].includes(object.kind)){
            const vertices=object.kind==='custom'?(object.customPoints||[]):objectVertices(object);
            if(target.index<0||target.index>=vertices.length){document.querySelector('#draw-status').textContent='That side is no longer available; the drawing was left unchanged.';return false;}
          }
          if(object.edgeValues?.[target.index]===value.trim())return true;
          pushDrawingUndo();object.edgeValues||=[];object.edgeValues[target.index]=value.trim();
          if(drawingDraft.dynamicDimensions!==false){
            const length=parsed.value*unitPixelSize(drawingDraft);
            if(object.kind==='line'){
              const start=worldPoint(object,{x:-object.w/2,y:0}),angle=(object.rotation||0)*Math.PI/180;
              setLineEndpoints(object,start,{x:start.x+Math.cos(angle)*length,y:start.y+Math.sin(angle)*length});object.proportioned=true;object.autoUnit=parsed.unit;
            }else if(object.kind==='circle'){
              object.w=object.h=2*length;object.autoUnit=parsed.unit;
            }else if(object.kind==='cylinder'){
              if(target.index===0)object.w=2*length;else object.h=length;object.autoUnit=parsed.unit;
            }else{
              const points=ensureEditablePolygon(object);
              if(!points||target.index>=points.length){document.querySelector('#draw-status').textContent='This shape does not support editable side lengths.';return false;}
              const first=points[target.index],next=(target.index+1)%points.length,second=points[next],dx=second.x-first.x,dy=second.y-first.y,n=Math.hypot(dx,dy)||1;
              points[next]={x:first.x+dx/n*length,y:first.y+dy/n*length};object.autoUnit=parsed.unit;
            }
          }
          document.querySelector('#draw-status').textContent=drawingDraft.dynamicDimensions===false?'Length label updated; geometry is unchanged.':'Length and attached geometry updated.';
          document.querySelector('#dimension-edit-value').value=value.trim();updateDrawingReadout();return true;
        }
        function applySelectedAngle(value) {
          const target=drawingTarget,match=String(value||'').trim().match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:°|deg(?:rees?)?)?$/i),degrees=match?Number(match[1]):NaN;
          if(!target||!['polygon-angle','line-angle'].includes(target.type)){document.querySelector('#draw-status').textContent='Choose a connected corner with the Angle tool first.';return false;}
          if(!Number.isFinite(degrees)||degrees<=0||degrees>=180){document.querySelector('#draw-status').textContent='Enter an angle greater than 0° and less than 180°.';return false;}
          if(target.type==='polygon-angle'){
            const object=drawingDraft.objects.find(item=>item.id===target.objectId),vertices=object&&objectVertices(object);
            if(!object||!vertices||target.index<0||target.index>=vertices.length){document.querySelector('#draw-status').textContent='That corner is no longer available; the drawing was left unchanged.';return false;}
            if(drawingDraft.dynamicDimensions!==false){const i=target.index,v=vertices[i],a=vertices[(i+vertices.length-1)%vertices.length],b=vertices[(i+1)%vertices.length];if(Math.hypot(a.x-v.x,a.y-v.y)<1||Math.hypot(b.x-v.x,b.y-v.y)<1){document.querySelector('#draw-status').textContent='The corner has a zero-length side; angle edit cancelled.';return false;}}
          }else{
            const a=drawingDraft.objects.find(item=>item.id===target.first.objectId),b=drawingDraft.objects.find(item=>item.id===target.second.objectId);
            if(!a||!b||a.kind!=='line'||b.kind!=='line'){document.querySelector('#draw-status').textContent='A connected line was removed; the drawing was left unchanged.';return false;}
          }
          const beforeAngle=JSON.stringify({objects:drawingDraft.objects,angleAnnotations:drawingDraft.angleAnnotations||[]}),redoBefore=drawingRedo.slice();pushDrawingUndo();
          if(target.type==='polygon-angle'){
            const object=drawingDraft.objects.find(item=>item.id===target.objectId),points=object&&(drawingDraft.dynamicDimensions!==false?ensureEditablePolygon(object):objectVertices(object));
            if(!points||target.index>=points.length){drawingUndo.pop();document.querySelector('#draw-status').textContent='That corner is no longer available.';return false;}
            if(drawingDraft.dynamicDimensions!==false){
              const i=target.index,prev=(i+points.length-1)%points.length,next=(i+1)%points.length,v=points[i],a=points[prev],b=points[next],ra=Math.hypot(a.x-v.x,a.y-v.y),rb=Math.hypot(b.x-v.x,b.y-v.y);
              const thetaA=Math.atan2(a.y-v.y,a.x-v.x),oldB=Math.atan2(b.y-v.y,b.x-v.x),cross=(a.x-v.x)*(b.y-v.y)-(a.y-v.y)*(b.x-v.x),sign=cross<0?-1:1;
              const desired=thetaA+sign*degrees*Math.PI/180;
              if(ra<1||rb<1){document.querySelector('#draw-status').textContent='The corner has a zero-length side; angle edit cancelled.';return false;}
              points[next]={x:v.x+Math.cos(desired)*rb,y:v.y+Math.sin(desired)*rb};
              object.angleValues||={};object.angleValues[i]=niceNumber(degrees)+'°';
              if(Math.abs(Math.atan2(Math.sin(desired-oldB),Math.cos(desired-oldB)))<1e-6)document.querySelector('#draw-status').textContent='Angle accepted.';
            }else{object.angleValues||={};object.angleValues[target.index]=niceNumber(degrees)+'°';document.querySelector('#draw-status').textContent='Angle annotation updated; geometry is unchanged.';}
          }else{
            const a=drawingDraft.objects.find(item=>item.id===target.first.objectId),b=drawingDraft.objects.find(item=>item.id===target.second.objectId);
            if(!a||!b){document.querySelector('#draw-status').textContent='A connected line was removed; angle edit cancelled.';return false;}
            const endpoint=(line,index)=>worldPoint(line,objectVertices(line)[index]);
            const anchor=endpoint(a,target.first.index),fixed=endpoint(a,1-target.first.index),moving=endpoint(b,1-target.second.index),radius=Math.hypot(moving.x-anchor.x,moving.y-anchor.y);
            const angleA=Math.atan2(fixed.y-anchor.y,fixed.x-anchor.x),oldB=Math.atan2(moving.y-anchor.y,moving.x-anchor.x),cross=(fixed.x-anchor.x)*(moving.y-anchor.y)-(fixed.y-anchor.y)*(moving.x-anchor.x),sign=cross<0?-1:1,desired=angleA+sign*degrees*Math.PI/180;
            if(drawingDraft.dynamicDimensions!==false){const next={x:anchor.x+Math.cos(desired)*radius,y:anchor.y+Math.sin(desired)*radius};const start=target.second.index===0?anchor:next,end=target.second.index===1?anchor:next;setLineEndpoints(b,start,end);}
            drawingDraft.angleAnnotations||=[];drawingDraft.angleAnnotations=drawingDraft.angleAnnotations.filter(item=>!(item.first?.objectId===a.id&&item.second?.objectId===b.id));
            drawingDraft.angleAnnotations.push({point:anchor,first:target.first,second:target.second,value:niceNumber(degrees)+'°'});
            document.querySelector('#draw-status').textContent=drawingDraft.dynamicDimensions===false?'Angle annotation updated; geometry is unchanged.':'Angle set and connected line rotated about the corner.';
          }
          document.querySelector('#angle-edit-value').value=niceNumber(degrees)+'°';anglePreviewDirty=false;if(beforeAngle===JSON.stringify({objects:drawingDraft.objects,angleAnnotations:drawingDraft.angleAnnotations||[]})){drawingUndo.pop();drawingRedo=redoBefore;document.querySelector('#draw-status').textContent='Angle already matches this value.';updateDrawingReadout();return true;}updateDrawingReadout();return true;
        }
        function openDrawingEditor(existing=null) {
          editingDrawingId=existing?.id||null;
          drawingDraft=existing?JSON.parse(JSON.stringify(existing)):{id:makeId(),type:'drawing',autoLabel:true,dynamicDimensions:true,selectedColor:'#f4f4f5',objects:[],erasures:[],canvasSize:'small',unitPx:(DRAW_H-80)/CANVAS_CAPACITIES.small,view:{zoom:1,cx:DRAW_W/2,cy:DRAW_H/2}};
          drawingDraft.objects ||= []; drawingDraft.erasures ||= [];
          drawingDraft.angleAnnotations||=[];
          selectedObjectId=null;selectedObjectIds.clear();drawingTarget=null;drawingLabelTarget=null;angleHover=null;anglePreviewDirty=false;snapIndicator=null;selectedShapeType=null;activeDrawTool='select';editorGesture=null;drawingUndo=[];drawingRedo=[];
          document.querySelector('#draw-title').textContent=existing?'Edit diagram':'Build a diagram';
          document.querySelector('#auto-label').checked=drawingDraft.autoLabel!==false;
          document.querySelector('#dynamic-dimensions').checked=drawingDraft.dynamicDimensions!==false;
          drawingDraft=migrateDrawing(drawingDraft);
          const savedSnaps=drawingDraft.snapSettings||{};if(savedSnaps.shapes!==undefined){if(savedSnaps.centers===undefined)savedSnaps.centers=savedSnaps.shapes;if(savedSnaps.edges===undefined)savedSnaps.edges=savedSnaps.shapes;delete savedSnaps.shapes;}
          drawingDraft.snapSettings={...SNAP_STATE,...savedSnaps};Object.assign(SNAP_STATE,drawingDraft.snapSettings);
          document.querySelectorAll('[data-snap]').forEach(button=>button.setAttribute('aria-pressed',String(SNAP_STATE[button.dataset.snap])));
          updateCanvasControls();syncDrawingPalette();syncArmedLineStatus();document.querySelector('#line-length-input').value=drawingDraft.armedLineLength?.label||'';
          setDrawingTool('select');
          document.querySelector('#draw-status').textContent='Drag on the board to draw. Use Zoom and Pan for details.';
          drawDialog.showModal();syncDrawingDivider();updateDrawingReadout();
        }
        function syncDrawingInputs() {
          const cornerInput=document.querySelector('#drawing-text-value'),angleInput=document.querySelector('#angle-edit-value');
          cornerInput.disabled=!['corner-label','object-label'].includes(drawingLabelTarget?.type||drawingTarget?.type);
          angleInput.disabled=!['polygon-angle','line-angle'].includes(drawingTarget?.type);
        }
        function openSelectionContext(object,point) {
          const vertex=nearestVertex(point,20),isCorner=object.kind!=='line'&&vertex?.object.id===object.id;
          const edge=object.kind==='line'?{object,index:0}:nearestEdge(point,22);
          if(isCorner){drawingLabelTarget={type:'corner-label',objectId:object.id,index:vertex.index};drawingTarget=object.kind==='line'?null:{type:'polygon-angle',objectId:object.id,index:vertex.index};drawOptionsPanel.dataset.activeTool='selection-corner';drawOptionsTitle.textContent=`Selection · ${object.kind==='line'?'Line endpoint':'Corner'}`;document.querySelector('#drawing-text-value').value=object.customLabels?.[vertex.index]||'';document.querySelector('#angle-edit-value').value=object.angleValues?.[vertex.index]||'';drawOptionsPanel.querySelectorAll('[data-option-section]').forEach(section=>section.hidden=!['define','lines and angles','style'].includes(section.dataset.optionSection));}
          else if(edge?.object.id===object.id){drawingLabelTarget={type:'object-label',objectId:object.id};drawingTarget={type:object.kind==='line'?'line-length':'edge-length',objectId:object.id,index:edge.index};drawOptionsPanel.dataset.activeTool='selection-line';drawOptionsTitle.textContent='Selection · Line';document.querySelector('#dimension-edit-value').value=object.edgeValues?.[edge.index]||'';document.querySelector('#drawing-text-value').value=object.label||'';drawOptionsPanel.querySelectorAll('[data-option-section]').forEach(section=>section.hidden=!['define','style'].includes(section.dataset.optionSection));}
          else{drawingLabelTarget={type:'object-label',objectId:object.id};drawingTarget=null;drawOptionsPanel.dataset.activeTool='selection-object';drawOptionsTitle.textContent='Selection · Object';document.querySelector('#drawing-text-value').value=object.label||'';drawOptionsPanel.querySelectorAll('[data-option-section]').forEach(section=>section.hidden=!['define','style'].includes(section.dataset.optionSection));}
          drawOptionsPanel.hidden=false;manualShapePicker.hidden=true;drawOptionsPanel.dataset.angleSelected='true';syncDrawingInputs();
          const selectButton=drawToolPanel.querySelector('[data-editor-tool="select"]'),rect=selectButton.getBoundingClientRect(),workspaceRect=drawWorkspace.getBoundingClientRect();drawOptionsPanel.style.top=Math.max(8,Math.min(workspaceRect.height-drawOptionsPanel.offsetHeight-8,rect.top-workspaceRect.top))+'px';
        }
        function setDrawingTool(tool) {
          if(tool!==activeDrawTool){
            if(activeDrawTool==='angle'&&['polygon-angle','line-angle'].includes(drawingTarget?.type))drawingTarget=null;
            if(activeDrawTool==='label'&&drawingTarget?.type==='corner-label'){drawingTarget=null;document.querySelector('#drawing-text-value').value='';}
          }
          selectedShapeType=null;
          angleHover=null;
          if(tool!=='angle')anglePreviewDirty=false;
          drawingLabelTarget=null;
          activeDrawTool=tool;
          document.querySelectorAll('[data-editor-tool]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.editorTool===tool)));
          document.querySelectorAll('[data-new-shape]').forEach(button=>button.setAttribute('aria-pressed','false'));
          syncDrawingInputs();
          const hints={select:'Drag the blank canvas to pan. Ctrl/Cmd-drag to select multiple objects; drag an object to move it.',text:'Click the board to place an editable text box. Drag its top strip to move; handles resize it.',label:'Click a corner to label it, or a side to edit its displayed length.',angle:'Click a polygon corner or shared line endpoint to set its angle. Drag blank canvas to pan.',fill:'Choose a color, then click a closed shape or line.',freehand:'Press and drag to draw a freehand stroke.',pan:'Drag the board to pan.'};
          document.querySelector('#draw-status').textContent=hints[tool]||'';
        }
        function svgCoordinates(event) { return drawingPoint(event); }
        function worldToLocal(object,point) { return localPoint(object,point); }
        function nearestObject(point,target) {
          const id=target?.closest?.('[data-object-id]')?.dataset.objectId;
          if(id)return drawingDraft.objects.find(obj=>obj.id===id)||null;
          const screenTolerance=screenCoordinateSize(drawingCanvas,20);
          for(const object of drawingDraft.objects) if(object.kind==='circle'&&Math.abs(Math.hypot(point.x-object.cx,point.y-object.cy)-object.w/2)<screenTolerance)return object;
          for(const object of drawingDraft.objects) if(object.kind==='cylinder'&&Math.abs(point.x-object.cx)<object.w/2+screenTolerance&&Math.abs(point.y-object.cy)<object.h/2+screenTolerance)return object;
          for(const object of drawingDraft.objects) if(object.kind==='ellipse'){const local=localPoint(object,point),rx=Math.max(1,object.w/2),ry=Math.max(1,object.h/2),normalized=Math.hypot(local.x/rx,local.y/ry);if(Math.abs(normalized-1)*Math.min(rx,ry)<screenTolerance)return object;}
          for(const object of drawingDraft.objects) if(object.kind==='ink'){const pts=object.points||[],inkTolerance=screenCoordinateSize(drawingCanvas,12);for(let i=0;i+1<pts.length;i++){const near=DRAW_GEOMETRY?DRAW_GEOMETRY.nearestPointOnSegment(point,pts[i],pts[i+1]):null;if(near&&Math.hypot(near.x-point.x,near.y-point.y)<inkTolerance)return object;}}
          const edge=nearestEdge(point,16);return edge?.object||shapeAtPoint(point);
        }
        function objectBoundsWorld(object){
          let points=object.kind==='ink'?(object.points||[]):objectVerticesWorld(object);
          if(points.length<2){const halfW=Math.max(1,object.w||1)/2,halfH=Math.max(1,object.h||1)/2;points=[worldPoint(object,{x:-halfW,y:-halfH}),worldPoint(object,{x:halfW,y:-halfH}),worldPoint(object,{x:halfW,y:halfH}),worldPoint(object,{x:-halfW,y:halfH})];}
          return {left:Math.min(...points.map(point=>point.x)),right:Math.max(...points.map(point=>point.x)),top:Math.min(...points.map(point=>point.y)),bottom:Math.max(...points.map(point=>point.y))};
        }
        function startResize(object,handle,point) {
          if(object.kind==='line'){
            const endpointIndex=handle==='e'?1:0,opposite=worldPoint(object,objectVertices(object)[1-endpointIndex]);
            return {type:'line-endpoint',object,handle,endpointIndex,anchor:opposite,original:JSON.parse(JSON.stringify(object))};
          }
          const local=worldToLocal(object,point), sx=handle.includes('w')?-1:handle.includes('e')?1:0, sy=handle.includes('n')?-1:handle.includes('s')?1:0;
          return {type:'resize',object,handle,start:point,original:JSON.parse(JSON.stringify(object)),sx,sy,anchor:{x:sx?-sx*object.w/2:0,y:sy?-sy*object.h/2:0},local};
        }
        function selectDrawingLabelTarget(point) {
          const valueField=document.querySelector('#drawing-text-value'),value=valueField.value.trim(),vertex=nearestVertex(point,28);
          if(vertex){drawingTarget={type:'corner-label',objectId:vertex.object.id,index:vertex.index};syncDrawingInputs();if(!value){valueField.focus();document.querySelector('#draw-status').textContent='Type the corner label, then press Enter.';return;}
            pushDrawingUndo();vertex.object.customLabels||={};vertex.object.customLabels[vertex.index]=value;valueField.value='';document.querySelector('#draw-status').textContent=`Corner labeled ${value}.`;updateDrawingReadout();return;}
          const edge=nearestEdge(point,24);if(!edge){drawingTarget=null;syncDrawingInputs();document.querySelector('#draw-status').textContent='Point at a corner or line to label it.';return;}
          drawingTarget={type:edge.object.kind==='line'?'line-length':'edge-length',objectId:edge.object.id,index:edge.index};
          syncDrawingInputs();
          const input=document.querySelector('#dimension-edit-value');input.value=edge.object.edgeValues?.[edge.index]||'';
          document.querySelector('#draw-status').textContent=input.value?'Edit this displayed side length in the toolbar.':'Enter a side length in the toolbar, then press Insert.';input.focus();
        }
        function selectAngleTarget(point) {
          anglePreviewDirty=false;
          const angleInput=document.querySelector('#angle-edit-value'),joint=connectedLineJointAt(point,32),vertex=nearestVertex(point,30);if(joint){
            const endpoints=[joint.first,joint.second];drawingTarget={type:'line-angle',first:endpoints[0],second:endpoints[1]};syncDrawingInputs();
            const firstLine=drawingDraft.objects.find(item=>item.id===endpoints[0].objectId),secondLine=drawingDraft.objects.find(item=>item.id===endpoints[1].objectId),a=objectVerticesWorld(firstLine)[1-endpoints[0].index],b=objectVerticesWorld(secondLine)[1-endpoints[1].index],v=joint.point,u={x:a.x-v.x,y:a.y-v.y},w={x:b.x-v.x,y:b.y-v.y},degrees=Math.acos(Math.max(-1,Math.min(1,(u.x*w.x+u.y*w.y)/(Math.hypot(u.x,u.y)*Math.hypot(w.x,w.y)))))*180/Math.PI;
            angleInput.value=(drawingDraft.angleAnnotations||[]).find(item=>(item.first?.objectId===endpoints[0].objectId&&item.first?.index===endpoints[0].index&&item.second?.objectId===endpoints[1].objectId&&item.second?.index===endpoints[1].index)||(item.first?.objectId===endpoints[1].objectId&&item.first?.index===endpoints[1].index&&item.second?.objectId===endpoints[0].objectId&&item.second?.index===endpoints[0].index))?.value||'';drawOptionsPanel.hidden=false;drawOptionsPanel.dataset.activeTool='angle';drawOptionsPanel.dataset.angleSelected='true';document.querySelector('#draw-status').textContent='Connected corner selected. Enter an angle and press Enter.';updateDrawingReadout();requestAnimationFrame(()=>{angleInput.focus();angleInput.select();});return;
          }
          if(!vertex){drawingTarget=null;syncDrawingInputs();document.querySelector('#draw-status').textContent='Click a connected corner.';return;}
          if(vertex.object.kind==='line'){
            const endpoints=[];for(const object of drawingDraft.objects)if(object.kind==='line')objectVerticesWorld(object).forEach((p,index)=>{if(Math.hypot(p.x-vertex.point.x,p.y-vertex.point.y)<=screenCoordinateSize(drawingCanvas,10))endpoints.push({objectId:object.id,index,point:p});});
            if(endpoints.length!==2||endpoints[0].objectId===endpoints[1].objectId){drawingTarget=null;syncDrawingInputs();document.querySelector('#draw-status').textContent='Angle needs exactly two line segments joined at this endpoint.';return;}
            drawingTarget={type:'line-angle',first:endpoints[0],second:endpoints[1]};
            syncDrawingInputs();
            const firstLine=drawingDraft.objects.find(item=>item.id===endpoints[0].objectId),secondLine=drawingDraft.objects.find(item=>item.id===endpoints[1].objectId),a=objectVerticesWorld(firstLine)[1-endpoints[0].index],b=objectVerticesWorld(secondLine)[1-endpoints[1].index],v=endpoints[0].point,u={x:a.x-v.x,y:a.y-v.y},w={x:b.x-v.x,y:b.y-v.y},degrees=Math.acos(Math.max(-1,Math.min(1,(u.x*w.x+u.y*w.y)/(Math.hypot(u.x,u.y)*Math.hypot(w.x,w.y)))))*180/Math.PI;
            angleInput.value=(drawingDraft.angleAnnotations||[]).find(item=>(item.first?.objectId===endpoints[0].objectId&&item.first?.index===endpoints[0].index&&item.second?.objectId===endpoints[1].objectId&&item.second?.index===endpoints[1].index)||(item.first?.objectId===endpoints[1].objectId&&item.first?.index===endpoints[1].index&&item.second?.objectId===endpoints[0].objectId&&item.second?.index===endpoints[0].index))?.value||'';drawOptionsPanel.hidden=false;drawOptionsPanel.dataset.activeTool='angle';drawOptionsPanel.dataset.angleSelected='true';document.querySelector('#draw-status').textContent='Connected corner selected. Enter an angle and press Enter.';updateDrawingReadout();requestAnimationFrame(()=>{angleInput.focus();angleInput.select();});return;
          }
          const points=objectVertices(vertex.object);if(points.length<3){drawingTarget=null;syncDrawingInputs();document.querySelector('#draw-status').textContent='Choose a corner with two attached sides.';return;}
          drawingTarget={type:'polygon-angle',objectId:vertex.object.id,index:vertex.index};syncDrawingInputs();angleInput.value=vertex.object.angleValues?.[vertex.index]||'';drawOptionsPanel.hidden=false;drawOptionsPanel.dataset.activeTool='angle';drawOptionsPanel.dataset.angleSelected='true';document.querySelector('#draw-status').textContent='Corner selected. Enter an angle and press Enter.';updateDrawingReadout();requestAnimationFrame(()=>{angleInput.focus();angleInput.select();});
        }
        function pointerDown(event) {
          if(!drawingDraft)return;
          drawingSnapGeometryCache=null;
          const point=svgCoordinates(event),target=event.target;
          drawOptionsPanel.hidden=true;
          const modifierMarquee=activeDrawTool==='select'&&!selectedShapeType&&(event.ctrlKey||event.metaKey)&&(event.button===0||(event.ctrlKey&&event.button===2));
          const rightPan=event.button===2&&!event.ctrlKey;
          event.preventDefault();
          drawingCanvas.setPointerCapture(event.pointerId);
          if(rightPan||activeDrawTool==='pan'){if(drawingPanPreview)finishDrawingPanPreview();drawingPanPreview={view:viewForModel(drawingDraft),dx:0,dy:0};drawingCanvas.style.willChange='transform';editorGesture={type:'pan',startClient:{x:event.clientX,y:event.clientY},originalView:{...drawingDraft.view}};return;}
          if(modifierMarquee){editorGesture={type:'marquee',start:point,current:point,baseSelection:new Set(selectedObjectIds),additive:event.shiftKey,hitObjectId:nearestObject(point,target)?.id||null,didMove:false};updateDrawingReadout();return;}
          if(activeDrawTool==='ink-eraser'){pushDrawingUndo();const stroke={points:[point],width:28};drawingDraft.erasures.push(stroke);editorGesture={type:'ink',stroke};updateDrawingReadout();return;}
          if(activeDrawTool==='shape-eraser'){const obj=nearestObject(point,target);if(obj){pushDrawingUndo();drawingDraft.objects=drawingDraft.objects.filter(item=>item.id!==obj.id);selectedObjectId=null;selectedObjectIds.delete(obj.id);updateDrawingReadout();}return;}
          if(activeDrawTool==='freehand'){const object={id:makeId(),kind:'ink',cx:0,cy:0,w:DRAW_W,h:DRAW_H,rotation:0,points:[point],width:Math.max(2,screenCoordinateSize(drawingCanvas,3)),strokeColor:drawingDraft.selectedColor||'#f4f4f5',fillColor:null,edgeValues:[],angleValues:{},customLabels:{},autoLabels:true};editorGesture={type:'freehand',object,start:point};renderDiagram(drawingCanvas,drawingDraft,true);return;}
          if(activeDrawTool==='text'){
            const existing=nearestObject(point,target);
            if(existing?.kind==='text'){selectedObjectId=existing.id;selectedObjectIds=new Set([existing.id]);if(target.closest?.('textarea')){updateDrawingReadout();requestAnimationFrame(()=>drawingCanvas.querySelector(`[data-object-id="${existing.id}"] textarea`)?.focus());return;}editorGesture={type:'move',object:existing,start:point,original:JSON.parse(JSON.stringify(existing)),didMove:false};updateDrawingReadout();return;}
            const object={id:makeId(),kind:'text',cx:point.x,cy:point.y,text:'',w:160,h:78,rotation:0,strokeColor:drawingDraft.selectedColor};selectedObjectId=object.id;editorGesture={type:'create-text',object,point};updateDrawingReadout();return;
          }
          if(activeDrawTool==='label'){selectDrawingLabelTarget(point);return;}
          if(activeDrawTool==='fill'){
            const object=nearestObject(point,target);if(!object){document.querySelector('#draw-status').textContent='Select a shape or line to apply the chosen color.';return;}
            const color=drawingDraft.selectedColor||'#f4f4f5',mode=drawingDraft.colorTarget||'stroke';
            if(mode==='fill'&&['line','ink','text'].includes(object.kind)){document.querySelector('#draw-status').textContent='Fill applies to closed shapes only.';return;}
            const priorColor=mode==='stroke'?object.strokeColor:object.fillColor;if(priorColor===color)return;pushDrawingUndo();
            if(mode==='stroke'){object.strokeColor=color;if(object.kind==='ink')object.color=color;document.querySelector('#draw-status').textContent='Stroke color applied to the selected object.';}
            else{object.fillColor=color;document.querySelector('#draw-status').textContent='Fill color applied to the selected shape.';}
            updateDrawingReadout();return;
          }
          const handle=target.closest?.('[data-handle]');
          // With the Line tool armed, grabbing a line's endpoint handle chains
          // a new segment from that joint instead of resizing the old line.
          if(handle&&!(selectedShapeType==='line'&&['e','w'].includes(handle.dataset.handle)&&drawingDraft.objects.find(item=>item.id===handle.dataset.objectId)?.kind==='line')){
            const object=drawingDraft.objects.find(item=>item.id===handle.dataset.objectId);if(!object)return;
            selectedObjectId=object.id;selectedObjectIds=new Set([object.id]);pushDrawingUndo();
            if(handle.dataset.handle==='rotate'&&object.kind==='line'){
              const original=JSON.parse(JSON.stringify(object)),anchor=worldPoint(original,{x:-original.w/2,y:0});editorGesture={type:'rotate-line',object,original,anchor,startPointerAngle:Math.atan2(point.y-anchor.y,point.x-anchor.x),historyPushed:true};
            }
            else if(handle.dataset.handle==='rotate')editorGesture={type:'rotate',object,original:JSON.parse(JSON.stringify(object)),startAngle:Math.atan2(point.y-object.cy,point.x-object.cx),historyPushed:true};
            else {editorGesture=startResize(object,handle.dataset.handle,point);editorGesture.historyPushed=true;}
            updateDrawingReadout();return;
          }
          if(activeDrawTool==='angle'){
            const hasCorner=Boolean(connectedLineJointAt(point,32)||nearestVertex(point,30));
            if(hasCorner){
              // Defer the angle action until pointer-up. If this becomes a
              // drag, the regular object-move gesture takes over instead.
              const object=nearestObject(point,target);
              editorGesture={type:'angle-pick',point,startClient:{x:event.clientX,y:event.clientY},object,original:object?JSON.parse(JSON.stringify(object)):null};
              if(object){selectedObjectId=object.id;selectedObjectIds=new Set([object.id]);}
              return;
            }
            const object=nearestObject(point,target);
            if(object){selectedObjectId=object.id;selectedObjectIds=new Set([object.id]);editorGesture={type:'move',object,start:point,original:JSON.parse(JSON.stringify(object)),didMove:false};openSelectionContext(object,point);updateDrawingReadout();return;}
            drawingTarget=null;anglePreviewDirty=false;syncDrawingInputs();drawOptionsPanel.hidden=true;
            document.querySelector('#draw-status').textContent='Drag empty canvas to pan, or click a corner to define its angle.';
            if(drawingPanPreview)finishDrawingPanPreview();
            drawingPanPreview={view:viewForModel(drawingDraft),dx:0,dy:0};
            drawingCanvas.style.willChange='transform';
            editorGesture={type:'pan',startClient:{x:event.clientX,y:event.clientY},originalView:{...drawingDraft.view}};
            return;
          }
          // Keep the line tool armed for rapid segment creation, but give an
          // existing line's visible hit target priority so it can still move.
          // Starting the drag at an existing endpoint instead chains a new
          // segment onto that joint.
          let chainFromEndpoint=false,chainStart=null;
          if(selectedShapeType==='line'&&!event.shiftKey){
            const hit=nearestObject(point,target);
            if(hit?.kind==='line'){
              chainStart=objectVerticesWorld(hit).find(p=>Math.hypot(p.x-point.x,p.y-point.y)<=screenCoordinateSize(drawingCanvas,18))||null;
              if(chainStart)chainFromEndpoint=true;
              else{
                selectedObjectId=hit.id;selectedObjectIds=new Set([hit.id]);
                editorGesture={type:'move',object:hit,start:point,original:JSON.parse(JSON.stringify(hit)),didMove:false};
                openSelectionContext(hit,point);updateDrawingReadout();return;
              }
            }
          }
          if(selectedShapeType){
            // Clicking the already-selected object selects/moves it; it must
            // never spawn another object underneath the pointer. Chaining a
            // new segment from its endpoint is the one exception.
            if(nearestObject(point,target)?.id===selectedObjectId&&selectedObjectId&&!chainFromEndpoint)selectedShapeType=null;
            else{
              const createPoint=chainStart||point;
              const object=selectedShapeType==='regular-polygon'?newShape('custom',createPoint.x,createPoint.y,10,10):newShape(selectedShapeType,createPoint.x,createPoint.y,10,10);
              if(selectedShapeType==='regular-polygon'){object.regularPolygonSides=manualPolygonSides;object.customPoints=GEOMETRY_ENGINE?GEOMETRY_ENGINE.regularPolygonPoints(manualPolygonSides,5):[];}
              if(object.kind==='line'&&drawingDraft.armedLineLength)object.edgeValues=[drawingDraft.armedLineLength.label];
              object.strokeColor=drawingDraft.selectedColor||'#f4f4f5';
              editorGesture={type:'create',object,start:createPoint,previousSelectedObjectId:selectedObjectId};selectedObjectId=object.id;updateDrawingReadout();return;
            }
          }
          const object=nearestObject(point,target);
          if(object){selectedObjectId=object.id;if(selectedObjectIds.size>1&&selectedObjectIds.has(object.id)){editorGesture={type:'group-move',object,start:point,originals:[...selectedObjectIds].map(id=>drawingDraft.objects.find(item=>item.id===id)).filter(Boolean).map(item=>({id:item.id,original:JSON.parse(JSON.stringify(item))})),didMove:false};}else{selectedObjectIds=new Set([object.id]);editorGesture={type:'move',object,start:point,original:JSON.parse(JSON.stringify(object)),didMove:false};openSelectionContext(object,point);}}
          else{selectedObjectId=null;selectedObjectIds.clear();drawOptionsPanel.hidden=true;drawingTarget=null;syncDrawingInputs();if(activeDrawTool==='select')editorGesture={type:'pan',startClient:{x:event.clientX,y:event.clientY},originalView:{...drawingDraft.view}};}
          updateDrawingReadout();
          if(object?.kind==='text'&&target.closest?.('textarea'))requestAnimationFrame(()=>drawingCanvas.querySelector(`[data-object-id="${object.id}"] textarea`)?.focus());
        }
        function snapMove(object) {
          const center={x:object.cx,y:object.cy},target=snapPoint(center,object.id,14);
          if(target!==center){object.cx+=target.x-center.x;object.cy+=target.y-center.y;}
        }
        function pointerMove(event) {
          const point=svgCoordinates(event);
          if(!editorGesture){
            if(activeDrawTool==='label'){
              const vertex=nearestVertex(point,28),status=document.querySelector('#draw-status');
              if(vertex){const names=canonicalNameMap(drawingDraft),name=names.get(vertex.object.id+':'+vertex.index)||vertex.object.vertexLabels?.[vertex.index]||objectName(vertex.index);status.textContent=`Corner ${name} · click to edit its label.`;}
              else{const edge=nearestEdge(point,24);status.textContent=edge?'Side · click to edit its displayed length.':'Label tool · hover a corner or side.';}
            }
            return;
          }
          let g=editorGesture;
          if(g.type==='angle-pick'){
            if(Math.hypot(event.clientX-g.startClient.x,event.clientY-g.startClient.y)<4)return;
            if(g.object){editorGesture={type:'move',object:g.object,start:g.point,original:g.original,didMove:false};}
            else{
              if(drawingPanPreview)finishDrawingPanPreview();
              drawingPanPreview={view:viewForModel(drawingDraft),dx:0,dy:0};drawingCanvas.style.willChange='transform';
              editorGesture={type:'pan',startClient:g.startClient,originalView:{...drawingDraft.view}};
            }
          }
          g=editorGesture;
          if(g.type==='marquee'){g.current=point;if(!g.didMove&&Math.hypot(point.x-g.start.x,point.y-g.start.y)>screenCoordinateSize(drawingCanvas,4))g.didMove=true;renderDiagram(drawingCanvas,drawingDraft,true);return;}
          if(g.type==='ink'){g.stroke.points.push(point);renderDiagram(drawingCanvas,drawingDraft,true);return;}
          if(g.type==='freehand'){const pts=g.object.points,last=pts[pts.length-1];if(Math.hypot(point.x-last.x,point.y-last.y)>screenCoordinateSize(drawingCanvas,2))pts.push(point);renderDiagram(drawingCanvas,drawingDraft,true);return;}
          if(g.type==='pan'){
            if(drawingPanPreview){drawingPanPreview.dx=event.clientX-g.startClient.x;drawingPanPreview.dy=event.clientY-g.startClient.y;updateDrawingPanPreview();}return;
          }
          if(g.type==='create'){
            let start=g.start,end=point,object=g.object;
            if(object.regularPolygonSides){
              const radius=Math.max(screenCoordinateSize(drawingCanvas,20),Math.hypot(end.x-start.x,end.y-start.y));
              object.cx=start.x;object.cy=start.y;object.w=object.h=2*radius;
              if(GEOMETRY_ENGINE)object.customPoints=GEOMETRY_ENGINE.regularPolygonPoints(object.regularPolygonSides,radius);
          } else if(object.kind==='line'){
              // The drag origin is the fixed anchor. Only the live endpoint
              // can snap, so a single drawn line cannot latch both ends to
              // different surrounding objects.
              end=snapLinePoint(end,object.id);if(!snapIndicator)end=snapLineDirection(start,end,object.id);
              const armedLength=drawingDraft.armedLineLength;
              if(armedLength){const lengthPx=armedLength.value*unitPixelSize(drawingDraft),angle=Math.atan2(end.y-start.y,end.x-start.x);end={x:start.x+Math.cos(angle)*lengthPx,y:start.y+Math.sin(angle)*lengthPx};object.edgeValues=[armedLength.label];}
              object.h=screenCoordinateSize(drawingCanvas,4);setLineEndpoints(object,start,end);
          } else {
              const minimum=screenCoordinateSize(drawingCanvas,48);let w=Math.max(minimum,Math.abs(end.x-start.x)),h=Math.max(minimum,Math.abs(end.y-start.y)),cx=(start.x+end.x)/2,cy=(start.y+end.y)/2;
              if(object.kind==='square'||object.kind==='circle'){w=h=Math.max(w,h);}
              if(object.kind==='equilateral'){w=Math.max(w,h/(Math.sqrt(3)/2));h=w*Math.sqrt(3)/2;}
              if(object.kind==='rhombus')h=w/Math.sqrt(3);
              object.cx=cx;object.cy=cy;object.w=w;object.h=h;
              snapMove(object);
            }
          } else if(g.type==='move'){
            if(!g.didMove&&Math.hypot(point.x-g.start.x,point.y-g.start.y)>screenCoordinateSize(drawingCanvas,2)){pushDrawingUndo();g.didMove=true;g.historyPushed=true;}
            const original=g.original;g.object.cx=original.cx+point.x-g.start.x;g.object.cy=original.cy+point.y-g.start.y;
            if(g.object.kind==='line'&&SNAP_STATE.endpoints){const verts=objectVerticesWorld(g.object),snap=snapPoint(verts[0],g.object.id);g.object.cx+=snap.x-verts[0].x;g.object.cy+=snap.y-verts[0].y;}
            snapMove(g.object);
          } else if(g.type==='group-move'){
            if(!g.didMove&&Math.hypot(point.x-g.start.x,point.y-g.start.y)>screenCoordinateSize(drawingCanvas,2)){pushDrawingUndo();g.didMove=true;g.historyPushed=true;}
            const dx=point.x-g.start.x,dy=point.y-g.start.y;for(const item of g.originals){const object=drawingDraft.objects.find(shape=>shape.id===item.id);if(object){object.cx=item.original.cx+dx;object.cy=item.original.cy+dy;}}
          } else if(g.type==='resize'){
            const o=g.object,orig=g.original,l=localPoint(orig,point),a=g.anchor;
            let w=orig.w,h=orig.h,cx=orig.cx,cy=orig.cy;
            const centerX=g.sx?(l.x+a.x)/2:0,centerY=g.sy?(l.y+a.y)/2:0,angle=orig.rotation*Math.PI/180;
            const minimum=screenCoordinateSize(drawingCanvas,40);
            if(g.sx)w=Math.max(minimum,Math.abs(l.x-a.x));
            if(g.sy)h=Math.max(minimum,Math.abs(l.y-a.y));
            cx=orig.cx+centerX*Math.cos(angle)-centerY*Math.sin(angle);cy=orig.cy+centerX*Math.sin(angle)+centerY*Math.cos(angle);
            if(o.kind==='square'||o.kind==='circle')w=h=Math.max(w,h);
            if(o.kind==='equilateral')h=w*Math.sqrt(3)/2;
            if(o.kind==='rhombus'){if(g.sy&&!g.sx)w=h*Math.sqrt(3);else h=w/Math.sqrt(3);}
            if(o.kind==='custom'&&g.original.customPoints){
              const sx=g.sx?w/orig.w:1,sy=g.sy?h/orig.h:1;
              o.customPoints=g.original.customPoints.map(p=>({x:g.sx?a.x+(p.x-a.x)*sx-centerX:p.x-centerX,y:g.sy?a.y+(p.y-a.y)*sy-centerY:p.y-centerY}));
            }
            o.cx=cx;o.cy=cy;o.w=w;o.h=h;
          } else if(g.type==='rotate'){
            const now=Math.atan2(point.y-g.object.cy,point.x-g.object.cx);g.object.rotation=g.original.rotation+(now-g.startAngle)*180/Math.PI;
          } else if(g.type==='line-endpoint'){
            let dx=point.x-g.anchor.x,dy=point.y-g.anchor.y,length=Math.hypot(dx,dy)||.01;
            const measured=g.original.proportioned&&parseDimension(g.original.edgeValues?.[0]);
            if(measured&&drawingDraft.dynamicDimensions!==false)length=measured.value*unitPixelSize(drawingDraft);
            const movedFrom=worldPoint(g.original,objectVertices(g.original)[g.endpointIndex]);
            let end=snapLinePoint(point,g.object.id);const endpointWasSnapped=Boolean(snapIndicator);if(!endpointWasSnapped)end=snapLineDirection(g.anchor,end,g.object.id);if(!(endpointWasSnapped&&!measured)){const angle=Math.atan2(end.y-g.anchor.y,end.x-g.anchor.x);end={x:g.anchor.x+Math.cos(angle)*length,y:g.anchor.y+Math.sin(angle)*length};}
            if(g.endpointIndex===1)setLineEndpoints(g.object,g.anchor,end);else setLineEndpoints(g.object,end,g.anchor);
            // A shared vertex is shared: every other segment ending there
            // follows the move so the joint never splits apart.
            if(GEOMETRY_ENGINE){const endpoints=[];for(const other of drawingDraft.objects){if(other.kind!=='line'||other.id===g.object.id)continue;objectVerticesWorld(other).forEach((p,index)=>endpoints.push({objectId:other.id,index,point:p}));}for(const peer of GEOMETRY_ENGINE.coincidentEndpoints(endpoints,movedFrom,Math.max(.01,screenCoordinateSize(drawingCanvas,4)),g.object.id)){const other=drawingDraft.objects.find(item=>item.id===peer.objectId);if(!other)continue;const fixed=objectVerticesWorld(other)[1-peer.index];if(peer.index===1)setLineEndpoints(other,fixed,end);else setLineEndpoints(other,end,fixed);}}
          } else if(g.type==='rotate-line'){
            const rawEnd=DRAW_GEOMETRY.pointAt(g.anchor,g.original.w,Math.atan2(point.y-g.anchor.y,point.x-g.anchor.x)),end=snapLineDirection(g.anchor,rawEnd,g.object.id),degrees=((Math.atan2(end.y-g.anchor.y,end.x-g.anchor.x)*180/Math.PI)%360+360)%360;
            const snappedDirection=snapIndicator?.type==='angle';setLineEndpoints(g.object,g.anchor,end);angleSnapLabel=`${niceNumber(degrees)}°`;
            if(GEOMETRY_ENGINE){const movedFrom=worldPoint(g.original,objectVertices(g.original)[1]),endpoints=[];for(const other of drawingDraft.objects){if(other.kind!=='line'||other.id===g.object.id)continue;objectVerticesWorld(other).forEach((p,index)=>endpoints.push({objectId:other.id,index,point:p}));}for(const peer of GEOMETRY_ENGINE.coincidentEndpoints(endpoints,movedFrom,Math.max(.01,screenCoordinateSize(drawingCanvas,4)),g.object.id)){const other=drawingDraft.objects.find(item=>item.id===peer.objectId);if(!other)continue;const fixed=objectVerticesWorld(other)[1-peer.index];if(peer.index===1)setLineEndpoints(other,fixed,end);else setLineEndpoints(other,end,fixed);}}
            snapIndicator={point:end,angleLabel:snappedDirection?snapIndicator.angleLabel:''};document.querySelector('#draw-status').textContent=snapIndicator.angleLabel?`Snapped ${snapIndicator.angleLabel}`:`Rotation ${angleSnapLabel}`;
          }
          renderDiagram(drawingCanvas,drawingDraft,true);
        }
        function pointerUp(event) {
          if(!editorGesture)return;
          const g=editorGesture,point=svgCoordinates(event);
          if(g.type==='marquee'){
            if(g.didMove){const left=Math.min(g.start.x,point.x),right=Math.max(g.start.x,point.x),top=Math.min(g.start.y,point.y),bottom=Math.max(g.start.y,point.y);selectedObjectIds=g.additive?new Set(g.baseSelection):new Set();for(const object of drawingDraft.objects){const bounds=objectBoundsWorld(object);if(bounds.right>=left&&bounds.left<=right&&bounds.bottom>=top&&bounds.top<=bottom)selectedObjectIds.add(object.id);}}
            else if(g.hitObjectId){selectedObjectIds=new Set(g.baseSelection);if(selectedObjectIds.has(g.hitObjectId))selectedObjectIds.delete(g.hitObjectId);else selectedObjectIds.add(g.hitObjectId);}
            else if(!g.additive)selectedObjectIds.clear();
            selectedObjectId=[...selectedObjectIds].at(-1)||null;editorGesture=null;
            if(selectedObjectIds.size===1){const selected=drawingDraft.objects.find(item=>item.id===selectedObjectId);if(selected)openSelectionContext(selected,point);}
            else drawOptionsPanel.hidden=true;
            updateDrawingReadout();return;
          }
          if(g.type==='pan'){finishDrawingPanPreview();editorGesture=null;return;}
          if(g.type==='angle-pick'){editorGesture=null;selectAngleTarget(g.point);return;}
          if(g.type==='move'&&!g.didMove&&g.object.autoShape){const now=Date.now();if(lineClickRecord.id===g.object.id&&now-lineClickRecord.at<850)lineClickRecord.count++;else lineClickRecord={id:g.object.id,at:now,count:1};lineClickRecord.at=now;if(lineClickRecord.count>=3){editorGesture=null;lineClickRecord={id:null,at:0,count:0};openAutoDraw(g.object);return;}}
          if(g.type==='freehand'){const pts=g.object.points;let pathLength=0;for(let i=0;i+1<pts.length;i++)pathLength+=Math.hypot(pts[i+1].x-pts[i].x,pts[i+1].y-pts[i].y);editorGesture=null;snapIndicator=null;if(pts.length>1&&pathLength>screenCoordinateSize(drawingCanvas,6)){pushDrawingUndo();drawingDraft.objects.push(g.object);selectedObjectId=g.object.id;selectedObjectIds=new Set([g.object.id]);document.querySelector('#draw-status').textContent='Freehand stroke added.';}else document.querySelector('#draw-status').textContent='Stroke too short — press and drag to draw.';updateDrawingReadout();return;}
          if(g.type==='create'){
            if(g.object.kind==='line'&&Math.hypot(point.x-g.start.x,point.y-g.start.y)<screenCoordinateSize(drawingCanvas,8)){
              selectedObjectId=g.previousSelectedObjectId||null;
              snapIndicator=null;editorGesture=null;selectedShapeType='line';
              document.querySelectorAll('[data-new-shape]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.newShape==='line')));
              document.querySelector('#draw-status').textContent='Line tool ready. Drag on the canvas to draw a segment.';
              updateDrawingReadout();return;
            }
            const minimum=screenCoordinateSize(drawingCanvas,48);if(g.object.kind!=='line'&&!g.object.regularPolygonSides&&Math.hypot(g.object.w,g.object.h)<minimum){g.object.w=minimum*1.5;g.object.h=g.object.kind==='equilateral'?g.object.w*Math.sqrt(3)/2:g.object.kind==='rhombus'?g.object.w/Math.sqrt(3):minimum;}
            if(g.object.kind==='square'||g.object.kind==='circle')g.object.h=g.object.w;
            if(g.object.kind==='equilateral')g.object.h=g.object.w*Math.sqrt(3)/2;
            if(g.object.kind==='rhombus')g.object.h=g.object.w/Math.sqrt(3);
            pushDrawingUndo();
            drawingDraft.objects.push(g.object);selectedObjectId=g.object.id;selectedObjectIds=new Set([g.object.id]);
            if(g.object.kind==='line'){
              selectedShapeType='line';activeDrawTool='select';
              document.querySelectorAll('[data-editor-tool]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.editorTool==='select')));
              document.querySelectorAll('[data-new-shape]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.newShape==='line')));
              drawOptionsPanel.hidden=true;document.querySelector('#draw-status').textContent='Line added. Keep dragging to add connected segments, or choose Selection to edit it.';
            }else{selectedShapeType=null;setDrawingTool('select');openSelectionContext(g.object,point);}
          }
          if(g.type==='create-text'){pushDrawingUndo();drawingDraft.objects.push(g.object);selectedShapeType=null;setDrawingTool('select');selectedObjectId=g.object.id;selectedObjectIds=new Set([g.object.id]);updateDrawingReadout();requestAnimationFrame(()=>drawingCanvas.querySelector(`[data-object-id="${g.object.id}"] textarea`)?.focus());}
          else if(g.type==='move'&&!g.didMove&&g.object.kind==='text')requestAnimationFrame(()=>drawingCanvas.querySelector(`[data-object-id="${g.object.id}"] textarea`)?.focus());
          if(g.type==='rotate-line')angleSnapLabel='';
          snapIndicator=null;editorGesture=null;updateDrawingReadout();
        }
        function cancelDrawingGesture() {
          const gesture=editorGesture;if(!gesture)return;
          if(gesture.type==='pan'&&drawingPanPreview){drawingPanPreview=null;drawingCanvas.style.transform='';drawingCanvas.style.willChange='';}
          if(gesture.type==='ink'){drawingDraft.erasures.pop();}
          if(gesture.type==='move'&&gesture.didMove||['resize','line-endpoint','rotate','rotate-line'].includes(gesture.type)){
            const index=drawingDraft.objects.findIndex(item=>item.id===gesture.object.id);if(index>=0)drawingDraft.objects[index]=gesture.original;
          }
          if(gesture.type==='group-move'&&gesture.didMove)for(const item of gesture.originals){const index=drawingDraft.objects.findIndex(shape=>shape.id===item.id);if(index>=0)drawingDraft.objects[index]=item.original;}
          if(gesture.historyPushed)drawingUndo.pop();
          drawingRedo=[];editorGesture=null;snapIndicator=null;angleSnapLabel='';if(['create','create-text'].includes(gesture.type)){selectedShapeType=null;setDrawingTool('select');}document.querySelector('#draw-status').textContent='Gesture cancelled.';updateDrawingReadout();
        }
        function undoDrawing() {
          const previous=drawingUndo.pop();if(!previous)return;drawingRedo.push(copyDrawingState());restoreDrawingState(previous);
        }
        function redoDrawing() {
          const next=drawingRedo.pop();if(!next)return;drawingUndo.push(copyDrawingState());restoreDrawingState(next);
        }
        function restoreDrawingState(snapshot) {
          drawingDraft.objects=snapshot.objects;drawingDraft.erasures=snapshot.erasures;drawingDraft.angleAnnotations=snapshot.angleAnnotations||[];
          drawingDraft.canvasSize=snapshot.canvasSize||drawingDraft.canvasSize;drawingDraft.unitPx=snapshot.unitPx||drawingDraft.unitPx;if(snapshot.view)drawingDraft.view=snapshot.view;updateCanvasControls();
          drawingDraft.dynamicDimensions=snapshot.dynamicDimensions??drawingDraft.dynamicDimensions;drawingDraft.selectedColor=snapshot.selectedColor||drawingDraft.selectedColor;drawingDraft.colorTarget=snapshot.colorTarget||drawingDraft.colorTarget;drawingDraft.snapSettings=snapshot.snapSettings||drawingDraft.snapSettings;Object.assign(SNAP_STATE,drawingDraft.snapSettings||{});drawingDraft.armedLineLength=snapshot.armedLineLength||null;
          drawingDraft.autoLabel=snapshot.autoLabel??drawingDraft.autoLabel;document.querySelector('#auto-label').checked=drawingDraft.autoLabel!==false;document.querySelector('#dynamic-dimensions').checked=drawingDraft.dynamicDimensions!==false;document.querySelectorAll('[data-snap]').forEach(button=>button.setAttribute('aria-pressed',String(SNAP_STATE[button.dataset.snap])));syncDrawingPalette();syncArmedLineStatus();
          selectedObjectId=null;selectedObjectIds.clear();editorGesture=null;updateDrawingReadout();
        }
        function saveDrawing() {
          if(!drawingDraft)return;
          drawingDraft.type='drawing';drawingDraft.autoLabel=document.querySelector('#auto-label').checked;
          drawingDraft.initialObjects ||= JSON.parse(JSON.stringify(drawingDraft.objects||[]));
          drawingDraft.initialErasures ||= JSON.parse(JSON.stringify(drawingDraft.erasures||[]));
          const index=widgets.findIndex(widget=>widget.id===editingDrawingId);
          if(index>=0)widgets[index]=drawingDraft;else widgets.push(drawingDraft);
          recordConsoleEntry('info', `Drawing ${index>=0?'updated':'added'} [${(drawingDraft.objects||[]).length} objects]`);
          renderWidgets();saveDraft();drawDialog.close();drawingDraft=null;
        }
        let activeAttachmentDrag=null;
        function attachmentCards(){return widgets.filter(widget=>widget.type!=='question');}
        function ensureAttachmentLayout(){
          let nextRow=1;
          for(const widget of attachmentCards()){
            const legacyWidth=widget.attachmentSize?.width;
            widget.layoutSpan=Math.max(3,Math.min(12,Math.round(widget.layoutSpan||((Number.isFinite(legacyWidth)?legacyWidth/Math.max(1,noteWidgets.clientWidth):1)*12))));
            if(!Number.isFinite(widget.layoutRow)){widget.layoutRow=nextRow;widget.layoutColumn=1;}
            widget.layoutColumn=Math.max(1,Math.min(12,Number(widget.layoutColumn)||1));
            widget.layoutSpan=Math.min(widget.layoutSpan,13-widget.layoutColumn);
            nextRow=Math.max(nextRow,widget.layoutRow+1);
          }
          normalizeAttachmentLayout();
        }
        function normalizeAttachmentLayout(){
          const placed=[];
          for(const widget of attachmentCards().sort((a,b)=>a.layoutRow-b.layoutRow||a.layoutColumn-b.layoutColumn)){
            let row=widget.layoutRow;
            while(placed.some(other=>other.layoutRow===row&&widget.layoutColumn<=other.layoutColumn+other.layoutSpan-1&&widget.layoutColumn+widget.layoutSpan-1>=other.layoutColumn))row++;
            widget.layoutRow=row;placed.push(widget);
          }
        }
        function setAttachmentDrop(sourceId,targetId,zone){
          const source=widgets.find(widget=>widget.id===sourceId),target=widgets.find(widget=>widget.id===targetId);
          if(!source)return;
          if(!target){source.layoutRow=Math.max(0,...attachmentCards().filter(item=>item.id!==sourceId).map(item=>item.layoutRow))+1;source.layoutColumn=1;source.layoutSpan=12;}
          else if(zone==='left'||zone==='right'){
            let targetSpan=target.layoutSpan;
            if(targetSpan===12||targetSpan>9)targetSpan=6;
            const sourceSpan=12-targetSpan;
            for(const item of attachmentCards())if(item.id!==sourceId&&item.id!==targetId&&item.layoutRow===target.layoutRow)item.layoutRow++;
            target.layoutSpan=targetSpan;target.layoutColumn=zone==='left'?sourceSpan+1:1;
            source.layoutRow=target.layoutRow;source.layoutColumn=zone==='left'?1:target.layoutColumn+targetSpan;source.layoutSpan=sourceSpan;
          } else {
            const row=target.layoutRow+(zone==='after'?1:0);
            for(const item of attachmentCards())if(item.id!==sourceId&&item.layoutRow>=row)item.layoutRow++;
            source.layoutRow=row;source.layoutColumn=1;source.layoutSpan=12;
          }
          normalizeAttachmentLayout();saveDraft();renderWidgets();
        }
        function makeWidgetDraggable(card, widget, grip) {
          card.classList.add('widget-attachment');card.dataset.widgetId=widget.id;
          grip.className='widget-drag-handle';grip.type='button';grip.textContent='⠿';grip.setAttribute('aria-label','Drag attachment');grip.title='Drag the attachment';
          card.addEventListener('pointerdown',event=>{
            if(event.target.closest('button:not(.widget-drag-handle),input,textarea,select,a,.widget-controls,.widget-resize-handle'))return;
            const rect=card.getBoundingClientRect();
            activeAttachmentDrag={id:widget.id,x:event.clientX,y:event.clientY,offsetX:event.clientX-rect.left,offsetY:event.clientY-rect.top,targetId:null,zone:null,moved:false,ghost:null,sourceSpan:widget.layoutSpan,baseVisualHeight:card.querySelector('.widget-visual')?.getBoundingClientRect().height||360};
            try{card.setPointerCapture(event.pointerId);}catch(_){}
          });
          card.addEventListener('pointermove',event=>{
            const drag=activeAttachmentDrag;if(!drag||drag.id!==widget.id)return;
            if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>5)drag.moved=true;
            if(!drag.moved)return;
            event.preventDefault();
            if(!drag.ghost){
              drag.ghost=card.cloneNode(true);drag.ghost.classList.add('attachment-drag-preview');drag.ghost.classList.remove('is-dragging');drag.ghost.removeAttribute('data-widget-id');
              drag.ghost.style.gridColumn='auto';drag.ghost.style.gridRow='auto';drag.ghost.style.left='0';drag.ghost.style.top='0';drag.ghost.style.width=`${card.getBoundingClientRect().width}px`;drag.ghost.style.height='auto';
              const sourceCanvases=card.querySelectorAll('canvas'),ghostCanvases=drag.ghost.querySelectorAll('canvas');sourceCanvases.forEach((source,index)=>{const copy=ghostCanvases[index];if(copy){copy.width=source.width;copy.height=source.height;try{copy.getContext('2d').drawImage(source,0,0);}catch(_){}}});
              document.body.append(drag.ghost);card.classList.add('is-dragging');
            }
            drag.ghost.style.left=`${event.clientX-drag.offsetX}px`;drag.ghost.style.top=`${event.clientY-drag.offsetY}px`;
            const hit=document.elementFromPoint(event.clientX,event.clientY)?.closest('.widget-attachment');
            noteWidgets.querySelectorAll('.drop-before,.drop-after,.drop-left,.drop-right').forEach(item=>item.classList.remove('drop-before','drop-after','drop-left','drop-right'));
            if(hit&&hit!==card){
              const rect=hit.getBoundingClientRect(),x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
              let zone;if(x<.28)zone='left';else if(x>.72)zone='right';else zone=y<.5?'before':'after';
              drag.targetId=hit.dataset.widgetId;drag.zone=zone;hit.classList.add(`drop-${zone}`);
              if(zone==='left'||zone==='right'){
                const target=widgets.find(item=>item.id===drag.targetId);let targetSpan=target.layoutSpan;
                if(targetSpan===12||targetSpan>9)targetSpan=6;
                const sourceSpan=12-targetSpan,gap=parseFloat(getComputedStyle(noteWidgets).columnGap)||18,track=(noteWidgets.clientWidth-gap*11)/12;
                drag.ghost.style.width=`${track*sourceSpan+gap*(sourceSpan-1)}px`;
                const visual=drag.ghost.querySelector('.widget-visual');if(visual)visual.style.height=`${Math.max(150,Math.min(1000,drag.baseVisualHeight*sourceSpan/Math.max(1,drag.sourceSpan)))}px`;
              } else {drag.ghost.style.width=`${noteWidgets.clientWidth}px`;const visual=drag.ghost.querySelector('.widget-visual');if(visual)visual.style.height='';}
            } else {drag.targetId=null;drag.zone='append';drag.ghost.style.width=`${noteWidgets.clientWidth}px`;const visual=drag.ghost.querySelector('.widget-visual');if(visual)visual.style.height='';}
          });
          const finish=event=>{
            const drag=activeAttachmentDrag;if(!drag||drag.id!==widget.id)return;activeAttachmentDrag=null;
            drag.ghost?.remove();card.classList.remove('is-dragging');
            noteWidgets.querySelectorAll('.drop-before,.drop-after,.drop-left,.drop-right').forEach(item=>item.classList.remove('drop-before','drop-after','drop-left','drop-right'));
            if(event.type!=='pointercancel'&&drag.moved&&drag.targetId!==widget.id)setAttachmentDrop(drag.id,drag.targetId,drag.zone||'after');
          };
          card.addEventListener('pointerup',finish);card.addEventListener('pointercancel',finish);
        }
        function makeWidgetResizable(card, visual, canvas, widget) {
          const span=Math.max(3,Math.min(12,Number(widget.layoutSpan)||12));
          widget.layoutSpan=span;card.style.gridColumn=`${widget.layoutColumn}/span ${span}`;card.style.gridRow=String(widget.layoutRow);
          const size=widget.attachmentSize;
          if(Number.isFinite(size?.height)){visual.style.height=`${size.height}px`;canvas.style.height='100%';}
          const handle=document.createElement('button');handle.type='button';handle.className='widget-resize-handle';handle.setAttribute('aria-label','Resize attachment');handle.title='Drag to resize';visual.append(handle);
          handle.addEventListener('pointerdown',event=>{
            event.preventDefault();event.stopPropagation();
            const rect=visual.getBoundingClientRect();
            const start={x:event.clientX,y:event.clientY,width:rect.width,height:rect.height,span,containerWidth:noteWidgets.clientWidth};let pendingSpan=span;
            const gap=parseFloat(getComputedStyle(noteWidgets).columnGap)||18,trackWidth=(start.containerWidth-gap*11)/12;
            handle.setPointerCapture(event.pointerId);
            const move=moveEvent=>{
              const nextSpan=Math.max(3,Math.min(13-widget.layoutColumn,Math.round(start.span+(moveEvent.clientX-start.x)/trackWidth)));pendingSpan=nextSpan;
              const proportionalHeight=start.height*nextSpan/start.span;
              card.style.gridColumn=`${widget.layoutColumn}/span ${nextSpan}`;visual.style.height=`${Math.max(150,Math.min(1000,proportionalHeight+moveEvent.clientY-start.y))}px`;canvas.style.height='100%';
            };
            const finish=()=>{
              handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',finish);handle.removeEventListener('pointercancel',finish);
              const finalRect=visual.getBoundingClientRect();widget.layoutSpan=pendingSpan;widget.attachmentSize={height:Math.round(finalRect.height)};normalizeAttachmentLayout();saveDraft();renderWidgets();
            };
            handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);
          });
        }
        function drawingCard(widget) {
          const card=document.createElement('section');card.className='drawing-card';
          const header=document.createElement('div');header.className='widget-header';
          const titleGroup=document.createElement('div');titleGroup.className='widget-title-group';
          const drag=document.createElement('button');drag.textContent='';
          const title=document.createElement('h3');title.className='widget-title';title.textContent='Diagram';
          const actions=document.createElement('div');actions.className='widget-controls';
          const edit=document.createElement('button');edit.type='button';edit.className='ui-button';edit.textContent='Edit';edit.addEventListener('click',()=>openDrawingEditor(widget));
          const undo=document.createElement('button');undo.type='button';undo.className='ui-button';undo.textContent='Undo';undo.addEventListener('click',()=>stepWidgetHistory(widget.id,'undo'));
          const redo=document.createElement('button');redo.type='button';redo.className='ui-button';redo.textContent='Redo';redo.addEventListener('click',()=>stepWidgetHistory(widget.id,'redo'));
          const reset=document.createElement('button');reset.type='button';reset.className='ui-button';reset.textContent='Default';reset.title='Restore original Auto Draw measurements';reset.addEventListener('click',()=>restoreDrawingDefaults(widget));
          const remove=document.createElement('button');remove.type='button';remove.className='ui-button danger-button';remove.textContent='Remove';remove.addEventListener('click',()=>removeWidget(widget.id));
          actions.append(widgetPlacementButton(widget),edit,undo,redo,reset,remove);titleGroup.append(drag,title);header.append(titleGroup,actions);makeWidgetDraggable(card,widget,drag);
          const visual=document.createElement('div');visual.className='widget-visual';
          const svg=svgElement('svg',{viewBox:'0 0 1000 600','aria-label':'Saved geometric diagram'});svg.classList.add('widget-canvas');renderDiagram(svg,widget,false);visual.append(svg);makeWidgetResizable(card,visual,svg,widget);
          const applyLabel=document.createElement('label');applyLabel.className='draw-helper settings-check';const apply=document.createElement('input');apply.type='checkbox';apply.checked=widget.applyFactsToShape??Boolean(widget.objects?.some(object=>object.autoShape));apply.addEventListener('change',()=>{widget.applyFactsToShape=apply.checked;error.textContent='';saveDraft();});applyLabel.append(apply,document.createTextNode('Apply values to shape'));
          const error=document.createElement('div');error.className='widget-message';error.setAttribute('role','status');
          const facts=document.createElement('div');facts.className='drawing-facts';renderEditableDrawingFacts(widget,facts,()=>{saveDraft();renderWidgets();},apply,error);
          card.append(header,visual,applyLabel,error,facts);return card;
        }

        function questionWidgetElement(widget) {
          delete widget.footnotes;
          delete widget.inSidebar;
          const card=document.createElement('section');card.className='question-card';
          const question=document.createElement('textarea');question.value=widget.question||'';question.placeholder='Write your question…';question.setAttribute('aria-label','Question');
          question.addEventListener('input',()=>{widget.question=question.value;saveDraft();});
          const remove=document.createElement('button');remove.type='button';remove.className='question-remove-button';remove.textContent='×';remove.setAttribute('aria-label','Remove question');remove.title='Remove question';
          remove.addEventListener('click',()=>removeWidget(widget.id));
          card.append(question,remove);return card;
        }

        function syncQuestionButton() {
          const button=document.querySelector('#question-note');
          if(button){
            const label=button.querySelector('.tool-label');
            if(label)label.textContent='Question';
            button.setAttribute('aria-label','Question');
            button.title='Question';
          }
        }

        function addQuestion() {
          closeHome();
          const question={id:makeId(),type:'question',question:''};widgets.push(question);
          recordConsoleEntry('info', 'Question added');
          renderWidgets();saveDraft();
          const card=questionBlocks.querySelector('.question-card:last-child');
          card?.scrollIntoView({behavior:'smooth',block:'center'});
          card?.querySelector('textarea')?.focus();
          syncQuestionButton();
        }

        /* --- Insert Number Line (separate from Auto Solve) --- */
        let numberLineDraft = null;
        let numberLineSourceWidgetId = null;
        let numberLineGeometry = null;
        let numberLineDragTarget = null;
        function numberLineEngine() { return globalThis.MathNoteNumberLine || null; }
        function numberLineSettingsFromDialog() {
          const value = id => document.querySelector(id)?.value;
          const tickRaw = value('#number-line-tick');
          const mode = numberLineDraft?.mode || 'basic';
          const settings = numberLineEngine()?.normalizeSettings({
            mode,
            lower: Number(value('#number-line-lower')),
            upper: Number(value('#number-line-upper')),
            extendLeft: document.querySelector('#number-line-extend-left')?.checked,
            extendRight: document.querySelector('#number-line-extend-right')?.checked,
            endpoint: document.querySelector('input[name="number-line-endpoint"]:checked')?.value || 'closed',
            direction: document.querySelector('input[name="number-line-direction"]:checked')?.value || 'right',
            boundary: Number(value('#number-line-boundary')),
            interval: mode === 'inequality' ? (numberLineDraft?.interval || null) : null,
            tickInterval: tickRaw === 'auto' || tickRaw === undefined ? 'auto' : Number(tickRaw)
          });
          const inequalityField = document.querySelector('#number-line-inequality-input');
          if (settings && mode === 'inequality' && inequalityField && document.activeElement !== inequalityField) {
            try { inequalityField.value = numberLineEngine().inequalityLatex(settings); } catch (_) {}
          }
          return settings;
        }
        function applyNumberLineSettingsToDialog(settings, options = {}) {
          const setChecked = (id, checked) => { const el = document.querySelector(id); if (el) el.checked = Boolean(checked); };
          const setValue = (id, v) => { const el = document.querySelector(id); if (el) el.value = v; };
          setValue('#number-line-lower', settings.lower);
          setValue('#number-line-upper', settings.upper);
          setValue('#number-line-boundary', settings.boundary);
          setChecked('#number-line-extend-left', settings.extendLeft);
          setChecked('#number-line-extend-right', settings.extendRight);
          document.querySelectorAll('input[name="number-line-endpoint"]').forEach(input => { input.checked = input.value === settings.endpoint; });
          document.querySelectorAll('input[name="number-line-direction"]').forEach(input => { input.checked = input.value === settings.direction; });
          const tick = document.querySelector('#number-line-tick');
          if (tick) tick.value = settings.tickInterval === 'auto' ? 'auto' : String(settings.tickInterval);
          if (options.syncInequality !== false) {
            const inequalityField = document.querySelector('#number-line-inequality-input');
            if (inequalityField) {
              try { inequalityField.value = settings.mode === 'inequality' ? numberLineEngine().inequalityLatex(settings) : ''; } catch (_) {}
            }
          }
          syncNumberLineModeUI();
        }
        function syncNumberLineModeUI() {
          const mode = numberLineDraft?.mode || 'basic';
          document.querySelectorAll('[data-number-line-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.numberLineMode === mode)));
          const controls = document.querySelector('#number-line-inequality-controls');
          if (controls) controls.hidden = mode !== 'inequality';
        }
        function renderNumberLinePreview() {
          const canvas = document.querySelector('#number-line-preview');
          const engine = numberLineEngine();
          if (!canvas || !engine || !numberLineDraft) return;
          const validated = engine.validateSettings(numberLineDraft);
          const feedback = document.querySelector('#number-line-feedback');
          if (validated.status !== 'ok') {
            if (feedback) feedback.textContent = validated.error;
            canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
            numberLineGeometry = null;
            return;
          }
          if (feedback) feedback.textContent = '';
          numberLineGeometry = engine.drawNumberLine(canvas, numberLineDraft, { colors: statisticsThemeColors() });
        }
        function openNumberLineDialog(sourceWidget = null) {
          const engine = numberLineEngine();
          if (!engine) return;
          numberLineSourceWidgetId = sourceWidget?.id || null;
          numberLineDraft = engine.normalizeSettings(sourceWidget?.numberLine || { mode: 'basic', lower: -5, upper: 5, boundary: 0, endpoint: 'closed', direction: 'right', tickInterval: 'auto' });
          applyNumberLineSettingsToDialog(numberLineDraft);
          document.querySelector('#number-line-dialog').showModal();
          requestAnimationFrame(renderNumberLinePreview);
        }
        function numberLineDataValueAt(clientX) {
          const canvas = document.querySelector('#number-line-preview');
          if (!canvas || !numberLineGeometry) return null;
          const rect = canvas.getBoundingClientRect();
          if (!rect.width) return null;
          const internalX = (clientX - rect.left) / rect.width * canvas.width;
          const range = numberLineGeometry.range;
          return range.min + (internalX - 26) / Math.max(1, canvas.width - 52) * (range.max - range.min);
        }
        function numberLineDragTargets() {
          const engine = numberLineEngine();
          if (!engine || !numberLineDraft || !numberLineGeometry) return [];
          const targets = [];
          const push = (key, value) => { const rect = document.querySelector('#number-line-preview').getBoundingClientRect(); const canvas = document.querySelector('#number-line-preview'); const range = numberLineGeometry.range; const x = 26 + (value - range.min) / Math.max(1e-12, range.max - range.min) * (canvas.width - 52); targets.push({ key, value, clientX: rect.left + x / canvas.width * rect.width }); };
          if (numberLineDraft.mode === 'inequality' && numberLineDraft.interval) {
            push('intervalLower', numberLineDraft.interval.lower);
            push('intervalUpper', numberLineDraft.interval.upper);
          } else if (numberLineDraft.mode === 'inequality') push('boundary', numberLineDraft.boundary);
          else {
            if (!numberLineDraft.extendLeft) push('lower', numberLineDraft.lower);
            if (!numberLineDraft.extendRight) push('upper', numberLineDraft.upper);
          }
          return targets;
        }
        function insertNumberLineToNote() {
          const engine = numberLineEngine();
          const settings = numberLineSettingsFromDialog();
          numberLineDraft = settings;
          const validated = engine?.validateSettings(settings);
          const feedback = document.querySelector('#number-line-feedback');
          if (!engine || validated?.status !== 'ok') { const text = validated?.error || 'The number line engine is still loading.'; if (feedback) feedback.textContent = text; recordConsoleEntry('error', `Number line failed [${text}]`); return; }
          const wasEditingNumberLine = Boolean(numberLineSourceWidgetId);
          if (numberLineSourceWidgetId) {
            const index = widgets.findIndex(widget => widget.id === numberLineSourceWidgetId);
            if (index >= 0) {
              recordWidgetUndo(widgets[index]);
              const existing = widgets[index];
              widgets[index] = { ...existing, numberLine: settings };
            }
          } else {
            const widget = { id: makeId(), type: 'numberline', layoutSpan: 12, numberLine: settings };
            widget.originalNumberLine = JSON.parse(JSON.stringify(settings));
            widgets.push(widget);
          }
          recordConsoleEntry('info', `Number line ${wasEditingNumberLine?'updated':'added'}`);
          numberLineSourceWidgetId = null;
          renderWidgets(); saveDraft();
          document.querySelector('#number-line-dialog').close();
          field.focus();
        }
        function numberLineCard(widget) {
          const card = document.createElement('section'); card.className = 'note-widget number-line-card';
          const header = document.createElement('div'); header.className = 'widget-header';
          const titleGroup = document.createElement('div'); titleGroup.className = 'widget-title-group';
          const drag = document.createElement('button'); drag.textContent = '';
          const title = document.createElement('h3'); title.className = 'widget-title'; title.textContent = 'Number line';
          const actions = document.createElement('div'); actions.className = 'widget-controls';
          const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'ui-button'; edit.textContent = 'Edit';
          edit.addEventListener('click', () => openNumberLineDialog(widget));
          actions.append(widgetPlacementButton(widget), edit);
          if (widget.originalNumberLine && JSON.stringify(widget.originalNumberLine) !== JSON.stringify(widget.numberLine)) {
            const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'ui-button'; reset.textContent = 'Default'; reset.title = 'Restore original number line';
            reset.addEventListener('click', () => { recordWidgetUndo(widget); widget.numberLine = JSON.parse(JSON.stringify(widget.originalNumberLine)); saveDraft(); renderWidgets(); });
            actions.append(reset);
          }
          const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'ui-button danger-button'; remove.textContent = 'Remove';
          remove.addEventListener('click', () => removeWidget(widget.id));
          actions.append(remove);
          titleGroup.append(drag, title); header.append(titleGroup, actions); makeWidgetDraggable(card, widget, drag);
          const visual = document.createElement('div'); visual.className = 'widget-visual';
          const canvas = document.createElement('canvas'); canvas.className = 'widget-canvas'; canvas.width = 900; canvas.height = 300;
          canvas.setAttribute('aria-label', 'Number line');
          numberLineEngine()?.drawNumberLine(canvas, widget.numberLine, { colors: statisticsThemeColors() });
          visual.append(canvas);
          makeWidgetResizable(card, visual, canvas, widget);
          card.append(header, visual);
          return card;
        }
        document.querySelectorAll('[data-number-line-mode]').forEach(button => button.addEventListener('click', () => {
          if (numberLineDraft) numberLineDraft.mode = button.dataset.numberLineMode;
          syncNumberLineModeUI();
          renderNumberLinePreview();
        }));
        ['#number-line-lower', '#number-line-upper', '#number-line-boundary', '#number-line-extend-left', '#number-line-extend-right', '#number-line-tick'].forEach(selector => {
          document.querySelector(selector)?.addEventListener('input', () => { numberLineDraft = numberLineSettingsFromDialog(); renderNumberLinePreview(); });
          document.querySelector(selector)?.addEventListener('change', () => { numberLineDraft = numberLineSettingsFromDialog(); renderNumberLinePreview(); });
        });
        document.querySelectorAll('input[name="number-line-endpoint"], input[name="number-line-direction"]').forEach(input => input.addEventListener('change', () => { numberLineDraft = numberLineSettingsFromDialog(); renderNumberLinePreview(); }));
        document.querySelector('#number-line-inequality-input')?.addEventListener('input', event => {
          const engine = numberLineEngine();
          if (!engine || !numberLineDraft) return;
          const parsed = engine.parseInequality(event.currentTarget.value || '');
          const feedback = document.querySelector('#number-line-feedback');
          if (parsed.status !== 'ok') { if (feedback) feedback.textContent = parsed.error; return; }
          if (parsed.kind === 'bounded') {
            numberLineDraft = { ...numberLineDraft, mode: 'inequality', interval: { lower: parsed.lowerBound, upper: parsed.upperBound, endpointLow: parsed.endpointLow, endpointHigh: parsed.endpointHigh }, boundary: parsed.lowerBound, extendLeft: false, extendRight: false };
          } else {
            numberLineDraft = { ...numberLineDraft, mode: 'inequality', interval: null, boundary: parsed.boundary, endpoint: parsed.endpoint, direction: parsed.direction, extendLeft: parsed.direction === 'left', extendRight: parsed.direction === 'right' };
          }
          applyNumberLineSettingsToDialog(numberLineDraft, { syncInequality: false });
          renderNumberLinePreview();
        });
        document.querySelector('#number-line-close')?.addEventListener('click', () => document.querySelector('#number-line-dialog').close());
        document.querySelector('#number-line-insert')?.addEventListener('click', insertNumberLineToNote);
        document.querySelector('#number-line-form')?.addEventListener('submit', event => event.preventDefault());
        const numberLineCanvas = document.querySelector('#number-line-preview');
        numberLineCanvas?.addEventListener('pointerdown', event => {
          const targets = numberLineDragTargets();
          let best = null;
          for (const target of targets) { const d = Math.abs(event.clientX - target.clientX); if (!best || d < best.d) best = { ...target, d }; }
          if (best && best.d <= 22) { numberLineDragTarget = best.key; numberLineCanvas.setPointerCapture(event.pointerId); event.preventDefault(); }
        });
        numberLineCanvas?.addEventListener('pointermove', event => {
          if (!numberLineDragTarget || !numberLineDraft) return;
          const engine = numberLineEngine();
          const raw = numberLineDataValueAt(event.clientX);
          if (!engine || raw === null) return;
          const step = engine.tickStep(numberLineDraft);
          let value = engine.snapToStep(raw, step);
          if (numberLineDragTarget === 'lower') value = Math.min(value, numberLineDraft.upper - step);
          if (numberLineDragTarget === 'upper') value = Math.max(value, numberLineDraft.lower + step);
          if (numberLineDragTarget === 'intervalLower' && numberLineDraft.interval) value = Math.min(value, numberLineDraft.interval.upper - step);
          if (numberLineDragTarget === 'intervalUpper' && numberLineDraft.interval) value = Math.max(value, numberLineDraft.interval.lower + step);
          if (numberLineDragTarget === 'intervalLower' || numberLineDragTarget === 'intervalUpper') {
            const key = numberLineDragTarget === 'intervalLower' ? 'lower' : 'upper';
            numberLineDraft = { ...numberLineDraft, interval: { ...numberLineDraft.interval, [key]: value }, boundary: key === 'lower' ? value : numberLineDraft.boundary };
          } else numberLineDraft = { ...numberLineDraft, [numberLineDragTarget]: value };
          applyNumberLineSettingsToDialog(numberLineDraft);
          renderNumberLinePreview();
        });
        const endNumberLineDrag = () => { numberLineDragTarget = null; };
        numberLineCanvas?.addEventListener('pointerup', endNumberLineDrag);
        numberLineCanvas?.addEventListener('pointercancel', endNumberLineDrag);

        /* --- Statistics (Grapher-style workspace; separate from Auto Solve) --- */
        const STATISTICS_DRAFT_KEY = 'math-notepad-statistics-draft-v2';
        function statisticsEngine() { return globalThis.MathNoteStatistics || null; }
        function defaultStatsDraft() {
          return {
            step: 'choose', tableInputs: { start: '', end: '', interval: '' },
            resultTable: null, columns: { midpoint: true, cumulative: false, stepDeviation: false, fd: false },
            valuesText: '', values: [], valueMode: 'ungrouped', groupInterval: '',
            chartType: 'histogram', previewKind: null, sourceWidgetId: null
          };
        }
        let statsDraft = defaultStatsDraft();
        function loadStatsDraft() {
          const draft = defaultStatsDraft();
          try {
            const saved = localStorage.getItem(STATISTICS_DRAFT_KEY);
            if (saved) Object.assign(draft, JSON.parse(saved));
            else {
              const legacy = localStorage.getItem('math-notepad-statistics-draft-v1');
              if (legacy) draft.valuesText = legacy;
            }
          } catch (_) {}
          return draft;
        }
        function saveStatsDraft() {
          try { localStorage.setItem(STATISTICS_DRAFT_KEY, JSON.stringify(statsDraft)); } catch (_) {}
        }
        function statsTableClasses(table) { return table?.classes || []; }
        function statsIsComplete(table) {
          const engine = statisticsEngine();
          return Boolean(engine && statsTableClasses(table).length && engine.allFrequenciesValid(statsTableClasses(table)));
        }
        function renderStatisticsTableInto(container, table, { editable = false, onFreqChange = null } = {}) {
          const engine = statisticsEngine();
          container.replaceChildren();
          if (!engine || !table) return;
          const rows = statsTableClasses(table).map(row => ({ ...row, freq: row.freq ?? '' }));
          const computed = engine.computeColumns(rows, statsDraft.columns || table.columns || {}, table.interval);
          const wrap = document.createElement('div'); wrap.className = 'statistics-table-scroll';
          const el = document.createElement('table'); el.className = 'statistics-table';
          const isUngrouped = table.mode === 'ungrouped';
          const head = document.createElement('tr');
          for (const label of [isUngrouped ? 'Value' : 'Class', 'Frequency', ...(statsDraft.columns?.midpoint ? ['Midpoint'] : []), ...(statsDraft.columns?.cumulative ? ['Cumulative frequency'] : []), ...(statsDraft.columns?.stepDeviation && !isUngrouped ? ['Step deviation (d)'] : []), ...(statsDraft.columns?.fd && !isUngrouped ? ['F·D'] : [])]) {
            const th = document.createElement('th'); th.textContent = label; head.append(th);
          }
          const thead = document.createElement('thead'); thead.append(head); el.append(thead);
          const tbody = document.createElement('tbody');
          const fmt = value => value === undefined ? '' : engine.formatNumber(Math.round(value * 10000) / 10000);
          computed.forEach((row, index) => {
            const tr = document.createElement('tr');
            const classCell = document.createElement('td'); classCell.textContent = row.label; tr.append(classCell);
            const freqCell = document.createElement('td');
            if (editable) {
              const input = document.createElement('input');
              input.type = 'number'; input.min = '0'; input.step = '1'; input.value = row.freq ?? '';
              input.className = 'statistics-freq-input';
              input.setAttribute('aria-label', `Frequency for ${row.label}`);
              input.addEventListener('input', () => { if (onFreqChange) onFreqChange(index, input.value, false); });
              input.addEventListener('change', () => { if (onFreqChange) onFreqChange(index, input.value, true); });
              freqCell.append(input);
            } else freqCell.textContent = row.freq;
            tr.append(freqCell);
            if (statsDraft.columns?.midpoint) { const td = document.createElement('td'); td.textContent = fmt(isUngrouped ? row.value : row.midpoint); tr.append(td); }
            if (statsDraft.columns?.cumulative) { const td = document.createElement('td'); td.textContent = fmt(row.cumulativeFrequency); tr.append(td); }
            if (statsDraft.columns?.stepDeviation && !isUngrouped) { const td = document.createElement('td'); td.textContent = fmt(row.stepDeviation); tr.append(td); }
            if (statsDraft.columns?.fd && !isUngrouped) { const td = document.createElement('td'); td.textContent = fmt(row.fd); tr.append(td); }
            tbody.append(tr);
          });
          el.append(tbody); wrap.append(el); container.append(wrap);
        }
        function statisticsThemeColors() {
          const isLight = document.body.dataset.theme === 'light';
          return isLight
            ? { bg: '#fbfcfd', grid: '#e1e4e9', axis: '#757980', label: '#6e7074' }
            : { bg: '#070709', grid: '#38393e', axis: '#aeb0b6', label: '#a7a8ad' };
        }
        function fitStatisticsChartCanvas(canvas) {
          const panelWidth = canvas.parentElement?.clientWidth || 640;
          const width = Math.round(Math.min(760, Math.max(440, panelWidth - 8)));
          canvas.width = width;
          canvas.height = Math.round(width * 0.64);
          canvas.style.width = `${width}px`;
          canvas.style.height = 'auto';
        }
        function drawStatisticsPreview(canvas, table, chartType) {
          fitStatisticsChartCanvas(canvas);
          const engine = statisticsEngine();
          if (!engine || !canvas || !table) return false;
          const geometry = engine.chartGeometry(chartType, table);
          if (geometry.status !== 'ok') return false;
          return engine.drawStatisticsChart(canvas, geometry, { colors: statisticsThemeColors() });
        }
        function statsChartOptionsFor(table) {
          if (!table) return [];
          if (table.mode === 'ungrouped') return [{ value: 'bar', label: 'Bar diagram' }, { value: 'pie', label: 'Pie chart' }];
          return [
            { value: 'histogram', label: 'Histogram' },
            { value: 'polygon', label: 'Frequency polygon' },
            { value: 'ogive', label: 'Ogive' },
            { value: 'curve', label: 'Frequency curve' }
          ];
        }
        function statsRefreshChartOptions() {
          const table = statsDraft.resultTable;
          const grouped = table?.mode === 'grouped';
          const options = grouped
            ? [{ value: 'histogram', label: 'Histogram' }, { value: 'polygon', label: 'Frequency polygon' }, { value: 'ogive', label: 'Ogive' }, { value: 'curve', label: 'Frequency curve' }]
            : [{ value: 'bar', label: 'Bar diagram' }, { value: 'pie', label: 'Pie chart' }];
          const preferred = options.some(o => o.value === statsDraft.chartType) ? statsDraft.chartType : options[0].value;
          for (const select of document.querySelectorAll('#statistics-chart-type, #statistics-values-chart-type')) {
            select.replaceChildren();
            for (const option of options) { const o = document.createElement('option'); o.value = option.value; o.textContent = option.label; select.append(o); }
            select.value = preferred;
          }
          statsDraft.chartType = preferred;
        }
        function statsShowStep(step) {
          statsDraft.step = step;
          const statsDialog = document.querySelector('#statistics-dialog');
          if (statsDialog) statsDialog.dataset.statsCurstep = step;
          document.querySelectorAll('[data-stats-step]').forEach(section => { section.hidden = section.dataset.statsStep !== step; });
          const back = document.querySelector('#statistics-back');
          if (back) back.hidden = step === 'choose';
          saveStatsDraft();
          renderStatsPreview();
        }
        function statsFreqComplete() { return statsIsComplete(statsDraft.resultTable); }
        function updateStatsCompleteness() {
          const complete = statsFreqComplete();
          const fieldset = document.querySelector('#statistics-columns');
          if (fieldset) fieldset.disabled = !complete;
          const note = document.querySelector('#statistics-complete-note');
          if (note) note.textContent = complete
            ? 'All frequencies entered. Calculated columns and charts are available.'
            : 'Enter a frequency for every class to enable the calculated columns.';
          const add = document.querySelector('#statistics-add');
          if (add) {
            const inTableStep = statsDraft.step === 'table-result';
            add.disabled = inTableStep ? !complete : !(statsDraft.previewKind && statsIsComplete(statsDraft.resultTable));
          }
        }
        function renderStatsPreview() {
          const wrap = document.querySelector('#statistics-table-wrap');
          const canvas = document.querySelector('#statistics-chart');
          const empty = document.querySelector('#statistics-empty-preview');
          if (!wrap || !canvas) return;
          const step = statsDraft.step;
          if (step === 'choose' || step === 'table-input' || step === 'values-input') {
            wrap.replaceChildren(); canvas.hidden = true; empty.hidden = false;
            empty.textContent = step === 'table-input' ? 'Set the starting value, ending value, and class interval, then generate the classes.'
              : step === 'values-input' ? 'Enter values separated by commas or on separate lines, then organize them.'
              : 'Choose Table or Values to begin.';
            updateStatsCompleteness();
            return;
          }
          empty.hidden = true;
          if (statsDraft.previewKind === 'chart') {
            const table = statsDraft.resultTable;
            const chartType = step === 'values-result' ? (document.querySelector('#statistics-values-chart-type')?.value || statsDraft.chartType) : (document.querySelector('#statistics-chart-type')?.value || statsDraft.chartType);
            statsDraft.chartType = chartType;
            wrap.replaceChildren(); canvas.hidden = false;
            if (!drawStatisticsPreview(canvas, table, chartType)) { canvas.hidden = true; wrap.replaceChildren(); empty.hidden = false; empty.textContent = 'This chart cannot be drawn from the current table.'; }
          } else {
            canvas.hidden = true;
            if (statsDraft.resultTable) renderStatisticsTableInto(wrap, statsDraft.resultTable, {
              editable: true,
              onFreqChange: (index, raw, committed) => {
                if (statsDraft.resultTable?.classes?.[index]) statsDraft.resultTable.classes[index].freq = raw;
                saveStatsDraft();
                if (committed) renderStatsPreview();
                updateStatsCompleteness();
              }
            });
            else wrap.replaceChildren();
          }
          updateStatsCompleteness();
        }
        function statsSummaryText() {
          const engine = statisticsEngine();
          const summary = engine?.summarizeValues(statsDraft.values || []);
          if (!summary || !summary.count) return 'No values organized yet.';
          const modeText = summary.hasMode ? summary.modes.map(v => engine.formatNumber(v)).join(', ') : 'none (every value occurs once)';
          return `${summary.count} value${summary.count === 1 ? '' : 's'} · Mean ${engine.formatNumber(summary.mean)} · Median ${engine.formatNumber(summary.median)} · Mode: ${modeText}`;
        }
        function statsBuildValuesTable() {
          const engine = statisticsEngine();
          if (!engine || !(statsDraft.values || []).length) return null;
          if (statsDraft.valueMode === 'grouped') {
            const interval = Number(document.querySelector('#statistics-group-interval')?.value);
            const grouped = engine.groupedRows(statsDraft.values, interval);
            if (grouped.status !== 'ok') return grouped;
            return { mode: 'grouped', interval: grouped.interval, classes: grouped.classes.map(c => ({ ...c, freq: String(c.freq) })) };
          }
          return { status: 'ok', mode: 'ungrouped', interval: null, classes: engine.ungroupedRows(statsDraft.values).map(r => ({ label: r.label, value: r.value, freq: String(r.freq) })) };
        }
        let statsChooserMode = 'table';
        function statsSyncChooser() {
          document.querySelectorAll('[data-stats-mode]').forEach(button => {
            const selected = button.dataset.statsMode === statsChooserMode;
            button.classList.toggle('selected', selected);
            button.setAttribute('aria-selected', String(selected));
          });
          document.querySelectorAll('[data-stats-preview]').forEach(panel => { panel.hidden = panel.dataset.statsPreview !== statsChooserMode; });
          const description = document.querySelector('#statistics-chooser-description');
          if (description) {
            description.hidden = statsChooserMode !== 'table';
            description.textContent = 'Set clean class intervals, then fill in each frequency.';
          }
        }
        function openStatisticsChooser() {
          statsDraft = loadStatsDraft();
          const legacy = localStorage.getItem('math-notepad-statistics-draft-v1');
          if (legacy && !statsDraft.valuesText) statsDraft.valuesText = legacy;
          statsChooserMode = statsDraft.values?.length ? 'values' : (statsDraft.resultTable ? 'table' : (String(statsDraft.step || '').startsWith('values') ? 'values' : 'table'));
          statsSyncChooser();
          document.querySelector('#statistics-chooser-dialog').showModal();
        }
        function openStatisticsDialog(sourceWidget = null) {
          if (sourceWidget?.table) {
            statsDraft = { ...defaultStatsDraft(), ...JSON.parse(JSON.stringify(statsDraft)), step: 'table-result', previewKind: sourceWidget.kind === 'chart' ? 'chart' : 'table', resultTable: JSON.parse(JSON.stringify(sourceWidget.table)), columns: JSON.parse(JSON.stringify(sourceWidget.table.columns || statsDraft.columns)), chartType: sourceWidget.chart?.chartType || statsDraft.chartType, sourceWidgetId: sourceWidget.id };
            if (sourceWidget.table.values) { statsDraft.values = [...sourceWidget.table.values]; statsDraft.valueMode = sourceWidget.table.mode === 'grouped' ? 'grouped' : 'ungrouped'; }
            openStatisticsWorkspace('table-result');
            return;
          }
          openStatisticsChooser();
        }
        function openStatisticsWorkspace(stepOverride = null) {
          if (!statsDraft.valuesText) {
            const legacy = localStorage.getItem('math-notepad-statistics-draft-v1');
            if (legacy) statsDraft.valuesText = legacy;
          }
          // Restore controls from draft.
          const setValue = (id, value) => { const el = document.querySelector(id); if (el) el.value = value ?? ''; };
          setValue('#statistics-start', statsDraft.tableInputs?.start);
          setValue('#statistics-end', statsDraft.tableInputs?.end);
          setValue('#statistics-interval', statsDraft.tableInputs?.interval);
          setValue('#statistics-data-input', statsDraft.valuesText);
          setValue('#statistics-group-interval', statsDraft.groupInterval);
          document.querySelectorAll('[data-stats-column]').forEach(input => { input.checked = Boolean(statsDraft.columns?.[input.dataset.statsColumn]); });
          document.querySelectorAll('input[name="statistics-grouping"]').forEach(input => { input.checked = input.value === (statsDraft.valueMode || 'ungrouped'); });
          const groupRow = document.querySelector('#statistics-group-interval-row');
          if (groupRow) groupRow.hidden = statsDraft.valueMode !== 'grouped';
          const summary = document.querySelector('#statistics-summary');
          if (summary) summary.textContent = statsDraft.values?.length ? statsSummaryText() : '';
          statsRefreshChartOptions();
          statsShowStep(stepOverride || (statsDraft.step && statsDraft.step !== 'choose' ? statsDraft.step : 'table-input'));
          document.querySelector('#statistics-dialog').showModal();
          renderStatsPreview();
        }
        function addStatisticsToNote() {
          const table = statsDraft.resultTable;
          if (!table || !statsIsComplete(table)) return;
          const storedTable = {
            mode: table.mode, interval: table.interval ?? null,
            classes: table.classes.map(c => ({ label: c.label, lower: c.lower, upper: c.upper, value: c.value, freq: String(c.freq ?? '') })),
            columns: { ...statsDraft.columns }, values: statsDraft.values?.length ? [...statsDraft.values] : undefined
          };
          const widget = statsDraft.previewKind === 'chart'
            ? { type: 'statistics', kind: 'chart', chart: { chartType: statsDraft.chartType }, table: storedTable }
            : { type: 'statistics', kind: 'table', table: storedTable };
          const wasEditingStatistics = Boolean(statsDraft.sourceWidgetId);
          if (statsDraft.sourceWidgetId) {
            const index = widgets.findIndex(item => item.id === statsDraft.sourceWidgetId);
            if (index >= 0) { recordWidgetUndo(widgets[index]); widgets[index] = { ...widget, id: statsDraft.sourceWidgetId, layoutSpan: widgets[index].layoutSpan, layoutRow: widgets[index].layoutRow, layoutColumn: widgets[index].layoutColumn, inSidebar: widgets[index].inSidebar }; }
            else widgets.push(widget);
          } else widgets.push({ ...widget, id: makeId(), layoutSpan: 12 });
          recordConsoleEntry('info', `Statistics ${wasEditingStatistics?'updated':'added'} [${widget.kind === 'chart' ? `chart ${statsDraft.chartType || ''}`.trim() : 'table'}]`);
          statsDraft.sourceWidgetId = null;
          saveStatsDraft();
          renderWidgets(); saveDraft();
          document.querySelector('#statistics-dialog').close();
          syncUtilitiesButton();
        }
        function statisticsCard(widget) {
          const card = document.createElement('section'); card.className = 'note-widget statistics-card';
          const header = document.createElement('div'); header.className = 'widget-header';
          const titleGroup = document.createElement('div'); titleGroup.className = 'widget-title-group';
          const drag = document.createElement('button'); drag.textContent = '';
          const title = document.createElement('h3'); title.className = 'widget-title';
          title.textContent = widget.kind === 'chart' ? `Statistics chart — ${widget.chart?.chartType || ''}` : 'Statistics table';
          const actions = document.createElement('div'); actions.className = 'widget-controls';
          const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'ui-button';
          edit.textContent = widget.kind === 'chart' ? 'Edit chart' : 'Edit table';
          edit.addEventListener('click', () => openStatisticsDialog(widget));
          const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'ui-button danger-button'; remove.textContent = 'Remove';
          remove.addEventListener('click', () => removeWidget(widget.id));
          actions.append(widgetPlacementButton(widget), edit, remove);
          titleGroup.append(drag, title); header.append(titleGroup, actions); makeWidgetDraggable(card, widget, drag);
          const visual = document.createElement('div'); visual.className = 'widget-visual statistics-visual';
          let body;
          if (widget.kind === 'chart') {
            body = document.createElement('canvas'); body.className = 'widget-canvas'; body.width = 1000; body.height = 600;
            body.setAttribute('aria-label', 'Statistics chart');
            const engine = statisticsEngine();
            const geometry = engine?.chartGeometry(widget.chart?.chartType, widget.table);
            if (engine && geometry?.status === 'ok') engine.drawStatisticsChart(body, geometry, { colors: statisticsThemeColors() });
          } else {
            body = document.createElement('div'); body.className = 'statistics-card-table';
            const renderCardTable = () => {
              const savedColumns = { ...statsDraft.columns };
              statsDraft.columns = { ...savedColumns, ...(widget.table?.columns || {}) };
              renderStatisticsTableInto(body, widget.table, {
                editable: true,
                onFreqChange: (index, raw, committed) => {
                  if (widget.table?.classes?.[index]) widget.table.classes[index].freq = raw;
                  saveDraft();
                  if (committed) renderCardTable();
                }
              });
              statsDraft.columns = savedColumns;
            };
            renderCardTable();
          }
          visual.append(body);
          makeWidgetResizable(card, visual, body, widget);
          card.append(header, visual);
          return card;
        }

        /* --- Graph from current line (separate from Auto Solve) --- */
        let graphLineMenuCache = null;
        let graphLineStatusTimer = 0;
        function anchoredGraphContainer() { return document.querySelector('#anchored-graphs'); }
        function showGraphLineStatus(message) {
          const el = document.querySelector('#graph-line-status');
          if (!el) return;
          el.textContent = message || '';
          el.hidden = !message;
          window.clearTimeout(graphLineStatusTimer);
          if (message) graphLineStatusTimer = window.setTimeout(() => { el.hidden = true; updateIdeStatus(); }, 5000);
          updateIdeStatus();
        }
        function graphClassifyOptions(rows, angleUnit) {
          const rawEngine = globalThis[Symbol.for('io.cortexjs.compute-engine')]?.instance || globalThis.MathfieldElement?.computeEngine;
          return {
            prepare: expr => globalThis.MathNoteMathEngine?.prepareGraphFunction({ expression: expr, engine: rawEngine }),
            normalize: value => globalThis.MathNoteMathEngine?.normalizeLatex?.(value) || value,
            angleUnit: angleUnit || 'radians',
            functions: mathliveAdapter.readFunctionContext(rows || [], globalThis.MathNoteMathEngine),
            stripMarkers: text => mathliveAdapter.stripAutosolveAnswerMarkers(text)
          };
        }
        function classifyGraphText(latex, rows, angleUnit) {
          const graphLine = globalThis.MathNoteGraphLine;
          if (!graphLine) return { status: 'unsupported', error: 'The graph tool is still loading. Try again in a moment.' };
          return graphLine.classify(latex, graphClassifyOptions(rows, angleUnit));
        }
        function graphLineMenuState(force = false) {
          const unavailable = reason => ({ enabled: false, label: `Insert graph from current line (unavailable: ${reason})`, reason, rowIndex: -1, latex: '', classified: null });
          try {
            const cacheKey = `${field.value || ''}|${field.position}|${field.mode || ''}`;
            if (!force && graphLineMenuCache?.key === cacheKey) return graphLineMenuCache.state;
            const line = globalThis.MathNoteGraphLine?.currentLine(field, mathliveAdapter);
            let state;
            if (!line || line.status !== 'ok') state = unavailable(line?.error ? line.error.replace(/^This line is blank\.\s*/, 'blank line') : 'no equation on this line');
            else {
              const classified = classifyGraphText(line.latex, line.rows, document.querySelector('#graph-angle-unit')?.value || 'radians');
              state = classified?.status === 'ok'
                ? { enabled: true, label: 'Insert graph from current line', reason: '', rowIndex: line.rowIndex, latex: line.latex, classified }
                : unavailable(classified?.error || 'unsupported expression');
            }
            graphLineMenuCache = { key: cacheKey, state };
            return state;
          } catch (_) { return unavailable('no equation on this line'); }
        }
        function insertGraphFromCurrentLine() {
          const state = graphLineMenuState(true);
          if (!state.enabled) {
            const errorText = state.reason ? `Cannot graph this line: ${state.reason}` : 'Cannot graph this line.';
            showGraphLineStatus(errorText); recordConsoleEntry('error', `Graph failed [${errorText}]`); field.focus(); return;
          }
          const existing = widgets.find(widget => widget.type === 'graph' && widget.sourceLineId && widget.sourceExpression === state.latex && widget.sourceRowIndex === state.rowIndex);
          if (existing) {
            renderWidgets();
            anchoredGraphContainer()?.querySelector(`[data-widget-id="${existing.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            showGraphLineStatus('This line already has a graph.');
            field.focus();
            return;
          }
          const classified = state.classified;
          const widget = {
            id: makeId(), type: 'graph', layoutSpan: 12,
            sourceLineId: makeId(), sourceExpression: state.latex, syncedExpression: state.latex,
            sourceRowIndex: state.rowIndex, sourceState: 'ok',
            graphKind: classified.kind, angleUnit: classified.angleUnit,
            functions: classified.functions || [], dataSets: classified.dataSets || [],
            range: { xmin: -10, xmax: 10, ymin: -10, ymax: 10 }, appearance: { grid: true, labels: true }, inputMode: 'both'
          };
          widget.originalGraph = JSON.parse(JSON.stringify(widget));
          widgets.push(widget);
          recordConsoleEntry('info', `Line ${state.rowIndex + 1}: Graph added [${state.latex}]`);
          renderWidgets(); saveDraft();
          showGraphLineStatus('Graph inserted from this line. Edit the equation and the graph updates.');
          anchoredGraphContainer()?.querySelector(`[data-widget-id="${widget.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          field.focus();
        }
        let anchoredGraphSyncTimer = 0;
        function scheduleAnchoredGraphSync() {
          window.clearTimeout(anchoredGraphSyncTimer);
          anchoredGraphSyncTimer = window.setTimeout(syncAnchoredGraphs, 450);
        }
        function syncAnchoredGraphs() {
          const anchored = widgets.filter(widget => widget.type === 'graph' && widget.sourceLineId);
          if (!anchored.length) return;
          let doc;
          try { doc = mathliveAdapter.readDocument(field); } catch (_) { return; }
          if (!doc || doc.status !== 'ok') return;
          const rows = doc.rows;
          let changed = false;
          for (const widget of anchored) {
            let index = rows.findIndex(row => row === widget.sourceExpression);
            let state = 'ok', expression = widget.sourceExpression;
            if (index === -1) {
              const atIndex = rows[widget.sourceRowIndex];
              if (atIndex !== undefined && atIndex.trim()) { index = widget.sourceRowIndex; expression = atIndex; }
              else state = 'removed';
            }
            if (state === 'removed') {
              if (widget.sourceState !== 'removed') { widget.sourceState = 'removed'; changed = true; }
              continue;
            }
            if (expression !== widget.syncedExpression) {
              const classified = classifyGraphText(expression, rows, widget.angleUnit || 'radians');
              widget.syncedExpression = expression;
              widget.sourceExpression = expression;
              widget.sourceRowIndex = index;
              if (classified?.status === 'ok') {
                widget.graphKind = classified.kind;
                widget.functions = classified.functions || [];
                widget.dataSets = classified.dataSets || [];
                widget.sourceState = 'ok';
              } else widget.sourceState = 'invalid';
              changed = true;
            } else if (index !== widget.sourceRowIndex) {
              widget.sourceRowIndex = index;
              changed = true;
            }
          }
          if (changed) { saveDraft(); renderWidgets(); }
        }

        /* --- Graph-candidate indicator (detection only) --- */
        let graphCandidateTimer = 0;
        function updateGraphCandidateIndicator() {
          const indicator = document.querySelector('#graph-candidate-indicator');
          if (!indicator) return;
          const hide = () => { indicator.hidden = true; };
          try {
            const graphLine = globalThis.MathNoteGraphLine;
            if (!graphLine) { hide(); return; }
            const line = graphLine.currentLine(field, mathliveAdapter);
            if (!line || line.status !== 'ok') { hide(); return; }
            const detected = graphLine.detectCandidate(line.latex, graphClassifyOptions(line.rows, 'radians'));
            if (detected.status !== 'candidate') { hide(); return; }
            const lineHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--editor-line-height')) || 52;
            indicator.style.top = `${field.offsetTop + line.rowIndex * lineHeight + 8}px`;
            indicator.title = detected.label;
            indicator.setAttribute('aria-label', detected.label);
            indicator.hidden = false;
          } catch (_) { hide(); }
        }
        function scheduleGraphCandidateIndicator() {
          window.clearTimeout(graphCandidateTimer);
          graphCandidateTimer = window.setTimeout(updateGraphCandidateIndicator, 400);
        }

        const graphEvaluatorCache = new Map();
        function compileGraphExpression(source) {
          const cacheKey = String(source || '');
          if (graphEvaluatorCache.has(cacheKey)) return graphEvaluatorCache.get(cacheKey);
          let compiled = null;
          const fail = () => { throw new Error('Unsupported graph expression'); };
          try {
            const text = cacheKey;
            const tokens = [];
            let i = 0, absDepth = 0;
            while (i < text.length) {
              const ch = text[i];
              if (/\s/.test(ch)) { i++; continue; }
              if (ch === '\\') {
                const match = /^\\([A-Za-z]+|.)/.exec(text.slice(i));
                if (!match) fail();
                const name = match[1];
                i += match[0].length;
                if (['left', 'right', 'displaystyle', 'limits', 'nolimits'].includes(name)) continue;
                if ([',', ';', '!', ' ', 'quad', 'qquad'].includes(name)) continue;
                if (name === 'cdot' || name === 'times') { tokens.push({ type: '*' }); continue; }
                if (name === 'div') { tokens.push({ type: '/' }); continue; }
                if (name === 'lvert' || name === 'rvert' || name === 'vert') { tokens.push({ type: '|' }); continue; }
                tokens.push({ type: 'command', value: name });
                continue;
              }
              if (/[0-9.]/.test(ch)) {
                const match = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(text.slice(i));
                if (!match) fail();
                tokens.push({ type: 'number', value: Number(match[0]) });
                i += match[0].length;
                continue;
              }
              if (/[A-Za-z]/.test(ch)) {
                const match = /^[A-Za-z]+/.exec(text.slice(i));
                tokens.push({ type: 'ident', value: match[0] });
                i += match[0].length;
                continue;
              }
              if ('+-*/^(){}[]|_'.includes(ch)) { tokens.push({ type: ch }); i++; continue; }
              fail();
            }
            if (!tokens.length) fail();
            let pos = 0;
            const peek = () => tokens[pos];
            const take = () => tokens[pos++];
            const expect = type => { if (!peek() || peek().type !== type) fail(); return take(); };
            const startsPrimary = token => Boolean(token) && (
              token.type === 'number' || token.type === 'ident' || token.type === 'command' ||
              token.type === '(' || token.type === '{' || token.type === '|'
            );
            const functionCommands = {
              sin: Math.sin, cos: Math.cos, tan: Math.tan,
              arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
              sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
              arcsinh: Math.asinh, arccosh: Math.acosh, arctanh: Math.atanh,
              exp: Math.exp, ln: Math.log, abs: Math.abs
            };
            const identifierFunctions = {
              sin: 'sin', cos: 'cos', tan: 'tan', arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan',
              sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', exp: 'exp', ln: 'ln', log: 'log', abs: 'abs', sqrt: 'sqrt'
            };
            const constant = value => () => value;
            const binary = (left, right, op) => {
              if (op === '+') return (x, y) => left(x, y) + right(x, y);
              if (op === '-') return (x, y) => left(x, y) - right(x, y);
              if (op === '*') return (x, y) => left(x, y) * right(x, y);
              if (op === '/') return (x, y) => left(x, y) / right(x, y);
              return (x, y) => Math.pow(left(x, y), right(x, y));
            };
            function parseArgument() {
              const token = peek();
              if (!token) fail();
              if (token.type === '(') { take(); const value = parseExpression(); expect(')'); return value; }
              if (token.type === '{') { take(); const value = parseExpression(); expect('}'); return value; }
              return parseUnary();
            }
            function parseFunctionCall(name) {
              if (name === 'sqrt') {
                let root = null;
                if (peek()?.type === '[') {
                  take();
                  root = parseExpression();
                  expect(']');
                }
                const argument = parseArgument();
                if (root) return (x, y) => {
                  const value = argument(x, y), degree = root(x, y);
                  // Match real-valued odd roots, e.g. cbrt(-8) = -2.
                  if (value < 0 && Number.isInteger(degree) && Math.abs(degree % 2) === 1) {
                    return -Math.pow(-value, 1 / degree);
                  }
                  return Math.pow(value, 1 / degree);
                };
                return (x, y) => Math.sqrt(argument(x, y));
              }
              if (name === 'log') {
                let base = null;
                if (peek()?.type === '_') {
                  take();
                  if (peek()?.type === '{') { take(); base = parseExpression(); expect('}'); }
                  else base = parsePrimary();
                }
                const argument = parseArgument();
                if (base) return (x, y) => Math.log(argument(x, y)) / Math.log(base(x, y));
                return (x, y) => Math.log10(argument(x, y));
              }
              const fn = functionCommands[name];
              if (!fn) fail();
              const argument = parseArgument();
              return (x, y) => fn(argument(x, y));
            }
            function parsePrimary() {
              const token = take();
              if (!token) fail();
              if (token.type === 'number') return constant(token.value);
              if (token.type === '(') { const value = parseExpression(); expect(')'); return value; }
              if (token.type === '{') { const value = parseExpression(); expect('}'); return value; }
              if (token.type === '|') {
                absDepth++;
                const value = parseExpression();
                absDepth--;
                expect('|');
                return (x, y) => Math.abs(value(x, y));
              }
              if (token.type === 'ident') {
                const word = token.value;
                if (word === 'x') return (x) => x;
                if (word === 'y') return (x, y) => y;
                if (word === 'e') return constant(Math.E);
                if (word === 'pi') return constant(Math.PI);
                if (identifierFunctions[word]) return parseFunctionCall(identifierFunctions[word]);
                if (/^[xye]+$/.test(word)) {
                  let result = constant(1);
                  for (const letter of word) {
                    const factor = letter === 'x' ? ((x) => x) : letter === 'y' ? ((x, y) => y) : constant(Math.E);
                    result = binary(result, factor, '*');
                  }
                  return result;
                }
                fail();
              }
              if (token.type === 'command') {
                const name = token.value;
                if (name === 'pi') return constant(Math.PI);
                if (name === 'exponentialE') return constant(Math.E);
                if (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'cfrac') {
                  const numerator = parseArgument();
                  const denominator = parseArgument();
                  return (x, y) => numerator(x, y) / denominator(x, y);
                }
                if (name === 'operatorname') {
                  expect('{');
                  const inner = take();
                  if (!inner || (inner.type !== 'ident' && inner.type !== 'command')) fail();
                  expect('}');
                  const fnName = identifierFunctions[inner.value] || (functionCommands[inner.value] ? inner.value : null);
                  if (!fnName) fail();
                  return parseFunctionCall(fnName);
                }
                if (identifierFunctions[name] || name === 'sqrt' || name === 'log') return parseFunctionCall(name);
                fail();
              }
              fail();
            }
            function parseUnary() {
              const token = peek();
              if (token?.type === '+') { take(); return parseUnary(); }
              if (token?.type === '-') { take(); const value = parseUnary(); return (x, y) => -value(x, y); }
              return parsePower();
            }
            function parsePower() {
              const base = parsePrimary();
              if (peek()?.type === '^') {
                take();
                const exponent = parseUnary();
                return (x, y) => Math.pow(base(x, y), exponent(x, y));
              }
              return base;
            }
            function parseMulDiv() {
              let left = parseUnary();
              while (true) {
                const token = peek();
                if (!token) break;
                if (token.type === '*' || token.type === '/') {
                  take();
                  left = binary(left, parseUnary(), token.type);
                  continue;
                }
                if (startsPrimary(token) && !(token.type === '|' && absDepth > 0)) {
                  left = binary(left, parseUnary(), '*');
                  continue;
                }
                break;
              }
              return left;
            }
            function parseExpression() {
              let left = parseMulDiv();
              while (peek()?.type === '+' || peek()?.type === '-') {
                const op = take().type;
                left = binary(left, parseMulDiv(), op);
              }
              return left;
            }
            const root = parseExpression();
            if (pos !== tokens.length) fail();
            compiled = (x, y) => root(x, y);
          } catch (_) {
            compiled = null;
          }
          if (graphEvaluatorCache.size > 400) graphEvaluatorCache.clear();
          graphEvaluatorCache.set(cacheKey, compiled);
          return compiled;
        }

        // Numeric intersections of the drawn explicit functions with the
        // x-axis and with each other, refined by bisection.
        function findGraphIntersections(samplers, xmin, xmax, ymin, ymax) {
          const results = [];
          const steps = 240;
          const span = xmax - xmin;
          const refine = (a, b, fa, fb, evaluate) => {
            for (let i = 0; i < 36; i++) {
              const mid = (a + b) / 2;
              const fm = evaluate(mid);
              if (!Number.isFinite(fm)) return null;
              if ((fa <= 0) === (fm <= 0)) { a = mid; fa = fm; }
              else { b = mid; fb = fm; }
            }
            return (a + b) / 2;
          };
          const addPoint = (x, y) => {
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;
            if (y < ymin - 1e-9 || y > ymax + 1e-9) return;
            if (x < xmin - 1e-9 || x > xmax + 1e-9) return;
            if (results.some(point => Math.abs(point.x - x) < span * 2e-4 && Math.abs(point.y - y) < (ymax - ymin) * 2e-4)) return;
            results.push({ x, y });
          };
          for (const { sample } of samplers) {
            // y-axis intercept
            if (xmin <= 0 && xmax >= 0) addPoint(0, sample(0));
            let px = xmin, py = sample(xmin);
            for (let i = 1; i <= steps; i++) {
              const x = xmin + span * i / steps;
              const y = sample(x);
              if (Number.isFinite(py) && Number.isFinite(y) && ((py <= 0) !== (y <= 0))) {
                const root = refine(px, x, py, y, sample);
                if (root !== null) addPoint(root, sample(root));
              }
              px = x; py = y;
            }
          }
          for (let i = 0; i < samplers.length; i++) {
            for (let j = i + 1; j < samplers.length; j++) {
              const f = samplers[i].sample, g = samplers[j].sample;
              const diff = x => f(x) - g(x);
              let px = xmin, py = diff(xmin);
              for (let k = 1; k <= steps; k++) {
                const x = xmin + span * k / steps;
                const y = diff(x);
                if (Number.isFinite(py) && Number.isFinite(y) && ((py <= 0) !== (y <= 0))) {
                  const hit = refine(px, x, py, y, diff);
                  if (hit !== null) addPoint(hit, f(hit));
                }
                px = x; py = y;
              }
            }
          }
          return results.slice(0, 60);
        }
        function plotGraph(canvas, widget) {
          const ctx = canvas.getContext('2d');
          // Hi-DPI canvases store more device pixels than CSS pixels; draw in
          // CSS units so lines and tick labels stay sharp on Retina screens.
          const pixelRatio = Number(widget.pixelRatio) || 1;
          if (pixelRatio !== 1) ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
          else ctx.setTransform(1, 0, 0, 1, 0, 0);
          const width = canvas.width / pixelRatio, height = canvas.height / pixelRatio;
          const isLight=document.body.dataset.theme==='light';
          const graphBackground=isLight?'#fbfcfd':document.body.dataset.theme==='dark'?'#202124':'#070709';
          const gridColor=isLight?'#e1e4e9':'#38393e',axisColor=isLight?'#757980':'#aeb0b6',labelColor=isLight?'#6e7074':'#a7a8ad';
          ctx.fillStyle = graphBackground; ctx.fillRect(0, 0, width, height);
          const range = widget.range || { xmin: -10, xmax: 10, ymin: -10, ymax: 10 };
          let { xmin, xmax, ymin, ymax } = range;
          if (![xmin, xmax, ymin, ymax].every(Number.isFinite) || xmin >= xmax || ymin >= ymax) { xmin = -10; xmax = 10; ymin = -10; ymax = 10; }
          const pad = Number.isFinite(widget.appearance?.padding) ? widget.appearance.padding : 18;
          const xPixel = x => pad + (x - xmin) / (xmax - xmin) * (width - 2 * pad);
          const yPixel = y => height - pad - (y - ymin) / (ymax - ymin) * (height - 2 * pad);
          const niceStep=span=>{const raw=span/10,power=Math.pow(10,Math.floor(Math.log10(raw))),fraction=raw/power;return(fraction<=1?1:fraction<=2?2:fraction<=5?5:10)*power;};
          const xStep=niceStep(xmax-xmin),yStep=niceStep(ymax-ymin);
          const xTicks=Array.from({length:Math.min(120,Math.max(0,Math.floor(xmax/xStep)-Math.ceil(xmin/xStep)+1))},(_,i)=>(Math.ceil(xmin/xStep)+i)*xStep);
          const yTicks=Array.from({length:Math.min(120,Math.max(0,Math.floor(ymax/yStep)-Math.ceil(ymin/yStep)+1))},(_,i)=>(Math.ceil(ymin/yStep)+i)*yStep);
          if(widget.appearance?.grid!==false){
            ctx.strokeStyle=gridColor;ctx.lineWidth=1;
            for(const value of xTicks){const x=xPixel(value);ctx.beginPath();ctx.moveTo(x,pad);ctx.lineTo(x,height-pad);ctx.stroke();}
            for(const value of yTicks){const y=yPixel(value);ctx.beginPath();ctx.moveTo(pad,y);ctx.lineTo(width-pad,y);ctx.stroke();}
          }
          ctx.strokeStyle = axisColor; ctx.lineWidth = 2;
          if (xmin <= 0 && xmax >= 0) { const x = xPixel(0); ctx.beginPath(); ctx.moveTo(x, pad); ctx.lineTo(x, height - pad); ctx.stroke(); }
          if (ymin <= 0 && ymax >= 0) { const y = yPixel(0); ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(width - pad, y); ctx.stroke(); }
          if(widget.appearance?.labels!==false){
            const tick=value=>{const rounded=Number(Number(value).toFixed(3));return Object.is(rounded,-0)?'0':String(rounded);};
            ctx.font='12px -apple-system, BlinkMacSystemFont, sans-serif';ctx.textAlign='center';ctx.textBaseline='top';ctx.fillStyle=labelColor;
            const xAxisY=ymin<=0&&ymax>=0?yPixel(0):height-pad;
            for(const value of xTicks){if(Math.abs(value)<xStep*1e-8)continue;const text=tick(value),x=xPixel(value),y=Math.min(height-pad-17,xAxisY+5);ctx.fillStyle='rgba(12,12,14,.82)';ctx.fillRect(x-ctx.measureText(text).width/2-3,y-1,ctx.measureText(text).width+6,16);ctx.fillStyle=labelColor;ctx.fillText(text,x,y);}
            const yAxisX=xmin<=0&&xmax>=0?xPixel(0):pad;
            ctx.textAlign='right';ctx.textBaseline='middle';
            for(const value of yTicks){if(Math.abs(value)<yStep*1e-8)continue;const text=tick(value),y=yPixel(value),x=Math.max(pad+ctx.measureText(text).width+7,yAxisX-7);ctx.fillStyle='rgba(12,12,14,.82)';ctx.fillRect(x-ctx.measureText(text).width-3,y-8,ctx.measureText(text).width+6,16);ctx.fillStyle=labelColor;ctx.fillText(text,x,y);}
            if(xmin<=0&&xmax>=0&&ymin<=0&&ymax>=0){ctx.textAlign='left';ctx.textBaseline='top';ctx.fillStyle=labelColor;ctx.fillText('0',xPixel(0)+5,yPixel(0)+5);}
          }
          const engine = globalThis[Symbol.for('io.cortexjs.compute-engine')]?.instance || globalThis.MathfieldElement?.computeEngine;
          const colors = ['#77c8ff', '#ff9877', '#bc9aff', '#91dfaa', '#ffd479'];
          const samplers = [];
          (widget.functions || []).forEach((fn, fnIndex) => {
            try {
              const compiled = compileGraphExpression(fn.expression);
              if (!compiled && !engine) return;
              let expression = null, expressionFailed = false;
              const engineExpression = () => {
                if (expressionFailed) return null;
                if (expression) return expression;
                if (!engine) { expressionFailed = true; return null; }
                try {
                  const parsed = engine.parse(fn.expression);
                  if (!parsed || parsed.isValid === false) { expressionFailed = true; return null; }
                  expression = parsed;
                  return expression;
                } catch (_) { expressionFailed = true; return null; }
              };
              const sample = (x, y) => {
                if (compiled) {
                  try { return Number(compiled(x, y)); } catch (_) { return NaN; }
                }
                const parsed = engineExpression();
                if (!parsed) return NaN;
                const values = fn.mode === 'implicit' ? { x, y } : fn.mode === 'explicit-x' ? { y } : { x };
                try { return Number(parsed.subs(values).N().valueOf()); } catch (_) { return NaN; }
              };
              if (!fn.inequality && fn.mode === 'explicit') samplers.push({ fn, sample });
              const baseColor = fn.color || colors[fnIndex % colors.length];
              ctx.strokeStyle = baseColor; ctx.lineWidth = 3; ctx.beginPath();
              if(fn.mode==='implicit'){
                const columns=100,rows=Math.max(60,Math.round(columns*(height-2*pad)/(width-2*pad))),dx=(xmax-xmin)/columns,dy=(ymax-ymin)/rows;
                const values=Array.from({length:rows+1},(_,j)=>Array.from({length:columns+1},(_,i)=>sample(xmin+i*dx,ymin+j*dy)));
                const edgePoint=(a,b,va,vb)=>{const t=Number.isFinite(va)&&Number.isFinite(vb)&&va!==vb?Math.max(0,Math.min(1,va/(va-vb))):.5;return{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};};
                for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
                  const x=xmin+i*dx,y=ymin+j*dy,v=[values[j][i],values[j][i+1],values[j+1][i+1],values[j+1][i]];
                  if(v.some(value=>!Number.isFinite(value)))continue;
                  const p=[{x,y},{x:x+dx,y},{x:x+dx,y:y+dy},{x,y:y+dy}],crossings=[];
                  if(fn.inequality){const centre=(v[0]+v[1]+v[2]+v[3])/4,op=fn.inequality.operator,inside=op==='>'?centre>0:op==='>='?centre>=0:op==='<'?centre<0:op==='<='?centre<=0:false;if(inside){ctx.fillStyle=/^#[0-9a-f]{6}$/i.test(baseColor)?baseColor+'2e':baseColor;ctx.fillRect(xPixel(x),yPixel(y+dy),Math.abs(xPixel(x+dx)-xPixel(x)),Math.abs(yPixel(y)-yPixel(y+dy)));}}
                  for(let edge=0;edge<4;edge++){const next=(edge+1)%4;if((v[edge]<0&&v[next]>=0)||(v[edge]>=0&&v[next]<0))crossings.push(edgePoint(p[edge],p[next],v[edge],v[next]));}
                  const segment=(a,b)=>{ctx.moveTo(xPixel(a.x),yPixel(a.y));ctx.lineTo(xPixel(b.x),yPixel(b.y));};
                  if(crossings.length===2)segment(crossings[0],crossings[1]);
                  else if(crossings.length===4){const center=(v[0]+v[1]+v[2]+v[3])/4;if((center>=0)===(v[0]>=0)){segment(crossings[0],crossings[3]);segment(crossings[1],crossings[2]);}else{segment(crossings[0],crossings[1]);segment(crossings[2],crossings[3]);}}
                }
                if(fn.inequality&&(fn.inequality.operator==='>'||fn.inequality.operator==='<'))ctx.setLineDash([8,6]);
                ctx.stroke();ctx.setLineDash([]);return;
              }
              // x = g(y): sample y across the viewport and plot (g(y), y).
              if(fn.mode==='explicit-x'){
                if(fn.inequality){
                  ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(baseColor) ? baseColor + '2e' : baseColor;
                  for(let i = 0; i < 360; i++){
                    const ya = ymin + (ymax - ymin) * i / 360, yb = ymin + (ymax - ymin) * (i + 1) / 360;
                    const xv = sample(0, (ya + yb) / 2);
                    if (!Number.isFinite(xv)) continue;
                    const xp = xPixel(Math.max(xmin, Math.min(xmax, xv))), rowH = Math.max(1, yPixel(ya) - yPixel(yb));
                    if (fn.inequality.operator === '>' || fn.inequality.operator === '>=') ctx.fillRect(xp, yPixel(yb), Math.max(0, width - pad - xp), rowH);
                    else ctx.fillRect(pad, yPixel(yb), Math.max(0, xp - pad), rowH);
                  }
                }
                let drawingX = false, previousX = null;
                for (let i = 0; i <= 360; i++) {
                  const y = ymin + (ymax - ymin) * i / 360;
                  const x = sample(0, y);
                  if (!Number.isFinite(x) || (previousX !== null && Math.abs(x - previousX) > (xmax - xmin) * 4)) { drawingX = false; previousX = Number.isFinite(x) ? x : null; continue; }
                  if (!drawingX) ctx.moveTo(xPixel(x), yPixel(y)); else ctx.lineTo(xPixel(x), yPixel(y));
                  drawingX = true; previousX = x;
                }
                if(fn.inequality&&(fn.inequality.operator==='>'||fn.inequality.operator==='<'))ctx.setLineDash([8,6]);
                ctx.stroke(); ctx.setLineDash([]); return;
              }
              if(fn.inequality){
                ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(baseColor) ? baseColor + '2e' : baseColor;
                for(let i = 0; i < 360; i++){
                  const xa = xmin + (xmax - xmin) * i / 360, xb = xmin + (xmax - xmin) * (i + 1) / 360;
                  const yv = sample((xa + xb) / 2);
                  if (!Number.isFinite(yv)) continue;
                  const yp = yPixel(Math.max(ymin, Math.min(ymax, yv))), colW = Math.max(1, xPixel(xb) - xPixel(xa));
                  if (fn.inequality.operator === '>' || fn.inequality.operator === '>=') ctx.fillRect(xPixel(xa), pad, colW, Math.max(0, yp - pad));
                  else ctx.fillRect(xPixel(xa), yp, colW, Math.max(0, height - pad - yp));
                }
              }
              let drawing = false, previousY = null;
              for (let i = 0; i <= 360; i++) {
                const x = xmin + (xmax - xmin) * i / 360;
                const y = sample(x);
                // Let the canvas clip points outside the viewport so a line
                // reaches the edge instead of stopping short. Only break on
                // non-finite values or a real discontinuity (asymptotes).
                if (!Number.isFinite(y) || (previousY !== null && Math.abs(y - previousY) > (ymax - ymin) * 4)) { drawing = false; previousY = Number.isFinite(y) ? y : null; continue; }
                if (!drawing) ctx.moveTo(xPixel(x), yPixel(y)); else ctx.lineTo(xPixel(x), yPixel(y));
                drawing = true; previousY = y;
              }
              if(fn.inequality&&(fn.inequality.operator==='>'||fn.inequality.operator==='<'))ctx.setLineDash([8,6]);
              ctx.stroke();
              ctx.setLineDash([]);
            } catch (_) { try { ctx.setLineDash([]); } catch (_) {} }
          });
          canvas._graphIntersections = [];
          if (widget.intersections && samplers.length && (xmax - xmin) <= (widget.intersectionMaxSpan ?? 12)) {
            const points = findGraphIntersections(samplers, xmin, xmax, ymin, ymax);
            for (const point of points) {
              const sx = xPixel(point.x), sy = yPixel(point.y);
              ctx.beginPath(); ctx.arc(sx, sy, 4, 0, Math.PI * 2);
              ctx.fillStyle = '#f2f4f7'; ctx.fill();
              ctx.lineWidth = 1.5; ctx.strokeStyle = '#101114'; ctx.stroke();
              canvas._graphIntersections.push({ ...point, sx, sy });
            }
          }
          (widget.dataSets || []).forEach(set => {
            ctx.fillStyle = set.color || '#ffd479';
            for (const [x, y] of set.points || []) {
              if (x < xmin || x > xmax || y < ymin || y > ymax) continue;
              ctx.beginPath(); ctx.arc(xPixel(x), yPixel(y), 5, 0, Math.PI * 2); ctx.fill();
            }
            if (set.showLabel) {
              // Labels use a fixed pixel font so they stay the same size at
              // every zoom level.
              ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif';
              ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
              ctx.fillStyle = set.color || '#ffd479';
              for (const [x, y] of set.points || []) {
                if (x < xmin || x > xmax || y < ymin || y > ymax) continue;
                const round = value => String(Number(Number(value).toFixed(3)));
                ctx.fillText(`(${round(x)}, ${round(y)})`, xPixel(x) + 8, yPixel(y) - 6);
              }
            }
          });
        }

        let pendingGraphSidebar=false,pendingGraphMode='both';
        function showGraphTypeChooser(inSidebar=false){pendingGraphSidebar=inSidebar;pendingGraphMode='both';document.querySelectorAll('.graph-type-choice').forEach(button=>{const selected=button.dataset.graphMode==='both';button.classList.toggle('selected',selected);button.setAttribute('aria-selected',String(selected));});document.querySelector('#graph-type-description').textContent='A Cartesian graph for equations and coordinate data.';document.querySelector('#graph-type-dialog').showModal();}
        function openGraphEditor(id=null, inSidebar=false, mode=null) {
          graphEditId=id;
          const existing=widgets.find(widget=>widget.id===id&&widget.type==='graph');
          graphDraftModel=existing?JSON.parse(JSON.stringify(existing)):{id:null,type:'graph',inSidebar,functions:[],dataSets:[],range:{xmin:-10,xmax:10,ymin:-10,ymax:10},appearance:{grid:true,labels:true},inputMode:mode||'both'};
          const range=graphDraftModel.range||{xmin:-10,xmax:10,ymin:-10,ymax:10};
          for(const key of ['xmin','xmax','ymin','ymax'])document.querySelector('#graph-'+key).value=range[key]??(key.endsWith('min')?-10:10);
          const graphAngleSelect=document.querySelector('#graph-angle-unit');if(graphAngleSelect)graphAngleSelect.value=graphDraftModel.angleUnit||'radians';
          document.querySelector('#graph-editor-title').textContent=existing?'Edit graph':'Graph';
          document.querySelector('#graph-feedback').textContent='';
          document.querySelector('#graph-function-input').value='';document.querySelector('#graph-data-input').value='';document.querySelector('#graph-data-name').value='';
          graphDraftModel.inputMode=mode||graphDraftModel.inputMode||'both';
          syncGraphInputMode();
          renderGraphDraftLists();graphDialog.showModal();requestAnimationFrame(updateGraphPreview);
        }

        function syncGraphInputMode() {
          if(!graphDraftModel)return;
          const mode=graphDraftModel.inputMode||'both';
          document.querySelector('#graph-function-section').hidden=mode==='data';
          document.querySelector('#graph-data-section').hidden=mode==='functions';
        }


        function scaleGraphRange(factor) {
          const values={};for(const key of ['xmin','xmax','ymin','ymax'])values[key]=Number(document.querySelector('#graph-'+key).value);
          if(!Object.values(values).every(Number.isFinite)||values.xmin>=values.xmax||values.ymin>=values.ymax)return;
          const clean=value=>Number(value.toPrecision(8));
          for(const axis of ['x','y']){const low=values[axis+'min'],high=values[axis+'max'],center=(low+high)/2,half=(high-low)*factor/2;document.querySelector('#graph-'+axis+'min').value=String(clean(center-half));document.querySelector('#graph-'+axis+'max').value=String(clean(center+half));}
          graphDraftModel.range={xmin:Number(document.querySelector('#graph-xmin').value),xmax:Number(document.querySelector('#graph-xmax').value),ymin:Number(document.querySelector('#graph-ymin').value),ymax:Number(document.querySelector('#graph-ymax').value)};
          updateGraphPreview();
        }

        function zoomGraphAt(factor,clientX,clientY) {
          if(!graphDraftModel)return;
          const values={};for(const key of ['xmin','xmax','ymin','ymax'])values[key]=Number(document.querySelector('#graph-'+key).value);
          if(!Object.values(values).every(Number.isFinite)||values.xmin>=values.xmax||values.ymin>=values.ymax)return;
          // Zoom around the current viewport center. At the initial view this
          // is the origin; after a deliberate pan it preserves that new center.
          const xFraction=.5,yFraction=.5;
          const xAnchor=values.xmin+xFraction*(values.xmax-values.xmin),yAnchor=values.ymin+yFraction*(values.ymax-values.ymin),clean=value=>Number(value.toPrecision(8));
          const xSpan=(values.xmax-values.xmin)*factor,ySpan=(values.ymax-values.ymin)*factor;
          const next={xmin:clean(xAnchor-xFraction*xSpan),xmax:clean(xAnchor+(1-xFraction)*xSpan),ymin:clean(yAnchor-yFraction*ySpan),ymax:clean(yAnchor+(1-yFraction)*ySpan)};
          for(const [key,value] of Object.entries(next))document.querySelector('#graph-'+key).value=String(value);
          syncGraphRange();
        }

        function fitGraphRange() {
          const points=(graphDraftModel?.dataSets||[]).flatMap(set=>set.points||[]);
          if(!points.length){for(const key of ['xmin','xmax','ymin','ymax'])document.querySelector('#graph-'+key).value=key.endsWith('min')?'-10':'10';graphDraftModel.range={xmin:-10,xmax:10,ymin:-10,ymax:10};updateGraphPreview();return;}
          const xs=points.map(point=>point[0]),ys=points.map(point=>point[1]);
          const bounds={xmin:Math.min(...xs),xmax:Math.max(...xs),ymin:Math.min(...ys),ymax:Math.max(...ys)};
          for(const axis of ['x','y']){let low=bounds[axis+'min'],high=bounds[axis+'max'];if(low===high){low-=1;high+=1;}const margin=(high-low)*.12;document.querySelector('#graph-'+axis+'min').value=String(low-margin);document.querySelector('#graph-'+axis+'max').value=String(high+margin);}
          graphDraftModel.range={xmin:Number(document.querySelector('#graph-xmin').value),xmax:Number(document.querySelector('#graph-xmax').value),ymin:Number(document.querySelector('#graph-ymin').value),ymax:Number(document.querySelector('#graph-ymax').value)};
          updateGraphPreview();
        }

        function updateGraphPreview() {
          if(!graphPreview||!graphDraftModel)return;
          const range={};for(const key of ['xmin','xmax','ymin','ymax'])range[key]=Number(document.querySelector('#graph-'+key).value);
          plotGraph(graphPreview,{...graphDraftModel,range});
          const inspector=document.querySelector('#graph-inspector-content');
          if(inspector)inspector.innerHTML=`<div><b>Functions</b> · ${(graphDraftModel.functions||[]).length}</div><div><b>Data sets</b> · ${(graphDraftModel.dataSets||[]).length}</div><div><b>x</b> · ${range.xmin.toPrecision(4)} to ${range.xmax.toPrecision(4)}</div><div><b>y</b> · ${range.ymin.toPrecision(4)} to ${range.ymax.toPrecision(4)}</div>`;
        }

        function graphEquationDisplayLatex(fn) {
          if (fn.mode === 'implicit') return fn.sourceLatex || fn.expression || '';
          const expr = String(fn.expression || '').replace(/\*/g, '\\cdot ');
          if (fn.inequality) {
            const ops = { '>': '>', '<': '<', '>=': '\\ge', '<=': '\\le' };
            return `y${ops[fn.inequality.operator] || '>'}${expr}`;
          }
          return `y=${expr}`;
        }
        function renderGraphDraftLists() {
          const functions=document.querySelector('#graph-function-list'),dataSets=document.querySelector('#graph-data-list');
          functions.replaceChildren();dataSets.replaceChildren();
          (graphDraftModel?.functions||[]).forEach((fn,index)=>{
            const row=document.createElement('div');row.className='graph-editor-row';const label=document.createElement('math-field');label.className='graph-editor-row-math';label.setAttribute('read-only','');label.setAttribute('math-virtual-keyboard-policy','manual');label.setAttribute('aria-label','Graph equation');label.value=graphEquationDisplayLatex(fn);label.style.color=fn.color||'#ddd';
            const remove=document.createElement('button');remove.type='button';remove.className='ui-button danger-button';remove.textContent='Remove';remove.addEventListener('click',()=>{graphDraftModel.functions.splice(index,1);renderGraphDraftLists();});row.append(label,remove);functions.append(row);
          });
          (graphDraftModel?.dataSets||[]).forEach((set,index)=>{
            const row=document.createElement('div');row.className='graph-editor-row';const label=document.createElement('span');label.textContent=(set.label||'Points')+': '+(set.points||[]).map(point=>`(${point[0]}, ${point[1]})`).join(' ');
            const remove=document.createElement('button');remove.type='button';remove.className='ui-button danger-button';remove.textContent='Remove';remove.addEventListener('click',()=>{graphDraftModel.dataSets.splice(index,1);renderGraphDraftLists();});row.append(label,remove);dataSets.append(row);
          });
          updateGraphPreview();
        }

        function addGraphFunctionFromMenu() {
          const input=document.querySelector('#graph-function-input'),message=document.querySelector('#graph-feedback');
          const source=input.value.trim();
          const graphLine=Math.max(1,(caretRowIndex()??0)+1);
          if(!source){message.textContent='Enter a function first.';recordConsoleEntry('error', `Line ${graphLine}: Graph failed [Enter a function first.]`);return;}
          const angleUnit=document.querySelector('#graph-angle-unit')?.value||'radians';
          graphDraftModel.angleUnit=angleUnit;
          let noteRows=[];
          try { const doc=mathliveAdapter.readDocument(field); if(doc?.status==='ok') noteRows=doc.rows; } catch (_) {}
          const classified=classifyGraphText(source,noteRows,angleUnit);
          if(classified?.status!=='ok'){const text=classified?.error||'Could not prepare this input as a function of x.';message.textContent=text;recordConsoleEntry('error', `Line ${graphLine}: Graph failed [${text}]`);return;}
          const colors=['#77c8ff','#ff9877','#bc9aff','#91dfaa','#ffd479'];
          for(const fn of classified.functions||[])graphDraftModel.functions.push({expression:fn.expression,mode:fn.mode,sourceLatex:fn.sourceLatex||source,inequality:fn.inequality,color:colors[graphDraftModel.functions.length%colors.length]});
          for(const set of classified.dataSets||[])graphDraftModel.dataSets.push({label:set.label||'Points',points:set.points,color:set.color||'#ffd479'});
          if(classified.kind)graphDraftModel.graphKind=classified.kind;
          input.value='';message.textContent='';renderGraphDraftLists();
          recordConsoleEntry('info', `Line ${graphLine}: Graph function added [${source}]`);
        }

        function addGraphDataFromMenu() {
          const input=document.querySelector('#graph-data-input'),name=document.querySelector('#graph-data-name'),message=document.querySelector('#graph-feedback');
          const raw=input.value.trim(),points=raw.split(';').map(pair=>pair.split(',').map(part=>Number(part.trim())));
          const graphLine=Math.max(1,(caretRowIndex()??0)+1);
          if(!raw||!points.length||points.some(point=>point.length!==2||!point.every(Number.isFinite))){message.textContent='Enter points as x,y pairs separated by semicolons, such as 0,1; 1,2.';recordConsoleEntry('error', `Line ${graphLine}: Graph data failed [${message.textContent}]`);return;}
          const dataLabel=name.value.trim()||`Data set ${graphDraftModel.dataSets.length+1}`;
          graphDraftModel.dataSets.push({label:dataLabel,points,color:'#ffd479'});input.value='';name.value='';message.textContent='';renderGraphDraftLists();
          recordConsoleEntry('info', `Line ${graphLine}: Graph data added [${dataLabel}; ${points.length} points]`);
        }

        function graphWidgetElement(widget) {
          const card=document.createElement('section');card.className='note-widget';
          const header=document.createElement('div');header.className='widget-header';const title=document.createElement('h3');title.className='widget-title';title.textContent=widget.sourceLineId?'Graph from line':'Four-quadrant graph';
          const titleGroup=document.createElement('div');titleGroup.className='widget-title-group';const drag=document.createElement('button');
          const actions=document.createElement('div');actions.className='widget-controls';const edit=document.createElement('button');edit.type='button';edit.className='ui-button';edit.textContent=widget.sourceLineId?'Expand graph':'Graph settings';edit.title=widget.sourceLineId?'Expand graph':'Graph settings';edit.addEventListener('click',()=>openGraphEditor(widget.id));
          const undo=document.createElement('button');undo.type='button';undo.className='ui-button';undo.textContent='Undo';undo.addEventListener('click',()=>stepWidgetHistory(widget.id,'undo'));
          const redo=document.createElement('button');redo.type='button';redo.className='ui-button';redo.textContent='Redo';redo.addEventListener('click',()=>stepWidgetHistory(widget.id,'redo'));
          const reset=document.createElement('button');reset.type='button';reset.className='ui-button';reset.textContent='Default';reset.addEventListener('click',()=>{if(!widget.originalGraph)return;recordWidgetUndo(widget);Object.assign(widget,JSON.parse(JSON.stringify(widget.originalGraph)),{id:widget.id,type:'graph',inSidebar:widget.inSidebar,originalGraph:widget.originalGraph});saveDraft();renderWidgets();});
          const remove=document.createElement('button');remove.type='button';remove.className='ui-button danger-button';remove.textContent='Remove';remove.addEventListener('click',()=>removeWidget(widget.id));actions.append(widgetPlacementButton(widget),edit,undo,redo,reset,remove);titleGroup.append(drag,title);header.append(titleGroup,actions);makeWidgetDraggable(card,widget,drag);
          const visual=document.createElement('div');visual.className='widget-visual';
          const canvas=document.createElement('canvas');canvas.className='widget-canvas';canvas.width=1000;canvas.height=600;canvas.setAttribute('aria-label','Four-quadrant graph');plotGraph(canvas,widget);visual.append(canvas);makeWidgetResizable(card,visual,canvas,widget);
          const summary=document.createElement('div');summary.className='graph-summary';
          if ((widget.functions||[]).length) {
            widget.functions.forEach((fn,fnIndex)=>{
              if(fnIndex>0)summary.append(document.createTextNode('  ·  '));
              const mf=document.createElement('math-field');mf.className='graph-summary-math';mf.setAttribute('read-only','');mf.setAttribute('math-virtual-keyboard-policy','manual');mf.setAttribute('aria-label','Graph equation');mf.value=graphEquationDisplayLatex(fn);summary.append(mf);
            });
            summary.append(document.createTextNode('  ·  '));
          } else summary.append(document.createTextNode('No functions yet  ·  '));
          summary.append(document.createTextNode(`${(widget.dataSets||[]).length} data sets  ·  x ${widget.range?.xmin??-10} to ${widget.range?.xmax??10}, y ${widget.range?.ymin??-10} to ${widget.range?.ymax??10}`));
          if(widget.sourceLineId){
            const caption=document.createElement('div');caption.className='graph-source-line';
            const sourceMath=document.createElement('math-field');sourceMath.className='graph-source-math';sourceMath.setAttribute('read-only','');sourceMath.setAttribute('math-virtual-keyboard-policy','manual');sourceMath.setAttribute('aria-label','Source equation');sourceMath.value=widget.sourceExpression||'';caption.append(sourceMath);
            if(widget.sourceState&&widget.sourceState!=='ok'){const stale=document.createElement('span');stale.className='graph-source-stale';stale.textContent=widget.sourceState==='removed'?'Source line removed — showing the last valid graph. Edit or remove this graph.':'Source line is no longer graphable — showing the last valid graph.';caption.append(stale);}
            card.append(header,visual,caption,summary);return card;
          }
          card.append(header,visual,summary);return card;
        }

        let statisticsTableRetryTimer = 0;
        function mathSpan(latex, label) {
          const span = document.createElement('math-span');
          span.textContent = String(latex);
          span.setAttribute('role', 'img');
          if (label) span.setAttribute('aria-label', label);
          return span;
        }
        function statisticsTableNumber(widget) {
          if (Number.isFinite(Number(widget.tableNumber))) return Number(widget.tableNumber);
          const siblings = widgets.filter(item => item.type === 'statstable');
          return Math.max(1, siblings.indexOf(widget) + 1);
        }
        function statisticsTableCard(widget) {
          const engine = statisticsEngine();
          widget.frequencies = Array.isArray(widget.frequencies) ? widget.frequencies : [];
          const card = document.createElement('section');
          card.className = 'statstable-card widget-attachment';
          card.dataset.widgetId = widget.id;
          card.dataset.tableNumber = String(statisticsTableNumber(widget));
          card.style.gridColumn = `${Math.max(1, Number(widget.layoutColumn) || 1)} / span ${Math.max(3, Math.min(12, Number(widget.layoutSpan) || 12))}`;
          card.style.gridRow = String(Math.max(1, Number(widget.layoutRow) || 1));
          if (!engine) {
            // Deferred engine scripts can execute after the first render.
            if (!statisticsTableRetryTimer) {
              let attempts = 0;
              const retry = () => {
                statisticsTableRetryTimer = 0;
                if (statisticsEngine() || ++attempts > 40) { renderWidgets(); return; }
                statisticsTableRetryTimer = window.setTimeout(retry, 100);
              };
              statisticsTableRetryTimer = window.setTimeout(retry, 100);
            }
            return card;
          }
          const built = engine.buildClasses(widget.first, widget.final, widget.interval);
          if (built?.status !== 'ok') {
            card.textContent = built?.error || 'The statistics table could not be built.';
            return card;
          }
          const classes = built.classes;
          const tableNumber = statisticsTableNumber(widget);
          const summaryFor = () => engine.tableSummary(
            classes.map((cls, index) => ({ ...cls, freq: widget.frequencies[index] ?? '' })), widget.interval
          );
          const initial = summaryFor();
          const assumed = engine.formatNumber(initial.assumedMean);
          const h = engine.formatNumber(widget.interval);

          const toolbar = document.createElement('div');
          toolbar.className = 'statstable-toolbar';
          const grip = document.createElement('button');
          grip.type = 'button'; grip.className = 'statstable-grip'; grip.textContent = '⠿';
          grip.setAttribute('aria-label', 'Drag statistics table'); grip.title = 'Drag';
          const remove = document.createElement('button');
          remove.type = 'button'; remove.className = 'statstable-remove'; remove.textContent = '×';
          remove.setAttribute('aria-label', 'Remove statistics table'); remove.title = 'Remove';
          remove.addEventListener('click', () => {
            const index = widgets.findIndex(item => item.id === widget.id);
            if (index >= 0) widgets.splice(index, 1);
            renderWidgets(); saveDraft();
          });
          toolbar.append(grip, remove);
          makeWidgetDraggable(card, widget, grip);

          const table = document.createElement('table');
          table.className = 'stats-table';
          table.setAttribute('aria-label', `Table ${tableNumber} statistics`);
          const caption = document.createElement('caption');
          caption.className = 'stats-table-caption';
          caption.textContent = `Table ${tableNumber} · ${engine.formatNumber(widget.first)}–${engine.formatNumber(widget.final)} · h=${h}`;
          table.append(caption);
          const thead = document.createElement('thead');
          const headRow = document.createElement('tr');
          for (const [latex, label] of [
            ['\\text{Class}', 'Class'], ['f_i', 'Frequency'], ['x_i', 'Midpoint'],
            [`u_i=\\frac{x_i-${assumed}}{${h}}`, 'Step deviation'],
            ['f_i u_i', 'Frequency times step deviation'], ['f_i x_i', 'Frequency times midpoint']
          ]) {
            const th = document.createElement('th');
            th.append(mathSpan(latex, label));
            headRow.append(th);
          }
          thead.append(headRow);
          const tbody = document.createElement('tbody');
          const rowCells = [];
          const inputs = [];
          classes.forEach((cls, index) => {
            const tr = document.createElement('tr');
            // Table-scoped reference: T< table >.< row >, never a note line.
            tr.dataset.line = String(index + 1);
            tr.dataset.reference = `T${tableNumber}.${index + 1}`;
            const labelCell = document.createElement('td');
            labelCell.append(mathSpan(String(cls.label).replace(/–/g, '\\text{–}'), cls.label));
            const inputCell = document.createElement('td');
            const input = document.createElement('input');
            input.type = 'text'; input.inputMode = 'numeric'; input.autocomplete = 'off'; input.spellcheck = false;
            input.className = 'stats-freq';
            input.value = widget.frequencies[index] ?? '';
            input.setAttribute('aria-label', `Frequency for class ${cls.label}`);
            inputCell.append(input);
            const cells = {};
            for (const key of ['midpoint', 'stepDeviation', 'fd', 'freqMid']) {
              const td = document.createElement('td'); td.dataset.cell = key; cells[key] = td;
            }
            tr.append(labelCell, inputCell, cells.midpoint, cells.stepDeviation, cells.fd, cells.freqMid);
            input.addEventListener('input', () => {
              widget.frequencies[index] = input.value;
              input.classList.toggle('is-invalid', input.value.trim() !== '' && engine.parseFrequency(input.value) === null);
              updateStatisticsRow(index);
              scheduleDraftSave();
            });
            input.addEventListener('keydown', event => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const next = inputs[inputs.indexOf(input) + 1];
              next?.focus();
            });
            inputs.push(input);
            rowCells.push(cells);
            tbody.append(tr);
          });
          const totalRow = document.createElement('tr');
          totalRow.className = 'stats-total-row';
          const totalLabel = document.createElement('td');
          totalLabel.append(mathSpan('\\text{Total}', 'Total'));
          const totalF = document.createElement('td'), totalX = document.createElement('td'),
            totalU = document.createElement('td'), totalFU = document.createElement('td'), totalFX = document.createElement('td');
          totalRow.append(totalLabel, totalF, totalX, totalU, totalFU, totalFX);
          tbody.append(totalRow);
          table.append(thead, tbody);

          const setMathCell = (cell, latex, label) => cell.replaceChildren(mathSpan(latex, label));
          const display = (cell, value, valid) => {
            const ok = valid && value !== undefined && value !== null && Number.isFinite(Number(value));
            setMathCell(cell, ok ? engine.formatNumber(value) : '\\text{–}', ok ? engine.formatNumber(value) : 'empty');
          };
          const updateTotals = summary => {
            const any = classes.some((_cls, index) => engine.parseFrequency(widget.frequencies[index]) !== null);
            setMathCell(totalF, any ? engine.formatNumber(summary.totalF) : '\\text{–}', any ? engine.formatNumber(summary.totalF) : 'empty');
            setMathCell(totalFU, any ? engine.formatNumber(summary.totalFU) : '\\text{–}', any ? engine.formatNumber(summary.totalFU) : 'empty');
            setMathCell(totalFX, any ? engine.formatNumber(summary.totalFX) : '\\text{–}', any ? engine.formatNumber(summary.totalFX) : 'empty');
          };
          const updateStatisticsRow = index => {
            const summary = summaryFor();
            const row = summary.rows[index];
            const valid = engine.parseFrequency(widget.frequencies[index]) !== null;
            display(rowCells[index].midpoint, row.midpoint, valid);
            display(rowCells[index].stepDeviation, row.stepDeviation, valid);
            display(rowCells[index].fd, row.fd, valid);
            display(rowCells[index].freqMid, row.freqMid, valid);
            updateTotals(summary);
          };
          classes.forEach((_cls, index) => updateStatisticsRow(index));
          card.append(toolbar, table);
          return card;
        }

        function renderWidgets() {
          ensureAttachmentLayout();
          questionBlocks.replaceChildren();
          noteWidgets.replaceChildren();
          const anchoredGraphs=anchoredGraphContainer();
          if (anchoredGraphs) anchoredGraphs.replaceChildren();
          sidebarDrawingWidgets.replaceChildren();
          sidebarGraphWidgets.replaceChildren();
          for (const widget of widgets) {
            const target=widget.type==='question'?questionBlocks:(widget.type==='graph'&&widget.sourceLineId&&!widget.inSidebar&&anchoredGraphs)?anchoredGraphs:noteWidgets;
            target.append(widget.type==='graph'?graphWidgetElement(widget):widget.type==='statistics'?statisticsCard(widget):widget.type==='statstable'?statisticsTableCard(widget):widget.type==='numberline'?numberLineCard(widget):widget.type==='question'?questionWidgetElement(widget):widget.type==='autodraw'?autodrawCard(widget):drawingCard(widget));
          }
          syncQuestionButton();
          updatePageLineOffset();
          updateIdeStatus(); refreshIdePanels();
        }

        function updatePageLineOffset() {const anchored=anchoredGraphContainer();const offset=30+questionBlocks.offsetHeight+(questionBlocks.children.length?16:0)+noteWidgets.offsetHeight+(noteWidgets.children.length?28:0)+(anchored?anchored.offsetHeight+(anchored.children.length?16:0):0);page.style.setProperty('--note-lines-offset',offset+'px');}

        function addGraphWidget() { showGraphTypeChooser(false); }

        document.querySelector('#utility-draw-note').addEventListener('click',()=>{closeHome();openDrawingEditor();});
        document.querySelector('#utility-graph-note').addEventListener('click',()=>{closeHome();createGraphTab();});

        document.querySelector('#graph-add-function').addEventListener('click',addGraphFunctionFromMenu);
        // Statistics wiring (Grapher-style shell, separate from Auto Solve).
        document.querySelector('#statistics-note')?.addEventListener('click',()=>openStatisticsDialog());
        document.querySelector('#statistics-close')?.addEventListener('click',()=>{saveStatsDraft();document.querySelector('#statistics-dialog').close();});
        document.querySelector('#statistics-form')?.addEventListener('submit',event=>event.preventDefault());
        document.querySelectorAll('[data-stats-mode]').forEach(button=>button.addEventListener('click',()=>{
          statsChooserMode = button.dataset.statsMode;
          statsSyncChooser();
        }));
        document.querySelector('#statistics-chooser-cancel')?.addEventListener('click',()=>document.querySelector('#statistics-chooser-dialog').close());
        document.querySelector('#statistics-chooser-choose')?.addEventListener('click',()=>{
          document.querySelector('#statistics-chooser-dialog').close();
          const step = statsChooserMode === 'table'
            ? (statsDraft.resultTable?.mode === 'grouped' ? 'table-result' : 'table-input')
            : (statsDraft.values?.length ? 'values-result' : 'values-input');
          openStatisticsWorkspace(step);
        });
        document.querySelector('#statistics-back')?.addEventListener('click',()=>{
          saveStatsDraft();
          if (statsDraft.step === 'table-input' || statsDraft.step === 'values-input') {
            statsChooserMode = statsDraft.step.startsWith('values') ? 'values' : 'table';
            document.querySelector('#statistics-dialog').close();
            statsSyncChooser();
            document.querySelector('#statistics-chooser-dialog').showModal();
            return;
          }
          const prev={ 'table-result':'table-input', 'values-result':'values-input' }[statsDraft.step]||'table-input';
          statsShowStep(prev);
        });
        const statsCaptureInputs=()=>{
          statsDraft.tableInputs={start:document.querySelector('#statistics-start')?.value||'',end:document.querySelector('#statistics-end')?.value||'',interval:document.querySelector('#statistics-interval')?.value||''};
          statsDraft.valuesText=document.querySelector('#statistics-data-input')?.value||'';
          statsDraft.groupInterval=document.querySelector('#statistics-group-interval')?.value||'';
          saveStatsDraft();
        };
        ['#statistics-start','#statistics-end','#statistics-interval','#statistics-data-input','#statistics-group-interval'].forEach(selector=>document.querySelector(selector)?.addEventListener('input',statsCaptureInputs));
        document.querySelector('#statistics-generate')?.addEventListener('click',()=>{
          statsCaptureInputs();
          const engine=statisticsEngine();
          const feedback=document.querySelector('#statistics-table-feedback');
          const built=engine?.buildClasses(statsDraft.tableInputs.start,statsDraft.tableInputs.end,statsDraft.tableInputs.interval);
          if(!engine){feedback.textContent='The statistics engine is still loading. Try again in a moment.';return;}
          if(built?.status!=='ok'){feedback.textContent=built?.error||'Check the starting and ending values and the class interval.';return;}
          feedback.textContent='';
          statsDraft.resultTable={mode:'grouped',interval:built.interval,classes:built.classes.map(c=>({...c,freq:''}))};
          statsDraft.previewKind='table';
          statsDraft.sourceWidgetId=null;
          statsRefreshChartOptions();
          statsShowStep('table-result');
          renderStatsPreview();
        });
        document.querySelectorAll('[data-stats-column]').forEach(input=>input.addEventListener('change',()=>{
          statsDraft.columns[input.dataset.statsColumn]=input.checked;
          document.querySelectorAll(`[data-stats-column="${input.dataset.statsColumn}"]`).forEach(other=>{other.checked=input.checked;});
          saveStatsDraft();
          if(statsDraft.previewKind!=='chart')renderStatsPreview();
        }));
        const statsSyncChartType=event=>{
          statsDraft.chartType=event.currentTarget.value;
          document.querySelectorAll('#statistics-chart-type, #statistics-values-chart-type').forEach(select=>{if(select.value!==statsDraft.chartType)select.value=statsDraft.chartType;});
          saveStatsDraft();
          if(statsDraft.previewKind==='chart')renderStatsPreview();
        };
        document.querySelector('#statistics-chart-type')?.addEventListener('change',statsSyncChartType);
        document.querySelector('#statistics-values-chart-type')?.addEventListener('change',statsSyncChartType);
        document.querySelector('#statistics-show-chart')?.addEventListener('click',()=>{
          if(!statsFreqComplete())return;
          statsDraft.previewKind='chart';
          statsDraft.chartType=document.querySelector('#statistics-chart-type')?.value||statsDraft.chartType;
          saveStatsDraft();renderStatsPreview();
        });
        document.querySelector('#statistics-show-table')?.addEventListener('click',()=>{
          statsDraft.previewKind='table';saveStatsDraft();renderStatsPreview();
        });
        document.querySelector('#statistics-organize')?.addEventListener('click',()=>{
          statsCaptureInputs();
          const engine=statisticsEngine();
          const feedback=document.querySelector('#statistics-values-feedback');
          const parsed=engine?.parseValuesText(statsDraft.valuesText);
          if(!engine){feedback.textContent='The statistics engine is still loading. Try again in a moment.';return;}
          if(parsed.invalid.length)feedback.textContent=`Not numbers: ${parsed.invalid.slice(0,6).join(', ')}${parsed.invalid.length>6?'…':''}. Your input is kept — fix those entries and organize again.`;
          else feedback.textContent='';
          if(!parsed.values.length&&!parsed.invalid.length){feedback.textContent='Enter at least one value first.';return;}
          statsDraft.values=parsed.values;
          const summary=document.querySelector('#statistics-summary');
          if(summary)summary.textContent=statsSummaryText();
          statsDraft.previewKind=null;
          statsRefreshChartOptions();
          statsShowStep('values-result');
          renderStatsPreview();
        });
        document.querySelectorAll('input[name="statistics-grouping"]').forEach(input=>input.addEventListener('change',()=>{
          statsDraft.valueMode=input.value;
          const row=document.querySelector('#statistics-group-interval-row');if(row)row.hidden=input.value!=='grouped';
          statsDraft.previewKind=null;
          saveStatsDraft();
          statsBuildValuesTablePreviewOnly();
          statsRefreshChartOptions();
          renderStatsPreview();
        }));
        function statsBuildValuesTablePreviewOnly(){
          const built=statsBuildValuesTable();
          if(built&&built.status!=='ok'){const fb=document.querySelector('#statistics-values-feedback');if(fb)fb.textContent=built.error||'';statsDraft.resultTable=null;return false;}
          statsDraft.resultTable=built;
          return true;
        }
        document.querySelector('#statistics-create-table')?.addEventListener('click',()=>{
          if(!statsBuildValuesTablePreviewOnly())return;
          statsRefreshChartOptions();
          statsDraft.previewKind='table';
          statsDraft.sourceWidgetId=null;
          saveStatsDraft();
          renderStatsPreview();
        });
        document.querySelector('#statistics-create-chart')?.addEventListener('click',()=>{
          if(!statsBuildValuesTablePreviewOnly())return;
          statsRefreshChartOptions();
          statsDraft.chartType=document.querySelector('#statistics-values-chart-type')?.value||statsDraft.chartType;
          const geometry=statisticsEngine()?.chartGeometry(statsDraft.chartType,statsDraft.resultTable);
          if(geometry?.status!=='ok'){const fb=document.querySelector('#statistics-values-feedback');if(fb)fb.textContent=geometry?.error||'That chart cannot be made from this data.';return;}
          statsDraft.previewKind='chart';
          statsDraft.sourceWidgetId=null;
          saveStatsDraft();
          renderStatsPreview();
        });
        document.querySelector('#statistics-add')?.addEventListener('click',addStatisticsToNote);
        window.addEventListener('resize',()=>{
          if(document.querySelector('#statistics-dialog')?.open&&statsDraft.previewKind==='chart')renderStatsPreview();
        });
        field.addEventListener('input',scheduleAnchoredGraphSync);
        graphDialog.addEventListener('close',()=>{graphDraftModel=null;graphEditId=null;});
        document.querySelector('#graph-close').addEventListener('click',()=>graphDialog.close());
        document.querySelectorAll('.graph-type-choice').forEach(button=>button.addEventListener('click',()=>{pendingGraphMode=button.dataset.graphMode;document.querySelectorAll('.graph-type-choice').forEach(item=>{const selected=item===button;item.classList.toggle('selected',selected);item.setAttribute('aria-selected',String(selected));});document.querySelector('#graph-type-description').textContent={both:'A Cartesian graph for equations and coordinate data.',functions:'A Cartesian graph focused on equations and functions.',data:'A Cartesian scatter plot for coordinate data.'}[pendingGraphMode];}));
        document.querySelector('#graph-type-cancel').addEventListener('click',()=>document.querySelector('#graph-type-dialog').close());
        document.querySelector('#graph-type-choose').addEventListener('click',()=>{document.querySelector('#graph-type-dialog').close();openGraphEditor(null,pendingGraphSidebar,pendingGraphMode);});
        document.querySelector('#graph-type-dialog').addEventListener('click',event=>{if(event.target===event.currentTarget)event.currentTarget.close();});
        document.querySelector('#graph-zoom-out').addEventListener('click',()=>scaleGraphRange(2));
        document.querySelector('#graph-zoom-in').addEventListener('click',()=>scaleGraphRange(0.5));
        document.querySelector('#graph-fit').addEventListener('click',fitGraphRange);
        const syncGraphRange=()=>{graphDraftModel.range={xmin:Number(document.querySelector('#graph-xmin').value),xmax:Number(document.querySelector('#graph-xmax').value),ymin:Number(document.querySelector('#graph-ymin').value),ymax:Number(document.querySelector('#graph-ymax').value)};updateGraphPreview();};
        document.querySelector('#graph-center-origin').addEventListener('click',()=>{for(const axis of ['x','y']){const low=Number(document.querySelector('#graph-'+axis+'min').value),high=Number(document.querySelector('#graph-'+axis+'max').value),half=Math.max(Math.abs(low),Math.abs(high));document.querySelector('#graph-'+axis+'min').value=String(-half);document.querySelector('#graph-'+axis+'max').value=String(half);}syncGraphRange();});
        document.querySelector('#graph-equalize-axes').addEventListener('click',()=>{const xSpan=Number(document.querySelector('#graph-xmax').value)-Number(document.querySelector('#graph-xmin').value),ySpan=Number(document.querySelector('#graph-ymax').value)-Number(document.querySelector('#graph-ymin').value),span=Math.max(xSpan,ySpan);for(const axis of ['x','y']){const low=Number(document.querySelector('#graph-'+axis+'min').value),high=Number(document.querySelector('#graph-'+axis+'max').value),center=(low+high)/2;document.querySelector('#graph-'+axis+'min').value=String(center-span/2);document.querySelector('#graph-'+axis+'max').value=String(center+span/2);}syncGraphRange();});
        let graphPanMode=false,graphPanStart=null;
        const setGraphTool=pan=>{graphPanMode=pan;document.querySelector('#graph-select-tool').setAttribute('aria-pressed',String(!pan));document.querySelector('#graph-pan-tool').setAttribute('aria-pressed',String(pan));document.querySelector('#graph-select-tool').classList.toggle('graph-tool-selected',!pan);document.querySelector('#graph-pan-tool').classList.toggle('graph-tool-selected',pan);graphPreview.classList.toggle('graph-pan-active',pan);};
        document.querySelector('#graph-select-tool').addEventListener('click',()=>setGraphTool(false));
        document.querySelector('#graph-pan-tool').addEventListener('click',()=>setGraphTool(true));
        graphPreview.addEventListener('pointerdown',event=>{if(!graphPanMode)return;const range=graphDraftModel.range||{xmin:-10,xmax:10,ymin:-10,ymax:10};graphPanStart={x:event.clientX,y:event.clientY,range:{...range}};graphPreview.setPointerCapture(event.pointerId);graphPreview.classList.add('graph-panning');});
        graphPreview.addEventListener('pointermove',event=>{if(!graphPanStart)return;const rect=graphPreview.getBoundingClientRect(),padX=18/Math.max(1,graphPreview.width),padY=18/Math.max(1,graphPreview.height),dx=(event.clientX-graphPanStart.x)/(rect.width*(1-2*padX)),dy=(event.clientY-graphPanStart.y)/(rect.height*(1-2*padY)),r=graphPanStart.range,xspan=r.xmax-r.xmin,yspan=r.ymax-r.ymin;for(const [key,value] of Object.entries({xmin:r.xmin-dx*xspan,xmax:r.xmax-dx*xspan,ymin:r.ymin+dy*yspan,ymax:r.ymax+dy*yspan}))document.querySelector('#graph-'+key).value=String(value);syncGraphRange();});
        graphPreview.addEventListener('pointerup',()=>{graphPanStart=null;graphPreview.classList.remove('graph-panning');});
        graphPreview.addEventListener('wheel',event=>{event.preventDefault();const delta=Math.max(-120,Math.min(120,event.deltaY)),factor=Math.max(.72,Math.min(1.38,Math.exp(delta*.0025)));zoomGraphAt(factor,event.clientX,event.clientY);},{passive:false});
        document.querySelector('#graph-function-input').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();addGraphFunctionFromMenu();}});
        document.querySelector('#graph-add-data').addEventListener('click',addGraphDataFromMenu);
        document.querySelector('#graph-data-input').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();addGraphDataFromMenu();}});
        ['xmin','xmax','ymin','ymax'].forEach(key=>document.querySelector('#graph-'+key).addEventListener('input',updateGraphPreview));
        graphForm.addEventListener('submit',event=>{
          event.preventDefault();const range={};for(const key of ['xmin','xmax','ymin','ymax'])range[key]=Number(document.querySelector('#graph-'+key).value);
          if(!Object.values(range).every(Number.isFinite)||range.xmin>=range.xmax||range.ymin>=range.ymax){const text='Each minimum must be a number smaller than its maximum.';document.querySelector('#graph-feedback').textContent=text;recordConsoleEntry('error', `Graph not saved [${text}]`);return;}
          graphDraftModel.range=range;
          const graphAngleSelect=document.querySelector('#graph-angle-unit');
          if(graphAngleSelect)graphDraftModel.angleUnit=graphAngleSelect.value;
          if(graphEditId&&graphDraftModel.sourceLineId&&graphAngleSelect){
            const existingWidget=widgets.find(widget=>widget.id===graphEditId);
            const functionsUnchanged=existingWidget&&JSON.stringify(graphDraftModel.functions||[])===JSON.stringify(existingWidget.functions||[])&&JSON.stringify(graphDraftModel.dataSets||[])===JSON.stringify(existingWidget.dataSets||[]);
            if(existingWidget&&functionsUnchanged&&(graphAngleSelect.value!==(existingWidget.angleUnit||'radians'))){
              let noteRows=[];try{const doc=mathliveAdapter.readDocument(field);if(doc?.status==='ok')noteRows=doc.rows;}catch(_){}
              const reclassified=classifyGraphText(graphDraftModel.sourceExpression,noteRows,graphAngleSelect.value);
              if(reclassified?.status==='ok'){graphDraftModel.functions=reclassified.functions;graphDraftModel.dataSets=reclassified.dataSets||[];graphDraftModel.graphKind=reclassified.kind;graphDraftModel.sourceState='ok';}
            }
          }
          const wasEditingGraph=Boolean(graphEditId);
          if(graphEditId){const index=widgets.findIndex(widget=>widget.id===graphEditId);if(index>=0){recordWidgetUndo(widgets[index]);graphDraftModel.originalGraph=widgets[index].originalGraph||JSON.parse(JSON.stringify(widgets[index]));widgets[index]={...graphDraftModel,id:graphEditId,type:'graph'};}}
          else {const fresh={...graphDraftModel,id:makeId(),type:'graph'};fresh.originalGraph=JSON.parse(JSON.stringify(fresh));widgets.push(fresh);}
          recordConsoleEntry('info', `Graph ${wasEditingGraph?'updated':'added'} [${(graphDraftModel.functions||[]).length} functions, ${(graphDraftModel.dataSets||[]).length} data sets]`);
          const placedInTools=Boolean(graphDraftModel.inSidebar);renderWidgets();saveDraft();graphDialog.close();graphDraftModel=null;graphEditId=null;
          if(placedInTools){setUtilityTab('graphs');document.body.classList.add('utilities-open');syncUtilitiesButton();sidebarGraphWidgets.lastElementChild?.scrollIntoView({behavior:'smooth',block:'center'});}
          else (noteWidgets.lastElementChild||sidebarGraphWidgets.lastElementChild)?.scrollIntoView({behavior:'smooth',block:'center'});
        });

        drawForm.addEventListener('submit', event => event.preventDefault());
        document.querySelector('#auto-draw-cancel').addEventListener('click',()=>autoDrawDialog.close());
        autoShapeSelect.addEventListener('change',refreshAutoDrawHelp);
        document.querySelectorAll('[data-shape-type]').forEach(button=>button.addEventListener('click',()=>{
          autoShapeSelect.value=button.dataset.shapeType;
          autoShapeSelect.dispatchEvent(new Event('change',{bubbles:true}));
          document.querySelectorAll('[data-shape-type]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
          document.querySelector('#auto-shape-catalog').hidden=true;
          document.querySelector('#auto-shape-details').hidden=false;
          autoDrawForm.querySelector('[type="submit"]').disabled=false;
          document.querySelector('#auto-draw-title').textContent=`Set ${button.textContent.trim()} dimensions`;
          requestAnimationFrame(()=>document.querySelector('#auto-spec-fields [data-auto-field]:not([hidden]) input')?.focus());
        }));
        document.querySelector('#auto-shape-back').addEventListener('click',()=>{
          document.querySelector('#auto-shape-details').hidden=true;
          document.querySelector('#auto-shape-catalog').hidden=false;
          autoDrawForm.querySelector('[type="submit"]').disabled=true;
          document.querySelector('#auto-draw-title').textContent='Auto Draw';
        });
        autoDrawForm.addEventListener('input',updateAutoDrawPreview);
        autoDrawForm.addEventListener('change',event=>{
          if(event.target.id==='auto-length-unit'){
            const areaUnit=document.querySelector('#auto-area-unit'),oldUnit=event.target.dataset.previousUnit||'cm',newUnit=event.target.value,factors={mm:.001,millimeter:.001,millimeters:.001,cm:.01,centimeter:.01,centimeters:.01,m:1,meter:1,meters:1,km:1000,kilometer:1000,kilometers:1000,in:.0254,inch:.0254,inches:.0254,ft:.3048,foot:.3048,feet:.3048};
            for(const input of autoDrawForm.querySelectorAll('[data-auto-spec]')){if(['area','angleA','angleB','angleC'].includes(input.dataset.autoSpec))continue;const parsed=parseDimension(input.value),source=parsed?.unit==='units'?oldUnit:parsed?.unit;if(parsed&&factors[source])input.value=niceNumber(parsed.value*factors[source]/factors[newUnit])+' '+newUnit;}
            if(areaUnit.value===oldUnit+'²'){areaUnit.value=newUnit+'²';areaUnit.dataset.previousUnit=areaUnit.value;}
            event.target.dataset.previousUnit=newUnit;
          }else if(event.target.id==='auto-area-unit'){
            const oldUnit=event.target.dataset.previousUnit||'cm²',newUnit=event.target.value,factors={mm:.001,millimeter:.001,millimeters:.001,cm:.01,centimeter:.01,centimeters:.01,m:1,meter:1,meters:1,km:1000,kilometer:1000,kilometers:1000,in:.0254,inch:.0254,inches:.0254,ft:.3048,foot:.3048,feet:.3048},oldBase=oldUnit.replace('²',''),newBase=newUnit.replace('²','');
            for(const input of autoDrawForm.querySelectorAll('[data-auto-spec="area"]')){const parsed=parseDimension(input.value,'area');if(parsed&&factors[oldBase]&&factors[newBase])input.value=niceNumber(parsed.value*(factors[parsed.unit.replace('²','')]||factors[oldBase])**2/factors[newBase]**2)+' '+newUnit;}
            event.target.dataset.previousUnit=newUnit;
          }else if(event.target.id==='auto-angle-unit'){
            const oldUnit=event.target.dataset.previousUnit||'degrees',newUnit=event.target.value;
            for(const input of autoDrawForm.querySelectorAll('[data-auto-spec^="angle"]')){const raw=input.value.trim().replace(/\s*(?:°|deg(?:rees?)?|rad(?:ians?)?|grad(?:ians?)?)$/i,'');if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))continue;const current=Number(raw),degrees=oldUnit==='radians'?current*180/Math.PI:oldUnit==='gradians'?current*.9:current,converted=newUnit==='radians'?degrees*Math.PI/180:newUnit==='gradians'?degrees/.9:degrees;input.value=niceNumber(converted);}
            event.target.dataset.previousUnit=newUnit;
          }
          updateAutoDrawPreview();
        });
        document.querySelector('#auto-length-unit').dataset.previousUnit=document.querySelector('#auto-length-unit').value;
        document.querySelector('#auto-polygon-count').addEventListener('input',updateAutoDrawPreview);
        autoDrawForm.addEventListener('submit',event=>{event.preventDefault();createAutoDrawing();});
        document.querySelector('#auto-draw-chooser-cancel')?.addEventListener('click',()=>autoDrawChooserDialog.close());
        document.querySelector('#auto-draw-chooser-back')?.addEventListener('click',()=>{autoDrawChooserStep='category';autoDrawShapeSearchTerm='';autoDrawShapeSearch.value='';renderAutoDrawChooser();});
        document.querySelector('#auto-draw-chooser-choose')?.addEventListener('click',chooseAutoDrawShape);
        autoDrawShapeSearch?.addEventListener('input',()=>{autoDrawShapeSearchTerm=autoDrawShapeSearch.value;renderAutoDrawChooser();});
        autoDrawChooserDialog?.addEventListener('click',event=>{if(event.target===event.currentTarget)event.currentTarget.close();});
        const autoDrawChooserTextEntry = element => Boolean(element?.matches?.('input, textarea, select, [contenteditable="true"], math-field') || element?.closest?.('input, textarea, select, [contenteditable="true"], math-field'));
        autoDrawChooserDialog?.addEventListener('keydown', event => {
          if (!autoDrawChooserDialog.open) return;
          const textEntry = autoDrawChooserTextEntry(event.target);
          if (event.key === 'Enter') {
            const focused = document.activeElement;
            const controlId = focused?.id || focused?.closest?.('[data-glisse-for]')?.dataset.glisseFor;
            if (['auto-draw-chooser-cancel', 'auto-draw-chooser-back', 'auto-draw-chooser-choose'].includes(controlId)) return;
            if (autoDrawChooserStep === 'category') {
              event.preventDefault();
              const category = focused?.dataset?.category;
              if (category) autoDrawChooserCategory = category;
              if (autoDrawChooserCategory) chooseAutoDrawShape();
            } else {
              const shape = focused?.dataset?.shapeId;
              if (shape) autoDrawChooserShapeId = shape;
              if (!autoDrawChooserShapeId) return;
              event.preventDefault();
              chooseAutoDrawShape();
            }
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            if (textEntry) return;
            autoDrawChooserDialog.close();
            return;
          }
          if (event.key === 'Backspace' && !textEntry) {
            event.preventDefault();
            if (autoDrawChooserStep === 'shape') {
              autoDrawChooserStep = 'category'; autoDrawShapeSearchTerm = ''; autoDrawShapeSearch.value = ''; renderAutoDrawChooser();
            } else autoDrawChooserDialog.close();
          }
        }, true);
        autoDrawChooserDialog?.addEventListener('cancel', event => { if (autoDrawChooserTextEntry(document.activeElement)) event.preventDefault(); });
        autoDrawNewTab?.addEventListener('click',()=>{if(autoDrawTabs.length<AUTO_DRAW_MAX_TABS)openAutoDrawChooser('add-tab');});
        autoDrawWorkspaceClose?.addEventListener('click',()=>{autoDrawWorkspaceDialog.close();if(document.body.classList.contains('diagram-tab-active'))switchNoteTab(noteTabs[0]?.id);});
        autoDrawWorkspaceForm?.addEventListener('submit',event=>event.preventDefault());
        autoDrawAddNote?.addEventListener('click',addAutoDrawToNote);
        const changeAutoDrawZoom = factor => {
          autoDrawWorkspaceZoom = Math.max(.25, Math.min(4, autoDrawWorkspaceZoom * factor));
          autoDrawView = null;
          renderAutoDrawWorkspaceCanvas();
        };
        document.querySelector('#auto-draw-zoom-out')?.addEventListener('click',()=>changeAutoDrawZoom(.8));
        document.querySelector('#auto-draw-zoom-in')?.addEventListener('click',()=>changeAutoDrawZoom(1.25));
        document.querySelector('#auto-draw-zoom-fit')?.addEventListener('click',()=>{autoDrawWorkspaceZoom=1;autoDrawView=null;renderAutoDrawWorkspaceCanvas();});
        // Drawing settings (bottom-right gear): label toggles, area unit, snap.
        document.querySelector('#auto-draw-settings-toggle')?.addEventListener('click', event => {
          const menu = document.querySelector('#auto-draw-settings-menu');
          if (!menu) return;
          const open = menu.hidden;
          menu.hidden = !open;
          event.currentTarget.setAttribute('aria-expanded', String(open));
          event.currentTarget.classList.toggle('is-open', open);
        });
        document.querySelector('#auto-draw-snap-setting')?.addEventListener('change', event => {
          autoDrawSnapEnabled = Boolean(event.currentTarget.checked);
        });
        document.querySelector('#auto-draw-label-set')?.addEventListener('change', event => {
          autoDrawLabelSet = AUTO_DRAW_LABEL_SEQUENCES[event.currentTarget.value] ? event.currentTarget.value : 'ABCD';
          autoDrawRegistryReset(autoDrawRegistrySnapshot());
          autoDrawView = null;
          renderAutoDrawWorkspace();
        });
        autoDrawCanvasWrap?.addEventListener('pointerdown',event=>{
          if(event.button !== 0 || !autoDrawWorkspaceDialog.open) return;
          if(event.target.closest?.('button, .auto-draw-floating-actions, .auto-draw-zoom-controls, .auto-draw-toolbar')) return;
          const rect = autoDrawCanvasWrap.getBoundingClientRect();
          const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
          const { width, height } = autoDrawWorkspaceSize();
          const entries = autoDrawDefinedEntries();
          if (!entries.length) return;
          const view = autoDrawGetView(width, height, entries);
          const entry = autoDrawHitTest(point, view);
          if (!entry) return;
          event.preventDefault(); event.stopPropagation();
          if (autoDrawActiveTabId !== entry.tab.id) {
            autoDrawActiveTabId = entry.tab.id;
            renderAutoDrawTabs(); syncAutoDrawSidebar(); renderAutoDrawFields();
            updateAutoDrawWorkspacePreview();
          }
          autoDrawStartDrag(event, entry, autoDrawGetView(width, height));
        });
        autoDrawCanvasWrap?.addEventListener('pointermove',event=>{ if (autoDrawDrag) autoDrawQueueDrag(event); });
        autoDrawCanvasWrap?.addEventListener('pointerup',event=>autoDrawFinishDrag(event));
        autoDrawCanvasWrap?.addEventListener('pointercancel',event=>autoDrawFinishDrag(event));
        autoDrawCanvasWrap?.addEventListener('lostpointercapture',event=>autoDrawFinishDrag(event));
        autoDrawShowVertex?.addEventListener('change',()=>{const tab=autoDrawActiveTab();if(!tab)return;tab.showVertex=autoDrawShowVertex.checked;updateAutoDrawWorkspacePreview();});
        autoDrawShowSide?.addEventListener('change',()=>{const tab=autoDrawActiveTab();if(!tab)return;tab.showSide=autoDrawShowSide.checked;updateAutoDrawWorkspacePreview();});
        autoDrawShowAngle?.addEventListener('change',()=>{const tab=autoDrawActiveTab();if(!tab)return;tab.showAngle=autoDrawShowAngle.checked;updateAutoDrawWorkspacePreview();});
        autoDrawLengthUnit?.addEventListener('change',()=>{
          const tab=autoDrawActiveTab();if(!tab)return;
          const def=autoDrawDef(tab.shapeId),oldUnit=tab.lengthUnit,oldArea=tab.areaUnit,newUnit=autoDrawLengthUnit.value,newArea=autoDrawEngine()?.areaUnitFor(newUnit)||'cm²';
          for(const key of def?.fields||[]){const value=tab.specs[key];if(!value)continue;const kind=autoDrawFieldDef(key).kind;
            if(kind==='length'){const parsed=autoDrawEngine().parseLength(value,oldUnit);if(parsed)tab.specs[key]=autoDrawEngine().niceNumber(autoDrawEngine().convertLength(parsed.value,parsed.unit,newUnit));}
            else if(kind==='area'){const parsed=autoDrawEngine().parseArea(value,oldArea);if(parsed)tab.specs[key]=autoDrawEngine().niceNumber(autoDrawEngine().convertArea(parsed.value,parsed.unit,newArea));}
          }
          tab.lengthUnit=newUnit;tab.areaUnit=newArea;autoDrawAreaUnit.value=newArea;autoDrawCheckActiveFit=true;renderAutoDrawFields();updateAutoDrawWorkspacePreview();
        });
        autoDrawAreaUnit?.addEventListener('change',()=>{
          const tab=autoDrawActiveTab();if(!tab)return;
          const def=autoDrawDef(tab.shapeId),oldArea=tab.areaUnit,newArea=autoDrawAreaUnit.value;
          for(const key of def?.fields||[]){if(autoDrawFieldDef(key).kind!=='area'||!tab.specs[key])continue;const parsed=autoDrawEngine().parseArea(tab.specs[key],oldArea);if(parsed)tab.specs[key]=autoDrawEngine().niceNumber(autoDrawEngine().convertArea(parsed.value,parsed.unit,newArea));}
          tab.areaUnit=newArea;autoDrawCheckActiveFit=true;renderAutoDrawFields();updateAutoDrawWorkspacePreview();
        });
        autoDrawWorkspaceDialog?.addEventListener('close',()=>{
          autoDrawFinishDrag();
          autoDrawTabs=[];autoDrawActiveTabId=null;autoDrawEditingWidgetId=null;autoDrawView=null;autoDrawWorkspaceZoom=1;autoDrawCheckActiveFit=false;autoDrawRegistryReset();
          autoDrawCanvas.replaceChildren();autoDrawLabelLayer.replaceChildren();autoDrawDimensionFields.replaceChildren();autoDrawMeasurements.replaceChildren();
          autoDrawError.textContent='';autoDrawEmpty.hidden=false;autoDrawEmpty.textContent='Choose a shape to start.';
        });
        window.addEventListener('resize',()=>{
          if(!autoDrawWorkspaceDialog?.open)return;
          cancelAnimationFrame(autoDrawResizeFrame);
          autoDrawResizeFrame=requestAnimationFrame(()=>renderAutoDrawWorkspaceCanvas());
        });
        canvasSizeSelect.addEventListener('change',()=>{
          if(!drawingDraft)return;
          const previous=unitPixelSize(drawingDraft),canvasSize=canvasSizeSelect.value,next=(DRAW_H-80)/CANVAS_CAPACITIES[canvasSize];
          pushDrawingUndo();scaleDrawingModel(drawingDraft,next/previous);drawingDraft.canvasSize=canvasSize;drawingDraft.unitPx=next;setModelView(drawingDraft,drawingDraft.view?.zoom||1,drawingDraft.view?.cx||DRAW_W/2,drawingDraft.view?.cy||DRAW_H/2);updateCanvasControls();updateDrawingReadout();
          document.querySelector('#draw-status').textContent='Canvas capacity is now '+canvasCapacity(drawingDraft).toLocaleString()+' units per dimension.';
        });
        canvasZoomInput.addEventListener('input',()=>{
          if(!drawingDraft)return;const zoom=Math.max(.1,Math.min(100,Number(canvasZoomInput.value)/100));setModelView(drawingDraft,zoom);updateCanvasControls();updateDrawingReadout();
        });
        const changeCanvasZoom=factor=>{const value=Math.max(10,Math.min(10000,Math.round(Number(canvasZoomInput.value)*factor/10)*10));canvasZoomInput.value=String(value);canvasZoomInput.dispatchEvent(new Event('input',{bubbles:true}));};
        document.querySelector('#canvas-zoom-out').addEventListener('click',()=>changeCanvasZoom(.8));
        document.querySelector('#canvas-zoom-in').addEventListener('click',()=>changeCanvasZoom(1.25));
        document.querySelector('#canvas-fit').addEventListener('click',()=>{if(!drawingDraft)return;fitModelToObjects(drawingDraft);updateCanvasControls();updateDrawingReadout();});
        document.querySelectorAll('[data-editor-tool]').forEach(button => button.addEventListener('click', () => setDrawingTool(button.dataset.editorTool)));
        manualShapePicker.addEventListener('click',event=>{const button=event.target.closest('[data-shape-kind]');if(!button)return;if(button.dataset.shapeKind==='regular-polygon'){const sideCount=Math.round(Number(document.querySelector('#manual-polygon-sides')?.value));manualPolygonSides=Number.isInteger(sideCount)?Math.min(10,Math.max(5,sideCount)):5;}selectedShapeType=button.dataset.shapeKind;activeDrawTool='select';drawOptionsPanel.hidden=true;manualShapePicker.hidden=true;document.querySelectorAll('[data-editor-tool]').forEach(item=>item.setAttribute('aria-pressed',String(item.dataset.editorTool==='select')));document.querySelectorAll('[data-new-shape]').forEach(item=>item.setAttribute('aria-pressed','false'));document.querySelector('#draw-status').textContent=`Drag on the canvas to place a ${button.textContent.toLowerCase()}.`;});
        document.querySelectorAll('[data-color-mode]').forEach(button=>button.addEventListener('click',()=>{if(!drawingDraft)return;drawingDraft.colorTarget=button.dataset.colorMode;document.querySelectorAll('[data-color-mode]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));}));
        document.querySelectorAll('[data-new-shape]').forEach(button => button.addEventListener('click', () => {
          setDrawingTool('select');selectedShapeType=button.dataset.newShape;
          document.querySelectorAll('[data-new-shape]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
          document.querySelector('#draw-status').textContent=selectedShapeType==='line'?'Press, drag, and release to draw one line.':'Press, drag, and release to place the shape.';
        }));
        document.querySelector('#dimension-edit-value').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();applySelectedDimension(event.currentTarget.value);}});
        document.querySelector('#angle-edit-value').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();applySelectedAngle(event.currentTarget.value);}});
        document.querySelector('#angle-edit-value').addEventListener('input',()=>{anglePreviewDirty=true;updateDrawingReadout();});
        document.querySelector('#drawing-text-value').addEventListener('keydown',event=>{if(event.key!=='Enter')return;event.preventDefault();const target=drawingLabelTarget?.type?drawingLabelTarget:drawingTarget;if(target?.type==='corner-label'){const object=drawingDraft.objects.find(item=>item.id===target.objectId);if(object){const value=event.currentTarget.value.trim();if((object.customLabels?.[target.index]||'')===value)return;pushDrawingUndo();object.customLabels||={};object.customLabels[target.index]=value;document.querySelector('#draw-status').textContent='Corner label updated.';updateDrawingReadout();}}else if(target?.type==='object-label'){const object=drawingDraft.objects.find(item=>item.id===target.objectId);if(object){const value=event.currentTarget.value.trim();if((object.label||'')===value)return;pushDrawingUndo();object.label=value;document.querySelector('#draw-status').textContent='Object label updated.';updateDrawingReadout();}}});
        document.querySelector('#apply-dimension').addEventListener('click',()=>applySelectedDimension(document.querySelector('#dimension-edit-value').value));
        document.querySelector('#line-length-input')?.addEventListener('input',event=>{
          if(!drawingDraft)return;const raw=event.currentTarget.value.trim();
          if(!raw){drawingDraft.armedLineLength=null;syncArmedLineStatus();document.querySelector('#draw-status').textContent='Next line will be unmeasured.';return;}
          const parsed=parseDimension(raw);
          if(!parsed){drawingDraft.armedLineLength=null;syncArmedLineStatus();document.querySelector('#draw-status').textContent='Enter a positive length and unit, such as 5 cm — or clear it to draw an unmeasured line.';return;}
          drawingDraft.armedLineLength={value:parsed.value,unit:parsed.unit,label:raw.replace(/\s+/g,' ')};syncArmedLineStatus();
          document.querySelector('#draw-status').textContent=`Next line will be ${drawingDraft.armedLineLength.label}. Press, drag, and release on the canvas.`;
        });
        document.querySelector('#line-length-input')?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();event.currentTarget.blur();}});
        document.querySelector('#apply-angle').addEventListener('click',()=>applySelectedAngle(document.querySelector('#angle-edit-value').value));
        document.querySelectorAll('[data-draw-color]').forEach(button=>button.addEventListener('click',()=>{if(!drawingDraft)return;pushDrawingUndo();drawingDraft.selectedColor=button.dataset.drawColor;const selectedObject=drawOptionsPanel.dataset.activeTool?.startsWith('selection')?drawingDraft.objects.find(item=>item.id===selectedObjectId):null;if(selectedObject){if(drawingDraft.colorTarget==='fill'&&!['line','ink','text'].includes(selectedObject.kind))selectedObject.fillColor=button.dataset.drawColor;else{selectedObject.strokeColor=button.dataset.drawColor;if(selectedObject.kind==='ink')selectedObject.color=button.dataset.drawColor;}updateDrawingReadout();}syncDrawingPalette();}));
        document.querySelector('#dynamic-dimensions').addEventListener('change',event=>{if(!drawingDraft)return;pushDrawingUndo();drawingDraft.dynamicDimensions=event.currentTarget.checked;document.querySelector('#draw-status').textContent=event.currentTarget.checked?'Dynamic dimension edits will change geometry.':'Dimensions now act as annotations; geometry stays fixed.';});
        document.querySelectorAll('[data-snap]').forEach(button=>button.addEventListener('click',()=>{
          if(!drawingDraft)return;const key=button.dataset.snap;pushDrawingUndo();SNAP_STATE[key]=!SNAP_STATE[key];drawingDraft.snapSettings||={};drawingDraft.snapSettings[key]=SNAP_STATE[key];button.setAttribute('aria-pressed',String(SNAP_STATE[key]));
        }));
        document.querySelector('#auto-label').addEventListener('change',event=>{if(drawingDraft){pushDrawingUndo();drawingDraft.autoLabel=event.target.checked;updateDrawingReadout();}});
        let drawingMoveFrame=0,pendingDrawingMove=null;
        const flushDrawingPointerMove=()=>{
          if(drawingMoveFrame){cancelAnimationFrame(drawingMoveFrame);drawingMoveFrame=0;}
          if(!pendingDrawingMove)return;
          const sample=pendingDrawingMove;pendingDrawingMove=null;pointerMove(sample);
        };
        const queueDrawingPointerMove=event=>{
          pendingDrawingMove={clientX:event.clientX,clientY:event.clientY,pointerId:event.pointerId,pointerType:event.pointerType,buttons:event.buttons,shiftKey:event.shiftKey,altKey:event.altKey,ctrlKey:event.ctrlKey,metaKey:event.metaKey,target:event.target};
          if(drawingMoveFrame)return;
          drawingMoveFrame=requestAnimationFrame(()=>{drawingMoveFrame=0;const sample=pendingDrawingMove;pendingDrawingMove=null;if(sample)pointerMove(sample);});
        };
        drawingCanvas.addEventListener('pointerdown',pointerDown);
        drawingCanvas.addEventListener('pointermove',queueDrawingPointerMove);
        drawingCanvas.addEventListener('pointerup',event=>{flushDrawingPointerMove();if(editorGesture)pointerMove({clientX:event.clientX,clientY:event.clientY});pointerUp(event);});
        const cancelQueuedDrawingMove=event=>{if(drawingMoveFrame)cancelAnimationFrame(drawingMoveFrame);drawingMoveFrame=0;pendingDrawingMove=null;cancelDrawingGesture(event);};
        drawingCanvas.addEventListener('pointercancel',cancelQueuedDrawingMove);
        drawingCanvas.addEventListener('lostpointercapture',cancelQueuedDrawingMove);
        drawingCanvas.addEventListener('contextmenu',event=>event.preventDefault());
        let drawingZoomPreview=null,wheelZoomEndTimer=0,drawingPanPreview=null,wheelPanEndTimer=0;
        const beginDrawingZoomPreview=(clientX,clientY)=>{
          if(!drawingDraft)return null;
          const rect=drawingCanvasPanel.getBoundingClientRect(),view=viewForModel(drawingDraft),px=Math.max(0,Math.min(1,(clientX-rect.left)/Math.max(1,rect.width))),py=Math.max(0,Math.min(1,(clientY-rect.top)/Math.max(1,rect.height))),originX=((.75+px)/2.5)*100,originY=((.75+py)/2.5)*100;
          drawingZoomPreview={view,px,py,scale:1};drawingCanvas.style.willChange='transform';drawingCanvas.style.transformOrigin=`${originX}% ${originY}%`;return drawingZoomPreview;
        };
        const updateDrawingZoomPreview=scale=>{
          if(!drawingZoomPreview)return;
          const p=drawingZoomPreview,minScale=.1/p.view.zoom,maxScale=100/p.view.zoom;
          p.scale=Math.max(minScale,Math.min(maxScale,scale));drawingCanvas.style.transform=`scale(${p.scale})`;
        };
        const finishDrawingZoomPreview=()=>{
          if(!drawingZoomPreview||!drawingDraft)return;
          const p=drawingZoomPreview;drawingZoomPreview=null;drawingCanvas.style.transform='';drawingCanvas.style.transformOrigin='';drawingCanvas.style.willChange='';
          const zoom=Math.max(.1,Math.min(100,p.view.zoom*p.scale)),width=DRAW_W/zoom,height=width/drawingViewportAspect(drawingCanvas),anchorX=p.view.x+p.px*p.view.width,anchorY=p.view.y+p.py*p.view.height;
          setModelView(drawingDraft,zoom,anchorX-(p.px-.5)*width,anchorY-(p.py-.5)*height);updateCanvasControls();renderDiagram(drawingCanvas,drawingDraft,true);
        };
        const updateDrawingPanPreview=()=>{if(drawingPanPreview)drawingCanvas.style.transform=`translate(${drawingPanPreview.dx}px,${drawingPanPreview.dy}px)`;};
        const finishDrawingPanPreview=()=>{
          if(!drawingPanPreview||!drawingDraft)return;
          const p=drawingPanPreview;drawingPanPreview=null;drawingCanvas.style.transform='';drawingCanvas.style.willChange='';
          const rect=drawingCanvasPanel.getBoundingClientRect();setModelView(drawingDraft,p.view.zoom,p.view.cx-p.dx*p.view.width/Math.max(1,rect.width),p.view.cy-p.dy*p.view.height/Math.max(1,rect.height));renderDiagram(drawingCanvas,drawingDraft,true);
        };
        let canvasPinchActive=false;
        const eventIsOverDrawingCanvas=event=>(event.composedPath?.()||[]).includes(drawingCanvas)||drawingCanvas.contains(event.target);
        document.addEventListener('gesturestart',event=>{
          if(!drawDialog.open||!eventIsOverDrawingCanvas(event))return;
          event.preventDefault();canvasPinchActive=true;const rect=drawingCanvas.getBoundingClientRect();beginDrawingZoomPreview(event.clientX||rect.left+rect.width/2,event.clientY||rect.top+rect.height/2);
        },{passive:false});
        document.addEventListener('gesturechange',event=>{
          if(!canvasPinchActive)return;
          event.preventDefault();const rawScale=Math.max(.1,Math.min(10,Number(event.scale)||1));updateDrawingZoomPreview(1+(rawScale-1)*1.6);
        },{passive:false});
        document.addEventListener('gestureend',()=>{canvasPinchActive=false;finishDrawingZoomPreview();});
        document.addEventListener('wheel',event=>{
          if(!drawDialog.open||canvasPinchActive||!eventIsOverDrawingCanvas(event))return;
          event.preventDefault();if(!drawingDraft)return;
          const unit=event.deltaMode===1?16:event.deltaMode===2?drawingCanvas.clientHeight:1,delta=(event.deltaY||event.deltaX||0)*unit;
          if(event.ctrlKey||event.metaKey){
            if(drawingPanPreview)finishDrawingPanPreview();
            if(!drawingZoomPreview)beginDrawingZoomPreview(event.clientX,event.clientY);
            updateDrawingZoomPreview(drawingZoomPreview.scale*Math.exp(-delta*.018));window.clearTimeout(wheelZoomEndTimer);wheelZoomEndTimer=window.setTimeout(finishDrawingZoomPreview,120);
          }else{
            if(drawingZoomPreview)finishDrawingZoomPreview();
            if(!drawingPanPreview){drawingPanPreview={view:viewForModel(drawingDraft),dx:0,dy:0};drawingCanvas.style.willChange='transform';}
            drawingPanPreview.dx-= (event.deltaX||0)*unit;drawingPanPreview.dy-= (event.deltaY||0)*unit;updateDrawingPanPreview();window.clearTimeout(wheelPanEndTimer);wheelPanEndTimer=window.setTimeout(finishDrawingPanPreview,120);
          }
        },{capture:true,passive:false});
        document.querySelector('#undo-drawing').addEventListener('click',undoDrawing);
        document.querySelector('#redo-drawing').addEventListener('click',redoDrawing);
        document.addEventListener('keydown',event=>{
          if((event.key==='Enter'||event.key==='Backspace')&&!event.metaKey&&!event.ctrlKey&&!event.altKey){
            const path=typeof event.composedPath==='function'?event.composedPath():[];
            const textEntry=path.some(el=>el&&(el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.tagName==='SELECT'||el.isContentEditable||el.tagName==='MATH-FIELD'));
            if(!textEntry){
              const chooserDialog=document.querySelector('#statistics-chooser-dialog');
              const numberDialog=document.querySelector('#number-line-dialog');
              const graphChooser=document.querySelector('#graph-type-dialog');
              const statsDialog=document.querySelector('#statistics-dialog');
              if(chooserDialog?.open){event.preventDefault();event.key==='Enter'?document.querySelector('#statistics-chooser-choose')?.click():document.querySelector('#statistics-chooser-cancel')?.click();return;}
              if(numberDialog?.open){event.preventDefault();event.key==='Enter'?document.querySelector('#number-line-insert')?.click():document.querySelector('#number-line-close')?.click();return;}
              if(graphChooser?.open){event.preventDefault();event.key==='Enter'?document.querySelector('#graph-type-choose')?.click():document.querySelector('#graph-type-cancel')?.click();return;}
              if(statsDialog?.open){event.preventDefault();if(event.key==='Enter'){const add=document.querySelector('#statistics-add');if(add&&!add.disabled)add.click();}else document.querySelector('#statistics-back')?.click();return;}
            }
          }
          if(!drawDialog.open||!(event.metaKey||event.ctrlKey))return;
          const target=event.target,typing=target?.matches?.('input,textarea,select,[contenteditable="true"],math-field')||target?.closest?.('[contenteditable="true"],math-field');
          if(typing)return;
          const key=event.key.toLowerCase();
          if(key==='z'){event.preventDefault();event.stopImmediatePropagation();event.shiftKey?redoDrawing():undoDrawing();}
          else if(key==='y'){event.preventDefault();event.stopImmediatePropagation();redoDrawing();}
        },true);
        drawForm.addEventListener('keydown',event=>{
          if(event.key==='Escape'){
            if(event.target.classList?.contains('drawing-textarea'))return;
            if(editorGesture){event.preventDefault();cancelDrawingGesture();return;}
            if(selectedShapeType||activeDrawTool==='text'){event.preventDefault();selectedShapeType=null;setDrawingTool('select');drawOptionsPanel.hidden=true;document.querySelector('#draw-status').textContent='Placement cancelled.';return;}
            if(event.target.matches('input,textarea,select')){if(event.target.value){event.target.value='';event.preventDefault();return;} }
            drawDialog.close();return;
          }
        });

        function alignedLatexRows(source) {
          const match = /\\begin\s*\{aligned\*?\}([\s\S]*?)\\end\s*\{aligned\*?\}/i.exec(source);
          if (!match) return null;
          const body = match[1];
          const rows = [];
          let depth = 0, start = 0;
          for (let i = 0; i < body.length; i++) {
            if (body[i] === '\\') {
              if (body[i + 1] === '\\' && depth === 0) {
                rows.push(body.slice(start, i));
                i++;
                if (body[i + 1] === '[') {
                  i += 2;
                  while (i < body.length && body[i] !== ']') i++;
                }
                start = i + 1;
              } else if (body[i + 1] === '\\') i++;
              continue;
            }
            if (body[i] === '{') depth++;
            else if (body[i] === '}') depth = Math.max(0, depth - 1);
          }
          rows.push(body.slice(start));
          const cleanRows = rows.map(row => {
            let result = '', groupDepth = 0;
            for (let i = 0; i < row.length; i++) {
              const char = row[i];
              if (char === '\\') { result += char + (row[i + 1] || ''); i++; continue; }
              if (char === '{') groupDepth++;
              else if (char === '}') groupDepth = Math.max(0, groupDepth - 1);
              if (char !== '&' || groupDepth !== 0) result += char;
            }
            return result.trim();
          }).filter(Boolean);
          const before = source.slice(0, match.index).trim();
          const after = source.slice(match.index + match[0].length).trim();
          return [...(before ? [before] : []), ...cleanRows, ...(after ? [after] : [])];
        }

        field.addEventListener('paste', event => {
          const clipboard=event.clipboardData;
          const latex=clipboard?.getData('application/x-latex')||'';
          const plain=latex||clipboard?.getData('text/plain')||'';
          if(!plain)return;
          const source=plain.replace(/\r\n?/g,'\n').trim();
          const containsAligned=/\\begin\s*\{aligned\*?\}/i.test(source);
          const singleLinePaste=()=>{const line=Math.max(1,(caretRowIndex()??0)+1);window.setTimeout(()=>recordConsoleEntry('info', `Line ${line}: Pasted math [1 row]`),0);};
          if(!/[\n]/.test(source)&&!containsAligned){singleLinePaste();return;}
          const rows=source.split('\n').map(row=>row.trim()).filter(Boolean);
          if(rows.length<2&&!containsAligned){singleLinePaste();return;}
          // Turn aligned source into ordinary note rows. Keep one MathLive
          // field for the whole note; each equation becomes a normal row in it.
          const alignedRows=alignedLatexRows(source);
          const pasteRows=alignedRows||rows;
          const pasteLine=Math.max(1,(caretRowIndex()??0)+1);
          event.preventDefault();event.stopPropagation();
          try{
            pasteRows.forEach((row,index)=>{
              if(index>0)field.executeCommand('addRowAfter');
              field.insert(row,{format:'latex',insertionMode:'replaceSelection'});
            });
            recordConsoleEntry('info', `Line ${pasteLine}: Pasted ${alignedRows?'aligned ':''}math [${pasteRows.length} ${pasteRows.length===1?'row':'rows'}]`);
            requestAnimationFrame(()=>{updateEditorLineRhythm();syncActiveNoteTab();refreshIdePanels();updateIdeStatus();saveDraft();window.setTimeout(detectDefinitionPrompt,0);});
          }catch(_){saveStatus.textContent='Could not paste the math rows';recordConsoleEntry('error', `Line ${pasteLine}: Paste failed [Could not paste the math rows]`);}
        },true);

        // Cmd/Ctrl+A belongs to the active MathLive subset. Catch it at the
        // math-field host during capture so the browser and MathLive's own
        // key handling cannot select the page or collapse the selection.
        field.addEventListener('keydown', event => {
          if (!(event.metaKey || event.ctrlKey) || !((event.key || '').toLowerCase() === 'a' || event.code === 'KeyA')) return;
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          selectActiveSubsetMath();
        }, true);

        // Statistics table navigation must run before MathLive's own Enter
        // handling, which would otherwise insert a new row inside the array.
        field.addEventListener('keydown', event => {
          if (event.key !== 'Enter' || normalWritingMode) return;
          const documentState = mathliveAdapter.readDocument(field);
          const index = caretRowIndex();
          const row = documentState.status === 'ok' && index !== null ? String(documentState.rows[index] || '') : '';
          if (!/\\htmlId\{catalyst-stats-/.test(row)) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          let moved = false;
          try { moved = field.executeCommand('moveToNextPlaceholder'); } catch (_) { moved = false; }
          if (!moved) field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
          scheduleCaretScroll();
        }, true);

        field.addEventListener('keydown', event => {
          // MathLive's smart fence closes a typed `(` immediately. For
          // commands with arguments, that synthetic `)` made Auto Solve run
          // before the user could finish typing the argument (e.g. n=200).
          if (event.key === '(') {
            try {
              const adapter = globalThis.MathNoteMathLiveAdapter;
              // Only the text immediately before the caret is needed to detect
              // a command or function call; avoid serializing the whole note.
              const end = Number.isFinite(field.position) ? field.position : (field.lastOffset || 0);
              const start = Math.max(0, end - 96);
              const recent = field.getValue(start, end, 'latex');
              const row = adapter.splitTopLevelRows(adapter.unwrapDisplayLines(recent)).pop() || '';
              const visible = adapter.flattenCommandText(row).text;
              const match = visible.match(/=\s*([A-Za-z]+)\s*$/);
              const command = match && adapter.solveActionRegistry[match[1].toUpperCase()];
              const functionName = visible.match(/([A-Za-z])\s*$/)?.[1];
              const builtInFunction = /\\?(?:sin|cos|tan|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|sqrt)\s*$/i.test(visible);
              let definedFunction = false;
              if (!command?.argument && !builtInFunction && functionName) {
                try {
                  const noteRows = adapter.readDocument(field).rows;
                  const definedFunctions = adapter.readFunctionContext(noteRows, globalThis.MathNoteMathEngine);
                  definedFunction = Boolean(definedFunctions[functionName]);
                } catch (_) {}
              }
              if (command?.argument || builtInFunction || definedFunction) {
                const previousSmartFence = field.smartFence;
                field.smartFence = false;
                window.setTimeout(() => { field.smartFence = previousSmartFence; }, 0);
              }
            } catch (_) {}
          }
          // Space finalizes an in-note statistics question. Every other row
          // keeps MathLive's normal space behavior.
          if (event.key === ' ' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
            if (handleStatisticsQuestionSpace()) { event.preventDefault(); event.stopImmediatePropagation(); return; }
          }
          // The menu is visually anchored beside MathLive, but focus stays in
          // the field. Handle Enter here before MathLive turns it into a row.
          if (event.key === 'Enter' && autosolveMenuState && autoSolveSettings.enterBest) {
            const activeAction = autosolveMenuState.actions[autosolveMenuState.activeIndex || 0] || autosolveMenuState.actions[0];
            if (activeAction) {
              event.preventDefault(); event.stopImmediatePropagation();
              selectAutosolveAction(activeAction.id);
              return;
            }
          }
          if (autosolveMenuState && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault(); event.stopImmediatePropagation();
            const current = Number.isInteger(autosolveMenuState.activeIndex) ? autosolveMenuState.activeIndex : 0;
            setAutosolveActiveOption(current + (event.key === 'ArrowDown' ? 1 : -1));
            return;
          }
          if (event.key === 'Escape' && (autosolveMenuState || autosolvePendingRequest)) {
            event.preventDefault(); event.stopImmediatePropagation();
            handleAutosolveEscape();
            return;
          }
          if ((autosolveMenuState || autosolvePendingRequest) && (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Delete' || ((event.metaKey || event.ctrlKey) && ['v','x'].includes(event.key.toLowerCase())))) {
            cancelAutosolveForInput(true);
          }
          if ((autosolveMenuState || autosolvePendingRequest) && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key)) {
            requestAnimationFrame(handleAutosolveCaretChange);
          }
          if(event.key==='Enter'||event.key==='ArrowDown'||event.key==='ArrowUp')scheduleCaretScroll();
          if(event.key==='Enter'){
            if(!normalWritingMode){
              if(exitNestedMathGroup()){
                event.preventDefault();event.stopImmediatePropagation();
                scheduleCaretScroll();
                return;
              }
              event.preventDefault();event.stopImmediatePropagation();
              try{addMathRowBelowCaretRow();}catch(_){}
            } else {
              requestAnimationFrame(()=>{if(field.mode!=='text')field.executeCommand(['switchMode','text']);});
            }
          }
          if(normalWritingMode&&event.key==='Backspace'&&currentRowIsEmpty()){event.preventDefault();event.stopImmediatePropagation();return;}
          if(normalWritingMode&&event.key==='Backspace')requestAnimationFrame(()=>{if(normalWritingMode&&field.mode!=='text')field.executeCommand(['switchMode','text']);});
          if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z'){event.preventDefault();if(event.shiftKey)redoNoteAction();else undoNoteAction();return;}
          if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='y'){event.preventDefault();redoNoteAction();return;}
        },true);

        // Page following is handled at row-navigation points below.
        field.onScrollIntoView=()=>{};
        // Render notifications can be frequent while typing, so only reset
        // the idle refresh timer here; the expensive panel work stays debounced.
        field.addEventListener('render',()=>{scheduleIdeRefresh();if(graphableSelection.size)requestAnimationFrame(applyLineSelectionTint);});
        field.addEventListener('input',scheduleGraphCandidateIndicator);
        field.addEventListener('input',scheduleStatisticsTableRecompute);
        field.addEventListener('pointerup',scheduleGraphCandidateIndicator);
        field.addEventListener('keyup',scheduleGraphCandidateIndicator);
        scheduleGraphCandidateIndicator();
        field.addEventListener('input',()=>{
          if (graphableSelection.size) { graphableSelection.clear(); annotateNoteLineNumbers(); }
          if(!tabHistorySuppressed && (tabCloseUndo.length||tabCloseRedo.length)) resetTabHistory();
          let value = null;
          try{
            value=String(field.value||'');
            const converted=value.replace(/\\sqrt\s*\^\s*\{(\d+)\}/g,'\\sqrt[$1]{}');
            if(converted!==value){const end=converted.lastIndexOf('{}');field.value=converted;field.position=end>=0?end+1:field.lastOffset;value=converted;}
          }catch(_){}
          cancelAutosolveForInput();
          scheduleEditorRhythm();
          scheduleIdeRefresh();
          scheduleDraftSave();
          scheduleDefinitionPromptDetection();
          // Let the editor commit the trigger row before reading both rows.
          scheduleAutosolveTriggerEvaluation();
        });
        field.addEventListener('change',()=>{scheduleIdeRefresh();saveDraft();});
        // Route wheel/trackpad scrolling over the fixed icon rail to the note,
        // without making the rail itself scrollable or changing its clicks.
        const activityRail = document.querySelector('#activity-rail');
        const noteScroller = document.querySelector('#page');
        if (activityRail && noteScroller) {
          activityRail.addEventListener('wheel', event => {
            if (event.ctrlKey) return;
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? noteScroller.clientHeight : 1;
            const deltaX = (event.deltaX || 0) * unit;
            const deltaY = (event.deltaY || 0) * unit;
            if (!deltaX && !deltaY) return;
            event.preventDefault();
            noteScroller.scrollTop += deltaY;
            noteScroller.scrollLeft += deltaX;
          }, { passive: false });
        }
        window.addEventListener('pagehide',()=>{if(draftSaveTimer){window.clearTimeout(draftSaveTimer);draftSaveTimer=0;saveDraft();}});
        field.addEventListener('pointerup',()=>{
          scheduleCaretScroll();
          if (autosolveMenuState || autosolvePendingRequest) handleAutosolveCaretChange();
          else if (autosolveSuppression && caretRowIndex() === autosolveSuppression.triggerIndex) {
            autosolveSuppression = null;
            window.setTimeout(evaluateAutosolveTrigger, 0);
          }
        });
        const autosolveMenu = autosolveMenuElement();
        autosolveMenu?.addEventListener('keydown', event => {
          if (event.key === 'Enter' && autosolveMenuState && autoSolveSettings.enterBest && !event.target.closest?.('.autosolve-choice')) {
            event.preventDefault();event.stopPropagation();
            const activeAction = autosolveMenuState.actions[autosolveMenuState.activeIndex || 0] || autosolveMenuState.actions[0];
            selectAutosolveAction(activeAction?.id);return;
          }
          if (autosolveMenuState && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();event.stopPropagation();
            const current = Number.isInteger(autosolveMenuState.activeIndex) ? autosolveMenuState.activeIndex : 0;
            setAutosolveActiveOption(current + (event.key === 'ArrowDown' ? 1 : -1));
            return;
          }
          if (event.key !== 'Escape' || (!autosolveMenuState && !autosolvePendingRequest && !definitionPrompt)) return;
          event.preventDefault(); event.stopPropagation();
          handleAutosolveEscape();
        });
        window.addEventListener('resize', positionAutosolveMenu);
        window.addEventListener('resize', () => { if (document.body.classList.contains('diagram-tab-active')) positionDiagramWorkspace(); });
        window.addEventListener('resize', renderNoteDefinitions);
        window.addEventListener('scroll', positionAutosolveMenu, true);
        document.addEventListener('pointerdown', event => {
          if (!autosolveMenuState && !definitionPrompt) return;
          const path = event.composedPath?.() || [];
          if (path.includes(autosolveMenu) || path.includes(field) || autosolveMenu.contains(event.target)) return;
          dismissAutosolveMenu('cursor');
        });

        document.querySelector('#undo-note')?.addEventListener('click',()=>{undoNoteAction();});
        document.querySelector('#redo-note')?.addEventListener('click',()=>{redoNoteAction();});
        document.querySelector('#note-tab-add')?.addEventListener('click',addNoteTab);
        // The output dock always starts closed: it is not part of the saved
        // note state, so a refresh or opening a note never restores it open.
        function setConsoleVisible(visible) {
          const panel = document.querySelector('#ide-bottom-panel');
          if (!panel) return;
          panel.hidden = !visible;
          document.body.classList.toggle('console-hidden', !visible);
          document.querySelector('#console-toggle')?.setAttribute('aria-pressed', String(visible));
          syncGraphStatusbarPlacement();
        }
        // Global console toggle on the activity rail: shows or hides the whole
        // bottom output panel (LaTeX / Graph / Auto Solve / Variables / Console).
        {
          const consoleToggle = document.querySelector('#console-toggle');
          const bottomPanel = document.querySelector('#ide-bottom-panel');
          consoleToggle?.addEventListener('click', () => {
            if (!bottomPanel) return;
            const show = bottomPanel.hidden;
            setConsoleVisible(show);
            if (document.body.classList.contains('diagram-tab-active')) requestAnimationFrame(positionDiagramWorkspace);
            if (show) { refreshIdePanels(); updateIdeStatus(); }
          });
          document.querySelector('#ide-bottom-close')?.addEventListener('click', () => setConsoleVisible(false));
        }
        // Graph workspace controls: expression list, zoom, pan.
        const graphExpressionPanel = document.querySelector('#graph-expression-panel');
        const graphExpressionExpand = document.querySelector('#graph-expression-expand');
        const graphWorkspaceElement = document.querySelector('#graph-workspace');
        const setGraphSidebarHidden = hidden => {
          if (!graphExpressionPanel) return;
          // Keep the panel in the grid (zero-width column) so the canvas stays
          // in its own column and keeps the full remaining width.
          graphWorkspaceElement?.classList.toggle('is-sidebar-hidden', hidden);
          if (graphExpressionExpand) graphExpressionExpand.hidden = !hidden;
          graphExpressionPanel.setAttribute('aria-hidden', String(hidden));
          requestAnimationFrame(() => requestAnimationFrame(drawGraphWorkspace));
        };
        document.querySelector('#graph-expression-collapse')?.addEventListener('click',()=>setGraphSidebarHidden(true));
        graphExpressionExpand?.addEventListener('click',()=>setGraphSidebarHidden(false));
        document.querySelector('#graph-expression-add')?.addEventListener('click',()=>{
          const tab=activeGraphTab(); if(!tab)return; const graph=ensureGraphTabState(tab);
          addGraphRow(graph, graph.rows.length-1);
        });
        document.querySelector('#graph-expression-undo')?.addEventListener('click',undoGraphEdit);
        document.querySelector('#graph-expression-redo')?.addEventListener('click',redoGraphEdit);
        document.querySelector('#graph-workspace-zoom-in')?.addEventListener('click',()=>zoomGraphWorkspace(0.8));
        document.querySelector('#graph-workspace-zoom-out')?.addEventListener('click',()=>zoomGraphWorkspace(1.25));
        {
          const canvas=document.querySelector('#graph-workspace-canvas');
          if(canvas){
            canvas.addEventListener('wheel',event=>{
              if(!document.body.classList.contains('graph-tab-active'))return;
              event.preventDefault();
              const rect=canvas.getBoundingClientRect();
              const tab=activeGraphTab();const graph=tab&&ensureGraphTabState(tab);
              if(!graph)return;
              const range=graph.range;
              // The point under the cursor stays fixed, like Desmos: scrolling
              // down zooms into the cursor, scrolling up zooms out and lets the
              // center drift toward the cursor.
              const x=range.xmin+(event.clientX-rect.left)/Math.max(1,rect.width)*(range.xmax-range.xmin);
              const y=range.ymax-(event.clientY-rect.top)/Math.max(1,rect.height)*(range.ymax-range.ymin);
              const unit=event.deltaMode===1?16:event.deltaMode===2?rect.height:1;
              const deltaY=(event.deltaY||0)*unit;
              if(!deltaY)return;
              // Scroll down zooms in, scroll up zooms out.
              const factor=Math.exp(-Math.max(-100,Math.min(100,deltaY))*0.0016);
              zoomGraphWorkspace(factor,{x,y},{draw:false});
            },{passive:false});
            let dragState=null;
            canvas.addEventListener('contextmenu',event=>event.preventDefault());
            canvas.addEventListener('pointerdown',event=>{
              if(event.button!==0&&event.button!==2)return;
              dragState={x:event.clientX,y:event.clientY};
              canvas.setPointerCapture?.(event.pointerId);
              canvas.classList.add('is-panning');
            });
            canvas.addEventListener('pointermove',event=>{
              if(!dragState)return;
              panGraphWorkspace(event.clientX-dragState.x,event.clientY-dragState.y);
              dragState={x:event.clientX,y:event.clientY};
            });
            const endDrag=event=>{if(!dragState)return;dragState=null;canvas.classList.remove('is-panning');try{canvas.releasePointerCapture?.(event.pointerId);}catch(_){}};
            canvas.addEventListener('pointerup',endDrag);
            canvas.addEventListener('pointercancel',endDrag);
            // Intersection dots are clickable: show the exact point with copy.
            const pointPopover = document.querySelector('#graph-point-popover');
            const pointValue = document.querySelector('#graph-point-value');
            const pointCopy = document.querySelector('#graph-point-copy');
            let pointPopoverPoint = null;
            canvas.addEventListener('click', event => {
              if (!pointPopover || !pointValue) return;
              const points = canvas._graphIntersections || [];
              const rect = canvas.getBoundingClientRect();
              const mx = event.clientX - rect.left, my = event.clientY - rect.top;
              const hit = points.find(point => Math.hypot(point.sx - mx, point.sy - my) <= 11);
              if (!hit) { pointPopover.hidden = true; pointPopoverPoint = null; return; }
              pointPopoverPoint = hit;
              const fmt = value => String(Number(value.toPrecision(6)));
              pointValue.textContent = `(${fmt(hit.x)}, ${Math.abs(hit.y) < 1e-9 ? '0' : fmt(hit.y)})`;
              pointPopover.hidden = false;
              pointPopover.style.left = `${Math.max(6, Math.min(rect.width - 150, hit.sx + 12))}px`;
              pointPopover.style.top = `${Math.max(6, hit.sy - 18)}px`;
            });
            pointCopy?.addEventListener('click', async () => {
              if (!pointPopoverPoint || !pointValue) return;
              try {
                await navigator.clipboard.writeText(pointValue.textContent);
                pointCopy.textContent = 'Copied';
                window.setTimeout(() => { pointCopy.textContent = 'Copy'; }, 900);
              } catch (_) {}
            });
            document.addEventListener('keydown', event => {
              if (event.key !== 'Escape' || !pointPopover || pointPopover.hidden) return;
              pointPopover.hidden = true; pointPopoverPoint = null;
            });
            if(typeof ResizeObserver==='function')new ResizeObserver(()=>drawGraphWorkspace()).observe(canvas.parentElement);
          }
        }
        document.querySelectorAll('[data-output-tab]').forEach(button=>button.addEventListener('click',()=>{setOutputTab(button.dataset.outputTab);window.setTimeout(saveDraft,0);}));
        titleInput.addEventListener('input',()=>{saveDraft();});
        document.querySelector('#graph-note').addEventListener('click', () => {closeHome();createGraphTab();});
        document.querySelector('#draw-close').addEventListener('click', () => { drawDialog.close(); drawingDraft = null; });
        document.querySelector('#save-drawing').addEventListener('click', () => saveDrawing());
        const drawingPanelLimits = () => {
          const bounds=drawWorkspace.getBoundingClientRect(),minimum=window.innerWidth<=600?154:window.innerWidth<=850?182:196,maximum=Math.max(minimum,Math.min(420,bounds.width-252));
          return {minimum,maximum};
        };
        const syncDrawingDivider = () => {
          const {minimum,maximum}=drawingPanelLimits(),width=drawWorkspace.children[0].getBoundingClientRect().width||440;
          drawDivider.setAttribute('aria-valuemin',String(minimum));drawDivider.setAttribute('aria-valuemax',String(Math.round(maximum)));drawDivider.setAttribute('aria-valuenow',String(Math.round(width)));
        };
        const resizeDrawingPanel = clientX => {
          const bounds=drawWorkspace.getBoundingClientRect(),{minimum,maximum}=drawingPanelLimits(),width=Math.max(minimum,Math.min(maximum,clientX-bounds.left));
          drawWorkspace.style.setProperty('--draw-sidebar-width',width+'px');drawDivider.setAttribute('aria-valuenow',String(Math.round(width)));
        };
        drawDivider.addEventListener('pointerdown',event=>{event.preventDefault();drawDivider.setPointerCapture(event.pointerId);drawDivider.classList.add('is-resizing');});
        drawDivider.addEventListener('pointermove',event=>{if(drawDivider.hasPointerCapture(event.pointerId))resizeDrawingPanel(event.clientX);});
        const finishDrawingPanelResize=event=>{if(drawDivider.hasPointerCapture(event.pointerId))drawDivider.releasePointerCapture(event.pointerId);drawDivider.classList.remove('is-resizing');};
        drawDivider.addEventListener('pointerup',finishDrawingPanelResize);drawDivider.addEventListener('pointercancel',finishDrawingPanelResize);
        drawDivider.addEventListener('keydown',event=>{
          if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
          event.preventDefault();const current=drawWorkspace.children[0].getBoundingClientRect().width||308,{minimum,maximum}=drawingPanelLimits();
          const width=event.key==='Home'?minimum:event.key==='End'?maximum:Math.max(minimum,Math.min(maximum,current+(event.key==='ArrowRight'?11:-11)));
          drawWorkspace.style.setProperty('--draw-sidebar-width',width+'px');drawDivider.setAttribute('aria-valuenow',String(width));
        });
        let settingsReturnScroll = 0;
        document.querySelector('#settings-note').addEventListener('click',()=>{
          settingsReturnScroll = page.scrollTop;
          settingsHistory = ['general']; settingsHistoryIndex = 0;
          document.querySelector('#settings-status').hidden=true;setSettingsTab('general');applyVisualSettings();settingsDialog.showModal();
        });
        settingsDialog.addEventListener('close',()=>{requestAnimationFrame(()=>{page.scrollTop=settingsReturnScroll;});});
        document.querySelector('#autosolve-enabled').addEventListener('change',event=>setAutoSolveOption('enabled',event.currentTarget.checked));
        document.querySelector('#autosolve-enter-best').addEventListener('change',event=>setAutoSolveOption('enterBest',event.currentTarget.checked));
        document.querySelector('#autosolve-all-answers').addEventListener('change',event=>setAutoSolveOption('allAnswers',event.currentTarget.checked));
        document.querySelector('#autosolve-definitions-mode').addEventListener('change',event=>{
          const mode=event.currentTarget.value;
          setAutoSolveOption('definitionsMode',mode);
          if(mode==='ask'&&currentId){for(const key of seenDefinitionPrompts)if(key.startsWith(`${currentId}:`))seenDefinitionPrompts.delete(key);}
          window.setTimeout(detectDefinitionPrompt,0);
        });
        document.querySelector('#autosolve-output-mode').addEventListener('change',event=>{const mode=event.currentTarget.value;autoSolveSettings=normalizeAutoSolveSettings({...autoSolveSettings,mode,decimals:mode==='decimal',preset:'custom'});saveAutoSolveSettings();renderAutoSolveSettings();});
        document.querySelector('#autosolve-preset').addEventListener('change',event=>setAutoSolvePreset(event.currentTarget.value));
        document.querySelector('#autosolve-expand').addEventListener('change',event=>setAutoSolveOption('expand',event.currentTarget.value));
        document.querySelector('#autosolve-exact-trig').addEventListener('change',event=>setAutoSolveOption('exactTrig',event.currentTarget.checked));
        document.querySelector('#autosolve-decimal-places').addEventListener('change',event=>setAutoSolveOption('decimalPlaces',event.currentTarget.value));
        document.querySelector('#theme-mode').addEventListener('change',event=>{localStorage.setItem(themeKey,event.currentTarget.value);applyVisualSettings();});
        document.querySelector('#primary-color').addEventListener('change',event=>{localStorage.setItem(primaryColorKey,event.currentTarget.value);applyVisualSettings();});
        document.querySelector('#motion-mode')?.addEventListener('change',event=>{try{localStorage.setItem(motionKey,event.currentTarget.value);}catch(_){}applyVisualSettings();});
        window.setMotion=value=>{try{localStorage.setItem(motionKey,value==='subtle'?'subtle':'off');}catch(_){}applyVisualSettings();};
        const catalystSting=document.querySelector('#catalyst-sting');
        const catalystStingVideo=document.querySelector('#catalyst-sting-video');
        const stingReduceMotion=Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
        const closeCatalystSting=()=>{
          if(!catalystSting) return;
          try{ catalystStingVideo?.pause(); }catch(_){}
          try{ if(document.fullscreenElement) document.exitFullscreen?.(); }catch(_){}
          if(catalystSting.open) catalystSting.close();
        };
        document.querySelector('.about-logo')?.addEventListener('dblclick',()=>{
          if(!catalystSting) return;
          if(catalystSting.open){ closeCatalystSting(); return; }
          catalystSting.showModal();
          if(catalystStingVideo){
            try{
              catalystStingVideo.currentTime=0;
              if(stingReduceMotion){
                catalystStingVideo.pause();
                const settle=()=>{ try{ catalystStingVideo.currentTime=Math.max(0,(catalystStingVideo.duration||0)-0.05); }catch(_){} };
                if(catalystStingVideo.readyState>=1) settle(); else catalystStingVideo.addEventListener('loadedmetadata',settle,{once:true});
              }else catalystStingVideo.play?.()?.catch?.(()=>{});
            }catch(_){}
          }
          try{ const request=catalystSting.requestFullscreen?.(); request?.catch?.(()=>{}); }catch(_){}
        });
        catalystSting?.addEventListener('click',closeCatalystSting);
        catalystSting?.addEventListener('close',()=>{try{ catalystStingVideo?.pause(); }catch(_){}});
        document.querySelector('#view-mode').addEventListener('change',event=>{localStorage.setItem(viewModeKey,event.currentTarget.value);applyVisualSettings();});
        document.querySelector('#permanent-delete').addEventListener('change',event=>{localStorage.setItem(permanentDeleteKey,String(event.currentTarget.checked));applyVisualSettings();renderTree();});
        document.querySelector('#no-homepage').addEventListener('change',event=>{
          const enabled=event.currentTarget.checked;localStorage.setItem(noHomepageKey,String(enabled));applyVisualSettings();
          if(enabled&&document.body.classList.contains('home-active')){const last=notes.filter(note=>!noteIsTrashed(note)).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0];if(last)openNote(last);else newNote();}
        });
        document.querySelector('#clear-all-notes').addEventListener('click',()=>{
          if(!window.confirm('Delete every saved note and all trashed notes? Folders will stay.'))return;
          notes=[];writeNotes();widgets=[];currentId=null;titleInput.value='';field.value='\\displaylines{}';renderWidgets();
          try{localStorage.removeItem(currentKey);localStorage.removeItem(currentKey+'-saved-at');localStorage.removeItem(oldDraftKey);}catch(_){}
          removeDurableStorage('notes','current').catch(()=>{});
          removeLegacyStorageBackups('notes','current');
          renderTree();if(localStorage.getItem(noHomepageKey)==='true')newNote();else showHome();
        });
        document.querySelector('#clear-all-data').addEventListener('click',async()=>{
          if(!window.confirm('Clear all Catalyst notes, folders, drawings, and settings from this browser? This cannot be undone.'))return;
          for(const key of Object.keys(localStorage))if(key.startsWith('math-notepad-'))localStorage.removeItem(key);
          await clearDurableStorage().catch(()=>{});
          clearLegacyStorageBackups();
          location.reload();
        });
        document.querySelector('#revert-settings').addEventListener('click',()=>{
          if(!window.confirm('Restore every setting to its default? Your notes and folders will remain.'))return;
          [themeKey,primaryColorKey,viewModeKey,permanentDeleteKey,noHomepageKey,sidebarWidthKey,toolsWidthKey].forEach(key=>localStorage.removeItem(key));
          document.documentElement.style.setProperty('--tools-sidebar-width','300px');
          resizeHandle.setAttribute('aria-valuenow','300');
          localStorage.removeItem(autoSolveSettingsKey);autoSolveSettings=normalizeAutoSolveSettings(null);
          applyVisualSettings();document.querySelector('#settings-status').textContent='Settings restored to defaults.';document.querySelector('#settings-status').hidden=false;
        });
        document.querySelector('#new-folder')?.addEventListener('click', () => openFolderDialog());
        document.querySelector('#utilities-toggle').addEventListener('click',event=>{
          event.stopPropagation();document.body.classList.toggle('utilities-open');syncUtilitiesButton();
        });
        document.querySelector('#settings-open-trash').addEventListener('click',()=>{settingsDialog.close();renderTrashItems();window.setTimeout(()=>trashDialog.showModal(),0);});
        document.querySelector('#close-trash').addEventListener('click',()=>trashDialog.close());
        document.querySelector('#clear-trash').addEventListener('click',()=>{
          const trashedFolderIds=folders.filter(folder=>folder.deletedAt).map(folder=>folder.id);
          if(!trashedFolderIds.length&&!notes.some(note=>note.deletedAt))return;
          if(!window.confirm('Permanently delete everything in Trash?'))return;
          for(const id of trashedFolderIds)permanentlyDeleteFolder(id);
          notes=notes.filter(note=>!note.deletedAt&&!noteIsTrashed(note));
          writeNotes();writeFolders();renderTree();renderTrashItems();
        });
        document.querySelectorAll('[data-utility-tab]').forEach(button=>button.addEventListener('click',()=>setUtilityTab(button.dataset.utilityTab)));
        let resizingTools=false;
        const resizeHandle=document.querySelector('#utilities-resize');
        resizeHandle.setAttribute('aria-valuenow',String(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tools-sidebar-width'))||300));
        resizeHandle.addEventListener('pointerdown',event=>{if(isMobileLayout()||!document.body.classList.contains('utilities-open'))return;resizingTools=true;document.body.classList.add('resizing-tools');resizeHandle.setPointerCapture?.(event.pointerId);event.preventDefault();});
        window.addEventListener('pointermove',event=>{if(!resizingTools)return;const maximum=Math.max(260,Math.min(420,window.innerWidth-620)),width=Math.max(260,Math.min(maximum,window.innerWidth-event.clientX));document.documentElement.style.setProperty('--tools-sidebar-width',width+'px');resizeHandle.setAttribute('aria-valuenow',String(width));});
        const endToolsResize=()=>{if(!resizingTools)return;resizingTools=false;document.body.classList.remove('resizing-tools');try{localStorage.setItem(toolsWidthKey,String(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tools-sidebar-width'))));}catch(_){}};
        window.addEventListener('pointerup',endToolsResize);window.addEventListener('pointercancel',endToolsResize);
        resizeHandle.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const current=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tools-sidebar-width'))||300,width=Math.max(260,Math.min(420,current+(event.key==='ArrowLeft'?16:-16)));document.documentElement.style.setProperty('--tools-sidebar-width',width+'px');resizeHandle.setAttribute('aria-valuenow',String(width));try{localStorage.setItem(toolsWidthKey,String(width));}catch(_){}});
        window.addEventListener('resize', () => {
          if (isMobileLayout()) {document.body.classList.add('sidebar-compact');document.body.classList.remove('sidebar-collapsed','sidebar-open');}
          else {document.body.classList.remove('sidebar-collapsed','sidebar-compact','sidebar-open');}
          syncSidebarButton();if(isMobileLayout())document.body.classList.remove('utilities-open');syncUtilitiesButton();
          updatePageLineOffset();
          clearTimeout(caretResizeTimer);caretResizeTimer=setTimeout(scheduleCaretScroll,120);
        });
        document.querySelector('#rename-note-dialog').addEventListener('close',()=>{renameNoteTarget=null;});
        document.querySelector('#cancel-rename-note').addEventListener('click',()=>{document.querySelector('#rename-note-dialog').close();renameNoteTarget=null;});
        document.querySelector('#rename-note-form').addEventListener('submit',event=>{
          event.preventDefault();const note=notes.find(item=>item.id===renameNoteTarget);const value=document.querySelector('#rename-note-input').value.trim();
          if(!note||!value)return;note.title=value;note.updatedAt=Date.now();if(note.id===currentId)titleInput.value=value;writeNotes();renderTree();saveDraft();document.querySelector('#rename-note-dialog').close();renameNoteTarget=null;
        });
        addDropBehavior(document.querySelector('#folder-root-drop'), null, true);
        addDropBehavior(document.querySelector('#unfiled-heading'), null, true);
        document.querySelector('#workspace').addEventListener('click', () => {closeMobileSidebar();closeMobileUtilities();});
        document.querySelectorAll('[data-settings-tab]').forEach(button=>button.addEventListener('click',()=>setSettingsTab(button.dataset.settingsTab)));
        document.querySelector('#settings-back')?.addEventListener('click',()=>navigateSettingsHistory(-1));
        document.querySelector('#settings-forward')?.addEventListener('click',()=>navigateSettingsHistory(1));
        librarySearch.addEventListener('input',event=>{libraryFilter=event.target.value.trim();folderFilter=libraryFilter;noteFilter=libraryFilter;renderTree();});
        document.querySelector('#auto-draw-sidebar').addEventListener('click',()=>{closeHome();pendingDiagramTab=true;openAutoDrawChooser('new');});
        document.querySelector('#home-search').addEventListener('input',renderHomeDocuments);
        const homeKindFilter=document.querySelector('#home-kind-filter');
        homeKindFilter.dataset.value='all';
        homeKindFilter.querySelectorAll('[data-home-filter]').forEach(button=>button.addEventListener('click',()=>{
          homeKindFilter.dataset.value=button.dataset.homeFilter;
          homeKindFilter.querySelectorAll('[data-home-filter]').forEach(option=>option.setAttribute('aria-pressed',String(option===button)));
          homeKindFilter.open=false;
          renderHomeDocuments();
        }));
        const current = restoredCurrent || readStoredJson(currentKey, null);
        const storedNote = current?.id ? notes.find(note => note.id === current.id) : null;
        const hasSavedContent=item=>{
          if(!item)return false;
          const math=String(item.latex||'').replace(/^\\displaylines\{/,'').replace(/\}$/,'').replace(/\\/g,'').trim();
          return Boolean(String(item.title||'').trim()||math||(item.widgets||[]).length);
        };
        if (storedNote) {
          currentId = storedNote.id;
          titleInput.value = current.title || storedNote.title || '';
          field.value = current.latex || storedNote.latex || '\\displaylines{}';
          noteTabs = Array.isArray(current.tabs) && current.tabs.length ? JSON.parse(JSON.stringify(current.tabs)) : (Array.isArray(storedNote.tabs) && storedNote.tabs.length ? JSON.parse(JSON.stringify(storedNote.tabs)) : [{ id: makeId(), title: 'Main', latex: field.value }]);
          activeTabId = current.activeTabId || storedNote.activeTabId || noteTabs[0].id;
          activeOutputTab = current.activeOutputTab || storedNote.activeOutputTab || 'latex';
          field.value = noteTabs.find(tab => tab.id === activeTabId)?.latex || field.value;
          widgets = Array.isArray(current.widgets) ? current.widgets : (Array.isArray(storedNote.widgets) ? storedNote.widgets : []);
          saveStatus.textContent = 'Saved';
        } else if (current && typeof current.latex === 'string') {
          currentId = current.id || null;
          titleInput.value = current.title || '';
          field.value = current.latex || '\\displaylines{}';
          noteTabs = Array.isArray(current.tabs) && current.tabs.length ? JSON.parse(JSON.stringify(current.tabs)) : [{ id: makeId(), title: 'Main', latex: field.value }];
          activeTabId = current.activeTabId || noteTabs[0].id; activeOutputTab = current.activeOutputTab || 'latex';
          field.value = noteTabs.find(tab => tab.id === activeTabId)?.latex || field.value;
          widgets = Array.isArray(current.widgets) ? current.widgets : [];
          saveStatus.textContent = 'Draft restored';
        } else {
          widgets = [];
          try { field.value = localStorage.getItem(oldDraftKey) || '\\displaylines{}'; }
          catch (_) { field.value = '\\displaylines{}'; }
          noteTabs = [{ id: makeId(), title: 'Main', latex: field.value }]; activeTabId = noteTabs[0].id; activeOutputTab = 'latex';
        }

        loadConsoleEntries(); resetVariableTracking();
        ensureNoteTabs(); setOutputTab(activeOutputTab); applyActiveTab({persist:false});
        restoreFieldLatex(noteTabs.find(tab => tab.id === activeTabId)?.latex || '');
        renderWidgets();
        refreshIdePanels(); updateIdeStatus();
        renderTree();
        updateEditorLineRhythm();
        applyVisualSettings();
        setupDialogCloseButtons();
        document.body.classList.remove('utilities-open');
        if(isMobileLayout()){document.body.classList.add('sidebar-compact');document.body.classList.remove('sidebar-collapsed','sidebar-open');}
        syncSidebarButton();syncUtilitiesButton();
        if(localStorage.getItem(noHomepageKey)==='true'){
          if(!hasSavedContent(current)&&!hasSavedContent(storedNote)){
            const last=notes.filter(note=>!noteIsTrashed(note)&&hasSavedContent(note)).sort((a,b)=>(b.updatedAt||b.createdAt||0)-(a.updatedAt||a.createdAt||0))[0];
            if(last)openNote(last);else if(!hasDraftContent())newNote();
          }
        }else showHome();
        // The output dock always starts closed, regardless of how the note
        // was last saved.
        setConsoleVisible(false);
        // The console dock and status bar are laid out by CSS before the app
        // boots. Only reveal them once the initial screen has been chosen.
        document.body.classList.add('app-ready');
        // No sound assets are vendored, so skip MathLive's typing sounds
        // instead of requesting missing files.
        if(globalThis.MathfieldElement)MathfieldElement.soundsDirectory=null;
        if(!document.body.classList.contains('home-active')){focusEditor();window.setTimeout(detectDefinitionPrompt,0);}
      });
    })();

/* About hero: a tiny bubble simulation (gravity, bounces, soft collisions).
   It only runs while the About pane is visible and motion is allowed. */
(() => {
  const field = document.querySelector('.about-orb-field');
  if (!field || typeof requestAnimationFrame !== 'function') return;
  const elements = [...field.querySelectorAll('.about-orb')];
  if (!elements.length) return;
  const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const GRAVITY = 6;
  const RESTITUTION = 0.7;
  const DRAG = 0.7;
  const bodies = [];
  let width = 0, height = 0, last = 0;

  const measure = () => {
    const rect = field.getBoundingClientRect();
    width = rect.width; height = rect.height;
  };
  const ensureBodies = () => {
    measure();
    if (!width || !height) return false;
    if (bodies.length) return true;
    elements.forEach((element, index) => {
      const rect = element.getBoundingClientRect();
      const radius = Math.max(12, (rect.width || height * 0.4) / 2);
      bodies.push({
        element, radius,
        x: radius * 0.5 + (width - radius) * ((index + 0.5) / elements.length),
        y: radius * 0.5 + (height - radius) * (0.25 + index * 0.18),
        vx: (Math.random() - 0.5) * 80,
        vy: (Math.random() - 0.5) * 40,
        gravity: GRAVITY * (0.75 + index * 0.22),
        flowX: 0.010 + Math.random() * 0.010,
        flowY: 0.009 + Math.random() * 0.010,
        spin: index % 2 ? -1 : 1,
        speed: 0.75 + Math.random() * 0.6,
        phase: Math.random() * Math.PI * 2
      });
    });
    return true;
  };
  const place = () => {
    for (const body of bodies) body.element.style.transform = `translate(${body.x.toFixed(2)}px, ${body.y.toFixed(2)}px)`;
  };
  const step = now => {
    requestAnimationFrame(step);
    const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 0;
    last = now;
    if (!field.offsetParent || !ensureBodies()) return;
    if (motionQuery?.matches) { if (!bodies.placed) { bodies.placed = true; place(); } return; }
    for (const body of bodies) {
      // A slowly turning flow field plus a wide orbit: the bubbles wander
      // across the whole pane instead of settling on one side.
      const flowX = Math.sin(body.y * body.flowX + now / 2600 * body.spin + body.phase)
        + Math.cos(now / 3800 * body.spin + body.phase * 2) * 0.7;
      const flowY = Math.cos(body.x * body.flowY + now / 3100 * body.spin + body.phase)
        + Math.sin(now / 4400 * body.spin + body.phase) * 0.7;
      body.vx += flowX * 55 * body.speed * dt;
      body.vy += flowY * 55 * body.speed * dt;
      body.vx += Math.cos(now / 5200 * body.spin + body.phase) * 16 * dt;
      body.vy += Math.sin(now / 4700 * body.spin + body.phase) * 16 * dt;
      body.vy += body.gravity * dt;
      body.vx -= body.vx * DRAG * dt;
      body.vy -= body.vy * DRAG * dt;
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      const min = -body.radius * 0.5;
      const maxX = width - body.radius * 1.5, maxY = height - body.radius * 1.5;
      if (body.x < min) { body.x = min; body.vx = Math.abs(body.vx) * RESTITUTION + 14; }
      else if (body.x > maxX) { body.x = maxX; body.vx = -Math.abs(body.vx) * RESTITUTION - 14; }
      if (body.y < min) { body.y = min; body.vy = Math.abs(body.vy) * RESTITUTION + 6; }
      else if (body.y > maxY) { body.y = maxY; body.vy = -Math.abs(body.vy) * RESTITUTION - 8; body.vx += (Math.random() - 0.5) * 18; }
      const speed = Math.hypot(body.vx, body.vy);
      if (speed > 170) { body.vx *= 170 / speed; body.vy *= 170 / speed; }
    }
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i], b = bodies[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 1;
        const minimum = (a.radius + b.radius) * 0.55;
        const reach = (a.radius + b.radius) * 1.15;
        const nx = dx / distance, ny = dy / distance;
        // Soft repulsion keeps the bubbles spread out instead of clumping.
        if (distance < reach) {
          const strength = ((reach - distance) / reach) * 24 * dt;
          a.vx -= nx * strength; a.vy -= ny * strength;
          b.vx += nx * strength; b.vy += ny * strength;
        }
        if (distance >= minimum) continue;
        const push = Math.min(2.5, (minimum - distance) / 2);
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (relative < 0) {
          const impulse = -relative * 0.35;
          a.vx -= nx * impulse; a.vy -= ny * impulse;
          b.vx += nx * impulse; b.vy += ny * impulse;
        }
      }
    }
    for (const body of bodies) {
      const breathe = 1 + Math.sin(now / 950 + body.phase) * 0.09;
      const wobble = Math.sin(now / 800 + body.phase) * 7;
      body.element.style.borderRadius = `${50 + wobble}% ${50 - wobble}% ${50 + wobble * 0.7}% ${50 - wobble * 0.7}% / ${50 - wobble * 0.6}% ${50 + wobble * 0.6}% ${50 - wobble * 0.9}% ${50 + wobble * 0.9}%`;
      body.element.style.transform = `translate(${body.x.toFixed(2)}px, ${body.y.toFixed(2)}px) scale(${breathe.toFixed(3)})`;
    }
  };
  requestAnimationFrame(step);
})();

/* Touch-first math input: on devices whose primary pointer is coarse, use
   MathLive's own virtual keyboard instead of the operating-system keyboard.
   Laptops (fine pointer, mouse + keyboard) keep the existing interface. */
(() => {
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches;
  if (!coarsePointer) return;
  const apply = field => {
    if (!field || field.tagName !== 'MATH-FIELD' || field.hasAttribute('read-only')) return;
    field.setAttribute('math-virtual-keyboard-policy', 'auto');
    field.removeAttribute('virtual-keyboard-mode');
  };
  const scan = node => {
    if (!node || node.nodeType !== 1) return;
    if (node.matches?.('math-field')) apply(node);
    node.querySelectorAll?.('math-field').forEach(apply);
  };
  document.querySelectorAll('math-field').forEach(apply);
  // Graph rows, Auto-Draw fields and other math inputs are created on demand.
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) scan(node);
  }).observe(document.documentElement, { childList: true, subtree: true });
  // Bring the focused control into view once the keyboard has settled.
  document.addEventListener('focusin', event => {
    const target = event.target;
    if (!target?.matches?.('math-field, input, textarea, select, [contenteditable="true"]')) return;
    window.setTimeout(() => {
      try { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      catch (_) { try { target.scrollIntoView(); } catch (_) {} }
    }, 260);
  });
})();

/* Track the on-screen keyboard height through the visual viewport so the
   graph input area can move above it instead of being covered. */
(() => {
  const viewport = window.visualViewport;
  const root = document.documentElement;
  let frame = 0;
  const update = () => {
    const inset = viewport ? Math.max(0, Math.round(window.innerHeight - viewport.height)) : 0;
    const open = inset > 80;
    const capped = Math.min(inset, Math.round(window.innerHeight * 0.7));
    root.style.setProperty('--keyboard-inset', open ? `${capped}px` : '0px');
    document.body.classList.toggle('keyboard-open', open);
  };
  const schedule = () => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; update(); }); };
  viewport?.addEventListener('resize', schedule);
  viewport?.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  update();
})();
