// 由主进程调用工作区当前状态。速记窗不持有整份存档，也不改变当前筛选或视图。
function enableQuickCapture() {
  const hiddenCaptures = new Set();
  let retryNote = null;
  function showCaptureNotice() {
    if (!hiddenCaptures.size) return;
    const stillHidden = state.notes.some(note => hiddenCaptures.has(note.id) && isHiddenByWorkspaceSearch(note));
    hiddenCaptures.clear();
    if (stillHidden) toast(t('quick_capture_hidden_by_search'));
  }
  window.api.onWorkspaceShown(showCaptureNotice);

  const workspace = {
    config() {
      const preset = getTheme();
      return {
        language: state.settings.language,
        light: isLightTheme(),
        accent: state.settings.accent || preset.accent,
        defaultColor: defaultNoteColor(),
        colors: NOTE_COLORS.slice(7, 13),
        groups: state.groups.map(({ id, name }) => ({ id, name }))
      };
    },

    async save({ id, title, content, groupId, color, pin, retryPin }) {
      if (dataReadonly) return 'readonly';
      if (retryPin) {
        const note = state.notes.find(item => item.id === id);
        if (!note || note !== retryNote || note.archived) return 'missing';
        if (!note.desktopPin && !(await pinNoteToDesktop(note))) return 'unpinned';
        retryNote = null;
        return 'saved';
      }
      retryNote = null;

      const group = state.groups.find((item) => item.id === groupId);
      const normalizedGroupId = group?.id || null;
      let note = state.notes.find((item) => item.id === id);
      if (!note || note.groupId !== normalizedGroupId) {
        const maxX = Math.round(($('#canvas').clientWidth || LAYOUT.defaultW * 6) / boardZoom());
        const occupied = state.notes.filter((item) => item !== note && !item.archived && !item.desktopPin &&
          (item.groupId || null) === normalizedGroupId);
        const pos = BoardLayout.nextGridPosition(occupied, maxX, {}, LAYOUT.defaultW, LAYOUT.newH);
        if (!note) {
          pushUndo();
          note = makeWorkspaceNote(pos, nextAllPosition(), normalizedGroupId);
          note.id = id;
          state.notes.push(note);
        } else {
          Object.assign(note, pos, { groupId: normalizedGroupId });
        }
      }
      Object.assign(note, { title, content, color: color || defaultNoteColor(), updatedAt: Date.now() });
      ensureOrder();
      const saved = await saveNow();
      renderAll();
      if (!saved) return 'failed';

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
