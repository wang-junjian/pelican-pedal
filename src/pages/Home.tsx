import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowLeft, ArrowRight, Bell, Bike, BookOpen, ChevronUp, Compass, Crown, Fish, Flag,
  Heart, Home as HomeIcon, Keyboard, Maximize2, Minimize2, Pause, Play, RotateCcw,
  Sparkles, Timer, Trophy, Volume2, VolumeX, Wind, X, Zap,
} from "lucide-react";
import { startGame, stopGame } from "@/game/boot";
import { gameBridge } from "@/game/bridge";

function PelicanEmblem({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 88 88" fill="none" aria-hidden="true" className="pelican-emblem">
      <circle cx="44" cy="44" r="41" fill="#159a9c" stroke="#16324a" strokeWidth="3.5" />
      <circle cx="44" cy="44" r="35" fill="#fff6df" opacity="0.18" />
      <ellipse cx="33" cy="57" rx="17" ry="16" fill="#fbf5e8" stroke="#16324a" strokeWidth="3" />
      <path d="M31 50 C26 35 32 24 39 22 C45 20 51 24 49 32 C47 39 40 42 41 52" fill="#fbf5e8" stroke="#16324a" strokeWidth="3" strokeLinecap="round" />
      <circle cx="41" cy="27" r="10" fill="#fbf5e8" stroke="#16324a" strokeWidth="3" />
      <path d="M46 27 L79 32 C75 45 60 47 45 35 Z" fill="#ffa928" stroke="#16324a" strokeWidth="3" strokeLinejoin="round" />
      <path d="M47 35 C59 44 70 42 76 34 C69 46 55 47 47 38" fill="#ffc857" />
      <circle cx="43" cy="26" r="2.8" fill="#16324a" />
      <path d="M31 20 Q41 13 52 20 L50 14 Q40 8 33 14 Z" fill="#16324a" />
      <path d="M35 43 L47 46 L43 52 L33 49 Z" fill="#ef5d47" stroke="#16324a" strokeWidth="2" />
    </svg>
  );
}

function LighthouseIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M10 24 L11.5 9 H16.5 L18 24 Z" fill="#ef5d47" stroke="#16324a" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M10.8 17 H17.2 L17.6 20.5 H10.4 Z" fill="#fff6df" />
      <path d="M11 9 L14 4 L17 9 Z" fill="#16324a" />
      <rect x="11.5" y="7.5" width="5" height="2.5" fill="#ffc83d" stroke="#16324a" strokeWidth="1.4" />
      <path d="M5 11 L9 9 M23 11 L19 9" stroke="#ffc83d" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function formatTime(sec: number): string {
  if (!sec || !Number.isFinite(sec)) return "--:--";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

interface TouchButtonProps {
  axis: "left" | "right" | "pedal" | "surge";
  className?: string;
  label: string;
  children: React.ReactNode;
}

function TouchHoldButton({ axis, className = "", label, children }: TouchButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`touch-btn ${className}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        gameBridge.setTouch(axis, true);
      }}
      onPointerUp={() => gameBridge.setTouch(axis, false)}
      onPointerCancel={() => gameBridge.setTouch(axis, false)}
      onLostPointerCapture={() => gameBridge.setTouch(axis, false)}
    >
      {children}
    </button>
  );
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hud = useSyncExternalStore(gameBridge.subscribe, gameBridge.getSnapshot, gameBridge.getSnapshot);
  const [guideOpen, setGuideOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    startGame(canvas);
    return () => stopGame();
  }, []);

  useEffect(() => {
    if (hud.state !== "title") setGuideOpen(false);
  }, [hud.state]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const state = hud.state;
  const isPlayingHud = state === "playing" || state === "paused";

  return (
    <div id="game-root" className={`state-${state} ${hud.surging ? "is-surging" : ""}`}>
      <canvas id="game-canvas" ref={canvasRef} />
      <div className="damage-vignette" style={{ opacity: hud.damageFlash }} />
      <div className={`surge-vignette ${hud.surging ? "active" : ""}`} />

      {/* Always-available corner tools on the title screen */}
      {state === "title" && (
        <div className="title-tools">
          <button className="icon-btn glass" onClick={() => gameBridge.command("mute")} aria-label={hud.muted ? "开启音效" : "静音"} title={hud.muted ? "开启音效 (M)" : "静音 (M)"}>
            {hud.muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
          <button className="icon-btn glass quality-pill" onClick={() => gameBridge.command("quality")} title="切换画质">
            {hud.quality === "high" ? "HD" : "ECO"}
          </button>
          <button className="icon-btn glass" onClick={toggleFullscreen} aria-label="全屏" title="全屏">
            {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        </div>
      )}

      {state === "title" && (
        <div className="title-screen">
          <section className="title-card" aria-label="游戏主菜单">
            <div className="brand-row">
              <PelicanEmblem size={58} />
              <div>
                <div className="eyebrow">SUNNY COAST · 3D ARCADE</div>
                <div className="brand-sub">波波船长的海滨单车赛</div>
              </div>
            </div>

            <h1>鹈鹕兜风记</h1>
            <div className="english-title">PELICAN PEDAL</div>
            <p className="tagline">长喙一吞，烦恼全没！骑上薄荷绿小单车，穿过椰林海风与偷鱼海鸥，在日落前冲过灯塔终点。</p>

            <div className="cta-row">
              <button className="btn btn-primary btn-start" onClick={() => gameBridge.command("start")}>
                <Play size={22} fill="currentColor" /> 开始兜风
                <kbd>Space</kbd>
              </button>
              <button className="btn btn-secondary btn-guide" onClick={() => setGuideOpen((v) => !v)} aria-expanded={guideOpen}>
                <BookOpen size={18} /> 玩法
              </button>
            </div>

            <div className="controls-grid compact">
              <div><span className="keys"><kbd>A</kbd><kbd>D</kbd></span><small>左右闪避</small></div>
              <div><span className="keys"><kbd>W</kbd><kbd>S</kbd></span><small>踩踏 / 刹车</small></div>
              <div><span className="keys"><kbd>Space</kbd></span><small>跳跃障碍</small></div>
              <div><span className="keys"><kbd>Shift</kbd></span><small>大嘴冲刺</small></div>
              <div><span className="keys"><kbd>E</kbd></span><small>车铃驱赶</small></div>
            </div>

            <div className="record-strip">
              <div><Trophy size={15} /><span>最佳分数</span><strong>{hud.bestScore.toLocaleString()}</strong></div>
              <i />
              <div><Timer size={15} /><span>最快抵达</span><strong>{hud.bestTime ? formatTime(hud.bestTime) : "--:--"}</strong></div>
            </div>
          </section>

          <div className="hero-caption">
            <div className="caption-tag"><Sparkles size={14} /> 今日主角</div>
            <div className="caption-name">波波船长 <span>CAPTAIN BOBO</span></div>
            <div className="caption-features">
              <span><Fish size={14} /> 大嘴磁吸</span>
              <span><Zap size={14} /> 路障粉碎</span>
              <span><Bell size={14} /> 海鸥克星</span>
            </div>
          </div>

          <div className="title-bottom-note"><WavesIcon /> 终点：1,600 米外灯塔湾 · 本地保存最佳纪录</div>
        </div>
      )}

      {guideOpen && state === "title" && (
        <div className="modal-backdrop guide-backdrop" onClick={() => setGuideOpen(false)}>
          <section className="modal-card guide-card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setGuideOpen(false)} aria-label="关闭玩法说明"><X size={20} /></button>
            <div className="modal-kicker"><Compass size={16} /> 骑行指南</div>
            <h2>四招骑遍阳光海岸</h2>
            <div className="guide-list">
              <article><div className="guide-icon teal"><Fish /></div><div><h3>吃鱼攒鱼力</h3><p>银色小鱼补充鱼力，金色大鱼给更多分数。连续吃鱼提升倍率（最高 ×5）。</p></div></article>
              <article><div className="guide-icon gold"><Zap /></div><div><h3>Shift 大嘴冲刺</h3><p>张开大喉囊磁吸附近鱼群，直接撞碎木箱、路障和螃蟹。水洼不能撞，要跳！</p></div></article>
              <article><div className="guide-icon coral"><Keyboard /></div><div><h3>跳跃与闪避</h3><p>空格跳过路障、螃蟹和水洼，越过障碍还有技巧加分。被撞击会失去爱心并打断连击。</p></div></article>
              <article><div className="guide-icon navy"><Bell /></div><div><h3>E 键响铃反制</h3><p>蒙面海鸥俯冲时按 E，吓退它们并爆出金鱼；附近巡逻螃蟹也会被铃声震翻。</p></div></article>
            </div>
            <button className="btn btn-primary full" onClick={() => { setGuideOpen(false); gameBridge.command("start"); }}><Play size={20} fill="currentColor" /> 明白，出发！</button>
          </section>
        </div>
      )}

      {isPlayingHud && (
        <div className="hud-layer">
          <header className="hud-top">
            <div className="hud-left">
              <div className="glass status-card">
                <div className="hearts" aria-label={`剩余 ${hud.hearts} 颗爱心`}>
                  {Array.from({ length: hud.maxHearts }, (_, i) => (
                    <Heart key={i} size={21} className={i < hud.hearts ? "heart-on" : "heart-off"} fill={i < hud.hearts ? "currentColor" : "transparent"} />
                  ))}
                </div>
                <div className="fish-pill"><Fish size={20} /><strong>{hud.fish}</strong></div>
              </div>
              <div className="glass score-card">
                <small>SCORE</small>
                <strong>{hud.score.toLocaleString()}</strong>
                {hud.combo > 1 && <span className="combo-badge">×{hud.combo}</span>}
              </div>
            </div>

            <div className="glass route-card">
              <div className="route-head">
                <span><Flag size={14} /> 灯塔航线</span>
                <strong>{Math.round(hud.distance)} <small>/ {hud.stageLength} 米</small></strong>
              </div>
              <div className="route-track">
                <div className="route-fill" style={{ width: `${hud.progress * 100}%` }} />
                <span className="route-bike" style={{ left: `${hud.progress * 100}%` }}><Bike size={18} /></span>
                <span className="route-goal"><LighthouseIcon size={25} /></span>
              </div>
              <div className="route-ticks"><span>椰林湾</span><span>海鸥滩</span><span>礁石港</span><span>灯塔终点</span></div>
            </div>

            <div className="hud-right">
              <div className="glass speed-card">
                <GaugeIcon />
                <div><strong>{hud.speedKmh}</strong><small>km/h</small></div>
              </div>
              <button className="icon-btn glass" onClick={() => gameBridge.command("mute")} aria-label={hud.muted ? "开启音效" : "静音"} title="静音 (M)">
                {hud.muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
              </button>
              <button className="icon-btn glass" onClick={toggleFullscreen} aria-label="全屏" title="全屏">
                {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
              </button>
              <button className="icon-btn glass pause-btn" onClick={() => gameBridge.command("pause")} aria-label="暂停" title="暂停 (Esc)">
                <Pause size={20} fill="currentColor" />
              </button>
            </div>
          </header>

          {hud.toast && (
            <div className={`toast-pill tone-${hud.toastTone}`} key={hud.toast}>
              {hud.toastTone === "gold" ? <Sparkles size={17} /> : hud.toastTone === "warn" ? <Bell size={17} /> : <Wind size={17} />}
              <span>{hud.toast}</span>
            </div>
          )}

          <div className="ride-bottom">
            <div className="desktop-hint glass"><Keyboard size={14} /> A/D 转向 · W 加速 · S 刹车 · Esc 暂停</div>
            <div className="tutorial-bubble glass">
              <span className="tutorial-step">{hud.tutorialStep < 4 ? `新手 ${hud.tutorialStep + 1}/4` : "贴士"}</span>
              <span>{hud.tutorial}</span>
            </div>
            <div className="ride-dock glass">
              <button className={`surge-widget ${hud.surging ? "active" : hud.surge >= 18 ? "ready" : ""}`} onClick={() => gameBridge.command("surge")}>
                <div className="surge-label"><span><Zap size={15} fill="currentColor" /> 鱼力 · 大嘴冲刺</span><strong>{hud.surging ? "冲刺中!" : `${Math.round(hud.surge)}%`}</strong></div>
                <div className="surge-track"><div style={{ width: `${hud.surge}%` }} /></div>
              </button>
              <div className="dock-actions">
                <button className="action-chip" onClick={() => gameBridge.command("jump")}><kbd>Space</kbd><ChevronUp size={16} />跳跃</button>
                <button className={`action-chip surge-chip ${hud.surging ? "active" : ""}`} onClick={() => gameBridge.command("surge")}><kbd>Shift</kbd><Zap size={14} />大嘴</button>
                <button className={`action-chip bell-chip ${hud.bellCooldown > 0 ? "cooling" : "ready"}`} onClick={() => gameBridge.command("bell")}>
                  <kbd>E</kbd><Bell size={14} />{hud.bellCooldown > 0 ? `${hud.bellCooldown.toFixed(1)}s` : "响铃"}
                </button>
              </div>
            </div>
          </div>

          <div className="mobile-pad left-pad">
            <TouchHoldButton axis="left" label="向左"><ArrowLeft size={26} /></TouchHoldButton>
            <TouchHoldButton axis="right" label="向右"><ArrowRight size={26} /></TouchHoldButton>
          </div>
          <div className="mobile-pad right-pad">
            <TouchHoldButton axis="pedal" label="踩踏加速"><Wind size={23} /></TouchHoldButton>
            <button className="touch-btn" aria-label="跳跃" onPointerDown={(e) => { e.preventDefault(); gameBridge.command("jump"); }}><ChevronUp size={28} /></button>
          </div>
        </div>
      )}

      {state === "paused" && (
        <div className="modal-backdrop">
          <section className="modal-card pause-card">
            <div className="pause-avatar"><PelicanEmblem size={68} /></div>
            <div className="modal-kicker">PAUSED · 喝口海风</div>
            <h2>歇脚看海</h2>
            <p className="modal-desc">已骑行 {Math.round(hud.distance)} 米 · 当前得分 {hud.score.toLocaleString()}</p>
            <div className="pause-buttons">
              <button className="btn btn-primary full" onClick={() => gameBridge.command("resume")}><Play size={20} fill="currentColor" /> 继续骑行 <kbd>Esc</kbd></button>
              <button className="btn btn-secondary full" onClick={() => gameBridge.command("restart")}><RotateCcw size={18} /> 重新开始</button>
            </div>
            <div className="settings-grid">
              <button className="setting-btn" onClick={() => gameBridge.command("mute")}>
                {hud.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}<span>音效</span><strong>{hud.muted ? "关闭" : "开启"}</strong>
              </button>
              <button className="setting-btn" onClick={() => gameBridge.command("quality")}>
                <Sparkles size={18} /><span>画质</span><strong>{hud.quality === "high" ? "高清 HD" : "省电 ECO"}</strong>
              </button>
            </div>
            <button className="text-btn" onClick={() => gameBridge.command("menu")}><HomeIcon size={16} /> 回到海滩标题页</button>
          </section>
        </div>
      )}

      {(state === "victory" || state === "gameover") && (
        <div className="modal-backdrop result-backdrop">
          <section className={`modal-card result-card ${state === "victory" ? "is-win" : "is-lose"}`}>
            <div className={`result-medal ${state === "victory" ? "gold" : "coral"}`}>
              {state === "victory" ? <Crown size={38} /> : <Bike size={38} />}
            </div>
            <div className="modal-kicker">{state === "victory" ? "LIGHTHOUSE REACHED!" : "RIDE OVER"}</div>
            <h2>{state === "victory" ? "抵达灯塔湾！" : "车轮罢工啦！"}</h2>
            <p className="modal-desc">
              {state === "victory" ? (hud.isNewBest ? "太棒了！波波船长刷新了最佳分数纪录。" : "乘着海风稳稳冲线，灯塔管理员都为你鼓掌。") : hud.cause}
            </p>

            {state === "victory" && hud.isNewBest && <div className="new-best-banner"><Trophy size={16} /> 新纪录 · NEW BEST SCORE</div>}

            <div className="result-stats">
              <div className="wide"><small>本局总分</small><strong>{hud.score.toLocaleString()}</strong></div>
              <div><small>骑行用时</small><strong>{formatTime(hud.time)}</strong></div>
              <div><small>吃到小鱼</small><strong>{hud.fish} <Fish size={15} /></strong></div>
              <div><small>{state === "victory" ? "冲刺破坏" : "骑行里程"}</small><strong>{state === "victory" ? `${hud.smashed} 个` : `${Math.round(hud.progress * 100)}%`}</strong></div>
            </div>
            <div className="best-line"><Trophy size={15} /> 历史最佳 {hud.bestScore.toLocaleString()} 分 {hud.bestTime > 0 && `· 最快 ${formatTime(hud.bestTime)}`}</div>

            <div className="result-actions">
              <button className="btn btn-primary full" onClick={() => gameBridge.command("restart")}><RotateCcw size={20} /> 再骑一局 <kbd>Space</kbd></button>
              <button className="btn btn-secondary full" onClick={() => gameBridge.command("menu")}><HomeIcon size={17} /> 回到海滩</button>
            </div>
            <p className="storage-note">最佳纪录仅保存在当前浏览器本地</p>
          </section>
        </div>
      )}
    </div>
  );
}

function WavesIcon() {
  return (
    <svg width="18" height="14" viewBox="0 0 24 18" fill="none" aria-hidden="true">
      <path d="M2 6 Q7 2 12 6 T22 6 M2 12 Q7 8 12 12 T22 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function GaugeIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 17 A8 8 0 1 1 20 17" stroke="#159a9c" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M12 16 L16 10" stroke="#ef5d47" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="12" cy="16" r="2" fill="#16324a" />
    </svg>
  );
}
