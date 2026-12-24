import type { Page, WebSocketRoute } from "playwright-core";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
const origin = process.env.LOCAL_ORIGIN || "http://127.0.0.1:15173";
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/usr/bin/chromium",
    ].find(existsSync),
});
const errors: string[] = [];
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
context.on("page", (page) =>
  page.on("pageerror", (e) => errors.push(e.message)),
);
mkdirSync(".local", { recursive: true });
const pause = (page: Page) => page.waitForTimeout(200);
try {
  const admin = await context.newPage();
  await admin.goto(origin);
  await admin.locator(".workspace").waitFor();
  await admin.getByRole("button", { name: "观众抽奖", exact: true }).click();
  const dialog = admin.locator(".dialog-lottery");
  await dialog.waitFor();
  assert.equal(
    await dialog.getByText("扫码领取观众编号", { exact: true }).count(),
    0,
  );
  await dialog.getByRole("button", { name: "奖品配置", exact: true }).click();
  await dialog.getByLabel("奖项名称", { exact: true }).fill("现场幸运奖");
  await dialog.getByLabel("奖品名称", { exact: true }).fill("无线耳机");
  await dialog.getByLabel("默认每轮人数").fill("2");
  await dialog.locator("input[type=file]").setInputFiles("public/art/sea.webp");
  await dialog.locator(".prize-image-preview").waitFor();
  await dialog.getByRole("button", { name: "保存奖品", exact: true }).click();
  await dialog.locator(".prize-library-item").waitFor();
  await admin.reload();
  await admin.locator(".workspace").waitFor();
  await admin.getByRole("button", { name: "观众抽奖", exact: true }).click();
  await dialog.locator(".prize-selected img").waitFor();
  await admin.screenshot({ path: ".local/lottery-configured-prize.png" });
  const contexts = [];
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [430, 932],
  ]) {
    const c = await browser.newContext({ viewport: { width, height } });
    contexts.push(c);
    const p = await c.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(origin + "/vote");
    const ticket = p.locator(".audience-ticket strong");
    await p.waitForFunction(() =>
      /^\d{6,}$/.test(
        document.querySelector(".audience-ticket strong")?.textContent || "",
      ),
    );
    const number = await ticket.textContent();
    const token = await p.evaluate(() =>
      localStorage.getItem("soundstage.vote."),
    );
    await p.reload();
    await p.getByText(number, { exact: true }).waitFor();
    assert.equal(
      await p.evaluate(() => localStorage.getItem("soundstage.vote.")),
      token,
    );
    assert(
      await p.evaluate(() => document.body.scrollWidth <= innerWidth),
      "投票页移动端宽度",
    );
    await p.waitForTimeout(750);
    await p.screenshot({
      path: `.local/lottery-mobile-${width}.png`,
      fullPage: true,
    });
    const tab = await c.newPage();
    await tab.goto(origin + "/vote");
    await tab.getByText(number, { exact: true }).waitFor();
    await tab.close();
  }
  await admin.waitForFunction(
    () =>
      document.querySelector(".lottery-summary strong")?.textContent === "3",
  );
  const stage = await context.newPage();
  await stage.setViewportSize({ width: 1920, height: 1080 });
  await stage.goto(origin + "/stage");
  assert.equal(
    (await dialog.locator(".prize-selected").innerText()) === "",
    false,
  );
  await dialog.getByLabel("本轮人数").fill("2");
  await dialog.getByRole("button", { name: "开始抽奖", exact: true }).click();
  await stage.locator(".lottery-stage.drawing").waitFor();
  await stage.locator(".stage-lottery-prize img").waitFor();
  assert(
    await stage
      .locator(".stage-lottery-prize img")
      .evaluate((n: HTMLImageElement) => n.complete && n.naturalWidth > 0),
  );
  assert.equal(await dialog.locator(".lottery-result b").count(), 0);
  await stage.waitForTimeout(1000);
  await stage.screenshot({ path: ".local/lottery-drawing.png" });
  await admin.keyboard.press("Escape");
  await admin.getByRole("button", { name: "观众抽奖", exact: true }).click();
  await dialog.getByRole("button", { name: "停止并开奖", exact: true }).click();
  await stage.getByText("恭喜以下观众中奖").waitFor();
  await admin.waitForFunction(
    () => document.querySelectorAll(".lottery-result b").length === 2,
  );
  const winners = await dialog.locator(".lottery-result b").allTextContents();
  assert.equal(new Set(winners).size, 2);
  for (const c of contexts) {
    const p = c.pages()[0];
    const number = await p.locator(".audience-ticket strong").textContent();
    await p
      .getByText(
        winners.includes(number)
          ? "恭喜您获得「现场幸运奖」！请凭此编号领奖"
          : "「现场幸运奖」已开奖，请关注后续抽奖",
      )
      .waitFor();
  }
  assert.deepEqual(
    await stage.locator(".lottery-numbers strong").allTextContents(),
    winners,
  );
  await stage.waitForTimeout(1000);
  await stage.screenshot({ path: ".local/lottery-winners.png" });
  await admin.screenshot({ path: ".local/lottery-console.png" });
  await admin.keyboard.press("Escape");
  await admin
    .getByRole("navigation")
    .getByRole("button", { name: "中奖名单", exact: true })
    .click();
  await admin.locator(".winners-page").waitFor();
  assert.equal(await admin.locator(".dialog").count(), 0);
  assert.equal(await admin.locator(".winners-table tbody tr").count(), 2);
  await admin.getByLabel("搜索中奖名单").fill(winners[0]);
  assert.equal(await admin.locator(".winners-table tbody tr").count(), 1);
  await admin.getByLabel("搜索中奖名单").fill("不存在的奖品");
  await admin.getByText("没有匹配的中奖记录").waitFor();
  await admin.getByLabel("搜索中奖名单").fill("");
  await admin.waitForTimeout(650);
  await admin.screenshot({ path: ".local/lottery-winners-page.png" });
  const downloadEvent = admin.waitForEvent("download");
  await admin.getByRole("button", { name: "导出中奖 CSV" }).click();
  assert((await downloadEvent).suggestedFilename().endsWith("lottery.csv"));
  await admin
    .getByRole("button", { name: "打开观众抽奖", exact: true })
    .click();
  await dialog.getByLabel("本轮人数").fill("1");
  await dialog.getByRole("button", { name: "开始抽奖", exact: true }).click();
  await dialog.getByRole("button", { name: "停止并开奖", exact: true }).click();
  await admin.waitForFunction(() =>
    document
      .querySelector(".lottery-current h3")
      ?.textContent.includes("已开奖"),
  );
  assert.equal(await dialog.locator(".lottery-result b").count(), 1);
  assert(
    !winners.includes(await dialog.locator(".lottery-result b").textContent()),
  );
  await dialog.getByLabel("允许往轮中奖观众再次中奖").check();
  await dialog.getByRole("button", { name: "开始抽奖", exact: true }).click();
  await dialog.getByRole("button", { name: "取消本轮", exact: true }).click();
  await dialog
    .getByRole("button", { name: "确认取消本轮", exact: true })
    .click();
  await stage.getByText("扫码领取您的专属观众编号").waitFor();
  assert.equal(await dialog.locator(".lottery-history").count(), 0);
  await admin.keyboard.press("Escape");
  for (const [width, height] of [
    [1024, 720],
    [1100, 730],
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ]) {
    await admin.setViewportSize({ width, height });
    await pause(admin);
    assert(
      await admin.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth &&
          document.body.scrollHeight <= innerHeight + 2,
      ),
      `控制台 ${width} × ${height} 溢出`,
    );
  }
  await admin
    .getByRole("navigation")
    .getByRole("button", { name: "现场控制", exact: true })
    .click();
  await admin.getByRole("button", { name: "观众抽奖", exact: true }).click();
  await dialog.getByRole("button", { name: "奖品配置", exact: true }).click();
  await dialog.getByRole("button", { name: "编辑", exact: true }).click();
  await dialog.getByLabel("奖品名称", { exact: true }).fill("蓝牙音箱");
  await dialog.getByRole("button", { name: "保存奖品", exact: true }).click();
  await admin.keyboard.press("Escape");
  await admin
    .getByRole("navigation")
    .getByRole("button", { name: "中奖名单", exact: true })
    .click();
  assert.equal(
    await admin.locator(".winner-prize span").first().textContent(),
    "无线耳机",
  );
  assert.equal(await admin.locator(".winners-table tbody tr").count(), 3);
  assert.deepEqual(errors, []);
  console.log(
    "编号跨刷新及标签页恢复、320–430px 手机布局、抽奖开奖、排除已中奖者、取消、CSV 和控制台布局检查通过",
  );
} finally {
  await browser.close();
}
