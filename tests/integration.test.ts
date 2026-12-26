import type { ChildProcess } from "node:child_process";
import type {
  AdminSnapshot,
  MobileSnapshot,
  StageSnapshot,
} from "../shared/types.ts";
type TestSnapshot = AdminSnapshot & MobileSnapshot & StageSnapshot;
import { test } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const binary =
  process.env.GO_BINARY ||
  resolve(
    ".local/bin/soundstage" + (process.platform === "win32" ? ".exe" : ""),
  );
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";
const url = process.env.TEST_DATABASE_URL;
test(
  "PostgreSQL 双实例、并发提交、凭证、截止、隔离和导出",
  { skip: !url, timeout: 45000 },
  async (t) => {
    const db = "soundstage_test_" + randomUUID().replaceAll("-", "");
    const source = new pg.Client({ connectionString: url });
    await source.connect();
    await source.query("CREATE DATABASE " + db);
    const conn = new URL(url);
    conn.pathname = "/" + db;
    const mediaDir = await mkdtemp(join(tmpdir(), "soundstage-media-"));
    const env = {
      ...process.env,
      MEDIA_DIR: mediaDir,
      MEDIA_STORAGE: "local",
      DATABASE_URL: String(conn),
      SEED_DEMO: "1",
      ADMIN_PASSWORD: "admin-test",
      DEMO_JUDGE_PASSWORD: "test-judge",
      BIND: "127.0.0.1",
    };
    const servers: ChildProcess[] = [];
    t.after(async () => {
      for (const child of servers) child.kill();
      await source.query("DROP DATABASE " + db + " WITH (FORCE)");
      await source.end();
      await rm(mediaDir, { recursive: true, force: true });
    });
    execFileSync(binary, ["migrate"], {
      env,
    });
    const root = "http://127.0.0.1:";
    for (const [role, port] of [
      ["judge", 44300],
      ["vote", 44310],
    ] as const) {
      const child = spawn(binary, [role], {
        env: { ...env, PORT: String(port) },
        stdio: ["ignore", "pipe", "inherit"],
      });
      servers.push(child);
      await new Promise((ok, no) => {
        child.stdout!.once("data", ok);
        child.once("exit", no);
      });
    }
    async function request(path: string, body?: unknown, key = "", code = 200) {
      const uri =
        root +
        (/^(device|choice|vote)$/.test(path) ? 44310 : 44300) +
        "/api/" +
        path;
      const res = await fetch(uri, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const value = await res.text();
      if (code) assert.equal(res.status, code, value.slice(0, 100));
      if (!code) return res.status;
      return path.startsWith("export") ? value : JSON.parse(value);
    }
    const login = async (id?: string, password = "test-judge") =>
      (
        await request("login", {
          role: id ? "judge" : "admin",
          id,
          password: id ? password : "admin-test",
        })
      ).token;
    const a = await login();
    async function snapshot(role = "admin", token = a) {
      return new Promise<TestSnapshot>((ok, no) => {
        const ws = new WebSocket(
          "ws://127.0.0.1:" + (role === "vote" ? 44310 : 44300) + "/ws",
        );
        ws.once("open", () => ws.send(JSON.stringify({ role, token })));
        ws.once("message", (v) => {
          ok(JSON.parse(v.toString()));
          ws.close();
        });
        ws.once("error", no);
        ws.once("close", () => no(Error("socket closed")));
      });
    }
    // Repeated immediate login-to-WebSocket handshakes exercise refresh races.
    for (let attempt = 0; attempt < 30; attempt++) {
      const freshToken = await login();
      assert((await snapshot("admin", freshToken)).programs.length > 0);
    }
    const picture = await readFile("public/art/sea.webp");
    const upload = async (key: string, data = picture, headers = {}) =>
      fetch(root + "44300/api/media", {
        method: "POST",
        headers: {
          "Content-Type": "image/webp",
          Authorization: "Bearer " + key,
          ...headers,
        },
        body: data,
      });
    assert.equal((await upload("")).status, 401);
    const pictureId = randomUUID() + ".webp";
    const uploaded = await upload(a, picture, {
      "X-Media-Id": pictureId,
      Origin: "null",
    });
    assert.equal(uploaded.status, 200);
    assert.equal(uploaded.headers.get("access-control-allow-origin"), "null");
    assert.equal((await uploaded.json()).media, "server:" + pictureId);
    assert.equal(
      (await upload(a, picture, { "X-Media-Id": pictureId })).status,
      409,
    );
    assert.equal(
      (await upload(a, Buffer.from("<script>bad</script>"))).status,
      400,
    );
    assert.equal(
      (await upload(a, picture, { "X-Media-Id": "../escape.webp" })).status,
      400,
    );
    for (const port of ["44300", "44310"]) {
      const file = await fetch(root + port + "/media/" + pictureId);
      assert.equal(file.status, 200);
      assert.equal(file.headers.get("content-type"), "image/webp");
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), picture);
    }
    const d = await snapshot(),
      { current, epoch } = d;
    const control = (action: string, opts = {}, status = 200) =>
      request("control", { current, epoch, action, ...opts }, a, status);
    const presence = new WebSocket("ws://127.0.0.1:44310/ws");
    await new Promise((resolve) => {
      presence.on("open", () =>
        presence.send(JSON.stringify({ role: "vote" })),
      );
      presence.once("message", resolve);
    });
    await delay(2300);
    assert((await snapshot()).audienceOnline >= 1);
    presence.close();
    await delay(2300);
    assert.equal((await snapshot()).audienceOnline, 0);
    assert.equal(
      (
        await fetch(root + "44310/api/media", {
          method: "POST",
          headers: { "Content-Type": "image/webp" },
          body: picture,
        })
      ).status,
      400,
    );
    const old = await login("J01"),
      judges = await Promise.all(d.judges.map((j) => login(j.id)));
    await request("control", { action: "next" }, judges[0], 401);
    await request("score", {}, old, 401);
    await request("score", {}, a, 401);
    const registration = await request("device", {});
    const device = registration.token;
    assert.match(registration.number, /^\d{6,}$/);
    assert.deepEqual(await request("device", {}, device), registration);
    const registration2 = await request("device", {});
    assert.notEqual(registration2.number, registration.number);
    await delay(120);
    assert.equal((await snapshot()).audienceRegistered, 2);
    await request(
      "control",
      {
        current,
        epoch,
        action: "lotteryStart",
        title: "幸运奖",
        count: 1,
        repeat: false,
      },
      device,
      401,
    );
    await control("lotteryStart", { count: 1, repeat: false }, 409);
    await control("lotteryPrizeSave", {
      prize: {
        title: "幸运奖",
        name: "无线耳机",
        image: "server:" + pictureId,
        count: 1,
      },
    });
    await delay(120);
    const configuredPrize = (await snapshot()).lotteryPrizes[0];
    await control("lotteryStart", {
      prize: configuredPrize.id,
      count: 1,
      repeat: false,
    });
    await delay(120);
    const drawing = await snapshot();
    assert.equal(drawing.scene, "lottery");
    assert.equal(drawing.lottery.prize.image, "server:" + pictureId);
    await control(
      "lotteryPrizeDelete",
      { id: configuredPrize.id, expected: configuredPrize },
      409,
    );
    assert.deepEqual(drawing.lottery.winners, []);
    assert.deepEqual((await snapshot("stage", null)).lottery.winners, []);
    assert.deepEqual((await snapshot("vote", device)).lottery.winners, []);
    await control(
      "lotteryStart",
      { prize: configuredPrize.id, count: 1, repeat: false },
      409,
    );
    await control("lotteryStop", { id: "stale" }, 409);
    await control("mode", { value: "live" }, 409);
    const stops = await Promise.all(
      Array.from({ length: 3 }, () =>
        request(
          "control",
          { current, epoch, action: "lotteryStop", id: drawing.lottery.id },
          a,
          0,
        ),
      ),
    );
    assert.equal(stops.filter((code) => code === 200).length, 1);
    await delay(120);
    const draw1 = await snapshot();
    assert.equal(draw1.lotteryHistory.length, 1);
    assert.equal(draw1.lottery.winners.length, 1);
    const winner = draw1.lottery.winners[0];
    assert([registration.number, registration2.number].includes(winner));
    assert.deepEqual((await snapshot("vote", device)).lottery.winners, [
      winner,
    ]);
    assert.equal((await snapshot("side", null)).main, true);
    assert(
      (await request("export/lottery?epoch=" + epoch, null, a)).includes(
        winner,
      ),
    );
    await control("lotteryStart", {
      prize: configuredPrize.id,
      count: 1,
      repeat: false,
    });
    await delay(120);
    const nextRound = (await snapshot()).lottery;
    await control("lotteryStop", { id: nextRound.id });
    await delay(120);
    const draw2 = await snapshot();
    assert.notEqual(draw2.lottery.winners[0], winner);
    await control(
      "lotteryStart",
      { prize: configuredPrize.id, count: 1, repeat: false },
      409,
    );
    await control("lotteryStart", {
      prize: configuredPrize.id,
      count: 2,
      repeat: true,
    });
    await delay(120);
    await control("lotteryCancel", { id: (await snapshot()).lottery.id });
    await delay(120);
    assert.equal((await snapshot()).lotteryHistory.length, 2);
    // Migrations remain repeatable and preserve assigned numbers.
    execFileSync(binary, ["migrate"], {
      env,
    });
    assert.deepEqual(await request("device", {}, device), registration);
    for (const [index, role, port] of [
      [0, "judge", 44300],
      [1, "vote", 44310],
    ] as const) {
      const child = servers[index];
      const ended = new Promise((resolve) => child.once("exit", resolve));
      child.kill();
      await ended;
      const replacement = spawn(binary, [role], {
        env: { ...env, PORT: String(port) },
        stdio: ["ignore", "pipe", "inherit"],
      });
      servers[index] = replacement;
      await new Promise((resolve, reject) => {
        replacement.stdout!.once("data", resolve);
        replacement.once("exit", reject);
      });
    }
    assert.deepEqual(await request("device", {}, device), registration);
    assert.equal((await snapshot()).lotteryHistory.length, 2);
    await control("config", {
      config: {
        ...d.config,
        duration: 5,
        mainTitle: "年度音乐盛典",
        backgroundEffect: "particles",
        mainLeftImage: "local:" + pictureId,
        webBackdrop: "server:" + pictureId,
        backdrop: "server:" + pictureId,
      },
    });
    const legacyConfig = (await snapshot()).config;
    assert.equal(legacyConfig.mainTitle, "年度音乐盛典");
    assert.equal(legacyConfig.backgroundEffect, "particles");
    for (const role of ["stage", "side"]) {
      const display = await snapshot(role, null);
      assert.equal(display.mainTitle, "年度音乐盛典");
      assert.equal(display.backgroundEffect, "particles");
    }
    const independent = (backdrop: string, fit: string, leftImage = "") => ({
      backdrop,
      fit,
      leftImage,
      rightImage: "",
      bottomImage: "",
    });
    const isolatedConfig = {
      ...legacyConfig,
      sideAppearance: {
        ...independent("sky", "contain", "server:" + pictureId),
        rightImage: "server:" + pictureId,
        bottomImage: "server:" + pictureId,
      },
      voteAppearance: independent("sea", "height", "server:" + pictureId),
      judgeAppearance: independent("hills", "width"),
    };
    await control("config", { config: isolatedConfig });
    await delay(350);
    for (const [role, bg, fit] of [
      ["side", "sky", "contain"],
      ["vote", "sea", "height"],
      ["judge", "hills", "width"],
    ]) {
      const appearance = await snapshot(
        role,
        role === "judge" ? judges[0] : null,
      );
      assert.equal(appearance.webBackdrop, bg);
      assert.equal(appearance.webBackdropFit, fit);
    }
    assert.equal((await request("appearance")).webBackdrop, "hills");
    const voteAppearance = await fetch(root + "44310/api/appearance").then(
      (r) => r.json(),
    );
    assert.equal(voteAppearance.webBackdrop, "sea");
    assert.equal(voteAppearance.webLeftImage, "server:" + pictureId);
    await control("config", {
      config: { ...isolatedConfig, voteAppearance: independent("", "height") },
    });
    await delay(350);
    assert.equal((await snapshot("vote", null)).webBackdrop, "");
    assert.equal((await snapshot("side", null)).webBackdrop, "sky");
    await control("config", { config: legacyConfig });
    await delay(350);
    await control("vote", { on: true });
    await delay(100);
    const v = await snapshot("vote", null);
    assert(v.ends > Date.now());
    assert(!v.scores);
    const body = { epoch, program: current, ends: v.ends, choice: "like" };
    const codes = await Promise.all(
      Array.from({ length: 12 }, () => request("vote", body, device, 0)),
    );
    assert.equal(codes.filter((x) => x === 200).length, 1);
    assert.equal((await request("choice", null, device)).choice, "like");
    await request("vote", body, "invalid", 401);
    const submit = (key: string, n: number) =>
      request("score", { epoch, program: current, parts: [90 + n] }, key);
    assert.equal((await upload(judges[0])).status, 401);
    await request(
      "control",
      { current, epoch, action: "manualScore", judge: "J01", parts: [85] },
      judges[0],
      401,
    );
    const appearance = await request("appearance");
    assert.equal(appearance.webBackdrop, "server:" + pictureId);
    const sideAppearance = await snapshot("side", null);
    assert.equal(sideAppearance.mainLeftImage, "local:" + pictureId);
    assert.equal(
      (await snapshot("vote", null)).webBackdrop,
      appearance.webBackdrop,
    );
    await control("scene", { value: "scoring" });
    await submit(judges[0], 0);
    await delay(100);
    const liveScores = await snapshot("stage", null);
    assert.deepEqual(liveScores.submitted, []);
    const pendingOwner = await snapshot("judge", judges[0]);
    assert.equal(pendingOwner.pending.value, 90);
    assert(!pendingOwner.own);
    const notFinal = await snapshot();
    assert(!notFinal.scores[current] && !notFinal.pending);
    await request(
      "score/cancel",
      { epoch, program: current, pending: pendingOwner.pending.id },
      judges[0],
    );
    await delay(120);
    assert(!(await snapshot("judge", judges[0])).pending);
    await submit(judges[0], 0);
    await delay(120);
    const restoredPending = await snapshot("judge", judges[0]);
    assert(restoredPending.pending.confirmsAt > Date.now());
    await control("reveal", { on: true, force: true }, 409);
    assert(!liveScores.avg && !liveScores.judges && !liveScores.scores);
    await Promise.all(judges.slice(1).map((key, i) => submit(key, i + 1)));
    await delay(10300);
    const final = await snapshot();
    assert(!final.scoring && final.ends <= Date.now());
    assert.equal(final.avg, 92);
    const jToken = await login("J01");
    const j = await snapshot("judge", jToken);
    assert.equal(j.own.value, 90);
    assert(!j.scores && !j.pending);
    await request(
      "score/cancel",
      { epoch, program: current, pending: restoredPending.pending.id },
      jToken,
      409,
    );
    await request(
      "score",
      { epoch, program: current, parts: [95] },
      jToken,
      409,
    );
    await control(
      "manualScore",
      { judge: "J01", parts: [91], expected: final.scores[current].J01 },
      409,
    );
    await control(
      "manualScore",
      {
        judge: "J01",
        parts: [101],
        expected: final.scores[current].J01,
        overwrite: true,
      },
      400,
    );
    await control("manualScore", {
      judge: "J01",
      parts: [91],
      expected: final.scores[current].J01,
      overwrite: true,
    });
    await delay(100);
    assert.equal((await snapshot("judge", jToken)).own.value, 91);
    await control(
      "manualScore",
      {
        judge: "J01",
        parts: [90],
        expected: final.scores[current].J01,
        overwrite: true,
      },
      409,
    );
    const updated = await snapshot();
    await control("manualScore", {
      judge: "J01",
      parts: [90],
      expected: updated.scores[current].J01,
      overwrite: true,
    });
    assert(
      (await request("audit", null, a)).some(
        (x: { action: string; detail: string }) =>
          x.action === "manualScore" && JSON.parse(x.detail).after.value === 91,
      ),
    );
    await control("reveal", { on: true });
    await control(
      "manualScore",
      {
        judge: "J01",
        parts: [90],
        expected: final.scores[current].J01,
        overwrite: true,
      },
      409,
    );
    await delay(120);
    assert.equal((await snapshot("stage", null)).avg, 92);
    await delay(Math.max(0, v.ends - Date.now() + 25));
    await request("vote", body, (await request("device", {})).token, 409);
    const previews = await snapshot();
    assert.equal(previews.rankings.popular[0].id, current);
    assert.equal(previews.rankings.popular[0].value, 1);
    await control("ranking", { on: true, kind: "popular" });
    await delay(100);
    const popularity = await snapshot("stage", null);
    assert.equal(popularity.rankingKind, "popular");
    assert.equal(popularity.leaders[0].value, 1);
    await control("adjustVotes", {
      id: current,
      likes: 125,
      dislikes: 4,
      expected: { likes: 1, dislikes: 0 },
    });
    await delay(100);
    assert.equal((await snapshot("stage", null)).leaders[0].value, 125);
    const adjusted = await snapshot();
    assert.equal(adjusted.voteTotals[current].rawLikes, 1);
    assert.equal(adjusted.voteTotals[current].total, 129);
    await control(
      "adjustVotes",
      {
        id: current,
        likes: 130,
        dislikes: 4,
        expected: { likes: 1, dislikes: 0 },
      },
      409,
    );
    await request(
      "control",
      {
        action: "adjustVotes",
        current,
        epoch,
        id: current,
        likes: 1,
        dislikes: 0,
        expected: { likes: 125, dislikes: 4 },
      },
      judges[1],
      401,
    );
    await control("ranking", { on: true, kind: "judge" });
    for (const name of ["scores", "votes"]) {
      const csv = await request("export/" + name + "?epoch=" + epoch, null, a);
      assert(!csv.includes("律动青春"));
      assert(csv.includes("林星野"));
    }
    await control("ranking", { on: false });
    await control("award", { id: "champion" });
    await delay(100);
    assert.equal(
      (await snapshot("stage", null)).award.rows[0].id,
      previews.rankings.judge[0].id,
    );
    const awards = d.config.awards.map((x) =>
      x.id === "collective" ? { ...x, names: "优秀班级一班\n优秀班级二班" } : x,
    );
    await control("awardConfig", { awards });
    await control("award", { id: "collective" });
    await delay(100);
    assert.equal((await snapshot("stage", null)).award.rows.length, 2);
    await control("scene", { value: "program" });
    await control("config", { config: { ...d.config, voteChange: true } });
    await control("vote", { on: true });
    await delay(90);
    const next = await snapshot();
    const edit = { ...body, choice: "dislike", ends: next.ends };
    await request("vote", edit, device);
    await control("vote", { on: false });
    await request("vote", edit, device, 409);
    await control("mode", { value: "live" });
    await delay(90);
    const live = await snapshot();
    assert.equal(live.programs.length, 0);
    assert.notEqual(live.epoch, epoch);
    await request(
      "control",
      { current: null, epoch: live.epoch, action: "mode", value: "rehearsal" },
      a,
    );
    await control("reset", { confirm: "rehearsal" });
    await delay(120);
    const clean = await snapshot();
    assert(!clean.rows.length);
    assert.notEqual(clean.epoch, epoch);
    assert.equal(clean.audienceRegistered, 0);
    assert.deepEqual(clean.lotteryHistory, []);
    assert.equal(clean.lotteryPrizes[0].name, "无线耳机");
    assert.deepEqual(await request("device", {}, device), registration);
    await delay(120);
    assert.equal((await snapshot()).audienceRegistered, 1);
    const audit = await request("audit", null, a);
    assert(audit.some((e: { action: string }) => e.action === "export"));
    // Independent browsers on the same loopback IP keep separate request budgets.
    await request("choice", null, "", 401);
    const limitedDevice = (await request("device", {})).token;
    for (let i = 0; i < 120; i++) await request("choice", null, limitedDevice);
    await request("choice", null, limitedDevice, 429);
    await request("choice", null, device);
    assert.deepEqual(await request("device", {}, device), registration);
    // Exhaust only the new-credential budget in this disposable database.
    let issued = 0;
    let exhausted = false;
    for (let i = 0; i <= 1000; i++) {
      const code = await request("device", {}, "", 0);
      if (code === 429) {
        exhausted = true;
        break;
      }
      assert.equal(code, 200);
      issued++;
    }
    assert(exhausted && issued > 900 && issued <= 1000);
    assert.deepEqual(await request("device", {}, device), registration);
    await request("choice", null, device);
    for (let i = 0; i < 5; i++)
      await request(
        "login",
        { role: "judge", id: "J01", password: "wrong-password" },
        null,
        401,
      );
    await request(
      "login",
      { role: "judge", id: "J01", password: "test-judge" },
      null,
      401,
    );
  },
);
