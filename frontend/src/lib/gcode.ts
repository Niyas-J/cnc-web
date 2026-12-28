import type {
  GcodeExecutableStep,
  GcodeSegment,
  MachineSettings,
  ParsedGcodeProgram,
} from '../types/cnc';

export interface SampleGcode {
  id: string;
  name: string;
  subtitle: string;
  dimensionsMm: string;
  gcode: string;
}

export const SAMPLE_GCODE_LIBRARY: SampleGcode[] = [
  {
    id: 'calibration-square',
    name: 'Calibration Square & Crosshair',
    subtitle: '40 × 40 mm square with diagonals & center mark',
    dimensionsMm: '40 × 40 mm',
    gcode: `; Calibration Square & Crosshair (40x40mm)
; Servo Pin: D9 | PEN UP: 50 deg | PEN DOWN: 30 deg
G21 ; Millimeters
G90 ; Absolute positioning
M3 S50 ; Pen UP (50 deg)
G0 X15 Y15 F900
M3 S30 ; Pen DOWN (30 deg)
G1 X55 Y15 F400
G1 X55 Y55 F400
G1 X15 Y55 F400
G1 X15 Y15 F400
G1 X55 Y55 F400
M3 S50 ; Pen UP (50 deg)
G0 X15 Y55 F900
M3 S30 ; Pen DOWN (30 deg)
G1 X55 Y15 F400
M3 S50 ; Pen UP (50 deg)
G0 X35 Y25 F900
M3 S30 ; Pen DOWN (30 deg)
G2 X35 Y25 I0 J10 F350 ; 10mm radius center circle
M3 S50 ; Pen UP (50 deg)
G0 X0 Y0 F900
M30`,
  },
  {
    id: 'geometric-star',
    name: '8-Point Geometric Star',
    subtitle: 'Precision multi-angle vector star inside 80 × 80 mm',
    dimensionsMm: '70 × 70 mm',
    gcode: (() => {
      const lines = [
        '; 8-Point Geometric Star',
        '; Servo Pin: D9 | PEN UP: 50 deg | PEN DOWN: 30 deg',
        'G21',
        'G90',
        'M3 S50',
      ];
      const cx = 65;
      const cy = 65;
      const rOuter = 35;
      const rInner = 14;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 16; i++) {
        const ang = (i * Math.PI) / 8 - Math.PI / 2;
        const r = i % 2 === 0 ? rOuter : rInner;
        pts.push([cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);
      }
      lines.push(`G0 X${pts[0][0].toFixed(2)} Y${pts[0][1].toFixed(2)} F900`);
      lines.push('M3 S30');
      for (let i = 1; i < pts.length; i++) {
        lines.push(`G1 X${pts[i][0].toFixed(2)} Y${pts[i][1].toFixed(2)} F420`);
      }
      lines.push('M3 S50');
      // Inner octagon
      for (let i = 0; i <= 8; i++) {
        const ang = (i * Math.PI) / 4;
        const x = cx + 10 * Math.cos(ang);
        const y = cy + 10 * Math.sin(ang);
        if (i === 0) {
          lines.push(`G0 X${x.toFixed(2)} Y${y.toFixed(2)} F900`);
          lines.push('M3 S30');
        } else {
          lines.push(`G1 X${x.toFixed(2)} Y${y.toFixed(2)} F380`);
        }
      }
      lines.push('M3 S50');
      lines.push('G0 X0 Y0 F900');
      lines.push('M30');
      return lines.join('\n');
    })(),
  },
  {
    id: 'pcb-trace-demo',
    name: 'Mini PCB Trace & Pads',
    subtitle: 'IC footprint, diagonal traces & octagonal pads',
    dimensionsMm: '60 × 45 mm',
    gcode: `; Mini PCB Trace & Pads Demo
; Servo Pin: D9 | PEN UP: 50 deg | PEN DOWN: 30 deg
G21
G90
M3 S50
; Board outline
G0 X20 Y20 F900
M3 S30
G1 X80 Y20 F400
G1 X80 Y65 F400
G1 X20 Y65 F400
G1 X20 Y20 F400
M3 S50
; Trace 1
G0 X30 Y32 F900
M3 S30
G1 X45 Y32 F360
G1 X55 Y42 F360
G1 X70 Y42 F360
M3 S50
; Trace 2
G0 X30 Y42 F900
M3 S30
G1 X42 Y42 F360
G1 X50 Y50 F360
G1 X70 Y50 F360
M3 S50
; Trace 3
G0 X30 Y52 F900
M3 S30
G1 X40 Y52 F360
G1 X48 Y58 F360
G1 X70 Y58 F360
M3 S50
; Pads (4x circles)
G0 X30 Y30 F900
M3 S30
G2 X30 Y30 I0 J2 F320
M3 S50
G0 X70 Y40 F900
M3 S30
G2 X70 Y40 I0 J2 F320
M3 S50
G0 X70 Y48 F900
M3 S30
G2 X70 Y48 I0 J2 F320
M3 S50
G0 X70 Y56 F900
M3 S30
G2 X70 Y56 I0 J2 F320
M3 S50
G0 X0 Y0 F900
M30`,
  },
  {
    id: 'spiro-petal',
    name: 'Precision Flower Mandala',
    subtitle: '6-petal parametric arc & circle showcase',
    dimensionsMm: '80 × 80 mm',
    gcode: (() => {
      const lines = [
        '; Precision Flower Mandala',
        '; Servo Pin: D9 | PEN UP: 50 deg | PEN DOWN: 30 deg',
        'G21',
        'G90',
        'M3 S50',
      ];
      const cx = 75;
      const cy = 75;
      for (let p = 0; p < 6; p++) {
        const base = (p * Math.PI) / 3;
        const px = cx + 20 * Math.cos(base);
        const py = cy + 20 * Math.sin(base);
        lines.push(`G0 X${(px + 14).toFixed(2)} Y${py.toFixed(2)} F900`);
        lines.push('M3 S30');
        lines.push(`G2 X${(px + 14).toFixed(2)} Y${py.toFixed(2)} I-14 J0 F420`);
        lines.push('M3 S50');
      }
      lines.push(`G0 X${(cx + 38).toFixed(2)} Y${cy.toFixed(2)} F900`);
      lines.push('M3 S30');
      lines.push(`G2 X${(cx + 38).toFixed(2)} Y${cy.toFixed(2)} I-38 J0 F450`);
      lines.push('M3 S50');
      lines.push('G0 X0 Y0 F900');
      lines.push('M30');
      return lines.join('\n');
    })(),
  },
];

