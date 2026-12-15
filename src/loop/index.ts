/**
 * @gamepadly/sdk/loop — Minimal, Framework-Agnostic Game Loop, Canvas Stage & Disposables
 *
 * @module @gamepadly/sdk/loop
 */

export interface Disposables {
  /** Registers an arbitrary cleanup callback. */
  add(cleanup: () => void): () => void;
  /** Attaches a DOM event listener and automatically removes it on `dispose()`. */
  on<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    listener: (ev: WindowEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions
  ): () => void;
  on<K extends keyof DocumentEventMap>(
    target: Document,
    type: K,
    listener: (ev: DocumentEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions
  ): () => void;
  on<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (ev: HTMLElementEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions
  ): () => void;
  on(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): () => void;
  /** Registers a timeout cleared automatically on `dispose()`. */
  timeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  /** Registers an interval cleared automatically on `dispose()`. */
  interval(fn: () => void, ms: number): ReturnType<typeof setInterval>;
  /** Runs all registered cleanups once in reverse order. */
  dispose(): void;
}

export function createDisposables(): Disposables {
  const cleanups = new Set<() => void>();
  let disposed = false;

  const add = (fn: () => void) => {
    if (disposed) {
      try {
        fn();
      } catch {
        // ignore
      }
      return () => {};
    }
    cleanups.add(fn);
    return () => {
      if (cleanups.delete(fn)) {
        try {
          fn();
        } catch {
          // ignore
        }
      }
    };
  };

  return {
    add,

    on(
      target: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions
    ) {
      target.addEventListener(type, listener, options);
      return add(() => target.removeEventListener(type, listener, options));
    },

    timeout(fn, ms) {
      const id = setTimeout(() => {
        cleanups.delete(cancel);
        if (!disposed) fn();
      }, ms);
      const cancel = () => clearTimeout(id);
      cleanups.add(cancel);
      return id;
    },

    interval(fn, ms) {
      const id = setInterval(() => {
        if (!disposed) fn();
      }, ms);
      cleanups.add(() => clearInterval(id));
      return id;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      const list = Array.from(cleanups).reverse();
      cleanups.clear();
      for (const fn of list) {
        try {
          fn();
        } catch {
          // ignore
        }
      }
    },
  };
}

export interface CanvasStageOptions {
  /** Max device pixel ratio cap (defaults to 2). */
  maxDpr?: number;
  /** Minimum logical pixel dimensions. */
  minWidth?: number;
  minHeight?: number;
  /** Optional cursor style on canvas. */
  cursor?: string;
  /** Optional resize callback receiving logical CSS width, height, and effective DPR. */
  onResize?: (width: number, height: number, dpr: number) => void;
}

export interface CanvasStage {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  /** Logical CSS width in pixels. */
  readonly width: number;
  /** Logical CSS height in pixels. */
  readonly height: number;
  /** Active device pixel ratio applied to the canvas backing store. */
  readonly dpr: number;
  /** Manually re-measures the container and updates backing store size. */
  resize(): void;
  /** Removes ResizeObserver / window listeners and detaches the canvas. */
  dispose(): void;
}

export function createCanvasStage(
  container: HTMLElement,
  options: CanvasStageOptions = {}
): CanvasStage {
  const maxDpr = options.maxDpr ?? 2;
  const minWidth = options.minWidth ?? 240;
  const minHeight = options.minHeight ?? 180;

  const computedPos =
    typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
      ? (() => {
          try {
            return window.getComputedStyle(container).position;
          } catch {
            return container.style.position;
          }
        })()
      : container.style.position;
  if (!computedPos || computedPos === 'static') {
    container.style.position = 'relative';
  }

  const canvas = document.createElement('canvas');
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.touchAction = 'none';
  if (options.cursor) canvas.style.cursor = options.cursor;

  container.innerHTML = '';
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;

  let width = minWidth;
  let height = minHeight;
  let dpr = 1;

  const resize = () => {
    const rect = container.getBoundingClientRect();
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    dpr = Math.max(1, Math.min(maxDpr, rawDpr));
    width = Math.max(minWidth, Math.floor(rect.width || minWidth));
    height = Math.max(minHeight, Math.floor(rect.height || minHeight));
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    options.onResize?.(width, height, dpr);
  };

  resize();

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => resize());
    ro.observe(container);
  }
  const onWinResize = () => resize();
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', onWinResize);
  }

  return {
    canvas,
    ctx,
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    get dpr() {
      return dpr;
    },
    resize,
    dispose() {
      ro?.disconnect();
      ro = null;
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', onWinResize);
      }
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    },
  };
}

