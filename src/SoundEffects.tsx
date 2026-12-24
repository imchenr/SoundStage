import React, { useEffect, useRef, useState } from "react";
import Modal from "antd/es/modal";
import { Music2, Play, Square, Trash2, Upload, X } from "lucide-react";
import { Button, Input } from "./ui";
import { native } from "./client";
import type { LocalSound } from "../shared/types";
import type { Toast } from "./types";

export default function SoundEffects({ toast }: { toast: Toast }) {
  const [open, setOpen] = useState(false);
  const [sounds, setSounds] = useState<LocalSound[]>([]);
  const [playing, setPlaying] = useState("");
  const [busy, setBusy] = useState(false);
  const [volume, setVolume] = useState(() => {
    const stored = Number(localStorage.getItem("soundstage.soundVolume") ?? 80);
    return Number.isFinite(stored) ? Math.max(0, Math.min(100, stored)) : 80;
  });
  const audio = useRef<HTMLAudioElement | null>(null);
  const playVersion = useRef(0);
  function stop() {
    playVersion.current++;
    if (audio.current) {
      audio.current.pause();
      audio.current.currentTime = 0;
    }
    setPlaying("");
  }
  useEffect(() => {
    const player = new Audio();
    player.onended = () => setPlaying("");
    player.onerror = () => {
      setPlaying("");
      toast("音效无法播放，请确认文件完整且格式受支持");
    };
    audio.current = player;
    return () => {
      playVersion.current++;
      player.onended = null;
      player.onerror = null;
      player.pause();
      player.removeAttribute("src");
      player.load();
    };
  }, []);
  useEffect(() => {
    if (audio.current) audio.current.volume = volume / 100;
    localStorage.setItem("soundstage.soundVolume", String(volume));
  }, [volume]);
  async function manage(action: "list" | "import" | "remove", id?: string) {
    if (!native?.sounds) {
      toast("本地音效请在 Electron 桌面端配置和播放");
      return;
    }
    setBusy(true);
    try {
      if (action === "remove" && id === playing) stop();
      setSounds(await native.sounds(action, id));
    } catch (error) {
      toast(error.message || "音效操作失败");
    } finally {
      setBusy(false);
    }
  }
  async function play(sound: LocalSound) {
    stop();
    const version = playVersion.current;
    try {
      const src = native?.media(sound.file);
      if (!src) throw Error("本地音效文件不可用，请重新导入");
      audio.current.src = src;
      audio.current.volume = volume / 100;
      await audio.current.play();
      if (version === playVersion.current) setPlaying(sound.id);
    } catch (error) {
      if (version !== playVersion.current) return;
      setPlaying("");
      toast(error.message || "音效播放失败");
    }
  }
  return (
    <>
      <Button
        buttonType="default"
        onClick={() => {
          setOpen(true);
          void manage("list");
        }}
      >
        <Music2 />
        {playing ? "音效播放中" : "播放音效"}
      </Button>
      {playing && (
        <Button
          buttonType="link"
          title="停止音效"
          aria-label="停止音效"
          onClick={stop}
        >
          <Square />
          停止
        </Button>
      )}
      <Modal
        open={open}
        centered
        footer={null}
        closable={false}
        onCancel={() => setOpen(false)}
        width="fit-content"
        className="dialog-host"
        wrapClassName="shade"
        styles={{
          container: { padding: 0, background: "transparent" },
          body: { padding: 0 },
        }}
      >
        <section className="dialog dialog-sounds" aria-label="本地音效">
          <header>
            <Music2 />
            本地音效
            <Button
              buttonType="text"
              className="bare"
              title="关闭音效面板"
              onClick={() => setOpen(false)}
            >
              <X />
            </Button>
          </header>
          <div className="body">
            <p>
              音效保存在当前电脑，通过电脑当前音频输出设备播放。关闭此面板后继续播放，切换场景不会中断音效。
            </p>
            <div className="sound-toolbar">
              <Button
                disabled={busy || !native?.sounds}
                onClick={() => void manage("import")}
              >
                <Upload />
                导入本地音效
              </Button>
              <Button buttonType="default" disabled={!playing} onClick={stop}>
                <Square />
                停止播放
              </Button>
            </div>
            <label className="sound-volume">
              音量{" "}
              <Input
                aria-label="音效音量"
                type="range"
                min="0"
                max="100"
                value={volume}
                onChange={(event) => setVolume(Number(event.target.value))}
              />
              <span>{volume}%</span>
            </label>
            <div className="sound-list">
              {sounds.map((sound) => (
                <div
                  className={
                    "sound-row" + (playing === sound.id ? " playing" : "")
                  }
                  key={sound.id}
                >
                  <Music2 />
                  <span title={sound.name}>{sound.name}</span>
                  <Button
                    buttonType="default"
                    aria-label={"播放音效 " + sound.name}
                    onClick={() => void play(sound)}
                    disabled={busy}
                  >
                    <Play />
                    {playing === sound.id ? "重新播放" : "播放"}
                  </Button>
                  <Button
                    buttonType="text"
                    title={"移除音效 " + sound.name}
                    disabled={busy}
                    onClick={() => void manage("remove", sound.id)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
              {!sounds.length && (
                <p className="sound-empty">
                  尚未配置音效，支持 MP3、WAV、OGG、M4A、AAC、FLAC，单个文件最大
                  100 MB。
                </p>
              )}
            </div>
          </div>
        </section>
      </Modal>
    </>
  );
}
