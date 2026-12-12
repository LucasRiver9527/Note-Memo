const { test, expect } = require('@playwright/test');
const { path, fs, EXPECTED_VERSION, openApp, closeApp, stableClick, v128Note, v128GrabPoint } = require('./app-fixture.js');

// 诊断命中：临时恢复 board/.note 的 pointer-events（含优先级）后用 elementsFromPoint 判定最上层 .note。
async function v128TopNoteAt(win, x, y) {
  return win.evaluate(({ x, y }) => {
    const board = document.getElementById("board");
    const bPrev = board.getAttribute("style");
    const saved = [];
    document.querySelectorAll(".note").forEach((n) => { saved.push([n, n.getAttribute("style")]); n.style.setProperty("pointer-events", "auto", "important"); });
    board.style.setProperty("pointer-events", "auto", "important");
    const els = document.elementsFromPoint(x, y);
    if (bPrev === null) board.removeAttribute("style"); else board.setAttribute("style", bPrev);
    saved.forEach(([n, st]) => { if (st === null) n.removeAttribute("style"); else n.setAttribute("style", st); });
    const hit = els.find((e) => e.classList && e.classList.contains("note"));
    return hit ? hit.dataset.id : null;
  }, { x, y });
}

test("V128-11 单卡拖动：低层便签拖到高层（pinned）便签之上时抬升，松手后精确还原（含 !important 优先级）", async ({}, testInfo) => {
  // a 低 z（内联 1 !important）在上、b 高 z（5000）在下；起点互不遮挡，a 的 head 左侧可真实按下
  const seed = { version: 2, settings: { viewMode: "board", lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [v128Note("a", 120, 120, 1, false), v128Note("b", 120, 380, 5000, true)] };
  const ctx = await openApp({ seed });
  const win = ctx.win;
  try {
    await expect(win.locator("#board .note")).toHaveCount(2);
    // 关键边界：为 a 的 inline z-index 预先设置 !important，拖动抬升期间不得丢失优先级，松手后须原样还原
    await win.evaluate(() => { document.querySelector(".note[data-id=\"a\"]").style.setProperty("z-index", "1", "important"); });
    const beforeA = await win.evaluate(() => { const el = document.querySelector(".note[data-id=\"a\"]"); return { inlineZ: el.style.getPropertyValue("z-index"), priority: el.style.getPropertyPriority("z-index"), z: state.notes.find((n) => n.id === "a").z }; });
    expect(beforeA.inlineZ).toBe("1");
    expect(beforeA.priority).toBe("important");
    const grabA = await v128GrabPoint(win, "a");
    const grabB = await v128GrabPoint(win, "b");
    expect(await v128TopNoteAt(win, grabB.x, grabB.y)).toBe("b");
    expect(await v128TopNoteAt(win, grabA.x, grabA.y)).toBe("a");

    // 真实拖拽：按下 a 的 head 空白 → 移动到 b 的 head 位置
    await win.mouse.move(grabA.x, grabA.y);
    await win.mouse.down();
    await expect.poll(() => win.evaluate(() => document.body.classList.contains("note-dragging"))).toBe(true);
    await win.mouse.move(grabB.x, grabB.y, { steps: 5 });
    // 位移到位（按实际 transform 轮询，而非等 3 秒）
    await expect.poll(() => win.evaluate(() => { const el = document.querySelector(".note[data-id=\"a\"]"); const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(el.style.transform || ""); return m ? Number(m[2]) : 0; })).toBeGreaterThan(100);
    await expect.poll(() => win.evaluate(() => { const el = document.querySelector(".note[data-id=\"a\"]"); return el.classList.contains("dragging") && el.classList.contains("drag-raised"); })).toBe(true);
    // a 的 head 现在位于原 b 处：抬升后最上层应为 a（低于 b z 也赢）
    expect(await v128TopNoteAt(win, grabB.x, grabB.y)).toBe("a");
    // 抓一张「整卡与 b 重叠」的截图（testInfo.outputPath：可移植，落在测试输出目录）
    await win.screenshot({ path: testInfo.outputPath("v128-11-overlap.png") });

    // 页头缩放位于画布外，拖动中的卡片不遮挡入口。
    const zoomOutsideCanvas = await win.evaluate(() => {
      const control = document.querySelector("#workspaceHeader #ctExpand");
      const rect = control.getBoundingClientRect();
      const canvasTop = document.querySelector("#canvas").getBoundingClientRect().top;
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return rect.height > 0 && rect.bottom <= canvasTop && control.contains(hit);
    });
    expect(zoomOutsideCanvas).toBe(true);

    await win.mouse.up();
    // 精确还原：inline z 值 + 优先级原样、类/transform 清理、body 类移除
    const afterA = await win.evaluate(() => { const el = document.querySelector(".note[data-id=\"a\"]"); return { inlineZ: el.style.getPropertyValue("z-index"), priority: el.style.getPropertyPriority("z-index"), z: state.notes.find((n) => n.id === "a").z, dragging: el.classList.contains("dragging"), raised: el.classList.contains("drag-raised"), transform: el.style.transform, bodyDragging: document.body.classList.contains("note-dragging") }; });
    expect(afterA.inlineZ).toBe(beforeA.inlineZ);
    expect(afterA.priority).toBe("important");
    expect(afterA.z).toBe(beforeA.z);
    expect(afterA.dragging).toBe(false);
    expect(afterA.raised).toBe(false);
    expect(afterA.transform).toBe("");
    expect(afterA.bodyDragging).toBe(false);
    expect(await win.evaluate(() => document.querySelector(".note[data-id=\"b\"]").style.zIndex)).toBe("5000");

    // 落盘：真实 saveNow 必须返回 true；读盘（计时路径外）按「实际最终位置」断言
    const savedOk = await win.evaluate(async () => await saveNow());
    expect(savedOk).toBe(true);
    const finalPos = await win.evaluate(() => { const n = state.notes.find((x) => x.id === "a"); return { x: n.positionAll.x, y: n.positionAll.y }; });
    const disk = JSON.parse(await fs.readFile(path.join(ctx.userDataDir, "notes-data.json"), "utf8"));
    const da = disk.notes.find((n) => n.id === "a");
    const db = disk.notes.find((n) => n.id === "b");
    expect(da.positionAll.x).toBe(finalPos.x);
    expect(da.positionAll.y).toBe(finalPos.y);
    expect(da.z).toBe(beforeA.z);
    expect(db.positionAll.x).toBe(120);
    expect(db.positionAll.y).toBe(380);
    expect(db.z).toBe(5000);

    // 一次撤销：恢复 a 的原位置与持久 z，且无抬升残留
    await win.evaluate(() => undo());
    const undone = await win.evaluate(() => { const n = state.notes.find((x) => x.id === "a"); const el = document.querySelector(".note[data-id=\"a\"]"); return { x: n.positionAll.x, y: n.positionAll.y, z: n.z, raised: el.classList.contains("drag-raised"), dragging: el.classList.contains("dragging") }; });
    expect(undone.x).toBe(120);
    expect(undone.y).toBe(120);
    expect(undone.z).toBe(beforeA.z);
    expect(undone.raised).toBe(false);
    expect(undone.dragging).toBe(false);
  } finally { await closeApp(ctx); }
});

test("V128-11 批量拖动：先选高 z 后选低 z（DOM 顺序与 z 相反）时按有效 z 保持相对层序，取消后清理", async () => {
  // DOM 顺序：[high(选中 z=9000), low(选中 z=1000), other(未选 z=12000)]
  // 若实现只用 DOM 顺序排序，会错误地把 high 排在 low 之下；正确实现应按有效 z 升序 → low 在下、high 在上。
  const seed = { version: 2, settings: { viewMode: "board", lastSeenVersion: EXPECTED_VERSION }, groups: [], trash: [],
    notes: [v128Note("high", 100, 100, 9000, false), v128Note("low", 100, 340, 1000, false), v128Note("other", 380, 100, 12000, false)] };
  const ctx = await openApp({ seed });
  const win = ctx.win;
  try {
    await expect(win.locator("#board .note")).toHaveCount(3);
    const domOrder = await win.evaluate(() => Array.from(document.querySelectorAll("#board .note")).map((n) => n.dataset.id));
    expect(domOrder).toEqual(["high", "low", "other"]);
    await stableClick(win.locator("#btnBatchToggle"));
    await win.evaluate(() => { toggleSelectNote("high"); toggleSelectNote("low"); });
    await expect(win.locator(".note[data-id=\"high\"]")).toHaveClass(/selected/);
    await expect(win.locator(".note[data-id=\"low\"]")).toHaveClass(/selected/);
    const zBefore = await win.evaluate(() => ({
      high: document.querySelector(".note[data-id=\"high\"]").style.zIndex,
      low: document.querySelector(".note[data-id=\"low\"]").style.zIndex,
      other: document.querySelector(".note[data-id=\"other\"]").style.zIndex
    }));

    const grab = await v128GrabPoint(win, "high");
    // 在按下前安装捕获阶段监听，记录真实 pointerId（供稍后 pointercancel 使用，不硬编码）
    await win.evaluate(() => {
      window.__v128pid = null;
      const el = document.querySelector(".note[data-id=\"high\"]");
      const head = el.querySelector(".note-head");
      head.addEventListener("pointerdown", (e) => { window.__v128pid = e.pointerId; }, { capture: true, once: true });
    });
    await win.mouse.move(grab.x, grab.y);
    await win.mouse.down();
    await expect.poll(() => win.evaluate(() => document.body.classList.contains("note-dragging"))).toBe(true);
    await win.mouse.move(grab.x + 12, grab.y + 12, { steps: 3 });
    await expect.poll(() => win.evaluate(() => document.querySelector(".note[data-id=\"high\"]").classList.contains("drag-raised") && document.querySelector(".note[data-id=\"low\"]").classList.contains("drag-raised"))).toBe(true);
    const raisedOther = await win.evaluate(() => document.querySelector(".note[data-id=\"other\"]").classList.contains("drag-raised"));
    expect(raisedOther).toBe(false);
    const zRaised = await win.evaluate(() => ({
      high: parseInt(document.querySelector(".note[data-id=\"high\"]").style.zIndex, 10),
      low: parseInt(document.querySelector(".note[data-id=\"low\"]").style.zIndex, 10),
      other: parseInt(document.querySelector(".note[data-id=\"other\"]").style.zIndex, 10)
    }));
    expect(zRaised.high).toBeGreaterThan(zRaised.other);
    expect(zRaised.low).toBeGreaterThan(zRaised.other);
    expect(zRaised.high).toBeGreaterThan(zRaised.low);

    // 真实捕获的 pointerId 派发 pointercancel 触发清理（不硬编码 pointerId）
    const pid = await win.evaluate(() => window.__v128pid);
    expect(pid === null).toBe(false);
    await win.evaluate((capturedId) => {
      const el = document.querySelector(".note[data-id=\"high\"]");
      const head = el.querySelector(".note-head");
      head.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, cancelable: true, pointerId: capturedId, pointerType: "mouse", isPrimary: true }));
    }, pid);
    const after = await win.evaluate(() => ({
      high: document.querySelector(".note[data-id=\"high\"]").style.zIndex,
      low: document.querySelector(".note[data-id=\"low\"]").style.zIndex,
      other: document.querySelector(".note[data-id=\"other\"]").style.zIndex,
      raisedAny: !!document.querySelector(".note.drag-raised"),
      draggingAny: !!document.querySelector(".note.dragging"),
      bodyDragging: document.body.classList.contains("note-dragging")
    }));
    expect(after.high).toBe(zBefore.high);
    expect(after.low).toBe(zBefore.low);
    expect(after.other).toBe(zBefore.other);
    expect(after.raisedAny).toBe(false);
    expect(after.draggingAny).toBe(false);
    expect(after.bodyDragging).toBe(false);
    await win.mouse.up().catch(() => {});

    // 无位移按/松：不产生拖拽残留（真实 pointerdown→up，不动）
    const grab2 = await v128GrabPoint(win, "low");
    await win.mouse.move(grab2.x, grab2.y);
    await win.mouse.down();
    await win.mouse.up();
    const noMotion = await win.evaluate(() => ({ raisedAny: !!document.querySelector(".note.drag-raised"), draggingAny: !!document.querySelector(".note.dragging"), bodyDragging: document.body.classList.contains("note-dragging"), low: document.querySelector(".note[data-id=\"low\"]").style.zIndex }));
    expect(noMotion.raisedAny).toBe(false);
    expect(noMotion.draggingAny).toBe(false);
    expect(noMotion.bodyDragging).toBe(false);
    expect(noMotion.low).toBe(zBefore.low);
  } finally { await closeApp(ctx); }
});
