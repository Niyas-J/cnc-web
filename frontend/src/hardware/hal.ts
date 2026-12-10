import type { MachineProfile } from '../types/pcb';
import { WebSerialClient } from './webSerial';

/**
 * Hardware Abstraction Layer (HAL) translating unified CNC actions and G-code lines
 * into controller-specific protocols:
 *   1. arduino_nano_custom -> Custom serial protocol (MOVE, JOG, PEN UP/DOWN, ORIGIN, STOP, HOME)
 *   2. grbl                -> Standard GRBL 1.1 commands ($H, $J=G91..., !, ~, \x18)
 *   3. esp32_fluidnc       -> FluidNC / GRBL_ESP32 compatible commands
 */
export interface HardwareCheckResult {
  compatible: boolean;
  warnings: string[];
  errors: string[];
}

export function validateHardwareCombination(profile: MachineProfile): HardwareCheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const driver = profile.driver_type.toUpperCase();
  const motor = profile.motor_type.toUpperCase();

  if (driver.includes('ULN2003') && motor.includes('NEMA 17')) {
    errors.push(
      'CRITICAL HARDWARE MISMATCH: ULN2003 Darlington arrays cannot drive NEMA 17 bipolar stepper motors. ' +
        'Use 28BYJ-48 unipolar steppers with ULN2003, or switch drivers to A4988/TMC2209 for NEMA 17.'
    );
  }

  if (profile.controller === 'arduino_nano_custom') {
    warnings.push(
      'Arduino Nano custom firmware uses custom serial protocol (not GRBL). Standard GRBL G-code will be translated by HAL.'
    );
  }

  return {
    compatible: errors.length === 0,
    warnings,
    errors,
  };
}

export interface ParsedControllerResponse {
  ok: boolean;
  isError: boolean;
  x?: number;
  y?: number;
  sx?: number;
  sy?: number;
  z?: number;
  state?: string;
  limitSwitchesEnabled?: boolean;
  raw: string;
}

export function parseControllerResponse(line: string): ParsedControllerResponse {
  const trimmed = line.trim();
  const upper = trimmed.toUpperCase();
  const isError = upper.startsWith('ERROR') || upper.startsWith('ERR ');
  const ok = upper.startsWith('OK');

  const out: ParsedControllerResponse = { ok, isError, raw: trimmed };
  const xm = upper.match(/\bX([+-]?[\d.]+)/);
  const ym = upper.match(/\bY([+-]?[\d.]+)/);
  const sxm = upper.match(/\bSX([+-]?\d+)/);
  const sym = upper.match(/\bSY([+-]?\d+)/);
  const zm = upper.match(/\bZ([+-]?[\d.]+)/);
  const sm = upper.match(/\bSTATE\s+([A-Z_]+)/);
  const swm = upper.match(/\bSW\s+([01])/);

  if (xm) out.x = parseFloat(xm[1]);
  if (ym) out.y = parseFloat(ym[1]);
  if (sxm) out.sx = parseInt(sxm[1], 10);
  if (sym) out.sy = parseInt(sym[1], 10);
  if (zm) out.z = parseFloat(zm[1]);
  if (sm) out.state = sm[1];
  if (swm) out.limitSwitchesEnabled = swm[1] === '1';
  return out;
}

export interface TeachingStatus {
  curX?: number;
  curY?: number;
  startX?: number;
  startY?: number;
  endX?: number;
  endY?: number;
}

export function parseTeachingStatusLines(lines: string[]): TeachingStatus {
  const out: TeachingStatus = {};
  let section: 'cur' | 'start' | 'end' | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    const upper = line.toUpperCase();
    if (upper.includes('CURRENT POSITION')) section = 'cur';
    else if (upper.includes('SAVED START')) section = 'start';
    else if (upper.includes('SAVED END')) section = 'end';
    else {
      const xm = upper.match(/^X\s*=\s*([+-]?\d+)/);
      const ym = upper.match(/^Y\s*=\s*([+-]?\d+)/);
      if (xm && section) {
        const v = parseInt(xm[1], 10);
        if (section === 'cur') out.curX = v;
        if (section === 'start') out.startX = v;
        if (section === 'end') out.endX = v;
      }
      if (ym && section) {
        const v = parseInt(ym[1], 10);
        if (section === 'cur') out.curY = v;
        if (section === 'start') out.startY = v;
        if (section === 'end') out.endY = v;
      }
    }
  }
  return out;
}

export function buildTeachingAxisCommands(dxSteps: number, dySteps: number, interpolateDiag = true): string[] {
  const rx = Math.round(dxSteps);
  const ry = Math.round(dySteps);
  if (rx === 0 && ry === 0) return [];
  if (!interpolateDiag || rx === 0 || ry === 0) {
    const cmds: string[] = [];
    if (rx !== 0) cmds.push(`X${rx >= 0 ? `+${rx}` : rx}`);
    if (ry !== 0) cmds.push(`Y${ry >= 0 ? `+${ry}` : ry}`);
    return cmds;
  }

  // Split diagonal motion into small alternating X/Y segments (~40 steps) for smooth angled PCB traces
  const maxAbs = Math.max(Math.abs(rx), Math.abs(ry));
  const chunks = Math.max(1, Math.min(24, Math.ceil(maxAbs / 40)));
  const cmds: string[] = [];
  let accX = 0;
  let accY = 0;
  for (let i = 1; i <= chunks; i++) {
    const tx = Math.round((rx * i) / chunks);
    const ty = Math.round((ry * i) / chunks);
    const sx = tx - accX;
    const sy = ty - accY;
    accX = tx;
    accY = ty;
    if (sx !== 0) cmds.push(`X${sx >= 0 ? `+${sx}` : sx}`);
    if (sy !== 0) cmds.push(`Y${sy >= 0 ? `+${sy}` : sy}`);
  }
  return cmds;
}

