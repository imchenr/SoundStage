import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { chromium, type Page, type WebSocketRoute } from "playwright-core";

// All API requests and WebSocket snapshots are isolated from real event data.
const origin = process.env.LOCAL_ORIGIN || "http://127.0.0.1:5173";
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
const fixture = JSON.parse(
  gunzipSync(readFileSync("tests/fixtures/go-compat.json.gz")).toString(),
);
const base = fixture.views.find(
  (v: { role: string }) => v.role === "admin",
).result;
Object.assign(base, {
  now: Date.now(),
  ends: 0,
  reveal: false,
  pendingCount: 0,
  pendingIds: {},
  scene: "program",
  mainTitle: "年度音乐盛典",
  backgroundEffect: "glow",
  lottery: null,
});
const image = "server:11111111-1111-4111-8111-111111111111.png";
const requests: any[] = [];
const errors: string[] = [];
mkdirSync(".local/stage-updates", { recursive: true });
const context = await browser.newContext();
await context.addInitScript(() =>
  localStorage.setItem("soundstage.admin.", "stage-updates-test"),
);
await context.route("**/api/**", async (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === "/api/control") requests.push(route.request().postDataJSON());
  await route.fulfill({
    json:
      path === "/api/media" ? { media: image } : { ok: true, webBackdrop: "" },
  });
});
await context.route("**/media/**", (route) =>
  route.fulfill({
    contentType: "image/webp",
    body: readFileSync("public/art/sea.webp"),
  }),
);

async function open(path: string, data: any, width = 1440, height = 900) {
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.setViewportSize({ width, height });
  page.on("pageerror", (error) => errors.push(error.message));
  let socket: WebSocketRoute;
  await page.routeWebSocket("**/ws*", (ws) => {
    socket = ws;
    ws.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      ws.send(
        JSON.stringify(message.t ? { pong: message.t, now: Date.now() } : data),
      );
    });
  });
  await page.goto(origin + path);
  return {
    page,
    update: async (next: any) => {
      socket.send(JSON.stringify(next));
      await page.waitForTimeout(100);
    },
  };
}
async function button(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
}

