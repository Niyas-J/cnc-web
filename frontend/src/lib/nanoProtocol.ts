import type { MachineSettings } from '../types/cnc';

export interface ParsedNanoResponse {
  ok: boolean;
  isError: boolean;
  x?: number;
  y?: number;
  sx?: number;
  sy?: number;
  z?: number;
  state?: string;
  raw: string;
}

export function parseNanoResponse(line: string): ParsedNanoResponse {
  const trimmed = line.trim();
  const upper = trimmed.toUpperCase();
  const isError = upper.startsWith('ERROR') || upper.startsWith('ERR ');
  const ok = upper.startsWith('OK') || upper.startsWith('READY');

  const out: ParsedNanoResponse = { ok, isError, raw: trimmed };
  const xm = upper.match(/\bX([+-]?[\d.]+)/);
  const ym = upper.match(/\bY([+-]?[\d.]+)/);
  const sxm = upper.match(/\bSX([+-]?\d+)/);
  const sym = upper.match(/\bSY([+-]?\d+)/);
  const zm = upper.match(/\bZ([+-]?[\d.]+)/);
  const sm = upper.match(/\bSTATE\s+([A-Z_]+)/);

  if (xm) out.x = parseFloat(xm[1]);
  if (ym) out.y = parseFloat(ym[1]);
  if (sxm) out.sx = parseInt(sxm[1], 10);
  if (sym) out.sy = parseInt(sym[1], 10);
  if (zm) out.z = parseFloat(zm[1]);
  if (sm) out.state = sm[1];
  return out;
}

export function buildSyncSettingsCommands(settings: MachineSettings): string[] {
  return [
    `SET_UP ${Math.round(settings.penUpAngle)}`,
    `SET_DOWN ${Math.round(settings.penDownAngle)}`,
    `SET_STEPS X${settings.stepsPerMmX} Y${settings.stepsPerMmY}`,
    `SET_SPEED F${Math.round(settings.drawFeedRate)}`,
    `SET_ACCEL A${Math.round(settings.acceleration)}`,
    `SET_DELAY ${Math.round(settings.minStepDelayUs)}`,
    `LIMITS X${settings.workAreaX} Y${settings.workAreaY} EN${settings.enforceBounds ? 1 : 0}`,
    `IDLE_RELEASE ${settings.autoReleaseIdle ? 1 : 0}`,
  ];
}
