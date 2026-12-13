let saveAttempt = 0;
/** @type {Promise<boolean> | null} */
let pendingMainWrite = null;
/** @type {number | false | null} */
let pendingEditToken = null;

let saveFailed = false;

async function flushPendingWorkspaceSave() {
  if (saveTimer) return saveNow();
  if (pendingMainWrite) return pendingMainWrite;
  return saveFailed ? saveNow() : true;
}

function showSaveWarning(visible) {
  saveFailed = visible;
  const warning = $('#saveWarning');
  warning.classList.toggle('hidden', !visible || dataReadonly);
  $('button', warning).onclick = () => saveNow();
}

/** @param {AppData} data @param {WorkspaceSaveOptions} opts */
function writeMainData(data, opts) {
  const attempt = ++saveAttempt;
  pendingMainWrite = window.api.saveData(data, opts).then(() => {
    if (attempt === saveAttempt) {
      saveErrorShown = false;
      showSaveWarning(false);
      if (!saveTimer && !opts.replace) window.dispatchEvent(new Event('workspace-saved'));
    }
    return true;
  }, (err) => {
    if (attempt === saveAttempt) {
      reportSaveError(err);
      if (!opts.replace) showSaveWarning(true);
    } else console.error('[save] 早期写入失败：', err);
    return false;
  }).finally(() => {
    if (attempt === saveAttempt) pendingMainWrite = null;
  });
  return pendingMainWrite;
}

// 保存失败提示：不静默丢数据（已尝试 toast 一次，避免每次保存都弹）
// （saveErrorShown 见 core/app-state.js）
function reportSaveError(err) {
  console.error('[save] 数据保存失败：', err);
  if (!saveErrorShown) {
    saveErrorShown = true;
    try { toast(t('toast_save_failed')); } catch (_) {}
  }
}

// 数据损坏只读保护：拦截写入、禁用画布置交互，并常驻警告条引导「导入备份」自救。
// （dataReadonly 见 core/app-state.js）

function syncReadonlyExportControls() {
  ['btnExportFullBackup', 'btnExport', 'btnBackupNow', 'btnCleanupMedia'].forEach(id => {
    const control = document.getElementById(id);
    if (control instanceof HTMLButtonElement) control.disabled = dataReadonly;
  });
}

async function exportRecoveryFiles(event) {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const result = await window.api.exportRecoveryFiles();
    if (result.ok === true) {
      toast(t(result.partial ? 'recovery_export_partial' : 'recovery_export_done') + result.path);
    } else if (!result.canceled) {
      toast(t('toast_export_fail') + result.error);
    }
  } catch (error) {
    toast(t('toast_export_fail') + error.message);
  } finally {
    button.disabled = false;
  }
}

function enterDataReadonly(messageKey = 'toast_data_corrupt_locked') {
  if (dataReadonly) return;
  dataReadonly = true;
  document.body.classList.add('data-readonly');
  syncReadonlyExportControls();
  try {
    const bar = $('#dataAlert');
    if (bar) {
      bar.textContent = t(messageKey);
      const recover = document.createElement('button');
      recover.type = 'button';
      recover.id = 'btnDataRecovery';
      recover.dataset.i18n = 'import';
      recover.textContent = t('import');
      recover.onclick = () => { $('#btnSettings').click(); switchTab('backup'); };
      const exportFiles = document.createElement('button');
      exportFiles.type = 'button';
      exportFiles.id = 'btnExportRecoveryFiles';
      exportFiles.dataset.i18n = 'recovery_export_files';
      exportFiles.textContent = t('recovery_export_files');
      exportFiles.onclick = exportRecoveryFiles;
      bar.append(recover, exportFiles);
      bar.classList.remove('hidden');
    }
  } catch (_) {}
  try { toast(t(messageKey)); } catch (_) {}
}

function exitDataReadonly() {
  if (!dataReadonly) return;
  dataReadonly = false;
  document.body.classList.remove('data-readonly');
  syncReadonlyExportControls();
  try {
    const bar = $('#dataAlert');
    if (bar) bar.classList.add('hidden');
  } catch (_) {}
}

/** @param {WorkspaceSaveOptions & { editedNote?: Note }} [options] */
function save({ editedNote, ...opts } = {}) {
  if (dataReadonly) return; // 损坏只读：不发起写入，避免覆盖唯一坏文件
  if (editedNote) cleanupRefs(editedNote);
  else state.notes.forEach(cleanupRefs);
  const draftToken = (editedNote && pendingEditToken && window.api.captureDraftEdit(pendingEditToken, editedNote))
    || window.api.captureDraft(AppState.workspaceData());
  pendingEditToken = editedNote ? draftToken : null;
  if (!draftToken) reportSaveError(new Error('恢复草稿写入失败'));
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    pendingEditToken = null;
    saveTimer = null;
    if (dataReadonly) return;
    state.notes.forEach(cleanupRefs);
    writeMainData(AppState.workspaceData(), { draftToken, ...(opts || {}) });
  }, 300);
}

/** @param {WorkspaceSaveOptions} [opts] */
function saveNow(opts) {
  if (dataReadonly && !(opts && opts.force)) return Promise.resolve(false);
  clearTimeout(saveTimer);
  pendingEditToken = null;
  saveTimer = null;
  state.notes.forEach(cleanupRefs);
  // 显式导入已有备份不生成编辑恢复草稿，避免导入失败后留下未提交的替换内容。
  const replacing = !!(opts && opts.replace);
  const draftToken = replacing ? undefined : window.api.captureDraft(AppState.workspaceData());
  if (!replacing && !draftToken) reportSaveError(new Error('恢复草稿写入失败'));
  return writeMainData(AppState.workspaceData(), { draftToken, ...(opts || {}) });
}
