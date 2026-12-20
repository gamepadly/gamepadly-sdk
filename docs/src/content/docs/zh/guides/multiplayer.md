---
title: 多名玩家
description: 使用 hub.player() 管理最多四个本地玩家手柄，处理热插拔、断线暂停与重连恢复、当前活动手柄切换以及 WebHID 设备连接。
sidebar:
  order: 7
---

## 玩家句柄

```ts
const p1 = hub.player(0);
const p2 = hub.player(1);
```

`hub.player(n)` 返回第 n + 1 名玩家的句柄（从 0 开始，最多四个）。最先连接的手柄依次成为 P1、P2……，之后每名玩家都固定使用自己的手柄：P1 的手柄断开时，`hub.player(1)` 读到的仍然是 P2 的手柄。没有手柄的玩家读到空闲状态，输出调用什么都不做。下一个连接的手柄会补上编号最小的空位。也可以传入槽位 ID（`'hid-1'`、`'gp-0'`）绑定到某一个具体的手柄。

`hub.active` 是当前活动手柄：第一个连接的，或者刚通过 WebHID 连接的那个。它断开时，另一个已连接的手柄会成为活动手柄。用 `hub.hid.setActiveSlot(slotId)` 切换。如果测试工具要跟随玩家正在操作的手柄，见[诊断](/sdk/zh/guides/diagnostics)里的 `createControllerTelemetry()`，它会自动切换。

## 手柄断开时

玩家没有手柄时，`getSlotId()` 返回 `null`。检查它就可以暂停游戏，并提示玩家重新连接：

```ts
const players = [hub.player(0), hub.player(1)];

hub.onCapabilitiesChange(() => {
  const missing = players.findIndex((p) => p.getSlotId() === null);
  if (missing === -1) resumeGame();
  else pauseGame(`请重新连接 P${missing + 1} 的手柄`);
});
```

DualSense 或 Switch Pro 通过 WebHID 连接后会换一个新的槽位 ID，但仍然是同一名玩家。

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
// 或者把浏览器设备选择器限定到单个品牌：
ps5Button.onclick = () => hub.connectWebHID({ brand: 'sony' }); // 'sony' | 'nintendo'
await hub.reconnectAuthorized(); // 重新连接玩家之前授权过的手柄，不会弹窗
await hub.disconnectWebHID(); // 断开活动手柄；传入槽位 ID 断开其他手柄
await hub.disconnectWebHID('hid-1', { forget: true }); // 同时撤销浏览器授权
```

## 让玩家自己选座位

手柄连接的顺序不一定是玩家想要的顺序。`@gamepadly/sdk/game` 提供了 `hub.player(n)` 内部使用的座位逻辑，可以做一个让每名玩家自己选座位的大厅。给[游戏宿主](/sdk/zh/guides/games-and-testing)传入座位表，`sdk.players.get(n)` 就会读取第 n 个座位上的手柄：

```ts
import { createGameHost, reconcileSeats, toggleSeatAssignment, type SeatSlotCandidate } from '@gamepadly/sdk/game';

let seats: Array<string | null> = [null, null]; // 每个座位的槽位 ID：P1、P2
const host = createGameHost({ gameId: 'duel', locale: 'zh', getPlayerSeats: () => seats });
const candidates = (): SeatSlotCandidate[] => host.hub.getSlots().map((s) => ({ id: s.id, brand: s.identity.brand }));
let known = candidates(); // 上一次整理座位时的手柄列表

// 玩家在大厅里点击自己的手柄：坐到编号最小的空位，或者离开自己的座位。
function onControllerClicked(slotId: string) {
  seats = toggleSeatAssignment(seats, slotId, 2);
  host.notifyPlayerSeatsChanged();
}

// 断开和 WebHID 升级时保留座位；新连接的手柄补上空位。
host.hub.onCapabilitiesChange(() => {
  const next = candidates();
  seats = reconcileSeats(seats, known, next, 2);
  known = next;
  host.notifyPlayerSeatsChanged();
});
```

`createInitialSeats(slots, maxPlayers)` 返回默认顺序：最先连接的手柄坐前面的座位。
