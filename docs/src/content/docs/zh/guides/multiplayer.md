---
title: 多名玩家
description: 处理最多四个本地手柄、热插拔、当前活动手柄和 WebHID 连接。
sidebar:
  order: 6
---

## 玩家句柄

```ts
const p1 = hub.player(0);
const p2 = hub.player(1);
```

`hub.player(n)` 返回第 n 个已连接手柄的句柄（从 0 开始，最多四个）。手柄接入或断开时句柄一直可用：如果这个位置上没有手柄，它读到的是空闲的未连接状态，输出调用什么都不做。也可以传入槽位 ID（`'hid-1'`、`'gp-0'`）绑定到某一个具体的手柄。

`hub.active` 是当前活动手柄：第一个连接的，或者刚通过 WebHID 连接的那个。用 `hub.hid.setActiveSlot(slotId)` 切换。如果测试工具要跟随玩家正在操作的手柄，见[诊断](/sdk/zh/guides/diagnostics)里的 `createControllerTelemetry()`，它会自动切换。

## 已连接的手柄

```ts
hub.getSlots(); // [{ id, playerNumber, source, identity, battery, lastActivityAt, ... }]

hub.onCapabilitiesChange(({ slots, active }) => {
  renderPlayerList(slots);
});
```

监听器会在连接、断开、WebHID 升级和活动手柄变化时触发，返回一个取消订阅的函数。

同时通过 Gamepad API 和 WebHID 连接的 DualSense 或 Switch Pro 只会出现一次，作为它的 WebHID 槽位。

## WebHID 连接

```ts
connectButton.onclick = () => hub.connectWebHID(); // 必须在点击里调用
await hub.reconnectAuthorized(); // 重新连接玩家之前授权过的手柄，不会弹窗
await hub.disconnectWebHID(); // 断开活动手柄；传入槽位 ID 断开其他手柄
await hub.disconnectWebHID('hid-1', { forget: true }); // 同时撤销浏览器授权
```

## 本地多人游戏的座位

`@gamepadly/sdk/game` 里的[游戏契约](/sdk/zh/guides/games-and-testing)在此之上增加了座位管理：由宿主决定哪个手柄坐在哪个座位，游戏读取 `sdk.players.get(seat)`。