export interface GameLoopOptions {
  /**
   * Optional fixed physics timestep in seconds (e.g. `1 / 60`).
   * When set, `onUpdate(dt, nowMs)` runs in deterministic fixed increments regardless of display refresh rate (60Hz / 144Hz / 240Hz).
   */
  fixedStep?: number;
  /** Maximum frame delta clamp in seconds (prevents spiral of death). Default `0.05`. */
  maxDelta?: number;
  /** Automatically pause advancing time when `document.hidden` becomes true. Default true. */
  autoPauseOnHidden?: boolean;
  onUpdate: (dt: number, nowMs: number) => void;
  onRender?: (alpha: number, nowMs: number) => void;
}

export interface GameLoop {
  start(): void;
  stop(): void;
  pause(): void;
  resume(): void;
  isPaused(): boolean;
  /** Manually steps the loop with an explicit timestamp (ms), useful for deterministic tests. */
  step(nowMs: number): void;
  dispose(): void;
}

export function createGameLoop(options: GameLoopOptions): GameLoop {
  const maxDelta = options.maxDelta ?? 0.05;
  const fixedStep = options.fixedStep;
  const autoPause = options.autoPauseOnHidden !== false;

  let running = false;
  let paused = false;
  let rafId = 0;
  let lastNow = 0;
  let accumulator = 0;

  const isHiddenPaused = (): boolean =>
    autoPause && typeof document !== 'undefined' && Boolean(document.hidden);

  const step = (nowMs: number) => {
    if (paused || isHiddenPaused()) {
      lastNow = 0;
      accumulator = 0;
      return;
    }
    if (lastNow === 0) {
      lastNow = nowMs;
    }
    const rawDt = Math.max(0, (nowMs - lastNow) / 1000);
    lastNow = nowMs;
    const dt = Math.min(maxDelta, rawDt);

    if (fixedStep && fixedStep > 0) {
      accumulator += dt;
      let safetySteps = 0;
      while (accumulator >= fixedStep && safetySteps < 8) {
        options.onUpdate(fixedStep, nowMs);
        accumulator -= fixedStep;
        safetySteps++;
      }
      options.onRender?.(accumulator / fixedStep, nowMs);
    } else {
      options.onUpdate(dt, nowMs);
      options.onRender?.(1, nowMs);
    }
  };

  const frame = (nowMs: number) => {
    if (!running) return;
    step(nowMs);
    rafId = requestAnimationFrame(frame);
  };

  const onVisibilityChange = () => {
    if (!autoPause || typeof document === 'undefined') return;
    if (document.hidden) {
      lastNow = 0;
      accumulator = 0;
    }
  };

  if (autoPause && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return {
    start() {
      if (running) return;
      running = true;
      lastNow = 0;
      accumulator = 0;
      if (typeof requestAnimationFrame !== 'undefined') {
        rafId = requestAnimationFrame(frame);
      }
    },

    stop() {
      if (!running) return;
      running = false;
      if (rafId && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
      rafId = 0;
    },

    pause() {
      paused = true;
      lastNow = 0;
    },

    resume() {
      paused = false;
      lastNow = 0;
    },

    isPaused() {
      return paused;
    },

    step,

    dispose() {
      this.stop();
      if (autoPause && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    },
  };
}
