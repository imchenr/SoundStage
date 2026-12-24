import type { Page, WebSocketRoute } from "playwright-core";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const url = process.env.LOCAL_ORIGIN || "http://127.0.0.1:5173";
const exe =
  process.env.CHROME_PATH ||
  [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
mkdirSync(".local", { recursive: true });
const errors: string[] = [];
async function open(path: string, width = 390, height = 844) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(7000);
  await page.goto(url + path);
  return page;
}
try {
  const admin = await open("/", 1440, 900);
  await admin.locator(".workspace").waitFor();
  await admin.evaluate(() => document.fonts.ready);
  await admin.screenshot({ path: ".local/console.png" });
  for (const name of ["节目管理", "评委管理", "排名与导出", "比赛设置"]) {
    await admin.getByRole("navigation").getByText(name).click();
    await admin.locator(".dialog").waitFor();
    await admin.keyboard.press("Escape");
  }
  await admin.getByRole("navigation").getByText("比赛设置").click();
  await admin
    .getByRole("button", { name: "打开颁奖画面与配置", exact: true })
    .click();
  await admin.locator(".dialog-awards .award-preview").first().waitFor();
  await admin
    .locator(".dialog-awards")
    .getByRole("button", { name: "奖项配置", exact: true })
    .click();
  await admin.locator(".award-config").first().waitFor();
  await admin.keyboard.press("Escape");
  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
    [1536, 864],
    [1100, 730],
    [1920, 1080],
  ]) {
    await admin.setViewportSize({ width, height });
    const { x, y } = await admin.evaluate(() => ({
      x: document.body.scrollWidth,
      y: document.body.scrollHeight,
    }));
    assert(x <= width && y <= height + 2, "控制台溢出 " + [x, y]);
  }
  for (const path of ["/stage", "/side"]) {
    const page = await open(path, 1280, 720);
    await page.locator(".stage").waitFor();
    await page.screenshot({ path: ".local/" + path.slice(1) + ".png" });
  }
  const judge = await open("/judge?id=J01");
  await judge.locator("input[type=password]").fill("judge2026");
  await judge.getByText("登录", { exact: true }).click();
  const audience = await open("/vote");
  await admin.waitForFunction(
    () => Number(document.querySelector(".audience-online b")?.textContent) > 0,
  );
  for (const [page, key] of [
    [judge, "judge"],
    [audience, "vote"],
  ] as [Page, string][]) {
    await page.locator(".cover").waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: ".local/" + key + ".png" });
  }
  for (const page of [judge, audience]) {
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [390, 844],
      [430, 932],
      [768, 1024],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "移动端不应横向溢出",
      );
      const buttons = await page
        .locator(".card button")
        .evaluateAll((nodes) =>
          nodes.map((n) => n.getBoundingClientRect().height),
        );
      assert(
        buttons.every((h) => h >= 44),
        "移动端按钮需适合触控",
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  if (process.env.UI_FLOW === "1") {
    const press = (name: string) =>
      admin.getByRole("button", { name, exact: true }).first().click();
    await press("添加节目");
    await admin.locator("input[name=name]").fill("返场");
    await admin.locator("input[name=artist]").fill("全体选手");
    await admin.locator(".dialog-edit .ant-select").click();
    await admin.getByRole("option", { name: "中场表演", exact: true }).click();
    await press("保存节目");
    await admin
      .locator(".dialog-programs")
      .getByText("返场", { exact: true })
      .waitFor();
    await admin.keyboard.press("Escape");
    await press("评委管理");
    await press("添加评委");
    await admin.locator("input[name=id]").fill("J06");
    await admin.locator("input[name=name]").fill("新增评委");
    await admin.locator("input[name=password]").fill("newjudge2026");
    await press("保存评委");
    await admin.getByText("J06", { exact: false }).waitFor();
    await press("二维码");
    await admin.locator("img.qr").waitFor();
    await admin.keyboard.press("Escape");
    await admin.locator(".current header button").click();
    await admin
      .getByText("上传选手照片", { exact: true })
      .locator("input")
      .setInputFiles(resolve("public/art/dawn.webp"));
    await admin.waitForTimeout(250);
    await press("保存节目");
    await admin.locator(".dialog-programs .list-photo").waitFor();
    await admin.keyboard.press("Escape");
    await admin.locator(".shade").waitFor({ state: "hidden" });
    const toggle = (label: string) =>
      admin.getByRole("switch", { name: label }).click();
    await press("评分中");
    const stage = await open("/stage", 1280, 720);
    await stage.locator(".score-orbit").waitFor();
    await judge.locator("input[name=part]:enabled").fill("92.3");
    await toggle("观众投票");
    await audience.getByRole("button", { name: "喜欢", exact: true }).click();
    await audience.getByText("已投票", { exact: true }).waitFor();
    assert.equal(
      await admin
        .getByRole("switch", { name: "评委评分", exact: true })
        .count(),
      0,
    );
    await judge.getByText("提交评分").click();
    await judge.getByRole("button", { name: "取消并重新评分" }).waitFor();
    assert.equal(
      await admin.locator(".judges").getByText("92.3 分").count(),
      0,
    );
    assert.equal(await stage.locator(".orbit-value").count(), 0);
    await judge.getByRole("button", { name: "取消并重新评分" }).click();
    await judge.locator("input[name=part]:enabled").fill("92.3");
    await judge.getByText("提交评分").click();
    await admin
      .locator(".judges")
      .getByText("92.3 分")
      .waitFor({ timeout: 15000 });
    await stage
      .locator(".orbit-value")
      .getByText("92.3", { exact: true })
      .waitFor();
    assert.equal(await stage.locator(".final-score").count(), 0);
    assert.equal(await admin.locator(".judges .face").count(), 0);
    await stage.screenshot({ path: ".local/scoring-orbit.png" });
    await judge.reload();
    await judge.getByText("已锁定").waitFor();
    await audience.reload();
    await audience.getByText("已投票", { exact: true }).waitFor();
    await press("分数揭晓");
    await admin.locator(".dialog-reveal").waitFor();
    assert.equal(await admin.locator(".dialog-results").count(), 0);
    await admin
      .locator(".dialog-reveal")
      .getByText("公布分数", { exact: true })
      .click();
    await admin
      .locator(".dialog-confirm")
      .getByRole("button", { name: "确认", exact: true })
      .click();
    await stage
      .locator(".final-score strong")
      .getByText("92.3", { exact: true })
      .waitFor();
    assert.equal(await stage.locator(".score-orbit").count(), 0);
    await stage.screenshot({ path: ".local/scoring-final.png" });
    await admin.locator(".score strong").waitFor();
    await press("排名与导出");
    const dl = admin.waitForEvent("download");
    await press("成绩 CSV");
    assert.match((await dl).suggestedFilename(), /scores.csv$/);
    await admin.getByText("人气投票排名", { exact: true }).click();
    await admin
      .getByRole("button", { name: "管理与修改票数", exact: true })
      .click();
    const voteRow = admin
      .locator(".dialog-votes tr")
      .filter({ hasText: "林星野" });
    await voteRow
      .getByRole("button", { name: "修改票数", exact: true })
      .click();
    await admin.getByLabel("喜欢票数", { exact: true }).fill("256");
    await admin.getByLabel("不感兴趣票数", { exact: true }).fill("3");
    await admin.getByRole("button", { name: "保存票数", exact: true }).click();
    await admin
      .locator(".dialog-votes tr")
      .filter({ hasText: "林星野" })
      .getByText("256", { exact: true })
      .waitFor();
    await admin.keyboard.press("Escape");
    if (
      (await admin
        .getByRole("switch", { name: "观众投票", exact: true })
        .getAttribute("aria-checked")) === "true"
    )
      await toggle("观众投票");
    await admin
      .getByRole("button", { name: "观众投票 排名", exact: true })
      .click();
    await admin
      .locator(".dialog-results")
      .getByRole("button", { name: "公布当前排名", exact: true })
      .click();
    await stage
      .locator(".leaders strong")
      .getByText("256 票", { exact: true })
      .waitFor();
    await stage.screenshot({ path: ".local/popularity-votes.png" });
    await admin.getByRole("switch", { name: "公布排名", exact: true }).click();
    await admin
      .getByRole("button", { name: "评委评分 排名", exact: true })
      .click();
    await admin
      .locator(".dialog-results .ranking-kinds .on")
      .getByText("评委评分排名", { exact: true })
      .waitFor();
    await admin
      .locator(".dialog-results tbody")
      .getByText("林星野", { exact: true })
      .waitFor();
    await admin.keyboard.press("Escape");
    if (
      (await admin
        .getByRole("switch", { name: "观众投票", exact: true })
        .getAttribute("aria-checked")) === "true"
    )
      await toggle("观众投票");
    await press("观众投票倒计时");
    await stage.locator(".audience .qr").waitFor();
    await stage.waitForTimeout(700);
    const heading = await stage.locator(".audience h1").evaluate((e) => ({
      height: e.getBoundingClientRect().height,
      line: parseFloat(getComputedStyle(e).lineHeight),
      width: e.getBoundingClientRect().width,
      scroll: e.scrollWidth,
    }));
    assert(
      heading.height <= heading.line + 2 && heading.scroll <= heading.width + 2,
      "投票状态文案必须单行",
    );
    assert.equal(await stage.locator(".audience b").count(), 0);
    await stage.screenshot({ path: ".local/vote-waiting.png" });
    await press("比赛设置");
    for (const [label, value] of [
      ["左上角", "主办单位"],
      ["右上角", "年度歌唱比赛"],
      ["底部", "音乐让我们相聚"],
    ])
      await admin.getByLabel(label, { exact: true }).fill(value);
    const cols = await admin
      .locator(".settings-columns > div")
      .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().x));
    assert(cols[1] > cols[0], "比赛设置需要双列");
    await admin
      .getByLabel("展示前 N 名（0 为全部）", { exact: true })
      .fill("0");
    for (const label of [
      "左上角图片",
      "右上角图片",
      "底部图片",
      "上传网页背景",
    ]) {
      await admin
        .getByLabel(label, { exact: true })
        .setInputFiles(resolve("public/art/sea.webp"));
      await admin.waitForTimeout(200);
    }
    await press("保存设置");
    await press("主页面");
    await stage
      .locator(".main-left")
      .getByText("主办单位", { exact: true })
      .waitFor();
    const side = await open("/side", 1280, 720);
    await side
      .locator(".main-bottom")
      .getByText("音乐让我们相聚", { exact: true })
      .waitFor();
    for (const page of [stage, side]) {
      for (const part of ["main-left", "main-right", "main-bottom"]) {
        await page.waitForFunction(
          (part) =>
            document.querySelector<HTMLImageElement>("." + part + " img")
              ?.naturalWidth > 0,
          part,
        );
      }
    }
    await audience.reload();
    await audience.locator(".web-backdrop img.contain").waitFor();
    assert.equal(
      await audience
        .locator(".web-backdrop img.contain")
        .evaluate((e) => getComputedStyle(e).objectFit),
      "contain",
    );
    assert.equal(await audience.locator(".web-backdrop .ambient").count(), 1);
    await audience.screenshot({ path: ".local/vote-server-background.png" });
    // Close the reveal switch before operator correction.
    if (
      (await admin
        .getByRole("switch", { name: "公布分数", exact: true })
        .getAttribute("aria-checked")) === "true"
    )
      await toggle("公布分数");
    await press("手动录分");
    await admin.locator(".dialog-manualScore input[type=number]").fill("95.6");
    await admin.locator(".dialog-manualScore input[type=checkbox]").check();
    await press("确认录入");
    await admin
      .locator(".judges")
      .getByText("95.6 分", { exact: true })
      .waitFor();
    await judge.getByText("已提交 95.6 分", { exact: true }).waitFor();
    await press("手动录分");
    await admin.locator(".dialog-manualScore input[type=number]").fill("92.3");
    await admin.locator(".dialog-manualScore input[type=checkbox]").check();
    await press("确认录入");
    await press("主页面");
    await stage.screenshot({ path: ".local/main-configured.png" });
    await press("颁奖画面");
    await admin
      .locator(".dialog-awards")
      .getByRole("button", { name: "奖项配置", exact: true })
      .click();
    const collective = admin
      .locator(".award-config")
      .filter({ has: admin.locator('input[value="集体奖"]') });
    await collective.locator("textarea").fill("最佳组织奖一班\n最佳组织奖二班");
    await admin
      .getByRole("button", { name: "保存奖项配置", exact: true })
      .click();
    await admin
      .getByRole("button", { name: "展示集体奖", exact: true })
      .click();
    await stage
      .locator(".award-stage h2")
      .getByText("最佳组织奖一班", { exact: true })
      .waitFor();
    await stage.screenshot({ path: ".local/award-collective.png" });
    await press("颁奖画面");
    await admin
      .getByRole("button", { name: "展示最佳人气奖", exact: true })
      .click();
    await stage
      .locator(".award-stage h2")
      .getByText("林星野", { exact: true })
      .waitFor();
    assert.equal(await stage.locator(".award-stage small").count(), 0);
    await stage.waitForFunction(
      () =>
        document.querySelector<HTMLImageElement>(".award-winners img")
          ?.naturalWidth > 0,
    );
    await side.locator(".main-left img").waitFor();
    assert.equal(await side.locator(".award-stage").count(), 0);
    await stage.screenshot({ path: ".local/award-popular.png" });
    await press("主页面");
    await admin.locator(".mode").click();
    await press("切换到正式模式");
    await admin.getByText("暂无节目").waitFor();
    await admin.locator(".mode").click();
    await press("切换到彩排模式");
    await stage
      .locator(".main-left")
      .getByText("主办单位", { exact: true })
      .waitFor();
  }
  assert.deepEqual(errors, []);
  console.log("控制台、背投、副屏、评委、观众页面检查通过");
} finally {
  await browser.close();
}
