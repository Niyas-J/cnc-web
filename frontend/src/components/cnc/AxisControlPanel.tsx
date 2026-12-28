import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Crosshair,
  Home,
  Keyboard,
  PenLine,
} from 'lucide-react';
import { useCncStore } from '../../store/useCncStore';

const JOG_STEPS = [0.1, 0.5, 1, 5, 10, 25];

export const AxisControlPanel: React.FC = () => {
  const {
    mode,
    telemetry,
    settings,
    updateSettings,
    jog,
    moveTo,
    setPenDown,
    setServoAngle,
    setOriginHere,
    homeMachine,
  } = useCncStore();

  const [targetX, setTargetX] = useState('0');
  const [targetY, setTargetY] = useState('0');
  const [keyboardJog, setKeyboardJog] = useState(false);

  const isBusy = telemetry.status === 'RUNNING' || telemetry.status === 'HOMING';
  const disconnected = mode === 'hardware' && !telemetry.portConnected;
  const disabled = isBusy || disconnected;
  const step = settings.jogStepMm;

  useEffect(() => {
    if (!keyboardJog || disabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w') {
        e.preventDefault();
        void jog(0, step);
      } else if (k === 'arrowdown' || k === 's') {
        e.preventDefault();
        void jog(0, -step);
      } else if (k === 'arrowleft' || k === 'a') {
        e.preventDefault();
        void jog(-step, 0);
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault();
        void jog(step, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyboardJog, disabled, jog, step]);

  const handleGoTo = (e: React.FormEvent) => {
    e.preventDefault();
    const x = parseFloat(targetX);
    const y = parseFloat(targetY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    void moveTo(x, y);
  };

  return (
    <div className="apple-card rounded-3xl p-5 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[#1D1D1F]">
            X / Y Axis &amp; Pen Servo Controls
          </h2>
          <p className="text-[11px] text-[#86868B]">
            {mode === 'demo' ? 'Simulated axis & D9 servo motion' : 'Live USB Serial steppers & D9 servo'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setKeyboardJog((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium border transition-colors ${
            keyboardJog
              ? 'bg-[#0071E3]/10 border-[#0071E3]/30 text-[#0071E3]'
              : 'bg-white border-black/10 text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
          title="Toggle Arrow Keys / WASD jogging"
        >
          <Keyboard className="h-3 w-3" />
          <span>{keyboardJog ? 'Keys ON' : 'Keys OFF'}</span>
        </button>
      </div>

      {/* Step Increment Selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-medium text-[#6E6E73]">
          <span>Jog Step Distance</span>
          <span className="font-mono text-[#1D1D1F]">{step} mm</span>
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {JOG_STEPS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void updateSettings({ jogStepMm: s })}
              className={`rounded-xl py-1.5 text-xs font-mono font-semibold transition-all ${
                step === s
                  ? 'bg-[#1D1D1F] text-white shadow-sm'
                  : 'bg-[#F5F5F7] text-[#1D1D1F] hover:bg-black/[0.07]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* 8-Direction Apple Precision D-Pad + Center HOME */}
      <div className="flex justify-center">
        <div className="grid grid-cols-3 gap-2 w-[236px]">
          <button
            type="button"
            disabled={disabled}
            onClick={() => void jog(-step, step)}
            title={`Move -${step}mm X, +${step}mm Y`}
            className="h-14 rounded-2xl bg-[#F5F5F7] border border-black/[0.05] flex items-center justify-center text-[#6E6E73] hover:bg-[#0071E3]/10 hover:text-[#0071E3] active:scale-95 transition-all disabled:opacity-40"
          >
            <ArrowUpLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void jog(0, step)}
            title={`Move Y+ (${step}mm)`}
            className="h-14 rounded-2xl bg-[#F5F5F7] border border-black/[0.05] flex flex-col items-center justify-center text-[#1D1D1F] hover:bg-[#0071E3] hover:text-white active:scale-95 transition-all disabled:opacity-40"
          >
            <ArrowUp className="h-4 w-4" />
            <span className="text-[10px] font-semibold mt-0.5">Y+</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void jog(step, step)}
            title={`Move +${step}mm X, +${step}mm Y`}
            className="h-14 rounded-2xl bg-[#F5F5F7] border border-black/[0.05] flex items-center justify-center text-[#6E6E73] hover:bg-[#0071E3]/10 hover:text-[#0071E3] active:scale-95 transition-all disabled:opacity-40"
          >
            <ArrowUpRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => void jog(-step, 0)}
            title={`Move X- (${step}mm)`}
            className="h-14 rounded-2xl bg-[#F5F5F7] border border-black/[0.05] flex flex-col items-center justify-center text-[#1D1D1F] hover:bg-[#0071E3] hover:text-white active:scale-95 transition-all disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="text-[10px] font-semibold mt-0.5">X−</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void homeMachine()}
            title="Home to (0, 0)"
            className="h-14 rounded-2xl bg-white border border-black/10 shadow-sm flex flex-col items-center justify-center text-[#0071E3] hover:bg-[#0071E3]/[0.06] active:scale-95 transition-all disabled:opacity-40"
          >
            <Home className="h-4 w-4" />
            <span className="text-[10px] font-semibold mt-0.5">HOME</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void jog(step, 0)}
            title={`Move X+ (${step}mm)`}
            className="h-14 rounded-2xl bg-[#F5F5F7] border border-black/[0.05] flex flex-col items-center justify-center text-[#1D1D1F] hover:bg-[#0071E3] hover:text-white active:scale-95 transition-all disabled:opacity-40"
          >
            <ArrowRight className="h-4 w-4" />
            <span className="text-[10px] font-semibold mt-0.5">X+</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => void jog(-step, -step)}
            title={`Move -${step}mm X, -${step}mm Y`}
            className="h-14 rounded-2xl bg-[#F5F5F7] border border-black/[0.05] flex items-center justify-center text-[#6E6E73] hover:bg-[#0071E3]/10 hover:text-[#0071E3] active:scale-95 transition-all disabled:opacity-40"
          >
            <ArrowDownLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void jog(0, -step)}
            title={`Move Y- (${step}mm)`}
            className="h-14 rounded-2xl bg-[#F5F5F7] border border-black/[0.05] flex flex-col items-center justify-center text-[#1D1D1F] hover:bg-[#0071E3] hover:text-white active:scale-95 transition-all disabled:opacity-40"
          >
            <ArrowDown className="h-4 w-4" />
            <span className="text-[10px] font-semibold mt-0.5">Y−</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void jog(step, -step)}
            title={`Move +${step}mm X, -${step}mm Y`}
            className="h-14 rounded-2xl bg-[#F5F5F7] border border-black/[0.05] flex items-center justify-center text-[#6E6E73] hover:bg-[#0071E3]/10 hover:text-[#0071E3] active:scale-95 transition-all disabled:opacity-40"
          >
            <ArrowDownRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Pen / Servo D9 Control */}
      <div className="rounded-2xl bg-[#F5F5F7] p-3.5 border border-black/[0.04] space-y-3">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-[#1D1D1F]">
            <PenLine className="h-3.5 w-3.5 text-[#0071E3]" />
            <span>Servo Control · Pin D9</span>
          </div>
          <span className="font-mono text-[11px] font-semibold text-[#1D1D1F] tabular-nums">
            {telemetry.servoAngle}°
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => void setPenDown(false)}
            className={`rounded-xl py-2 text-xs font-semibold transition-all disabled:opacity-40 ${
              !telemetry.penDown
                ? 'bg-white text-[#1D1D1F] shadow-sm border border-black/10'
                : 'bg-black/[0.04] text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            Pen UP ({settings.penUpAngle}°)
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void setPenDown(true)}
            className={`rounded-xl py-2 text-xs font-semibold transition-all disabled:opacity-40 ${
              telemetry.penDown
                ? 'bg-[#34C759] text-white shadow-sm'
                : 'bg-black/[0.04] text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            Pen DOWN ({settings.penDownAngle}°)
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-[10px] font-mono text-[#86868B]">0°</span>
          <input
            type="range"
            min={0}
            max={180}
            value={telemetry.servoAngle}
            disabled={disabled}
            onChange={(e) => void setServoAngle(Number(e.target.value))}
            className="apple-range flex-1"
          />
          <span className="text-[10px] font-mono text-[#86868B]">180°</span>
        </div>
      </div>

      {/* Go To Coordinate + Set Origin */}
      <form onSubmit={handleGoTo} className="space-y-2.5 pt-1 border-t border-black/[0.06]">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-medium text-[#86868B] mb-1">
              Go To X (mm)
            </label>
            <input
              type="number"
              step="0.1"
              value={targetX}
              onChange={(e) => setTargetX(e.target.value)}
              className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs text-[#1D1D1F] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-[#86868B] mb-1">
              Go To Y (mm)
            </label>
            <input
              type="number"
              step="0.1"
              value={targetY}
              onChange={(e) => setTargetY(e.target.value)}
              className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.06] px-3 py-1.5 font-mono text-xs text-[#1D1D1F] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="submit"
            disabled={disabled}
            className="rounded-xl bg-[#1D1D1F] py-2 text-xs font-semibold text-white hover:bg-black/80 active:scale-[0.98] transition-all disabled:opacity-40"
          >
            Move To (X, Y)
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void setOriginHere()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-black/10 bg-white py-2 text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03] active:scale-[0.98] transition-all disabled:opacity-40"
          >
            <Crosshair className="h-3.5 w-3.5 text-[#0071E3]" />
            <span>Set Origin (0,0)</span>
          </button>
        </div>
      </form>
    </div>
  );
};