function stripComment(line: string): string {
  const semiIdx = line.indexOf(';');
  const withoutSemi = semiIdx >= 0 ? line.slice(0, semiIdx) : line;
  return withoutSemi.replace(/\([^)]*\)/g, '').trim().toUpperCase();
}

function extractNum(cmd: string, letter: string): number | null {
  const match = cmd.match(new RegExp(`${letter}([+-]?\\d*\\.?\\d+)`));
  if (!match) return null;
  const val = parseFloat(match[1]);
  return Number.isFinite(val) ? val : null;
}

function interpolateArcPoints(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  iOffset: number,
  jOffset: number,
  clockwise: boolean
): Array<{ x: number; y: number }> {
  const cx = x0 + iOffset;
  const cy = y0 + jOffset;
  const radius = Math.hypot(x0 - cx, y0 - cy);
  if (radius < 0.01) return [{ x: x1, y: y1 }];

  const startAngle = Math.atan2(y0 - cy, x0 - cx);
  let endAngle = Math.atan2(y1 - cy, x1 - cx);

  const isFullCircle = Math.hypot(x1 - x0, y1 - y0) < 0.01;
  let sweep = endAngle - startAngle;
  if (clockwise) {
    if (sweep >= 0 || isFullCircle) sweep -= Math.PI * 2;
  } else {
    if (sweep <= 0 || isFullCircle) sweep += Math.PI * 2;
  }

  const arcLen = Math.abs(sweep) * radius;
  const segCount = Math.max(8, Math.min(72, Math.ceil(arcLen / 1.5)));
  const pts: Array<{ x: number; y: number }> = [];
  for (let s = 1; s <= segCount; s++) {
    const a = startAngle + (sweep * s) / segCount;
    pts.push({
      x: cx + radius * Math.cos(a),
      y: cy + radius * Math.sin(a),
    });
  }
  if (!isFullCircle && pts.length > 0) {
    pts[pts.length - 1] = { x: x1, y: y1 };
  }
  return pts;
}

