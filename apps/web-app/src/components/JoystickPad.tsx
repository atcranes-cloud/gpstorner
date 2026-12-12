import { useEffect, useRef, useState } from 'react';
import { GripHorizontal } from 'lucide-react';
import { keysToInput } from '@gpstorner/simulation-engine';
import { engine, useSim } from '../sim/engine';
import { haptic } from '../lib/format';

const SIZE = 148;
const KNOB = 56;
const KEYS = new Set(['w', 'a', 's', 'd', 'W', 'A', 'S', 'D', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** On-screen 360° joystick. Pointer (touch + mouse) and WASD/arrow keys drive the engine's JoystickController. */
export function JoystickPad({ defaultPos }: { defaultPos: { x: number; y: number } }) {
  const sim = useSim();
  const [pos, setPos] = useState(() => {
    try { const s = JSON.parse(localStorage.getItem('gt-joy-pos') ?? 'null') as { x: number; y: number } | null; if (s && s.x >= 0 && s.y >= 0 && s.x < innerWidth - 60 && s.y < innerHeight - 60) return s; } catch { /* ignore */ }
    return defaultPos;
  });
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const baseRef = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const moving = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const pressed = useRef(new Set<string>());

  const apply = (x: number, y: number) => engine.joystickController?.setInput(x, y);

  // keyboard
  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => (e.target as HTMLElement)?.closest('input, textarea, select, [contenteditable]');
    const down = (e: KeyboardEvent) => {
      if (!KEYS.has(e.key) || isTyping(e) || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      pressed.current.add(e.key);
      const v = keysToInput(pressed.current);
      setKnob({ x: v.x, y: v.y });
      apply(v.x, v.y);
    };
    const up = (e: KeyboardEvent) => {
      if (!KEYS.has(e.key)) return;
      pressed.current.delete(e.key);
      const v = keysToInput(pressed.current);
      setKnob({ x: v.x, y: v.y });
      apply(v.x, v.y);
    };
    const blur = () => { pressed.current.clear(); setKnob({ x: 0, y: 0 }); apply(0, 0); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  const fromPointer = (e: React.PointerEvent) => {
    const r = baseRef.current!.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let x = (e.clientX - cx) / ((SIZE - KNOB) / 2);
    let y = -(e.clientY - cy) / ((SIZE - KNOB) / 2);
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    setKnob({ x, y });
    apply(x, y);
  };

  const active = sim.mode === 'joystick';
  const heading = Math.round(sim.bearing);

  return (
    <div className="absolute z-30 select-none touch-none" style={{ left: pos.x, top: pos.y, width: SIZE }} data-testid="joystick">
      <div
        className="panel mx-auto mb-1.5 flex h-6 w-16 cursor-move items-center justify-center rounded-full text-muted"
        title="Drag to move joystick"
        aria-label="Move joystick"
        onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); moving.current = { id: e.pointerId, dx: e.clientX - pos.x, dy: e.clientY - pos.y }; }}
        onPointerMove={(e) => { if (moving.current?.id === e.pointerId) setPos({ x: Math.max(0, Math.min(innerWidth - SIZE, e.clientX - moving.current.dx)), y: Math.max(0, Math.min(innerHeight - SIZE - 30, e.clientY - moving.current.dy)) }); }}
        onPointerUp={() => { moving.current = null; localStorage.setItem('gt-joy-pos', JSON.stringify(pos)); }}
      >
        <GripHorizontal size={14} />
      </div>
      <div
        ref={baseRef}
        role="slider"
        aria-label="Joystick"
        aria-valuetext={`Heading ${heading}°`}
        tabIndex={0}
        className={`panel relative rounded-full ${active ? '' : 'opacity-60'}`}
        style={{ width: SIZE, height: SIZE }}
        onPointerDown={(e) => { if (!active) return; haptic(8); (e.target as Element).setPointerCapture(e.pointerId); dragging.current = e.pointerId; fromPointer(e); }}
        onPointerMove={(e) => { if (dragging.current === e.pointerId) fromPointer(e); }}
        onPointerUp={() => { dragging.current = null; setKnob({ x: 0, y: 0 }); engine.joystickController?.release(); }}
        onPointerCancel={() => { dragging.current = null; setKnob({ x: 0, y: 0 }); engine.joystickController?.release(); }}
      >
        <div className="absolute inset-3 rounded-full border border-border" />
        {['N', 'E', 'S', 'W'].map((d, i) => (
          <span key={d} className="absolute text-[9px] font-semibold text-muted" style={{ left: '50%', top: '50%', transform: `rotate(${i * 90}deg) translate(0, -${SIZE / 2 - 9}px) rotate(-${i * 90}deg) translate(-50%, -50%)` }}>{d}</span>
        ))}
        <div
          className="absolute rounded-full bg-accent shadow-lg ring-4 ring-accent/25 transition-transform duration-75"
          style={{ width: KNOB, height: KNOB, left: (SIZE - KNOB) / 2, top: (SIZE - KNOB) / 2, transform: `translate(${knob.x * (SIZE - KNOB) / 2}px, ${-knob.y * (SIZE - KNOB) / 2}px)` }}
        />
      </div>
    </div>
  );
}
