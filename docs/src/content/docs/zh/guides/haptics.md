---
title: 触觉反馈
description: 播放跨品牌触觉反馈预设、自定义脉冲、扫频、组合效果与持续纹理，自动路由至 DualSense 音圈、Switch Pro HD 震动或双马达。
sidebar:
  order: 4
---

每次触觉调用都会选用当前最好的输出（DualSense 音圈、Switch Pro HD 震动、Xbox 扳机马达、双马达震动，或无实体手柄时的安卓手机振动回退），并返回实际用的是哪一路。见[触觉路由](/sdk/zh/start/tiers#触觉路由)。

## 预设

```ts
const tier = p1.haptics.playPreset('recoil', { pan: 0.4, intensity: 0.8 });
```

`pan` 的范围是 `-1`（左）到 `1`（右），`intensity` 是 `0` 到 `1`。

| 预设 | 典型用途 | 基础脉冲 |
| :--- | :--- | :--- |
| `'click'` | 界面点击和确认 | 210 Hz，26 ms |
| `'ratchet'` | 菜单步进、旋钮刻度 | 180 Hz，22 ms |
| `'wall_hit'` | 撞墙 | 135 Hz，65 ms |
| `'marble_click'` | 小物件碰撞 | 290 Hz，32 ms |
| `'recoil'` | 射击 | 115 Hz，75 ms |
| `'heavy_impact'` | 受到重击 | 75 Hz，140 ms |
| `'lock_unlock'` | 锁和插销 | 95 Hz，120 ms |
| `'splash'` | 水 | 90 Hz，110 ms |
| `'boost'` | 冲刺和加速 | 65 Hz，160 ms |
| `'error_buzz'` | 无效操作 | 145 Hz，95 ms |

## 脉冲和扫频

需要自定义效果时，直接描述振动：

```ts
p1.haptics.pulse({ freqHz: 160, durationMs: 90, intensity: 0.7, pan: -0.5 });
p1.haptics.sweep({ fromPan: -1, toPan: 1, fromHz: 80, toHz: 220, durationMs: 400, intensity: 0.6 });
```

约 25–360 Hz 的频率适合 DualSense 音圈。其他手柄会用自己的马达近似出同样的效果。

## 持续纹理

```ts
const engine = p1.haptics.createContinuous('engine');
engine.update({ intensity: throttle, speed: rpm / 8000 });
// 之后
engine.stop();
```

纹理有 `'ice'`、`'metal'`、`'gravel'`、`'grass'`、`'water'`、`'engine'`、`'tension'`。每帧调用 `update()`，传入 `intensity`、`speed`、`pan` 或 `freqScale`。

## 组合效果

`p1.haptics.playComboPreset(id, pan)` 播放为特定时刻调好的多段效果：`'ratchet_tick'`、`'lock_sweet_spot'`、`'lock_unlock'`、`'fish_bite'`、`'fish_splash'`、`'pistol'`、`'shotgun'`、`'bow_release'`、`'thunder'`。

## 品牌专属调用

- `p1.haptics.rumble({ weak, strong, durationMs })`：任何手柄上的普通双马达震动。
- `p1.haptics.hdRumble({ left, right, durationMs })` 和 `hdSequence(steps)`：直接控制 Switch Pro HD 震动。
- `p1.triggers.pulseImpulse({ left, right, durationMs })`：Xbox 扳机马达。
- `p1.haptics.stop()`：停止这个手柄上的所有效果。

想不写代码直接感受各档硬件震动差异，可以在 [Switch Pro 手柄测试](https://gamepadly.com/zh/switch-pro-controller-tester)体验 HD 震动，或在 [Xbox 手柄测试](https://gamepadly.com/zh/xbox-controller-tester)试测扳机马达。

## 移动端回退

在未连接实体手柄的触屏手机和平板上，`playPreset()`、`pulse()`、`sweep()`、`rumble()`、`playComboPreset()` 以及 VCM/Quad 样本路由会自动回退到安卓浏览器的 `navigator.vibrate()`，并返回 `'mobile_vibrate'`。

- **手势门控与节流**：调用前会检查用户激活状态（`navigator.userActivation.hasBeenActive`），避免冷启动触发浏览器拦截警告；高频连续事件会自动节流，但更强的重击会抢占当前弱振动。
- **与 `@gamepadly/sdk/handheld` 协作**：虚拟掌机的按键短促触感不会打断正在播放的游戏爆炸或扫频效果。
- **iOS WebKit 限制**：iOS Safari 和 Chrome iOS 不支持 `navigator.vibrate()`，游戏内触觉调用会返回 `'none'`（`@gamepadly/sdk/handheld` 在 iOS 17.4+ 上仍可为按键提供 WebKit Taptic 轻触反馈）。

如果直接调用底层路由函数（`routeTactilePreset()`、`routeHapticPulse()`、`routeHapticSweep()`），在 `HapticRouteContext` 里传入 `allowMobileVibrate: true` 即可启用同样的移动端回退。

## 安全

SDK 会限制 Switch Pro 的振幅，每个效果结束时发送中性数据包，并在 `pagehide`、失焦和 `hub.dispose()` 时复位震动、扳机、持续效果以及正在进行的手机振动（`navigator.vibrate(0)`）。你不需要自己在页面退出时停止效果。
