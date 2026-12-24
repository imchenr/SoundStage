import type { Page, WebSocketRoute } from "playwright-core";
import { _electron } from "playwright-core";
import { mkdtemp } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const userData = await mkdtemp(resolve(".local/desktop-test-"));
const executablePath = process.env.APP_PATH;
const app = await _electron.launch({
  executablePath,
  args: ["--user-data-dir=" + userData, ...(executablePath ? [] : ["."])],
  timeout: 15000,
});
try {
  const admin = await app.firstWindow();
  admin.setDefaultTimeout(7500);
  await admin.getByRole("button", { name: "保存并进入", exact: true }).click();
  await admin
    .locator("input[type=password]")
    .fill(process.env.ADMIN_PASSWORD || "stage2026");
  await admin.locator("button.primary").click();
  await admin.locator(".workspace").waitFor();
  const firstProgram = admin.locator(".playlist .pick").first();
  if (await firstProgram.count()) {
    const layout = await firstProgram.evaluate((button) => {
      const image = button.querySelector(".thumb").getBoundingClientRect();
      const title = button.querySelector(".song").getBoundingClientRect();
      const row = button.getBoundingClientRect();
      return {
        thumbnailWidth: image.width,
        rowHeight: row.height,
        titleVisible: title.width > 0 && title.right <= row.right + 1,
      };
    });
    assert(layout.thumbnailWidth >= 35 && layout.thumbnailWidth <= 60);
    assert(layout.rowHeight >= 50 && layout.rowHeight <= 90);
    assert(layout.titleVisible, "节目缩略图和名称应在同一行显示");
  }
  await admin.getByRole("button", { name: "观众抽奖", exact: true }).click();
  await admin.locator(".dialog-lottery .lottery-summary").waitFor();
  await admin.keyboard.press("Escape");
  await admin
    .getByRole("button", { name: "副屏与投票入口", exact: true })
    .click();
  await admin
    .locator(".dialog-side .entry")
    .first()
    .getByRole("button", { name: "复制链接", exact: true })
    .click();
  const toast = admin.getByRole("alert").filter({ hasText: "链接已复制" });
  await toast.waitFor();
  assert(
    await toast.evaluate((node) => {
      const box = node.getBoundingClientRect();
      (node as HTMLElement).style.pointerEvents = "auto";
      const top = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      (node as HTMLElement).style.pointerEvents = "";
      return (
        node.parentElement === document.body &&
        (top === node || node.contains(top))
      );
    }),
    "原生复制提示显示在弹窗遮罩上方",
  );
  await admin.screenshot({ path: ".local/desktop-copy-toast.png" });
  await admin.keyboard.press("Escape");
  const out = app.windows().find((w) => w !== admin);
  assert(
    out && out.url().startsWith("file:") && admin.url().startsWith("file:"),
  );
  await out.locator(".stage").waitFor({ timeout: 7000 });
  const full = async () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) =>
        process.platform === "darwin"
          ? w.isSimpleFullScreen()
          : w.isFullScreen(),
      ),
    );
  const waitFull = async (expected: boolean) => {
    await admin
      .getByText(expected ? "退出全屏" : "背投全屏")
      .waitFor({ timeout: 6000 });
    assert.equal(await full(), expected);
  };
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.id === 2)
      ?.focus(),
  );
  await out.bringToFront();
  await admin.getByText("显示背投窗口", { exact: true }).waitFor();
  await out.waitForTimeout(1000);
  if (await full()) {
    await out.keyboard.press("Escape");
    await waitFull(false);
  }
  await out.keyboard.press("F11");
  await waitFull(true);
  await out.keyboard.press("Escape");
  await waitFull(false);
  await admin.getByText("背投全屏").click();
  await waitFull(true);
  await admin.getByText("退出全屏").click();
  await waitFull(false);
  await out.close();
  await admin.getByText("打开背投窗口", { exact: true }).click();
  await admin.waitForTimeout(1200);
  assert.equal(app.windows().length, 2);
  console.log("本地双窗口、登录、全屏、Esc、切换和重开均通过");
} finally {
  await app.close();
}
