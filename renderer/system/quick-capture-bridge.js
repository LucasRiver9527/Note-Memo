// 由主进程调用工作区当前状态。速记窗不持有整份存档，也不改变当前筛选或视图。
function enableQuickCapture() {
  const hiddenCaptures = new Set();
  let retryNote = null, retryDraft = null;
  function showCaptureNotice() {
    if (!hiddenCaptures.size) return;
    const stillHidden = state.notes.some(note => hiddenCaptures.has(note.id) && isHiddenByWorkspaceSearch(note));
    hiddenCaptures.clear();
    if (stillHidden) toast(t('quick_capture_hidden_by_search'), { tone: 'success' });
  }
  window.api.onWorkspaceShown(showCaptureNotice);

  // The capture window receives short-lived choices, never an arbitrary write-by-ID capability.
  let recent = new Map(), pendingEdit = null;
  const eligible = n => !n.archived && !n.gadget && !n.desktopPin && !isDesktopPinPending(n.id) && !n.contentLocked && n.type !== 'todo';
  function choices() {
    const next = new Map();
    const list = state.notes.filter(eligible).sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,8);
    const options = list.map(n => {
      const existing = [...recent].find(([,s])=>s.note===n && s.content===n.content &&
        s.title===n.title && s.updated===n.updatedAt);
      const key = existing?.[0] || crypto.randomUUID();
      next.set(key,{note:n, content:n.content, title:n.title, updated:n.updatedAt});
      const summary = noteSummary(n,36);
      const name = n.title || summary || t('untitled');
      const group = state.groups.find(g=>g.id===n.groupId)?.name || t('ungrouped');
      return {key,name:[name.slice(0,60),group,formatDate(n.updatedAt || n.createdAt),n.title && summary].filter(Boolean).join(' · ')};
    });
    recent = next;
    return options;
  }

  async function append(id,key,text) {
    const s = recent.get(key);
    if (pendingEdit?.id === id) {
      if (pendingEdit.key !== key || pendingEdit.text !== text || !state.notes.includes(pendingEdit.note) ||
          !eligible(pendingEdit.note) || pendingEdit.note.content !== pendingEdit.value) return 'conflict';
    } else {
      if (!s || !state.notes.includes(s.note) || !eligible(s.note) || s.note.content !== s.content ||
          s.note.title !== s.title || s.note.updatedAt !== s.updated ||
          document.hasFocus() && boardEls.get(s.note.id)?.querySelector('.note-content:focus,.note-title:focus') ||
          state.notes.some(n=>n.id===id)) return 'conflict';
      pushUndo();
      const value = (s.content ? s.content+'\n' : '')+text;
      pendingEdit = {id,key,text,value,note:s.note};
      Object.assign(s.note,{content:value,updatedAt:Date.now()});
    }
    const saved = await saveNow();
    renderAll();
    if (saved) pendingEdit = null;
    return saved ? 'saved' : 'failed';
  }

  const workspace = {
    config() {
      const preset = getTheme();
      return {
        language: state.settings.language,
        recent: choices(),
        templates: NoteReuse.templates().map(({name,id,note})=>({
          id,name,color:note.color,todo:note.type==='todo', title:note.title || '',
          sample:note.type==='todo' ? note.items.slice(0,5).map(i=>i.text).join(' · ').slice(0,100) : noteSummary(note,70)
        })),
        light: isLightTheme(),
        accent: state.settings.accent || preset.accent,
        defaultColor: defaultNoteColor(),
        colors: NOTE_COLORS.slice(7, 13),
        groups: state.groups.map(({ id, name }) => ({ id, name }))
      };
    },

    async save({ id, title, content, groupId, color, pin, retryPin, mode, key }) {
      if (dataReadonly) return 'readonly';
      if (retryPin) {
        const note = state.notes.find(item => item.id === id);
        if (!note || note !== retryNote || note.archived) return 'missing';
        if (!note.desktopPin && !(await pinNoteToDesktop(note))) return 'unpinned';
        retryNote = null;
        return 'saved';
      }
      retryNote = null;

      if (mode==='append') return append(id,key,content);
      if (pendingEdit?.id===id) return 'conflict';
      const template = mode==='template' && NoteReuse.templates().find(entry=>entry.id===key);
      if (mode==='template' && !template) return 'conflict';
      const group = state.groups.find(item=>item.id===groupId);
      if (groupId && !group) return 'conflict';
      const seed = template ? NoteReuse.contentOf(template.note,true) : {};
      const list = mode==='todo' || seed.type==='todo';
      const payload = Object.assign(makeWorkspaceNote({}, {},group?.id || null),seed,{
        id, title:title || seed.title || '', color:color || seed.color || defaultNoteColor(),
        type:list ? 'todo' : 'note'
      });
      if (list) payload.items.push(...TaskText.items(content).map(item=>({...item,id:uid()})));
      else if (content) payload.content = payload.content ? payload.content+'\n'+content : content;
      let note = state.notes.find(item=>item.id===id);
      if (!note) {
        pushUndo();
        note = payload;
        NoteReuse.place(note);
        state.notes.push(note);
      } else {
        if (note!==retryDraft?.note || JSON.stringify(note)!==retryDraft.snapshot) return 'conflict';
        const reposition = note.groupId!==payload.groupId || note.w!==payload.w || note.h!==payload.h;
        for (const prop of ['ink','inkLayout','boardCover','fontSize','opacity']) delete note[prop];
        Object.assign(note,payload,{createdAt:note.createdAt,x:note.x,y:note.y,positionAll:note.positionAll});
        if (reposition) NoteReuse.place(note);
      }
      ensureOrder();
      const result = saveNow();
      retryDraft = {note,snapshot:JSON.stringify(note)};
      const saved = await result;
      renderAll();
      if (!saved) return 'failed';
      retryDraft = null;

      if (pin) {
        try {
          if (await window.api.pinToDesktop(id)) {
            note.desktopPin = true;
            renderAll();
            return 'saved';
          }
        } catch (err) {
          console.error('[quick-capture] 钉桌失败：', err);
        }
        retryNote = note;
        return 'unpinned';
      }
      if (isHiddenByWorkspaceSearch(note)) {
        hiddenCaptures.add(id);
        if (await window.api.isWorkspaceVisible().catch(() => false)) showCaptureNotice();
      }
      return 'saved';
    }
  };
  window.api.onWorkspaceRequest((method, payload) => workspace[method](payload));
}
