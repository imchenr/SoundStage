import type { Page, WebSocketRoute } from "playwright-core";
import { chromium } from "playwright-core";
import { existsSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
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
const origin = process.env.LOCAL_ORIGIN || "http://127.0.0.1:5173";
const rows = Array.from({ length: 10 }, (_, i) => ({
  id: String(i),
  rank: i + 1,
  artist: `选手 ${i + 1}`,
  name: "获奖节目",
  photo: "sea",
  value: 99 - i,
}));
const base = {
  title: "校园歌手大赛",
  scene: "award",
  backdrop: "stars",
  now: Date.now(),
  decimals: 1,
  ends: 0,
};
let snapshot: unknown, socket: WebSocketRoute;
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.routeWebSocket("**/ws", (ws) => {
  socket = ws;
  ws.onMessage((message) => {
    const data = JSON.parse(message.toString());
    if (data.t) ws.send(JSON.stringify({ pong: data.t, now: Date.now() }));
    else ws.send(JSON.stringify(snapshot));
  });
});
try {
  for (const count of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    snapshot = {
      ...base,
      award: {
        id: `count-${count}`,
        title: "冠军",
        rows: rows.slice(0, count),
      },
    };
    await page.goto(origin + "/stage");
    await page.locator(".award-stage").waitFor();
    const motion = await page.evaluate(() => {
      const title = getComputedStyle(document.querySelector(".award-stage h1"));
      const winner = getComputedStyle(
        document.querySelector(".award-winners article"),
      );
      return {
        titleDuration: parseFloat(title.animationDuration),
        winnerDelay: parseFloat(winner.animationDelay),
        titleAnimation: title.animationName,
        winnerAnimation: winner.animationName,
      };
    });
    assert.equal(motion.titleAnimation, "awardTitleIn");
    assert.equal(motion.winnerAnimation, "awardWinnerIn");
    assert(
      motion.winnerDelay > motion.titleDuration,
      "获奖者应在标题入场完成后出现",
    );
    await page.waitForTimeout(2900);
    const positions = await page
      .locator(".award-winners article")
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const r = node.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top };
        }),
      );
    assert.equal(positions.length, count);
    assert(
      Math.abs((positions[0].left + positions.at(-1).right) / 2 - 960) < 3,
      `${count} 人整体居中`,
    );
    assert(
      positions.every((r) => Math.abs(r.top - positions[0].top) < 3),
      `${count} 人同排`,
    );
    assert.equal(
      await page.locator(".award-stage small, .award-stage strong").count(),
      0,
    );
    await page.screenshot({ path: `.local/award-${count}-centered.png` });
  }
  for (const [kind, expected] of [
    ["popular", ["gold"]],
    ["judge", ["gold", "silver", "bronze"]],
  ]) {
    snapshot = { ...base, scene: "ranking", rankingKind: kind, leaders: rows };
    socket.send(JSON.stringify(snapshot));
    await page.locator(".leaders").waitFor();
    assert.deepEqual(
      await page
        .locator(".rank-trophy")
        .evaluateAll((nodes) =>
          nodes.map((n) => n.getAttribute("class").split(" ").at(-1)),
        ),
      expected,
    );
    assert.equal(
      await page.locator(".rank-badge").first().getAttribute("aria-label"),
      "第 1 名",
    );
    await page.waitForTimeout(750);
    await page.screenshot({ path: `.local/ranking-${kind}-trophies.png` });
  }
  // Shared positions retain the same trophy color for every tied contestant.
  socket.send(
    JSON.stringify({
      ...base,
      scene: "ranking",
      rankingKind: "judge",
      leaders: rows
        .slice(0, 4)
        .map((r, i) => ({ ...r, rank: [1, 1, 3, 4][i] })),
    }),
  );
  await page.waitForTimeout(200);
  assert.deepEqual(
    await page
      .locator(".rank-trophy")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getAttribute("class").split(" ").at(-1)),
      ),
    ["gold", "gold", "bronze"],
  );
  assert.deepEqual(errors, []);
  console.log(
    "颁奖 1–10 人居中、十人同排、标题先入场、排名奖杯与并列名次检查通过",
  );
} finally {
  await browser.close();
}
