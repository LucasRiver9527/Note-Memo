<p align="center">
  <img src="./assets/icon.png" width="64" height="64" alt="Note-Memo 图标">
</p>

<h1 align="center">Note-Memo</h1>

<p align="center">
  <strong>中文</strong> &nbsp;·&nbsp; <a href="./README.en.md">English</a>
</p>

<p align="center">
  <strong>本地优先的 Windows 桌面便签</strong><br>
  有个想法就记下来，重要的钉到桌面，攒多了回画布整理。<br>
  Local-first sticky notes for Windows, with desktop pinning, a freeform canvas, and reminders.
</p>

<p align="center">
  <strong><a href="https://github.com/LucasRiver9527/Note-Memo/releases/latest">下载稳定版</a></strong>
  &nbsp;·&nbsp;
  <a href="#快速上手">快速上手</a>
  &nbsp;·&nbsp;
  <a href="./CHANGELOG.md">更新日志</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/LucasRiver9527/Note-Memo/issues">反馈问题</a>
</p>

## 示例工作区

![周末徒步画布上有三条关联线和手绘标记，右侧的出门清单和集合提醒钉在 Windows 桌面](./docs/images/workspace-and-desktop.png)

*出门前，把清单和集合提醒钉在桌面。收起主窗口后，这两张便签仍然可用。图为 1.3.2。*

## 1.3.5 有哪些变化