export function translateGcodeLineForController(
  rawLine: string,
  profile: MachineProfile,
  state: { curX: number; curY: number; curFeed: number; absMode: boolean }
): string[] {
  const clean = rawLine.split(';')[0].trim().toUpperCase();
  if (!clean) return [];

  if (profile.controller !== 'arduino_nano_custom' && profile.controller !== 'arduino_nano_teaching') {
    // GRBL & ESP32 FluidNC accept standard G-code directly
    return [clean];
  }

  // Translate G-code into Arduino Nano Custom / Teaching Protocol
  if (clean.startsWith('G20') || clean.startsWith('G21') || clean.startsWith('G90') || clean.startsWith('G91')) {
    if (clean.startsWith('G90')) state.absMode = true;
    if (clean.startsWith('G91')) state.absMode = false;
    return [];
  }
  if (clean.startsWith('G4')) {
    return [];
  }
  if (clean.startsWith('M30') || clean.startsWith('M5')) {
    return [profile.controller === 'arduino_nano_teaching' ? 'UP' : 'PENUP'];
  }
  if (clean.startsWith('M3')) {
    const sm = clean.match(/S(\d+)/);
    if (sm) {
      const sVal = parseInt(sm[1], 10);
      const isCloserToUp =
        Math.abs(sVal - profile.servo_pen_up_angle) <= Math.abs(sVal - profile.servo_pen_down_angle);
      if (isCloserToUp) {
        return [profile.controller === 'arduino_nano_teaching' ? 'UP' : 'PENUP'];
      }
      if (profile.controller === 'arduino_nano_teaching') {
        return ['DOWN'];
      }
      if (Math.abs(sVal - profile.servo_pen_down_angle) <= 2) {
        return ['PENDOWN'];
      }
      return [`PEN ANGLE ${sVal}`];
    }
    return [profile.controller === 'arduino_nano_teaching' ? 'DOWN' : 'PENDOWN'];
  }

  const xm = clean.match(/X([+-]?[\d.]+)/);
  const ym = clean.match(/Y([+-]?[\d.]+)/);
  const fm = clean.match(/F([+-]?[\d.]+)/);
  if (fm) state.curFeed = parseFloat(fm[1]);

  if (xm || ym) {
    const nx = xm ? (state.absMode ? parseFloat(xm[1]) : state.curX + parseFloat(xm[1])) : state.curX;
    const ny = ym ? (state.absMode ? parseFloat(ym[1]) : state.curY + parseFloat(ym[1])) : state.curY;
    state.curX = nx;
    state.curY = ny;
    const feed = clean.startsWith('G0') ? profile.max_travel_rate : state.curFeed;
    return [`MOVE X${nx.toFixed(3)} Y${ny.toFixed(3)} F${feed.toFixed(0)}`];
  }

  return [];
}

export function buildJogCommand(
  dx: number,
  dy: number,
  dz: number,
  feed: number,
  profile: MachineProfile
): string {
  if (profile.controller === 'arduino_nano_teaching') {
    if (dz > 0) return 'UP';
    if (dz < 0) return 'DOWN';
    // Teaching sketch step commands are handled via buildTeachingAxisCommands in MachineControlSection
    return 'STATUS';
  }
  if (profile.controller === 'arduino_nano_custom') {
    if (dz > 0) return 'PENUP';
    if (dz < 0) return 'PENDOWN';
    return `JOG DX${dx.toFixed(2)} DY${dy.toFixed(2)} F${feed.toFixed(0)}`;
  }
  // GRBL / FluidNC
  if (dz !== 0) {
    return `$J=G91 G21 Z${dz.toFixed(2)} F${Math.min(feed, 400).toFixed(0)}`;
  }
  return `$J=G91 G21 X${dx.toFixed(2)} Y${dy.toFixed(2)} F${feed.toFixed(0)}`;
}

export function buildHomeCommand(profile: MachineProfile): string {
  if (profile.controller === 'arduino_nano_teaching') return 'GSTART';
  return profile.controller === 'arduino_nano_custom' ? 'HOME' : '$H';
}

export function buildSetOriginCommand(profile: MachineProfile): string {
  if (profile.controller === 'arduino_nano_teaching') return 'START';
  return profile.controller === 'arduino_nano_custom' ? 'ORIGIN' : 'G92 X0 Y0 Z0';
}

export function buildEstopCommand(profile: MachineProfile): string {
  return profile.controller === 'arduino_nano_custom' || profile.controller === 'arduino_nano_teaching'
    ? 'STOP'
    : '!';
}

export function buildResetCommand(profile: MachineProfile): string {
  return profile.controller === 'arduino_nano_custom' || profile.controller === 'arduino_nano_teaching'
    ? 'RESET'
    : '\x18';
}

export const sharedSerialClient = new WebSerialClient();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    void sharedSerialClient.disconnect();
  });
}
