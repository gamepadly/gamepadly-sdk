---
title: 问题排查
description: 解决 @gamepadly/sdk 的常见问题：检测不到手柄、键盘游戏不响应手柄、按键错位、WebHID 选择框打不开或在 iframe 里失败、触觉返回 'none'、自适应扳机没有阻力、测试在 Node 里失败。
---

在下面找到你遇到的现象。每条回答说明原因和解决办法。除非另有说明，这里描述的浏览器行为都在桌面版 Chromium 里验证过。标为“未实测”的条目来自浏览器和厂商文档，不是我们自己运行的结果。

## 先看看 SDK 看到了什么

把 SDK 对当前活动手柄的报告打印出来。每个用不了的能力都附带原因：

```ts
import { createGamepadly } from '@gamepadly/sdk';

const hub = createGamepadly();
hub.onCapabilitiesChange(() => {
  const caps = hub.active.getCapabilities();
  console.log(caps.tier, caps.identity.displayName, hub.active.input.getState().mapping);
  for (const [id, status] of Object.entries(caps.matrix)) {
    if (status.reason) console.log(id, status.availability, status.reason);
  }
});
```

检测到手柄之前，`tier` 是 `'keyboard_mouse'`。要撇开你的游戏、单独检查手柄和浏览器，打开[在线手柄测试工具](https://gamepadly.com/zh)。如果测试工具看不到手柄，你的游戏也看不到。

## 检测不到手柄

- **还没有按过任何键。** 浏览器只有在页面打开期间、玩家按下手柄上的按键之后才会报告这个手柄，所以页面无法得知你拥有哪些手柄。推摇杆或插上手柄不一定够。在 `tier` 变化之前，显示一条“按任意键”的提示。
- **标签页在后台。** 浏览器只把手柄输入发给可见的标签页。标签页重新显示后，游戏会继续响应。
- **数据线只能充电。** 只能充电的 USB 线能给手柄供电，但不传数据。换一根线，或者用蓝牙配对手柄。
- **另一个程序占用了手柄**（未实测）。DS4Windows、reWASD 这类改键工具可能会把手柄对其他程序隐藏起来，或者把它显示成一个虚拟的 Xbox 手柄。如果你拿着 DualSense，浏览器却报告 Xbox 360 手柄，很可能就是改键工具造成的。关掉它，再重新连接手柄。

## 键盘游戏不响应手柄

这一节适用于使用[桥接模块](/sdk/zh/start/add-controller)的游戏。

- **游戏在某个元素上监听。** 桥接模块默认在 `document` 上派发按键事件，事件从那里向上冒泡到 `window`。事件不会向下传到元素，所以在 canvas 上监听的游戏永远收不到。把那个元素作为 `keyTarget` 传入。见[找到游戏读取键盘的方式](/sdk/zh/start/add-controller#2-找到游戏读取键盘的方式)。0.7.0 之前默认目标是 `window`，在 `document` 上的监听器收不到。
- **配置按下的是别的键。** 对比游戏读取的按键（`event.code`、`event.key` 或 `keyCode`）和配置里的按键。内置的 `'platformer'` 配置按的是方向键、空格和 Z。用 WASD 的游戏需要自己的配置。
- **游戏检查了 `event.isTrusted`。** 由脚本创建的事件（包括桥接模块的）`isTrusted` 总是 `false`，有些游戏会忽略这类事件。去掉这个检查，或者不用桥接模块，改用[动作映射](/sdk/zh/guides/input-and-actions)读取手柄。

没有手柄连接时，桥接模块会停止按键，并松开所有按住的键。键盘始终可用。

## 按键错位或对调

- **浏览器报告的是非标准布局。** 当 `getState().mapping` 是 `'nonstandard'` 时，浏览器没有把手柄按键映射到标准位置，所以名字可能对不上。这在 Firefox、Safari 和一些第三方手柄上更常见。DualSense 和 Switch Pro 手柄可以通过 WebHID 连接，由 SDK 直接读取；也可以用 `gamepadMappings` 提供一个布局。见[不标准的布局](/sdk/zh/guides/buttons-and-layouts#不标准的布局)。
- **Nintendo 手柄上 A 和 B 看起来对调了。** 这是有意设计的。`south` 是下方的面键，在 Xbox 上是 A，在 Nintendo 上是 B，所以同一段代码对两者都有效。用 `getButtonLabel('south', caps.identity.brand)` 显示玩家手柄上印的名字。

## 角色漂移，或者按键没反应

- **直接读取了原始摇杆值。** `getState()` 返回的摇杆值没有死区，所以静止时停在 0.03 的磨损摇杆会让角色移动。通过动作映射的轴读取移动，它默认有 0.08 的死区；如果还漂移，调高它的 `deadzone`。直接读取 `getState()` 时，用 `p1.input.applyDeadzone(value, 0.12)`。
- **`justPressed()` 永远不是 true。** 每帧恰好调用一次 `actions.update()`，并且在读取任何动作之前。每帧调用两次会在游戏读取之前就把按下状态清掉；完全不调用则什么都不会变化。
- **一次按键触发两次，或者震动停不下来。** 每个页面只创建一个 hub 并共享它。React StrictMode 在开发环境里会把 effect 运行两次，所以要在 effect 里创建 hub，在清理函数里释放它。见 [React 配方](/sdk/zh/recipes/react)。

## 空格或方向键让页面滚动

动作映射会为它绑定的空格、方向键和 Tab 调用 `preventDefault()`，除非焦点在表单输入框里。你自己的键盘处理函数需要自己调用。桥接模块发出的按键事件不会让页面滚动：浏览器不会为脚本创建的事件执行按键的默认行为。

## WebHID：DualSense 扳机和 Switch Pro HD 震动

### 连接按钮在 Firefox 或 Safari 里报错

这些浏览器没有 WebHID，`hub.connectWebHID()` 在那里会抛出 `WebHID requires a Chromium browser`。只在能用的地方显示按钮。没有它，SDK 的其他部分照常工作：

```ts
connectButton.hidden = !('hid' in navigator);
```

### 选择框打不开

浏览器只在响应点击或按键时才显示设备选择框。要在点击处理函数里直接调用 `hub.connectWebHID()`，不要在页面加载时调用，也不要放在一个耗时很长的 `await` 之后。在点击之外调用会失败：视浏览器不同，会以 `SecurityError` 拒绝，或者返回 `false`。

### 在 iframe 里失败

如果游戏运行在另一个源的 iframe 里，比如游戏门户网站，以及 CodePen、CodeSandbox 的预览，除非嵌入页面允许，Chromium 会阻止 WebHID：

```text
SecurityError: Failed to execute 'requestDevice' on 'HID': Access to the feature "hid" is disallowed by permissions policy.
```

嵌入游戏的页面需要给 iframe 加上 `allow="hid"`：

```html
<iframe src="https://game.example.com/" allow="hid"></iframe>
```

Chromium 默认允许跨源 iframe 使用 Gamepad API（负责输入和标准震动），所以没有这个属性游戏也能玩。如果你控制不了嵌入页面，比如 itch.io 这样的门户网站（未实测），只在游戏单独在标签页里打开时提供 WebHID。

### 选择框里没有这个手柄

选择框支持 DualSense、DualSense Edge、Switch Pro、Switch 2 Pro 和独立的 Joy-Con、Joy-Con 2。请选择要测试的一侧。浏览器将左右合并成一只手柄时，可按合体布局测试基础输入。DualShock 4 和 Xbox 手柄使用 Gamepad API。Xbox 的震动和扳机马达无需 WebHID 授权。

### 选择之后连接失败

浏览器打不开设备时，`connectWebHID()` 会拒绝，比如另一个程序正占用着它（未实测）。捕获这个错误，让升级失败不会中断游戏：

```ts
connectButton.addEventListener('click', async () => {
  try {
    const connected = await hub.connectWebHID(); // 玩家关闭选择框时为 false
    if (!connected) return;
  } catch (error) {
    showMessage('无法连接手柄。请关闭其他手柄软件后重试。');
    console.warn(error);
  }
});
```

页面重新加载后，调用 `hub.reconnectAuthorized()` 重新连接玩家已经授权过的手柄，不会弹出选择框。

## 触觉反馈

- **每次调用都返回 `'none'`。** 还没有检测到手柄（见上文），或者浏览器没有为这个手柄暴露震动马达。`caps.matrix.dual_motor_rumble.reason` 会说明是哪一种。
- **Xbox 有震动，但扳机马达不动。** 调用返回 `'dual_rumble'` 而不是 `'impulse_triggers'`。扳机马达需要 Chrome 或 Edge 126 或更高版本。Windows 的蓝牙可能会挡住它们，如果一直没有反应，改用 USB 或 Xbox 无线适配器连接。`caps.matrix.impulse_triggers.reason` 会说明当前手柄的情况。
- **自适应扳机没有阻力。** 它们需要通过 WebHID 连接的 DualSense。连接之前的扳机调用什么都不做，所以连接变化时要重新应用效果：

  ```ts
  const p1 = hub.player(0);
  const applyTriggers = () => p1.triggers.applyPreset('weapon', 'right');
  applyTriggers();
  hub.onCapabilitiesChange(applyTriggers);
  ```

  如果桥接模块拿到的是 hub（`player: hub`），带 `triggers` 的桥接配置会自动做这件事。
- **游戏结束后震动或扳机阻力还在。** 游戏视图移除时调用 `hub.dispose()`。页面关闭时 SDK 也会停止震动并复位扳机。

## 测试和服务端渲染

- **服务端渲染和 Node。** SDK 可以在 Node 里导入，`createGamepadly()` 在没有 `navigator` 的情况下也能工作：它报告 `'keyboard_mouse'`，触觉调用返回 `'none'`。不需要给导入加保护。`connectWebHID()` 在 Node 里会抛错，所以只在点击里调用它。
- **测试按了 `south` 却没反应。** 模拟状态使用基础按键名。`south` 设 `state.buttons.cross`，`east` 设 `circle`，`west` 设 `square`，`north` 设 `triangle`。见[不用手柄测试](/sdk/zh/start/add-controller#7-不用手柄测试)。

## 可选的四声道音频

DualSense 扬声器和四声道触觉需要 Windows、USB 连接和桌面版 Chrome 或 Edge（通过 `AudioContext.setSinkId()` 直连，且 Windows 扬声器需设为四声道）。连接函数会返回带类型的错误，比如 `no_set_sink_id` 或 `dualsense_audio_not_found`。每个错误在[权限与失败模式](/sdk/zh/compatibility#3-permissions--failure-modes)里都有说明，设置方法见 [DualSense 四声道音频（L2）](/sdk/zh/guides/link)。

## 还是解决不了

[提交 issue](https://github.com/gamepadly/gamepadly-sdk/issues)，并附上：

- 浏览器及其版本，以及操作系统；
- 手柄型号和连接方式（USB、蓝牙或无线适配器）；
- 本页开头那段代码打印的内容；
- [在线手柄测试工具](https://gamepadly.com/zh)能否看到这个手柄。

也欢迎反馈我们没有测试过的浏览器、系统和手柄的结果：[兼容性矩阵](/sdk/zh/compatibility)标为已验证的内容就取决于这些反馈。
