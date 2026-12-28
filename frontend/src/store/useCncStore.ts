import { create } from 'zustand';
import { WebSerialClient } from '../hardware/webSerial';
import {
  autoFitGcodeToBed,
  parseGcodeProgram,
  SAMPLE_GCODE_LIBRARY,
} from '../lib/gcode';
import { buildSyncSettingsCommands, parseNanoResponse } from '../lib/nanoProtocol';
import { SimulatedNanoController } from '../lib/simulatedController';
import {
  type ControlMode,
  DEFAULT_MACHINE_SETTINGS,
  type MachineSettings,
  type MachineTelemetry,
  type ParsedGcodeProgram,
  type SerialLogEntry,
} from '../types/cnc';

const SETTINGS_STORAGE_KEY = 'apple_cnc_studio_settings_v1';

function loadSavedSettings(): MachineSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_MACHINE_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_MACHINE_SETTINGS,
      ...parsed,
      servoPin: 'D9',
    };
  } catch {
    return DEFAULT_MACHINE_SETTINGS;
  }
}

function saveSettings(settings: MachineSettings) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

function formatPortLabel(info: { usbVendorId?: number; usbProductId?: number }): string {
  if (!info.usbVendorId) return 'Arduino Nano (115200 baud)';
  const vid = info.usbVendorId.toString(16).toUpperCase().padStart(4, '0');
  const pid = (info.usbProductId || 0).toString(16).toUpperCase().padStart(4, '0');
  if (vid === '1A86') return `Arduino Nano CH340 (${vid}:${pid})`;
  if (vid === '0403') return `Arduino Nano FTDI (${vid}:${pid})`;
  if (vid === '2341') return `Arduino Nano Official (${vid}:${pid})`;
  return `USB Serial (${vid}:${pid})`;
}

const serialClient = new WebSerialClient();

export interface ToastNotice {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  detail?: string;
}

interface CncStoreState {
  mode: ControlMode;
  settings: MachineSettings;
  telemetry: MachineTelemetry;
  gcodeText: string;
  fileName: string;
  program: ParsedGcodeProgram;
  serialLogs: SerialLogEntry[];
  toasts: ToastNotice[];
  trailPoints: Array<{ x: number; y: number; penDown: boolean; isSimulated: boolean }>;

  // Actions
  setMode: (nextMode: ControlMode) => Promise<void>;
  updateSettings: (patch: Partial<MachineSettings>, syncToHardware?: boolean) => Promise<void>;
  resetSettingsToDefault: () => Promise<void>;

  connectHardware: () => Promise<void>;
  disconnectHardware: () => Promise<void>;

  setGcodeContent: (text: string, fileName?: string) => void;
  loadSampleGcode: (sampleId: string) => void;
  autoFitGcode: () => void;

  jog: (dx: number, dy: number) => Promise<void>;
  moveTo: (x: number, y: number, feedRate?: number) => Promise<void>;
  setPenDown: (down: boolean) => Promise<void>;
  setServoAngle: (angle: number) => Promise<void>;
  setOriginHere: () => Promise<void>;

  startJob: () => Promise<void>;
  pauseJob: () => Promise<void>;
  resumeJob: () => Promise<void>;
  stopJob: () => Promise<void>;
  homeMachine: () => Promise<void>;
  resetAlarm: () => Promise<void>;

  sendManualSerial: (command: string) => Promise<void>;
  clearSerialLogs: () => void;
  clearTrail: () => void;

  notify: (type: ToastNotice['type'], title: string, detail?: string) => void;
  dismissToast: (id: string) => void;
}

const initialSettings = loadSavedSettings();
const initialSample = SAMPLE_GCODE_LIBRARY[0];
const initialProgram = parseGcodeProgram(initialSample.gcode, initialSettings, `${initialSample.id}.gcode`);
const simController = new SimulatedNanoController(initialSettings);

let jobAbortFlag = false;
let jobPauseFlag = false;
let pausedWasPenDown = false;
let jobPromiseActive = false;

