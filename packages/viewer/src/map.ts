import type { GridInfo } from "@world-generator/schemas";
import {
  fitView,
  keepInside,
  moveBy,
  type Size,
  scaleBar,
  toWorld,
  type View,
  zoomAt,
  zoomLimits,
} from "./view.ts";

/**
 * Draws on top of the picture, in metres. `whole` is the metres in a pixel when the whole world is on
 * the screen.
 */
export type Overlay = (
  context: CanvasRenderingContext2D,
  metresPerPixel: number,
  whole: number,
) => void;

const KEY_STEP = 80;
const ZOOM_STEP = 1.5;

/** A picture of the world that can be moved and zoomed with a mouse, touch or keyboard. */
export class WorldMap {
  /** Called with the world position under the pointer, or undefined when it leaves the map. */
  onPoint: (position: { x: number; y: number } | undefined) => void = () => {};

  /** Called when a place is clicked or tapped, with the metres in a pixel. */
  onChoose: (position: { x: number; y: number }, metresPerPixel: number) => void = () => {};

  readonly #canvas: HTMLCanvasElement;
  readonly #bar: HTMLElement;
  #picture = document.createElement("canvas");
  readonly #pointers = new Map<number, { x: number; y: number }>();
  #overlay: Overlay | undefined;
  #world: Size | undefined;
  #spacing = 1;
  #screen: Size = { width: 1, height: 1 };
  #view: View = { x: 0, y: 0, scale: 1 };
  #drawing = false;
  /** Pixels that the pointer moved since it was pressed. A click moves very little. */
  #dragged = 0;

