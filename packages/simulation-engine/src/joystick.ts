import { destination, type LatLng } from './geo';

export interface JoystickInput {
  /** -1..1, east positive */
  x: number;
  /** -1..1, north positive */
  y: number;
}

export interface JoystickOptions {
  /** max speed m/s at full deflection */
  maxSpeed: number;
  /** 0.1..3 response exponent multiplier: higher = more speed at small deflections */
  sensitivity?: number;
  /** dead zone radius 0..0.5 */
  deadZone?: number;
  /** m/s² smoothing of speed changes */
  accel?: number;
}

/**
 * Virtual joystick that drives a simulated position.
 * Supports direction lock (keeps the current heading, stick only controls speed) and
 * auto-move (keeps moving with the last input when the stick is released).
 */
export class JoystickController {
  position: LatLng;
  heading = 0;
  speed = 0;
  private input: JoystickInput = { x: 0, y: 0 };
  private lastActive: JoystickInput = { x: 0, y: 0 };
  locked = false;
  autoMove = false;
  opts: Required<JoystickOptions>;
  travelled = 0;

  constructor(start: LatLng, options: JoystickOptions) {
    this.position = { ...start };
    this.opts = { sensitivity: 1, deadZone: 0.08, accel: 3, ...options };
  }

  setInput(x: number, y: number) {
    const mag = Math.hypot(x, y);
    const k = mag > 1 ? 1 / mag : 1;
    this.input = { x: x * k, y: y * k };
    if (Math.hypot(this.input.x, this.input.y) > this.opts.deadZone) this.lastActive = { ...this.input };
  }

  release() { this.setInput(0, 0); }

  setPosition(p: LatLng) { this.position = { ...p }; }

  /** Effective input after auto-move. */
  private effectiveInput(): JoystickInput {
    const mag = Math.hypot(this.input.x, this.input.y);
    if (mag <= this.opts.deadZone && this.autoMove) return this.lastActive;
    return this.input;
  }

  targetSpeed(): number {
    const inp = this.effectiveInput();
    const mag = Math.min(1, Math.hypot(inp.x, inp.y));
    if (mag <= this.opts.deadZone) return 0;
    const norm = (mag - this.opts.deadZone) / (1 - this.opts.deadZone);
    const curve = Math.pow(norm, 1 / Math.max(0.1, this.opts.sensitivity));
    return curve * this.opts.maxSpeed;
  }

  step(dt: number): { position: LatLng; heading: number; speed: number } {
    const inp = this.effectiveInput();
    const target = this.targetSpeed();
    const a = this.opts.accel;
    const delta = target - this.speed;
    const maxDelta = a * dt * (delta < 0 ? 2 : 1);
    this.speed = Math.abs(delta) <= maxDelta ? target : this.speed + Math.sign(delta) * maxDelta;
    if (!this.locked && Math.hypot(inp.x, inp.y) > this.opts.deadZone) {
      this.heading = ((Math.atan2(inp.x, inp.y) * 180) / Math.PI + 360) % 360;
    }
    if (this.speed > 0) {
      const dist = this.speed * dt;
      this.position = destination(this.position, this.heading, dist);
      this.travelled += dist;
    }
    return { position: this.position, heading: this.heading, speed: this.speed };
  }
}

/** Map a set of pressed keys (WASD / arrows) to joystick input. */
export function keysToInput(pressed: ReadonlySet<string>): JoystickInput {
  let x = 0, y = 0;
  const has = (...k: string[]) => k.some((key) => pressed.has(key));
  if (has('w', 'W', 'ArrowUp')) y += 1;
  if (has('s', 'S', 'ArrowDown')) y -= 1;
  if (has('d', 'D', 'ArrowRight')) x += 1;
  if (has('a', 'A', 'ArrowLeft')) x -= 1;
  const m = Math.hypot(x, y);
  return m > 0 ? { x: x / m, y: y / m } : { x: 0, y: 0 };
}
