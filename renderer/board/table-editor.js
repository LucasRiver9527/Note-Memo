/* 表格数据操作、选区和单元格交互。纯数据变换由 table-logic.js 提供。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const fns = factory();
    root.tableEditorView = fns;
    Object.keys(fns).forEach((k) => { root[k] = fns[k]; });
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

function getTableById(n, id) {
  return (n.tables || []).find((x) => x.id === id);
}

function insertTableAtCursor(n, rows, cols) {
  if (n.contentLocked) return;
  const tbl = newTable(rows, cols, uid());
  n.tables = n.tables || [];
  n.tables.push(tbl);
  insertTextAtCaret(n, '\n[[table:' + tbl.id + ']]\n');
  cleanupRefs(n);
  n.updatedAt = Date.now();
  save();
  renderAll();
}

function removeTableFromNote(n, id) {
  n.tables = (n.tables || []).filter((x) => x.id !== id);
  n.content = (n.content || '').replace(new RegExp('\\[\\[table:' + id + '\\]\\]', 'g'), '');
  n.updatedAt = Date.now();
  save();
}

function refreshTableBlock(block, n) {
  const tbl = getTableById(n, block.dataset.tableId);
  if (!tbl) { block.remove(); return; }
  const tmp = document.createElement('div');
  tmp.innerHTML = tableBlockHtml(tbl);
  block.innerHTML = tmp.firstChild.innerHTML;
  n.updatedAt = Date.now();
  save();
  tableToolbarView.refreshToolbarEligibility(); // 结构变更后刷新按钮可用性
}

function deselectTable() {
  if (activeTableEl) activeTableEl.classList.remove('tbl-selected');
  activeTableEl = null;
  activeTableNote = null;
  activeTableSelCell = null;
  activeTableSelBox = null;
  tableToolbarView.hideTableToolbar();
}

function setActiveTable(block, n, cell) {
  if (activeTableEl && activeTableEl !== block) activeTableEl.classList.remove('tbl-selected');
  activeTableEl = block;
  activeTableNote = n;
  activeTableSelCell = cell;
  activeTableSelBox = null;
  block.classList.add('tbl-selected');
  $$('td', block).forEach((td) => td.classList.remove('cell-selected'));
  if (cell) {
    const td = $(`td[data-r="${cell.r}"][data-c="${cell.c}"]`, block);
    if (td) td.classList.add('cell-selected');
  }
  tableToolbarView.showTableToolbar(block);
}
function wireTables(el, n) {
  $$('.note-table-block', el).forEach((block) => {
    bindColumnResize(block, () => getTableById(n, block.dataset.tableId), () => refreshTableBlock(block, n));
    bindTableSelection(block, (cell) => setActiveTable(block, n, cell), (box) => {
      setActiveTable(block, n, null);
      activeTableSelBox = box;
      tableToolbarView.refreshToolbarEligibility();
    });
    block.addEventListener('dblclick', (e) => {
      const td = e.target.closest('td');
      if (!td) return;
      const r = Number(td.dataset.r), c = Number(td.dataset.c);
      const tbl = getTableById(n, block.dataset.tableId);
      if (!tbl) return;
      const diag = (tbl.diagonals || []).find((d) => d.r === r && d.c === c);
      if (diag) tableDialogsView.openDiagonalEditor(n, tbl, r, c, block);
      else editCell(block, td, n, tbl, r, c);
    });

    block.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (block.querySelector('.cell-editing')) return;
        e.preventDefault();
        e.stopPropagation();
        removeTableFromNote(n, block.dataset.tableId);
        deselectTable();
        renderAll();
      }
    });
    block.addEventListener('contextmenu', (e) => tableToolbarView.showTableContextMenu(e, n, block));
  });
}

function editCell(block, td, n, tbl, r, c) {
  editTableCell(block, td, {
    commit(cell) {
      tbl.cells[r][c] = readRichContent(cell);
      refreshTableBlock(block, n);
    },
    cancel() {
      const tmp = document.createElement('div');
      tmp.innerHTML = tableBlockHtml(tbl);
      block.innerHTML = tmp.firstElementChild.innerHTML;
    },
    move(target, row, col) {
      setActiveTable(block, n, { r: row, c: col });
      editCell(block, target, n, tbl, row, col);
    },
    finish() {
      setActiveTable(block, n, null);
      block.focus();
    },
    shortcut: e => whichShortcut(e, state.settings, 'editor'),
    lineBreak: TextEditing.insertLineBreak,
    bold: toggleBold,
    highlight: toggleHighlight,
  });
}

  return { getTableById, insertTableAtCursor, removeTableFromNote, refreshTableBlock, deselectTable, setActiveTable, wireTables, editCell };
}));
