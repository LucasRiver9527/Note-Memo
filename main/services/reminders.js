'use strict';

const { Notification } = require('electron');
const { valid: repeats } = require('../../shared/recurrence');
const path = require('node:path');

const reminderTextSegments = new Intl.Segmenter();

function reminderPreview(text, limit) {
  const plain = String(text ?? '')
    .replace(/\[\[[^\]\r\n]*\]\]/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = [];
  for (const { segment } of reminderTextSegments.segment(plain)) {
    if (chars.length === limit) return chars.join('') + '…';
    chars.push(segment);
  }
  return chars.join('');
}

function createReminders({ readData, windows, showWindow }) {
  let reminderTimer;
  let ready = false;
  let flashTimer;
  let scheduled;
  const recentlyFired = new Map();
  // A sleep can span multiple distinct deadlines, although only the first owns a timer.
  let armed = new Map();

  function sync(notes = []) {
    let next;
    const pending = new Map();
    const now = Date.now();
    for (const note of notes) {
      const reminder = note.reminder;
      if (!reminder?.enabled || !reminder.time || reminder.fired) {
        recentlyFired.delete(note.id);
        continue;
      }
      if (recentlyFired.get(note.id) === reminder.time) continue;
      const at = new Date(reminder.time).getTime();
      if (!Number.isFinite(at)) continue;
      // Keep one-time reminders that were pending before sleep, not old imported ones.
      if (at <= now && armed.get(note.id) !== at && !(ready && repeats(reminder))) continue;
      pending.set(note.id, at);
      if (!next || at < next.at) next = { note, at };
    }
    armed = pending;
    const unchanged = next && next.at === scheduled?.at && reminderTimer;
    scheduled = next;
    if (unchanged) return;
    clearTimeout(reminderTimer);
    if (!next) return;
    const delay = Math.min(2147483647, Math.max(0, next.at - now));
    reminderTimer = setTimeout(() => {
      reminderTimer = null;
      if (scheduled.at > Date.now()) return sync(readData()?.notes);
      if (!ready) return;
      fireReminder(scheduled.note);
    }, delay);
  }

  function fireReminder(note) {
    recentlyFired.set(note.id, note.reminder.time);
    const { settings, notes } = readData() || {};
    const currentSettings = settings || {};
    const english = currentSettings.language === 'en';
    const title = reminderPreview(note.title, 32) || (english ? 'Note reminder' : '便签提醒');
    let body = reminderPreview(note.content, 64);
    if (note.type === 'todo') {
      const pending = (note.items || []).filter((item) => !item.done)
        .map((item) => reminderPreview(item.text, 28)).filter(Boolean);
      const lines = pending.slice(0, 2);
      if (pending.length > lines.length) {
        const remaining = pending.length - lines.length;
        lines[1] += english ? ` · +${remaining} more` : ` · 另有 ${remaining} 项`;
      }
      body = lines.join('\n');
    }

    if (Notification.isSupported()) {
      const notification = new Notification({
        title,
        body: body || (english ? 'It’s time for your reminder.' : '到时间了！'),
        icon: path.join(__dirname, '../../assets', 'icon.png'),
        silent: false
      });
      notification.on('click', () => {
        showWindow();
        windows.mainWindow?.webContents.send('reminder:open', note.id);
      });
      notification.show();
    }

    if (windows.mainWindow) {
      showWindow();
      windows.mainWindow.flashFrame(true);
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        if (windows.mainWindow && !windows.mainWindow.isDestroyed()) windows.mainWindow.flashFrame(false);
      }, 4000);
      windows.mainWindow.webContents.send('reminder:fired', note.id, note.reminder.time);
      // 播报闹铃声音：把声音设置传给渲染进程播放（preload 监听 reminder:sound）
      windows.mainWindow.webContents.send('reminder:sound', {
        enabled: !!currentSettings.reminderSound,
        path: currentSettings.reminderSoundPath || null,
        volume: currentSettings.reminderVolume ?? 70
      });
    }

    sync(notes);
  }

  function dispose() {
    clearTimeout(reminderTimer);
    clearTimeout(flashTimer);
    recentlyFired.clear();
    armed.clear();
  }
  function resume() {
    if (!ready) return;
    clearTimeout(reminderTimer);
    reminderTimer = null;
    sync(readData()?.notes);
  }
  return { sync, dispose, resume, ready() { ready = true; sync(readData()?.notes); } };
}

module.exports = { createReminders, reminderPreview };
