import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Crosshair, Gamepad2, Keyboard } from 'lucide-react';

interface JoystickControlProps {
  disabled?: boolean;
  stepSizeMm: number;
  onStepSizeChange: (step: number) => void;
  onJog: (dx: number, dy: number, dz: number) => Promise<void>;
  servoAngle: number;
  penUpAngle: number;
  penDownAngle: number;
  onServoAngleChange: (angle: number) => void;
  onSavePenUp: (angle: number) => void;
  onSavePenDown: (angle: number) => void;
}

const PAD_RADIUS = 86;
const KNOB_RADIUS = 26;
const MAX_TRAVEL = PAD_RADIUS - KNOB_RADIUS;

export const JoystickControl: React.FC<JoystickControlProps> = ({
  disabled = false,
  stepSizeMm,
  onStepSizeChange,
  onJog,
  servoAngle,
  penUpAngle,
  penDownAngle,
  onServoAngleChange,
  onSavePenUp,
  onSavePenDown,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 }); // screen coords relative to center (+x right, +y down)
  const [keyboardEnabled, setKeyboardEnabled] = useState(false);

  const knobRef = useRef({ x: 0, y: 0 });
  const inFlightRef = useRef(false);
  const onJogRef = useRef(onJog);
  const stepRef = useRef(stepSizeMm);
  onJogRef.current = onJog;
  stepRef.current = stepSizeMm;

  const updateKnobFromPointer = useCallback((clientX: number, clientY: number) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_TRAVEL) {
      dx = (dx / dist) * MAX_TRAVEL;
      dy = (dy / dist) * MAX_TRAVEL;
    }
    const next = { x: dx, y: dy };
    knobRef.current = next;
    setKnob(next);
  }, []);

  const releaseStick = useCallback(() => {
    setDragging(false);
    knobRef.current = { x: 0, y: 0 };
    setKnob({ x: 0, y: 0 });
  }, []);

  // Continuous throttled jog loop while joystick is held off-center
  useEffect(() => {
    if (!dragging || disabled) return;
    const timer = window.setInterval(async () => {
      if (inFlightRef.current) return;
      const nx = knobRef.current.x / MAX_TRAVEL; // -1..1
      const ny = -knobRef.current.y / MAX_TRAVEL; // invert Y so up is +Y
      const mag = Math.hypot(nx, ny);
      if (mag < 0.18) return; // deadzone

      const dx = Math.abs(nx) < 0.15 ? 0 : Number((nx * stepRef.current).toFixed(2));
      const dy = Math.abs(ny) < 0.15 ? 0 : Number((ny * stepRef.current).toFixed(2));
      if (dx === 0 && dy === 0) return;

      inFlightRef.current = true;
      try {
        await onJogRef.current(dx, dy, 0);
      } finally {
        inFlightRef.current = false;
      }
    }, 170);
    return () => clearInterval(timer);
  }, [dragging, disabled]);

  // Optional Keyboard Arrow / WASD jogging
  useEffect(() => {
    if (!keyboardEnabled || disabled) return;
    const onKeyDown = async (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        document.activeElement?.tagName === 'SELECT'
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      let dx = 0;
      let dy = 0;
      if (k === 'arrowup' || k === 'w') dy = stepRef.current;
      else if (k === 'arrowdown' || k === 's') dy = -stepRef.current;
      else if (k === 'arrowleft' || k === 'a') dx = -stepRef.current;
      else if (k === 'arrowright' || k === 'd') dx = stepRef.current;
      else return;

      e.preventDefault();
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        await onJogRef.current(dx, dy, 0);
      } finally {
        inFlightRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyboardEnabled, disabled]);

  const normX = knob.x / MAX_TRAVEL;
  const normY = -knob.y / MAX_TRAVEL;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Gamepad2 className="h-4 w-4 text-emerald-600" />
          <span>Interactive XY Joystick</span>
        </div>
        <button
          type="button"
          onClick={() => setKeyboardEnabled((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
            keyboardEnabled
              ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
          }`}
          title="Use Arrow keys or WASD to move X/Y"
        >
          <Keyboard className="h-3 w-3" />
          <span>{keyboardEnabled ? 'WASD / Arrows ON' : 'Enable Keys'}</span>
        </button>
      </div>

      {/* Joystick Pad + Live Vector */}
      <div className="flex flex-col sm:flex-row items-center gap-4">
        <div
          ref={padRef}
          onPointerDown={(e) => {
            if (disabled) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            updateKnobFromPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (!dragging || disabled) return;
            updateKnobFromPointer(e.clientX, e.clientY);
          }}
          onPointerUp={releaseStick}
          onPointerCancel={releaseStick}
          style={{ width: PAD_RADIUS * 2, height: PAD_RADIUS * 2 }}
          className={`relative shrink-0 rounded-full border-2 border-slate-300 bg-gradient-to-b from-slate-100 to-slate-200 shadow-inner select-none touch-none ${
            disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          {/* Axis crosshairs & ring */}
          <div className="pointer-events-none absolute inset-4 rounded-full border border-dashed border-slate-300" />
          <div className="pointer-events-none absolute left-1/2 top-2 bottom-2 w-px bg-slate-300 -translate-x-1/2" />
          <div className="pointer-events-none absolute top-1/2 left-2 right-2 h-px bg-slate-300 -translate-y-1/2" />

          {/* Direction labels */}
          <span className="pointer-events-none absolute top-1.5 left-1/2 -translate-x-1/2 text-[10px] font-bold text-slate-500">Y+</span>
          <span className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] font-bold text-slate-500">Y-</span>
          <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-500">X-</span>
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-500">X+</span>

          {/* Draggable Thumb Knob */}
          <div
            style={{
              width: KNOB_RADIUS * 2,
              height: KNOB_RADIUS * 2,
              transform: `translate(${PAD_RADIUS - KNOB_RADIUS + knob.x}px, ${PAD_RADIUS - KNOB_RADIUS + knob.y}px)`,
            }}
            className={`absolute top-0 left-0 rounded-full shadow-md border-2 flex items-center justify-center transition-transform ${
              dragging
                ? 'bg-emerald-600 border-emerald-200 text-white duration-0'
                : 'bg-white border-slate-400 text-slate-600 duration-150'
            }`}
          >
            <Crosshair className="h-4 w-4" />
          </div>
        </div>

        {/* Joystick Sensitivity + Live Readout */}
        <div className="flex-1 w-full space-y-2.5 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] flex justify-between">
            <span className="text-slate-600">
              Vec X: <strong>{(normX * stepSizeMm).toFixed(2)}</strong>
            </span>
            <span className="text-slate-600">
              Vec Y: <strong>{(normY * stepSizeMm).toFixed(2)}</strong>
            </span>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-slate-600 mb-1">
              Joystick Step Scale (mm / tick)
            </div>
            <div className="grid grid-cols-5 gap-1">
              {[0.5, 1, 2, 5, 10].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onStepSizeChange(s)}
                  className={`rounded-lg py-1 font-mono text-[11px] font-semibold border ${
                    stepSizeMm === s
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-snug">
            Drag &amp; hold the joystick to smoothly move the motors to your starting or ending mark.
          </p>
        </div>
      </div>

      {/* Z / Servo Position Calibrator (e.g., motor at 90° vs object at 40°) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-800">Pen / Servo Position Setup (0° – 180°)</span>
          <span className="font-mono font-bold text-emerald-700">Now: {servoAngle}°</span>
        </div>
        <p className="text-[11px] text-slate-500">
          If your servo rests at <strong>50°</strong> (Pen UP) and touches the board at <strong>30°</strong> (Pen DOWN), adjust below to test and save both points.
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onServoAngleChange(Math.max(0, servoAngle - 5))}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-semibold hover:bg-slate-100"
          >
            -5°
          </button>
          <button
            type="button"
            onClick={() => onServoAngleChange(Math.max(0, servoAngle - 1))}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-semibold hover:bg-slate-100"
          >
            -1°
          </button>
          <input
            type="range"
            min={0}
            max={180}
            value={servoAngle}
            onChange={(e) => onServoAngleChange(Number(e.target.value))}
            className="flex-1 accent-emerald-600"
          />
          <button
            type="button"
            onClick={() => onServoAngleChange(Math.min(180, servoAngle + 1))}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-semibold hover:bg-slate-100"
          >
            +1°
          </button>
          <button
            type="button"
            onClick={() => onServoAngleChange(Math.min(180, servoAngle + 5))}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-semibold hover:bg-slate-100"
          >
            +5°
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => onSavePenUp(servoAngle)}
            className="rounded-lg border border-slate-300 bg-white py-1.5 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            Save Start / UP ({penUpAngle}°) → {servoAngle}°
          </button>
          <button
            type="button"
            onClick={() => onSavePenDown(servoAngle)}
            className="rounded-lg border border-emerald-600 bg-emerald-50 py-1.5 px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            Save Touch / DOWN ({penDownAngle}°) → {servoAngle}°
          </button>
        </div>
      </div>
    </div>
  );
};
