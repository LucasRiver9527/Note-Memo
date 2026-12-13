'use strict';

const fs = require('fs');
const path = require('path');
const DataIO = require('../../data-io.js');
const { mergeDetachedEdits } = require('../../shared/note-merge.js');

function createRecovery(getUserDataPath) {
  const recoveryPath = () => path.join(getUserDataPath(), 'notes-recovery.json');
  let recoveryState = null;
  let recoveryToken = 0;

  function readRecovery() {
    if (recoveryState) return recoveryState;
    try {
      const parsed = JSON.parse(fs.readFileSync(recoveryPath(), 'utf8'));
      if (parsed.version !== 1 || !parsed.notes || typeof parsed.notes !== 'object' || Array.isArray(parsed.notes)) throw new Error('invalid recovery shape');
      recoveryState = parsed;
      recoveryToken = Math.max(0, Number(parsed.main && parsed.main.token) || 0,
        ...Object.values(parsed.notes).map((item) => Number(item && item.token) || 0));
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.error('[recovery] 草稿读取失败，原文件已保留：', err);
        return null;
      }
      recoveryState = { version: 1, main: null, notes: {} };
    }
    return recoveryState;
  }

  function writeRecovery(next) {
    const file = recoveryPath();
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      if (!next.main && !Object.keys(next.notes).length) fs.rmSync(file, { force: true });
      else {
        fs.writeFileSync(tmp, JSON.stringify(next), 'utf8');
        fs.renameSync(tmp, file);
      }
      recoveryState = next;
      return true;
    } catch (err) {
      console.error('[recovery] 草稿写入失败：', err);
      try { fs.rmSync(tmp, { force: true }); } catch (_) {}
      return false;
    }
  }

  function captureRecovery(kind, value) {
    if (kind === 'main' ? !DataIO.isValidDataShape(value) : !value || typeof value.id !== 'string') return false;
    const current = readRecovery();
    if (!current) return false;
    const token = ++recoveryToken;
    const next = { version: 1, main: current.main, notes: { ...current.notes } };
    if (kind === 'main') next.main = { token, data: value };
    else next.notes[value.id] = { token, note: value };
    return writeRecovery(next) ? token : false;
  }

  function clearRecovery(kind, id, token, savedData) {
    if (!token) return;
    const current = readRecovery();
    if (!current) return;
    const entry = kind === 'main' ? current.main : current.notes[id];
    if (!entry || entry.token !== token) return;
    // 主窗口草稿仍可能包含旧版独立便签；此时保留独立草稿供恢复时覆盖。
    if (kind === 'note' && current.main) return;
    const next = { version: 1, main: current.main, notes: { ...current.notes } };
    if (kind === 'main') {
      next.main = null;
      for (const [noteId, item] of Object.entries(next.notes)) {
        const savedNote = (savedData.notes || []).find((note) => note.id === noteId);
        if (savedNote && item?.note &&
            JSON.stringify(savedNote) === JSON.stringify(mergeDetachedEdits(savedNote, item.note))) {
          delete next.notes[noteId];
        }
      }
    }
    else delete next.notes[id];
    writeRecovery(next);
  }

  function recoveryCandidate(base) {
    const current = readRecovery();
    if (!current) return null;
    const source = current.main && DataIO.isValidDataShape(current.main.data) ? current.main.data : base;
    if (!source || !DataIO.isValidDataShape(source)) return null;
    const entries = Object.values(current.notes).filter((item) => item && item.note && typeof item.note.id === 'string');
    if (!current.main && !entries.length) return null;
    const candidate = JSON.parse(JSON.stringify(source));
    candidate.notes = candidate.notes || [];
    for (const item of entries) {
      const index = candidate.notes.findIndex((n) => n.id === item.note.id);
      if (index >= 0) candidate.notes[index] = mergeDetachedEdits(candidate.notes[index], item.note);
      else if (!(candidate.trash || []).some((entry) => entry.note?.id === item.note.id)) candidate.notes.push(item.note);
    }
    return candidate;
  }

  // 仅连续编辑可沿用前一个完整快照，令牌失效时由工作区重传全量数据。
  function captureDraftEdit(token, note) {
    const main = readRecovery()?.main;
    if (!main || !token || main.token !== token || typeof note?.id !== 'string') return false;
    const data = main.data;
    const index = data?.notes?.findIndex(n => n.id === note.id);
    if (!(index >= 0) || data.notes[index].desktopPin || note.desktopPin) return false;
    const notes = data.notes.slice();
    notes[index] = note;
    return captureRecovery('main', { ...data, notes });
  }

  function hasPendingDraft(id) {
    const drafts = readRecovery();
    return !drafts || !!drafts.main || (id === undefined
      ? Object.keys(drafts.notes).length > 0
      : Object.hasOwn(drafts.notes, id));
  }

  return { hasPendingDraft, captureRecovery, captureDraftEdit, clearRecovery, writeRecovery, recoveryCandidate };
}

module.exports = { createRecovery };
