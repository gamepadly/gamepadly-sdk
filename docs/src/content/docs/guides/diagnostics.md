---
title: Diagnostics
description: Build your own controller tester with raw axes, 72-sector stick circularity, resting drift, and button bounce detection.
sidebar:
  order: 10
---

`@gamepadly/sdk/diagnostics` is the headless core of Gamepadly's [online gamepad tester](https://gamepadly.com/) and its [stick drift & circularity test](https://gamepadly.com/stick-drift-test).
It measures; you draw.

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { buildSectorPath, createControllerTelemetry } from '@gamepadly/sdk/diagnostics';

const hub = createGamepadly();
const telemetry = createControllerTelemetry({ source: hub.hid });

function frame(now: number) {
  const f = telemetry.update(now);

  const ring = f.diagnostics.circularity.left;
  leftRing.setAttribute('d', buildSectorPath(ring.sectors, 80, 80, 58, true));
  coverage.textContent = `${(ring.measuredPct ?? ring.coveragePct).toFixed(0)}% swept`;
  error.textContent = ring.avgErrorPct === null ? 'Incomplete' : (ring.interpolatedCount ? 'Est. ' : '') + ring.avgErrorPct + '%';

  const drift = f.diagnostics.drift.getSnapshot();
  leftDrift.textContent = drift.left.verdict; // 'waiting' | 'normal' | 'mild' | 'drift' | 'severe_stuck'

  bounced.textContent = f.diagnostics.bounce.getBouncedButtons().join(', ');
  tested.textContent = `${f.diagnostics.tested.size} buttons tested`;

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

## What each measurement means

| Measurement | How it works |
| :--- | :--- |
| **Circularity** | Each of 72 five-degree sectors keeps its largest measured radius. Continuous rim sweeps retain short arcs below 0.72. Interpolation fills gaps only. `avgErrorPct` is null until all directions are represented, then equals 100 times the mean absolute difference from radius 1. `coveragePct` includes estimates. Show `measuredPct` for direct coverage, label results with `interpolatedCount` as estimates and repeat the rim sweep if `shortCount` is nonzero. |
| **Drift** | Peak offset is radial. Jitter is the largest peak-to-peak span on either axis within one second. Reference levels are 3% and 8% for offset, 3.5% and 6% for jitter. Check `signal` for held input, a transient, a shifted return or repeated jitter. A stalled return outside the rest band can indicate a stuck stick. |
| **Buttons** | `tested` records observed presses. `rawTested` lists unmapped button indices. A brief interruption or repeated short pulse suggests possible bounce. Analog triggers are excluded. |
| **Triggers** | `triggers` tracks separate observed minima and maxima. Release fully and squeeze each side to its stop before comparing. |

The SDK applies no software deadzone. Firmware and OS mapping can still affect readings. Low readings during launch and release are provisional. If travel continues in the same direction and rejoins the rim, the SDK keeps the short arc and interpolates small gaps between neighboring samples. A continuous pass that directly samples all 72 sectors and reaches the rim in at least two sectors can also confirm a short arc at either end. When starting from rest, an outward push or inward release alone cannot complete the ring. Keep sweeping past the starting point if coverage is incomplete.

With the raw WebHID stream, drift uses the latest fresh report once per frame. It waits for the first report and resets after a gap over 250 ms. A brief crossing during rebound does not separate pushes. Holding a new input after a pause at center calls for a retest. The `signal` distinguishes a resting bias, a shifted return and a gradual rise that levels off. When a return stalls outside the rest band, an isolated small deviation still counts toward the raw spread. Repeated movement restarts the default 3.5-second timer. These observations alone cannot confirm a mechanical fault.

The Gamepad API exposes snapshots. Call `telemetry.sampleGamepads?.(performance.now())` between frames in the foreground to catch more short presses. A missed pulse cannot rule out a fault. By default, a release of up to 12 ms can flag an interrupted hold. An explicit `pressIntervalMaxMs` limits all press pairs, including interrupted holds.

## Several controllers

Key UI caches by `sessionId`. Browsers reuse slot indices. Disconnects, replacements and input source changes clear stale measurements. Switching among connected controllers preserves their records.

The telemetry switches to whichever controller receives deliberate input and keeps separate measurements for
each one. `f.slots` lists them and `f.activeSlotId` is the one being shown. Call `telemetry.selectSlot(id, now)`
to pick one manually, `telemetry.resetActive()` to clear its measurements, and `telemetry.dispose()` when tearing down
to unsubscribe from decoded WebHID report streams. Pass `brandFilter: 'sony'` to build
a brand-specific tester.

See the [diagnostics example](/sdk/examples#controller-diagnostics) for a complete page.
