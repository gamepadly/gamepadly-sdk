---
title: 诊断
description: 使用 @gamepadly/sdk/diagnostics 构建自定义手柄测试工具，包含原始轴值、72 扇区摇杆圆度、静止漂移判定与按键回弹检测。
sidebar:
  order: 10
---

`@gamepadly/sdk/diagnostics` 是 Gamepadly [在线手柄测试](https://gamepadly.com/zh)及[摇杆漂移与圆度测试](https://gamepadly.com/zh/stick-drift-test)的无界面核心。它负责测量，你负责绘制。

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { buildSectorPath, createControllerTelemetry } from '@gamepadly/sdk/diagnostics';

const hub = createGamepadly();
const telemetry = createControllerTelemetry({ source: hub.hid });

function frame(now: number) {
  const f = telemetry.update(now);

  const ring = f.diagnostics.circularity.left;
  leftRing.setAttribute('d', buildSectorPath(ring.sectors, 80, 80, 58, true));
  coverage.textContent = `已转过 ${(ring.measuredPct ?? ring.coveragePct).toFixed(0)}%`;
  error.textContent = ring.avgErrorPct === null ? '待测' : (ring.interpolatedCount ? '估算 ' : '') + ring.avgErrorPct + '%';

  const drift = f.diagnostics.drift.getSnapshot();
  leftDrift.textContent = drift.left.verdict; // 'waiting' | 'normal' | 'mild' | 'drift' | 'severe_stuck'

  bounced.textContent = f.diagnostics.bounce.getBouncedButtons().join(', ');
  tested.textContent = `已测试 ${f.diagnostics.tested.size} 个按键`;

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

## 每项测量的含义

| 测量 | 原理 |
| :--- | :--- |
| **圆度** | 72 个 5° 扇区各取实测最大半径。连续外圈中低于 0.72 的方向保留，短距离插值只补空位。覆盖不足时 `avgErrorPct` 为 null。补齐后对全部方向的半径与 1 的绝对差取平均，再乘 100。`coveragePct` 含插值，`measuredPct` 仅含实测。`interpolatedCount` 非零时标为估算，`shortCount` 非零时提示贴边复测。 |
| **漂移** | 静置峰值取径向距离，抖动取 1 秒内 X 或 Y 轴最大峰峰值。偏移参考线为 3% 和 8%，抖动为 3.5% 和 6%。结合 `signal` 区分持续输入、跳点、回中变化和重复抖动。回程停在中心区外才可能提示疑似卡滞。 |
| **按键** | `tested` 仅记录读到的按压，`rawTested` 记录未映射的按钮编号。短暂断触或短脉冲重复只能提示疑似连击。模拟扳机不参与微动判定。 |
| **扳机** | `triggers` 分左右记录观测最小值与最大值。请完全松开再按到底复测。 |

轴值不加软件死区，仍可能受设备固件与系统映射影响。起推和松手时经过的低半径点先暂存。轨迹沿同一方向重新接上外圈后，保留中间的短行程，按相邻样本插值补齐小间隔。若起点或终点落在短行程内，连续实测全部扇区、至少两个不同扇区到达外圈，也可确认这段轨迹。从静置开始时，仅凭向外推或向内收的过程不能补齐缺口。遇到未覆盖的方向，请继续贴边转过起点。

使用 WebHID 原始报告流时，漂移分析每帧最多采用一份新报告。首份报告到达前保持等待，报告中断超过 250 ms 后重新测量。回弹瞬间经过中心不算重新推杆。在中心停稳后直接轻推并保持会提示松手复测。初始静置偏移、推杆回程后的落点变化、缓慢偏移进入稳定期均可通过 `signal` 区分。回程停在中心区外时，单次小幅跳动仍计入原始抖动，反复移动会重新开始计时（默认 3.5 秒）。读数无法单独证明机械故障。

Gamepad API 只提供快照，可在前台额外调用 `telemetry.sampleGamepads?.(performance.now())` 补采两帧之间的输入。未捕获短按不能排除故障。默认会检查长按期间不超过 12 ms 的短暂断触。显式设置的 `pressIntervalMaxMs` 适用于所有相邻按压，包括长按断触后的再次按下。

## 多个手柄

用 `sessionId` 区分连接。浏览器可复用槽位。断开、替换或切换输入源会清空旧记录，同时在线的手柄可各自保留记录。

遥测会切换到收到有意输入的那个手柄，并为每个手柄分别保存测量结果。`f.slots` 列出所有手柄，`f.activeSlotId` 是当前显示的那个。调用 `telemetry.selectSlot(id, now)` 手动选择，`telemetry.resetActive()` 清空它的测量结果；销毁组件时调用 `telemetry.dispose()` 释放 WebHID 输入报告订阅。传入 `brandFilter: 'sony'` 可以做一个只针对某个品牌的测试工具。

完整页面见[诊断示例](/sdk/zh/examples#手柄诊断)。
