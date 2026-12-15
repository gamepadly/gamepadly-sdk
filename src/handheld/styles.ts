/**
 * Self-contained Shadow DOM CSS for `@gamepadly/sdk/handheld`.
 * Zero external dependencies, 100% isolated from host page stylesheets.
 * Supports two true hardware chassis layouts (Switch split-grip landscape & Pocket monoblock portrait)
 * with 0% overlap on the recessed game screen `<slot>`, plus 3 original industrial themes.
 */
export const HANDHELD_STYLES = /* css */ `
:host {
  display: block;
  box-sizing: border-box;
  width: 100%;
  font-family: "Inter Variable", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  -webkit-tap-highlight-color: transparent;
}

*, *::before, *::after {
  box-sizing: border-box;
}

/* --- Theme tokens (100% original Apple / Pocket industrial palettes; zero trademark colors) --- */
.gp-hh {
  --gp-shell-bg: linear-gradient(180deg, #27272c 0%, #1c1c20 58%, #161619 100%);
  --gp-shell-border: rgba(255, 255, 255, 0.11);
  --gp-shell-shadow: 0 18px 42px -14px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.12);
  --gp-grip-seam: rgba(0, 0, 0, 0.42);
  --gp-bezel-bg: #0f0f12;
  --gp-bezel-ring: rgba(255, 255, 255, 0.08);
  --gp-well-bg: #111114;
  --gp-well-border: rgba(255, 255, 255, 0.09);
  --gp-well-shadow: inset 0 3px 8px rgba(0, 0, 0, 0.72);
  --gp-cap-bg: linear-gradient(180deg, #43434a 0%, #2d2d33 100%);
  --gp-cap-border: rgba(255, 255, 255, 0.23);
  --gp-cap-shadow: 0 3px 9px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.2);
  --gp-cap-text: #f7f7f9;
  --gp-cap-muted-bg: #222227;
  --gp-cap-muted-border: rgba(255, 255, 255, 0.06);
  --gp-cap-muted-text: rgba(255, 255, 255, 0.42);
  --gp-dpad-bg: #36363d;
  --gp-dpad-border: rgba(255, 255, 255, 0.16);
  --gp-dpad-muted-bg: #232328;
  --gp-accent: #0a84ff;
  --gp-accent-hi: #5ac8fa;
  --gp-accent-glow: rgba(10, 132, 255, 0.45);
  --gp-led: #30d158;
  --gp-speaker-dot: rgba(255, 255, 255, 0.18);
  --gp-sys-bg: rgba(255, 255, 255, 0.08);
  --gp-sys-text: rgba(255, 255, 255, 0.72);
  --gp-hinge-bg: linear-gradient(180deg, rgba(0, 0, 0, 0.56) 0%, rgba(255, 255, 255, 0.09) 38%, rgba(255, 255, 255, 0.03) 62%, rgba(0, 0, 0, 0.45) 100%);
  --gp-hinge-seam: rgba(0, 0, 0, 0.52);
  --gp-grip-w: clamp(154px, 16.5vw, 176px);
  width: 100%;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.gp-hh[data-theme="classic"] {
  --gp-shell-bg: linear-gradient(180deg, #efede7 0%, #e4e1d9 62%, #d8d4ca 100%);
  --gp-shell-border: rgba(28, 28, 30, 0.14);
  --gp-shell-shadow: 0 18px 40px -14px rgba(28, 28, 30, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.85);
  --gp-grip-seam: rgba(28, 28, 30, 0.1);
  --gp-bezel-bg: #17171a;
  --gp-bezel-ring: rgba(255, 255, 255, 0.09);
  --gp-well-bg: #ccc8be;
  --gp-well-border: rgba(28, 28, 30, 0.14);
  --gp-well-shadow: inset 0 2px 6px rgba(28, 28, 30, 0.24);
  --gp-cap-bg: linear-gradient(180deg, #3c3c41 0%, #26262a 100%);
  --gp-cap-border: rgba(28, 28, 30, 0.35);
  --gp-cap-shadow: 0 3px 6px rgba(28, 28, 30, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.18);
  --gp-cap-text: #ffffff;
  --gp-cap-muted-bg: #c6c2b8;
  --gp-cap-muted-border: rgba(28, 28, 30, 0.12);
  --gp-cap-muted-text: rgba(28, 28, 30, 0.5);
  --gp-dpad-bg: #323236;
  --gp-dpad-border: rgba(28, 28, 30, 0.28);
  --gp-dpad-muted-bg: #bab6ac;
  --gp-accent: #007aff;
  --gp-accent-hi: #5ac8fa;
  --gp-accent-glow: rgba(0, 122, 255, 0.38);
  --gp-led: #34c759;
  --gp-speaker-dot: rgba(28, 28, 30, 0.22);
  --gp-sys-bg: rgba(28, 28, 30, 0.08);
  --gp-sys-text: #48484a;
  --gp-hinge-bg: linear-gradient(180deg, rgba(28, 28, 30, 0.16) 0%, rgba(255, 255, 255, 0.65) 42%, rgba(28, 28, 30, 0.06) 72%, rgba(28, 28, 30, 0.18) 100%);
  --gp-hinge-seam: rgba(28, 28, 30, 0.14);
}

.gp-hh[data-theme="midnight"] {
  --gp-shell-bg: linear-gradient(180deg, #16161a 0%, #101013 100%);
  --gp-shell-border: rgba(255, 255, 255, 0.09);
  --gp-shell-shadow: 0 20px 48px -12px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  --gp-bezel-bg: #08080a;
  --gp-well-bg: #0b0b0e;
  --gp-cap-bg: linear-gradient(180deg, #2d2d33 0%, #1e1e23 100%);
  --gp-cap-muted-bg: #18181d;
  --gp-hinge-bg: linear-gradient(180deg, rgba(0, 0, 0, 0.72) 0%, rgba(255, 255, 255, 0.07) 40%, rgba(0, 0, 0, 0.6) 100%);
  --gp-hinge-seam: rgba(0, 0, 0, 0.7);
}

/* --- Passthrough mode (desktop default or auto-folded when real controller connects): 0 visual overhead --- */
.gp-hh[data-enabled="false"] {
  display: block;
  width: 100%;
  height: 100%;
  background: none;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  padding: 0;
}

.gp-hh[data-enabled="false"] .gp-hh-ctrl,
.gp-hh[data-enabled="false"] .gp-hh-chin,
.gp-hh[data-enabled="false"] .gp-hh-hinge,
.gp-hh[data-enabled="false"] .gp-hh-spk {
  display: none !important;
}

.gp-hh[data-enabled="false"] .gp-hh-bezel,
.gp-hh[data-enabled="false"] .gp-hh-screen {
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  margin: 0;
  background: transparent;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}

/* --- Active Chassis Base --- */
.gp-hh[data-enabled="true"] {
  background: var(--gp-shell-bg);
  border: 1px solid var(--gp-shell-border);
  box-shadow: var(--gp-shell-shadow);
  overflow: hidden;
  overscroll-behavior: contain;
}

.gp-hh[data-enabled="true"][data-fullscreen="true"] {
  height: 100%;
  border: 0;
  border-radius: 0 !important;
}

.gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] {
  grid-template-rows: clamp(350px, 46dvh, 432px) auto auto auto auto minmax(0, 1fr);
  padding-bottom: max(18px, env(safe-area-inset-bottom));
}

.gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-bezel {
  height: 100%;
  padding: max(8px, env(safe-area-inset-top)) 8px 5px;
}

.gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-screen {
  min-height: 300px;
}

/* --- Screen Bezel (100% unobstructed slot) --- */
.gp-hh-bezel {
  grid-area: screen;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--gp-bezel-bg);
}

.gp-hh-screen {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  background: #000000;
  box-shadow: inset 0 0 0 1px var(--gp-bezel-ring);
}

.gp-hh-chin {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  height: 30px;
  padding: 5px 8px 1px;
  color: rgba(255, 255, 255, 0.5);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.gp-hh-chin-default {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 0 4px;
}

.gp-hh-chin ::slotted([slot="bezel"]) {
  display: flex;
  align-items: center;
  justify-content: space-evenly;
  width: 100%;
  height: 100%;
}

.gp-hh-led-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.gp-hh-led {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--gp-led);
  box-shadow: 0 0 8px var(--gp-led);
}

.gp-hh-speaker {
  display: inline-flex;
  gap: 4px;
  align-items: center;
}

.gp-hh-speaker i {
  display: block;
  width: 3px;
  height: 3px;
  border-radius: 999px;
  background: var(--gp-speaker-dot);
}

/* ==========================================================================
   SWITCH LAYOUT (Landscape Split-Grip Handheld: 0% screen overlap)
   Ergonomic top shoulder bar + upper-inner −/+ + clustered center thumb zones
   ========================================================================== */
.gp-hh[data-enabled="true"][data-layout="switch"] {
  display: grid;
  grid-template-columns: var(--gp-grip-w) minmax(0, 1fr) var(--gp-grip-w);
  grid-template-rows: auto auto minmax(0, 1.15fr) minmax(0, 1fr);
  grid-template-areas:
    "lsh  screen rsh"
    "sysl screen sysr"
    "lstk screen abxy"
    "dpad screen rstk";
  align-items: center;
  border-radius: 28px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-bezel {
  height: 100%;
  padding: 8px;
  border-left: 1px solid var(--gp-grip-seam);
  border-right: 1px solid var(--gp-grip-seam);
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-screen {
  border-radius: 12px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-chin,
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-hinge,
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-spk {
  display: none;
}

.gp-hh[data-enabled="true"][data-layout="switch"][data-has-bezel="true"] .gp-hh-bezel {
  padding: 8px 8px 4px;
}

.gp-hh[data-enabled="true"][data-layout="switch"][data-has-bezel="true"] .gp-hh-chin {
  display: flex;
  height: 28px;
  padding: 4px 6px 0;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-lsh {
  width: 100%;
  padding: 10px 10px 4px max(10px, env(safe-area-inset-left));
  justify-content: stretch;
  gap: 6px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-rsh {
  width: 100%;
  padding: 10px max(10px, env(safe-area-inset-right)) 4px 10px;
  justify-content: stretch;
  gap: 6px;
}

/* Full-width sculpted top shoulder bars contouring the outer grip corners */
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-trig {
  flex: 1.35 1 0;
  min-width: 0;
  height: 44px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-trig[data-side="l2"] {
  border-top-left-radius: 18px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-trig[data-side="r2"] {
  border-top-right-radius: 18px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-shoulder {
  flex: 0.95 1 0;
  min-width: 0;
  height: 44px;
}

/* Switch-style upper-inner − / + placement just beneath L1 / R1 */
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-sysl {
  width: 100%;
  padding: 4px 12px 0 max(10px, env(safe-area-inset-left));
  justify-content: flex-end;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-sysr {
  width: 100%;
  padding: 4px max(10px, env(safe-area-inset-right)) 0 12px;
  justify-content: flex-start;
}

/* Cluster primary & secondary thumb rows around the natural grip centerline (no dead middle chasm) */
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-lstk {
  align-self: end;
  padding: 6px 8px 14px max(8px, env(safe-area-inset-left));
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-abxy {
  align-self: end;
  padding: 6px max(8px, env(safe-area-inset-right)) 14px 8px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-dpad {
  align-self: start;
  padding: 14px 8px max(16px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left));
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-rstk {
  align-self: start;
  padding: 14px max(8px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) 8px;
}

/* Full ergonomic sizing for Switch grips on desktop / tablet height */
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"] {
  width: 94px;
  height: 94px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"] .gp-hh-knob {
  width: 44px;
  height: 44px;
  font-size: 11px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] {
  width: 82px;
  height: 82px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] .gp-hh-knob {
  width: 38px;
  height: 38px;
  font-size: 11px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-dpad-pad {
  width: 86px;
  height: 86px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-diamond {
  width: 118px;
  height: 118px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-face {
  width: 40px;
  height: 40px;
  font-size: 13px;
}

/* ==========================================================================
   POCKET LAYOUT (Portrait Clamshell / Monoblock Handheld: 0% screen overlap)
   Upper recessed glass screen + bezel chin + machined hinge + full lower deck
   ========================================================================== */
.gp-hh[data-enabled="true"][data-layout="pocket"] {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  grid-template-rows: auto auto auto auto auto auto;
  grid-template-areas:
    "screen screen screen"
    "hinge  hinge  hinge"
    "lsh    .      rsh"
    "lstk   .      abxy"
    "dpad   .      rstk"
    "sysl   spk    sysr";
  align-items: center;
  border-radius: 22px 22px 28px 28px;
  padding-bottom: max(14px, env(safe-area-inset-bottom));
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-bezel {
  padding: 8px 8px 5px;
  border-bottom: 1px solid var(--gp-hinge-seam);
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-screen {
  border-radius: 12px;
}

.gp-hh-hinge {
  grid-area: hinge;
  display: grid;
  grid-template-columns: 42px 1fr 42px;
  align-items: center;
  gap: 6px;
  height: 14px;
  padding: 0 12px;
  background: var(--gp-hinge-bg);
  border-bottom: 1px solid var(--gp-hinge-seam);
}

.gp-hh-hinge-cap {
  display: flex;
  align-items: center;
  height: 100%;
}

.gp-hh-hinge-cap-r {
  justify-content: flex-end;
}

.gp-hh-hinge-barrel {
  display: block;
  height: 6px;
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.1) 0%, rgba(0, 0, 0, 0.25) 100%);
  box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.08), 0 1px 0 rgba(0, 0, 0, 0.28);
}

.gp-hh-spk {
  grid-area: spk;
  display: grid;
  grid-template-columns: repeat(3, 4px);
  gap: 4px;
  align-items: center;
  justify-content: center;
  padding: 6px 14px 2px;
}

.gp-hh-spk i {
  display: block;
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: var(--gp-speaker-dot);
  box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.35);
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-lsh {
  width: 100%;
  padding: 14px 4px 10px max(14px, env(safe-area-inset-left));
  justify-content: stretch;
  gap: 6px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-rsh {
  width: 100%;
  padding: 14px max(14px, env(safe-area-inset-right)) 10px 4px;
  justify-content: stretch;
  gap: 6px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-trig {
  flex: 1.35 1 0;
  min-width: 0;
  height: 48px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-trig[data-side="l2"] {
  border-top-left-radius: 16px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-trig[data-side="r2"] {
  border-top-right-radius: 16px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-btn-shoulder {
  flex: 0.9 1 0;
  min-width: 0;
  height: 48px;
}

/* Ergonomic thumb-arc clustering in Pocket mode:
   Primary outer controls (L-Stick / ABXY) sit cleanly beneath shoulders;
   Secondary controls (D-Pad / R-Stick) tuck gently inward along natural bottom-palm thumb swing. */
.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-lstk {
  padding: 12px 4px 12px max(22px, env(safe-area-inset-left));
  justify-self: start;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-abxy {
  padding: 10px max(18px, env(safe-area-inset-right)) 10px 4px;
  justify-self: end;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-dpad {
  padding: 12px 6px 8px max(68px, env(safe-area-inset-left));
  justify-self: start;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-rstk {
  padding: 12px max(64px, env(safe-area-inset-right)) 8px 6px;
  justify-self: end;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-sysl {
  justify-self: end;
  align-self: end;
  padding: 10px 6px 4px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-sysr {
  justify-self: start;
  align-self: end;
  padding: 10px 6px 4px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-spk {
  align-self: end;
  padding: 10px 14px 4px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-btn-sys {
  width: 36px;
  height: 22px;
}

/* --- Control Zones --- */
.gp-hh-ctrl {
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  overscroll-behavior: contain;
}

.gp-hh-lsh { grid-area: lsh; gap: 5px; }
.gp-hh-rsh { grid-area: rsh; gap: 5px; }
.gp-hh-lstk { grid-area: lstk; }
.gp-hh-rstk { grid-area: rstk; }
.gp-hh-dpad { grid-area: dpad; }
.gp-hh-abxy { grid-area: abxy; }
.gp-hh-sysl { grid-area: sysl; }
.gp-hh-sysr { grid-area: sysr; }

/* --- Linear Analog Triggers (L2 / R2) --- */
.gp-hh-trig {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  height: 40px;
  min-width: 60px;
  padding: 0 8px;
  border-radius: 11px;
  border: 1px solid var(--gp-cap-border);
  background: var(--gp-cap-bg);
  color: var(--gp-cap-text);
  box-shadow: var(--gp-cap-shadow);
  font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Menlo, monospace;
  cursor: pointer;
  touch-action: none;
  transition: background-color 75ms, border-color 75ms, box-shadow 75ms, opacity 120ms;
}

.gp-hh-trig[data-side="r2"] {
  flex-direction: row-reverse;
}

/* Invisible forgiving touch hitbox expansion (Apple HIG >= 46px effective targets without visual bloat) */
.gp-hh-trig::before,
.gp-hh-btn::before {
  content: "";
  position: absolute;
  inset: -4px;
  border-radius: inherit;
}

.gp-hh-btn-sys::before {
  inset: -8px;
}

.gp-hh-trig[data-active="false"] {
  background: var(--gp-cap-muted-bg);
  border-color: var(--gp-cap-muted-border);
  color: var(--gp-cap-muted-text);
  box-shadow: none;
  opacity: 0.36;
}

.gp-hh-trig[data-pressed="true"] {
  background: var(--gp-accent);
  border-color: var(--gp-accent-hi);
  color: #ffffff;
  box-shadow: 0 0 16px var(--gp-accent-glow);
  opacity: 1;
}

.gp-hh-trig-track {
  position: relative;
  width: 5px;
  height: 26px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.38);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1);
  overflow: hidden;
  flex-shrink: 0;
}

.gp-hh-trig[data-pressed="true"] .gp-hh-trig-track {
  background: rgba(255, 255, 255, 0.28);
}

.gp-hh-trig-fill {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 0%;
  border-radius: 999px;
  background: var(--gp-accent);
}

.gp-hh-trig[data-pressed="true"] .gp-hh-trig-fill {
  background: #ffffff;
}

.gp-hh-trig-meta {
  display: flex;
  flex-direction: column;
  line-height: 1;
  align-items: flex-end;
}

.gp-hh-trig[data-side="r2"] .gp-hh-trig-meta {
  align-items: flex-start;
}

.gp-hh-trig-label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
}

.gp-hh-trig-pct {
  margin-top: 2px;
  font-size: 9px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--gp-accent-hi);
  min-height: 9px;
}

.gp-hh-trig[data-pressed="true"] .gp-hh-trig-pct {
  color: rgba(255, 255, 255, 0.96);
}

/* --- Shoulder Buttons (L1 / R1) --- */
.gp-hh-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--gp-cap-border);
  background: var(--gp-cap-bg);
  color: var(--gp-cap-text);
  box-shadow: var(--gp-cap-shadow);
  cursor: pointer;
  touch-action: none;
  line-height: 1;
  transition: transform 60ms, background-color 75ms, border-color 75ms, box-shadow 75ms, opacity 120ms;
}

.gp-hh-btn[data-active="false"] {
  background: var(--gp-cap-muted-bg);
  border-color: var(--gp-cap-muted-border);
  color: var(--gp-cap-muted-text);
  box-shadow: none;
  opacity: 0.36;
}

.gp-hh-btn[data-pressed="true"] {
  transform: scale(0.93);
  background: var(--gp-accent);
  border-color: var(--gp-accent-hi);
  color: #ffffff;
  box-shadow: 0 0 14px var(--gp-accent-glow);
  opacity: 1;
}

.gp-hh-btn-shoulder {
  height: 40px;
  min-width: 38px;
  padding: 0 7px;
  border-radius: 11px;
  font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Menlo, monospace;
  font-size: 11px;
  font-weight: 700;
}

/* --- System Pill Buttons (− / +) --- */
.gp-hh-btn-sys {
  width: 24px;
  height: 18px;
  border-radius: 999px;
  border: 1px solid var(--gp-well-border);
  background: var(--gp-sys-bg);
  color: var(--gp-sys-text);
  box-shadow: none;
  font-size: 12px;
  font-weight: 700;
}

/* --- Face Diamond (A / B / X / Y — zero Sony symbols) --- */
.gp-hh-diamond {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  grid-template-rows: repeat(3, 1fr);
  place-items: center;
  width: 108px;
  height: 108px;
  touch-action: none;
}

.gp-hh[data-layout="pocket"] .gp-hh-diamond {
  width: 124px;
  height: 124px;
}

.gp-hh-btn-face {
  width: 38px;
  height: 38px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
}

.gp-hh[data-layout="pocket"] .gp-hh-btn-face {
  width: 42px;
  height: 42px;
  font-size: 14px;
}

.gp-hh-pos-n { grid-column: 2; grid-row: 1; }
.gp-hh-pos-w { grid-column: 1; grid-row: 2; }
.gp-hh-pos-e { grid-column: 3; grid-row: 2; }
.gp-hh-pos-s { grid-column: 2; grid-row: 3; }

/* --- Analog Sticks --- */
.gp-hh-stick {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 82px;
  height: 82px;
  border-radius: 999px;
  background: var(--gp-well-bg);
  border: 1px solid var(--gp-well-border);
  box-shadow: var(--gp-well-shadow);
  touch-action: none;
  cursor: pointer;
  transition: border-color 75ms, box-shadow 75ms, opacity 120ms;
}

/* Forgiving invisible capture zone around the stick well so blind thumb drops never miss */
.gp-hh-stick::before {
  content: "";
  position: absolute;
  inset: -12px -16px;
  border-radius: 999px;
}

.gp-hh[data-layout="switch"] .gp-hh-stick[data-side="right"] {
  width: 72px;
  height: 72px;
}

.gp-hh[data-layout="pocket"] .gp-hh-stick[data-side="left"] {
  width: 98px;
  height: 98px;
}

.gp-hh[data-layout="pocket"] .gp-hh-stick[data-side="right"] {
  width: 80px;
  height: 80px;
}

.gp-hh-stick[data-active="false"] {
  opacity: 0.36;
}

.gp-hh-stick[data-engaged="true"] {
  border-color: var(--gp-accent);
  box-shadow: var(--gp-well-shadow), 0 0 0 1px var(--gp-accent-glow);
  opacity: 1;
}

.gp-hh-stick-dot {
  position: absolute;
  width: 3px;
  height: 3px;
  border-radius: 999px;
  background: var(--gp-speaker-dot);
  pointer-events: none;
}
.gp-hh-stick-dot.n { top: 5px; }
.gp-hh-stick-dot.s { bottom: 5px; }
.gp-hh-stick-dot.w { left: 5px; }
.gp-hh-stick-dot.e { right: 5px; }

.gp-hh-knob {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  border: 1px solid var(--gp-cap-border);
  background: var(--gp-cap-bg);
  color: var(--gp-cap-text);
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Menlo, monospace;
  font-size: 10px;
  font-weight: 700;
  pointer-events: none;
  will-change: transform;
}

.gp-hh[data-layout="pocket"] .gp-hh-stick[data-side="left"] .gp-hh-knob {
  width: 44px;
  height: 44px;
  font-size: 11px;
}

.gp-hh[data-layout="pocket"] .gp-hh-stick[data-side="right"] .gp-hh-knob {
  width: 36px;
  height: 36px;
}

.gp-hh-stick[data-engaged="true"] .gp-hh-knob {
  background: linear-gradient(180deg, var(--gp-accent) 0%, #0066d6 100%);
  border-color: var(--gp-accent-hi);
  color: #ffffff;
  box-shadow: 0 4px 14px var(--gp-accent-glow);
}

/* --- Precision 8-Way D-Pad --- */
.gp-hh-dpad-pad {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  grid-template-rows: repeat(3, 1fr);
  width: 76px;
  height: 76px;
  padding: 4px;
  border-radius: 16px;
  background: var(--gp-well-bg);
  border: 1px solid var(--gp-well-border);
  box-shadow: var(--gp-well-shadow);
  touch-action: none;
  cursor: pointer;
}

.gp-hh-dpad-pad::before {
  content: "";
  position: absolute;
  inset: -8px;
  border-radius: 20px;
}

.gp-hh[data-layout="pocket"] .gp-hh-dpad-pad {
  width: 84px;
  height: 84px;
}

.gp-hh-dpad-pad[data-active="false"] {
  opacity: 0.36;
}

.gp-hh-dpad-arm {
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--gp-dpad-border);
  background: var(--gp-dpad-bg);
  color: var(--gp-cap-text);
  font-size: 9px;
  line-height: 1;
  pointer-events: none;
  transition: background-color 60ms, border-color 60ms;
}

.gp-hh-dpad-arm[data-active="false"] {
  background: var(--gp-dpad-muted-bg);
  opacity: 0.55;
}

.gp-hh-dpad-arm[data-pressed="true"] {
  background: var(--gp-accent);
  border-color: var(--gp-accent-hi);
  color: #ffffff;
  box-shadow: 0 0 10px var(--gp-accent-glow);
  opacity: 1;
}

.gp-hh-dpad-u { grid-column: 2; grid-row: 1; border-radius: 6px 6px 0 0; border-bottom: 0; }
.gp-hh-dpad-l { grid-column: 1; grid-row: 2; border-radius: 6px 0 0 6px; border-right: 0; }
.gp-hh-dpad-c { grid-column: 2; grid-row: 2; background: var(--gp-dpad-bg); pointer-events: none; }
.gp-hh-dpad-r { grid-column: 3; grid-row: 2; border-radius: 0 6px 6px 0; border-left: 0; }
.gp-hh-dpad-d { grid-column: 2; grid-row: 3; border-radius: 0 0 6px 6px; border-top: 0; }

/* Compact height tuning for short landscape phones (e.g. 360-390px tall) */
@media (max-height: 430px) {
  .gp-hh[data-enabled="true"][data-layout="switch"] {
    --gp-grip-w: clamp(144px, 18.2vw, 158px);
  }
  .gp-hh[data-enabled="true"][data-layout="switch"][data-has-bezel="true"] .gp-hh-bezel {
    padding: 6px 6px 3px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"][data-has-bezel="true"] .gp-hh-chin {
    height: 24px;
    padding: 3px 4px 0;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-lsh {
    padding: 8px 8px 2px max(8px, env(safe-area-inset-left));
    gap: 5px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-rsh {
    padding: 8px max(8px, env(safe-area-inset-right)) 2px 8px;
    gap: 5px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-trig,
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-shoulder {
    height: 42px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-lstk,
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-abxy {
    padding-bottom: 10px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-dpad,
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-rstk {
    padding-top: 10px;
    padding-bottom: max(10px, env(safe-area-inset-bottom));
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"] {
    width: 84px;
    height: 84px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"] .gp-hh-knob {
    width: 38px;
    height: 38px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] {
    width: 70px;
    height: 70px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] .gp-hh-knob {
    width: 32px;
    height: 32px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-dpad-pad {
    width: 74px;
    height: 74px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-diamond {
    width: 108px;
    height: 108px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-face {
    width: 38px;
    height: 38px;
    font-size: 12px;
  }
}

/* Compact height tuning for shorter portrait phones (e.g. iPhone SE 375x667) */
@media (max-height: 700px) {
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] {
    grid-template-rows: 340px auto auto auto auto minmax(0, 1fr);
    padding-bottom: max(10px, env(safe-area-inset-bottom));
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-bezel {
    padding: max(6px, env(safe-area-inset-top)) 6px 4px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-chin {
    height: 26px;
    padding: 3px 6px 0;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-hinge {
    height: 10px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-lsh,
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-rsh {
    padding-top: 8px;
    padding-bottom: 4px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-trig,
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-btn-shoulder {
    height: 38px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-lstk {
    padding: 6px 4px 6px max(18px, env(safe-area-inset-left));
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-abxy {
    padding: 4px max(14px, env(safe-area-inset-right)) 4px 4px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-dpad {
    padding: 4px 4px 4px max(56px, env(safe-area-inset-left));
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-rstk {
    padding: 4px max(52px, env(safe-area-inset-right)) 4px 4px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-stick[data-side="left"] {
    width: 78px;
    height: 78px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-stick[data-side="left"] .gp-hh-knob {
    width: 35px;
    height: 35px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-stick[data-side="right"] {
    width: 68px;
    height: 68px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-stick[data-side="right"] .gp-hh-knob {
    width: 30px;
    height: 30px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-dpad-pad {
    width: 72px;
    height: 72px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-diamond {
    width: 102px;
    height: 102px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-btn-face {
    width: 34px;
    height: 34px;
    font-size: 12px;
  }
}
`;
