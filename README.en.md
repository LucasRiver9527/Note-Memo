<p align="center">
  <img src="./assets/icon.png" width="64" height="64" alt="Note-Memo app icon">
</p>

<h1 align="center">Note-Memo</h1>

<p align="center">
  <a href="./README.md">中文</a> &nbsp;·&nbsp; <strong>English</strong>
</p>

<p align="center">
  <strong>Local-first sticky notes for Windows</strong><br>
  Jot down an idea, pin what matters to your desktop, and organize the rest on a freeform canvas.
</p>

<p align="center">
  <strong><a href="https://github.com/LucasRiver9527/Note-Memo/releases/latest">Download stable release</a></strong>
  &nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a>
  &nbsp;·&nbsp;
  <a href="./CHANGELOG.md">Changelog (Chinese)</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/LucasRiver9527/Note-Memo/issues">Send feedback</a>
</p>

![Note-Memo 1.4.0 with the sidebar collapsed. A sunset sketch links to a packing list and a photo of the pier, with field notes and a focus timer below.](./docs/images/canvas-140-en.png)

*One trip to the lake, from the first sketch to the last journal entry. The canvas above shows a sample workspace in 1.4.0. See [GitHub Releases](https://github.com/LucasRiver9527/Note-Memo/releases/latest) for the current stable download.*

## What's new in 1.4.1

- **Turn a paragraph into a plan.** Select a few lines to make a linked checklist and keep the original text. When pasting a list or link, you can keep it as written. Moving a task to another day leaves its separate alarm alone.
- **Find your place again.** Press `Ctrl+K` to filter and ↓ to preview results. Explore nearby notes, then press `Esc` to return to your search. Bookmark a frequently used view on this PC.
- **Reuse what you wrote.** Press `Ctrl+D` to duplicate a note or save a checklist as a template. Quick Capture can append to a recently edited note.
- **See the layout before you apply it.** Align selected notes, distribute them evenly or match their dimensions. Dashed outlines show which notes would change. Cancel to put them back. Drag a corner to compare sizes or double-click to fit the content.
- **Make room on your desktop.** Double-click a desktop note’s title bar to roll it up. Focus timers keep running. Drag a note to the edge of the screen to preview where it will land.
- **Keep track of changes.** Removing a note from a group moves it to **Ungrouped**. You can undo the move from the confirmation. **Saved** appears only after the write succeeds. A failed save offers a retry.

![Note-Memo 1.4.1 previewing top alignment. The yellow and blue cards have dashed outlines. The bottom bar offers Cancel and Apply.](./docs/images/layout-141-en.png)

*Select the top three notes and choose Align top in the bottom bar. Dashed outlines mark the notes that will move. The layout works around unselected notes, including those hidden by a filter. Press `Esc` to cancel or `Ctrl+Z` to undo the whole change after applying it.*

## Install and update

- **First install** — Download `MyNotes-Setup-*.exe` from **Assets** on [GitHub Releases](https://github.com/LucasRiver9527/Note-Memo/releases/latest) and run it. You can choose the installation folder.
- **Updating** — Consider [exporting a full backup](#back-up-and-move-to-another-pc) first. Go to **Global Settings → About → Check for updates**, confirm the download, then restart when prompted. Check the version in **About**. You can also run the latest installer over the existing version.
- **Windows SmartScreen** — The installer is unsigned. If Windows flags an unrecognized app, check the download source and compare the file's SHA-256 checksum with the value on the release page. [Microsoft’s SmartScreen guide](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)

## Quick start

To switch from Chinese to English, open **全局设置 → 数据 → 语言 / Language** and choose **English**.

1. Select **New** in the workspace. From another app, press `Ctrl+Shift+N` to open Quick Capture. Start typing, optionally choose a color, group or desktop pin, then press `Ctrl+Enter`. If the note saves but pinning fails, you can retry pinning without making a duplicate.
2. Hover over a card and select the pin, or drag it to **Desktop notes** in the sidebar. The note moves out of the current list. Select **Show note** in the confirmation or find it in **Desktop notes**. You can move or resize the window, change its opacity or keep it on top.
3. Press `Ctrl+Shift+M` to hide or show the workspace. You can still edit pinned notes with the main window hidden. Unpin a note to bring it back.

![A weekend hike with a packing list and a meetup reminder pinned separately to the Windows desktop](./docs/images/workspace-and-desktop.png)

*Desktop pinning in 1.3.2. Both notes on the right stay available when you hide the main window.*

<details>
<summary>Quick Capture and an earlier desktop pinning demo</summary>

<p align="center">
  <img src="./docs/images/quick-138-en.png" width="460" alt="Quick Capture in 1.3.8 with a group and desktop pin selected">
</p>

![Creating a weekend plan and pinning it to the desktop](./docs/images/quick-start.gif)

</details>

## Four ways to work with your notes

| View | Try this |
| --- | --- |
| **Canvas** | Place a sketch, photos and a packing list side by side. Connect them with labeled arrows. Open **Canvas overview** from the zoom controls to jump to a spot or drag the viewport |
| **Memos** | Scroll through notes, drawings and photos. Edit text, check items, adjust a focus timer, pause, resume, reset or add a session note |
| **Tasks** | Browse overdue, today, tomorrow, later, unscheduled and completed items. Select a task to see the source note, change the date or start a focus session |
| **Docs** | Use focus mode for writing, navigate by Markdown headings, check the character count and estimated reading time, or export a note as a Markdown file |

<details>
<summary>Memos · Edit notes, check items and run a timer in place</summary>

![Memos sorted by update time showing the sketch, packing progress, a pier photo and the timer](./docs/images/memo-140-en.png)

</details>

**Schedule a task without setting an alarm.** Pack the camera and coffee today, then set a reminder for tomorrow's meetup. Select a task to see its source note. On smaller screens it opens below the task. Checking off the last item leaves the note reminder intact.

![Tasks grouped by day with the packing list and its plan date on the right](./docs/images/tasks-140-en.png)

**Turn the plan into a journal entry.** Type a heading such as `## Sunset` and use the outline to jump between sections. Press `Ctrl+F` to search the current document, `Enter` or `Shift+Enter` to move between matches, and `Esc` to return to writing. Your workspace search stays in place.

![Field notes in the Graphite theme, with an outline for the pier, sunset and blue hour](./docs/images/docs-140-en.png)

Select text to apply bold or highlighting. Notes also support alignment, images, links to local files and tables with adjustable columns, merged cells and diagonal headers. How custom formatting looks after Markdown export depends on the receiving editor.

## Canvas, groups and links

- **Organize the board.** Alignment guides and gentle snapping help position notes. Hold `Alt` to move freely. When notes are far apart, **Arrange** highlights the **Compact** option. Only visible notes move, and only when you choose to arrange them. Save a layout to return to it later. Each group remembers its own zoom and position.
- **Put favorite groups first.** Right-click a group to pin it. Drag within its section or focus it and press `Alt+↑` / `Alt+↓`. Undo, redo or restore the recent-use order.
- **Connect notes.** Drag from the edge of a card to another card, or release over empty space to create a linked note. You can also choose **Link** and select two cards. Double-click the line or label to edit the full text. Right-click to reverse direction. Select a line and press `Delete` to remove just the link. Press `Ctrl+Z` to undo. You can also turn off always-visible links.
- **Find your way back.** In canvas search, press `Enter` or `Shift+Enter` to move between results. Follow the link count at the bottom of a note, then return to your previous search, group and position.
- **Draw and add widgets.** A stroke that starts on a card moves with it and appears on the desktop when pinned. Strokes that start on the background stay on the canvas. Click or drag a focus timer or calendar from the sidebar. Mark dates or add daily notes. Both widgets support colors, groups, links and desktop pinning.

## Desktop scenes and recurring reminders

- **Switch desktop scenes.** Expand **Desktop notes** to group pinned notes into scenes. Switch from the sidebar or tray. Press `Ctrl+Alt+Shift+H` to temporarily hide desktop notes before sharing your screen, then press it again to restore them. Scenes and desktop window positions stay on this PC.
- **Bring a note back.** **Desktop notes → Recently unpinned** keeps the last five unpinned notes on this device.
- **Set recurring reminders.** Skip or delay one occurrence, or pause a series. A reminder for the 31st uses the last day of shorter months and returns to the 31st when possible. Reminders work while the app is in the tray and support custom sounds.

## Make it fit your desktop

Go to **Global Settings → Appearance** to preview Mint, Porcelain, Graphite, Dusk and Sea salt, or choose System to follow Windows. Choose a classic theme or create and edit your own. The workspace logo follows your accent color while the taskbar and tray icons keep their original colors.

![Graphite appearance settings with six theme choices, accent colors and a live note preview](./docs/images/themes-140-en.png)

New notes can follow the theme or use a custom color. Adjust fonts, letter spacing, corners, borders, shadows and opacity. Turn on background readability to make text easier to see over wallpaper and transparent controls.

## Version history and recovery

- **Recover an earlier version.** Open **More → Version history** on a note to check the switch, or manage it in **Global Settings → Data**. Recording starts with your next edit. Preview an earlier version or save a copy to keep both.
- **Prevent accidental edits.** Locking content still lets you search, copy and pin notes. It does not encrypt notes or prevent deletion. Use the Undo prompt to restore one or more accidentally deleted notes.
- **Retention.** History is local and off by default. It keeps up to 20 versions per note for up to 30 days, with a 50 MiB limit for the history index. Both full backups and JSON exports exclude history. Importing or restoring an entire workspace makes earlier history inaccessible.

## Your data stays on your PC

Daily use works offline and requires no account. Notes live in your Windows user data folder, separate from the program files. If you miss the Undo notification, you can restore notes from the Recycle Bin until the retention period expires.

You can retry a failed save or recover drafts after an unexpected exit. If the main file is missing, the app checks its local backup. If the workspace opens in read-only mode, use **Export original data files…** to keep a copy of any readable files before trying to restore.

Starting with 1.3.8, larger workspaces may use both `notes-recovery.json` and `notes-recovery-edit.json` for pending edits. Quit the app before copying the data folder manually and keep these files together. Resolve any pending drafts in the newer version before downgrading.

### Find the data folder

Open **Global Settings → Backup → Open folder**. With the default backup location, File Explorer opens `backups`. Go up one level to find the app’s data folder and `notes-data.json`. If you set a custom JSON backup folder, **Open folder** opens that location instead.

### Back up and move to another PC

1. On the old PC, open **Global Settings → Backup**, select **Export full backup…**, and save the `.notememo` file. It includes notes, templates, groups, recycle bin entries, appearance, layout, in-app images, custom fonts, and reminder sounds.
2. On the new PC, select **Restore from backup…**. **Restoring replaces the current workspace**, so first export any data you want to keep. Copy files referenced by external links separately and update any paths that changed.
3. For an older JSON backup, use **Legacy backups and maintenance → Import legacy JSON…** on the Backup page. With this format, copy the old data folder’s `images`, `backgrounds`, `fonts`, and `sounds` folders separately.

**Export JSON here** saves only the JSON file. Choose **Export full backup…** when moving to a new PC. Your board layout travels with the backup. Canvas bookmarks, per-group browsing positions and document reading progress stay on the original PC.

<details>
<summary>Default keyboard shortcuts</summary>

| Action | Shortcut |
| --- | --- |
| Show or hide the main window | `Ctrl+Shift+M` |
| Temporarily hide or restore desktop notes | `Ctrl+Alt+Shift+H` |
| Open Quick Capture | `Ctrl+Shift+N` |
| Save in Quick Capture | `Ctrl+Enter` |
| Save and keep writing | `Ctrl+Shift+Enter` |
| Duplicate a note | `Ctrl+D` |
| Search the workspace | `Ctrl+K` |
| Preview results in canvas search | `↓` |
| Find in a document | `Ctrl+F` |
| Move the focused group | `Alt+↑` / `Alt+↓` |
| Next / previous match in canvas search | `Enter` / `Shift+Enter` |
| Remove the selected link | `Delete` |
| Zoom the canvas | `Ctrl+mouse wheel` |
| Pan the canvas | Hold Space and drag with the left button, or drag with the middle button |
| Undo / redo a workspace action | `Ctrl+Z` / `Ctrl+Shift+Z` |
| Bold / highlight | `Ctrl+B` / `Ctrl+H` |
| Align left / center / right | `Ctrl+L` / `Ctrl+E` / `Ctrl+R` |

In **Global Settings → Shortcuts**, you can change key combinations and set **Global new-note shortcut** to create notes directly in the workspace.

</details>

## Feedback and development

Feedback and use cases are welcome. When reporting an issue, include the app version, Windows version, steps to reproduce, and what happened. Hide any private notes in screenshots. [GitHub Issues](https://github.com/LucasRiver9527/Note-Memo/issues)

Note-Memo uses Electron and plain HTML, CSS, and JavaScript. For local development, use Windows and Node.js 24 to match the PR checks.

```powershell
npm ci
$env:MYNOTES_USER_DATA = Join-Path $env:TEMP ("note-memo-dev-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:MYNOTES_USER_DATA | Out-Null
npm start
```

This gives the development session a separate data folder. Run `npm start` again in the same shell to reuse it.

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Check types |
| `npm run test:pr` and `npm run test:e2e:pr` | Run the focused storage, backup, IPC, and Quick Capture checks used on pull requests |
| `npm test` and `npm run test:e2e` | Run unit tests and Electron end-to-end tests respectively. The latter open test windows. |
| `npm run test:all` | Run type checks, unit tests and the full Electron suite in sequence |
| `npm run dist` | Build the Windows installer in `release/` |

The [main entry point](./main.js) connects [system services and IPC handlers](./main/). [Shared modules](./shared/) hold search, shortcuts, and note merging rules. The [renderer](./renderer/) groups UI code by board, editors, and panels. [End-to-end tests](./tests/e2e/) are organized by feature.

Note-Memo is available under the [MIT License](./LICENSE).
