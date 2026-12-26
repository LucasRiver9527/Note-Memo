// A template contains paper and content only. Media keys are local to their note.
// The file URL is shared (immutable); mutable records and geometry never are.
const NoteReuse = (() => {
  function contentOf(source, template = false) {
    const data = {};
    for (const key of ['title','content','color','textColor','opacity','fontFamily','fontSize',
      'images','tables','files','boardCover','ink','inkLayout','gadget','w','h']) {
      if (Object.hasOwn(source,key)) data[key] = structuredClone(source[key]);
    }
    data.type = source.type === 'todo' ? 'todo' : 'note';
    data.items = (source.items || []).map(item => ({
      id:uid(), text:item.text, done:!template && !!item.done,
      ...(!template && item.plannedDay ? {plannedDay:item.plannedDay} : {})
    }));
    if (data.gadget?.kind === 'timer') {
      data.gadget.endAt = 0;
      data.gadget.remaining = data.gadget.minutes * 60000;
    }
    return data;
  }

  function templates() {
    const starters = ['meeting','shopping','project'].map((id,i) => {
      const name = t('reuse_'+id), text = t('reuse_'+id+'_text');
      const note = {title:name,color:['#bfefdf','#ffe9ad','#d5e7ff'][i]};
      if (id === 'shopping') Object.assign(note,{type:'todo',items:TaskText.items(text)});
      else note.content = text;
      return {id,name,note};
    });
    const custom = state.settings.noteTemplates;
    return starters.concat(Array.isArray(custom) ? custom : []);
  }

  function place(note, source) {
    const board = $('#board').getBoundingClientRect(), canvas = $('#canvas');
    const rect = canvas.getBoundingClientRect(), zoom = boardZoom();
    const view = {x:(rect.left-board.left)/zoom,y:(rect.top-board.top)/zoom,
      w:(canvas.clientWidth || LAYOUT.defaultW*4)/zoom,h:canvas.clientHeight/zoom};
    function position(all) {
      const bounds = n => {
        const p = all && n.positionAll || n;
        return {x:p.x,y:p.y,w:n.w||LAYOUT.defaultW,h:n.h||LAYOUT.defaultH};
      };
      const fixed = state.notes.filter(n => n!==note && !n.archived &&
        (all || (n.groupId||null)===note.groupId)).map(bounds);
      if (!source) return BoardLayout.nextGridPosition(fixed,view.w,{},note.w,note.h);
      const from = bounds(source);
      return BoardLayout.linkedPosition({x:from.x+from.w+LAYOUT.gap+note.w/2,
        y:from.y+note.h/2},note,from,fixed,view);
    }
    Object.assign(note,position(false));
    note.positionAll = position(true);
  }

  function insert(seed, source) {
    if (dataReadonly || multiSelect || docPickerReturn || (source && !state.notes.includes(source))) return;
    if (!source) {
      prepareNewNoteVisibility();
      if (state.settings.viewMode !== 'board') setViewMode('board');
    }
    if (source && filter.archive) {
      filter.archive=false;
      filter.group=source.groupId || 'all';
      renderGroupChips();
    }
    if (source && BoardNavigation.anchor) BoardNavigation.exit();
    const group = source ? source.groupId : activeGroupId();
    const note = Object.assign(makeWorkspaceNote({}, {},group||null),contentOf(seed,!source));
    if (source) note.title = (note.title || t('untitled')) + t('reuse_suffix');
    place(note,source);
    pushUndo();
    state.notes.push(note);
    ensureOrder();
    save();
    renderAll('cards');
    const card = boardEls.get(note.id) || Array.from(document.querySelectorAll('.memo-row')).find(e=>e.dataset.id===note.id);
    if (!card) return toast(t('canvas_link_filtered'));
    if (boardEls.has(note.id) && boardZoom()<.8) applyBoardZoomRatio(1);
    // Leave structural undo available until the user starts editing.
    card.tabIndex = -1;
    card.focus({preventScroll:true});
    card.scrollIntoView({block:'nearest',inline:'nearest',behavior:preferredScrollBehavior()});
    highlightLinkedCard(note.id);
  }

  async function store(n) {
    const name = await promptModal(t('reuse_save'),t('reuse_name'),n.title || '');
    if (!name?.trim() || !state.notes.includes(n) || dataReadonly) return;
    const custom = state.settings.noteTemplates;
    state.settings.noteTemplates = [...(Array.isArray(custom)?custom:[]),
      {id:uid(),name:name.trim().slice(0,64),note:contentOf(n,true)}];
    if (await saveNow()) toast(t('reuse_saved'));
  }

  const icon = key => '<svg class="ui-icon" aria-hidden="true"><use href="#ui-'+key+'"/></svg>';
  function bind() {
    const add = $('#btnAdd'), toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'btnTemplates';
    toggle.innerHTML = icon('chevron-down');
    toggle.setAttribute('data-i18n-title','reuse_new');
    toggle.setAttribute('data-i18n-aria-label','reuse_new');
    toggle.title = t('reuse_new');
    toggle.setAttribute('aria-label',toggle.title);
    toggle.setAttribute('aria-expanded','false');
    add.after(toggle);
    const pop = document.createElement('div');
    pop.className = 'reuse-pop';
    pop.id = 'templatePicker';
    pop.popover = 'auto';
    document.body.append(pop);
    pop.addEventListener('toggle',()=>toggle.setAttribute('aria-expanded',String(pop.matches(':popover-open'))));
    function open() {
      if (pop.matches(':popover-open')) return pop.hidePopover();
      if (dataReadonly || multiSelect || docPickerReturn) return;
      pop.replaceChildren();
      function caption(key) {
        const title = document.createElement('strong');
        title.textContent = t(key);
        pop.append(title);
      }
      caption('reuse_starter');
      const entries = templates();
      entries.forEach(({id,name,note},i)=>{
        if (i===3) caption('reuse_mine');
        const row = document.createElement('div'), button = document.createElement('button');
        row.className = 'reuse-row';
        button.type = 'button';
        button.innerHTML = '<i>'+icon(note.type==='todo'?'todo':'doc')+'</i><span></span>';
        const chip = button.firstChild;
        const color = note.color || defaultNoteColor();
        chip.style.backgroundColor = color;
        chip.style.color = autoTextColor(color);
        const photo=note.images?.find(im=>im.id===note.boardCover?.id);
        if (photo && /^note-img:\/\/local\//i.test(photo.src)) {
          const thumb=document.createElement('img');
          thumb.alt='';
          thumb.onerror=()=>thumb.remove();
          thumb.src=photo.src;
          chip.append(thumb);
        }
        button.lastChild.textContent = button.title = name;
        button.onclick = () => {
          pop.hidePopover();
          if (i>=3 && !state.settings.noteTemplates?.some(entry=>entry.note===note)) return toast(t('reuse_bad'));
          insert(note);
        };
        row.append(button);
        if (i>=3) {
          const remove = document.createElement('button');
          remove.type='button';
          remove.innerHTML = icon('trash');
          remove.title = t('reuse_remove');
          remove.setAttribute('aria-label',remove.title+' · '+name);
          remove.onclick = async()=>{
            pop.hidePopover();
            if (!await confirmModal(t('reuse_remove'),t('reuse_delete').replace('{name}',name)) || dataReadonly) return;
            state.settings.noteTemplates = (state.settings.noteTemplates||[]).filter(entry=>entry.id!==id);
            await saveNow();
          };
          row.append(remove);
        }
        pop.append(row);
      });
      if (entries.length===3) {
        const hint=document.createElement('small');
        hint.textContent=t('reuse_hint');pop.append(hint);
      }
      pop.showPopover();
      const anchor=(toggle.offsetWidth?toggle:add).getBoundingClientRect();
      pop.style.left=Math.min(innerWidth-pop.offsetWidth-10,add.getBoundingClientRect().left)+'px';
      pop.style.top=Math.min(innerHeight-pop.offsetHeight-10,anchor.bottom+6)+'px';
      pop.querySelector('button').focus({preventScroll:true});
    }
    toggle.popoverTargetElement=pop;
    toggle.onclick=e=>{e.preventDefault();open()};
    pop.addEventListener('keydown', e=>{
      if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      const buttons=Array.from(pop.querySelectorAll('.reuse-row button:first-child'));
      const index=buttons.indexOf(e.target);
      buttons[(index+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus();
    });
    add.oncontextmenu=e=>{e.preventDefault();open()};
    add.addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();open()}});
    window.addEventListener('resize',()=>pop.hidePopover());
    window.addEventListener('keydown',e=>{
      if (e.defaultPrevented || e.isComposing || e.keyCode===229 || e.repeat || !e.ctrlKey ||
          e.shiftKey || e.altKey || e.metaKey || e.key.toLowerCase()!=='d' ||
          dataReadonly || multiSelect || docPickerReturn || Shortcuts.whichShortcut(e,state.settings) ||
          !['board','memo'].includes(state.settings.viewMode) ||
          document.querySelector('dialog[open], [data-modal-overlay], [id$="Overlay"]:not(.hidden),.ctx-menu')) return;
      const card=e.target.closest('#board .note,#memoList .memo-row') ||
        (e.target===document.body && document.querySelector('#board .note.focused'));
      const n=card && state.notes.find(n=>n.id===card.dataset.id);
      if (!n || card.closest('[inert]') || !card.offsetWidth) return;
      e.preventDefault();
      insert(n,n);
    });
  }
  return {bind,templates,place,contentOf,store,duplicate:n=>insert(n,n)};
})();
