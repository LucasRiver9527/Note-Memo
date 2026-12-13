'use strict';

const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const DataIO = require('../../data-io.js');
const { retainedMedia } = require('./media-retention.js');

const MAX_BYTES = 50 * 1024 * 1024;
const PREFIX = Buffer.from('{"version":1,"entries":[');
const SUFFIX = Buffer.from(']}');
const COMMA = Buffer.from(',');
const AGE = 30 * 86400000;
const arrays = ['items', 'images', 'files', 'tables'];

function snapshot(note) {
  const value = { title: note.title ?? '', type: note.type || 'note', content: note.content ?? '' };
  for (const key of arrays) value[key] = note[key] ?? [];
  if (typeof value.title !== 'string' || typeof value.content !== 'string' ||
      !['note', 'todo'].includes(value.type) || arrays.some(k => !Array.isArray(value[k]) ||
        value[k].some(item => !item || typeof item !== 'object' || Array.isArray(item)))) {
    throw new Error('Invalid history content');
  }
  return value;
}

function revision(scope, note) {
  return createHash('sha256').update(JSON.stringify([scope, note.id, snapshot(note)])).digest('hex');
}

function changed(a, b) {
  if ((a.title ?? '') !== (b.title ?? '') || (a.type || 'note') !== (b.type || 'note') ||
      (a.content ?? '') !== (b.content ?? '')) return true;
  return arrays.some(k => (a[k]?.length || b[k]?.length) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

// Destructive edits deserve a separate checkpoint even inside a typing burst.
function boundary(a, b) {
  return a.type !== b.type || a.desktopPin !== b.desktopPin ||
    (a.content && !b.content) || (a.title && !b.title) ||
    arrays.some(k => (a[k]?.length || 0) !== (b[k]?.length || 0)) ||
    a.items?.some((item, i) => item.done !== b.items[i].done);
}

function byId(data) {
  return new Map([...(data.notes || []), ...(data.trash || []).map(t => t?.note)]
    .filter(n => n?.id).map(n => [n.id, n]));
}

// All callers run inside the workspace write queue. Never trust an imported scope.
function createNoteHistory(getDir, { now = Date.now, maxBytes = MAX_BYTES } = {}) {
  const file = () => path.join(getDir(), 'note-history.json');
  const bursts = new Map();

  async function read() {
    // Reject invalid UTF-8 rather than silently changing file references during cleanup.
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const parts = [];
    try {
      for await (const chunk of createReadStream(file(), { highWaterMark: 1024 * 1024 })) {
        parts.push(decoder.decode(chunk, { stream: true }));
      }
      parts.push(decoder.decode());
    } catch (err) { if (err.code === 'ENOENT') return []; throw err; }
    const index = JSON.parse(parts.join(''));
    if (index?.version !== 1 || !Array.isArray(index.entries)) throw new Error('Invalid history');
    for (const row of index.entries) {
      if (!row || !Number.isFinite(row.at) || ![row.id, row.noteId, row.scope].every(v => typeof v === 'string' && v) ||
          arrays.some(k => !Array.isArray(row.value?.[k]))) throw new Error('Invalid history entry');
      row.value = snapshot(row.value);
    }
    return index.entries;
  }

  async function write(rows, required = []) {
    const counts = new Map();
    const entries = [];
    const chunks = [PREFIX];
    let bytes = PREFIX.length + SUFFIX.length;
    let checkpoint = bytes;
    const cutoff = now() - AGE;
    for (const row of rows) {
      const key = row.scope + ':' + row.noteId;
      const count = counts.get(key) || 0;
      if (row.at <= cutoff || count >= 20) continue;
      const encoded = Buffer.from(JSON.stringify(row));
      const size = encoded.length + (entries.length ? 1 : 0);
      if (size + bytes > maxBytes) break;
      if (entries.length) chunks.push(COMMA);
      chunks.push(encoded);
      bytes += size;
      // Keep large indexes from monopolizing the main process during serialization.
      if (bytes - checkpoint >= 1024 * 1024) {
        checkpoint = bytes;
        await new Promise(resolve => setImmediate(resolve));
      }
      counts.set(key, count + 1);
      entries.push(row);
    }
    if (required.some(row => !entries.includes(row))) throw new Error('History capacity exceeded');
    chunks.push(SUFFIX);
    if (!await DataIO.atomicReplaceAsync(file(), Buffer.concat(chunks, bytes))) {
      throw new Error('History write failed');
    }
    // A burst may only coalesce while its checkpoint still exists on disk.
    const retained = new Set(entries.map(row => row.id));
    for (const [id, burst] of bursts) {
      if (burst.version && !retained.has(burst.version)) bursts.delete(id);
    }
    return entries;
  }

  async function active() {
    const entries = await read();
    const live = entries.filter(row => row.at > now() - AGE);
    return live.length === entries.length ? entries : write(live);
  }

  function entry(scope, noteId, value) {
    return { id: randomUUID(), scope, noteId, at: now(), value };
  }

  async function record(before, after) {
    const config = after.noteHistory;
    if (!config?.scope) return;
    const previous = byId(before);
    const current = byId(after);
    const removed = new Set();
    const additions = [];
    const time = now();
    for (const [id, old] of previous) {
      const next = current.get(id);
      if (!next) { removed.add(id); bursts.delete(id); continue; }
      if (!config.enabled || old.gadget || next.gadget) continue;
      if (old.desktopPin !== next.desktopPin) bursts.delete(id);
      if (!changed(old, next)) continue;
      const value = snapshot(old);
      if (!value.title && !value.content && !arrays.some(k => value[k].length)) {
        bursts.set(id, { start: time, last: time });
        continue;
      }
      const burst = bursts.get(id);
      if (burst && time - burst.last < 30000 && time - burst.start < 300000 &&
          !boundary(old, next)) {
        burst.last = time;
        continue;
      }
      additions.push(entry(config.scope, id, value));
    }
    if (!additions.length && !removed.size) return;
    const rows = await read();
    const kept = rows.filter(r => r.scope !== config.scope || !removed.has(r.noteId));
    if (additions.length || kept.length !== rows.length) await write([...additions, ...kept], additions);
    for (const row of additions) bursts.set(row.noteId, { start: time, last: time, version: row.id });
  }

  async function list(scope, id) {
    const rows = await active();
    return rows.filter(r => r.scope === scope && r.noteId === id);
  }

  async function protect(scope, note, versionId) {
    const rows = await active();
    const target = rows.find(r => r.scope === scope && r.noteId === note.id && r.id === versionId);
    if (!target) return null;
    const current = entry(scope, note.id, snapshot(note));
    // Keep the source available for retry even when restoring the twentieth entry.
    const others = rows.filter(r => r.scope !== scope || r.noteId !== note.id || r === target || changed(r.value, current.value));
    const matching = others.filter(r => r.scope === scope && r.noteId === note.id);
    if (matching.length >= 20) {
      const discard = matching.at(-1) === target ? matching.at(-2) : matching.at(-1);
      others.splice(others.indexOf(discard), 1);
    }
    await write([current, ...others], [current, target]);
    bursts.delete(note.id);
    return target.value;
  }

  async function exclusiveImages(data) {
    const { historyOnly } = retainedMedia(getDir(), data, (await active()).map(row => row.value));
    let count = 0, bytes = 0;
    for (const name of historyOnly) {
      try {
        const stat = await fs.lstat(path.join(getDir(), 'images', name));
        if (stat.isFile()) { count++; bytes += stat.size; }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return { count, bytes };
  }

  return { record, list, protect, exclusiveImages, prune: active, reset: () => bursts.clear(),
    clear: async () => { await write([]); bursts.clear(); },
    mediaNotes: async () => (await active()).map(row => row.value) };
}

module.exports = { createNoteHistory, revision };
