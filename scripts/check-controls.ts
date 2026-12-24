import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright-core";
const origin = process.env.LOCAL_ORIGIN || "http://127.0.0.1:5173";
const fixtures = JSON.parse(
  gunzipSync(readFileSync("tests/fixtures/go-compat.json.gz")).toString(),
);
const snapshot = fixtures.views.find(
  (v: { role: string }) => v.role === "admin",
).result;
Object.assign(snapshot, {
  now: Date.now(),
  reveal: false,
  pendingCount: 0,
  pendingIds: {},
  lottery: null,
});
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/usr/bin/chromium",
      "/usr/bin/google-chrome",
    ].find(existsSync),
});
mkdirSync(".local", { recursive: true });
try {
  const context = await browser.newContext();
  await context.addInitScript(() =>
    localStorage.setItem("soundstage.admin.", "controls-test"),
  );
  const errors: string[] = [];
  await context.route("**/api/**", (route) => {
    assert.notEqual(
      new URL(route.request().url()).pathname,
      "/api/control",
      "布局回归不能修改比赛数据",
    );
    return route.fulfill({ json: { webBackdrop: "" } });
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.routeWebSocket("**/ws*", (ws) =>
    ws.onMessage((message) => {
      const data = JSON.parse(message.toString());
      ws.send(
        JSON.stringify(data.t ? { pong: data.t, now: Date.now() } : snapshot),
      );
    }),
  );
  await page.goto(origin);
  await page.locator(".workspace").waitFor();
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1280, 800],
    [1100, 730],
  ]) {
    await page.setViewportSize({ width, height });
    const manual = page.getByRole("button", { name: "手动录分", exact: true });
    const manage = page.getByRole("button", { name: "管理评委", exact: false });
    for (const button of [manual, manage]) {
      assert(
        await button.evaluate((node) =>
          node.classList.contains("ant-btn-default"),
        ),
      );
      assert((await button.boundingBox()).height >= 40);
    }
    const nav = page
      .getByRole("navigation")
      .getByRole("button", { name: "评委管理", exact: true });
    await page.mouse.move(0, 0);
    const navBefore = await nav.boundingBox();
    await nav.hover();
    await page.waitForTimeout(220);
    const style = await nav.evaluate((node) => {
      const css = getComputedStyle(node);
      return {
        background: css.backgroundColor,
        shadow: css.boxShadow,
        border: css.borderTopColor,
      };
    });
    assert(
      Math.abs((await nav.boundingBox()).width - navBefore.width) < 0.1,
      "顶部菜单悬停宽度保持一致",
    );
    assert.equal(style.background, "rgba(0, 0, 0, 0)");
    assert.equal(style.shadow, "none");
    assert.equal(style.border, "rgba(0, 0, 0, 0)");
    assert.equal(await page.locator(".playlist > .add").count(), 0);
    assert.equal(
      await page
        .locator(".choices")
        .getByRole("button", { name: "观众投票倒计时", exact: true })
        .count(),
      1,
    );
    assert.equal(
      await page
        .locator(".scenes .choices")
        .getByRole("button", { name: "待机", exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page
        .locator(".scene-tools")
        .getByRole("button", { name: "待机", exact: true })
        .count(),
      1,
    );
    assert.equal(
      await page
        .locator(".scene-tools")
        .getByRole("button", { name: "播放音效", exact: true })
        .count(),
      1,
    );
    assert.equal(await page.locator(".output .ant-btn-default").count(), 3);
    assert.equal(
      await page.locator(".preview .buttons .ant-btn-link").count(),
      2,
    );
    assert.equal(
      await page.locator(".shell > footer .ant-btn-link").count(),
      1,
    );
    await page
      .locator(".scene-tools")
      .getByRole("button", { name: "播放音效", exact: true })
      .click();
    await page.locator(".dialog-sounds").waitFor();
    await page
      .getByRole("button", { name: "关闭音效面板", exact: true })
      .click();
    await page.getByRole("button", { name: "观众抽奖", exact: true }).click();
    const dialog = page.locator(".dialog-lottery");
    await dialog.waitFor();
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        if (animation.effect.getComputedTiming().iterations !== Infinity)
          animation.finish();
      }
    });
    await page.waitForTimeout(350);
    const join = dialog.locator(".lottery-join .qr");
    await join.waitFor();
    const delta = await join.evaluate((node) => {
      const a = node.getBoundingClientRect(),
        b = node.parentElement.getBoundingClientRect();
      return (a.left + a.right - b.left - b.right) / 2;
    });
    assert(Math.abs(delta) < 1, "控制台抽奖二维码在所属区域居中");
    const show = dialog.getByRole("button", {
      name: "显示抽奖画面",
      exact: true,
    });
    assert(
      await show.evaluate((node) => node.classList.contains("ant-btn-primary")),
    );
    assert((await show.boundingBox()).height >= 42);
    const padding = await dialog
      .locator(".body")
      .evaluate((node) => parseFloat(getComputedStyle(node).paddingLeft));
    assert(padding >= 24);
    await page.waitForTimeout(300);
    if (width === 1440) {
      await page.screenshot({ path: ".local/controls-lottery.png" });
    }
    await page.keyboard.press("Escape");
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "比赛设置", exact: true })
      .click();
    await page.locator(".settings-columns").waitFor();
    assert(
      await page
        .locator(".settings-columns")
        .evaluate((node) => parseFloat(getComputedStyle(node).columnGap) >= 32),
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `控制台 ${width}px 横向溢出`,
    );
    await page.waitForTimeout(350);
    assert.equal(
      await page
        .locator(".settings-columns")
        .evaluate(
          (n) => getComputedStyle(n).gridTemplateColumns.split(" ").length,
        ),
      3,
    );
    assert.equal(await page.locator(".main-label-field").count(), 3);
    assert.equal(
      await page.locator(".settings-columns .gallery .ant-btn-primary").count(),
      0,
    );
    if (width === 1440)
      await page.screenshot({ path: ".local/controls-settings.png" });
    await page.keyboard.press("Escape");
    const footerLayout = await page
      .locator(".shell > footer")
      .evaluate((node) => {
        const footer = node.getBoundingClientRect();
        const button = node.querySelector("button").getBoundingClientRect();
        return {
          footer: { top: footer.top, bottom: footer.bottom },
          button: { top: button.top, bottom: button.bottom },
          height: innerHeight,
        };
      });
    assert(
      footerLayout.button.top >= footerLayout.footer.top &&
        footerLayout.button.bottom <= footerLayout.footer.bottom &&
        footerLayout.footer.bottom <= footerLayout.height + 1,
      `控制台 ${width}px 底部按钮应完整显示 ${JSON.stringify(footerLayout)}`,
    );
    await page.screenshot({ path: `.local/controls-${width}.png` });
  }
  // Copy feedback must remain sharp and above the modal's frosted backdrop.
  await page.evaluate(`Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { writeText: async () => {} }
  })`);
  await page
    .getByRole("button", { name: "副屏与投票入口", exact: true })
    .click();
  await page.locator(".dialog-side .entry").first().waitFor();
  for (const entry of await page.locator(".dialog-side .entry").all()) {
    await entry.getByRole("button", { name: "复制链接", exact: true }).click();
    const toast = page.getByRole("alert").filter({ hasText: "链接已复制" });
    await toast.waitFor();
    const layers = await toast.evaluate((node) => {
      const modal = document.querySelector(".ant-modal-wrap");
      const rect = node.getBoundingClientRect();
      // Temporarily enable hit testing to verify actual painted stacking order.
      const original = (node as HTMLElement).style.pointerEvents;
      (node as HTMLElement).style.pointerEvents = "auto";
      const top = document.elementFromPoint(
        rect.x + rect.width / 2,
        rect.y + rect.height / 2,
      );
      (node as HTMLElement).style.pointerEvents = original;
      return {
        portaled: node.parentElement === document.body,
        above:
          Number(getComputedStyle(node).zIndex) >
          Number(getComputedStyle(modal).zIndex),
        sharp: !node.closest(".ant-modal-wrap, .shell"),
        top: top === node || node.contains(top),
        passthrough: getComputedStyle(node).pointerEvents === "none",
      };
    });
    assert(Object.values(layers).every(Boolean), JSON.stringify(layers));
  }
  await page.screenshot({ path: ".local/copy-toast-dialog.png" });
  await page.keyboard.press("Escape");
  await page.locator(".dialog-side").waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.log(
    "4 种控制台尺寸通过，涵盖基础按钮、Primary 按钮、菜单悬停宽度、抽奖二维码、音效入口、三栏设置和弹窗复制提示层级，未修改比赛数据",
  );
} finally {
  await browser.close();
}
