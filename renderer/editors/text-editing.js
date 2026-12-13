/* Shared text commands for workspace and detached contenteditable editors. */
const TextEditing = (() => {
  'use strict';

  // 个别输入法在组词期间发出的快捷键没有 isComposing 标志。
  const composing = new WeakSet();
  document.addEventListener('compositionstart', e => composing.add(e.target), true);
  document.addEventListener('compositionend', e => composing.delete(e.target), true);
  document.addEventListener('blur', e => composing.delete(e.target), true);
  // 组词期间即使应用跳过了 Ctrl+B，Chromium 仍可能自行给选区加粗。
  document.addEventListener('beforeinput', e => {
    if (e.target instanceof HTMLElement && e.target.isContentEditable &&
        composing.has(e.target) && e.inputType?.startsWith('format')) e.preventDefault();
  }, true);

  /** @param {KeyboardEvent} event */
  function isComposing(event) {
    return event.isComposing || event.keyCode === 229 || composing.has(event.target);
  }

  /** @param {HTMLElement} editor */
  function selectionWithin(editor) {
    const selection = editor.ownerDocument.getSelection();
    if (!selection?.rangeCount) return null;
    const range = selection.getRangeAt(0);
    return editor.contains(range.startContainer) && editor.contains(range.endContainer) ? range.cloneRange() : null;
  }

  function selectAll(editor) {
    if (typeof editor.select === 'function') {
      editor.select();
      return;
    }
    editor.focus();
    editor.ownerDocument.getSelection()?.selectAllChildren(editor);
  }

  /**
   * @param {HTMLElement} editor
   * @param {string} command
   * @param {string | undefined} value
   * @param {{range?: Range, focus: boolean, append?: boolean}} options
   */
  function execute(editor, command, value, { range, focus, append = false }) {
    if (!editor?.isConnected || !editor.isContentEditable) return false;
    const doc = editor.ownerDocument;
    if (range && (!editor.contains(range.startContainer) || !editor.contains(range.endContainer))) return false;
    if (focus) editor.focus();
    if (!editor.contains(doc.activeElement)) return false;

    const selection = doc.getSelection();
    if (!selection) return false;
    if (range) {
      selection.removeAllRanges();
      selection.addRange(range);
    } else if (!selectionWithin(editor)) {
      if (!append) return false;
      selection.selectAllChildren(editor);
      selection.collapseToEnd();
    }
    // Keep these edits on Chromium's native undo stack.
    return doc.execCommand(command, false, value);
  }

  function insertText(editor, text, { range = null, focus = false } = {}) {
    return !!text && execute(editor, 'insertText', text, { range, focus, append: focus });
  }

  // 浏览器可撤销行内背景色。让一次格式命令跨过段落和只读附件，
  // 不替换正文 HTML，也不把表格单元格的高亮算作外层正文的高亮。
  /** @param {HTMLElement} editor @param {Range | null} range */
  function selectedHighlights(editor, range) {
    if (!range || range.collapsed) return [];
    return Array.from(editor.querySelectorAll('span[style], font[style]')).filter(node => {
      if (!(node instanceof HTMLElement)) return false;
      const bg = node.style.backgroundColor;
      return bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)' &&
        node.closest('[contenteditable]') === editor && range.intersectsNode(node);
    });
  }

  function selectionHasHighlight(editor) {
    return selectedHighlights(editor, selectionWithin(editor)).length > 0;
  }

  function format(editor, command, value, range) {
    return execute(editor, command, value, { range, focus: true });
  }

  function toggleHighlight(editor, color) {
    if (!editor?.isConnected || !editor.isContentEditable || composing.has(editor)) return false;
    editor.focus();
    const range = selectionWithin(editor);
    if (!range) return false;
    const marks = selectedHighlights(editor, range);
    if (!marks.length) return format(editor, 'hiliteColor', color);

    // 沿用整段取消的语义。边界取最外层，避免嵌套样式把末尾截掉。
    const last = marks.at(-1);
    range.setStartBefore(marks[0]);
    range.setEndAfter(marks.find(mark => mark.contains(last)));
    return format(editor, 'hiliteColor', 'transparent', range);
  }

  function insertLineBreak(editor) {
    return execute(editor, 'insertLineBreak', undefined, { focus: false });
  }

  function cut(editor, range) {
    if (!range || range.collapsed) return false;
    return execute(editor, 'cut', undefined, { range, focus: true });
  }

  function cutInput(input, start, end, direction) {
    if (!input.isConnected || input.readOnly || input.disabled || start === end) return false;
    input.focus();
    if (input.ownerDocument.activeElement !== input) return false;
    input.setSelectionRange(start, end, direction);
    return input.ownerDocument.execCommand('cut');
  }

  return { isComposing, composingIn: editor => composing.has(editor), selectionWithin, selectAll, insertText, selectionHasHighlight, format, toggleHighlight, insertLineBreak, cut, cutInput };
})();
window.TextEditing = TextEditing;
