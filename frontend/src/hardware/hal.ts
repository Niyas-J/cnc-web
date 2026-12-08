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

export function translateGcodeLineForController(
  rawLine: string,
  profile: MachineProfile,
  state: { curX: number; curY: number; curFeed: number; absMode: boolean }
): string[] {
  const clean = rawLine.split(';')[0].trim().toUpperCase();
  if (!clean) return [];

  if (profile.controller !== 'arduino_nano_custom') {
    // GRBL & ESP32 FluidNC accept standard G-code directly, translate M3 S<angle> if servo
    return [clean];
  }

  // Translate G-code into Arduino Nano Custom Protocol
  if (clean.startsWith('G20') || clean.startsWith('G21') || clean.startsWith('G90') || clean.startsWith('G91')) {
    if (clean.startsWith('G90')) state.absMode = true;
    if (clean.startsWith('G91')) state.absMode = false;
    return [];
  }
  if (clean.startsWith('G4')) {
    return [];
  }
  if (clean.startsWith('M30') || clean.startsWith('M5')) {
    return ['PEN UP'];
  }
  if (clean.startsWith('M3')) {
    const sm = clean.match(/S(\d+)/);
    if (sm) {
      const sVal = parseInt(sm[1], 10);
      if (Math.abs(sVal - profile.servo_pen_up_angle) <= 10) return ['PEN UP'];
      if (Math.abs(sVal - profile.servo_pen_down_angle) <= 10) return ['PEN DOWN'];
      return [`PEN ANGLE ${sVal}`];
    }
    return ['PEN DOWN'];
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
  if (profile.controller === 'arduino_nano_custom') {
    if (dz > 0) return 'PEN UP';
    if (dz < 0) return 'PEN DOWN';
    return `JOG DX${dx.toFixed(2)} DY${dy.toFixed(2)} F${feed.toFixed(0)}`;
  }
  // GRBL / FluidNC
  if (dz !== 0) {
    return `$J=G91 G21 Z${dz.toFixed(2)} F${Math.min(feed, 400).toFixed(0)}`;
  }
  return `$J=G91 G21 X${dx.toFixed(2)} Y${dy.toFixed(2)} F${feed.toFixed(0)}`;
}

export function buildHomeCommand(profile: MachineProfile): string {
  return profile.controller === 'arduino_nano_custom' ? 'HOME' : '$H';
}

export function buildSetOriginCommand(profile: MachineProfile): string {
  return profile.controller === 'arduino_nano_custom' ? 'ORIGIN' : 'G92 X0 Y0 Z0';
}

export function buildEstopCommand(profile: MachineProfile): string {
  return profile.controller === 'arduino_nano_custom' ? 'STOP' : '!';
}

export function buildResetCommand(profile: MachineProfile): string {
  return profile.controller === 'arduino_nano_custom' ? 'RESET' : '\x18';
}

export const sharedSerialClient = new WebSerialClient();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    void sharedSerialClient.disconnect();
  });
}
