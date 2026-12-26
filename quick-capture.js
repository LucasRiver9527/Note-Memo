const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { BrowserWindow, screen } = require('electron');

function createQuickCapture({ getMainContents }) {
  const page = path.join(__dirname, 'renderer', 'quick-capture.html');
  let win = null;
  let draftId = null;
  let retryPinId = null;
  let saving = false;

  const pending = new Map();
  function callWorkspace(method, payload = null) {
    const webContents = getMainContents();
    if (!webContents) return null;
    const id = randomUUID();
    return new Promise(resolve => {
      const fail = () => finish(null);
      const timer = setTimeout(fail, 15000);
      function finish(result) {
        clearTimeout(timer);
        pending.delete(id);
        webContents.removeListener('destroyed', fail);
        webContents.removeListener('render-process-gone', fail);
        resolve(result);
      }
      pending.set(id, { webContents, finish });
      webContents.once('destroyed', fail);
      webContents.once('render-process-gone', fail);
      try { webContents.send('quick:request', id, method, payload); }
      catch (_) { fail(); }
    });
  }

  function show() {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return;
    }
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const width = Math.min(490, workArea.width);
    const height = Math.min(406, workArea.height);
    win = new BrowserWindow({
      width, height,
      x: Math.round(workArea.x + (workArea.width - width) / 2),
      y: Math.round(workArea.y + (workArea.height - height) / 2),
      show: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      autoHideMenuBar: true,
      title: 'Note-Memo',
      icon: path.join(__dirname, 'assets', 'icon.ico'),
      webPreferences: {
        preload: path.join(__dirname, 'quick-capture-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    const window = win;
    window.setMenu(null);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const preventNavigation = event => event.preventDefault();
    window.webContents.on('will-navigate', preventNavigation);
    window.webContents.on('will-frame-navigate', preventNavigation);
    window.webContents.on('will-redirect', preventNavigation);
    window.on('close', (event) => {
      event.preventDefault();
      if (!saving) window.hide();
    });
    window.once('closed', () => {
      win = null;
      draftId = null;
      retryPinId = null;
    });
    window.once('ready-to-show', () => window.show());
    window.loadFile(page).catch((error) => {
      console.error('[quick-capture] 加载失败：', error);
      if (!window.isDestroyed()) window.destroy();
    });
  }

  function registerIpc(guardedHandle, guardedOn) {
    guardedOn('quick:response', (event, id, result) => {
      const request = pending.get(id);
      if (request && request.webContents === event.sender) request.finish(result);
    }, { role: 'main' });
    guardedOn('quick:show', show, { role: 'main' });
    guardedOn('quick:hide', () => {
      if (!saving) win?.hide();
    }, { role: 'quick' });
    guardedHandle('quick:config', () => callWorkspace('config'), { role: 'quick' });
    guardedHandle('quick:save', async (event, input) => {
      if (saving || !input) return 'failed';
      let payload;
      if (input.retryPin === true) {
        // The capture window cannot choose an arbitrary note or replay its old text.
        if (!retryPinId) return 'missing';
        payload = { id: retryPinId, retryPin: true };
      } else {
        if (typeof input.title !== 'string' || typeof input.content !== 'string') return 'failed';
        const title = input.title.slice(0, 160).trim();
        const content = input.content.slice(0, 50000);
        const mode = ['todo','template','append'].includes(input.mode) ? input.mode : 'note';
        const key = typeof input.key === 'string' ? input.key.slice(0,160) : '';
        if ((mode === 'append' || mode === 'template') && !key) return 'missing';
        if (!content.trim() && mode !== 'template' && (!title || mode !== 'note')) return 'empty';
        const groupId = typeof input.groupId === 'string' ? input.groupId : null;
        const color = typeof input.color === 'string' && /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : null;
        retryPinId = null;
        draftId ||= 'quick-' + randomUUID();
        payload = { id: draftId, title, content, groupId, color, mode, key, pin: input.pin === true && mode !== 'append' };
      }
      saving = true;
      try {
        const result = await callWorkspace('save', payload);
        // Conflict keeps the UI text, but a new selection must not replay a
        // previously failed mutation against a different target.
        if (result === 'conflict') draftId = null;
        if (result === 'saved' || result === 'unpinned') {
          retryPinId = result === 'unpinned' ? payload.id : null;
          draftId = null;
          if (result === 'saved' && input.again !== true) win?.hide();
        }
        return result || 'failed';
      } finally {
        saving = false;
      }
    }, { role: 'quick' });
  }

  return {
    page, show, registerIpc,
    owns: (contents) => !!win && !win.isDestroyed() && win.webContents === contents,
    dispose: () => {
      for (const request of pending.values()) request.finish(null);
      win?.destroy();
    }
  };
}

module.exports = { createQuickCapture };
