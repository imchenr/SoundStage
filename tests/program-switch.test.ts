import { test } from "node:test";
import assert from "node:assert/strict";
import type { AdminSnapshot } from "../shared/types";
import { programSwitchConfirmation } from "../shared/program-switch";

const state = {
  epoch: "epoch-1",
  current: "a",
  program: { id: "a", name: "当前节目" },
  programs: [
    { id: "a", name: "当前节目" },
    { id: "b", name: "下个节目" },
  ],
  ends: 0,
  pendingCount: 0,
  scene: "program",
} as AdminSnapshot;

test("all program entry points confirm even while idle", () => {
  for (const action of [{ action: "next" }, { action: "select", id: "b" }]) {
    const confirm = programSwitchConfirmation(state, action);
    assert(confirm?.body.includes("下个节目"));
    assert.equal(confirm.action.action, action.action);
    assert.equal(confirm.action.id, "b");
    assert.equal(confirm.action.current, "a");
    assert.equal(confirm.action.epoch, "epoch-1");
  }
});

test("video and still image scenes explain what will stop", () => {
  for (const ext of ["mp4", "webm", "MOV"]) {
    assert(
      programSwitchConfirmation(
        { ...state, scene: "video", video: `local:media.${ext}` },
        { action: "next" },
      )?.body.includes("停止视频和声音"),
    );
  }
  assert(
    programSwitchConfirmation(
      { ...state, scene: "video", video: "local:media.png" },
      { action: "next" },
    )?.body.includes("全屏节目图片"),
  );
});

test("same program, missing program and scene changes do not request a program switch", () => {
  assert.equal(
    programSwitchConfirmation(state, { action: "select", id: "a" }),
    null,
  );
  assert.equal(
    programSwitchConfirmation(state, { action: "select", id: "missing" }),
    null,
  );
  assert.equal(
    programSwitchConfirmation({ ...state, current: "b" }, { action: "next" }),
    null,
  );
  assert.equal(
    programSwitchConfirmation(state, { action: "scene", value: "main" }),
    null,
  );
});
