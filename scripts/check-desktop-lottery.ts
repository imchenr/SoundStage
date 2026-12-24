import type { Page, WebSocketRoute } from "playwright-core";
import { _electron } from "playwright-core";
import { mkdtemp } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const app = await _electron.launch({
  executablePath: process.env.APP_PATH,
  args: [
    "--user-data-dir=" + (await mkdtemp(resolve(".local/desktop-prize-"))),
    ...(process.env.APP_PATH ? [] : ["."]),
  ],
});
try {
  const admin = await app.firstWindow();
  await admin.getByRole("button", { name: "保存并进入", exact: true }).click();
  const errors: string[] = [];
  admin.on("pageerror", (e) => errors.push(e.message));
  await admin.locator("input[type=password]").fill("stage2026");
  await admin.locator("button.primary").click();
  await admin.locator(".workspace").waitFor();
  await admin
    .getByRole("navigation")
    .getByRole("button", { name: "中奖名单", exact: true })
    .click();
  await admin.locator(".winners-page").waitFor();
  await admin.waitForFunction(
    () =>
      [...document.querySelectorAll<HTMLImageElement>(".winner-prize img")]
        .length > 0 &&
      [
        ...document.querySelectorAll<HTMLImageElement>(".winner-prize img"),
      ].every((n) => n.complete && n.naturalWidth > 0),
  );
  assert.equal(await admin.locator(".dialog").count(), 0);
  await admin
    .getByRole("button", { name: "打开观众抽奖", exact: true })
    .click();
  const dialog = admin.locator(".dialog-lottery");
  assert.equal(
    await dialog.getByText("扫码领取观众编号", { exact: true }).count(),
    0,
  );
  await dialog.getByRole("button", { name: "奖品配置", exact: true }).click();
  // Drive the existing native file picker through a controlled fixture.
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, resolve("public/art/sea.webp"));
  await dialog.getByLabel("奖项名称", { exact: true }).fill("桌面奖品测试");
  await dialog.getByLabel("奖品名称", { exact: true }).fill("纪念礼盒");
  await dialog
    .getByRole("button", { name: "上传奖品图片", exact: true })
    .click();
  await admin.waitForFunction(() => {
    const n = document.querySelector<HTMLImageElement>(".prize-image-preview");
    return n?.complete && n.naturalWidth > 0;
  });
  await dialog.getByRole("button", { name: "保存奖品", exact: true }).click();
  await dialog.getByText("纪念礼盒", { exact: true }).waitFor();
  await admin.waitForTimeout(700);
  await admin.screenshot({ path: ".local/desktop-lottery-prizes.png" });
  await dialog.getByRole("button", { name: "现场抽奖", exact: true }).click();
  await dialog.getByLabel("本轮奖品").click();
  await admin
    .getByRole("option", { name: "桌面奖品测试 · 纪念礼盒", exact: true })
    .click();
  await dialog.getByLabel("允许往轮中奖观众再次中奖").check();
  await dialog.getByRole("button", { name: "开始抽奖", exact: true }).click();
  const stage = app.windows().find((p) => p !== admin);
  await stage.locator(".stage-lottery-prize img").waitFor();
  await stage.waitForFunction(() => {
    const n = document.querySelector<HTMLImageElement>(
      ".stage-lottery-prize img",
    );
    return n?.complete && n.naturalWidth > 0;
  });
  await dialog.getByRole("button", { name: "停止并开奖", exact: true }).click();
  await stage.getByText("恭喜以下观众中奖").waitFor();
  await stage.waitForTimeout(1200);
  await stage.screenshot({ path: ".local/desktop-lottery-prize-stage.png" });
  assert.deepEqual(errors, []);
  console.log(
    "Electron 奖品图片选择、服务器上传、图片加载、大屏开奖和顶部中奖名单检查通过",
  );
} finally {
  await app.close();
}
