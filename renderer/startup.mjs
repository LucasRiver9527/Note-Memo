import { createLinkNavigator } from './board/link-navigator.mjs';
import { createWorkspaceMemory } from './core/workspace-memory.mjs';

let storage;
try { storage = window.localStorage; } catch {}
const memory = createWorkspaceMemory({
  canvas: document.getElementById('canvas'), storage, clampZoom: window.BoardLayout.clampZoom,
});
window.addEventListener('pagehide', memory.flush);
const links = createLinkNavigator({
  canvas: document.getElementById('canvas'), back: document.getElementById('btnLinkBack'),
  getRelations: window.canvasRelationsFor, openManager: window.openCanvasRelations,
  navigate: window.navigateToLinkedNote, t: key => t(key),
});
window.init(memory, links);
