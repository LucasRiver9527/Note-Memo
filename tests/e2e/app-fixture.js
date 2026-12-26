const { test, expect, _electron: electron } = require('@playwright/test');
const path = require('path');
const fs = require('fs/promises');
const os = require('os');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const EXPECTED_VERSION = require(path.join(ROOT, 'package.json')).version;

// 启动应用：独立临时 userData，首启关闭「更新说明」弹窗，返回可交互句柄
// opts.seed：可选，写入 notes-data.json 作为初始数据（用于多便签/预置场景）
// opts.seedRaw：可选，直接写入 notes-data.json 的原始字符串（用于「损坏文件」场景，seed 走 JSON.stringify 永远合法）
// opts.seedBak：可选，写入 notes-data.json.bak（用于「有备份可回退」场景）
// opts.extraArgs：可选，附加 Chromium 启动参数（沙箱无 GPU 环境需 --disable-gpu 等）
async function openApp(opts) {
  const userDataDir = (opts && opts.userDataDir) || await fs.mkdtemp(path.join(os.tmpdir(), 'mynotes-e2e-'));
  if (opts && opts.seed) {
    await fs.writeFile(path.join(userDataDir, 'notes-data.json'), JSON.stringify(opts.seed));
  }
  if (opts && typeof opts.seedRaw === 'string') {
    await fs.writeFile(path.join(userDataDir, 'notes-data.json'), opts.seedRaw);
  }
  if (opts && typeof opts.seedBak === 'string') {
    await fs.writeFile(path.join(userDataDir, 'notes-data.json.bak'), opts.seedBak);
  }
  // 环境变量 MYNOTES_E2E_EXTRA_ARGS 便于 CI/沙箱注入 --disable-gpu 等；opts.extraArgs 优先级更高
  const envArgs = (process.env.MYNOTES_E2E_EXTRA_ARGS || '').split(/\s+/).filter(Boolean);
  const extraArgs = (opts && opts.extraArgs) || envArgs;
  const executablePath = opts?.executablePath;
  const electronApp = await electron.launch({
    executablePath,
    args: executablePath ? extraArgs : ['.'].concat(extraArgs),
    cwd: ROOT,
    env: { ...process.env, MYNOTES_USER_DATA: userDataDir }
  });
  try {
    // 恢复的钉窗可能先就绪。按页面识别主窗口，等待首轮渲染或草稿确认。
    let win;
    await expect.poll(() => {
      win = electronApp.windows().find(page => /\/renderer\/index\.html(?:[?#]|$)/.test(page.url()));
      return !!win;
    }).toBe(true);
    await win.waitForLoadState('domcontentloaded');
    if (!opts?.enableMotion) await win.addStyleTag({ content: '*{animation:none !important; transition:none !important;}' });
    // 后台窗口可能暂停 rAF。初始化时更新说明先于 renderAll 打开，重开时无需等不存在的弹窗。
    await win.waitForFunction(() => window.lastRenderView || document.querySelector('#cmOk')?.getClientRects().length,
      null, { polling: 50, timeout: 10000 });
    const closeBtn = win.locator('#btnChangelogClose');
    if (!opts?.expectRecovery && await closeBtn.isVisible()) await closeBtn.click({ force: true });
    // 等首启或布局迁移的防抖保存完成，避免刚开始测试就替换仍在使用的 IPC 处理器。
    if (await win.evaluate(() => !!window.saveTimer)) {
      // 旧版本落盘成功后不会重置计时器句柄，以真正清除的草稿为准。
      await expect.poll(async () => {
        try {
          const draft = await fs.readFile(path.join(userDataDir, 'notes-recovery.json'), 'utf8');
          return !!(draft && JSON.parse(draft).main);
        } catch (err) {
          if (err.code === 'ENOENT') return false;
          if (err.code === 'EPERM' || err.code === 'EBUSY') return true; // Windows unlink in progress, retry
          throw err;
        }
      }, { intervals: [25, 50, 100] }).toBe(false);
    }
    return { electronApp, win, userDataDir };
  } catch (error) {
    await quitKeepData(electronApp);
    throw error;
  }
}

async function closeApp(ctx) {
  await quitKeepData(ctx.electronApp);
  if (ctx.userDataDir) await fs.rm(ctx.userDataDir, { recursive: true, force: true }).catch(() => {});
}

// 点击封装：force 绕过冷启动「稳定」检查，规避环境级 flake（见规划待办阶段 C）
async function stableClick(locator) {
  // ⚠️ force:true 会绕过 actionability 检查（含 enabled）。
  // 点到 disabled 按钮时浏览器根本不派发 click —— 表现是「点了没反应」的静默失败（间歇性 flake）。
  // 故先显式等可交互再点：既保留 force 的「跳过稳定/可见等待」，又不丢 enabled 语义。
  // 对非表单元素（div/span）toBeEnabled 恒为 true，无副作用。
  await expect(locator).toBeEnabled({ timeout: 15_000 });
  await locator.click({ force: true });
}

async function clickLayoutAction(win, id) {
  const trigger = win.locator('#btnToolbarMore');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await win.locator('#' + id).click();
}

async function pinBoardNote(win) {
  await win.evaluate(() => document.activeElement?.blur());
  await win.locator('#board .note .t-desktop').first().press('Enter');
}

function searchViewSeed() {
  const now = Date.now();
  const note = (id, title, items, opts = {}) => ({
    id, title, content: '', type: 'todo', items: items.map((text, idx) => ({ id: `${id}-${idx}`, text, done: false })),
    images: [], files: [], tables: [], color: '#ffef9c', textColor: null,
    groupId: opts.groupId || null, archived: !!opts.archived, pinned: false, desktopPin: false,
    reminder: null, x: 20, y: 20, positionAll: { x: 20, y: 20 }, w: 260, h: 220, z: 1,
    createdAt: now, updatedAt: now
  });
  return {
    version: 2, settings: { viewMode: 'board', lastSeenVersion: EXPECTED_VERSION },
    groups: [{ id: 'family', name: '家庭', color: '#93f1ce' }], trash: [],
    notes: [
      note('home', '生活清单', ['买牛奶', '寄快递'], { groupId: 'family' }),
      note('work', '工作清单', ['提交报告']),
      note('old', '旧任务', ['归档材料'], { archived: true })
    ]
  };
}

// —— UX-01 正式门槛子集：主窗↔独立便签保存/数据一致与可见保存失败 ——
// 本地安全的 1×1 PNG 夹具（CSP 允许 data:），用于验证图片引用在钉桌往返后仍在。
const UX01_PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function ux01ReadData(userDataDir) {
  return JSON.parse(await fs.readFile(path.join(userDataDir, 'notes-data.json'), 'utf8'));
}

// 结束 Electron 进程但保留 userData，用于「重开读取持久化视图」场景
async function quitKeepData(app) {
  let child;
  try { child = app.process(); } catch { return; } // 用例已等待应用退出，Playwright 通道已释放。
  await app.close().catch(() => {});
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (_) {}
  }
}

// —— V128-11：拖动抬升（active drag 遮挡修复）——
// 真实鼠标路径：卡片 head 的 pointerdown（含 setPointerCapture + preventDefault，抑制兼容 mousedown）→ move → up。
// 用真实鼠标坐标驱动真实拖拽入口（不 force、不直接调 startDrag、不用 pointer-events:none 捷径）。

function v128Note(id, x, y, z, pinned) {
  const now = Date.now();
  return {
    id, title: id.toUpperCase(), content: "c" + id, type: "note", items: [], images: [], files: [], tables: [],
    color: "#ffef9c", textColor: null, groupId: null, archived: false, pinned: !!pinned, desktopPin: false, reminder: null,
    x, y, positionAll: { x, y }, w: 240, h: 200, z, createdAt: now, updatedAt: now
  };
}

// 真实可拖拽起点：head 空白左侧（x+8, y+12），避开 .note-tools 按钮与 input。
async function v128GrabPoint(win, id) {
  return win.evaluate((nid) => {
    const el = document.querySelector(".note[data-id=\"" + nid + "\"]");
    const head = el.querySelector(".note-head");
    const r = head.getBoundingClientRect();
    return { x: r.left + 8, y: r.top + 12 };
  }, id);
}

// V128-01D3: DOCUMENT view search summaries and safe locate (picker + opened document).
function v128DocSeed(notes, groups) {
  return { version: 2, settings: { viewMode: 'doc', lastSeenVersion: EXPECTED_VERSION, sortMode: 'custom', noteOrder: notes.map(n => n.id) }, groups: groups || [{ id: 'g2', name: 'Project', color: '#12bba9' }], trash: [], notes };
}

module.exports = { path, fs, os, execFileSync, ROOT, EXPECTED_VERSION, openApp, closeApp, stableClick, clickLayoutAction, pinBoardNote, searchViewSeed, UX01_PNG_1PX, ux01ReadData, quitKeepData, v128Note, v128GrabPoint, v128DocSeed };
