'use strict';

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('node:crypto');
const DataIO = require('../../data-io.js');
const { mergeDetachedEdits } = require('../../shared/note-merge.js');

// Keep small workspaces and old drafts on the original single-file path.
const EDIT_THRESHOLD = 100;
const EDIT_FILE = 'notes-recovery-edit.json';

function replaceJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(value), 'utf8');
    fs.renameSync(tmp, file);
  } catch (error) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) {}
    throw error;
  }
}

function createRecovery(getUserDataPath) {
  const recoveryPath = () => path.join(getUserDataPath(), 'notes-recovery.json');
  const editPath = () => path.join(getUserDataPath(), EDIT_FILE);
  let recoveryState = null;
  let recoveryToken = 0;
  let editedId = null;
  let blocked = false;

  // A single replacement note, never a chain of patches. Only a matching
  // snapshot can consume it, even if tokens and note IDs repeat after restart.
  function replayEdit(main) {
    if (!main?.snapshotId) return;
    let edit;
    try {
      edit = JSON.parse(fs.readFileSync(editPath(), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    if (typeof edit?.snapshotId !== 'string') throw new Error('invalid recovery edit');
    if (edit.snapshotId !== main.snapshotId) return;
    if (edit.version !== 1 || !Number.isSafeInteger(edit.token) || edit.token <= main.token ||
        !DataIO.isValidDataShape({ notes: [edit.note] }) ||
        typeof edit.note.id !== 'string' || edit.note.desktopPin ||
        !Number.isSafeInteger(edit.index) || main.data.notes?.[edit.index]?.id !== edit.note.id ||
        main.data.notes[edit.index].desktopPin) throw new Error('invalid recovery edit');
    main.data.notes[edit.index] = edit.note;
    main.token = edit.token;
    editedId = edit.note.id;
  }

  function readRecovery() {
    if (recoveryState) return recoveryState;
    blocked = false;
    try {
      const parsed = JSON.parse(fs.readFileSync(recoveryPath(), 'utf8'));
      if (parsed.version !== 1 || !parsed.notes || typeof parsed.notes !== 'object' || Array.isArray(parsed.notes) ||
          (parsed.main && !DataIO.isValidDataShape(parsed.main.data))) throw new Error('invalid recovery shape');
      replayEdit(parsed.main);
      recoveryToken = Math.max(0, Number(parsed.main && parsed.main.token) || 0,
        ...Object.values(parsed.notes).map((item) => Number(item && item.token) || 0));
      recoveryState = parsed;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        blocked = true;
        console.error('[recovery] 草稿读取失败，原文件已保留：', err);
        return null;
      }
      recoveryState = { version: 1, main: null, notes: {} };
    }
    return recoveryState;
  }

  // Only an explicit workspace replacement can clear a blocked draft. Preserve
  // the pair under one suffix, outside the names read on subsequent startups.
  function retainBlockedFiles() {
    const suffix = '.unreadable-' + randomUUID();
    const files = [recoveryPath(), editPath()].filter(file => {
      const entry = fs.lstatSync(file, { throwIfNoEntry: false });
      if (entry && !entry.isFile()) throw new Error('unexpected recovery file type');
      return !!entry;
    });
    const retained = [];
    try {
      for (const file of files) {
        fs.renameSync(file, file + suffix);
        retained.push(file);
      }
    } catch (error) {
      for (const file of retained) fs.renameSync(file + suffix, file);
      throw error;
    }
  }

  function writeRecovery(next) {
    const file = recoveryPath();
    try {
      // Commit the full snapshot first. A crash before the old edit file is
      // removed can only leave an unrelated generation, never a rollback.
      if (next.main?.data?.notes?.length >= EDIT_THRESHOLD) {
        next = { ...next, main: { ...next.main, snapshotId: randomUUID() } };
      }
      if (!next.main && !Object.keys(next.notes).length) {
        if (blocked) retainBlockedFiles();
        else fs.rmSync(file, { force: true });
      } else replaceJson(file, next);
      recoveryState = next;
      blocked = false;
      if (editedId !== null) {
        editedId = null;
        try { fs.rmSync(editPath(), { force: true }); }
        catch (error) { console.warn('[recovery] 旧编辑副本未清理，已与当前草稿隔离', error); }
      }
      return true;
    } catch (err) {
      console.error('[recovery] 草稿写入失败：', err);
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
    const current = readRecovery();
    const main = current?.main;
    if (!main || !token || main.token !== token || typeof note?.id !== 'string') return false;
    const data = main.data;
    const index = data?.notes?.findIndex(n => n.id === note.id);
    if (!(index >= 0) || data.notes[index].desktopPin || note.desktopPin ||
        !DataIO.isValidDataShape({ notes: [note] })) return false;
    const notes = data.notes.slice();
    notes[index] = note;
    const updated = { ...data, notes };
    if (!main.snapshotId || (editedId !== null && editedId !== note.id)) {
      return captureRecovery('main', updated);
    }
    const nextToken = ++recoveryToken;
    try {
      replaceJson(editPath(), { version: 1, snapshotId: main.snapshotId, token: nextToken, index, note });
    } catch (error) {
      console.warn('[recovery] 单张草稿写入失败，工作区将重试完整快照', error);
      return false;
    }
    editedId = note.id;
    recoveryState = { ...current, main: { ...main, token: nextToken, data: updated } };
    return nextToken;
  }

  function hasPendingDraft(id) {
    const drafts = readRecovery();
    return !drafts || !!drafts.main || (id === undefined
      ? Object.keys(drafts.notes).length > 0
      : Object.hasOwn(drafts.notes, id));
  }

  return { hasPendingDraft, captureRecovery, captureDraftEdit, clearRecovery, writeRecovery, recoveryCandidate,
    isRecoveryBlocked: () => blocked };
}

module.exports = { createRecovery, EDIT_FILE };