  constructor(canvas: HTMLCanvasElement, bar: HTMLElement) {
    this.#canvas = canvas;
    this.#bar = bar;
    new ResizeObserver(() => this.#resize()).observe(canvas);
    canvas.addEventListener("pointerdown", (event) => this.#press(event));
    canvas.addEventListener("pointermove", (event) => this.#move(event));
    canvas.addEventListener("pointerup", (event) => this.#release(event));
    canvas.addEventListener("pointercancel", ({ pointerId }) => this.#pointers.delete(pointerId));
    canvas.addEventListener("pointerleave", () => this.onPoint(undefined));
    canvas.addEventListener("wheel", (event) => this.#wheel(event), { passive: false });
    canvas.addEventListener("keydown", (event) => this.#key(event));
  }

  /** Shows a new picture. The view stays where it is if the world has the same size as before. */
  show(picture: HTMLCanvasElement, { columns, rows, spacing }: GridInfo): void {
    this.#picture = picture;
    const world = { width: columns * spacing, height: rows * spacing };
    const same = this.#world?.width === world.width && this.#world.height === world.height;
    this.#world = world;
    this.#spacing = spacing;
    if (same) this.#draw();
    else this.fit();
  }

  /** Shows something on top of the picture, or nothing. */
  setOverlay(overlay: Overlay | undefined): void {
    this.#overlay = overlay;
    this.#draw();
  }

  clear(): void {
    this.#world = undefined;
    this.#draw();
  }

  fit(): void {
    if (this.#world) this.#change(fitView(this.#world, this.#screen));
  }

  /** Moves a place to the middle of the screen, unless it can already be seen easily. */
  reveal(x: number, y: number): void {
    const { scale } = this.#view;
    const { width, height } = this.#screen;
    const across = Math.abs(x - this.#view.x) / scale / width;
    const down = Math.abs(y - this.#view.y) / scale / height;
    if (Math.max(across, down) > 0.4) this.#change({ x, y, scale });
  }

  zoomIn(): void {
    this.#zoom(ZOOM_STEP, this.#screen.width / 2, this.#screen.height / 2);
  }

  zoomOut(): void {
    this.#zoom(1 / ZOOM_STEP, this.#screen.width / 2, this.#screen.height / 2);
  }

  #resize(): void {
    const { clientWidth: width, clientHeight: height } = this.#canvas;
    if (width === 0 || height === 0) return;
    const wasFitted =
      this.#world && this.#view.scale >= fitView(this.#world, this.#screen).scale * 0.999;
    this.#screen = { width, height };
    if (wasFitted) this.fit();
    // Also brings the scale back within limits that depend on the screen.
    else this.#zoom(1, width / 2, height / 2);
  }

  #change(view: View): void {
    if (!this.#world) return;
    this.#view = keepInside(view, this.#world, this.#screen);
    this.#draw();
  }

  #zoom(factor: number, px: number, py: number): void {
    if (!this.#world) return;
    const limits = zoomLimits(this.#world, this.#screen, this.#spacing);
    this.#change(zoomAt(this.#view, this.#screen, factor, px, py, limits));
  }

  #press(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.#canvas.setPointerCapture(event.pointerId);
    this.#pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
    this.#dragged = this.#pointers.size > 1 ? Infinity : 0;
  }

  #release(event: PointerEvent): void {
    const wasPressed = this.#pointers.delete(event.pointerId);
    if (!wasPressed || this.#dragged > 5 || !this.#world) return;
    this.onChoose(
      toWorld(this.#view, this.#screen, event.offsetX, event.offsetY),
      this.#view.scale,
    );
  }

  #move(event: PointerEvent): void {
    const now = { x: event.offsetX, y: event.offsetY };
    const before = this.#pointers.get(event.pointerId);
    if (before) {
      this.#dragged += Math.hypot(now.x - before.x, now.y - before.y);
      const other = [...this.#pointers].find(([id]) => id !== event.pointerId)?.[1];
      this.#pointers.set(event.pointerId, now);
      if (other) {
        // Two fingers: the middle moves the map, and the distance between them zooms it.
        this.#change(moveBy(this.#view, (now.x - before.x) / 2, (now.y - before.y) / 2));
        const apart = (point: { x: number; y: number }) =>
          Math.max(1, Math.hypot(point.x - other.x, point.y - other.y));
        const middle = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 };
        this.#zoom(apart(now) / apart(before), middle.x, middle.y);
      } else {
        this.#change(moveBy(this.#view, now.x - before.x, now.y - before.y));
      }
    }
    if (!this.#world) return;
    const { x, y } = toWorld(this.#view, this.#screen, now.x, now.y);
    const inside = x >= 0 && y >= 0 && x < this.#world.width && y < this.#world.height;
    this.onPoint(inside ? { x, y } : undefined);
  }

  #wheel(event: WheelEvent): void {
    event.preventDefault();
    // Some browsers count lines or pages instead of pixels.
    const pixels = event.deltaY * [1, 30, 300][event.deltaMode]!;
    const factor = Math.exp(-Math.max(-300, Math.min(300, pixels)) * 0.002);
    this.#zoom(factor, event.offsetX, event.offsetY);
  }

  #key(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const pan = (px: number, py: number) => this.#change(moveBy(this.#view, px, py));
    if (event.key === "ArrowLeft") pan(KEY_STEP, 0);
    else if (event.key === "ArrowRight") pan(-KEY_STEP, 0);
    else if (event.key === "ArrowUp") pan(0, KEY_STEP);
    else if (event.key === "ArrowDown") pan(0, -KEY_STEP);
    else if (event.key === "+" || event.key === "=") this.zoomIn();
    else if (event.key === "-") this.zoomOut();
    else if (event.key === "0") this.fit();
    else return;
    event.preventDefault();
  }

  /** Draws once before the next frame, however many changes there are until then. */
  #draw(): void {
    if (this.#drawing) return;
    this.#drawing = true;
    requestAnimationFrame(() => {
      this.#drawing = false;
      const sharp = window.devicePixelRatio;
      const { width, height } = this.#screen;
      const canvas = this.#canvas;
      if (canvas.width !== Math.round(width * sharp)) canvas.width = Math.round(width * sharp);
      if (canvas.height !== Math.round(height * sharp)) canvas.height = Math.round(height * sharp);
      const context = canvas.getContext("2d")!;
      context.setTransform(sharp, 0, 0, sharp, 0, 0);
      context.clearRect(0, 0, width, height);
      this.#bar.hidden = !this.#world;
      if (!this.#world) return;

      const { x, y, scale } = this.#view;
      const pixels = this.#spacing / scale;
      context.imageSmoothingEnabled = pixels < 4;
      context.imageSmoothingQuality = "high";
      context.drawImage(
        this.#picture,
        width / 2 - x / scale,
        height / 2 - y / scale,
        this.#world.width / scale,
        this.#world.height / scale,
      );
      if (this.#overlay) {
        context.save();
        context.translate(width / 2 - x / scale, height / 2 - y / scale);
        context.scale(1 / scale, 1 / scale);
        this.#overlay(context, scale, fitView(this.#world, this.#screen).scale);
        context.restore();
      }
      const { metres, label } = scaleBar(this.#view, 140);
      this.#bar.style.width = `${metres / scale}px`;
      this.#bar.textContent = label;
    });
  }
}
