(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MediaReferences = factory();
})(globalThis, function () {
  'use strict';

  // 访问便签、回收站和设置中的本地媒体引用。返回字符串时更新引用。
  function visitMediaReferences(data, visitor) {
    const visit = (object, key) => {
      if (!object || typeof object[key] !== 'string') return;
      const next = visitor(object[key]);
      if (typeof next === 'string') object[key] = next;
    };
    const visitNote = (note) => {
      if (!Array.isArray(note?.images)) return;
      note.images.forEach((image) => visit(image, 'src'));
    };
    (data.notes || []).forEach(visitNote);
    (data.trash || []).forEach((entry) => visitNote(entry?.note));
    const settings = data.settings || {};
    if (Array.isArray(settings.noteTemplates)) {
      for (const template of settings.noteTemplates) visitNote(template?.note);
    }
    visit(settings, 'backgroundImage');
    if (Array.isArray(settings.customFonts)) settings.customFonts.forEach((font) => visit(font, 'url'));
    visit(settings, 'reminderSoundPath');
  }

  // 收集被引用（仍在使用）的媒体文件名，含回收站。
  function referencedMedia(data) {
    const byDir = { images: new Set(), backgrounds: new Set(), fonts: new Set(), sounds: new Set() };
    visitMediaReferences(data, (url) => {
      const m = /^note-(img|bg|font|sound):\/\/local\/(.+)$/i.exec(url);
      if (!m) return;
      const kind = { img: 'images', bg: 'backgrounds', font: 'fonts', sound: 'sounds' }[m[1].toLowerCase()];
      try { byDir[kind].add(decodeURIComponent(m[2])); } catch (err) { /* 无法解码的引用没有对应本地文件 */ }
    });
    return byDir;
  }

  return { visitMediaReferences, referencedMedia };
});
