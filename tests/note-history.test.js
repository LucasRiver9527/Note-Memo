'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createNoteStore } = require('../note-store');
const { createNoteHistory } = require('../main/storage/note-history');
const { registerHistoryIpc, recordHistory } = require('../main/ipc/history-ipc');
const { registerDataIpc } = require('../main/ipc/data-ipc');
const { referencedMedia } = require('../shared/media-references');

const note = { id: 'a', title: 'Before', type: 'note', content: '**正文**', groupId: 'family', x: 82 };
const config = { scope: 'workspace', enabled: true };
const workspace = (...notes) => ({ settings: {}, groups: [], trash: [], noteHistory: config, notes });

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memo-history-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createNoteStore(() => dir);
  const handlers = {};
  const warnings = [];
  const windows = { detachedWindows: new Map(), reconcileDetachedAfterReplace() {},
    mainWindow: { isDestroyed: () => false, webContents: { send: channel => warnings.push(channel) } } };
  const ipc = { guardedHandle(name, fn, opts) {
    if (name.startsWith('history:')) assert.equal(opts.role, 'main');
    handlers[name] = (...args) => fn({}, ...args);
  }, guardedOn() {} };
  registerHistoryIpc({ ipc, store, windows });
  registerDataIpc({ ipc, store, windows, shortcuts: { registerGlobalShortcuts: () => ({ failures: [] }) },
    tray: { setLanguage() {} }, reminders: { sync() {} } });
  const { 'history:list': list, 'history:configure': configure, 'history:restore': restore, 'data:save': save } = handlers;
  const file = path.join(dir, 'note-history.json');
  return { store, windows, file, configure, list, restore, save, warnings, dir };
}

test('media cleanup checks every draft, including unreadable recovery data', t => {
  const { store, dir } = fixture(t);
  const file = path.join(dir, 'notes-recovery.json');
  fs.writeFileSync(file, 'broken');
  assert.equal(store.hasPendingDraft(), true);
  assert.equal(fs.readFileSync(file, 'utf8'), 'broken');
  fs.writeFileSync(file, JSON.stringify({ version: 1, main: null, notes: {} }));
  assert.equal(store.hasPendingDraft(), false);
  assert.ok(store.captureRecovery('note', note));
  assert.equal(store.hasPendingDraft(), true);
  assert.equal(store.hasPendingDraft('other'), false);
  assert.ok(store.captureRecovery('main', workspace(note)));
  assert.equal(store.hasPendingDraft('other'), true);
});

test('history is opt-in, ignores renderer/import metadata and isolates same IDs after replacement', async t => {
  const { save, list, configure, file } = fixture(t);
  await save(workspace(note));
  await save(workspace({ ...note, content: 'b' }));
  assert.equal(fs.existsSync(file), false);
  await configure(true);
  await save(workspace(note));
  assert.equal((await list('a')).entries[0].value.content, 'b');
  await save(workspace(note), { replace: true });
  assert.equal((await list('a')).enabled, false);
  await configure(true);
  assert.deepEqual((await list('a')).entries, []);
  await configure('clear');
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).entries, []);
});

test('bursts, idle, restart, retention, structure-only edits and gadgets', async t => {
  const { dir } = fixture(t);
  let at = Date.now();
  const create = () => createNoteHistory(() => dir, { now: () => at });
  const history = create();
  const rows = () => history.list(config.scope, 'a');
  const edit = (before, after) => history.record(workspace(before), workspace(after));
  await edit(note, { ...note, x: 111, color: '#fff', updatedAt: 5 });
  await edit({ ...note, gadget: {} }, { ...note, title: 'timer', gadget: {} });
  assert.equal((await rows()).length, 0);
  await edit(note, { ...note, title: 'b' });
  await edit({ ...note, title: 'b' }, { ...note, title: 'c' });
  assert.equal((await rows()).length, 1);
  for (let n = 0; n < 23; n++) {
    at += 31000;
    await edit({ ...note, title: String(n) }, { ...note, title: String(n + 1) });
  }
  assert.equal((await rows()).length, 20);
  assert.equal((await create().list(config.scope, 'a'))[0].value.title, '22');
  at += 30 * 86400000;
  assert.deepEqual(await create().mediaNotes(), []);
});

test('trash keeps images until permanent deletion, even after disabling recording', async t => {
  const { store, save, configure, list } = fixture(t);
  store.writeData(workspace({ ...note, images: [{ id: 'i', src: 'note-img://local/x.png' }] }));
  await save(workspace(note));
  await configure(false);
  await save({ ...workspace(), trash: [{ note }] });
  assert.ok(referencedMedia({ notes: await store.history.mediaNotes() }).images.has('x.png'));
  await save(workspace());
  await save(workspace(note));
  assert.deepEqual((await list('a')).entries, []);
  assert.deepEqual(await store.history.mediaNotes(), []);
});

