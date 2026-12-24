import type { Page, WebSocketRoute } from "playwright-core";
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

// Mock every API and WebSocket so these checks never change event data.
const origin = process.env.LOCAL_ORIGIN || "http://127.0.0.1:5173";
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
const errors: string[] = [];
const context = await browser.newContext();
const submittedChoices: { choice: string }[] = [];
await context.addInitScript(() =>
  localStorage.setItem("soundstage.judge.J01", "alignment-test"),
);
await context.route("**/api/**", (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === "/api/vote") {
    submittedChoices.push(route.request().postDataJSON() as { choice: string });
    return route.fulfill({ json: { ok: true } });
  }
  const body: unknown =
    path === "/api/device"
      ? { token: "alignment-device", number: "000123" }
      : path === "/api/choice"
        ? { choice: null }
        : { webBackdrop: "" };
  return route.fulfill({ json: body });
});
const program = {
  id: "alignment",
  name: "星辰大海",
  artist: "林星野",
  order: 1,
  type: "contest",
};
const base = {
  epoch: "alignment",
  title: "校园歌手大赛",
  program,
  decimals: 1,
  dimensions: [] as unknown[],
  scale: 100,
  scoring: false,
  ends: 0,
  backdrop: "stars",
  voteUrl: "https://vote.example.com",
};
async function open(path: string, snapshot: unknown) {
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  let socket: WebSocketRoute;
  await page.routeWebSocket("**/ws*", (ws) => {
    socket = ws;
    ws.onMessage((message) => {
      const data = JSON.parse(message.toString());
      ws.send(
        JSON.stringify(data.t ? { pong: data.t, now: Date.now() } : snapshot),
      );
    });
  });
  await page.goto(origin + path);
  await page.getByRole("heading", { level: 1 }).first().waitFor();
  return { page, update: (data: unknown) => socket.send(JSON.stringify(data)) };
}
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".stage, .cover").first().waitFor();
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.effect.getComputedTiming().iterations !== Infinity)
        animation.finish();
    }
  });
}
async function centered(
  page: Page,
  selector: string,
  parent: string,
  label: string,
) {
  const geometry = await page
    .locator(selector)
    .evaluate((node, parentSelector) => {
      const box = node.getBoundingClientRect();
      const container = node.closest(parentSelector).getBoundingClientRect();
      const style = getComputedStyle(node);
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = [...range.getClientRects()];
      return {
        delta: (box.left + box.right - container.left - container.right) / 2,
        align: style.textAlign,
        lineOffsets: lines.map(
          (line, i) =>
            (line.left + line.right - box.left - box.right) / 2 -
            (i === 0 ? parseFloat(style.textIndent) / 2 : 0),
        ),
      };
    }, parent);
  assert(
    Math.abs(geometry.delta) < 1,
    `${label} 标题容器偏移 ${geometry.delta}px`,
  );
  assert.equal(geometry.align, "center", `${label} 文字应居中`);
  assert(
    geometry.lineOffsets.every((v) => Math.abs(v) < 2),
    `${label} 多行文字偏移 ${geometry.lineOffsets}`,
  );
}
try {
  let cases = 0;
  for (const role of ["vote", "judge"]) {
    const { page, update } = await open(
      "/" + role + (role === "judge" ? "?id=J01" : ""),
      base,
    );
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [390, 844],
      [430, 932],
      [768, 1024],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      for (const name of [
        "星辰大海",
        "光",
        "在这个充满希望的舞台上一起唱出我们的梦想",
        "Together We Sing Across the Stars",
      ]) {
        update({ ...base, program: { ...program, name } });
        await page
          .locator(".cover h1")
          .getByText(name, { exact: true })
          .waitFor();
        await settle(page);
        await centered(
          page,
          ".cover h1",
          ".cover",
          `${role} ${width}px ${name}`,
        );
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `${role} ${width}px 横向溢出`,
        );
        cases++;
      }
    }
    if (role === "vote") {
      await page.setViewportSize({ width: 390, height: 844 });
      update({ ...base, ends: Date.now() + 60000 });
      const uninterested = page.getByRole("button", {
        name: "不感兴趣",
        exact: true,
      });
      await uninterested.locator(".lucide-circle-minus").waitFor();
      await page.waitForFunction(() => {
        const button = document.querySelector<HTMLButtonElement>(
          ".pair button:last-child",
        );
        return button && !button.disabled;
      });
      await uninterested.click();
      await page.getByText("已成功提交", { exact: true }).waitFor();
      assert.equal(submittedChoices.at(-1)?.choice, "dislike");
      update({
        ...base,
        lottery: {
          title: "幸运奖",
          status: "finished",
          winners: ["000123"],
          prize: { name: "精美纪念礼品与演唱会门票组合套装" },
        },
      });
      await page.locator(".winner-message").waitFor();
      await settle(page);
      for (const selector of [".audience-prize", ".winner-message"]) {
        const style = await page.locator(selector).evaluate((node) => ({
          text: getComputedStyle(node).textAlign,
          content: getComputedStyle(node).justifyContent,
        }));
        assert.equal(style.text, "center");
        assert.equal(style.content, "center");
      }
      await page.screenshot({
        path: ".local/vote-alignment.png",
        fullPage: true,
      });
    } else
      await page.screenshot({
        path: ".local/judge-alignment.png",
        fullPage: true,
      });
    await page.close();
  }
  const { page, update } = await open("/stage", {
    ...base,
    scene: "ranking",
    leaders: [] as unknown[],
    rankingKind: "judge",
  });
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    for (const data of [
      { scene: "main" },
      { scene: "program" },
      { scene: "scoring", submitted: [91.2, 94.5] },
      { scene: "vote" },
      { scene: "ranking", leaders: [] as unknown[], rankingKind: "judge" },
      { scene: "ranking", leaders: [] as unknown[], rankingKind: "popular" },
      {
        scene: "award",
        award: { id: "gold", title: "冠军", rows: [] as unknown[] },
      },
      { scene: "lottery", lottery: null as unknown },
    ]) {
      update({ ...base, ...data });
      await page.locator(".overlay." + data.scene).waitFor();
      await settle(page);
      await centered(
        page,
        ".overlay h1",
        data.scene === "vote" ? ".audience > div" : ".stage",
        `stage ${data.scene} ${width}px`,
      );
      if (data.scene === "lottery") {
        await page.locator(".lottery-entry .qr").waitFor();
        const offset = await page
          .locator(".lottery-entry .qr")
          .evaluate((node) => {
            const image = node.getBoundingClientRect();
            const screen = node.closest(".stage").getBoundingClientRect();
            return (image.left + image.right - screen.left - screen.right) / 2;
          });
        assert(Math.abs(offset) < 1, `抽奖二维码偏移 ${offset}px`);
      }
      if (data.scene === "vote") {
        const padding = await page.locator(".audience").evaluate((node) => {
          const content = node.getBoundingClientRect();
          const stage = node.closest(".stage").getBoundingClientRect();
          return (
            Math.min(content.left - stage.left, stage.right - content.right) /
            stage.width
          );
        });
        assert(padding >= 0.099, "投票双栏页面两侧至少保留 10% 边距");
      }
      cases++;
    }
  }
  // Portrait layouts keep the requested left-hand title alignment.
  update({ ...base, scene: "program", photo: "sea" });
  await page.locator(".with-photo .program-copy h1").waitFor();
  assert.equal(
    await page
      .locator(".program-copy h1")
      .evaluate((node) => getComputedStyle(node).textAlign),
    "left",
  );
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    for (const kind of ["judge", "popular"]) {
      update({
        ...base,
        scene: "ranking",
        rankingKind: kind,
        leaders: [1, 2, 3, 4, 12].map((rank, i) => ({
          id: `rank-${i}`,
          rank,
          name: "星辰大海",
          artist: "选手" + rank,
          value: 95 - i,
          photo: "sea",
        })),
      });
      await page.locator(".rank-number").first().waitFor();
      await settle(page);
      const columns = await page.locator(".rank-number").evaluateAll((nodes) =>
        nodes.map((node) => ({
          left: node.getBoundingClientRect().left,
          right: node.getBoundingClientRect().right,
        })),
      );
      assert.equal(columns.length, 5);
      assert(
        Math.max(...columns.map((v) => v.left)) -
          Math.min(...columns.map((v) => v.left)) <
          1,
        "有无奖杯的名次数字左侧对齐",
      );
      assert(
        Math.max(...columns.map((v) => v.right)) -
          Math.min(...columns.map((v) => v.right)) <
          1,
        "有无奖杯的名次数字右侧对齐",
      );
      assert.equal(await page.locator(".rank-icon").count(), 5);
      assert.equal(
        await page.locator(".rank-trophy").count(),
        kind === "judge" ? 3 : 1,
      );
      await page.screenshot({ path: `.local/ranking-${kind}-${width}.png` });
      cases++;
    }
    for (const scene of ["program", "score", "scoring", "award"]) {
      update({
        ...base,
        scene,
        photo: "sea",
        reveal: true,
        avg: 94.6,
        award: {
          id: "gold-photo",
          title: "冠军",
          rows: [
            {
              id: "photo-test",
              artist: "林星野",
              name: "星辰大海",
              photo: "sea",
            },
          ],
        },
      });
      const photo = page.locator(
        scene === "award" ? ".award-winners img" : ".contestant-photo",
      );
      await photo.waitFor();
      const css = await photo.evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          border: style.borderTopWidth,
          radius: style.borderRadius,
          shadow: style.boxShadow,
          filter: style.filter,
          fit: style.objectFit,
        };
      });
      assert.equal(css.border, "0px");
      assert.equal(css.radius, "0px");
      assert.equal(css.shadow, "none");
      assert(css.filter.includes("drop-shadow"));
      assert.equal(css.fit, "contain");
      if (scene !== "award") {
        await settle(page);
        const bounds = await photo.evaluate((node) => {
          const photo = node.getBoundingClientRect();
          const stage = node.closest(".stage").getBoundingClientRect();
          const copy = node.parentElement
            .querySelector(".program-copy, .score-copy")
            .getBoundingClientRect();
          return {
            ratio: photo.height / stage.height,
            bottom: photo.bottom - stage.bottom,
            gap: photo.left - copy.right,
            position: getComputedStyle(node).objectPosition,
          };
        });
        assert(
          Math.abs(bounds.ratio - 0.8) < 0.001,
          "选手照片高度为背投的 80%",
        );
        assert(Math.abs(bounds.bottom) < 1, "选手照片与背投底部对齐");
        assert(bounds.gap > 0, "照片与左侧文字不重叠");
        assert.equal(bounds.position, "50% 100%");
      }
      if (scene === "score") {
        const score = page.locator(".final-score-value");
        await score.waitFor();
        assert.equal(
          await score.evaluate((node) => getComputedStyle(node).animationName),
          "final-score-reveal",
        );
        await page.waitForFunction(
          () =>
            document.querySelector(".final-score-value")?.textContent ===
            "94.6",
        );
        const sizes = await page.locator(".score-copy").evaluate((node) => ({
          label: parseFloat(
            getComputedStyle(node.querySelector("small")).fontSize,
          ),
          title: parseFloat(
            getComputedStyle(node.querySelector(".score-program")).fontSize,
          ),
          stage: node.closest(".stage").getBoundingClientRect().width,
        }));
        assert(
          sizes.label / sizes.stage >= 0.0259 &&
            sizes.title / sizes.stage >= 0.0319,
        );
        await page.screenshot({ path: `.local/score-reveal-${width}.png` });
      }
      cases++;
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  update({ ...base, scene: "score", reveal: true, avg: 88.8 });
  await page.waitForFunction(
    () => document.querySelector(".final-score-value")?.textContent === "88.8",
  );
  assert.equal(
    await page
      .locator(".final-score-value")
      .evaluate((node) => getComputedStyle(node).animationName),
    "none",
  );
  cases++;
  await page.close();
  assert.deepEqual(errors, []);
  console.log(
    `${cases} 项居中布局检查通过，含观众端、评委端、透明照片样式、揭晓动画和奖杯排名对齐，未连接真实 API`,
  );
} finally {
  await browser.close();
}