export const useCncStore = create<CncStoreState>((set, get) => {
  const pushLog = (dir: SerialLogEntry['dir'], text: string, modeOverride?: ControlMode) => {
    const mode = modeOverride ?? get().mode;
    const entry: SerialLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: new Date().toLocaleTimeString('en-US', { hour12: false }),
      dir,
      mode,
      text,
    };
    set((s) => ({
      serialLogs: [...s.serialLogs.slice(-399), entry],
    }));
  };

  const recordTrail = (nextX: number, nextY: number, penDown: boolean, isSimulated: boolean) => {
    set((s) => {
      const prev = s.trailPoints[s.trailPoints.length - 1];
      if (prev && Math.hypot(prev.x - nextX, prev.y - nextY) < 0.05 && prev.penDown === penDown) {
        return s;
      }
      return {
        trailPoints: [...s.trailPoints.slice(-2499), { x: nextX, y: nextY, penDown, isSimulated }],
      };
    });
  };

  const executeControllerCommand = async (
    cmd: string,
    opts?: { timeoutMs?: number; onSimProgress?: (x: number, y: number) => void }
  ): Promise<string> => {
    const { mode, settings, telemetry } = get();
    pushLog('tx', cmd, mode);

    if (mode === 'demo') {
      const resp = await simController.executeCommand(cmd, {
        speedMultiplier: settings.demoSpeedMultiplier,
        onProgress: (x, y) => {
          set((s) => ({
            telemetry: {
              ...s.telemetry,
              x: Number(x.toFixed(2)),
              y: Number(y.toFixed(2)),
              penDown: simController.state.penDown,
              servoAngle: simController.state.servoAngle,
            },
          }));
          recordTrail(x, y, simController.state.penDown, true);
          opts?.onSimProgress?.(x, y);
        },
        isPaused: () => jobPauseFlag,
      });
      pushLog('rx', resp, 'demo');
      set((s) => ({
        telemetry: {
          ...s.telemetry,
          x: Number(simController.state.x.toFixed(2)),
          y: Number(simController.state.y.toFixed(2)),
          penDown: simController.state.penDown,
          servoAngle: simController.state.servoAngle,
        },
      }));
      return resp;
    }

    // REAL HARDWARE MODE
    if (!telemetry.portConnected || !serialClient.isConnected()) {
      throw new Error('Arduino Nano is not connected over USB Serial (115200 baud).');
    }

    const resp = await serialClient.sendCommand(cmd, true, opts?.timeoutMs ?? 12000);
    const parsed = parseNanoResponse(resp);
    set((s) => {
      const nx = typeof parsed.x === 'number' ? parsed.x : s.telemetry.x;
      const ny = typeof parsed.y === 'number' ? parsed.y : s.telemetry.y;
      const nz = typeof parsed.z === 'number' ? parsed.z : s.telemetry.servoAngle;
      const penDown =
        typeof parsed.z === 'number'
          ? Math.abs(nz - s.settings.penDownAngle) < Math.abs(nz - s.settings.penUpAngle)
          : s.telemetry.penDown;
      if (typeof parsed.x === 'number' || typeof parsed.y === 'number') {
        recordTrail(nx, ny, penDown, false);
      }
      return {
        telemetry: {
          ...s.telemetry,
          x: Number(nx.toFixed(2)),
          y: Number(ny.toFixed(2)),
          servoAngle: nz,
          penDown,
        },
      };
    });
    return resp;
  };

  return {
    mode: 'demo',
    settings: initialSettings,
    telemetry: {
      x: 0,
      y: 0,
      servoAngle: initialSettings.penUpAngle,
      penDown: false,
      status: 'IDLE',
      feedRate: initialSettings.drawFeedRate,
      activeStepIndex: 0,
      activeLineNumber: 0,
      totalSteps: initialProgram.steps.length,
      progressPercent: 0,
      elapsedSec: 0,
      estimatedRemainingSec: Math.round(initialProgram.estimatedDurationSec),
      currentOperation: 'Demo Simulator Ready (Simulated Hardware)',
      portConnected: false,
      portLabel: 'No USB Port Selected',
      firmwareVersion: 'SIM-NANO-V2',
      isSimulated: true,
    },
    gcodeText: initialSample.gcode,
    fileName: `${initialSample.id}.gcode`,
    program: initialProgram,
    serialLogs: [
      {
        id: 'boot-1',
        ts: new Date().toLocaleTimeString('en-US', { hour12: false }),
        dir: 'sys',
        mode: 'demo',
        text: 'DEMO MODE active — movements and responses are simulated locally. Switch to Real Hardware Mode to connect Arduino Nano (115200 baud).',
      },
      {
        id: 'boot-2',
        ts: new Date().toLocaleTimeString('en-US', { hour12: false }),
        dir: 'sys',
        mode: 'demo',
        text: `Servo Pin D9 configured: PEN UP = ${initialSettings.penUpAngle}°, PEN DOWN = ${initialSettings.penDownAngle}°.`,
      },
    ],
    toasts: [],
    trailPoints: [{ x: 0, y: 0, penDown: false, isSimulated: true }],

    notify: (type, title, detail) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, type, title, detail }] }));
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 4800);
    },

    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    setMode: async (nextMode) => {
      const curMode = get().mode;
      if (curMode === nextMode) return;
      if (get().telemetry.status === 'RUNNING' || get().telemetry.status === 'PAUSED') {
        await get().stopJob();
      }
      if (nextMode === 'demo') {
        simController.syncSettings(get().settings);
        set((s) => ({
          mode: 'demo',
          telemetry: {
            ...s.telemetry,
            x: Number(simController.state.x.toFixed(2)),
            y: Number(simController.state.y.toFixed(2)),
            servoAngle: simController.state.servoAngle,
            penDown: simController.state.penDown,
            status: 'IDLE',
            isSimulated: true,
            currentOperation: 'Demo Mode Ready (Simulated)',
          },
        }));
        pushLog('sys', 'Switched to DEMO MODE — all motions & serial responses are simulated.', 'demo');
      } else {
        const connected = serialClient.isConnected();
        set((s) => ({
          mode: 'hardware',
          telemetry: {
            ...s.telemetry,
            status: connected ? 'IDLE' : 'DISCONNECTED',
            isSimulated: false,
            portConnected: connected,
            currentOperation: connected
              ? `Connected to ${s.telemetry.portLabel} @ ${s.settings.baudRate} baud`
              : 'Real Hardware Mode — Click "Connect Arduino Nano" (115200 baud)',
          },
        }));
        pushLog(
          'sys',
          connected
            ? `Switched to REAL HARDWARE MODE (${get().telemetry.portLabel} @ ${get().settings.baudRate} baud).`
            : 'Switched to REAL HARDWARE MODE — waiting for Arduino Nano USB Serial connection (115200 baud).',
          'hardware'
        );
      }
    },

    updateSettings: async (patch, syncToHardware = false) => {
      const next: MachineSettings = {
        ...get().settings,
        ...patch,
        servoPin: 'D9',
      };
      saveSettings(next);
      simController.syncSettings(next);
      const nextProgram = parseGcodeProgram(get().gcodeText, next, get().fileName);

      set((s) => ({
        settings: next,
        program: nextProgram,
        telemetry: {
          ...s.telemetry,
          feedRate: next.drawFeedRate,
          totalSteps: nextProgram.steps.length,
          estimatedRemainingSec: Math.round(nextProgram.estimatedDurationSec),
          servoAngle: s.telemetry.penDown ? next.penDownAngle : next.penUpAngle,
        },
      }));

      if (syncToHardware && get().mode === 'hardware' && serialClient.isConnected()) {
        const cmds = buildSyncSettingsCommands(next);
        for (const c of cmds) {
          try {
            await executeControllerCommand(c);
          } catch (err: any) {
            get().notify('warning', 'Partial Hardware Sync', err.message);
            break;
          }
        }
        get().notify('success', 'Settings Synced to Arduino Nano', `D9 Servo: UP ${next.penUpAngle}° / DOWN ${next.penDownAngle}°`);
      } else if (syncToHardware && get().mode === 'demo') {
        const cmds = buildSyncSettingsCommands(next);
        for (const c of cmds) {
          await executeControllerCommand(c);
        }
        get().notify('info', 'Demo Settings Updated', `Simulated D9 Servo: UP ${next.penUpAngle}° / DOWN ${next.penDownAngle}°`);
      }
    },

    resetSettingsToDefault: async () => {
      await get().updateSettings(DEFAULT_MACHINE_SETTINGS, true);
      get().notify('info', 'Defaults Restored', 'Servo D9 reset to PEN UP 50° / PEN DOWN 30°, 115200 baud.');
    },

    connectHardware: async () => {
      if (!WebSerialClient.isSupported()) {
        const msg = 'Web Serial API is not supported in this browser. Open in Chrome or Edge over localhost or HTTPS.';
        get().notify('error', 'Web Serial Unsupported', msg);
        pushLog('sys', msg, 'hardware');
        return;
      }

      if (get().telemetry.status === 'RUNNING') {
        await get().stopJob();
      }

      set((s) => ({
        mode: 'hardware',
        telemetry: {
          ...s.telemetry,
          status: 'CONNECTING',
          isSimulated: false,
          currentOperation: `Opening USB Serial at ${s.settings.baudRate} baud...`,
        },
      }));

      try {
        const baud = get().settings.baudRate || 115200;
        const info = await serialClient.connect(baud);
        const portLabel = formatPortLabel(info);

        serialClient.onLine = (line) => {
          pushLog('rx', line, 'hardware');
        };
        serialClient.onDisconnect = (reason) => {
          jobAbortFlag = true;
          set((s) => ({
            telemetry: {
              ...s.telemetry,
              portConnected: false,
              status: 'DISCONNECTED',
              currentOperation: `USB Disconnected: ${reason}`,
            },
          }));
          pushLog('sys', `Serial connection lost: ${reason}`, 'hardware');
          get().notify('error', 'Arduino Nano Disconnected', reason);
        };

        // Wait briefly for Arduino Nano DTR auto-reset boot banner
        await serialClient.sendAndCollectLines('', 450, 2000).catch(() => []);

        let firmwareVersion = 'Connected (Raw Serial)';
        let pingOk = false;
        try {
          pushLog('tx', 'PING', 'hardware');
          const pong = await serialClient.sendCommand('PING', true, 2500);
          if (pong.toUpperCase().includes('PONG')) {
            pingOk = true;
            firmwareVersion = pong.replace(/^OK\s+PONG\s*/i, '').trim() || 'CNC_NANO_V2';
          }
        } catch {
          // Try one more time in case bootloader took >2s
          try {
            pushLog('tx', 'PING', 'hardware');
            const pong2 = await serialClient.sendCommand('PING', true, 2500);
            if (pong2.toUpperCase().includes('PONG')) {
              pingOk = true;
              firmwareVersion = pong2.replace(/^OK\s+PONG\s*/i, '').trim() || 'CNC_NANO_V2';
            }
          } catch {
            pingOk = false;
          }
        }

        set((s) => ({
          mode: 'hardware',
          telemetry: {
            ...s.telemetry,
            portConnected: true,
            portLabel,
            firmwareVersion,
            status: 'IDLE',
            isSimulated: false,
            currentOperation: pingOk
              ? `Real Hardware Ready (${portLabel} · ${baud} baud)`
              : `USB Open (${baud} baud) — Flash cnc_pcb_nano.ino if PING timed out`,
          },
        }));

        if (pingOk) {
          // Sync D9 Servo UP=50° / DOWN=30° and movement parameters immediately to Nano
          const cmds = buildSyncSettingsCommands(get().settings);
          for (const c of cmds) {
            await executeControllerCommand(c);
          }
          await executeControllerCommand('PENUP');
          await executeControllerCommand('STATUS');
          get().notify(
            'success',
            'Arduino Nano Connected (115200 baud)',
            `${portLabel} · Servo D9 synced (UP ${get().settings.penUpAngle}° / DOWN ${get().settings.penDownAngle}°)`
          );
        } else {
          get().notify(
            'warning',
            'USB Serial Open — No Firmware Handshake',
            'Port opened at 115200 baud, but Nano did not reply to PING. Open "Arduino Firmware" to upload the D9 sketch.'
          );
        }
      } catch (err: any) {
        await serialClient.disconnect();
        set((s) => ({
          mode: 'hardware',
          telemetry: {
            ...s.telemetry,
            portConnected: false,
            status: 'DISCONNECTED',
            isSimulated: false,
            currentOperation: 'Connection Failed — Retry or switch to Demo Mode',
          },
        }));
        pushLog('sys', `Connection error: ${err?.message || err}`, 'hardware');
        get().notify('error', 'USB Serial Connection Failed', err?.message || 'Unable to open COM port.');
      }
    },

    disconnectHardware: async () => {
      jobAbortFlag = true;
      await serialClient.disconnect();
      set((s) => ({
        telemetry: {
          ...s.telemetry,
          portConnected: false,
          portLabel: 'No USB Port Selected',
          status: s.mode === 'hardware' ? 'DISCONNECTED' : s.telemetry.status,
          currentOperation:
            s.mode === 'hardware' ? 'Disconnected from Arduino Nano' : s.telemetry.currentOperation,
        },
      }));
      pushLog('sys', 'Disconnected USB Serial port.', 'hardware');
    },

    setGcodeContent: (text, fileName) => {
      const name = fileName ?? get().fileName;
      const parsed = parseGcodeProgram(text, get().settings, name);
      set((s) => ({
        gcodeText: text,
        fileName: name,
        program: parsed,
        telemetry: {
          ...s.telemetry,
          activeStepIndex: 0,
          activeLineNumber: 0,
          totalSteps: parsed.steps.length,
          progressPercent: 0,
          elapsedSec: 0,
          estimatedRemainingSec: Math.round(parsed.estimatedDurationSec),
        },
      }));
    },

    loadSampleGcode: (sampleId) => {
      const sample = SAMPLE_GCODE_LIBRARY.find((s) => s.id === sampleId);
      if (!sample) return;
      get().setGcodeContent(sample.gcode, `${sample.id}.gcode`);
      get().notify('info', `Loaded "${sample.name}"`, `${sample.dimensionsMm} ready for preview or execution.`);
    },

    autoFitGcode: () => {
      const fitted = autoFitGcodeToBed(get().gcodeText, get().settings, 8);
      get().setGcodeContent(fitted, get().fileName);
      get().notify(
        'success',
        'G-Code Auto-Fitted to Work Area',
        `Scaled & centered inside 0..${get().settings.workAreaX} × 0..${get().settings.workAreaY} mm.`
      );
    },

    jog: async (dx, dy) => {
      const { telemetry, settings, mode } = get();
      if (telemetry.status === 'RUNNING') {
        get().notify('warning', 'Machine Busy', 'Pause or stop the running job before jogging.');
        return;
      }
      if (mode === 'hardware' && !telemetry.portConnected) {
        get().notify('warning', 'Not Connected', 'Connect Arduino Nano (115200 baud) or switch to Demo Mode.');
        return;
      }
      if (telemetry.status === 'STOPPED' || telemetry.status === 'ERROR') {
        await executeControllerCommand('RESET');
        set((s) => ({ telemetry: { ...s.telemetry, status: 'IDLE' } }));
      }
      const nextX = telemetry.x + dx;
      const nextY = telemetry.y + dy;
      if (
        settings.enforceBounds &&
        (nextX < 0 || nextY < 0 || nextX > settings.workAreaX || nextY > settings.workAreaY)
      ) {
        get().notify(
          'warning',
          'Work Area Limit Reached',
          `Stay within 0..${settings.workAreaX} × 0..${settings.workAreaY} mm.`
        );
        return;
      }
      try {
        const resp = await executeControllerCommand(
          `JOG DX${dx.toFixed(2)} DY${dy.toFixed(2)} F${Math.round(settings.drawFeedRate)}`,
          { timeoutMs: 15000 }
        );
        if (resp.toUpperCase().startsWith('ERROR')) {
          get().notify('error', 'Jog Rejected', resp);
        }
      } catch (err: any) {
        get().notify('error', 'Jog Failed', err.message);
      }
    },

    moveTo: async (x, y, feedRate) => {
      const { telemetry, settings, mode } = get();
      if (telemetry.status === 'RUNNING') return;
      if (mode === 'hardware' && !telemetry.portConnected) {
        get().notify('warning', 'Not Connected', 'Connect Arduino Nano or switch to Demo Mode.');
        return;
      }
      if (
        settings.enforceBounds &&
        (x < 0 || y < 0 || x > settings.workAreaX || y > settings.workAreaY)
      ) {
        get().notify('warning', 'Out of Bounds', `Target must be inside 0..${settings.workAreaX} × 0..${settings.workAreaY} mm.`);
        return;
      }
      const f = feedRate ?? settings.travelFeedRate;
      try {
        await executeControllerCommand(`MOVE X${x.toFixed(2)} Y${y.toFixed(2)} F${Math.round(f)}`, {
          timeoutMs: 20000,
        });
      } catch (err: any) {
        get().notify('error', 'Move Failed', err.message);
      }
    },

    setPenDown: async (down) => {
      const { telemetry, mode, settings } = get();
      if (mode === 'hardware' && !telemetry.portConnected) {
        get().notify('warning', 'Not Connected', 'Connect Arduino Nano or switch to Demo Mode.');
        return;
      }
      try {
        if (telemetry.status === 'STOPPED') {
          await executeControllerCommand('RESET');
          set((s) => ({ telemetry: { ...s.telemetry, status: 'IDLE' } }));
        }
        await executeControllerCommand(down ? 'PENDOWN' : 'PENUP');
        const angle = down ? settings.penDownAngle : settings.penUpAngle;
        set((s) => ({
          telemetry: {
            ...s.telemetry,
            penDown: down,
            servoAngle: angle,
          },
        }));
      } catch (err: any) {
        get().notify('error', 'Servo Command Failed', err.message);
      }
    },

    setServoAngle: async (angle) => {
      const { telemetry, mode, settings } = get();
      const clamped = Math.max(0, Math.min(180, Math.round(angle)));
      if (mode === 'hardware' && !telemetry.portConnected) {
        set((s) => ({ telemetry: { ...s.telemetry, servoAngle: clamped } }));
        return;
      }
      try {
        await executeControllerCommand(`PEN ANGLE ${clamped}`);
        const isDown =
          Math.abs(clamped - settings.penDownAngle) < Math.abs(clamped - settings.penUpAngle);
        set((s) => ({
          telemetry: {
            ...s.telemetry,
            servoAngle: clamped,
            penDown: isDown,
          },
        }));
      } catch (err: any) {
        get().notify('error', 'Servo Angle Failed', err.message);
      }
    },

    setOriginHere: async () => {
      const { telemetry, mode } = get();
      if (mode === 'hardware' && !telemetry.portConnected) {
        get().notify('warning', 'Not Connected', 'Connect Arduino Nano or switch to Demo Mode.');
        return;
      }
      try {
        await executeControllerCommand('ORIGIN');
        set((s) => ({
          telemetry: {
            ...s.telemetry,
            x: 0,
            y: 0,
            currentOperation: mode === 'demo' ? 'Simulated Origin (0,0) Set' : 'Machine Origin (0,0) Set',
          },
          trailPoints: [{ x: 0, y: 0, penDown: s.telemetry.penDown, isSimulated: mode === 'demo' }],
        }));
        get().notify('success', 'Origin (0, 0) Set', 'Current position is now X=0.00, Y=0.00.');
      } catch (err: any) {
        get().notify('error', 'Set Origin Failed', err.message);
      }
    },

    homeMachine: async () => {
      const { telemetry, mode, settings } = get();
      if (telemetry.status === 'RUNNING') {
        get().notify('warning', 'Job Running', 'Pause or Stop the active job before Homing.');
        return;
      }
      if (mode === 'hardware' && !telemetry.portConnected) {
        get().notify('warning', 'Not Connected', 'Connect Arduino Nano (115200 baud) or switch to Demo Mode.');
        return;
      }
      set((s) => ({
        telemetry: {
          ...s.telemetry,
          status: 'HOMING',
          penDown: false,
          servoAngle: settings.penUpAngle,
          currentOperation: mode === 'demo' ? 'Simulating Homing to (0, 0)...' : 'Homing Arduino Nano to (0, 0)...',
        },
      }));
      try {
        await executeControllerCommand('RESET');
        await executeControllerCommand('PENUP');
        await executeControllerCommand('HOME', { timeoutMs: 30000 });
        set((s) => ({
          telemetry: {
            ...s.telemetry,
            x: 0,
            y: 0,
            penDown: false,
            servoAngle: settings.penUpAngle,
            status: 'IDLE',
            currentOperation:
              mode === 'demo' ? 'Demo Ready — Homed at (0, 0)' : 'Hardware Ready — Homed at (0, 0)',
          },
        }));
        get().notify('success', 'Homed to (0, 0)', `Pen raised to ${settings.penUpAngle}° (D9) and returned to origin.`);
      } catch (err: any) {
        set((s) => ({
          telemetry: {
            ...s.telemetry,
            status: 'ERROR',
            currentOperation: `Home error: ${err.message}`,
          },
        }));
        get().notify('error', 'Home Failed', err.message);
      }
    },

    startJob: async () => {
      const { program, mode, telemetry, settings } = get();
      if (jobPromiseActive) return;
      if (mode === 'hardware' && !telemetry.portConnected) {
        get().notify('error', 'Hardware Not Connected', 'Connect Arduino Nano (115200 baud) or switch to Demo Mode.');
        return;
      }
      if (!program.isValid || program.steps.length === 0) {
        get().notify('error', 'No Valid G-Code', program.errors[0] || 'Upload or select a G-code program first.');
        return;
      }

      jobAbortFlag = false;
      jobPauseFlag = false;
      pausedWasPenDown = false;
      jobPromiseActive = true;

      const startedAt = Date.now();
      const totalSteps = program.steps.length;

      set((s) => ({
        trailPoints: [{ x: s.telemetry.x, y: s.telemetry.y, penDown: false, isSimulated: mode === 'demo' }],
        telemetry: {
          ...s.telemetry,
          status: 'RUNNING',
          activeStepIndex: 0,
          activeLineNumber: program.steps[0]?.lineNumber ?? 1,
          totalSteps,
          progressPercent: 0,
          elapsedSec: 0,
          estimatedRemainingSec: Math.round(program.estimatedDurationSec),
          currentOperation:
            mode === 'demo'
              ? `Simulating "${program.fileName}" (${totalSteps} steps)`
              : `Executing "${program.fileName}" on Arduino Nano`,
        },
      }));

      try {
        await executeControllerCommand('RESET');
        // Ensure D9 servo angles are synced before starting
        await executeControllerCommand(`SET_UP ${Math.round(settings.penUpAngle)}`);
        await executeControllerCommand(`SET_DOWN ${Math.round(settings.penDownAngle)}`);

        for (let i = 0; i < totalSteps; i++) {
          if (jobAbortFlag) break;

          while (jobPauseFlag) {
            if (jobAbortFlag) break;
            await new Promise((r) => setTimeout(r, 100));
          }
          if (jobAbortFlag) break;

          const step = program.steps[i];
          set((s) => ({
            telemetry: {
              ...s.telemetry,
              activeStepIndex: i,
              activeLineNumber: step.lineNumber,
              feedRate: step.feedRate,
            },
          }));

          for (const cmd of step.nanoCommands) {
            if (jobAbortFlag) break;
            while (jobPauseFlag) {
              if (jobAbortFlag) break;
              await new Promise((r) => setTimeout(r, 100));
            }
            if (jobAbortFlag) break;

            const distTimeout = Math.max(15000, Math.round(step.distanceMm * 400) + 10000);
            const resp = await executeControllerCommand(cmd, { timeoutMs: distTimeout });
            const parsed = parseNanoResponse(resp);
            if (parsed.isError) {
              throw new Error(resp);
            }
          }

          if (jobAbortFlag) break;

          const elapsedSec = (Date.now() - startedAt) / 1000;
          const pct = Math.round(((i + 1) / totalSteps) * 100);
          const estRem = pct > 0 ? Math.max(0, (elapsedSec / pct) * (100 - pct)) : 0;

          set((s) => ({
            telemetry: {
              ...s.telemetry,
              penDown: step.penDown,
              servoAngle: step.servoAngle,
              activeStepIndex: i + 1,
              progressPercent: pct,
              elapsedSec: Math.round(elapsedSec),
              estimatedRemainingSec: Math.round(estRem),
            },
          }));
        }

        if (!jobAbortFlag) {
          set((s) => ({
            telemetry: {
              ...s.telemetry,
              status: 'IDLE',
              penDown: false,
              servoAngle: settings.penUpAngle,
              progressPercent: 100,
              estimatedRemainingSec: 0,
              currentOperation:
                mode === 'demo'
                  ? `Simulation Complete: ${program.fileName}`
                  : `Job Complete on Arduino Nano: ${program.fileName}`,
            },
          }));
          get().notify(
            'success',
            mode === 'demo' ? 'Simulation Complete' : 'CNC Job Complete',
            `"${program.fileName}" finished cleanly.`
          );
        }
      } catch (err: any) {
        jobAbortFlag = true;
        set((s) => ({
          telemetry: {
            ...s.telemetry,
            status: 'ERROR',
            penDown: false,
            servoAngle: settings.penUpAngle,
            currentOperation: `Execution Error: ${err.message}`,
          },
        }));
        get().notify('error', 'Execution Halted', err.message);
      } finally {
        jobPromiseActive = false;
      }
    },

    pauseJob: async () => {
      const { telemetry, mode, settings } = get();
      if (telemetry.status !== 'RUNNING') return;
      jobPauseFlag = true;
      pausedWasPenDown = telemetry.penDown;
      set((s) => ({
        telemetry: {
          ...s.telemetry,
          status: 'PAUSED',
          currentOperation:
            mode === 'demo' ? 'Simulation Paused — Pen Lifted' : 'Job Paused — Raising Pen Safely...',
        },
      }));
      // Lift pen safely while paused
      if (mode === 'demo') {
        simController.state.penDown = false;
        simController.state.servoAngle = settings.penUpAngle;
        set((s) => ({
          telemetry: { ...s.telemetry, penDown: false, servoAngle: settings.penUpAngle },
        }));
        pushLog('sys', `PAUSED (Simulated) — D9 Pen lifted to ${settings.penUpAngle}°`, 'demo');
      } else if (serialClient.isConnected()) {
        try {
          await serialClient.sendCommand('PENUP', true, 4000);
          set((s) => ({
            telemetry: { ...s.telemetry, penDown: false, servoAngle: settings.penUpAngle },
          }));
          pushLog('tx', 'PENUP (Pause safety lift)', 'hardware');
        } catch {
          // ignore if move still finishing; next loop step will hold
        }
      }
    },

    resumeJob: async () => {
      const { telemetry, mode, settings } = get();
      if (telemetry.status !== 'PAUSED') return;
      if (pausedWasPenDown) {
        if (mode === 'demo') {
          simController.state.penDown = true;
          simController.state.servoAngle = settings.penDownAngle;
          set((s) => ({
            telemetry: { ...s.telemetry, penDown: true, servoAngle: settings.penDownAngle },
          }));
        } else if (serialClient.isConnected()) {
          await serialClient.sendCommand('PENDOWN', true, 4000);
          set((s) => ({
            telemetry: { ...s.telemetry, penDown: true, servoAngle: settings.penDownAngle },
          }));
          pushLog('tx', 'PENDOWN (Resume drawing)', 'hardware');
        }
      }
      jobPauseFlag = false;
      set((s) => ({
        telemetry: {
          ...s.telemetry,
          status: 'RUNNING',
          currentOperation:
            mode === 'demo' ? 'Resuming Simulated Execution...' : 'Resuming Arduino Nano Job...',
        },
      }));
    },

    stopJob: async () => {
      const { mode, settings } = get();
      jobAbortFlag = true;
      jobPauseFlag = false;
      pausedWasPenDown = false;

      if (mode === 'demo') {
        simController.abortActiveMotion();
        pushLog('tx', 'STOP', 'demo');
        pushLog('rx', 'OK ESTOP [SIM]', 'demo');
      } else if (serialClient.isConnected()) {
        try {
          await serialClient.sendEmergencyStop('STOP');
          pushLog('tx', 'STOP (Emergency Halt)', 'hardware');
        } catch {
          // ignore
        }
      }

      set((s) => ({
        telemetry: {
          ...s.telemetry,
          status: 'STOPPED',
          penDown: false,
          servoAngle: settings.penUpAngle,
          currentOperation:
            mode === 'demo' ? 'Simulation Stopped (Pen UP 50°)' : 'Hardware Stopped (E-STOP · Pen UP)',
        },
      }));
      get().notify('error', 'Machine Stopped', `Motion halted and servo D9 raised to ${settings.penUpAngle}°.`);
    },

    resetAlarm: async () => {
      const { mode, settings } = get();
      await executeControllerCommand('RESET');
      set((s) => ({
        telemetry: {
          ...s.telemetry,
          status: mode === 'hardware' && !s.telemetry.portConnected ? 'DISCONNECTED' : 'IDLE',
          penDown: false,
          servoAngle: settings.penUpAngle,
          currentOperation: mode === 'demo' ? 'Demo Simulator Ready' : 'Hardware Ready',
        },
      }));
    },

    sendManualSerial: async (command) => {
      const trimmed = command.trim();
      if (!trimmed) return;
      try {
        await executeControllerCommand(trimmed);
      } catch (err: any) {
        pushLog('sys', `Error: ${err.message}`);
        get().notify('error', 'Command Failed', err.message);
      }
    },

    clearSerialLogs: () => set({ serialLogs: [] }),
    clearTrail: () =>
      set((s) => ({
        trailPoints: [
          {
            x: s.telemetry.x,
            y: s.telemetry.y,
            penDown: s.telemetry.penDown,
            isSimulated: s.mode === 'demo',
          },
        ],
      })),
  };
});
