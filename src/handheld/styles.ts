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
  --gp-grip-w: clamp(168px, 20.5vw, 198px);
  --gp-grip-w: clamp(168px, 20.5cqw, 198px);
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
  touch-action: none;
  container-type: inline-size;
}

.gp-hh[data-enabled="true"][data-fullscreen="true"] {
  width: 100%;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  border: 0;
  border-radius: 0 !important;
  contain: layout size;
  container-type: size;
}

.gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] {
  grid-template-rows: clamp(230px, 36.5%, 326px) auto auto minmax(0, 1.05fr) minmax(0, 1fr) auto;
  padding-bottom: max(14px, env(safe-area-inset-bottom));
}

.gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-bezel {
  height: 100%;
  padding: max(6px, env(safe-area-inset-top)) 8px 4px;
}

.gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-screen {
  min-height: 0;
}

.gp-hh[data-enabled="true"][data-fullscreen="true"] .gp-hh-screen ::slotted(*) {
  width: 100% !important;
  height: 100% !important;
  min-width: 0 !important;
  min-height: 0 !important;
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
  touch-action: manipulation;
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
   Paired [L][ZL] / [ZR][R] top shoulders + large outer D-Pad / ABXY +
   inward-tucked twin sticks + bottom outer − / + (inspired by ergonomic handhelds)
   ========================================================================== */
.gp-hh[data-enabled="true"][data-layout="switch"] {
  display: grid;
  grid-template-columns:
    calc(var(--gp-grip-w) + env(safe-area-inset-left))
    minmax(0, 1fr)
    calc(var(--gp-grip-w) + env(safe-area-inset-right));
  grid-template-rows: auto minmax(0, 1.05fr) minmax(0, 1.05fr) auto;
  grid-template-areas:
    "lsh  screen rsh"
    "dpad screen abxy"
    "lstk screen rstk"
    "sysl screen sysr";
  align-items: center;
  border-radius: 28px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-bezel {
  height: 100%;
  padding: 6px;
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
  padding: 6px 6px 3px;
}

.gp-hh[data-enabled="true"][data-layout="switch"][data-has-bezel="true"] .gp-hh-chin {
  display: flex;
  height: 26px;
  padding: 3px 6px 0;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-lsh {
  width: 100%;
  padding: 8px 8px 2px max(8px, env(safe-area-inset-left));
  justify-content: stretch;
  gap: 5px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-rsh {
  width: 100%;
  padding: 8px max(8px, env(safe-area-inset-right)) 2px 8px;
  justify-content: stretch;
  gap: 5px;
}

/* Sculpted top shoulder pair: outer L / R, inner linear ZL / ZR */
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-shoulder {
  flex: 0.92 1 0;
  min-width: 0;
  height: 44px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-shoulder-l {
  border-top-left-radius: 16px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-shoulder-r {
  border-top-right-radius: 16px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-trig {
  flex: 1.25 1 0;
  min-width: 0;
  height: 44px;
}

/* Outer D-Pad & ABXY centered cleanly in upper grip zone; sticks tucked gently inward below */
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-dpad {
  align-self: center;
  justify-self: center;
  padding: 4px 6px 2px max(6px, env(safe-area-inset-left));
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-abxy {
  align-self: center;
  justify-self: center;
  padding: 4px max(6px, env(safe-area-inset-right)) 2px 6px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-lstk {
  align-self: center;
  justify-self: center;
  padding: 2px 6px 2px max(6px, env(safe-area-inset-left));
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-rstk {
  align-self: center;
  justify-self: center;
  padding: 2px max(6px, env(safe-area-inset-right)) 2px 6px;
}

/* Bottom outer − / + utility buttons */
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-sysl {
  width: 100%;
  padding: 2px 10px max(8px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  justify-content: flex-start;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-sysr {
  width: 100%;
  padding: 2px max(12px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) 10px;
  justify-content: flex-end;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-sys {
  width: 36px;
  height: 24px;
  font-size: 14px;
}

/* Full ergonomic sizing for Switch grips on desktop / tablet height */
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"],
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] {
  width: 108px;
  height: 108px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"] .gp-hh-knob,
.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] .gp-hh-knob {
  width: 60px;
  height: 60px;
  font-size: 14px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-dpad-pad {
  width: 120px;
  height: 120px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-diamond {
  width: 144px;
  height: 144px;
}

.gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-face {
  width: 48px;
  height: 48px;
  font-size: 16px;
}

/* ==========================================================================
   POCKET LAYOUT (Portrait Monoblock Handheld: 0% screen overlap)
   Upper recessed glass screen + bezel chin + hinge + full ergonomic deck:
   [L][ZL] / [ZR][R] -> Large D-Pad / ABXY -> Symmetric Twin Sticks -> − / +
   ========================================================================== */
.gp-hh[data-enabled="true"][data-layout="pocket"] {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  grid-template-rows: auto auto auto minmax(0, 1.05fr) minmax(0, 1fr) auto;
  grid-template-areas:
    "screen screen screen"
    "hinge  hinge  hinge"
    "lsh    .      rsh"
    "dpad   .      abxy"
    "lstk   .      rstk"
    "sysl   spk    sysr";
  align-items: center;
  border-radius: 22px 22px 28px 28px;
  padding-bottom: max(12px, env(safe-area-inset-bottom));
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-bezel {
  padding: 6px 8px 4px;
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
  height: 10px;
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
  height: 5px;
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
  padding: 12px 6px 6px max(14px, env(safe-area-inset-left));
  justify-content: stretch;
  gap: 5px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-rsh {
  width: 100%;
  padding: 12px max(14px, env(safe-area-inset-right)) 6px 6px;
  justify-content: stretch;
  gap: 5px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-btn-shoulder {
  flex: 0.92 1 0;
  min-width: 0;
  height: 44px;
  font-size: 13px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-shoulder-l {
  border-top-left-radius: 14px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-shoulder-r {
  border-top-right-radius: 14px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-trig {
  flex: 1.2 1 0;
  min-width: 0;
  height: 44px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-trig-label {
  font-size: 13px;
}

/* Symmetric Portrait Deck: Big D-Pad & Big ABXY centered left/right, Twin Sticks centered below */
.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-dpad {
  padding: 6px 4px 6px max(14px, env(safe-area-inset-left));
  justify-self: center;
  align-self: center;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-abxy {
  padding: 6px max(14px, env(safe-area-inset-right)) 6px 4px;
  justify-self: center;
  align-self: center;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-lstk {
  padding: 4px 4px 4px max(14px, env(safe-area-inset-left));
  justify-self: center;
  align-self: center;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-rstk {
  padding: 4px max(14px, env(safe-area-inset-right)) 4px 4px;
  justify-self: center;
  align-self: center;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-sysl {
  justify-self: end;
  align-self: center;
  padding: 6px 6px 4px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-sysr {
  justify-self: start;
  align-self: center;
  padding: 6px 6px 4px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-spk {
  align-self: center;
  padding: 6px 4px 4px;
}

.gp-hh[data-enabled="true"][data-layout="pocket"] .gp-hh-btn-sys {
  width: 44px;
  height: 28px;
  font-size: 15px;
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
  transition: transform 65ms, background-color 85ms, border-color 85ms, box-shadow 110ms, opacity 120ms;
}

.gp-hh-trig[data-side="l2"] {
  flex-direction: row-reverse;
}

.gp-hh-trig[data-side="r2"] {
  flex-direction: row;
}

/* Invisible forgiving touch hitbox expansion (Apple HIG >= 48px effective targets without visual bloat) */
.gp-hh-btn::before {
  content: "";
  position: absolute;
  inset: -6px;
  border-radius: inherit;
}

.gp-hh-trig::before,
.gp-hh-btn-shoulder::before {
  content: "";
  position: absolute;
  inset: -8px -2px;
  border-radius: inherit;
}

.gp-hh-btn-sys::before {
  inset: -14px;
}

.gp-hh-trig[data-active="false"] {
  background: var(--gp-cap-muted-bg);
  border-color: var(--gp-cap-muted-border);
  color: var(--gp-cap-muted-text);
  box-shadow: none;
  opacity: 0.36;
}

.gp-hh-trig[data-pressed="true"],
.gp-hh-trig[data-flash="true"] {
  transform: scale(0.95);
  background: linear-gradient(180deg, #35a0ff 0%, var(--gp-accent) 100%);
  border-color: #8ad6ff;
  color: #ffffff;
  box-shadow: 0 0 0 4px rgba(10, 132, 255, 0.32), 0 0 20px 2px var(--gp-accent-glow);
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

.gp-hh-trig[data-pressed="true"] .gp-hh-trig-track,
.gp-hh-trig[data-flash="true"] .gp-hh-trig-track {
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

.gp-hh-trig[data-pressed="true"] .gp-hh-trig-fill,
.gp-hh-trig[data-flash="true"] .gp-hh-trig-fill {
  background: #ffffff;
}

.gp-hh-trig-meta {
  display: flex;
  flex-direction: column;
  line-height: 1;
  align-items: flex-start;
}

.gp-hh-trig[data-side="r2"] .gp-hh-trig-meta {
  align-items: flex-end;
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

.gp-hh-trig[data-pressed="true"] .gp-hh-trig-pct,
.gp-hh-trig[data-flash="true"] .gp-hh-trig-pct {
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
  transition: transform 65ms, background-color 85ms, border-color 85ms, box-shadow 110ms, opacity 120ms;
}

.gp-hh-btn[data-active="false"] {
  background: var(--gp-cap-muted-bg);
  border-color: var(--gp-cap-muted-border);
  color: var(--gp-cap-muted-text);
  box-shadow: none;
  opacity: 0.36;
}

.gp-hh-btn[data-pressed="true"],
.gp-hh-btn[data-flash="true"] {
  transform: scale(0.92);
  background: linear-gradient(180deg, #35a0ff 0%, var(--gp-accent) 100%);
  border-color: #8ad6ff;
  color: #ffffff;
  box-shadow: 0 0 0 4px rgba(10, 132, 255, 0.34), 0 0 22px 3px var(--gp-accent-glow);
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

/* --- Face Diamond (X / Y / A / B - zero Sony symbols) --- */
.gp-hh-diamond {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  grid-template-rows: repeat(3, 1fr);
  place-items: center;
  width: 132px;
  height: 132px;
  touch-action: none;
}

.gp-hh-diamond::before {
  content: "";
  position: absolute;
  inset: -8px -12px;
  border-radius: 999px;
  z-index: 0;
}

.gp-hh[data-layout="pocket"] .gp-hh-diamond {
  width: clamp(134px, 38vw, 168px);
  width: clamp(134px, 38cqw, 168px);
  height: clamp(134px, 38vw, 168px);
  height: clamp(134px, 38cqw, 168px);
}

.gp-hh-btn-face {
  z-index: 1;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  font-size: 15px;
  font-weight: 700;
}

.gp-hh[data-layout="pocket"] .gp-hh-btn-face {
  width: clamp(44px, 12.4vw, 56px);
  width: clamp(44px, 12.4cqw, 56px);
  height: clamp(44px, 12.4vw, 56px);
  height: clamp(44px, 12.4cqw, 56px);
  font-size: clamp(15px, 4.2vw, 19px);
  font-size: clamp(15px, 4.2cqw, 19px);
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
  width: 96px;
  height: 96px;
  border-radius: 999px;
  background: var(--gp-well-bg);
  border: 1px solid var(--gp-well-border);
  box-shadow: var(--gp-well-shadow);
  touch-action: none;
  cursor: pointer;
  transition: border-color 85ms, box-shadow 110ms, opacity 120ms;
}

/* Forgiving invisible capture zone around the stick well so blind thumb drops never miss */
.gp-hh-stick::before {
  content: "";
  position: absolute;
  inset: -10px -14px;
  border-radius: 999px;
}

.gp-hh[data-layout="pocket"] .gp-hh-stick[data-side="left"],
.gp-hh[data-layout="pocket"] .gp-hh-stick[data-side="right"] {
  width: clamp(108px, 30vw, 128px);
  width: clamp(108px, 30cqw, 128px);
  height: clamp(108px, 30vw, 128px);
  height: clamp(108px, 30cqw, 128px);
}

.gp-hh-stick[data-active="false"] {
  opacity: 0.36;
}

.gp-hh-stick[data-engaged="true"],
.gp-hh-stick[data-flash="true"] {
  border-color: var(--gp-accent-hi);
  box-shadow: var(--gp-well-shadow), 0 0 0 3px rgba(10, 132, 255, 0.34), 0 0 20px var(--gp-accent-glow);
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
  width: 52px;
  height: 52px;
  border-radius: 999px;
  border: 1px solid var(--gp-cap-border);
  background: var(--gp-cap-bg);
  color: var(--gp-cap-text);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.22);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Menlo, monospace;
  font-size: 13px;
  font-weight: 700;
  pointer-events: none;
  will-change: transform;
  transition: background-color 85ms, border-color 85ms, box-shadow 110ms;
}

.gp-hh[data-layout="pocket"] .gp-hh-stick[data-side="left"] .gp-hh-knob,
.gp-hh[data-layout="pocket"] .gp-hh-stick[data-side="right"] .gp-hh-knob {
  width: clamp(60px, 16.8vw, 72px);
  width: clamp(60px, 16.8cqw, 72px);
  height: clamp(60px, 16.8vw, 72px);
  height: clamp(60px, 16.8cqw, 72px);
  font-size: 14px;
}

.gp-hh-stick[data-engaged="true"] .gp-hh-knob,
.gp-hh-stick[data-flash="true"] .gp-hh-knob {
  background: linear-gradient(180deg, #35a0ff 0%, #0066d6 100%);
  border-color: #8ad6ff;
  color: #ffffff;
  box-shadow: 0 4px 16px var(--gp-accent-glow), inset 0 1px 0 rgba(255, 255, 255, 0.35);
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
  transition: border-color 85ms, box-shadow 110ms, opacity 120ms;
}

.gp-hh-dpad-pad::before {
  content: "";
  position: absolute;
  inset: -12px;
  border-radius: 24px;
}

.gp-hh[data-layout="pocket"] .gp-hh-dpad-pad {
  width: clamp(122px, 34.5vw, 146px);
  width: clamp(122px, 34.5cqw, 146px);
  height: clamp(122px, 34.5vw, 146px);
  height: clamp(122px, 34.5cqw, 146px);
  padding: 5px;
  border-radius: 22px;
}

.gp-hh-dpad-pad[data-active="false"] {
  opacity: 0.36;
}

.gp-hh-dpad-pad[data-pressed="true"],
.gp-hh-dpad-pad[data-flash="true"],
.gp-hh-dpad-pad[data-active="false"]:has(.gp-hh-dpad-arm[data-pressed="true"]),
.gp-hh-dpad-pad[data-active="false"]:has(.gp-hh-dpad-arm[data-flash="true"]) {
  border-color: var(--gp-accent-hi);
  box-shadow: var(--gp-well-shadow), 0 0 0 3px rgba(10, 132, 255, 0.3), 0 0 18px var(--gp-accent-glow);
  opacity: 1;
}

.gp-hh-dpad-arm {
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--gp-dpad-border);
  background: var(--gp-dpad-bg);
  color: var(--gp-cap-text);
  font-size: 12px;
  line-height: 1;
  pointer-events: none;
  transition: background-color 70ms, border-color 70ms, box-shadow 95ms;
}

.gp-hh-dpad-arm[data-active="false"] {
  background: var(--gp-dpad-muted-bg);
  opacity: 0.55;
}

.gp-hh-dpad-arm[data-pressed="true"],
.gp-hh-dpad-arm[data-flash="true"] {
  background: linear-gradient(180deg, #35a0ff 0%, var(--gp-accent) 100%);
  border-color: #8ad6ff;
  color: #ffffff;
  box-shadow: 0 0 16px var(--gp-accent-glow);
  opacity: 1;
}

.gp-hh-dpad-u { grid-column: 2; grid-row: 1; border-radius: 6px 6px 0 0; border-bottom: 0; }
.gp-hh-dpad-l { grid-column: 1; grid-row: 2; border-radius: 6px 0 0 6px; border-right: 0; }
.gp-hh-dpad-c { grid-column: 2; grid-row: 2; background: var(--gp-dpad-bg); pointer-events: none; }
.gp-hh-dpad-r { grid-column: 3; grid-row: 2; border-radius: 0 6px 6px 0; border-left: 0; }
.gp-hh-dpad-d { grid-column: 2; grid-row: 3; border-radius: 0 0 6px 6px; border-top: 0; }

/* Fine-pointer desktop hover feedback (strictly scoped so touch devices never get sticky hover
   and hover never overrides active pressed/flash glow) */
@media (hover: hover) and (pointer: fine) {
  .gp-hh-btn:hover:not([data-pressed="true"]):not([data-flash="true"]),
  .gp-hh-trig:hover:not([data-pressed="true"]):not([data-flash="true"]) {
    border-color: var(--gp-accent-hi);
    box-shadow: var(--gp-cap-shadow), 0 0 0 2px rgba(10, 132, 255, 0.25);
    opacity: 1;
  }
  .gp-hh-dpad-pad:hover:not([data-pressed="true"]):not([data-flash="true"]),
  .gp-hh-stick:hover:not([data-engaged="true"]):not([data-flash="true"]) {
    border-color: rgba(90, 200, 250, 0.65);
    box-shadow: var(--gp-well-shadow), 0 0 0 2px rgba(10, 132, 255, 0.22);
    opacity: 1;
  }
  .gp-hh-stick:hover:not([data-engaged="true"]):not([data-flash="true"]) .gp-hh-knob {
    border-color: var(--gp-accent-hi);
  }
}

/* Compact height tuning for mobile landscape phones (340-430px tall) */
@media (max-height: 430px) {
  .gp-hh[data-enabled="true"][data-layout="switch"] {
    --gp-grip-w: clamp(142px, 19.2vw, 172px);
  }
  .gp-hh[data-enabled="true"][data-layout="switch"][data-has-bezel="true"] .gp-hh-bezel {
    padding: 4px 4px 2px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"][data-has-bezel="true"] .gp-hh-chin {
    height: 24px;
    padding: 2px 4px 0;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-lsh {
    padding: 6px 6px 2px max(6px, env(safe-area-inset-left));
    gap: 4px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-rsh {
    padding: 6px max(6px, env(safe-area-inset-right)) 2px 6px;
    gap: 4px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-trig,
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-shoulder {
    height: 38px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-dpad {
    padding: 2px 4px 0 max(4px, env(safe-area-inset-left));
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-abxy {
    padding: 2px max(4px, env(safe-area-inset-right)) 0 4px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-lstk {
    padding: 0 6px 0 max(4px, env(safe-area-inset-left));
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-rstk {
    padding: 0 max(4px, env(safe-area-inset-right)) 0 6px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-sysl {
    padding: 0 8px max(6px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left));
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-sysr {
    padding: 0 max(8px, env(safe-area-inset-right)) max(6px, env(safe-area-inset-bottom)) 8px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-sys {
    width: 32px;
    height: 20px;
    font-size: 12px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"],
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] {
    width: 96px;
    height: 96px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"] .gp-hh-knob,
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] .gp-hh-knob {
    width: 54px;
    height: 54px;
    font-size: 13px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-dpad-pad {
    width: 102px;
    height: 102px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-diamond {
    width: 124px;
    height: 124px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-face {
    width: 42px;
    height: 42px;
    font-size: 14px;
  }
}

/* Ultra-short landscape tuning (e.g. Chrome/Safari iOS with address bar <= 340px tall) */
@media (max-height: 340px) {
  .gp-hh[data-enabled="true"][data-layout="switch"] {
    --gp-grip-w: clamp(134px, 18.6vw, 156px);
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-trig,
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-shoulder {
    height: 34px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"],
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] {
    width: 90px;
    height: 90px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="left"] .gp-hh-knob,
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-stick[data-side="right"] .gp-hh-knob {
    width: 50px;
    height: 50px;
    font-size: 12px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-dpad-pad {
    width: 94px;
    height: 94px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-diamond {
    width: 118px;
    height: 118px;
  }
  .gp-hh[data-enabled="true"][data-layout="switch"] .gp-hh-btn-face {
    width: 40px;
    height: 40px;
    font-size: 14px;
  }
}

/* Compact height tuning for shorter portrait phones (e.g. iPhone SE 375x667) */
@media (max-height: 700px) {
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] {
    grid-template-rows: clamp(202px, 34.5%, 262px) auto auto minmax(0, 1.05fr) minmax(0, 1fr) auto;
    padding-bottom: max(8px, env(safe-area-inset-bottom));
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-bezel {
    padding: max(4px, env(safe-area-inset-top)) 6px 3px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-chin {
    height: 24px;
    padding: 2px 6px 0;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-hinge {
    height: 8px;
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
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-stick[data-side="left"],
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-stick[data-side="right"] {
    width: 98px;
    height: 98px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-stick[data-side="left"] .gp-hh-knob,
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-stick[data-side="right"] .gp-hh-knob {
    width: 54px;
    height: 54px;
    font-size: 13px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-dpad-pad {
    width: 112px;
    height: 112px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-diamond {
    width: 130px;
    height: 130px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-btn-face {
    width: 44px;
    height: 44px;
    font-size: 15px;
  }
  .gp-hh[data-enabled="true"][data-fullscreen="true"][data-layout="pocket"] .gp-hh-btn-sys {
    width: 38px;
    height: 24px;
    font-size: 13px;
  }
}
`;
