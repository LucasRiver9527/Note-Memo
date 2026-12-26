/* DOM 基础工具（L1 · 零依赖）：查询、toast。
   沿用项目 UMD 惯例：Node 走 module.exports；浏览器挂 root.DomUtil + 顶层全局。
   —— 只放「不依赖任何状态/翻译」的纯 DOM 工具，保证 L1 层无反向依赖。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root['DomUtil'] = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const $ = (sel, rootEl = document) => rootEl.querySelector(sel);
  const $$ = (sel, rootEl = document) => Array.from(rootEl.querySelectorAll(sel));

  // Keep a warning separate from routine feedback. A background save or a
  // quick capture must not displace the user's currently available Undo.
  const feedback = new Map();
  function clearToast(channel) {
    for (const entry of feedback.values()) {
      if (entry.channel === channel) entry.dismiss();
    }
  }

  /** @param {string} msg @param {FeedbackOptions} [options] */
  function toast(msg, options = {}) {
    const host = $('#toast');
    if (!host) return;
    const { tone = 'info', channel, run, label } = options;
    const alert = tone === 'error' || tone === 'warning';
    const slot = alert ? 'alert' : 'notice';
    if (channel) clearToast(channel);
    const prev = feedback.get(slot);
    if (prev?.item.isConnected && !run &&
        (prev.action || (prev.tone === 'error' && tone === 'warning'))) return;
    prev?.dismiss();

    const item = document.createElement('div');
    item.className = 'feedback-item';
    item.dataset.tone = tone;
    if (tone === 'error') item.setAttribute('role', 'alert');
    const text = document.createElement('span');
    text.textContent = msg;
    const paths = {
      success: 'M4 12l5 5L20 6',
      info: 'M12 11v5m0-9v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
      warning: 'M12 3 1.5 21h21ZM12 10v4m0 3v.2',
      error: 'M12 7v6m0 4v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z'
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('ui-icon');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', paths[tone]);
    svg.append(path);
    item.append(svg, text);
    let timer;
    function dismiss() {
      clearTimeout(timer);
      item.remove();
      feedback.delete(slot);
      if (!host.childElementCount) host.classList.add('hidden');
    }
    const expire = () => {
      clearTimeout(timer);
      timer = setTimeout(dismiss, run ? 5500 : alert ? 4800 : 2200);
    };
    if (run) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => {
        dismiss();
        run();
      };
      const pause = () => clearTimeout(timer);
      const resume = () => {
        if (item.isConnected && !item.matches(':hover,:focus-within')) expire();
      };
      item.onpointerenter = button.onfocus = pause;
      item.onpointerleave = button.onblur = resume;
      item.append(button);
    }
    feedback.set(slot, { item, channel, action: !!run, tone, dismiss });
    if (alert) host.prepend(item);
    else host.append(item);
    host.classList.remove('hidden');
    expire();
  }

  function preferredScrollBehavior() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  }

  return { $, $$, toast, clearToast, preferredScrollBehavior };
}));
