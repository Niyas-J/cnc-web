import type { MachineSettings } from '../types/cnc';

export interface SimMachineState {
  x: number;
  y: number;
  servoAngle: number;
  penUpAngle: number;
  penDownAngle: number;
  penDown: boolean;
  stepsPerMmX: number;
  stepsPerMmY: number;
  drawFeedRate: number;
  acceleration: number;
  minStepDelayUs: number;
  maxX: number;
  maxY: number;
  enforceBounds: boolean;
  eStop: boolean;
}

/**
 * Deterministic software simulation of firmware/cnc_pcb_nano/cnc_pcb_nano.ino.
 * Used exclusively in DEMO MODE to animate real-time motion and emit realistic
 * [SIM] responses without touching physical hardware.
 */
export class SimulatedNanoController {
  public state: SimMachineState;
  private aborted = false;

  constructor(settings: MachineSettings) {
    this.state = {
      x: 0,
      y: 0,
      servoAngle: settings.penUpAngle,
      penUpAngle: settings.penUpAngle,
      penDownAngle: settings.penDownAngle,
      penDown: false,
      stepsPerMmX: settings.stepsPerMmX,
      stepsPerMmY: settings.stepsPerMmY,
      drawFeedRate: settings.drawFeedRate,
      acceleration: settings.acceleration,
      minStepDelayUs: settings.minStepDelayUs,
      maxX: settings.workAreaX,
      maxY: settings.workAreaY,
      enforceBounds: settings.enforceBounds,
      eStop: false,
    };
  }

  public syncSettings(settings: MachineSettings): void {
    this.state.penUpAngle = settings.penUpAngle;
    this.state.penDownAngle = settings.penDownAngle;
    this.state.stepsPerMmX = settings.stepsPerMmX;
    this.state.stepsPerMmY = settings.stepsPerMmY;
    this.state.drawFeedRate = settings.drawFeedRate;
    this.state.acceleration = settings.acceleration;
    this.state.minStepDelayUs = settings.minStepDelayUs;
    this.state.maxX = settings.workAreaX;
    this.state.maxY = settings.workAreaY;
    this.state.enforceBounds = settings.enforceBounds;
    if (!this.state.penDown) {
      this.state.servoAngle = settings.penUpAngle;
    } else {
      this.state.servoAngle = settings.penDownAngle;
    }
  }

  public abortActiveMotion(): void {
    this.aborted = true;
    this.state.eStop = true;
    this.state.penDown = false;
    this.state.servoAngle = this.state.penUpAngle;
  }

  private async animateMove(
    targetX: number,
    targetY: number,
    feedMmMin: number,
    speedMultiplier: number,
    onProgress?: (x: number, y: number) => void,
    isPaused?: () => boolean
  ): Promise<boolean> {
    this.aborted = false;
    const startX = this.state.x;
    const startY = this.state.y;
    const dist = Math.hypot(targetX - startX, targetY - startY);
    if (dist < 0.001) {
      this.state.x = targetX;
      this.state.y = targetY;
      onProgress?.(targetX, targetY);
      return true;
    }

    const mmPerSec = Math.max(2, (feedMmMin / 60) * Math.max(0.5, speedMultiplier));
    const totalMs = Math.max(35, (dist / mmPerSec) * 1000);
    const tickMs = 24;
    let elapsed = 0;

    while (elapsed < totalMs) {
      if (this.aborted || this.state.eStop) return false;
      if (isPaused?.()) {
        await new Promise((r) => setTimeout(r, 60));
        continue;
      }
      await new Promise((r) => setTimeout(r, tickMs));
      if (this.aborted || this.state.eStop) return false;
      elapsed += tickMs;
      const t = Math.min(1, elapsed / totalMs);
      this.state.x = startX + (targetX - startX) * t;
      this.state.y = startY + (targetY - startY) * t;
      onProgress?.(this.state.x, this.state.y);
    }

    this.state.x = targetX;
    this.state.y = targetY;
    onProgress?.(targetX, targetY);
    return true;
  }

