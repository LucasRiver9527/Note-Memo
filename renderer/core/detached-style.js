function noteOpacityValue() {
  return (note && note.opacity != null) ? note.opacity : 100;
}

function applyOpacity() {
  const v = noteOpacityValue();
  // 同时作用于内容层与 OS 窗口透明度：部分平台窗口不是逐像素透明，
  // 仅靠 #note 元素透明度只会透出窗口自身背影；setOpacity 才能透出桌面。
  const wrap = $('#note');
  if (wrap) wrap.style.opacity = v / 100;
  window.api.setSelfOpacity(v / 100);
}

function applyNoteStyle() {
  const wrap = $('#note');
  const tc = note.textColor || settings.noteTextColor || (isDark(note.color) ? '#ffffff' : '#2d2f38');
  wrap.style.color = tc;
  wrap.style.setProperty('--note-color', note.color);
  if (settings.desktopMica) {
    wrap.style.background = hexToRgba(note.color, 0.35);
    document.body.classList.add('glass');
  } else {
    wrap.style.background = note.color;
    document.body.classList.remove('glass');
  }
}
