---
title: 按键与布局
description: 使用按位置命名的通用按键别名编写跨品牌输入逻辑，通过 getButtonLabel() 显示对应手柄按键提示，并兼容非标准 Gamepad API 映射。
sidebar:
  order: 2
---

## 按位置命名按键

右侧四个按键在每个品牌上印的字都不一样。Xbox 印着 **A** 的那个键，在 PlayStation 上是**叉键**，在 Nintendo 上是 **B**。按位置绑定，同一份代码在哪种手柄上都能用：

| 名称 | 位置 | Xbox | PlayStation | Nintendo |
| :--- | :--- | :--- | :--- | :--- |
| `south` | 右侧四键中的下方 | A | 叉 | B |
| `east` | 右侧四键中的右方 | B | 圆 | A |
| `west` | 右侧四键中的左方 | X | 方块 | Y |
| `north` | 右侧四键中的上方 | Y | 三角 | X |
| `select` | 中间偏左的按键 | View | Create | − |
| `start` | 中间偏右的按键 | Menu | Options | + |
| `home` | 徽标键 | Guide | Home | Home |

肩键和摇杆用 `l1`、`r1`、`l2` / `r2`（模拟量）或 `l2Btn` / `r2Btn`（数字量）、`l3`、`r3`，十字键用 `up`、`down`、`left`、`right`。

这些别名会解析成 SDK 的底层名称（`south` → `cross`，`start` → `options`，等等），所以用 `cross` 或 `options` 的旧代码照样能用。需要的话，`resolveButtonName()` 做的也是同样的查找。

## 显示玩家看到的按键名

```ts
import { getButtonLabel } from '@gamepadly/sdk';

const brand = p1.getCapabilities().identity.brand;
hint.textContent = `Press ${getButtonLabel('south', brand)} to jump`; // "A"、"Cross" 或 "B"
```

通用手柄和无法识别的手柄使用大多数 PC 手柄印的 A / B / X / Y。按键名是纯文本（英文），想要图标就自己画。玩家可能在游戏中途换手柄，所以要在 `hub.onCapabilitiesChange` 里重新渲染提示。

## 不标准的布局

只有当浏览器报告 W3C **标准**手柄布局时，按键位置才可靠。检查 `p1.input.getState().mapping`：

| 值 | 含义 |
| :--- | :--- |
| `'standard'` | 标准布局，索引可靠 |
| `'nonstandard'` | 浏览器没有报告标准映射，按键名可能对不上 |
| `'custom'` | 你提供的某条 `gamepadMappings` 规则重新映射了这只手柄 |
| `'hid'` | 通过 WebHID 直接读取，始终正确 |
| `'none'` | 没有手柄（键盘鼠标，或者已断开） |

`'nonstandard'` 在 Firefox、Safari 和一些第三方手柄上更常见。遇到它时，你可以：

1. 提示玩家按键可能会对不上。
2. 对 DualSense 或 Switch Pro，提供 `hub.connectWebHID()`，它会直接读取手柄。
3. 传入自己的布局：

```ts
import { createGamepadly } from '@gamepadly/sdk';

const hub = createGamepadly({
  gamepadMappings: [
    {
      match: (pad) => pad.mapping === '' && pad.id.includes('Vendor: 0079'),
      buttons: { cross: 2, circle: 1, square: 3, triangle: 0 },
      axes: { rx: 3, ry: { index: 4, invert: true } },
      triggers: { l2: { axis: 2 }, r2: { button: 7 } },
    },
  ],
});
```

使用第一条 `match` 返回 true 的规则。`buttons` 把 SDK 按键名映射到原始按键索引，`axes` 把摇杆映射到原始轴索引，`triggers` 从按键值或某个轴读取模拟扳机（`-1..1` 的有符号轴会换算成 `0..1`）。上面的索引只是示意：打印你的手柄的 `navigator.getGamepads()` 才能找到真实的索引。[兼容性矩阵](/sdk/zh/compatibility)记录了哪些组合已经验证过。