  public async executeCommand(
    rawCmd: string,
    opts?: {
      speedMultiplier?: number;
      onProgress?: (x: number, y: number) => void;
      isPaused?: () => boolean;
    }
  ): Promise<string> {
    const cmd = rawCmd.trim().toUpperCase();
    const mult = opts?.speedMultiplier ?? 2;

    if (cmd === 'PING') return 'OK PONG CNC_NANO_V2 [SIM]';

    if (cmd === 'STOP') {
      this.abortActiveMotion();
      return 'OK ESTOP [SIM]';
    }

    if (cmd === 'RESET') {
      this.state.eStop = false;
      this.aborted = false;
      this.state.penDown = false;
      this.state.servoAngle = this.state.penUpAngle;
      return 'OK RESET [SIM]';
    }

    if (cmd === 'STATUS') {
      const sx = Math.round(this.state.x * this.state.stepsPerMmX);
      const sy = Math.round(this.state.y * this.state.stepsPerMmY);
      return `OK STATUS X${this.state.x.toFixed(2)} Y${this.state.y.toFixed(2)} SX${sx} SY${sy} Z${this.state.servoAngle} STATE ${this.state.eStop ? 'ESTOP' : 'IDLE'} SW 0 [SIM]`;
    }

    if (cmd === 'PENUP' || cmd === 'PEN UP' || cmd === 'UP') {
      await new Promise((r) => setTimeout(r, Math.max(25, 90 / mult)));
      this.state.penDown = false;
      this.state.servoAngle = this.state.penUpAngle;
      return `OK PENUP Z${this.state.servoAngle} [SIM]`;
    }

    if (cmd === 'PENDOWN' || cmd === 'PEN DOWN' || cmd === 'DOWN') {
      if (this.state.eStop) return 'ERROR ESTOP_ACTIVE [SIM]';
      await new Promise((r) => setTimeout(r, Math.max(25, 90 / mult)));
      this.state.penDown = true;
      this.state.servoAngle = this.state.penDownAngle;
      return `OK PENDOWN Z${this.state.servoAngle} [SIM]`;
    }

    if (cmd.startsWith('PEN ANGLE ')) {
      const ang = parseFloat(cmd.slice(10));
      if (!Number.isFinite(ang) || ang < 0 || ang > 180) {
        return 'ERROR INVALID_ANGLE Expected 0..180 [SIM]';
      }
      const rounded = Math.round(ang);
      this.state.servoAngle = rounded;
      this.state.penDown = Math.abs(rounded - this.state.penDownAngle) < Math.abs(rounded - this.state.penUpAngle);
      return `OK PEN_ANGLE ${rounded} [SIM]`;
    }

    if (cmd.startsWith('SET_UP ')) {
      const ang = Math.round(parseFloat(cmd.slice(7)));
      if (!Number.isFinite(ang) || ang < 0 || ang > 180) return 'ERROR INVALID_ANGLE [SIM]';
      this.state.penUpAngle = ang;
      if (!this.state.penDown) this.state.servoAngle = ang;
      return `OK PEN_UP_SET ${ang} [SIM]`;
    }

    if (cmd.startsWith('SET_DOWN ')) {
      const ang = Math.round(parseFloat(cmd.slice(9)));
      if (!Number.isFinite(ang) || ang < 0 || ang > 180) return 'ERROR INVALID_ANGLE [SIM]';
      this.state.penDownAngle = ang;
      if (this.state.penDown) this.state.servoAngle = ang;
      return `OK PEN_DOWN_SET ${ang} [SIM]`;
    }

    if (cmd === 'ORIGIN') {
      this.state.x = 0;
      this.state.y = 0;
      opts?.onProgress?.(0, 0);
      return 'OK ORIGIN_SET X0.00 Y0.00 [SIM]';
    }

    if (cmd === 'HOME') {
      if (this.state.eStop) {
        this.state.eStop = false;
      }
      this.state.penDown = false;
      this.state.servoAngle = this.state.penUpAngle;
      const ok = await this.animateMove(
        0,
        0,
        Math.max(600, this.state.drawFeedRate),
        mult,
        opts?.onProgress,
        opts?.isPaused
      );
      if (!ok) return 'ERROR ABORTED [SIM]';
      return 'OK HOMED_SOFT_ORIGIN X0.00 Y0.00 [SIM]';
    }

    if (cmd.startsWith('JOG')) {
      if (this.state.eStop) return 'ERROR ESTOP_ACTIVE Send RESET [SIM]';
      const dxMatch = cmd.match(/DX([+-]?[\d.]+)/);
      const dyMatch = cmd.match(/DY([+-]?[\d.]+)/);
      const fMatch = cmd.match(/F([+-]?[\d.]+)/);
      const dx = dxMatch ? parseFloat(dxMatch[1]) : 0;
      const dy = dyMatch ? parseFloat(dyMatch[1]) : 0;
      const feed = fMatch ? parseFloat(fMatch[1]) : this.state.drawFeedRate;
      const tx = this.state.x + dx;
      const ty = this.state.y + dy;
      if (this.state.enforceBounds && (tx < 0 || ty < 0 || tx > this.state.maxX || ty > this.state.maxY)) {
        return `ERROR OUT_OF_BOUNDS (${tx.toFixed(2)},${ty.toFixed(2)}) [SIM]`;
      }
      const ok = await this.animateMove(tx, ty, feed, mult, opts?.onProgress, opts?.isPaused);
      if (!ok) return 'ERROR ABORTED [SIM]';
      const sx = Math.round(this.state.x * this.state.stepsPerMmX);
      const sy = Math.round(this.state.y * this.state.stepsPerMmY);
      return `OK JOGGED X${this.state.x.toFixed(2)} Y${this.state.y.toFixed(2)} SX${sx} SY${sy} Z${this.state.servoAngle} [SIM]`;
    }

    if (cmd.startsWith('MOVE')) {
      if (this.state.eStop) return 'ERROR ESTOP_ACTIVE Send RESET [SIM]';
      const xMatch = cmd.match(/X([+-]?[\d.]+)/);
      const yMatch = cmd.match(/Y([+-]?[\d.]+)/);
      const fMatch = cmd.match(/F([+-]?[\d.]+)/);
      const tx = xMatch ? parseFloat(xMatch[1]) : this.state.x;
      const ty = yMatch ? parseFloat(yMatch[1]) : this.state.y;
      const feed = fMatch ? parseFloat(fMatch[1]) : this.state.drawFeedRate;
      if (this.state.enforceBounds && (tx < 0 || ty < 0 || tx > this.state.maxX || ty > this.state.maxY)) {
        return `ERROR OUT_OF_BOUNDS (${tx.toFixed(2)},${ty.toFixed(2)}) [SIM]`;
      }
      const ok = await this.animateMove(tx, ty, feed, mult, opts?.onProgress, opts?.isPaused);
      if (!ok) return 'ERROR ABORTED [SIM]';
      const sx = Math.round(this.state.x * this.state.stepsPerMmX);
      const sy = Math.round(this.state.y * this.state.stepsPerMmY);
      return `OK MOVED X${this.state.x.toFixed(2)} Y${this.state.y.toFixed(2)} SX${sx} SY${sy} Z${this.state.servoAngle} [SIM]`;
    }

    if (cmd.startsWith('SET_STEPS')) return `OK STEPS_SET X${this.state.stepsPerMmX.toFixed(2)} Y${this.state.stepsPerMmY.toFixed(2)} [SIM]`;
    if (cmd.startsWith('SET_SPEED')) return `OK SPEED_SET F${this.state.drawFeedRate.toFixed(1)} [SIM]`;
    if (cmd.startsWith('SET_ACCEL')) return `OK ACCEL_SET A${this.state.acceleration.toFixed(1)} [SIM]`;
    if (cmd.startsWith('SET_DELAY')) return `OK DELAY_SET ${this.state.minStepDelayUs} [SIM]`;
    if (cmd.startsWith('LIMITS')) return `OK LIMITS_SET X${this.state.maxX.toFixed(1)} Y${this.state.maxY.toFixed(1)} [SIM]`;
    if (cmd.startsWith('IDLE_RELEASE')) return 'OK RELEASE_SET 1 [SIM]';

    return `ERROR UNKNOWN_CMD ${cmd} [SIM]`;
  }
}
