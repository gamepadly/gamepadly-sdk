/**
 * Framework-agnostic controller tester core: per-controller 360° circularity, resting drift,
 * micro-switch bounce and tested-button memory, plus intentional-input auto-switching between
 * connected controllers. Call `update(now)` once per animation frame and render the frame however
 * you like (React, Vue, Canvas, plain DOM).
 */
import {
  createEmptyInput,
  type ButtonName,
  type ControllerBrand,
  type ControllerModel,
  type ControllerSlotInfo,
  type HidRawSampleEvent,
  type UnifiedInputState,
} from '../hid/index.js';

const ANALOG_TRIGGER_MODELS: ReadonlySet<ControllerModel> = new Set([
  'dualsense',
  'dualsense_edge',
  'dualshock4',
  'xbox_series',
  'xbox_one',
  'xbox_360',
]);
const ANALOG_TRIGGER_BUTTONS: ReadonlySet<ButtonName> = new Set(['l2Btn', 'r2Btn']);
import { SlotAutoSwitcher, type SlotMotionSample } from '../input/slotSwitcher.js';
import { createCircularity, updateCircularity, type CircularityStats } from './circularity.js';
import {
  ButtonBounceTracker,
  StickDriftTracker,
  type ButtonBounceTrackerOptions,
  type StickDriftTrackerOptions,
} from './stick.js';

/** The subset of `DualSenseControllerManager` the telemetry reads (any compatible source works). */
export interface TelemetrySource {
  getConnectedControllers(): ControllerSlotInfo[];
  getActiveSlotId(): string | null;
  getInputState(slotId?: string): UnifiedInputState;
  setActiveSlot(slotId: string): boolean;
  /** Optional native-rate WebHID packet stream used for bounce & circularity capture without 60 Hz loss. */
  onRawInput?: (fn: (evt: HidRawSampleEvent) => void) => () => void;
}

export interface ControllerTelemetryOptions {
  source: TelemetrySource;
  /** Only bind controllers of this brand (brand-dedicated tester pages). Others go to `otherSlots`. */
  brandFilter?: ControllerBrand;
  /**
   * Called to change the active controller (auto-switch, brand scoping, `selectSlot`).
   * Defaults to `source.setActiveSlot`; pass your own to keep host UI state in sync.
   */
  setActiveSlot?: (slotId: string) => void;
  drift?: StickDriftTrackerOptions;
  bounce?: ButtonBounceTrackerOptions;
}

export interface SlotDiagnostics {
  circularity: { left: CircularityStats; right: CircularityStats };
  drift: StickDriftTracker;
  bounce: ButtonBounceTracker;
  tested: Set<ButtonName>;
}

export interface TelemetryFrame {
  now: number;
  /** Controllers bound to this tester (all, or only `brandFilter` matches). */
  slots: ControllerSlotInfo[];
  /** Connected controllers excluded by `brandFilter`. */
  otherSlots: ControllerSlotInfo[];
  activeSlotId: string | null;
  /** Key of the per-controller memory used this frame (`activeSlotId` or a placeholder). */
  slotKey: string;
  /** Raw input of the active controller (empty state when none is bound). */
  input: UnifiedInputState;
  /** True when any bound controller received intentional input this frame. */
  triggered: boolean;
  /** Live per-controller measurements (mutated in place by later frames). */
  diagnostics: SlotDiagnostics;
}

export interface ControllerTelemetry {
  /** Samples all controllers once; call every animation frame with `performance.now()`. */
  update(now: number): TelemetryFrame;
  /** Manually selects a controller and pauses auto-switching briefly so it isn't undone. */
  selectSlot(slotId: string, now: number): void;
  /** Clears circularity, drift, bounce and tested-button memory for the current controller. */
  resetActive(): void;
  /** Returns (creating if needed) the stored measurements for a controller key. */
  getDiagnostics(slotKey: string): SlotDiagnostics;
  /** Unsubscribes from any native-rate WebHID raw input stream. */
  dispose(): void;
}