以下是 1.3.5 的界面和用法。可下载的版本以 [GitHub 最新稳定版](https://github.com/LucasRiver9527/Note-Memo/releases/latest) 为准。

![1.3.5 画布里展开了「周六去湖边」的关联列表，可跳转到「出发前」或「湖边步道」](./docs/images/board-zh.png)

点「周六去湖边」底部的**链条和数字**，就能从计划跳到清单或路线。看完点「返回原位置」，之前的分组、搜索词和画布位置都还在。

- **继续上次的工作**　每个分组分别记住画布位置和缩放。重开应用可继续阅读上次打开的文档。搜索词和临时操作模式会在重启时清空。
- **临时收起桌面便签**　共享屏幕前按 `Ctrl+Alt+Shift+H`，再按一次恢复。也可点侧栏「桌面便签」旁的眼睛，或使用托盘菜单。便签仍然钉在原处。
- **查找其他位置的便签**　搜索结果里的「其他位置」可以直接定位桌面便签或查看归档。回收站单独管理。
- **撤销误删**　删除一张或一批便签后，点击提示里的「撤销」，只恢复这次删除的便签。其他编辑会保留。

[查看 1.3.5 完整更新日志](./CHANGELOG.md#v135)

## 安装与升级

- **首次安装**　从 [GitHub Releases](https://github.com/LucasRiver9527/Note-Memo/releases/latest) 的 **Assets** 下载 `MyNotes-Setup-*.exe`，双击运行。安装时可选择目录。
- **从旧版升级**　建议先[导出完整备份](#备份与迁移)。打开「全局设置 → 关于 → 检查更新」，确认下载，完成后按提示重启安装。重开后在「关于」核对版本。也可下载新版安装包覆盖安装。
- **遇到 SmartScreen 提示**　当前安装包未签名，Windows 可能提示「无法识别的应用」。请核对下载来源及发布页列出的 SHA-256。[微软 SmartScreen 说明](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)

## 快速上手

1. 在工作区点「新建」。在其他应用里也可以按 `Ctrl+Shift+N` 打开速记窗，输入后按 `Ctrl+Enter` 保存。
2. 点便签上的图钉，或把卡片拖到侧栏「桌面便签」。独立窗口可以置顶、拖动、调整大小和透明度，也能贴靠屏幕边缘。
3. 单击托盘图标或按 `Ctrl+Shift+M` 唤回主窗口，整理便签。

![快速上手动图：新建便签、输入周末计划并钉到桌面](./docs/images/quick-start.gif)

## 同一组便签，四种整理方式

| 视图 | 什么时候用 |
| --- | --- |
| **便签画布** | 自由拖放、缩放平移、框选多张便签。拖动时有辅助线和轻吸附，按住 `Alt` 可自由摆放 |
| **备忘录** | 集中浏览一组便签，按顺序查找或继续编辑 |
| **待办** | 直接编辑或勾选任务，收起已完成项，查看今天和逾期的提醒。搜索时也能找到已收起的任务 |
| **文档** | 展开长笔记，编辑、预览并按篇导出 Markdown |

用颜色分组、搜索和归档整理便签。聚焦空搜索框可打开最近编辑的内容，从其他视图进入详情后，可以回到原来的筛选和位置。「一键整理」只排列当前可见便签，也可保存自己排好的布局供日后恢复。移动、分组和整理等工作区操作支持撤销、重做。

正文支持加粗、高亮、对齐、图片、本地附件链接和轻量表格。表格支持调整列宽、合并单元格及斜线表头。导出 `.md` 后，可以在其他编辑器继续写，特有样式的还原程度取决于编辑器支持情况。定时提醒支持自定义提示音和稍后再响，应用留在系统托盘时也可提醒。

<details>
<summary>查看画布组件、备忘录、待办、文档和桌面便签</summary>

**画布组件**

![周末徒步的路线、清单、专注计时和日历](./docs/images/overview.png)

**备忘录**

![备忘录中的行程、准备清单和路线笔记](./docs/images/memo.png)

**待办**

![1.3.5 待办区汇总出发前和回家路上的任务，显示来源便签及今天的末班车提醒](./docs/images/todo.png)

**文档**

![路线笔记在文档视图展开，顶部显示预览、格式与 Markdown 导出工具](./docs/images/document.png)

**独立桌面便签**

![钉到桌面的周末徒步便签](./docs/images/desktop-note.png)

</details>

## 画布关联、涂鸦与组件

- **关联便签**　把计划、资料和待办连起来，在线上写明关系。拖动卡片时连线会跟随移动，遇到其他卡片会尝试绕行。悬停便签可突出与它相关的连线，也可以关闭常驻显示。
- **画布涂鸦**　用画笔和马克笔圈重点、做批注，工具栏按需展开。画在便签上的笔迹会随卡片移动，绘制和擦除都能撤销。
- **专注计时与日历**　从侧栏点击或拖入组件。专注计时支持自定义时长和多行备注，日历支持日期标记、逐日记录，并能打开当天有提醒的便签。两种组件都能改色、分组和钉到桌面，记录在同一台电脑的工作区与独立窗口间同步。

## 把外观调成你喜欢的样子

在全局设置里切换浅色、深色和预设主题，或用自己的配色与背景图。新便签底色可跟随主题，也可以单独设定。便签的字体、字距、圆角、边框、阴影和透明度都能调整，标题栏和便签可启用亚克力效果。开启「背景可读性增强」后，使用壁纸的玻璃便签会根据文字明暗调整衬底。在「全局设置 → 数据 → 语言」可切换中文和英文。

![午夜蓝主题的外观设置，包含主题、强调色和便签实时预览](./docs/images/appearance.png)

## 数据留在本机

日常记录无需联网或注册账号。便签保存在 Windows 用户数据目录，和安装目录分开。删除提示消失后，仍可在回收站保留期内恢复便签。

保存失败时可重试，异常退出后可尝试恢复草稿。如果主存档缺失，应用会尝试读取本地备份。遇到只读保护时，先点「导出原始存档…」保留可读文件，再处理恢复。

### 找到数据目录

打开「全局设置 → 备份 → 打开文件夹」。使用默认备份目录时，资源管理器会打开 `backups`，返回上一级就是应用的数据目录，其中的 `notes-data.json` 是便签存档。如果设置过自定义的 JSON 备份文件夹，「打开文件夹」会打开你选择的位置。

### 备份与迁移

1. 在旧电脑打开「全局设置 → 备份」，选择「导出完整备份…」，保存一个 `.notememo` 文件。它包含便签、分组、回收站、外观、布局及应用内图片、自定义字体和提醒声音。
2. 在新电脑的备份页选择「从备份恢复…」。**恢复会替换当前工作区**，请先导出一份需要保留的数据。外部附件只保留链接，请另外复制文件并更新变动的路径。
3. 如果手上只有旧 JSON，打开「备份 → 旧版备份与维护 → 导入旧 JSON…」。旧格式的应用内媒体需要另行复制 `images`、`backgrounds`、`fonts`、`sounds`。

「导出 JSON 到此处」只导出 JSON。换电脑时建议选「导出完整备份…」。便签的画布布局随备份迁移，各分组上次浏览的位置和文档阅读进度只记在这台电脑上。

<details>
<summary>默认快捷键</summary>

| 操作 | 快捷键 |
| --- | --- |
| 显示或隐藏主窗口 | `Ctrl+Shift+M` |
| 临时隐藏或恢复桌面便签 | `Ctrl+Alt+Shift+H` |
| 打开速记窗 | `Ctrl+Shift+N` |
| 保存速记 | `Ctrl+Enter` |
| 缩放画布 | `Ctrl+滚轮` |
| 平移画布 | 空格 + 左键拖动，或中键拖动 |
| 撤销 / 重做工作区操作 | `Ctrl+Z` / `Ctrl+Shift+Z` |
| 加粗 / 高亮 | `Ctrl+B` / `Ctrl+H` |
| 左对齐 / 居中 / 右对齐 | `Ctrl+L` / `Ctrl+E` / `Ctrl+R` |

在「全局设置 → 快捷键」可以修改快捷键，也可以把「全局新建快捷键」改为直接在工作区新建便签。

</details>

## 反馈与开发

欢迎分享用法和改进建议。报告问题时，请附上应用版本、Windows 版本、复现步骤与实际结果，发截图前记得遮住私人便签。 [前往 GitHub Issues](https://github.com/LucasRiver9527/Note-Memo/issues)

项目基于 Electron 和原生 HTML、CSS、JavaScript。推荐使用 Windows 和 Node.js 24，与 Windows PR 检查环境一致。

```powershell
npm ci
$env:MYNOTES_USER_DATA = Join-Path $env:TEMP ("note-memo-dev-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:MYNOTES_USER_DATA | Out-Null
npm start
```

上面的命令为本次开发会话创建独立的数据目录。在同一个 PowerShell 窗口再次运行 `npm start`，可继续使用这份测试数据。

| 命令 | 用途 |
| --- | --- |
| `npm run typecheck` | 检查类型 |
| `npm run test:pr` 和 `npm run test:e2e:pr` | 运行 PR 的存档、备份、IPC 和速记定向检查 |
| `npm test` 和 `npm run test:e2e` | 分别运行单元测试和 Electron 端到端测试，后者会打开测试窗口 |
| `npm run dist` | 在 `release/` 生成 Windows 安装包 |

从 [主进程入口](./main.js) 可以找到 [系统服务与进程通信](./main/)。[共享逻辑](./shared/) 包含搜索、快捷键和便签合并规则。[界面代码](./renderer/) 按画布、编辑器和面板组织，[端到端测试](./tests/e2e/) 按功能拆分。

Note-Memo 使用 [MIT 许可证](./LICENSE)。
