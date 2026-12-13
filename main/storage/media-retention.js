'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseStoredData } = require('../../data-io.js');
const { MEDIA_DIRS, parseMediaName } = require('../../media-protocol.js');
const { visitMediaReferences } = require('../../shared/media-references.js');

// 保留磁盘拼写用于统计，按 Windows 文件名规则比较引用。
const mediaKey = name => process.platform === 'win32' ? name.toLowerCase() : name;

function collect(data, refs) {
  visitMediaReferences(data, url => {
    const scheme = url.split(':', 1)[0].toLowerCase();
    if (!Object.hasOwn(MEDIA_DIRS, scheme)) return;
    const name = parseMediaName(url, scheme);
    if (!name) throw new Error('Invalid media reference');
    refs[MEDIA_DIRS[scheme]].set(mediaKey(name), name);
  });
}

function index() {
  return { images: new Map(), fonts: new Map(), sounds: new Map(), backgrounds: new Map() };
}

// 只读检查自动备份，不能调用会回退、留证或轮换文件的读写入口。
function retainedMedia(dir, data, versions) {
  const refs = index();
  collect(data, refs);
  const backup = path.join(dir, 'notes-data.json.bak');
  try {
    const stat = fs.lstatSync(backup, { throwIfNoEntry: false });
    if (stat) {
      if (!stat.isFile()) throw new Error('Invalid backup file');
      const previous = parseStoredData(fs.readFileSync(backup, 'utf8'));
      if (!previous) throw new Error('Invalid backup data');
      collect(previous, refs);
    }
  } catch (cause) {
    throw new Error('backup-unreadable', { cause });
  }
  const history = index();
  collect({ notes: versions }, history);
  const historyOnly = [];
  for (const dirName of Object.keys(history)) {
    for (const [key, name] of history[dirName]) {
      if (dirName === 'images' && !refs.images.has(key)) historyOnly.push(name);
      refs[dirName].set(key, name);
    }
  }
  return { refs, historyOnly };
}

module.exports = { retainedMedia, mediaKey };
