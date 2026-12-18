/* 富文本序列化单一来源：DOM -> [[marker]] 序列化。
   历史教训：改序列化协议（[[img]]/[[align]]/高亮等 marker）必须 readRichContent <-> renderRichContent
   双向同步 + 单测，否则会"改一处崩一处"（[[align:left]] 泄漏成文字、[ 累积、✕ 按钮乱飞均因此）。
   - Node: module.exports
   - 浏览器: 挂 root.RichContent + 顶层全局，app.js / note.js 可直接按名字调用 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.RichContent = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 媒体 id 生成：app 窗口用 'n' 前缀、钉桌便签窗口用 'i' 前缀，避免跨窗口 id 冲突
  function uid(prefix) {
    return (prefix || 'n') + Date.now().toString(36) + Math.random().toString(36).slice(2, prefix === 'i' ? 6 : 7);
  }

  // DOM -> [[marker]]：遍历可编辑内容根节点，把图片/文件/表格/对齐/加粗/高亮/颜色还原为标记文本。
  // 与 logic.js 的 renderRichContent（marker -> HTML）互逆，必须保持一致。
  function isEmptyParagraph(node) {
    // 回车会把当前格式也复制到新段，空段可能是 <b><span><br></span></b>。
    while (node.firstChild && node.firstChild === node.lastChild) {
      node = node.firstChild;
      if (node.nodeName === 'BR') return true;
      if (!/^(B|STRONG|MARK|FONT|SPAN|I|U|EM)$/.test(node.nodeName)) break;
    }
    return false;
  }

  function readRichContent(root) {
    let out = '';
    let afterParagraph = false;
    // 连续输入时逐节点读取，避免给每个行内格式创建 NodeList 和回调。
    for (let node = root.firstChild; node; node = node.nextSibling) {
      // Chromium 的 Enter 和多行粘贴可能产生「文本 + div」或一组兄弟 div。
      // 空段内的唯一 br 是占位符。表格和对齐块已有独立标记，不能给它们额外加换行。
      if (node.nodeType === 3 && !node.length) continue;
      const paragraph = (node.nodeName === 'DIV' || node.nodeName === 'P') &&
        !node.classList.contains('note-table-block') && (!node.style.textAlign || node.style.textAlign === 'start');
      if (afterParagraph || (paragraph && out && node.previousSibling?.nodeName !== 'BR')) out += '\n';
      afterParagraph = paragraph;
      if (paragraph && isEmptyParagraph(node)) continue;
      if (node.nodeType === 3) {
        out += node.textContent;
      } else if (node.nodeType === 1) {
        const tag = node.tagName;
        const classes = node.hasAttribute('class') ? node.classList : null;
        if (classes?.contains('inline-img')) {
          out += '[[img:' + node.getAttribute('data-img-id') + ']]';
        } else if (classes?.contains('file-link')) {
          out += '[[file:' + node.getAttribute('data-file-id') + ']]';
        } else if (classes?.contains('note-table-block')) {
          out += '[[table:' + node.getAttribute('data-table-id') + ']]';
        } else if (tag === 'BR') {
          out += '\n';
        } else if (tag === 'B' || tag === 'STRONG') {
          out += '**' + readRichContent(node) + '**';
        } else if (tag === 'MARK') {
          out += '==' + readRichContent(node) + '==';
        } else if (tag === 'FONT' && node.getAttribute('color')) {
          out += '[[c:' + node.getAttribute('color') + ']]' + readRichContent(node) + '[[/c]]';
        } else if (tag === 'SPAN' && node.style) {
          const bg = node.style.backgroundColor;
          const fw = node.style.fontWeight;
          const color = node.style.color;
          if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
            out += '==' + readRichContent(node) + '==';
          } else if (color && color !== '' && color !== 'inherit') {
            out += '[[c:' + color + ']]' + readRichContent(node) + '[[/c]]';
          } else if (fw === 'bold' || Number(fw) >= 600) {
            out += '**' + readRichContent(node) + '**';
          } else {
            out += readRichContent(node);
          }
        } else if ((tag === 'DIV' || tag === 'P') && node.style && node.style.textAlign && node.style.textAlign !== '' && node.style.textAlign !== 'start') {
          out += '[[align:' + node.style.textAlign + ']]' + readRichContent(node) + '[[/align]]';
        } else {
          out += readRichContent(node);
        }
      }
    }
    if (root && root.style && root.style.textAlign && root.style.textAlign !== '' && root.style.textAlign !== 'start' &&
        /dn-content/.test(root.className || '')) {
      return '[[align:' + root.style.textAlign + ']]' + out + '[[/align]]';
    }
    return out;
  }

  return { uid, readRichContent };
}));
