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

## What's new in 1.3.8

Press **Ctrl+Shift+N** to start writing in Quick Capture. Add a title if needed, pick a color and group for this note, then press **Ctrl+Enter** to save. Select **Pin to desktop** to keep it in sight. If pinning fails after the note is saved, retry pinning without creating a duplicate.

<p align="center">
  <img src="./docs/images/quick-138-en.png" width="460" alt="Quick Capture with a mint note, the Photography group and Pin to desktop selected">
</p>

- **Find your place.** Press Enter or Shift+Enter in canvas search to move between matches. After following a link, choose **Back to origin** to pick up your search where you left off.
- **Edit a link on the canvas.** Double-click the line or label to rename it. Right-click to reverse or remove the link. Pressing Delete with a link selected keeps both notes intact. Press Ctrl+Z to undo.
- **Pin a note again.** Expand **Recently unpinned** under **Desktop notes** to find up to five notes you unpinned on this device.

![The link menu between a sunset plan and a camera checklist offers editing, reversing and removing the link](./docs/images/link-138-en.png)

In a test with 3,000 sample notes, clearing a search immediately after entering it took 402 ms, down from 657 ms. In a separate test with 3,000 mixed notes, typing 12 characters still saved 12 drafts while writing about 92% fewer bytes. [Test conditions and results in Chinese](./CHANGELOG.md#大工作区的实测变化).

## Desktop scenes and recurring reminders

- **Pin a sketch.** Strokes that start on a card stay with it and scale proportionally when you resize the desktop window. Unpin the note to edit the drawing on the canvas. Strokes that start on the canvas stay there.
- **Set a recurring reminder.** Choose a schedule below the date and time. Skip or delay one occurrence, or pause the series. A reminder set for the 31st uses the last day of shorter months and returns to the 31st when possible.
- **Start a focus session.** Filter tasks by time or completion and click the play icon next to an open task. The canvas calendar shows recurring reminders. To link a calendar and a timer, open the first card’s **…** menu, choose **Link notes**, then click the other card. Use **Manage links** to label or remove the connection.
- **Switch desktop scenes.** Expand Desktop notes to group pinned notes into scenes. Switch from the sidebar or system tray. Scenes and window layouts stay on this device and are excluded from full backups.

## Document search and version history

Press **Ctrl+F** to find text in the open document. Use **Enter** or **Shift+Enter** to move between matches and **Esc** to return to editing. Your workspace search stays in place.

![Find in a document with the first of three matches for “lakeside” selected](./docs/images/find-en.png)

- **Recover an earlier draft.** Turn on version history in **Settings → Data**. After your next saved edit, open **More → Version history** on the note. Preview an earlier version or save a copy to keep both.
- **Prevent accidental edits.** Lock notes and checklists while keeping search, copy and desktop pinning available. Locking does not encrypt notes or prevent deletion.
- **Find scattered cards.** Expand the zoom controls at the top right of the board and click the fit icon. The view adjusts without rearranging your cards.

Version history is local and off by default. It keeps up to 20 versions per note for up to 30 days, with a 50 MiB limit for the history index. Full backups and JSON exports exclude history. Importing or restoring a workspace makes its previous history inaccessible.

## Follow links between notes

The examples below show version 1.3.5. See [GitHub Releases](https://github.com/LucasRiver9527/Note-Memo/releases/latest) for the current stable download.

![A Saturday hike on the board, with a list of links to the packing list and lakeside trail](./docs/images/board-en.png)

Click the **link count** at the bottom of *Saturday hike* to open the packing list or the route. Select **Back to origin** to return to the same group, search results, and spot on the board.

- **Pick up where you left off.** Each group remembers its board position and zoom. Reopen the app to continue reading a document. A restart clears temporary searches and selection modes.
- **Hide desktop notes during a presentation.** Press `Ctrl+Alt+Shift+H` to hide them and press it again to bring them back. You can also use the eye icon next to **Desktop notes** or the tray menu. The notes stay pinned.
- **Find notes outside the current view.** Expand the matches elsewhere in search results to bring a desktop note forward or read an archived note. Deleted notes stay in the Recycle Bin.
- **Undo a deletion.** Select **Undo** in the notification to restore just the notes you deleted, including a batch. Later edits to other notes stay intact.

[Full 1.3.5 changelog in Chinese](./CHANGELOG.md#v135)

## Example desktop

![A hiking plan with links and handwritten marks on the board, with two separate notes pinned to the Windows desktop](./docs/images/workspace-and-desktop.png)

*Keep the packing list and meetup reminder on the desktop while the main window is out of the way. Shown in 1.3.2.*

## Install and update

- **First install** — Download `MyNotes-Setup-*.exe` from **Assets** on [GitHub Releases](https://github.com/LucasRiver9527/Note-Memo/releases/latest) and run it. You can choose the installation folder.
- **Updating** — Consider [exporting a full backup](#back-up-and-move-to-another-pc) first. Go to **Global Settings → About → Check for updates**, confirm the download, then restart when prompted. Check the version in **About**. You can also run the latest installer over the existing version.
- **Windows SmartScreen** — The installer is unsigned. If Windows flags an unrecognized app, check the download source and compare the file's SHA-256 checksum with the value on the release page. [Microsoft’s SmartScreen guide](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)

## Quick start

To switch from Chinese to English, open **全局设置 → 数据 → 语言 / Language** and choose **English**.

1. Select **New** in the workspace. From another app, press `Ctrl+Shift+N` to open Quick Capture, then `Ctrl+Enter` to save.
2. Select the pin on a note or drag the card to **Desktop notes**. You can move or resize the window, adjust opacity, snap to a screen edge, or keep it on top.
3. Press `Ctrl+Shift+M` to bring the main window back and organize your notes.

![Quick start animation showing how to create a weekend plan and pin it to the desktop](./docs/images/quick-start.gif)

## Four ways to work with your notes

| View | When to use it |
| --- | --- |
| **Board** | Arrange cards freely, zoom or pan, and drag a box to select several notes. Alignment guides and gentle snapping help position cards. Hold `Alt` to move freely. |
| **List** | Browse, sort, and edit a set of notes in a list. |
| **Todo** | Edit tasks, check them off, and see what’s due today or overdue. Collapse completed items and still find them in search. |
| **Document** | Open a longer note in an editor, preview it, and export it as Markdown. |

Use colored groups, search, and the archive to organize your notes. Focus the empty search box to find recently edited notes. When you open a note from another view, you can return to the same filters and scroll position. **Arrange** moves only the visible notes. You can also save a layout and restore it later. Workspace actions such as moving, grouping, and arranging notes support undo and redo.

Notes support bold text, highlighting, alignment, images, links to local files, and tables with resizable columns, merged cells, and diagonal headers. Markdown export lets you continue writing in another editor. App-specific formatting depends on the editor you use. Scheduled reminders support custom sounds and snoozing while the app runs, including in the system tray.

<details>
<summary>See widgets, the list, tasks, a document, and a desktop note</summary>

**Board widgets**

![A hike plan with a focus timer and calendar](./docs/images/overview.png)

**List view**

![An itinerary, a packing list, and route notes in the list view](./docs/images/memo.png)

**Todo view**

![The 1.3.5 Todo view shows packing, errands, and a reminder for the last train home](./docs/images/todo-en.png)

**Document view**

![Route notes in the editor with formatting, preview, and Markdown export controls](./docs/images/document.png)

**Desktop note**

![A weekend hiking note pinned to the Windows desktop](./docs/images/desktop-note.png)

</details>

## Canvas links, drawing, and widgets

- **Link notes.** Connect plans, reference notes, and tasks with labeled arrows that follow the cards when you move them. Links try to route around other cards. Hover over a note to highlight its connections. You can keep links visible or show them only on hover and focus.
- **Draw on the canvas.** Use a pen or highlighter for quick annotations. Marks drawn on a note move with it. Drawing and erasing support undo.
- **Focus timer and calendar.** Click a widget in the sidebar or drag it onto the canvas. Use the timer to track a session and write a short focus note. Mark dates, write daily notes, and open reminders from the calendar. Both widgets can be colored, grouped, and pinned to the desktop. Changes are shared between the workspace and desktop windows on the same PC.

## Make it fit your desktop

Choose a light or dark theme, set your own accent and wallpaper, and preview changes in Global Settings. New notes can follow the theme or use a custom color. Adjust fonts, letter spacing, rounded corners, borders, shadows, and opacity. The title bar and notes support an acrylic effect. With background readability enabled, glass notes adjust the tint behind light and dark text to help it stand out against your wallpaper.

![The Midnight Blue appearance settings with theme swatches, accent colors, and a live note preview](./docs/images/appearance.png)

## Your data stays on your PC

Daily use works offline and requires no account. Notes live in your Windows user data folder, separate from the program files. If you miss the Undo notification, you can restore notes from the Recycle Bin until the retention period expires.

You can retry a failed save or recover drafts after an unexpected exit. If the main file is missing, the app checks its local backup. If the workspace opens in read-only mode, use **Export original data files…** to keep a copy of any readable files before trying to restore.

Starting with 1.3.8, larger workspaces may use both `notes-recovery.json` and `notes-recovery-edit.json` for pending edits. Quit the app before copying the data folder manually and keep these files together. Resolve any pending drafts in the newer version before downgrading.

### Find the data folder

Open **Global Settings → Backup → Open folder**. With the default backup location, File Explorer opens `backups`. Go up one level to find the app’s data folder and `notes-data.json`. If you set a custom JSON backup folder, **Open folder** opens that location instead.

### Back up and move to another PC

1. On the old PC, open **Global Settings → Backup**, select **Export full backup…**, and save the `.notememo` file. It includes notes, groups, recycle bin entries, appearance, layout, in-app images, custom fonts, and reminder sounds.
2. On the new PC, select **Restore from backup…**. **Restoring replaces the current workspace**, so first export any data you want to keep. Copy files referenced by external links separately and update any paths that changed.
3. For an older JSON backup, use **Legacy backups and maintenance → Import legacy JSON…** on the Backup page. With this format, copy the old data folder’s `images`, `backgrounds`, `fonts`, and `sounds` folders separately.

**Export JSON here** saves only the JSON file. Choose **Export full backup…** when moving to a new PC. Your board layout travels with the backup. Per-group browsing positions and document reading progress stay on the original PC.

<details>
<summary>Default keyboard shortcuts</summary>

| Action | Shortcut |
| --- | --- |
| Show or hide the main window | `Ctrl+Shift+M` |
| Temporarily hide or restore desktop notes | `Ctrl+Alt+Shift+H` |
| Open Quick Capture | `Ctrl+Shift+N` |
| Save in Quick Capture | `Ctrl+Enter` |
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
| `npm run dist` | Build the Windows installer in `release/` |

The [main entry point](./main.js) connects [system services and IPC handlers](./main/). [Shared modules](./shared/) hold search, shortcuts, and note merging rules. The [renderer](./renderer/) groups UI code by board, editors, and panels. [End-to-end tests](./tests/e2e/) are organized by feature.

Note-Memo is available under the [MIT License](./LICENSE).
