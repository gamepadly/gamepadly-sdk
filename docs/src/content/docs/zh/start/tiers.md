---
title: 能力层级
description: '了解 @gamepadly/sdk 如何从 L0 Gamepad API 逐级增强到 L1 WebHID 与 L2 四声道音频，并查询能力与触觉路由。'
sidebar:
  order: 5
---

SDK 会通过当前可用的最好通道读取每只手柄，并报告它找到了什么。游戏始终能在最低层级运行，有更多功能可用时自动用上。

## L0：Gamepad API（默认）

- 支持浏览器能识别的任何手柄，没有授权弹窗。
- 摇杆轴是原始值，**不带隐藏死区**（用 `p1.input.applyDeadzone()` 自己加）。
- 浏览器支持 `vibrationActuator` 时，提供双马达震动。
- 在 Chrome 和 Edge 中支持 Xbox Series 的扳机震动（`trigger-rumble`）。

## L1：WebHID（点一次授权，桌面版 Chrome / Edge）

`hub.connectWebHID()` 会打开浏览器的设备选择框。玩家选好手柄后：

- **DualSense / DualSense Edge**（USB 和蓝牙）：10 段自适应扳机、六轴陀螺仪和加速度计、双指触控板、RGB 灯条、电量。
- **Switch Pro 手柄**：双频 HD 震动、六轴陀螺仪和加速度计。

浏览器会记住这次授权。下次访问时，`hub.reconnectAuthorized()` 不弹窗就能重新连上记住的手柄；`hub.disconnectWebHID(slotId, { forget: true })` 会撤销授权。

## L2：DualSense 四声道音频（可选）

在 Windows 上用 USB 连接 DualSense 时，`@gamepadly/sdk/link` 可以在桌面版 Chrome 或 Edge 中直接把手柄扬声器和左右两个音圈当作音频声道来驱动。这完全是可选的。见 [DualSense 四声道音频（L2）](/sdk/zh/guides/link)。

## 查询可用的能力

```ts
const caps = p1.getCapabilities();
caps.tier; // 'dualsense_full_4ch' | 'dualsense_hid_only' | 'switch_pro_hid' | 'xbox_impulse' | 'standard_gamepad' | 'keyboard_mouse'
caps.identity.brand; // 'sony' | 'xbox' | 'nintendo' | 'generic' | 'none'
caps.hasAdaptiveTriggers; // 另有 hasHdRumble、hasImpulseTriggers、hasDualRumble、hasGyro、hasTouchpad 等

hub.onCapabilitiesChange(({ active }) => updateHud(active));
```

手柄连接或断开、升级到 WebHID、成为当前手柄，或者获得四声道音频时，`onCapabilitiesChange` 都会触发。

## 触觉路由

`p1.haptics.playPreset('recoil')` 这类触觉调用会选用手柄上最丰富的输出，并返回实际用了哪一个：

| 返回值 | 播放在 |
| :--- | :--- |
| `'4ch_vcm'` | 通过四声道音频驱动的 DualSense 音圈（L2） |
| `'hd_rumble'` | Switch Pro HD 震动（L1） |
| `'impulse_triggers'` | Xbox 扳机马达（L0，Chrome / Edge） |
| `'dual_rumble'` | 标准双马达震动（L0） |
| `'mobile_vibrate'` | 无实体手柄时安卓触屏浏览器的 `navigator.vibrate()` 回退（iOS WebKit 不支持） |
| `'none'` | 没有播放：没有手柄，或者不支持震动 |

可以把它打到日志里、显示在调试面板上，或者在测试里断言它。
