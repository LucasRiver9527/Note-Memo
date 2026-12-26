let saveAttempt = 0;
/** @type {Promise<boolean> | null} */
let pendingMainWrite = null;
/** @type {number | false | null} */
let pendingEditToken = null;

let saveFailed = false;
const showWriteStatus = createWriteStatus(key => t(key));
let reportingEdit = false;
function markEditPending() {
  reportingEdit = true;
  showWriteStatus('saving_edit');
}

async function flushPendingWorkspaceSave() {
  if (saveTimer) return saveNow();
  if (pendingMainWrite) return pendingMainWrite;
  return saveFailed ? saveNow() : true;
}

function showSaveWarning(visible) {
  saveFailed = visible;
  const warning = $('#saveWarning');
  const host = $('#toast');
  if (!visible || dataReadonly) {
    clearToast('save');
    if (host.contains(warning)) {
      warning.classList.add('hidden');
      host.before(warning);
      if (!host.childElementCount) host.classList.add('hidden');
    }
    return;
  }
  if (host.contains(warning)) return;
  // Keep the reason and existing retry control in one persistent row. It
  // survives both transient timers and unrelated notifications.
  clearToast('save');
  const label = $('span', warning);
  label.dataset.i18n = 'toast_save_failed';
  label.textContent = t('toast_save_failed');
  warning.classList.add('feedback-item');
  warning.dataset.tone = 'error';
  warning.classList.remove('hidden');
  host.prepend(warning);
  host.classList.remove('hidden');
  const retry = /** @type {HTMLButtonElement} */ ($('button', warning));
  retry.onclick = async () => {
    retry.disabled = true;
    try { await saveNow(); }
    finally { retry.disabled = false; }
  };
}

/** @param {AppData} data @param {WorkspaceSaveOptions} opts */
function writeMainData(data, opts) {
  const attempt = ++saveAttempt;
  if (reportingEdit) markEditPending();
  pendingMainWrite = window.api.saveData(data, opts).then(ok => {
    if (ok !== true) throw new Error('Workspace write was not acknowledged');
    // An edit may already be queued inside the debounce interval.
    if (attempt === saveAttempt && !saveTimer) {
      if (reportingEdit) {
        showWriteStatus('saved_edit');
        reportingEdit = false;
      }
      if (opts.replace) historyRecording = false;
      saveErrorShown = false;
      showSaveWarning(false);
      if (!saveTimer && !opts.replace) window.dispatchEvent(new Event('workspace-saved'));
    }
    return true;
  }).catch(err => {
    if (attempt === saveAttempt && !saveTimer) {
      if (reportingEdit) showWriteStatus("failed_edit");
      reportSaveError(err, !opts.replace);
    } else console.error('[save] 早期写入失败：', err);
    return false;
  }).finally(() => {
    if (attempt === saveAttempt) pendingMainWrite = null;
  });
  return pendingMainWrite;
}

// 保存失败提示：不静默丢数据（已尝试 toast 一次，避免每次保存都弹）
// （saveErrorShown 见 core/app-state.js）
function reportSaveError(err, canRetry = false) {
  console.error('[save] 数据保存失败：', err);
  if (canRetry) {
    saveErrorShown = true;
    showSaveWarning(true);
  } else if (!saveErrorShown) {
    saveErrorShown = true;
    try { toast(t('toast_save_failed'), { tone: 'error', channel: 'save' }); } catch (_) {}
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
      toast(t(result.partial ? 'recovery_export_partial' : 'recovery_export_done') + result.path,
        { tone: result.partial ? 'warning' : 'success', channel: 'recovery' });
    } else if (!result.canceled) {
      toast(t('toast_export_fail') + result.error, { tone: 'error', channel: 'recovery' });
    }
  } catch (error) {
    toast(t('toast_export_fail') + error.message, { tone: 'error', channel: 'recovery' });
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
  try { toast(t(messageKey), { tone: 'warning', channel: 'readonly' }); } catch (_) {}
}

function exitDataReadonly() {
  if (!dataReadonly) return;
  dataReadonly = false;
  clearToast('readonly');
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
  if (editedNote || document.activeElement?.closest('#workspace :is(input,textarea,[contenteditable=true]):not(#searchInput)')) markEditPending();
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
