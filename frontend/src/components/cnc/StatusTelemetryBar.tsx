import React from 'react';
import { Home, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useCncStore } from '../../store/useCncStore';

export const StatusTelemetryBar: React.FC = () => {
  const {
    mode,
    telemetry,
    settings,
    program,
    startJob,
    pauseJob,
    resumeJob,
    stopJob,
    homeMachine,
    resetAlarm,
  } = useCncStore();

  const isRunning = telemetry.status === 'RUNNING';
  const isPaused = telemetry.status === 'PAUSED';
  const isStoppedOrError = telemetry.status === 'STOPPED' || telemetry.status === 'ERROR';
  const hardwareDisconnected = mode === 'hardware' && !telemetry.portConnected;

  const stepsX = Math.round(telemetry.x * settings.stepsPerMmX);
  const stepsY = Math.round(telemetry.y * settings.stepsPerMmY);

  return (
    <section className="apple-card rounded-3xl p-4 sm:p-5 space-y-4">
      {/* Live Machine Status Header & Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
              Live Machine Status
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                telemetry.isSimulated
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {telemetry.isSimulated ? 'SIMULATED' : 'HARDWARE'}
            </span>
          </div>
          <p className="mt-0.5 text-sm font-medium text-[#1D1D1F] truncate">
            {telemetry.currentOperation}
          </p>
        </div>

        {/* START, PAUSE, RESUME, STOP, HOME */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void startJob()}
            disabled={isRunning || isPaused || hardwareDisconnected || !program.isValid}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#34C759] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#2DB84E] active:scale-[0.98] transition-all disabled:opacity-40 disabled:pointer-events-none"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>START</span>
          </button>

          <button
            type="button"
            onClick={() => void pauseJob()}
            disabled={!isRunning}
            className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-amber-600 active:scale-[0.98] transition-all disabled:opacity-40 disabled:pointer-events-none"
          >
            <Pause className="h-3.5 w-3.5 fill-current" />
            <span>PAUSE</span>
          </button>

          <button
            type="button"
            onClick={() => void resumeJob()}
            disabled={!isPaused}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0077ED] active:scale-[0.98] transition-all disabled:opacity-40 disabled:pointer-events-none"
          >
            <Play className="h-3.5 w-3.5" />
            <span>RESUME</span>
          </button>

          <button
            type="button"
            onClick={() => void stopJob()}
            disabled={hardwareDisconnected && !isRunning && !isPaused}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#FF3B30] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#E63329] active:scale-[0.98] transition-all disabled:opacity-40 disabled:pointer-events-none"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            <span>STOP</span>
          </button>

          <button
            type="button"
            onClick={() => void homeMachine()}
            disabled={isRunning || isPaused || hardwareDisconnected}
            className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.04] active:scale-[0.98] transition-all disabled:opacity-40 disabled:pointer-events-none"
          >
            <Home className="h-3.5 w-3.5 text-[#0071E3]" />
            <span>HOME</span>
          </button>

          {isStoppedOrError && (
            <button
              type="button"
              onClick={() => void resetAlarm()}
              className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-zinc-100 px-3 py-2 text-xs font-semibold text-[#1D1D1F] hover:bg-zinc-200 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Numeric Readout Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#F5F5F7] px-4 py-3 border border-black/[0.04]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#86868B]">
            <span>X AXIS</span>
            <span className="font-mono text-[10px]">{stepsX} steps</span>
          </div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-[#1D1D1F] tabular-nums">
            {telemetry.x.toFixed(2)} <span className="text-xs font-normal text-[#86868B]">mm</span>
          </div>
        </div>

        <div className="rounded-2xl bg-[#F5F5F7] px-4 py-3 border border-black/[0.04]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#86868B]">
            <span>Y AXIS</span>
            <span className="font-mono text-[10px]">{stepsY} steps</span>
          </div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-[#1D1D1F] tabular-nums">
            {telemetry.y.toFixed(2)} <span className="text-xs font-normal text-[#86868B]">mm</span>
          </div>
        </div>

        <div className="rounded-2xl bg-[#F5F5F7] px-4 py-3 border border-black/[0.04]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#86868B]">
            <span>SERVO PIN D9</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                telemetry.penDown
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-zinc-200 text-zinc-700'
              }`}
            >
              {telemetry.penDown ? 'PEN DOWN' : 'PEN UP'}
            </span>
          </div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-[#1D1D1F] tabular-nums">
            {telemetry.servoAngle}°{' '}
            <span className="text-[11px] font-normal text-[#86868B]">
              ({settings.penUpAngle}°/{settings.penDownAngle}°)
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-[#F5F5F7] px-4 py-3 border border-black/[0.04]">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#86868B]">
            <span>PROGRESS</span>
            <span className="font-mono text-[10px] tabular-nums">
              {telemetry.activeStepIndex}/{telemetry.totalSteps} steps
            </span>
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-semibold tracking-tight text-[#1D1D1F] tabular-nums">
              {telemetry.progressPercent}%
            </span>
            <span className="text-[11px] text-[#6E6E73] tabular-nums">
              {telemetry.elapsedSec}s / ~{telemetry.estimatedRemainingSec}s left
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full rounded-full bg-black/[0.07] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-150 ${
                telemetry.isSimulated ? 'bg-indigo-500' : 'bg-[#0071E3]'
              }`}
              style={{ width: `${telemetry.progressPercent}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
};