export function parseGcodeProgram(
  rawText: string,
  settings: MachineSettings,
  fileName = 'untitled.gcode'
): ParsedGcodeProgram {
  const lines = rawText.split(/\r?\n/);
  const segments: GcodeSegment[] = [];
  const steps: GcodeExecutableStep[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  let curX = 0;
  let curY = 0;
  let absMode = true;
  let unitScale = 1.0; // G21=mm (1.0), G20=inch (25.4)
  let penDown = false;
  let servoAngle = settings.penUpAngle;
  let currentFeed = settings.drawFeedRate;
  let activeMotionMode: 'G0' | 'G1' | 'G2' | 'G3' = 'G0';

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let drawDistanceMm = 0;
  let travelDistanceMm = 0;
  let estimatedDurationSec = 0;
  let outOfBoundsCount = 0;

  const updateBounds = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (
      settings.enforceBounds &&
      (x < -0.01 || y < -0.01 || x > settings.workAreaX + 0.01 || y > settings.workAreaY + 0.01)
    ) {
      outOfBoundsCount++;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const rawLine = lines[i];
    const clean = stripComment(rawLine);
    if (!clean) continue;

    if (clean.includes('G20')) {
      unitScale = 25.4;
      continue;
    }
    if (clean.includes('G21')) {
      unitScale = 1.0;
      continue;
    }
    if (clean.includes('G90')) {
      absMode = true;
      continue;
    }
    if (clean.includes('G91')) {
      absMode = false;
      continue;
    }

    if (clean.startsWith('G28')) {
      penDown = false;
      servoAngle = settings.penUpAngle;
      const dist = Math.hypot(curX, curY);
      const segIdx = segments.length;
      if (dist > 0.001) {
        segments.push({
          index: segIdx,
          lineNumber,
          rawLine: clean,
          kind: 'rapid',
          from: { x: curX, y: curY },
          to: { x: 0, y: 0 },
          penDown: false,
          servoAngle,
          feedRate: settings.travelFeedRate,
          lengthMm: dist,
        });
        travelDistanceMm += dist;
        estimatedDurationSec += (dist / settings.travelFeedRate) * 60;
      }
      steps.push({
        lineNumber,
        rawLine: clean,
        kind: 'home',
        targetX: 0,
        targetY: 0,
        penDown: false,
        servoAngle,
        feedRate: settings.travelFeedRate,
        distanceMm: dist,
        nanoCommands: ['PENUP', 'HOME'],
        segmentIndex: dist > 0.001 ? segIdx : null,
      });
      curX = 0;
      curY = 0;
      continue;
    }

    if (clean.startsWith('G92')) {
      const nx = extractNum(clean, 'X');
      const ny = extractNum(clean, 'Y');
      if (nx === 0 && ny === 0) {
        steps.push({
          lineNumber,
          rawLine: clean,
          kind: 'origin',
          targetX: 0,
          targetY: 0,
          penDown,
          servoAngle,
          feedRate: currentFeed,
          distanceMm: 0,
          nanoCommands: ['ORIGIN'],
          segmentIndex: null,
        });
        curX = 0;
        curY = 0;
      }
      continue;
    }

    // Explicit pen commands or M3/M5 servo commands
    if (
      clean === 'PENUP' ||
      clean === 'PEN UP' ||
      clean === 'UP' ||
      clean.startsWith('M5') ||
      clean.startsWith('M05') ||
      clean.startsWith('M30') ||
      clean.startsWith('M2')
    ) {
      penDown = false;
      servoAngle = settings.penUpAngle;
      steps.push({
        lineNumber,
        rawLine: clean,
        kind: 'pen',
        targetX: curX,
        targetY: curY,
        penDown: false,
        servoAngle,
        feedRate: currentFeed,
        distanceMm: 0,
        nanoCommands: ['PENUP'],
        segmentIndex: null,
      });
      continue;
    }

    if (clean === 'PENDOWN' || clean === 'PEN DOWN' || clean === 'DOWN') {
      penDown = true;
      servoAngle = settings.penDownAngle;
      steps.push({
        lineNumber,
        rawLine: clean,
        kind: 'pen',
        targetX: curX,
        targetY: curY,
        penDown: true,
        servoAngle,
        feedRate: currentFeed,
        distanceMm: 0,
        nanoCommands: ['PENDOWN'],
        segmentIndex: null,
      });
      continue;
    }

    if (clean.startsWith('M3') || clean.startsWith('M03') || clean.startsWith('PEN ANGLE')) {
      const sVal = clean.startsWith('PEN ANGLE')
        ? extractNum(clean, 'ANGLE ')
        : extractNum(clean, 'S');
      if (sVal !== null) {
        const distToUp = Math.abs(sVal - settings.penUpAngle);
        const distToDown = Math.abs(sVal - settings.penDownAngle);
        penDown = distToDown < distToUp;
        servoAngle = penDown ? settings.penDownAngle : settings.penUpAngle;
        const nanoCmd =
          distToDown <= 2
            ? 'PENDOWN'
            : distToUp <= 2
            ? 'PENUP'
            : `PEN ANGLE ${Math.max(0, Math.min(180, Math.round(sVal)))}`;
        steps.push({
          lineNumber,
          rawLine: clean,
          kind: 'pen',
          targetX: curX,
          targetY: curY,
          penDown,
          servoAngle: Math.max(0, Math.min(180, Math.round(sVal))),
          feedRate: currentFeed,
          distanceMm: 0,
          nanoCommands: [nanoCmd],
          segmentIndex: null,
        });
      } else {
        penDown = true;
        servoAngle = settings.penDownAngle;
        steps.push({
          lineNumber,
          rawLine: clean,
          kind: 'pen',
          targetX: curX,
          targetY: curY,
          penDown: true,
          servoAngle,
          feedRate: currentFeed,
          distanceMm: 0,
          nanoCommands: ['PENDOWN'],
          segmentIndex: null,
        });
      }
      continue;
    }

    // Track modal motion code
    if (/^G0+(?!\d)/.test(clean) || /\bG00\b/.test(clean) || /\bG0\b/.test(clean)) {
      activeMotionMode = 'G0';
    } else if (/\bG0?1\b/.test(clean)) {
      activeMotionMode = 'G1';
    } else if (/\bG0?2\b/.test(clean)) {
      activeMotionMode = 'G2';
    } else if (/\bG0?3\b/.test(clean)) {
      activeMotionMode = 'G3';
    }

    const fVal = extractNum(clean, 'F');
    if (fVal !== null && fVal > 0) {
      currentFeed = Math.min(5000, fVal * unitScale);
    }

    // Support Z-only pen lifts in generic 3-axis G-code (Z <= 0 -> Pen DOWN, Z > 0 -> Pen UP)
    const zVal = extractNum(clean, 'Z');
    const xRaw = extractNum(clean, 'X');
    const yRaw = extractNum(clean, 'Y');

    if (zVal !== null && xRaw === null && yRaw === null) {
      const nextDown = zVal <= 0;
      if (nextDown !== penDown) {
        penDown = nextDown;
        servoAngle = penDown ? settings.penDownAngle : settings.penUpAngle;
        steps.push({
          lineNumber,
          rawLine: clean,
          kind: 'pen',
          targetX: curX,
          targetY: curY,
          penDown,
          servoAngle,
          feedRate: currentFeed,
          distanceMm: 0,
          nanoCommands: [penDown ? 'PENDOWN' : 'PENUP'],
          segmentIndex: null,
        });
      }
      continue;
    }

    if (xRaw !== null || yRaw !== null) {
      // If Z was included on the same line, honor pen lift first
      if (zVal !== null) {
        const nextDown = zVal <= 0;
        if (nextDown !== penDown) {
          penDown = nextDown;
          servoAngle = penDown ? settings.penDownAngle : settings.penUpAngle;
          steps.push({
            lineNumber,
            rawLine: `${clean} [Z->PEN]`,
            kind: 'pen',
            targetX: curX,
            targetY: curY,
            penDown,
            servoAngle,
            feedRate: currentFeed,
            distanceMm: 0,
            nanoCommands: [penDown ? 'PENDOWN' : 'PENUP'],
            segmentIndex: null,
          });
        }
      }

      const targetX =
        xRaw !== null ? (absMode ? xRaw * unitScale : curX + xRaw * unitScale) : curX;
      const targetY =
        yRaw !== null ? (absMode ? yRaw * unitScale : curY + yRaw * unitScale) : curY;

      const isRapid = activeMotionMode === 'G0';
      const moveFeed = isRapid ? settings.travelFeedRate : currentFeed;

      if (activeMotionMode === 'G2' || activeMotionMode === 'G3') {
        const iVal = (extractNum(clean, 'I') ?? 0) * unitScale;
        const jVal = (extractNum(clean, 'J') ?? 0) * unitScale;
        const arcPts = interpolateArcPoints(
          curX,
          curY,
          targetX,
          targetY,
          iVal,
          jVal,
          activeMotionMode === 'G2'
        );
        for (const pt of arcPts) {
          const dist = Math.hypot(pt.x - curX, pt.y - curY);
          updateBounds(curX, curY);
          updateBounds(pt.x, pt.y);
          const segIdx = segments.length;
          const kind = penDown ? 'draw' : 'rapid';
          segments.push({
            index: segIdx,
            lineNumber,
            rawLine: clean,
            kind,
            from: { x: curX, y: curY },
            to: { x: pt.x, y: pt.y },
            penDown,
            servoAngle,
            feedRate: moveFeed,
            lengthMm: dist,
          });
          if (penDown) drawDistanceMm += dist;
          else travelDistanceMm += dist;
          estimatedDurationSec += (dist / Math.max(10, moveFeed)) * 60;
          steps.push({
            lineNumber,
            rawLine: clean,
            kind,
            targetX: pt.x,
            targetY: pt.y,
            penDown,
            servoAngle,
            feedRate: moveFeed,
            distanceMm: dist,
            nanoCommands: [`MOVE X${pt.x.toFixed(2)} Y${pt.y.toFixed(2)} F${moveFeed.toFixed(0)}`],
            segmentIndex: segIdx,
          });
          curX = pt.x;
          curY = pt.y;
        }
      } else {
        const dist = Math.hypot(targetX - curX, targetY - curY);
        updateBounds(curX, curY);
        updateBounds(targetX, targetY);
        const segIdx = segments.length;
        const kind = isRapid || !penDown ? 'rapid' : 'draw';
        segments.push({
          index: segIdx,
          lineNumber,
          rawLine: clean,
          kind,
          from: { x: curX, y: curY },
          to: { x: targetX, y: targetY },
          penDown: kind === 'draw',
          servoAngle,
          feedRate: moveFeed,
          lengthMm: dist,
        });
        if (kind === 'draw') drawDistanceMm += dist;
        else travelDistanceMm += dist;
        estimatedDurationSec += (dist / Math.max(10, moveFeed)) * 60;
        steps.push({
          lineNumber,
          rawLine: clean,
          kind,
          targetX,
          targetY,
          penDown: kind === 'draw',
          servoAngle,
          feedRate: moveFeed,
          distanceMm: dist,
          nanoCommands: [`MOVE X${targetX.toFixed(2)} Y${targetY.toFixed(2)} F${moveFeed.toFixed(0)}`],
          segmentIndex: segIdx,
        });
        curX = targetX;
        curY = targetY;
      }
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 0;
    minY = 0;
    maxY = 0;
  }

  if (steps.length === 0) {
    errors.push('No executable G-code motion or servo commands found.');
  }
  if (outOfBoundsCount > 0) {
    warnings.push(
      `${outOfBoundsCount} coordinate(s) exceed configured work area (0..${settings.workAreaX} × 0..${settings.workAreaY} mm). Use "Auto-Fit to Bed" or adjust Work Area limits.`
    );
  }

  return {
    fileName,
    rawText,
    totalLines: lines.length,
    segments,
    steps,
    bounds: { minX, maxX, minY, maxY },
    drawDistanceMm,
    travelDistanceMm,
    estimatedDurationSec,
    warnings,
    errors,
    isValid: errors.length === 0,
  };
}

export function autoFitGcodeToBed(
  rawText: string,
  settings: MachineSettings,
  marginMm = 8
): string {
  const parsed = parseGcodeProgram(rawText, { ...settings, enforceBounds: false });
  if (parsed.segments.length === 0) return rawText;

  const srcW = Math.max(0.01, parsed.bounds.maxX - parsed.bounds.minX);
  const srcH = Math.max(0.01, parsed.bounds.maxY - parsed.bounds.minY);
  const availW = Math.max(10, settings.workAreaX - marginMm * 2);
  const availH = Math.max(10, settings.workAreaY - marginMm * 2);
  const scale = Math.min(availW / srcW, availH / srcH, 1.0);

  const tx = (x: number) => marginMm + (x - parsed.bounds.minX) * scale;
  const ty = (y: number) => marginMm + (y - parsed.bounds.minY) * scale;

  const outLines: string[] = [
    `; Auto-fitted to ${settings.workAreaX}x${settings.workAreaY}mm bed (margin ${marginMm}mm)`,
    'G21',
    'G90',
    `M3 S${settings.penUpAngle}`,
  ];

  let lastPen = false;
  for (const seg of parsed.segments) {
    if (seg.penDown !== lastPen) {
      outLines.push(`M3 S${seg.penDown ? settings.penDownAngle : settings.penUpAngle}`);
      lastPen = seg.penDown;
    }
    const nx = tx(seg.to.x).toFixed(2);
    const ny = ty(seg.to.y).toFixed(2);
    if (seg.kind === 'rapid') {
      outLines.push(`G0 X${nx} Y${ny} F${settings.travelFeedRate}`);
    } else {
      outLines.push(`G1 X${nx} Y${ny} F${Math.round(seg.feedRate)}`);
    }
  }
  outLines.push(`M3 S${settings.penUpAngle}`);
  outLines.push('G0 X0 Y0');
  outLines.push('M30');
  return outLines.join('\n');
}