export function createControllerTelemetry(options: ControllerTelemetryOptions): ControllerTelemetry {
  const { source, brandFilter } = options;
  const setActive = options.setActiveSlot ?? ((id: string) => void source.setActiveSlot(id));
  const switcher = new SlotAutoSwitcher();
  const memory = new Map<string, SlotDiagnostics>();
  const analogTriggerSlots = new Set<string>();
  let latestSamples: SlotMotionSample[] = [];
  let activeKey = brandFilter ? `__none_${brandFilter}__` : '__none__';

  const ignoredBounceButtons = (
    slotId: string,
    model: ControllerModel,
    l2: number,
    r2: number
  ): ReadonlySet<ButtonName> | undefined => {
    if (
      ANALOG_TRIGGER_MODELS.has(model) ||
      (l2 > 0.01 && l2 < 0.99) ||
      (r2 > 0.01 && r2 < 0.99)
    ) {
      analogTriggerSlots.add(slotId);
    }
    return analogTriggerSlots.has(slotId) ? ANALOG_TRIGGER_BUTTONS : undefined;
  };

  const createDiagnostics = (): SlotDiagnostics => ({
    circularity: { left: createCircularity(), right: createCircularity() },
    drift: new StickDriftTracker(options.drift),
    bounce: new ButtonBounceTracker(options.bounce),
    tested: new Set<ButtonName>(),
  });

  const getDiagnostics = (key: string): SlotDiagnostics => {
    let d = memory.get(key);
    if (!d) {
      d = createDiagnostics();
      memory.set(key, d);
    }
    return d;
  };

  // Feed circularity, micro-switch bounce, and tested-button state at native WebHID packet rate
  // (up to 1000 Hz) so 1-15 ms contact bounces and fast rim sweeps are never dropped between 60 Hz rAF frames.
  let unsubRaw: (() => void) | null =
    typeof source.onRawInput === 'function'
      ? source.onRawInput((evt) => {
          const slotState = source.getInputState(evt.slotId);
          if (brandFilter && slotState.identity.brand !== brandFilter) {
            return;
          }
          const d = getDiagnostics(evt.slotId);
          updateCircularity(d.circularity.left, evt.lx, evt.ly);
          updateCircularity(d.circularity.right, evt.rx, evt.ry);
          d.bounce.update(
            evt.buttons as Record<ButtonName, boolean>,
            evt.now,
            ignoredBounceButtons(evt.slotId, slotState.identity.model, evt.l2, evt.r2)
          );
          for (const [btn, pressed] of Object.entries(evt.buttons) as Array<[ButtonName, boolean]>) {
            if (pressed) d.tested.add(btn);
          }
        })
      : null;

  return {
    update(now) {
      const allSlots = source.getConnectedControllers();
      const slots = brandFilter ? allSlots.filter((s) => s.identity.brand === brandFilter) : allSlots;
      const otherSlots = brandFilter ? allSlots.filter((s) => s.identity.brand !== brandFilter) : [];

      const globalActiveId = source.getActiveSlotId();
      let activeSlotId: string | null = globalActiveId;
      if (brandFilter) {
        if (slots.length === 0) {
          activeSlotId = null;
        } else if (!globalActiveId || !slots.some((s) => s.id === globalActiveId)) {
          activeSlotId = slots[0].id;
          setActive(activeSlotId);
        }
      }

      let triggered = false;
      if (slots.length > 0) {
        latestSamples = slots.map((slot) => {
          const s = source.getInputState(slot.id);
          return {
            id: slot.id,
            lastActivityAt: slot.lastActivityAt,
            lx: s.lx,
            ly: s.ly,
            rx: s.rx,
            ry: s.ry,
            l2: s.l2,
            r2: s.r2,
          };
        });
        const { switchTo, triggeredSlotId } = switcher.evaluate(latestSamples, activeSlotId, now);
        if (switchTo && switchTo !== activeSlotId) {
          activeSlotId = switchTo;
          setActive(switchTo);
        }
        triggered = triggeredSlotId !== null;
      } else {
        latestSamples = [];
      }

      const slotKey = activeSlotId ?? (brandFilter ? `__none_${brandFilter}__` : '__none__');
      activeKey = slotKey;
      const diagnostics = getDiagnostics(slotKey);

      const input = activeSlotId
        ? source.getInputState(activeSlotId)
        : brandFilter
          ? createEmptyInput()
          : source.getInputState();

      if (input.connected) {
        diagnostics.drift.update(input.lx, input.ly, input.rx, input.ry, now);
        updateCircularity(diagnostics.circularity.left, input.lx, input.ly);
        updateCircularity(diagnostics.circularity.right, input.rx, input.ry);
        // When WebHID raw packets are actively subscribed, skip frame-rate bounce polling
        // so 60 Hz rAF timing cannot mask sub-frame contact edges.
        if (!unsubRaw || input.source !== 'webhid') {
          diagnostics.bounce.update(
            input.buttons,
            now,
            ignoredBounceButtons(slotKey, input.identity.model, input.l2, input.r2)
          );
        }
        for (const [btn, pressed] of Object.entries(input.buttons) as Array<[ButtonName, boolean]>) {
          if (pressed) diagnostics.tested.add(btn);
        }
      }

      return { now, slots, otherSlots, activeSlotId, slotKey, input, triggered, diagnostics };
    },

    selectSlot(slotId, now) {
      switcher.notifyManualSelect(latestSamples, now);
      setActive(slotId);
    },

    resetActive() {
      memory.set(activeKey, createDiagnostics());
    },

    getDiagnostics,

    dispose() {
      unsubRaw?.();
      unsubRaw = null;
    },
  };
}
