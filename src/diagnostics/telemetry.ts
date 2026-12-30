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

import { SlotAutoSwitcher, type SlotMotionSample } from '../input/slotSwitcher.js';
import { createCircularity, updateCircularity, type CircularityStats } from './circularity.js';
import {
  ButtonBounceTracker,
  StickDriftTracker,
  type ButtonBounceTrackerOptions,
  type StickDriftTrackerOptions,
} from './stick.js';

const ANALOG_TRIGGER_MODELS: ReadonlySet<ControllerModel> = new Set([
  'dualsense',
  'dualsense_edge',
  'dualshock4',
  'xbox_series',
  'xbox_one',
  'xbox_360',
]);
const ANALOG_TRIGGER_BUTTONS: ReadonlySet<ButtonName> = new Set(['l2Btn', 'r2Btn']);
// Keep the same continuity boundary as the manager's report-rate window.
const HID_GAP_MS = 250;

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

export interface TriggerObservation {
  max: number;
  min: number;
  analog: boolean;
}

export interface SlotDiagnostics {
  triggers?: { left: TriggerObservation; right: TriggerObservation };
  rawTested?: Set<number>;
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
  /** Optional faster capture between UI frames. Does not switch slots or publish a frame. */
  sampleGamepads?(now: number): void;
  setSuspended?(suspended: boolean): void;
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
  let switcher = new SlotAutoSwitcher();
  const memory = new Map<string, SlotDiagnostics>();
  // Consume at most one fresh drift sample per frame. Never advance a resting
  // window by repeatedly reading the initial zeros or the last frozen report.
  const hidReports = new WeakMap<SlotDiagnostics, { latest: HidRawSampleEvent; pending: boolean }>();
  const sessions = new Map<string, string>();
  let gamepads: ControllerSlotInfo[] = [];
  let suspended = false;
  let latestSamples: SlotMotionSample[] = [];
  let activeKey = brandFilter ? `__none_${brandFilter}__` : '__none__';

  const createDiagnostics = (): SlotDiagnostics => ({
    circularity: { left: createCircularity(), right: createCircularity() },
    drift: new StickDriftTracker(options.drift),
    bounce: new ButtonBounceTracker(options.bounce),
    tested: new Set<ButtonName>(),
    rawTested: new Set(),
    triggers: {
      left: { min: 1, max: 0, analog: false },
      right: { min: 1, max: 0, analog: false },
    },
  });

  const getDiagnostics = (key: string): SlotDiagnostics => {
    let d = memory.get(key);
    if (!d) {
      d = createDiagnostics();
      memory.set(key, d);
    }
    return d;
  };

  function capture(id: string, state: UnifiedInputState, sample: UnifiedInputState | HidRawSampleEvent, now: number) {
    const d = getDiagnostics(id);
    if (state.mapping === 'nonstandard') {
      state.rawButtons?.forEach((pressed, index) => { if (pressed) d.rawTested!.add(index); });
      return;
    }
    updateCircularity(d.circularity.left, sample.lx, sample.ly, now);
    updateCircularity(d.circularity.right, sample.rx, sample.ry, now);
    const model = state.identity.model;
    const observe = (side: TriggerObservation, value: number) => {
      side.max = Math.max(side.max, value);
      side.min = Math.min(side.min, value);
      side.analog ||= ANALOG_TRIGGER_MODELS.has(model) || (value > 0 && value < 1);
    };
    observe(d.triggers!.left, sample.l2);
    observe(d.triggers!.right, sample.r2);
    // Only known digital triggers can provide switch evidence.
    const digital = model === 'switch_pro' || model === 'switch2_pro' || model === 'joycon';
    d.bounce.update(sample.buttons, now, digital ? undefined : ANALOG_TRIGGER_BUTTONS);
    for (const key of Object.keys(sample.buttons) as ButtonName[]) {
      if (sample.buttons[key]) d.tested.add(key);
    }
  }

  let unsubRaw: (() => void) | null =
    typeof source.onRawInput === 'function'
      ? source.onRawInput((evt) => {
          if (suspended || evt.reportId === 0x21) return;
          const state = source.getInputState(evt.slotId);
          if (!state.connected || (brandFilter && state.identity.brand !== brandFilter)) return;
          const d = getDiagnostics(evt.slotId);
          const stream = hidReports.get(d);
          if (stream) {
            if (evt.now - stream.latest.now > HID_GAP_MS || evt.now < stream.latest.now) {
              d.drift.reset();
              d.bounce.breakSequence();
            }
            stream.latest = evt;
            stream.pending = true;
          } else {
            hidReports.set(d, { latest: evt, pending: true });
          }
          capture(evt.slotId, state, evt, evt.now);
        })
      : null;

  return {
    setSuspended(value) {
      suspended = value;
      if (!value) return;
      for (const d of memory.values()) {
        hidReports.delete(d);
        d.bounce.breakSequence();
        d.drift.reset();
        for (const c of [d.circularity.left, d.circularity.right]) updateCircularity(c, NaN, NaN);
      }
    },

    sampleGamepads(now) {
      if (suspended) return;
      for (const slot of gamepads) {
        const input = source.getInputState(slot.id);
        if (!input.connected || (input.sessionId && input.sessionId !== slot.sessionId)) continue;
        capture(slot.id, input, input, now);
      }
    },

    update(now) {
      const allSlots = source.getConnectedControllers();
      const slots = brandFilter ? allSlots.filter((s) => s.identity.brand === brandFilter) : allSlots;
      const otherSlots = brandFilter ? allSlots.filter((s) => s.identity.brand !== brandFilter) : [];

      const live = new Map(slots.map((s) => [s.id, s.sessionId ??
        [s.source, s.identity.brand, s.identity.model, s.identity.rawId, s.identity.transport].join('|')]));
      for (const [id, session] of sessions) {
        if (live.get(id) === session) continue;
        memory.delete(id);
        sessions.delete(id);
        switcher = new SlotAutoSwitcher();
      }
      for (const [id, session] of live) sessions.set(id, session);
      gamepads = slots.filter((s) => s.source === 'gamepad');
      const globalActiveId = source.getActiveSlotId();
      let activeSlotId: string | null = slots.some((s) => s.id === globalActiveId) ? globalActiveId : slots[0]?.id ?? null;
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
          if (!suspended && s.connected && (!s.sessionId || slot.sessionId === s.sessionId)) {
            const d = getDiagnostics(slot.id);
            if (unsubRaw && s.source === 'webhid') {
              const stream = hidReports.get(d);
              if (stream && now - stream.latest.now > HID_GAP_MS) {
                hidReports.delete(d);
                d.drift.reset();
                d.bounce.breakSequence();
              } else if (stream?.pending && s.mapping !== 'nonstandard') {
                const r = stream.latest;
                d.drift.update(r.lx, r.ly, r.rx, r.ry, r.now);
                stream.pending = false;
              }
            } else {
              if (s.mapping !== 'nonstandard') d.drift.update(s.lx, s.ly, s.rx, s.ry, now);
              capture(slot.id, s, s, now);
            }
          }
          return {
            id: slot.id,
            joyConSide: slot.identity.joyCon?.side ?? slot.pairedJoyConSide,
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
