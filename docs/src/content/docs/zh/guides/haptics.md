---
title: 触觉反馈
description: 播放跨品牌的触觉预设、脉冲、扫频和持续纹理，并自动适配每款手柄的硬件。
sidebar:
  order: 3
---

每次触觉调用都会选用手柄最好的输出（DualSense 音圈、Switch Pro HD 震动、Xbox 扳机马达或双马达震动），并返回实际用的是哪一路。见[触觉路由](/sdk/zh/start/tiers#触觉路由)。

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

## 安全

SDK 会限制 Switch Pro 的振幅，每个效果结束时发送一个中性数据包，并在 `pagehide` 和 `hub.dispose()` 时复位震动、扳机和持续效果。你不需要自己在页面退出时停止效果。
