export type ControlMode = 'demo' | 'hardware';

export type MachineStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'IDLE'
  | 'RUNNING'
  | 'PAUSED'
  | 'HOMING'
  | 'STOPPED'
  | 'ERROR';

export interface MachineSettings {
  baudRate: number;
  workAreaX: number;
  workAreaY: number;
  stepsPerMmX: number;
  stepsPerMmY: number;
  drawFeedRate: number;
  travelFeedRate: number;
  acceleration: number;
  minStepDelayUs: number;
  servoPin: 'D9';
  penUpAngle: number;
  penDownAngle: number;
  autoReleaseIdle: boolean;
  enforceBounds: boolean;
  demoSpeedMultiplier: number;
  jogStepMm: number;
}

export const DEFAULT_MACHINE_SETTINGS: MachineSettings = {
  baudRate: 115200,
  workAreaX: 150,
  workAreaY: 150,
  stepsPerMmX: 130,
  stepsPerMmY: 130,
  drawFeedRate: 400,
  travelFeedRate: 900,
  acceleration: 40,
  minStepDelayUs: 1400,
  servoPin: 'D9',
  penUpAngle: 50,
  penDownAngle: 30,
  autoReleaseIdle: true,
  enforceBounds: true,
  demoSpeedMultiplier: 2,
  jogStepMm: 5,
};

export interface Point2D {
  x: number;
  y: number;
}

export type GcodeMoveKind = 'rapid' | 'draw' | 'pen' | 'home' | 'origin' | 'meta';

export interface GcodeSegment {
  index: number;
  lineNumber: number;
  rawLine: string;
  kind: GcodeMoveKind;
  from: Point2D;
  to: Point2D;
  penDown: boolean;
  servoAngle: number;
  feedRate: number;
  lengthMm: number;
}

export interface GcodeExecutableStep {
  lineNumber: number;
  rawLine: string;
  kind: GcodeMoveKind;
  targetX: number;
  targetY: number;
  penDown: boolean;
  servoAngle: number;
  feedRate: number;
  distanceMm: number;
  nanoCommands: string[];
  segmentIndex: number | null;
}

export interface ParsedGcodeProgram {
  fileName: string;
  rawText: string;
  totalLines: number;
  segments: GcodeSegment[];
  steps: GcodeExecutableStep[];
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  drawDistanceMm: number;
  travelDistanceMm: number;
  estimatedDurationSec: number;
  warnings: string[];
  errors: string[];
  isValid: boolean;
}

export interface SerialLogEntry {
  id: string;
  ts: string;
  dir: 'tx' | 'rx' | 'sys';
  mode: ControlMode;
  text: string;
}

export interface MachineTelemetry {
  x: number;
  y: number;
  servoAngle: number;
  penDown: boolean;
  status: MachineStatus;
  feedRate: number;
  activeStepIndex: number;
  activeLineNumber: number;
  totalSteps: number;
  progressPercent: number;
  elapsedSec: number;
  estimatedRemainingSec: number;
  currentOperation: string;
  portConnected: boolean;
  portLabel: string;
  firmwareVersion: string;
  isSimulated: boolean;
}