test('preserves current content before restoring one note and retries after a failed main write', async t => {
  const { store, save, list, restore } = fixture(t);
  const first = { ...note, type: 'todo', items: [{ done: true, text: 'check' }], tables: [{ id: 't' }], files: [{ id: 'f' }] };
  const other = { ...note, id: 'other' };
  store.writeData(workspace(first, other));
  const current = { ...note, groupId: 'new', x: 197, title: 'new', reminder: { at: 9 } };
  await save(workspace(current, other));
  const { entries, revision } = await list('a');
  const request = { id: 'a', versionId: entries[0].id, revision };
  const rename = fs.renameSync;
  const fault = t.mock.method(fs, 'renameSync', (src, dest) => {
    if (dest === store.dataPath()) throw new Error('simulated write failure');
    return rename(src, dest);
  });
  assert.equal((await restore(request)).ok, false);
  assert.deepEqual(store.readData().notes[0], current);
  fault.mock.restore();
  assert.equal((await restore(request)).ok, true);
  const [result, unchanged] = store.readData().notes;
  assert.deepEqual(unchanged, other);
  assert.deepEqual(result.items, first.items);
  assert.deepEqual(result.files, first.files);
  assert.deepEqual(result.tables, first.tables);
  assert.equal(result.x, current.x);
  assert.deepEqual(result.reminder, current.reminder);
  assert.equal(result.groupId, current.groupId);
  assert.equal((await list('a')).entries[0].value.title, 'new');
  assert.equal((await restore(request)).error, 'conflict');
});

test('active desktop window, draft and failed protection prevent overwrite', async t => {
  const { store, save, list, restore, windows } = fixture(t);
  store.writeData(workspace(note));
  await save(workspace({ ...note, title: 'latest' }));
  const { entries, revision } = await list('a');
  const request = { id: 'a', versionId: entries[0].id, revision };
  windows.detachedWindows.set('a', {});
  assert.equal((await restore(request)).error, 'conflict');
  windows.detachedWindows.clear();
  const protect = store.history.protect;
  store.history.protect = () => { throw Error('disk full'); };
  await assert.rejects(restore(request), /disk full/);
  store.history.protect = async (...args) => {
    const value = await protect(...args);
    store.captureRecovery('note', { ...note, title: 'draft' });
    return value;
  };
  assert.equal((await restore(request)).error, 'conflict');
  assert.equal(store.readData().notes[0].title, 'latest');
});

test('unreadable index blocks media cleanup and history, never blocks normal writes', async t => {
  const { store, save, file, warnings } = fixture(t);
  store.writeData(workspace(note));
  fs.writeFileSync(file, 'bad-index');
  await save(workspace({ ...note, title: 'new' }));
  assert.equal(store.readData().notes[0].title, 'new');
  assert.deepEqual(warnings, ['history:warning']);
  await assert.rejects(store.history.mediaNotes());
  assert.equal(fs.readFileSync(file, 'utf8'), 'bad-index');
});

test('evicting the last checkpoint ends its typing burst, even after another note filled the index', async t => {
  const { dir, file } = fixture(t);
  const h = createNoteHistory(() => dir, { maxBytes: 450 });
  const a = { ...note, content: '春'.repeat(50) };
  const b = { ...a, id: 'b' };
  const next = { ...a, content: '夏'.repeat(50) };
  await h.record(workspace(a, b), workspace(next, b));
  await h.record(workspace(next, b), workspace(next, { ...b, title: 'change' }));
  assert.deepEqual(await h.list(config.scope, 'a'), []);
  await h.record(workspace(next), workspace({ ...next, content: '秋' }));
  assert.equal((await h.list(config.scope, 'a'))[0]?.value.content, next.content);
  assert.ok(fs.statSync(file).size <= 450);
});

test('exact UTF-8 capacity survives restart, failed replacement and retry', async t => {
  const { dir, file } = fixture(t);
  const first = { ...note, content: '树🌳', images: [{ src: 'note-img://local/old.png' }] };
  const second = { ...first, content: '海🌊', images: [{ src: 'note-img://local/new.png' }] };
  const write = (history, old) => history.record(workspace(old), workspace(note));
  await write(createNoteHistory(() => dir), first);
  const original = fs.readFileSync(file);
  const create = () => createNoteHistory(() => dir, { maxBytes: original.length });
  const history = create();
  await assert.rejects(createNoteHistory(() => dir, { maxBytes: original.length - 1 })
    .record(workspace(second), workspace(note)), /capacity/);
  const replace = t.mock.method(require('../data-io'), 'atomicReplaceAsync', async () => false);
  await assert.rejects(write(history, second), /write failed/);
  replace.mock.restore();
  assert.deepEqual(fs.readFileSync(file), original);
  assert.equal((await create().mediaNotes())[0].images[0].src, first.images[0].src);
  await write(history, second);
  assert.equal(fs.statSync(file).size, original.length);
  const versions = await create().list(config.scope, note.id);
  assert.equal(versions.length, 1);
  assert.equal(versions[0].value.content, second.content);
  assert.deepEqual(versions[0].value.images, second.images);
});

