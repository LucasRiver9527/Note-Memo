'use strict';

const { Tray, nativeImage, Menu } = require('electron');
const path = require('node:path');

function createTrayController({ windows, showWindow, toggleWindow, desktop, scenes }) {
  let tray;
  let english = false;
  function setLanguage(language) {
    if (english === (language === 'en')) return;
    english = language === 'en';
    refresh();
  }
  function createTray(language) {
    english = language === 'en';
    const icon = nativeImage.createFromPath(path.join(__dirname, '../../assets', 'icon.png'));
    tray = new Tray(icon.resize({ width: 16, height: 16 }));
    tray.setToolTip('Note-Memo');
    tray.on('click', () => toggleWindow());
    refresh();
  }

  function refresh() {
    if (!tray || tray.isDestroyed()) return;
    const layout = scenes.get();
    const menu = Menu.buildFromTemplate([
      {
        label: english ? 'Show / hide workspace' : '显示 / 隐藏工作区',
        click: () => toggleWindow()
      },
      {
        label: english ? 'New note' : '新建便签',
        click: () => {
          showWindow();
          windows.mainWindow.webContents.send('note:create');
        }
      },
      {
        label: desktop.isHidden() ? (english ? 'Show hidden desktop notes' : '显示已隐藏的桌面便签') :
          (english ? 'Temporarily hide desktop notes' : '临时隐藏桌面便签'),
        click: () => desktop.toggle()
      },
      ...(layout.scenes.length ? [{
        label: english ? 'Desktop scenes' : '桌面场景',
        submenu: [{id:'',name:english ? 'All pinned notes' : '全部桌面便签'}, ...layout.scenes].map(s=>({
          label:s.name.replaceAll('&','&&'), type:/** @type {const} */ ('radio'), checked:s.id===layout.active,
          click:()=>scenes.dispatch({type:'select',id:s.id})
        }))
      }] : []),
      { type: 'separator' },
      {
        label: english ? 'Keep on top' : '置顶',
        type: 'checkbox',
        checked: !!windows.mainWindow?.isAlwaysOnTop(),
        click: (item) => {
          windows.mainWindow.setAlwaysOnTop(item.checked);
          windows.mainWindow.webContents.send('window:always-on-top', item.checked);
        }
      },
      { type: 'separator' },
      {
        label: english ? 'Quit' : '退出',
        click: () => windows.requestCloseMainWindow('quit')
      }
    ]);
    tray.setContextMenu(menu);
  }

  function dispose() {
    tray?.destroy();
    tray = null;
  }
  return { start: createTray, setLanguage, refresh, dispose };
}

module.exports = { createTrayController };