try {
  const { page: admin, update } = await open("/", base);
  await admin.locator(".workspace").waitFor();
  const next = base.programs[base.program.order];
  const choose = admin
    .locator(".playlist .item")
    .filter({ has: admin.locator(".song b", { hasText: next.name }) })
    .locator(".pick");
  await choose.click();
  await admin.locator(".dialog-confirm").waitFor();
  assert(
    (await admin.locator(".confirmation-body").innerText()).includes(next.name),
  );
  assert.equal(requests.length, 0);
  await button(admin, "取消");
  await admin.locator(".dialog-confirm").waitFor({ state: "detached" });
  assert.equal(requests.length, 0);
  await choose.click();
  await button(admin, "确认");
  assert.equal(requests.at(-1).action, "select");
  assert.equal(requests.at(-1).id, next.id);
  assert.equal(requests.at(-1).current, base.current);
  await button(admin, "下一位");
  await button(admin, "确认");
  assert.equal(requests.at(-1).action, "next");
  assert.equal(requests.at(-1).id, next.id);
  const withVideo = {
    ...base,
    scene: "video",
    video: "local:11111111-1111-4111-8111-111111111111.mp4",
  };
  await update(withVideo);
  await button(admin, "节目管理");
  await admin
    .locator(".dialog-programs .line")
    .filter({ hasText: next.name })
    .getByRole("button", { name: "设为当前", exact: true })
    .click();
  assert(
    (await admin.locator(".confirmation-body").innerText()).includes(
      "停止视频和声音",
    ),
  );
  await admin.screenshot({
    path: ".local/stage-updates/video-switch-confirm.png",
  });
  // A new snapshot cannot silently change the program captured by the confirmation.
  await update({
    ...withVideo,
    current: next.id,
    program: { ...next, order: base.program.order + 1 },
  });
  await button(admin, "确认");
  assert.equal(requests.at(-1).current, base.current);
  await update(base);
  await admin
    .getByRole("navigation")
    .getByRole("button", { name: "比赛设置", exact: true })
    .click();
  const settings = admin.locator(".dialog-settings");
  await settings.getByLabel("主标题（比赛名称上方）").fill("城市音乐之夜");
  await settings.getByLabel("主页面与节目背景特效").click();
  await admin.getByText("星光粒子", { exact: true }).last().click();
  await button(admin, "保存设置");
  assert.equal(requests.at(-1).config.mainTitle, "城市音乐之夜");
  assert.equal(requests.at(-1).config.backgroundEffect, "particles");
  await admin.locator(".current header button").click();
  await admin.locator(".video-column input[type=file]").setInputFiles({
    name: "still.webp",
    mimeType: "image/webp",
    buffer: readFileSync("public/art/sea.webp"),
  });
  await admin.getByAltText("节目图片预览").waitFor();
  assert.equal(await admin.locator(".video-column video").count(), 0);
  await button(admin, "保存节目");
  assert.equal(requests.at(-1).video, image);
  await admin.keyboard.press("Escape");

  const stageData = {
    ...base,
    scene: "main",
    mainTitle: "城市音乐之夜",
    backgroundEffect: "glow",
    webBackdrop: "stars",
  };
  const { page: stage, update: updateStage } = await open(
    "/stage",
    stageData,
    1920,
    1080,
  );
  await stage.locator(".main-title").waitFor();
  for (const [width, height] of [
    [1920, 1080],
    [1280, 720],
    [900, 700],
  ]) {
    await stage.setViewportSize({ width, height });
    const rects = await stage.evaluate(() => {
      const title = document
        .querySelector(".main-title")
        .getBoundingClientRect();
      const competition = document
        .querySelector(".main-heading h1")
        .getBoundingClientRect();
      const stage = document.querySelector(".stage").getBoundingClientRect();
      return {
        above: title.bottom <= competition.top,
        centered:
          Math.abs(title.x + title.width / 2 - (stage.x + stage.width / 2)) < 1,
      };
    });
    assert(
      rects.above && rects.centered,
      "main title above competition and centered",
    );
  }
  await stage.setViewportSize({ width: 1920, height: 1080 });
  await updateStage({ ...stageData, mainTitle: "音乐盛典".repeat(25) });
  assert(
    await stage.locator(".main-title").evaluate((node) => {
      const title = node.getBoundingClientRect();
      const competition = document
        .querySelector(".main-heading h1")
        .getBoundingClientRect();
      const footer = document
        .querySelector(".main-bottom")
        .getBoundingClientRect();
      return title.bottom <= competition.top && competition.bottom < footer.top;
    }),
    "long title must fit above competition without overlapping footer",
  );
  await updateStage(stageData);
  await stage.waitForTimeout(700);
  await stage.screenshot({ path: ".local/stage-updates/main-glow.png" });
  assert.equal(await stage.locator(".effect-glow").count(), 1);
  await updateStage({
    ...stageData,
    scene: "program",
    backgroundEffect: "particles",
  });
  assert.equal(await stage.locator(".effect-particles i").count(), 24);
  await stage.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await stage
      .locator(".stage-effects i")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName),
    "none",
  );
  await stage.emulateMedia({ reducedMotion: "no-preference" });
  await stage.waitForTimeout(700);
  await stage.screenshot({
    path: ".local/stage-updates/program-particles.png",
  });
  await updateStage({ ...stageData, backgroundEffect: "none" });
  assert.equal(await stage.locator(".stage-effects").count(), 0);
  await updateStage({ ...stageData, mainTitle: "" });
  assert.equal(await stage.locator(".main-title").count(), 0);
  const { page: side } = await open(
    "/side",
    { ...stageData, main: true },
    1920,
    1080,
  );
  assert.equal(await side.locator(".main-title").innerText(), "城市音乐之夜");
  for (const scene of ["video", "scoring", "score", "ranking", "standby"]) {
    await updateStage({ ...stageData, scene, video: image });
    assert.equal(await stage.locator(".stage-effects").count(), 0, scene);
    if (scene === "video") {
      await stage.waitForFunction(
        () =>
          document.querySelector<HTMLImageElement>(".performance-image")
            ?.naturalWidth > 0,
      );
      assert.equal(await stage.locator(".overlay, .stage video").count(), 0);
      assert.equal(
        await stage
          .locator(".performance-image")
          .evaluate((node) => getComputedStyle(node).objectFit),
        "contain",
      );
      await stage.waitForTimeout(700);
      await stage.screenshot({ path: ".local/stage-updates/still-image.png" });
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS main title and settings, three confirmation entry points, cancellation and captured program, image upload/render, side sync, effects and reduced motion",
  );
} finally {
  await browser.close();
}
