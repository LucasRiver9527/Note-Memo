// 渲染层经典脚本的运行时接口。由 app-state、dom、preload 等安装，不生成脚本。
type WorkspaceSaveOptions = {
  draftToken?: number | false
  replace?: boolean
  force?: boolean
  fullBackupToken?: string
}
type CloseChoice = 'hide' | 'quit' | 'cancel'
type AlarmSound = { enabled: boolean, path: string | null, volume: number }
type UpdateResult = { ok: boolean, error?: string }
type Subscription<T = void> = (callback: (payload: T) => void) => void

interface WorkspaceBridge {
  captureDraft(data: AppData): number | false
  captureDraftEdit(token: number, note: Note): number | false
  saveData(data: AppData, options?: WorkspaceSaveOptions): Promise<unknown>
  exportRecoveryFiles(): Promise<{ ok: true, path: string, partial?: boolean } | { ok: false, canceled?: boolean, error?: string }>
  onCreateNote: Subscription
  onAlwaysOnTop: Subscription<boolean>
  onMaximized: Subscription<boolean>
  onCloseRequest: Subscription<string>
  replyCloseDecision(choice: CloseChoice): void
  onWindowSaveFailed: Subscription
  onUpdateAvailable: Subscription<{ version: string }>
  onUpdateDownloaded: Subscription<{ version: string }>
  downloadUpdate(): Promise<UpdateResult>
  quitAndInstall(): Promise<UpdateResult>
  onReminderOpen: Subscription<string>
  remindersReady(): void
  onReminderFired(cb: (id: string, at?: number | string) => void): void
  onReminderSound: Subscription<AlarmSound>
  onNoteChanged: Subscription<Note>
  onNoteUnpinned: Subscription<string>
  onNoteDeleted: Subscription<string>
  onFontSize: Subscription<number>
  onNoteOpacitySetting: Subscription<number>
}
interface Window {
  TextEditing: typeof TextEditing
  api: WorkspaceBridge
  systemIpcBridge: { bindGlobalInput(): void, registerIpc(): void }
}

declare const AppState: { workspaceData(): AppData }
declare const state: AppData
declare const boardEls: Map<string, HTMLElement & { __refreshGadget?: () => void }>
declare let dataReadonly: boolean, saveErrorShown: boolean, spaceDown: boolean
declare let saveTimer: number | null, savedRange: Range | null, savedSelText: string
declare let docNoteId: string | null, savedNoteId: string | null, alarmNoteId: string | null
declare let activeTableEl: HTMLElement | null, activeTableToolbar: HTMLElement | null
declare let docPickerReturn: object | null
declare let closeDecisionResolve: ((choice: CloseChoice) => void) | null
declare const Shortcuts: { whichShortcut(event: KeyboardEvent, settings: AppSettings, scope: 'app' | 'editor'): string | null }
declare function $(selector: '#fontSize', root?: ParentNode): HTMLInputElement
declare function $(selector: string, root?: ParentNode): HTMLElement
declare function $$(selector: string, root?: ParentNode): HTMLElement[]
declare function t(key: string): string
interface FeedbackOptions {
  tone?: 'info' | 'success' | 'warning' | 'error'
  channel?: string
  label?: string
  run?: () => void
}
declare function toast(message: string, options?: FeedbackOptions): void
declare function clearToast(channel: string): void
declare function preferredScrollBehavior(): ScrollBehavior
declare function switchTab(tab: string): void
declare function cleanupRefs(note: Note): void
declare function undo(): void
declare function redo(): void
declare function deselectTable(): void
declare function createEmptyTodoNote(): Note
declare function createNote(): void
declare function openReminder(note: Note): void
declare function showCloseDecisionModal(): Promise<CloseChoice>
declare function confirmModal(title: string, message: string): Promise<boolean>
declare function dismissAlarm(): void
declare function openNoteDetail(id: string): void
declare function renderAll(): void
declare function showAlarmModal(note: Note): void
declare function mergeDetachedEdits(note: Note, edit: Note): Note
declare function renderDesktopNotes(): void
declare function rememberUnpinned(id: string): void
declare function renderTrashPanel(): void
declare function showRemovalToast(notes: Note[]): void
declare function playReminderSound(sound: AlarmSound): void
declare function applyTheme(): void
declare const Recurrence: typeof import('./shared/recurrence');
declare function createWriteStatus(translate: (key: string) => string): (key: string) => void
declare let historyRecording: boolean | undefined
