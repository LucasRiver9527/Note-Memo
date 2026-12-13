'use strict';

const { app, nativeImage, shell, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const MediaProtocol = require('../../media-protocol.js');
const { retainedMedia, mediaKey } = require('../storage/media-retention.js');

function clipboardImageToDataUrl() {
  const img = clipboard.readImage();
  if (!img.isEmpty()) return img.toDataURL();

  let filePath = null;
  try {
    const buf = clipboard.readBuffer('CF_HDROP');
    if (buf && buf.length > 16) {
      const pFiles = buf.readUInt32LE(0);
      const fWide = buf.readUInt32LE(16) !== 0;
      const list = buf.slice(pFiles);
      const str = fWide ? list.toString('utf16le') : list.toString('latin1');
      filePath = str.split('\0').find((p) => p && p.length > 1);
    }
  } catch (e) { /* ignore */ }
  if (!filePath) {
    try {
      const buf = clipboard.readBuffer('FileNameW');
      if (buf && buf.length) {
        const str = buf.toString('utf16le');
        filePath = str.split('\0').find((p) => p && p.length > 1);
      }
    } catch (e) { /* ignore */ }
  }
  if (!filePath) {
    try {
      const t = (clipboard.readText() || '').trim().replace(/^"(.*)"$/, '$1');
      if (t && /^file:\/\/\//i.test(t)) {
        try { filePath = decodeURIComponent(t.replace(/^file:\/\/\//i, '')); } catch (e) { filePath = t.replace(/^file:\/\/\//i, ''); }
      } else if (t && /^[a-zA-Z]:[\\/]/.test(t) && fs.existsSync(t)) {
        filePath = t;
      }
    } catch (e) { /* ignore */ }
  }
  if (!filePath) return null;
  const lowerPath = filePath.toLowerCase();
  const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'];
  if (!imageExts.some((e) => lowerPath.endsWith(e))) return null;
  try {
    const mime = lowerPath.endsWith('.jpg') || lowerPath.endsWith('.jpeg') ? 'image/jpeg'
      : lowerPath.endsWith('.gif') ? 'image/gif'
      : lowerPath.endsWith('.webp') ? 'image/webp'
      : lowerPath.endsWith('.bmp') ? 'image/bmp'
      : 'image/png';
    const data = fs.readFileSync(filePath);
    return 'data:' + mime + ';base64,' + data.toString('base64');
  } catch (e) {
    return null;
  }
}

function registerSystemIpc({ guardedHandle, readData, importingImages, hasPendingDraft, isDataLocked, history, queueDataWrite }) {
  guardedHandle('clipboard:read-text', () => clipboard.readText());
  guardedHandle('clipboard:read-image', () => clipboardImageToDataUrl());
  guardedHandle('clipboard:write-text', (e, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });
  guardedHandle('clipboard:write-image', (e, src) => {
    try {
      if (typeof src !== 'string') return false; // 不做任意 String() 强转
      // 复用媒体协议解析：精确 scheme/host、单次解码、拒绝嵌套/编码分隔符/ADS/越界/目录/缺失/symlink 逃逸。
      const resolved = MediaProtocol.resolveMediaFile(src, 'note-img', app.getPath('userData'));
      if (!resolved) return false;
      const img = nativeImage.createFromPath(resolved.file);
      if (!img || img.isEmpty()) return false; // 非图片/空图：不写入，也不谎报成功
      clipboard.writeImage(img);
      return true;
    } catch (err) {
      return false;
    }
  });
  guardedHandle('open-external', async (e, url) => {
    const raw = typeof url === 'string' ? url : '';
    // 拒绝控制字符（不静默剥离，避免把恶意串伪装成合法 URL 再交付系统）。
    if (!raw || /[\u0000-\u001f\u007f]/.test(raw)) return false;
    let parsed;
    try { parsed = new URL(raw); } catch (err) { return false; }
    // 只放行真实的 http/https 且必须带主机名；其它 scheme（file:/javascript:/ms-*: 等）一律拒绝。
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (!parsed.hostname) return false;
    try { await shell.openExternal(parsed.href); return true; }
    catch (err) { return false; }
  });

  guardedHandle('media:cleanup-orphans', () => queueDataWrite(async () => {
    try {
      // 数据不可用时必须拒绝清理：空骨架会让引用集为空，导致 images/backgrounds/fonts/sounds
      // 下所有媒体文件被 unlinkSync 永久删除（不进回收站）。即便日后从 .bak 恢复出便签数据，
      // 图片也已丢失，全部便签集体破图。
      const data = readData();
      if (!data || isDataLocked()) {
        return { ok: false, error: '数据文件不可用，已跳过清理以保护媒体文件' };
      }
      const root = app.getPath('userData');
      let versions;
      try { versions = await history.mediaNotes(); }
      catch { return { ok: false, error: 'history-unreadable' }; }
      const { refs } = retainedMedia(root, data, versions);
      // 读取历史期间仍可能收到同步草稿。最后一次 await 之后再检查，避免删掉仅草稿引用的媒体。
      if (hasPendingDraft()) return { ok: false, error: 'draft-pending' };
      // 先检查全部目录，跳过符号链接和联接点，避免进入应用数据目录之外。
      const candidates = [];
      for (const [dirName, keep] of Object.entries(refs)) {
        const dirPath = path.join(root, dirName);
        const dir = fs.lstatSync(dirPath, { throwIfNoEntry: false });
        if (!dir?.isDirectory()) continue;
        for (const name of fs.readdirSync(dirPath)) {
          if (keep.has(mediaKey(name))) continue;
          if (dirName === 'images' && importingImages.has('note-img://local/' + encodeURIComponent(name))) continue;
          const fp = path.join(dirPath, name);
          const st = fs.lstatSync(fp);
          if (st.isFile()) candidates.push({ fp, size: st.size });
        }
      }
      let freedBytes = 0;
      for (const { fp, size } of candidates) {
        fs.unlinkSync(fp);
        freedBytes += size;
      }
      return { ok: true, freedCount: candidates.length, freedBytes };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }));

  // ---- 开机自启动 ----
  guardedHandle('startup:get', () => {
    try {
      const s = app.getLoginItemSettings();
      return { ok: true, enabled: !!s.openAtLogin };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  });
  guardedHandle('startup:set', (e, enabled) => {
    try {
      app.setLoginItemSettings({ openAtLogin: !!enabled, path: process.execPath });
      return { ok: true, enabled: !!app.getLoginItemSettings().openAtLogin };
    } catch (err) {
      return { ok: false, error: (err && err.message) || String(err) };
    }
  });
}

module.exports = { registerSystemIpc };