test('a multibyte character split across history read chunks survives a rewrite', async t => {
  const { dir, file } = fixture(t);
  const row = { id: 'first', scope: config.scope, noteId: note.id, at: Date.now(),
    value: { ...note, content: '🌳', items: [], images: [], tables: [], files: [] } };
  const index = { version: 1, entries: [row] };
  const offset = Buffer.from(JSON.stringify(index)).indexOf('🌳');
  row.value.content = 'x'.repeat(1024 * 1024 - offset - 1) + '🌳';
  fs.writeFileSync(file, JSON.stringify(index));
  const h = createNoteHistory(() => dir);
  await h.record(workspace(note), workspace({ ...note, title: 'new' }));
  const entries = await createNoteHistory(() => dir).list(config.scope, note.id);
  assert.equal(entries[1].value.content, row.value.content);
});

test('invalid UTF-8 inside an image name blocks cleanup and preserves the index', async t => {
  const { store, file } = fixture(t);
  const before = { ...note, images: [{ src: 'note-img://local/photo.png' }] };
  await store.history.record(workspace(before), workspace(note));
  const raw = fs.readFileSync(file);
  const offset = raw.indexOf('photo.png');
  assert.ok(offset > 0);
  raw[offset] = 0xff;
  fs.writeFileSync(file, raw);
  await assert.rejects(store.history.mediaNotes(), { code: 'ERR_ENCODING_INVALID_ENCODED_DATA' });
  assert.deepEqual(fs.readFileSync(file), raw);
});

test('oversized snapshot cannot evict existing versions', async t => {
  const { store, dir, windows, warnings } = fixture(t);
  store.history = createNoteHistory(() => dir, { maxBytes: 500 });
  const large = { ...note, title: '太大'.repeat(500) };
  await recordHistory(store, windows, workspace(note), workspace(large));
  store.history.reset();
  await recordHistory(store, windows, workspace(large), workspace(note));
  assert.equal((await store.history.list(config.scope, 'a'))[0].value.title, note.title);
  assert.deepEqual(warnings, ['history:warning']);
});

test('clearing text inside a burst protects the text and the oldest retained version is recoverable', async t => {
  const { dir } = fixture(t);
  let time = Date.now();
  const history = createNoteHistory(() => dir, { now: () => time });
  const edit = (a, b) => history.record(workspace({ ...note, content: a }), workspace({ ...note, content: b }));
  await edit('first', 'important');
  await edit('important', '');
  const list = () => history.list(config.scope, note.id);
  assert.equal((await list())[0].value.content, 'important');
  for (let i = 0; i < 18; i++) {
    time += 60000;
    await edit(String(i), String(i + 1));
  }
  const target = (await list())[19];
  const previous = await history.protect(config.scope, note, target.id);
  assert.equal(previous.content, 'first');
  const kept = await list();
  assert.equal(kept.length, 20);
  assert.equal(kept[0].value.content, note.content);
  assert.equal(kept[19].id, target.id);
});

test('backup validation and historical usage share the same filename rules', async t => {
  const { dir, store } = fixture(t);
  const { retainedMedia } = require('../main/storage/media-retention.js');
  const backup = store.dataPath() + '.bak';
  const image = name => ({ src: 'note-img://local/' + name });
  const versions = [{ images: [image('walk%20map.png'), image('walk%20map.png?preview=1')] }];
  const data = workspace(note);
  assert.deepEqual(retainedMedia(dir, data, versions).historyOnly, ['walk map.png']);
  fs.writeFileSync(backup, JSON.stringify({ notes: 'invalid' }));
  assert.throws(() => retainedMedia(dir, data, versions), /backup-unreadable/);
  fs.writeFileSync(backup, JSON.stringify(workspace({ ...note, images: [
    image(process.platform === 'win32' ? 'Walk%20Map.PNG' : 'walk%20map.png')
  ] })));
  assert.deepEqual(retainedMedia(dir, data, versions).historyOnly, []);
  assert.throws(() => retainedMedia(dir, data, [{ images: [image('broken%xy')] }]), /Invalid media reference/);
});
