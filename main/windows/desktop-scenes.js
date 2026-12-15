'use strict';

const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const { atomicReplace } = require('../../data-io');

// Scenes describe local window layouts. Membership never changes a note's pin flag.
function createScenes({ file, windows, desktop, changed }) {
  let state = { active:'', scenes:[] };
  let locked = false;
  function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
      if (!Array.isArray(saved.scenes) || !saved.scenes.every(s => s && typeof s.id === 'string' &&
        typeof s.name === 'string' && Array.isArray(s.ids) && s.ids.every(id => typeof id === 'string'))) throw Error('invalid scenes');
      state = { scenes:saved.scenes, active:saved.scenes.some(s=>s.id===saved.active) ? saved.active : '' };
    } catch (err) {
      if (err.code !== 'ENOENT') { locked = true; console.warn('[scenes]',err); }
    }
  }
  function current() { return state.scenes.find(s=>s.id===state.active); }
  function includes(id) { return !current() || current().ids.includes(id); }
  function dispatch(action) {
    if (!action || action.type === 'get') return state;
    if (locked || typeof action !== 'object') return null;
    const next = structuredClone(state);
    const scene = next.scenes.find(s=>s.id===action.id);
    if (action.type === 'select') {
      if (!scene && action.id !== '') return null;
      next.active = action.id;
    } else if (action.type === 'delete' && scene) {
      next.scenes.splice(next.scenes.indexOf(scene),1);
      if (action.id === next.active) next.active = '';
    } else if (action.type === 'save') {
      const name = typeof action.name === 'string' && action.name.trim();
      if (!name || name.length > 36 || !Array.isArray(action.ids) || (action.id && !scene)) return null;
      if (next.scenes.some(s=>s!==scene && s.name===name)) return null;
      const ids = [...new Set(action.ids.filter(id=>typeof id==='string' && windows.detachedWindows.has(id)))];
      if (scene) Object.assign(scene,{ name, ids });
      else {
        next.active = randomUUID();
        next.scenes.push({id:next.active, name, ids});
      }
    } else return null;
    if (!atomicReplace(file(),JSON.stringify(next))) return null;
    windows.switchScene(next.active, next.scenes.find(s=>s.id===next.active)?.ids, desktop);
    state = next;
    changed(state);
    return state;
  }
  function pin(id) {
    const scene = current();
    if (scene && !scene.ids.includes(id)) {
      return dispatch({type:'save',id:scene.id,name:scene.name,ids:[...scene.ids,id]});
    }
    return state;
  }
  return { load, dispatch, pin, includes, get:()=>state };
}
module.exports = {createScenes};
