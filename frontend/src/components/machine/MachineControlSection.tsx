import React, { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Cpu,
  Crosshair,
  Home,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import {
  buildEstopCommand,
  buildHomeCommand,
  buildJogCommand,
  buildResetCommand,
  buildSetOriginCommand,
  buildTeachingAxisCommands,
  parseControllerResponse,
  parseTeachingStatusLines,
  sharedSerialClient,
  translateGcodeLineForController,
  validateHardwareCombination,
} from '../../hardware/hal';
import { WebSerialClient } from '../../hardware/webSerial';
import { sharedBridgeClient } from '../../hardware/bridgeClient';
import {
  publishFirebaseTelemetry,
  sendFirebaseCommand,
  subscribeFirebaseTelemetry,
  testFirebaseConnection,
} from '../../services/firebaseSync';
import { api } from '../../services/api';
import { JoystickControl } from './JoystickControl';

const JOG_STEPS = [0.1, 0.5, 1, 5, 10, 25];

export const MachineControlSection: React.FC = () => {
  const {
    currentProject,
    machineProfiles,
    toolpathConfig,
    setToolpathConfig,
    setToolpathResult,
    setGcodeResult,
    setCurrentProjectData,
    gcodeText,
    gcodeValidation,
    setGcodeValidation,
    telemetry,
    updateTelemetry,
    addSerialLog,
    notify,
  } = useStudioStore();

  const [baudRate, setBaudRate] = useState(115200);
  const [connecting, setConnecting] = useState(false);
  const [jogStep, setJogStep] = useState(5);
  const [jogSpeed, setJogSpeed] = useState(400);
  const [manualX, setManualX] = useState('0');
  const [manualY, setManualY] = useState('0');
  const [servoAngle, setServoAngle] = useState(90);
  const [endPointX, setEndPointX] = useState('150');
  const [endPointY, setEndPointY] = useState('150');
  const [tracingBoundary, setTracingBoundary] = useState(false);
  const [controlTab, setControlTab] = useState<'joystick' | 'dpad'>('joystick');
  const [startSet, setStartSet] = useState(false);
  const [endSet, setEndSet] = useState(false);

  // Firmware status & dump helper
  const [firmwareResponded, setFirmwareResponded] = useState(true);
  const [showDumpGuide, setShowDumpGuide] = useState(false);

  // Start -> End Bounds (supports mm OR raw motor steps including negative & inverted axes)
  const [coordMode, setCoordMode] = useState<'mm' | 'steps'>('mm');
  const [startBoundX, setStartBoundX] = useState('21000');
  const [startBoundY, setStartBoundY] = useState('-20000');
  const [endBoundX, setEndBoundX] = useState('0');
  const [endBoundY, setEndBoundY] = useState('0');
  const curStepRef = useRef({ x: 0, y: 0 });

  // Motor torque & load-sense auto-return state
  const [stepsPerMm, setStepsPerMm] = useState('130');
  const [stepsPerMmY, setStepsPerMmY] = useState('130');
  const [accelMmSec2, setAccelMmSec2] = useState(40);
  const [minStepDelayUs, setMinStepDelayUs] = useState(1400);
  const [autoReleaseIdle, setAutoReleaseIdle] = useState(true);
  const [loadSenseEnabled, setLoadSenseEnabled] = useState(false);
  const [limitSwitchEnabled, setLimitSwitchEnabled] = useState(false);
  // Load sense
  const [loadThreshold, setLoadThreshold] = useState(120);

  // Alternative Connection Modes: Local Python Bridge + Firebase Live Sync
  const [showAltConnect, setShowAltConnect] = useState(false);
  const [bridgeUrl, setBridgeUrl] = useState('ws://127.0.0.1:8765');
  const [firebaseUrl, setFirebaseUrl] = useState(() => localStorage.getItem('cnc_fb_url') || '');
  const [firebaseDeviceId, setFirebaseDeviceId] = useState(() => localStorage.getItem('cnc_fb_dev') || 'nano-cnc-1');
  const [firebaseToken, setFirebaseToken] = useState(() => localStorage.getItem('cnc_fb_tok') || '');
  const [firebaseMirrorEnabled, setFirebaseMirrorEnabled] = useState(false);
  const fbUnsubRef = useRef<(() => void) | null>(null);

  // Safety gate before automatic job execution
  const [safetyChecks, setSafetyChecks] = useState({
    hardwareConfirmed: false,
    calibrationConfirmed: false,
    originConfirmed: false,
    workspaceConfirmed: false,
  });

  const jobAbortRef = useRef(false);
  const jobPauseRef = useRef(false);
  const bedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const profile =
    machineProfiles.find((p) => p.id === toolpathConfig.machine_profile_id) || machineProfiles[0];
  const hwCheck = profile ? validateHardwareCombination(profile) : { compatible: true, errors: [], warnings: [] };

  useEffect(() => {
    if (profile) {
      setBaudRate(profile.baud_rate);
      setServoAngle(profile.servo_pen_up_angle);
      setEndPointX(String(profile.work_area_x));
      setEndPointY(String(profile.work_area_y));
      if (profile.controller === 'arduino_nano_teaching') {
        setCoordMode('steps');
      }
    }
  }, [profile?.id, profile?.work_area_x, profile?.work_area_y]);

  // Draw live CNC Machine Visual Bed
  useEffect(() => {
    const canvas = bedCanvasRef.current;
    if (!canvas || !profile) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, w, h);

    const pad = 22;
    const scale = Math.min((w - pad * 2) / profile.work_area_x, (h - pad * 2) / profile.work_area_y);
    const ox = (w - profile.work_area_x * scale) / 2;
    const oy = h - (h - profile.work_area_y * scale) / 2;
    const toX = (mx: number) => ox + mx * scale;
    const toY = (my: number) => oy - my * scale;

    // Work area (0 -> End Point)
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.5;
    ctx.fillRect(toX(0), toY(profile.work_area_y), profile.work_area_x * scale, profile.work_area_y * scale);
    ctx.strokeRect(toX(0), toY(profile.work_area_y), profile.work_area_x * scale, profile.work_area_y * scale);

    // 0,0 Start marker & End Point marker
    ctx.fillStyle = '#059669';
    ctx.beginPath();
    ctx.arc(toX(0), toY(0), 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('0,0 (START)', toX(0) + 6, toY(0) - 5);

    ctx.fillStyle = '#D97706';
    ctx.beginPath();
    ctx.arc(toX(profile.work_area_x), toY(profile.work_area_y), 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'right';
    ctx.fillText(`END (${profile.work_area_x}, ${profile.work_area_y})`, toX(profile.work_area_x) - 6, toY(profile.work_area_y) + 12);

    // PCB footprint box
    if (currentProject && currentProject.pcb_width > 0) {
      const px0 = toolpathConfig.origin_x;
      const py0 = toolpathConfig.origin_y;
      const pw = currentProject.pcb_width;
      const ph = currentProject.pcb_height;
      const fits = px0 >= 0 && py0 >= 0 && px0 + pw <= profile.work_area_x && py0 + ph <= profile.work_area_y;
      ctx.fillStyle = fits ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)';
      ctx.strokeStyle = fits ? '#10B981' : '#DC2626';
      ctx.lineWidth = 1.4;
      ctx.fillRect(toX(px0), toY(py0 + ph), pw * scale, ph * scale);
      ctx.strokeRect(toX(px0), toY(py0 + ph), pw * scale, ph * scale);
      ctx.fillStyle = fits ? '#047857' : '#B91C1C';
      ctx.textAlign = 'left';
      ctx.font = '10px monospace';
      ctx.fillText(`PCB ${pw.toFixed(1)}×${ph.toFixed(1)}mm`, toX(px0) + 4, toY(py0 + ph) + 12);
    }

    // Draw actual decoded G-code diagram paths on the machine bed
    if (gcodeText.trim()) {
      let gx = 0;
      let gy = 0;
      let pen = false;
      let abs = true;
      let uScale = 1.0;
      const upA = profile.servo_pen_up_angle;
      const dnA = profile.servo_pen_down_angle;
      const lines = gcodeText.split(/\r?\n/);
      let activeIdx = 0;

      for (const raw of lines) {
        const clean = raw.split(';')[0].trim().toUpperCase();
        if (!clean) continue;
        activeIdx++;
        if (clean.includes('G20')) uScale = 25.4;
        if (clean.includes('G21')) uScale = 1.0;
        if (clean.includes('G90')) abs = true;
        if (clean.includes('G91')) abs = false;
        if (clean.startsWith('M5')) pen = false;
        else if (clean.startsWith('M3')) {
          const sm = clean.match(/S(\d+)/);
          if (sm) {
            const sv = parseInt(sm[1], 10);
            pen = Math.abs(sv - dnA) < Math.abs(sv - upA);
          } else {
            pen = true;
          }
        }
        const xm = clean.match(/X([+-]?[\d.]+)/);
        const ym = clean.match(/Y([+-]?[\d.]+)/);
        if (xm || ym) {
          const nx = xm ? (abs ? parseFloat(xm[1]) * uScale : gx + parseFloat(xm[1]) * uScale) : gx;
          const ny = ym ? (abs ? parseFloat(ym[1]) * uScale : gy + parseFloat(ym[1]) * uScale) : gy;
          const isCut = (clean.startsWith('G1') || clean.startsWith('G01')) && pen;
          if (isCut) {
            const done = telemetry.status === 'RUNNING' && activeIdx <= telemetry.currentLine;
            ctx.strokeStyle = done ? '#059669' : '#94A3B8';
            ctx.lineWidth = done ? 2.0 : 1.2;
            ctx.beginPath();
            ctx.moveTo(toX(gx), toY(gy));
            ctx.lineTo(toX(nx), toY(ny));
            ctx.stroke();
          }
          gx = nx;
          gy = ny;
        }
      }
    }

    // Gantry crosshair + Toolhead
    const hx = toX(telemetry.x);
    const hy = toY(telemetry.y);
    ctx.strokeStyle = 'rgba(37, 99, 235, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(toX(0), hy);
    ctx.lineTo(toX(profile.work_area_x), hy);
    ctx.moveTo(hx, toY(0));
    ctx.lineTo(hx, toY(profile.work_area_y));
    ctx.stroke();

    ctx.fillStyle = telemetry.penDown ? '#059669' : '#2563EB';
    ctx.beginPath();
    ctx.arc(hx, hy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
  }, [
    profile,
    telemetry.x,
    telemetry.y,
    telemetry.penDown,
    telemetry.status,
    telemetry.currentLine,
    currentProject,
    toolpathConfig.origin_x,
    toolpathConfig.origin_y,
    gcodeText,
  ]);

  const syncTeachingStatusFromSerial = async () => {
    addSerialLog('tx', 'STATUS');
    const lines = await sharedSerialClient.sendAndCollectLines('STATUS', 450, 3000);
    const parsed = parseTeachingStatusLines(lines);
    if (typeof parsed.curX === 'number') curStepRef.current.x = parsed.curX;
    if (typeof parsed.curY === 'number') curStepRef.current.y = parsed.curY;
    if (typeof parsed.startX === 'number') setStartBoundX(String(parsed.startX));
    if (typeof parsed.startY === 'number') setStartBoundY(String(parsed.startY));
    if (typeof parsed.endX === 'number') setEndBoundX(String(parsed.endX));
    if (typeof parsed.endY === 'number') setEndBoundY(String(parsed.endY));

    const sx0 = parsed.startX ?? (parseInt(startBoundX, 10) || 0);
    const sy0 = parsed.startY ?? (parseInt(startBoundY, 10) || 0);
    const sx1 = parsed.endX ?? (parseInt(endBoundX, 10) || 0);
    const sy1 = parsed.endY ?? (parseInt(endBoundY, 10) || 0);
    const spm = parseFloat(stepsPerMm) || 130;

    if (sx0 !== sx1 || sy0 !== sy1) {
      setCoordMode('steps');
      setStartSet(true);
      setEndSet(true);
      const spanX = Math.max(10, Math.round(Math.abs(sx1 - sx0) / spm));
      const spanY = Math.max(10, Math.round(Math.abs(sy1 - sy0) / spm));
      if (profile && (profile.work_area_x !== spanX || profile.work_area_y !== spanY)) {
        const updatedProfile = { ...profile, work_area_x: spanX, work_area_y: spanY };
        await api.saveMachineProfile(updatedProfile).catch(() => {});
        const profiles = await api.listMachineProfiles().catch(() => machineProfiles);
        useStudioStore.setState({ machineProfiles: profiles });
      }
      const rx = sx1 - sx0 !== 0 ? ((curStepRef.current.x - sx0) / (sx1 - sx0)) * spanX : 0;
      const ry = sy1 - sy0 !== 0 ? ((curStepRef.current.y - sy0) / (sy1 - sy0)) * spanY : 0;
      updateTelemetry({ x: Number(rx.toFixed(2)), y: Number(ry.toFixed(2)), calibrated: true });
    }
    return parsed;
  };

  const handleConnectWebSerial = async () => {
    if (connecting) return;
    if (!hwCheck.compatible) {
      notify('error', 'Hardware Incompatible', hwCheck.errors[0]);
      return;
    }
    setConnecting(true);
    try {
      await sharedSerialClient.connect(baudRate);
      sharedSerialClient.onLine = (line) => addSerialLog('rx', line);
      sharedSerialClient.onDisconnect = (reason) => {
        jobAbortRef.current = true;
        updateTelemetry({
          connected: false,
          connectionMode: 'disconnected',
          status: 'ALARM',
          currentOperation: `Connection lost: ${reason}`,
        });
        notify('error', 'Controller Disconnected', 'Job halted safely. Do not auto-resume without re-homing.');
      };

      // Arduino Nano resets on serial open (DTR pulse); collect boot banner lines
      let bootLines = await sharedSerialClient.sendAndCollectLines('', 500, 2200).catch(() => [] as string[]);
      let bootJoined = bootLines.join(' ').toUpperCase();
      let resp = bootLines[0] || '';
      let pingOk =
        bootJoined.includes('READY') ||
        bootJoined.includes('GRBL') ||
        bootJoined.includes('CNC TEACHING SYSTEM');
      let detectedProfileId: string | null = null;

      if (bootJoined.includes('CNC TEACHING')) {
        detectedProfileId = 'arduino-nano-teaching';
      } else if (bootJoined.includes('READY CNC_NANO')) {
        detectedProfileId = 'arduino-nano-pen';
      }

      // Probe current baud rate with STATUS (works on Teaching sketch) or PING (Custom Nano)
      if (!detectedProfileId) {
        const stLines = await sharedSerialClient.sendAndCollectLines('STATUS', 400, 2000).catch(() => [] as string[]);
        const stJoined = stLines.join(' ').toUpperCase();
        if (stJoined.includes('SAVED START') || stJoined.includes('CURRENT POSITION')) {
          detectedProfileId = 'arduino-nano-teaching';
          pingOk = true;
        } else if (stJoined.includes('POS X') || stJoined.includes('OK PONG')) {
          detectedProfileId = 'arduino-nano-pen';
          pingOk = true;
        }
      }

      // If no readable reply at current baud (e.g. opened 115200 on a 9600 Teaching Nano), auto-switch baud!
      if (!pingOk) {
        const altBaud = baudRate === 9600 ? 115200 : 9600;
        addSerialLog('sys', `No readable response at ${baudRate} baud — auto-trying ${altBaud} baud...`);
        await sharedSerialClient.reopenAtBaud(altBaud);
        setBaudRate(altBaud);
        bootLines = await sharedSerialClient.sendAndCollectLines('', 500, 2200).catch(() => [] as string[]);
        bootJoined = bootLines.join(' ').toUpperCase();
        if (bootJoined.includes('CNC TEACHING')) {
          detectedProfileId = 'arduino-nano-teaching';
          pingOk = true;
        } else if (bootJoined.includes('READY CNC_NANO')) {
          detectedProfileId = 'arduino-nano-pen';
          pingOk = true;
        } else {
          const stLines = await sharedSerialClient.sendAndCollectLines('STATUS', 400, 2000).catch(() => [] as string[]);
          const stJoined = stLines.join(' ').toUpperCase();
          if (stJoined.includes('SAVED START') || stJoined.includes('CURRENT POSITION')) {
            detectedProfileId = 'arduino-nano-teaching';
            pingOk = true;
          } else {
            const pingCmd = 'PING';
            addSerialLog('tx', pingCmd);
            try {
              resp = await sharedSerialClient.sendCommand(pingCmd, true, 2000);
              addSerialLog('rx', resp);
              if (resp && !resp.startsWith('ERR')) {
                detectedProfileId = 'arduino-nano-pen';
                pingOk = true;
              }
            } catch {
              pingOk = false;
            }
          }
        }
      }

      if (detectedProfileId && detectedProfileId !== toolpathConfig.machine_profile_id) {
        setToolpathConfig({ machine_profile_id: detectedProfileId });
        addSerialLog('sys', `Auto-selected controller profile: ${detectedProfileId}`);
      }

      if (detectedProfileId === 'arduino-nano-teaching' || profile?.controller === 'arduino_nano_teaching') {
        const st = await syncTeachingStatusFromSerial();
        if (typeof st.curX === 'number' || typeof st.startX === 'number') {
          pingOk = true;
          resp = `START(${st.startX ?? 0},${st.startY ?? 0}) END(${st.endX ?? 0},${st.endY ?? 0})`;
        }
      } else if (pingOk && (detectedProfileId === 'arduino-nano-pen' || profile?.controller === 'arduino_nano_custom')) {
        try {
          const stResp = await sharedSerialClient.sendCommand('STATUS', true, 2500);
          addSerialLog('rx', stResp);
          const parsed = parseControllerResponse(stResp);
          if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
            updateTelemetry({
              x: parsed.x,
              y: parsed.y,
              z: typeof parsed.z === 'number' ? parsed.z : telemetry.z,
              status: parsed.state === 'ESTOP' ? 'ESTOP' : 'IDLE',
            });
          }
          if (typeof parsed.limitSwitchesEnabled === 'boolean') {
            setLimitSwitchEnabled(parsed.limitSwitchesEnabled);
          }
        } catch {
          // ignore if older sketch
        }
      }

      setFirmwareResponded(pingOk);
      if (!pingOk) {
        setShowDumpGuide(true);
        addSerialLog(
          'sys',
          'USB port opened, but controller did not reply. Keeping port open in Raw Serial mode — check baud rate (9600 vs 115200) or upload firmware.'
        );
      }

      updateTelemetry({
        connected: true,
        connectionMode: 'web_serial',
        status: 'IDLE',
        currentOperation: pingOk
          ? `Connected (${resp || 'Ready'})`
          : 'USB Open (Check baud 9600/115200 or upload firmware)',
        hardwareValidated: pingOk,
      });

      if (pingOk) {
        notify('success', 'Arduino Nano Connected!', `EEPROM/Handshake: ${resp || 'OK'}`);
      } else {
        notify(
          'warning',
          'USB Port Opened (No Handshake Yet)',
          'If using your Teaching sketch, select "Arduino Nano Teaching Plotter (9600)" or check baud rate.'
        );
      }
    } catch (err: any) {
      await sharedSerialClient.disconnect();
      updateTelemetry({
        connected: false,
        connectionMode: 'disconnected',
        status: 'DISCONNECTED',
      });
      notify('error', 'Web Serial Connection Failed', err.message);
      addSerialLog('sys', `Connection error: ${err.message}`);
    } finally {
      setConnecting(false);
    }
  };

  const handleConnectVirtual = () => {
    if (!hwCheck.compatible) {
      notify('error', 'Hardware Incompatible', hwCheck.errors[0]);
      return;
    }
    updateTelemetry({
      connected: true,
      connectionMode: 'virtual_sim',
      status: 'IDLE',
      currentOperation: 'Virtual CNC Controller Ready',
      hardwareValidated: true,
    });
    addSerialLog('sys', `Connected to Virtual CNC Simulator (${profile?.name})`);
    notify('info', 'Virtual CNC Simulator Active', 'Commands execute against local software telemetry.');
  };

  const handleDisconnect = async () => {
    jobAbortRef.current = true;
    if (telemetry.connectionMode === 'web_serial') {
      await sharedSerialClient.disconnect();
    } else if (telemetry.connectionMode === 'local_bridge') {
      sharedBridgeClient.disconnect();
    } else if (telemetry.connectionMode === 'firebase_remote') {
      fbUnsubRef.current?.();
      fbUnsubRef.current = null;
    }
    setFirebaseMirrorEnabled(false);
    updateTelemetry({
      connected: false,
      connectionMode: 'disconnected',
      status: 'DISCONNECTED',
      currentOperation: 'Disconnected',
    });
    addSerialLog('sys', 'Disconnected from controller.');
  };

  const handleConnectLocalBridge = async () => {
    if (!hwCheck.compatible) {
      notify('error', 'Hardware Incompatible', hwCheck.errors[0]);
      return;
    }
    try {
      const bridgeTel = await sharedBridgeClient.connect(bridgeUrl);
      sharedBridgeClient.onLine = (line) => addSerialLog('rx', line);
      sharedBridgeClient.onTelemetry = (t) => {
        updateTelemetry({
          x: typeof t.x === 'number' ? t.x : telemetry.x,
          y: typeof t.y === 'number' ? t.y : telemetry.y,
          z: typeof t.z === 'number' ? t.z : telemetry.z,
        });
      };
      sharedBridgeClient.onDisconnect = (reason) => {
        jobAbortRef.current = true;
        updateTelemetry({
          connected: false,
          connectionMode: 'disconnected',
          status: 'ALARM',
          currentOperation: `Bridge disconnected: ${reason}`,
        });
      };
      updateTelemetry({
        connected: true,
        connectionMode: 'local_bridge',
        status: 'IDLE',
        x: Number(bridgeTel.x || 0),
        y: Number(bridgeTel.y || 0),
        currentOperation: `Local Python Bridge (${bridgeTel.port || 'COM'})`,
        hardwareValidated: true,
      });
      addSerialLog('sys', `Connected via Local Bridge (${bridgeUrl}) -> ${bridgeTel.port || 'Nano'}`);
      notify('success', 'Connected via Local Python Bridge', `Serial Port: ${bridgeTel.port || 'Ready'}`);
    } catch (err: any) {
      notify('error', 'Local Bridge Connection Failed', err.message);
      addSerialLog('sys', `Bridge error: ${err.message}`);
    }
  };

  const handleConnectFirebaseRemote = async () => {
    if (!firebaseUrl.trim().startsWith('https://')) {
      notify('warning', 'Firebase RTDB URL Required', 'Enter your https://<project>-default-rtdb.firebaseio.com URL.');
      return;
    }
    localStorage.setItem('cnc_fb_url', firebaseUrl.trim());
    localStorage.setItem('cnc_fb_dev', firebaseDeviceId.trim() || 'nano-cnc-1');
    localStorage.setItem('cnc_fb_tok', firebaseToken.trim());

    try {
      await testFirebaseConnection({
        databaseUrl: firebaseUrl,
        deviceId: firebaseDeviceId,
        authToken: firebaseToken,
      });
      fbUnsubRef.current?.();
      fbUnsubRef.current = subscribeFirebaseTelemetry(
        { databaseUrl: firebaseUrl, deviceId: firebaseDeviceId, authToken: firebaseToken },
        (data) => {
          updateTelemetry({
            x: typeof data.x === 'number' ? data.x : telemetry.x,
            y: typeof data.y === 'number' ? data.y : telemetry.y,
            z: typeof data.z === 'number' ? data.z : telemetry.z,
            penDown: typeof data.penDown === 'boolean' ? data.penDown : telemetry.penDown,
            servoAngle: typeof data.servoAngle === 'number' ? data.servoAngle : telemetry.servoAngle,
            status: (data.status as any) || telemetry.status,
            currentOperation: data.currentOperation || 'Firebase Live Stream Active',
            progressPercent: typeof data.progressPercent === 'number' ? data.progressPercent : telemetry.progressPercent,
          });
          if (data.lastLine) addSerialLog('rx', `[FB] ${data.lastLine}`);
        },
        (err) => addSerialLog('sys', err)
      );
      updateTelemetry({
        connected: true,
        connectionMode: 'firebase_remote',
        status: 'IDLE',
        currentOperation: `Firebase Live Remote (${firebaseDeviceId})`,
        hardwareValidated: true,
      });
      addSerialLog('sys', `Connected to Firebase Live RTDB for device '${firebaseDeviceId}'`);
      notify('success', 'Firebase Live Connected', 'Streaming live movements and remote commands.');
    } catch (err: any) {
      notify('error', 'Firebase Connection Failed', err.message);
    }
  };

  // Mirror live local movements to Firebase when Host Mirror is enabled
  useEffect(() => {
    if (!firebaseMirrorEnabled || !firebaseUrl.trim() || telemetry.connectionMode === 'firebase_remote') return;
    const t = window.setTimeout(() => {
      void publishFirebaseTelemetry(
        { databaseUrl: firebaseUrl, deviceId: firebaseDeviceId, authToken: firebaseToken },
        {
          x: telemetry.x,
          y: telemetry.y,
          z: telemetry.z,
          penDown: telemetry.penDown,
          servoAngle: telemetry.servoAngle,
          status: telemetry.status,
          currentOperation: telemetry.currentOperation,
          progressPercent: telemetry.progressPercent,
          updatedAt: Date.now(),
        }
      ).catch(() => {});
    }, 150);
    return () => clearTimeout(t);
  }, [
    firebaseMirrorEnabled,
    firebaseUrl,
    firebaseDeviceId,
    firebaseToken,
    telemetry.x,
    telemetry.y,
    telemetry.z,
    telemetry.penDown,
    telemetry.status,
    telemetry.progressPercent,
  ]);

  const sendRawCommand = async (cmd: string, customTimeoutMs = 12000) => {
    if (!telemetry.connected) {
      notify('warning', 'Machine not connected', 'Connect via Web Serial, Bridge, Firebase, or Virtual Sim first.');
      return;
    }
    addSerialLog('tx', cmd);
    if (telemetry.connectionMode === 'web_serial') {
      try {
        const resp = await sharedSerialClient.sendCommand(cmd, true, customTimeoutMs);
        addSerialLog('rx', resp);
        const parsed = parseControllerResponse(resp);
        if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
          updateTelemetry({
            x: parsed.x,
            y: parsed.y,
            z: typeof parsed.z === 'number' ? parsed.z : telemetry.z,
          });
        }
        if (parsed.isError) {
          notify('error', 'Controller Returned Error', resp);
        } else if (resp.startsWith('WARN LOAD_RETURN')) {
          updateTelemetry({
            x: 0,
            y: 0,
            penDown: false,
            status: 'IDLE',
            currentOperation: 'Load/Limit detected — returned safely to (0,0)',
          });
          notify(
            'warning',
            'Motor Load / Limit Sensed',
            'Pen lifted and motor automatically returned to (0,0) to prevent binding.'
          );
        }
      } catch (err: any) {
        addSerialLog('sys', `Serial error: ${err.message}`);
        notify('error', 'Command Failed', err.message);
      }
    } else if (telemetry.connectionMode === 'local_bridge') {
      try {
        const resp = await sharedBridgeClient.sendCommand(cmd, customTimeoutMs);
        addSerialLog('rx', resp);
      } catch (err: any) {
        addSerialLog('sys', `Bridge error: ${err.message}`);
        notify('error', 'Bridge Command Failed', err.message);
      }
    } else if (telemetry.connectionMode === 'firebase_remote') {
      try {
        await sendFirebaseCommand(
          { databaseUrl: firebaseUrl, deviceId: firebaseDeviceId, authToken: firebaseToken },
          cmd
        );
        addSerialLog('rx', 'QUEUED -> Firebase RTDB');
      } catch (err: any) {
        addSerialLog('sys', `Firebase send error: ${err.message}`);
        notify('error', 'Firebase Command Failed', err.message);
      }
    } else {
      addSerialLog('rx', `OK (${cmd})`);
    }
  };

  const handleJog = async (dx: number, dy: number, dz: number) => {
    if (!profile) return;
    if (telemetry.status === 'ESTOP') {
      notify('error', 'E-STOP Active', 'Reset machine before jogging.');
      return;
    }
    if (profile.controller === 'arduino_nano_teaching') {
      if (dz !== 0) {
        await sendRawCommand(dz > 0 ? 'UP' : 'DOWN');
        updateTelemetry({ penDown: dz < 0, z: dz > 0 ? toolpathConfig.safe_z : 0 });
        return;
      }
      const spm = parseFloat(stepsPerMm) || 130;
      const sx = Math.round(dx * spm);
      const sy = Math.round(dy * spm);
      const cmds = buildTeachingAxisCommands(sx, sy, false);
      for (const c of cmds) {
        const stepCount = Math.abs(parseInt(c.slice(1), 10) || 0);
        await sendRawCommand(c, Math.max(8000, stepCount * 2 + 4000));
      }
      curStepRef.current.x += sx;
      curStepRef.current.y += sy;
      const nx = Math.max(0, telemetry.x + dx);
      const ny = Math.max(0, telemetry.y + dy);
      updateTelemetry({ x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)) });
      return;
    }

    // Allow jogging beyond current End Point so user can physically discover End X/Y
    const nx = Math.max(0, telemetry.x + dx);
    const ny = Math.max(0, telemetry.y + dy);
    const nz = Math.max(-10, Math.min(profile.work_area_z, telemetry.z + dz));
    const cmd = buildJogCommand(dx, dy, dz, jogSpeed, profile);
    const distMm = Math.hypot(dx, dy);
    const dynTimeout = Math.max(8000, Math.round((distMm / Math.max(1.0, jogSpeed / 60)) * 1000) + 5000);
    await sendRawCommand(cmd, dynTimeout);
    updateTelemetry({
      x: Number(nx.toFixed(2)),
      y: Number(ny.toFixed(2)),
      z: Number(nz.toFixed(2)),
      penDown: dz < 0 ? true : dz > 0 ? false : telemetry.penDown,
    });
  };

  const handleSaveEndPoint = async (ex: number, ey: number) => {
    if (!profile) return;
    if (isNaN(ex) || isNaN(ey) || ex <= 0 || ey <= 0) {
      notify('warning', 'Invalid End Point', 'End X and End Y must be greater than 0 mm.');
      return;
    }
    const updatedProfile = {
      ...profile,
      work_area_x: Number(ex.toFixed(1)),
      work_area_y: Number(ey.toFixed(1)),
    };
    try {
      await api.saveMachineProfile(updatedProfile);
      const profiles = await api.listMachineProfiles();
      useStudioStore.setState({ machineProfiles: profiles });
      if (profile.controller === 'arduino_nano_custom' && telemetry.connected) {
        await sendRawCommand(`LIMITS X${updatedProfile.work_area_x} Y${updatedProfile.work_area_y}`);
      }
      setEndPointX(String(updatedProfile.work_area_x));
      setEndPointY(String(updatedProfile.work_area_y));
      setEndSet(true);
      updateTelemetry({ calibrated: true });
      notify(
        'success',
        '0 → End Point Saved',
        `Working range calibrated: (0, 0) to (${updatedProfile.work_area_x}, ${updatedProfile.work_area_y}) mm.`
      );
    } catch (err: any) {
      notify('error', 'Failed to save End Point', err.message);
    }
  };

  const handleTraceBoundary = async (mode: 'bed' | 'pcb') => {
    if (!profile) return;
    if (!telemetry.connected) {
      notify('warning', 'Connect Machine First', 'Connect USB Serial or Virtual Simulator to trace boundary.');
      return;
    }
    if (tracingBoundary) return;

    let x0 = 0;
    let y0 = 0;
    let x1 = profile.work_area_x;
    let y1 = profile.work_area_y;
    if (mode === 'pcb') {
      if (!currentProject || currentProject.pcb_width <= 0) {
        notify('warning', 'No PCB Loaded', 'Load a PCB first to trace its footprint.');
        return;
      }
      x0 = toolpathConfig.origin_x;
      y0 = toolpathConfig.origin_y;
      x1 = x0 + currentProject.pcb_width;
      y1 = y0 + currentProject.pcb_height;
    }

    setTracingBoundary(true);
    try {
      await handlePenToggle(false);
      if (profile.controller === 'arduino_nano_teaching') {
        const sx0 = parseInt(startBoundX, 10) || 0;
        const sy0 = parseInt(startBoundY, 10) || 0;
        const sx1 = parseInt(endBoundX, 10) || 0;
        const sy1 = parseInt(endBoundY, 10) || 0;
        const corners = [
          [sx0, sy0],
          [sx1, sy0],
          [sx1, sy1],
          [sx0, sy1],
          [sx0, sy0],
        ];
        for (const [cx, cy] of corners) {
          const cmds = buildTeachingAxisCommands(cx - curStepRef.current.x, cy - curStepRef.current.y, false);
          for (const c of cmds) {
            const sc = Math.abs(parseInt(c.slice(1), 10) || 0);
            await sendRawCommand(c, Math.max(10000, sc * 2 + 5000));
          }
          curStepRef.current.x = cx;
          curStepRef.current.y = cy;
          const sRatioX = (cx - sx0) / (sx1 - sx0 || 1);
          const sRatioY = (cy - sy0) / (sy1 - sy0 || 1);
          updateTelemetry({
            x: Number((sRatioX * profile.work_area_x).toFixed(2)),
            y: Number((sRatioY * profile.work_area_y).toFixed(2)),
          });
        }
        notify('success', 'Teaching Step Boundary Traced (Pen UP)', `Traced (${sx0},${sy0}) → (${sx1},${sy1}) steps.`);
        return;
      }

      if (coordMode === 'steps' && profile.controller === 'arduino_nano_custom') {
        const sx0 = parseInt(startBoundX, 10) || 0;
        const sy0 = parseInt(startBoundY, 10) || 0;
        const sx1 = parseInt(endBoundX, 10) || 0;
        const sy1 = parseInt(endBoundY, 10) || 0;
        const corners = [
          [sx0, sy0],
          [sx1, sy0],
          [sx1, sy1],
          [sx0, sy1],
          [sx0, sy0],
        ];
        for (const [cx, cy] of corners) {
          await sendRawCommand(`STEPMOVE X${cx} Y${cy} D${minStepDelayUs}`);
          const sRatioX = (cx - sx0) / (sx1 - sx0 || 1);
          const sRatioY = (cy - sy0) / (sy1 - sy0 || 1);
          updateTelemetry({
            x: Number((sRatioX * profile.work_area_x).toFixed(2)),
            y: Number((sRatioY * profile.work_area_y).toFixed(2)),
          });
          if (telemetry.connectionMode === 'virtual_sim') {
            await new Promise((r) => setTimeout(r, 250));
          }
        }
        notify(
          'success',
          'Step Boundary Traced (Pen UP)',
          `Moved around Start (${sx0}, ${sy0}) → End (${sx1}, ${sy1}) steps.`
        );
        return;
      }

      const corners = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ];
      for (const [cx, cy] of corners) {
        const cmd =
          profile.controller === 'arduino_nano_custom'
            ? `MOVE X${cx.toFixed(2)} Y${cy.toFixed(2)} F${jogSpeed}`
            : `G0 X${cx.toFixed(2)} Y${cy.toFixed(2)}`;
        await sendRawCommand(cmd);
        updateTelemetry({ x: Number(cx.toFixed(2)), y: Number(cy.toFixed(2)) });
        if (telemetry.connectionMode === 'virtual_sim') {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      notify(
        'success',
        mode === 'bed' ? '0 → End Point Boundary Traced' : 'PCB Footprint Traced',
        `Verified rectangle (${x0.toFixed(1)}, ${y0.toFixed(1)}) → (${x1.toFixed(1)}, ${y1.toFixed(1)}) mm with Pen UP.`
      );
    } finally {
      setTracingBoundary(false);
    }
  };

  const handlePenToggle = async (down: boolean) => {
    if (!profile) return;
    const ang = down ? profile.servo_pen_down_angle : profile.servo_pen_up_angle;
    const cmd =
      profile.controller === 'arduino_nano_teaching'
        ? down
          ? 'DOWN'
          : 'UP'
        : profile.controller === 'arduino_nano_custom'
        ? down
          ? 'PEN DOWN'
          : 'PEN UP'
        : `M3 S${ang}`;
    await sendRawCommand(cmd);
    setServoAngle(ang);
    updateTelemetry({ penDown: down, servoAngle: ang, z: down ? 0 : toolpathConfig.safe_z });
  };

  const handleSetOrigin = async () => {
    if (!profile) return;
    if (profile.controller === 'arduino_nano_teaching') {
      await sendRawCommand('START');
      if (telemetry.connectionMode === 'web_serial') {
        await syncTeachingStatusFromSerial().catch(() => {});
      }
      setStartSet(true);
      updateTelemetry({ x: 0, y: 0, calibrated: true });
      notify('success', 'Saved START to EEPROM', `Stored (${curStepRef.current.x}, ${curStepRef.current.y}) as START.`);
      return;
    }
    await sendRawCommand(buildSetOriginCommand(profile));
    setStartSet(true);
    updateTelemetry({ x: 0, y: 0, calibrated: true });
    notify('success', 'Starting Point (0, 0) Set', 'Motor position zeroed at your chosen start mark.');
  };

  const handleSaveServoAngle = async (kind: 'up' | 'down', angle: number) => {
    if (!profile) return;
    const clamped = Math.max(0, Math.min(180, Math.round(angle)));
    if (profile.controller === 'arduino_nano_custom') {
      await sendRawCommand(kind === 'up' ? `SET_UP ${clamped}` : `SET_DOWN ${clamped}`);
    }
    const updatedProfile = {
      ...profile,
      servo_pen_up_angle: kind === 'up' ? clamped : profile.servo_pen_up_angle,
      servo_pen_down_angle: kind === 'down' ? clamped : profile.servo_pen_down_angle,
    };
    try {
      await api.saveMachineProfile(updatedProfile);
      const profiles = await api.listMachineProfiles();
      useStudioStore.setState({ machineProfiles: profiles });
      setToolpathConfig({
        servo_up_angle: updatedProfile.servo_pen_up_angle,
        servo_down_angle: updatedProfile.servo_pen_down_angle,
      });
      notify(
        'success',
        kind === 'up' ? `Pen UP Angle Saved (${clamped}°)` : `Pen DOWN Angle Saved (${clamped}°)`,
        'Updated both machine profile and controller.'
      );
    } catch (err: any) {
      notify('error', 'Failed to save servo angle', err.message);
    }
  };

  const handleHome = async () => {
    if (!profile) return;
    if (profile.controller === 'arduino_nano_teaching') {
      await sendRawCommand('GSTART', 50000);
      if (telemetry.connectionMode === 'web_serial') {
        await syncTeachingStatusFromSerial().catch(() => {});
      }
      updateTelemetry({ x: 0, y: 0, z: toolpathConfig.safe_z, penDown: false, calibrated: true });
      notify('success', 'Moved to Saved START (GSTART)', 'Software/EEPROM origin only (no physical limit switches).');
      return;
    }
    await sendRawCommand(buildHomeCommand(profile), 30000);
    updateTelemetry({ x: 0, y: 0, z: toolpathConfig.safe_z, penDown: false, calibrated: true });
    notify(
      limitSwitchEnabled ? 'success' : 'info',
      limitSwitchEnabled ? 'Homed to Physical Switches' : 'Returned to Software Origin (0,0)',
      limitSwitchEnabled
        ? 'Physical limit switches triggered at (0, 0).'
        : 'No physical limit switches enabled; returned to software-calibrated origin.'
    );
  };

  const handleManualMove = async () => {
    if (!profile) return;
    const tx = parseFloat(manualX);
    const ty = parseFloat(manualY);
    if (isNaN(tx) || isNaN(ty) || tx < 0 || ty < 0 || tx > profile.work_area_x || ty > profile.work_area_y) {
      notify('error', 'Invalid Target Coordinates', `Stay within 0..${profile.work_area_x} x 0..${profile.work_area_y} mm.`);
      return;
    }
    const cmd =
      profile.controller === 'arduino_nano_custom'
        ? `MOVE X${tx.toFixed(2)} Y${ty.toFixed(2)} F${jogSpeed}`
        : `G0 X${tx.toFixed(2)} Y${ty.toFixed(2)}`;
    await sendRawCommand(cmd);
    updateTelemetry({ x: tx, y: ty });
  };

  const handlePrepareGcodeForBed = async (fitToBed = false): Promise<string | null> => {
    if (!profile || !currentProject || currentProject.pcb_width <= 0) {
      notify('error', 'No PCB Loaded', 'Upload a PCB diagram or load a sample first.');
      return null;
    }
    let targetW: number | null = toolpathConfig.target_width ?? null;
    let targetH: number | null = toolpathConfig.target_height ?? null;
    let originX = toolpathConfig.origin_x;
    let originY = toolpathConfig.origin_y;

    if (fitToBed) {
      const margin = 4;
      const availW = Math.max(10, profile.work_area_x - margin * 2);
      const availH = Math.max(10, profile.work_area_y - margin * 2);
      const ratio = Math.min(availW / currentProject.pcb_width, availH / currentProject.pcb_height, 1.0);
      targetW = Number((currentProject.pcb_width * ratio).toFixed(2));
      targetH = Number((currentProject.pcb_height * ratio).toFixed(2));
      originX = margin;
      originY = margin;
    }

    const nextCfg = {
      ...toolpathConfig,
      machine_profile_id: profile.id,
      origin_x: originX,
      origin_y: originY,
      target_width: targetW,
      target_height: targetH,
      servo_up_angle: profile.servo_pen_up_angle,
      servo_down_angle: profile.servo_pen_down_angle,
    };
    setToolpathConfig(nextCfg);
    const tp = await api.generateToolpath(currentProject.id, nextCfg);
    setToolpathResult(tp);
    const gc = await api.generateGcode(tp, nextCfg, 'mm', 'absolute');
    setGcodeResult(gc);
    const updated = await api.updateProject(currentProject.id, { last_gcode: gc.gcode });
    setCurrentProjectData(updated);
    const val = await api.validateGcode(gc.gcode, profile.id);
    setGcodeValidation(val);
    notify('success', 'Decoded Diagram Prepared for Machine', `${gc.line_count} G-code lines ready.`);
    return gc.gcode;
  };

  const handleStartJob = async () => {
    if (!profile) return;
    if (!telemetry.connected) {
      notify('error', 'Connect Machine First');
      return;
    }

    let activeGcode = gcodeText;
    if (!activeGcode.trim()) {
      const generated = await handlePrepareGcodeForBed(true);
      if (!generated) return;
      activeGcode = generated;
    }

    // Always validate G-code before running
    const val = await api.validateGcode(activeGcode, profile.id);
    setGcodeValidation(val);
    if (!val.valid) {
      notify(
        'error',
        'G-Code Exceeds Bed Limits',
        val.errors[0]?.message || 'Click "Auto-Fit Diagram to Machine Bed" then try again.'
      );
      return;
    }

    const allChecked =
      safetyChecks.hardwareConfirmed &&
      safetyChecks.calibrationConfirmed &&
      safetyChecks.originConfirmed &&
      safetyChecks.workspaceConfirmed;
    if (!allChecked) {
      notify('warning', 'Safety Confirmation Required', 'Complete all 4 safety checks before starting.');
      return;
    }

    if (profile.controller === 'arduino_nano_teaching' && telemetry.connectionMode === 'web_serial') {
      await syncTeachingStatusFromSerial().catch(() => {});
    }

    const rawLines = activeGcode.split(/\r?\n/).filter((l) => l.split(';')[0].trim().length > 0);
    jobAbortRef.current = false;
    jobPauseRef.current = false;
    const startedAt = Date.now();
    const state = { curX: telemetry.x, curY: telemetry.y, curFeed: jogSpeed || 400, absMode: true };

    updateTelemetry({
      status: 'RUNNING',
      currentOperation: `Executing ${currentProject?.name || 'PCB Job'}`,
      totalLines: rawLines.length,
      currentLine: 0,
      progressPercent: 0,
    });

    for (let i = 0; i < rawLines.length; i++) {
      if (jobAbortRef.current) {
        updateTelemetry({ status: 'ESTOP', currentOperation: 'Job Aborted', penDown: false });
        return;
      }
      while (jobPauseRef.current) {
        await new Promise((r) => setTimeout(r, 150));
        if (jobAbortRef.current) return;
      }

      const cmds = translateGcodeLineForController(rawLines[i], profile, state);
      const expandedCmds: Array<{ cmd: string; timeoutMs: number }> = [];
      for (const rawCmd of cmds) {
        if (profile.controller === 'arduino_nano_teaching' && rawCmd.startsWith('MOVE ')) {
          const mx = state.curX;
          const my = state.curY;
          const sx0 = parseInt(startBoundX, 10) || 0;
          const sy0 = parseInt(startBoundY, 10) || 0;
          const sx1 = parseInt(endBoundX, 10) || 0;
          const sy1 = parseInt(endBoundY, 10) || 0;
          const spanMmX = Math.max(1, profile.work_area_x);
          const spanMmY = Math.max(1, profile.work_area_y);
          const targetStepX = Math.round(sx0 + (mx / spanMmX) * (sx1 - sx0));
          const targetStepY = Math.round(sy0 + (my / spanMmY) * (sy1 - sy0));
          const dxS = targetStepX - curStepRef.current.x;
          const dyS = targetStepY - curStepRef.current.y;
          const pieces = buildTeachingAxisCommands(dxS, dyS, true);
          for (const pc of pieces) {
            const sc = Math.abs(parseInt(pc.slice(1), 10) || 0);
            expandedCmds.push({ cmd: pc, timeoutMs: Math.max(8000, sc * 2 + 4000) });
          }
          curStepRef.current.x = targetStepX;
          curStepRef.current.y = targetStepY;
        } else if (coordMode === 'steps' && profile.controller === 'arduino_nano_custom' && rawCmd.startsWith('MOVE ')) {
          const mx = state.curX;
          const my = state.curY;
          const sx0 = parseInt(startBoundX, 10) || 0;
          const sy0 = parseInt(startBoundY, 10) || 0;
          const sx1 = parseInt(endBoundX, 10) || 0;
          const sy1 = parseInt(endBoundY, 10) || 0;
          const spanMmX = Math.max(1, profile.work_area_x);
          const spanMmY = Math.max(1, profile.work_area_y);
          const targetStepX = Math.round(sx0 + (mx / spanMmX) * (sx1 - sx0));
          const targetStepY = Math.round(sy0 + (my / spanMmY) * (sy1 - sy0));
          expandedCmds.push({ cmd: `STEPMOVE X${targetStepX} Y${targetStepY} D${minStepDelayUs}`, timeoutMs: 25000 });
        } else {
          const distEst = Math.hypot(state.curX - telemetry.x, state.curY - telemetry.y);
          expandedCmds.push({ cmd: rawCmd, timeoutMs: Math.max(15000, Math.round(distEst * 350) + 10000) });
        }
      }

      for (const { cmd, timeoutMs } of expandedCmds) {
        addSerialLog('tx', cmd);
        if (telemetry.connectionMode === 'web_serial' || telemetry.connectionMode === 'local_bridge') {
          try {
            const ack =
              telemetry.connectionMode === 'web_serial'
                ? await sharedSerialClient.sendCommand(cmd, true, timeoutMs)
                : await sharedBridgeClient.sendCommand(cmd, timeoutMs);
            addSerialLog('rx', ack);
            if (ack.startsWith('WARN LOAD_RETURN')) {
              jobAbortRef.current = true;
              updateTelemetry({
                x: 0,
                y: 0,
                penDown: false,
                status: 'ALARM',
                currentOperation: 'Load/Limit sensed — returned to (0,0)',
              });
              notify(
                'warning',
                'Job Paused: Motor Load Detected',
                'High tension/load sensed. Pen lifted and motor returned to (0,0).'
              );
              return;
            }
            const ackUpper = ack.trim().toUpperCase();
            if (ackUpper.startsWith('ERR') || ackUpper.includes('UNKNOWN COMMAND')) {
              jobAbortRef.current = true;
              updateTelemetry({ status: 'ALARM', currentOperation: `Controller Error: ${ack}` });
              notify(
                'error',
                'Controller Rejected Command',
                ackUpper.includes('UNKNOWN COMMAND')
                  ? 'Controller replied "Unknown command!" — switch profile or check baud/firmware.'
                  : ack
              );
              return;
            }
          } catch (err: any) {
            jobAbortRef.current = true;
            updateTelemetry({ status: 'ALARM', currentOperation: `Communication lost: ${err.message}` });
            notify('error', 'Communication Lost', 'Job halted. Never auto-resume after connection failure.');
            return;
          }
        } else if (telemetry.connectionMode === 'firebase_remote') {
          try {
            await sendFirebaseCommand(
              { databaseUrl: firebaseUrl, deviceId: firebaseDeviceId, authToken: firebaseToken },
              cmd
            );
            addSerialLog('rx', 'QUEUED -> Firebase');
            await new Promise((r) => setTimeout(r, 120));
          } catch (err: any) {
            jobAbortRef.current = true;
            updateTelemetry({ status: 'ALARM', currentOperation: `Firebase lost: ${err.message}` });
            notify('error', 'Firebase Sync Lost', 'Job halted safely.');
            return;
          }
        } else {
          await new Promise((r) => setTimeout(r, 25));
        }
      }

      const elapsed = (Date.now() - startedAt) / 1000;
      const pct = Math.round(((i + 1) / rawLines.length) * 100);
      const estRem = pct > 0 ? Math.max(0, (elapsed / pct) * (100 - pct)) : 0;
      updateTelemetry({
        x: Number(state.curX.toFixed(2)),
        y: Number(state.curY.toFixed(2)),
        penDown: rawLines[i].includes(`S${profile.servo_pen_down_angle}`)
          ? true
          : rawLines[i].includes(`S${profile.servo_pen_up_angle}`)
          ? false
          : telemetry.penDown,
        currentLine: i + 1,
        progressPercent: pct,
        elapsedSec: Math.round(elapsed),
        estimatedRemainingSec: Math.round(estRem),
      });
    }

    updateTelemetry({
      status: 'IDLE',
      currentOperation: 'Job Confirmed Complete',
      progressPercent: 100,
      penDown: false,
    });
    notify('success', 'CNC Job Completed', 'Controller confirmed final command.');
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Manual Setup First Guide Banner */}
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-5 py-3.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-bold">Manual Setup First: </span>
          <span>
            1. <strong>Connect USB Serial</strong> (or Virtual Sim) → 2. Use the <strong>Joystick</strong> to move to where your object/string starts &amp; click <strong>Set 0,0</strong> → 3. Jog to the end &amp; click <strong>Use Current Pos</strong> → 4. Slide servo (e.g. 90° → 40°) &amp; save UP/DOWN → 5. Start Job!
          </span>
        </div>
        <div className="flex items-center gap-1.5 font-semibold">
          <span className={`rounded-full px-2 py-0.5 ${startSet ? 'bg-emerald-600 text-white' : 'bg-white border border-emerald-300 text-emerald-800'}`}>
            {startSet ? '✓ Start Set' : '1. Start'}
          </span>
          <span className={`rounded-full px-2 py-0.5 ${endSet ? 'bg-emerald-600 text-white' : 'bg-white border border-emerald-300 text-emerald-800'}`}>
            {endSet ? '✓ End Set' : '2. End'}
          </span>
        </div>
      </div>

      {/* Connection & Profile Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">CNC Machine Controller & HAL</div>
            <div className="text-xs text-slate-500">
              Web Serial API ({WebSerialClient.isSupported() ? 'Supported' : 'Use Chrome/Edge'}) or Virtual Simulator
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={toolpathConfig.machine_profile_id}
            onChange={(e) => setToolpathConfig({ machine_profile_id: e.target.value })}
            className="rounded-lg border border-slate-300 px-2.5 py-2 font-medium"
          >
            {machineProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={baudRate}
            onChange={(e) => setBaudRate(Number(e.target.value))}
            className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
          >
            {[9600, 57600, 115200, 250000].map((b) => (
              <option key={b} value={b}>
                {b} baud
              </option>
            ))}
          </select>

          {!telemetry.connected ? (
            <>
              <button
                onClick={handleConnectWebSerial}
                disabled={connecting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Wifi className="h-3.5 w-3.5" />
                <span>{connecting ? 'Connecting...' : 'Connect USB Serial'}</span>
              </button>
              <button
                onClick={handleConnectVirtual}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                <span>Virtual Simulator</span>
              </button>
            </>
          ) : (
            <button
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2 font-semibold text-red-700 hover:bg-red-100"
            >
              <WifiOff className="h-3.5 w-3.5" />
              <span>Disconnect</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowDumpGuide((s) => !s)}
            className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-semibold text-slate-700 hover:bg-slate-100"
          >
            {showDumpGuide ? 'Hide Nano Upload Guide' : 'Arduino Nano Code / Upload'}
          </button>
          <button
            type="button"
            onClick={() => setShowAltConnect((s) => !s)}
            className="rounded-xl border border-emerald-600 bg-emerald-50 px-3 py-2 font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            {showAltConnect ? 'Hide Bridge / Firebase' : 'Bridge & Firebase Live'}
          </button>
        </div>
      </div>

      {/* Alternative Connection Methods: Local Python Serial Bridge + Firebase Live Cloud + Arduino IDE */}
      {showAltConnect && (
        <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Alternative Connections: Local Python Bridge, Arduino IDE &amp; Firebase Live Movements
              </h3>
              <p className="text-[11px] text-slate-500">
                Arduino IDE is used to upload the firmware once (close Serial Monitor afterward). Then connect via USB Web Serial, Local Python Bridge, or Firebase Live.
              </p>
            </div>
            <a
              href="/api/bridge/script"
              download="nano_serial_bridge.py"
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
            >
              Download nano_serial_bridge.py
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Local Python Serial Bridge */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <div className="font-bold text-slate-900">Option A: Local Python Serial Bridge (Any Browser)</div>
              <p className="text-[11px] text-slate-600">
                Runs on your PC (`pip install pyserial websockets requests`), auto-detects CH340/Nano COM port, and streams live movements to this web app.
              </p>
              <code className="block rounded-lg bg-slate-900 text-emerald-300 px-2.5 py-1.5 font-mono text-[10px]">
                python nano_serial_bridge.py --baud {baudRate}
              </code>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={bridgeUrl}
                  onChange={(e) => setBridgeUrl(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={handleConnectLocalBridge}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                >
                  Connect Bridge
                </button>
              </div>
            </div>

            {/* Firebase Live Access & Telemetry */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <div className="font-bold text-slate-900">Option B: Firebase Realtime Live Movements</div>
              <p className="text-[11px] text-slate-600">
                Stream live X/Y/Z movements and control your Nano remotely from any phone/PC via Firebase RTDB (free Spark tier).
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="https://your-app-default-rtdb.firebaseio.com"
                  value={firebaseUrl}
                  onChange={(e) => setFirebaseUrl(e.target.value)}
                  className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
                <input
                  type="text"
                  placeholder="Device ID (nano-cnc-1)"
                  value={firebaseDeviceId}
                  onChange={(e) => setFirebaseDeviceId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
                <input
                  type="password"
                  placeholder="Optional DB Auth Token"
                  value={firebaseToken}
                  onChange={(e) => setFirebaseToken(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={firebaseMirrorEnabled}
                    onChange={(e) => setFirebaseMirrorEnabled(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  <span>Broadcast local USB live to Firebase</span>
                </label>
                <button
                  type="button"
                  onClick={handleConnectFirebaseRemote}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                >
                  Connect Firebase Live
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Arduino Nano Firmware Upload ("Dump") Guide */}
      {(showDumpGuide || (telemetry.connected && telemetry.connectionMode === 'web_serial' && !firmwareResponded)) && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-sm">
              Arduino Nano Firmware Setup (How to Dump / Upload Code Properly)
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href="/api/firmware/nano"
                download="cnc_pcb_nano.ino"
                className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
              >
                Download cnc_pcb_nano.ino
              </a>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const txt = await (await fetch('/api/firmware/nano')).text();
                    await navigator.clipboard.writeText(txt);
                    notify('success', 'Firmware Copied', 'Paste directly into Arduino IDE and click Upload.');
                  } catch {
                    notify('error', 'Copy failed', 'Use Download cnc_pcb_nano.ino instead.');
                  }
                }}
                className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
              >
                Copy .ino Code
              </button>
              {telemetry.connected && (
                <button
                  type="button"
                  onClick={() => void sendRawCommand('PING')}
                  className="rounded-lg border border-emerald-600 bg-white px-3 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  Test PING
                </button>
              )}
            </div>
          </div>
          <ol className="list-decimal pl-5 space-y-1 text-[11px] leading-relaxed">
            <li>
              <strong>Important:</strong> Click <strong>Disconnect</strong> above before uploading in Arduino IDE (Windows only allows one app on the COM port at a time).
            </li>
            <li>
              Open <code>cnc_pcb_nano.ino</code> in Arduino IDE → <strong>Tools → Board → Arduino Nano</strong>.
            </li>
            <li>
              Set <strong>Tools → Processor → ATmega328P (Old Bootloader)</strong> (most Nano clones use Old Bootloader; if upload fails, switch to <em>ATmega328P</em>).
            </li>
            <li>
              Select your COM port, click <strong>Upload</strong>, wait for &ldquo;Done uploading&rdquo;, then come back here at <strong>115200 baud</strong> and click <strong>Connect USB Serial</strong>.
            </li>
          </ol>
        </div>
      )}

      {/* Hardware Validation Alert */}
      {(!hwCheck.compatible || hwCheck.warnings.length > 0) && (
        <div
          className={`rounded-2xl border p-4 text-xs space-y-1 ${
            hwCheck.compatible ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Hardware & Driver Validation ({profile?.motor_type} + {profile?.driver_type})</span>
          </div>
          {hwCheck.errors.map((e, i) => (
            <p key={i} className="font-semibold">{e}</p>
          ))}
          {hwCheck.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Manual Setup First: Interactive Joystick + Servo Calibrator + Step Controls */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">1. Manual Setup &amp; Joystick</h2>
              <div className="font-mono text-[11px] text-slate-500">
                X:{telemetry.x.toFixed(1)} · Y:{telemetry.y.toFixed(1)} · Servo:{servoAngle}°
              </div>
            </div>
            <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setControlTab('joystick')}
                className={`rounded-md px-2.5 py-1 ${controlTab === 'joystick' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
              >
                Joystick
              </button>
              <button
                type="button"
                onClick={() => setControlTab('dpad')}
                className={`rounded-md px-2.5 py-1 ${controlTab === 'dpad' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
              >
                Step Buttons
              </button>
            </div>
          </div>

          {controlTab === 'joystick' ? (
            <JoystickControl
              disabled={!telemetry.connected || telemetry.status === 'RUNNING'}
              stepSizeMm={jogStep}
              onStepSizeChange={setJogStep}
              onJog={handleJog}
              servoAngle={servoAngle}
              penUpAngle={profile?.servo_pen_up_angle ?? 90}
              penDownAngle={profile?.servo_pen_down_angle ?? 30}
              onServoAngleChange={(ang) => {
                setServoAngle(ang);
                updateTelemetry({ servoAngle: ang });
                if (telemetry.connected) {
                  void sendRawCommand(profile?.controller === 'arduino_nano_custom' ? `PEN ANGLE ${ang}` : `M3 S${ang}`);
                }
              }}
              onSavePenUp={(ang) => void handleSaveServoAngle('up', ang)}
              onSavePenDown={(ang) => void handleSaveServoAngle('down', ang)}
            />
          ) : (
            <>
              {/* Step Increment Selector */}
              <div>
                <div className="text-[11px] font-semibold text-slate-500 mb-1.5">Step Increment (mm)</div>
                <div className="grid grid-cols-6 gap-1.5">
                  {JOG_STEPS.map((st) => (
                    <button
                      key={st}
                      onClick={() => setJogStep(st)}
                      className={`rounded-lg py-1.5 font-mono text-xs font-semibold border ${
                        jogStep === st
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {/* XY + Z Directional Pad */}
              <div className="grid grid-cols-4 gap-3 items-center pt-1">
                <div className="col-span-3 grid grid-cols-3 gap-2 max-w-[210px] mx-auto">
                  <div />
                  <button
                    onClick={() => handleJog(0, jogStep, 0)}
                    className="flex flex-col items-center justify-center rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-bold hover:bg-emerald-50 hover:border-emerald-300"
                  >
                    <ArrowUp className="h-4 w-4" />
                    <span>Y+</span>
                  </button>
                  <div />
                  <button
                    onClick={() => handleJog(-jogStep, 0, 0)}
                    className="flex flex-col items-center justify-center rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-bold hover:bg-emerald-50 hover:border-emerald-300"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span>X-</span>
                  </button>
                  <button
                    onClick={handleHome}
                    title={
                      limitSwitchEnabled
                        ? 'Home to physical limit switches (D11/D12)'
                        : 'Return to calibrated software origin (0,0) — no physical limit switches wired'
                    }
                    className="flex flex-col items-center justify-center rounded-xl border border-slate-300 bg-white py-2.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50"
                  >
                    <Home className="h-4 w-4" />
                    <span>Home</span>
                  </button>
                  <button
                    onClick={() => handleJog(jogStep, 0, 0)}
                    className="flex flex-col items-center justify-center rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-bold hover:bg-emerald-50 hover:border-emerald-300"
                  >
                    <ArrowRight className="h-4 w-4" />
                    <span>X+</span>
                  </button>
                  <div />
                  <button
                    onClick={() => handleJog(0, -jogStep, 0)}
                    className="flex flex-col items-center justify-center rounded-xl border border-slate-300 bg-slate-50 py-2.5 text-xs font-bold hover:bg-emerald-50 hover:border-emerald-300"
                  >
                    <ArrowDown className="h-4 w-4" />
                    <span>Y-</span>
                  </button>
                  <div />
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    onClick={() => handleJog(0, 0, jogStep)}
                    className="rounded-xl border border-slate-300 bg-slate-50 py-3 text-xs font-bold hover:bg-sky-50"
                  >
                    Z UP
                  </button>
                  <button
                    onClick={() => handleJog(0, 0, -jogStep)}
                    className="rounded-xl border border-slate-300 bg-slate-50 py-3 text-xs font-bold hover:bg-sky-50"
                  >
                    Z DOWN
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Speed & Pen Quick Buttons */}
          <div className="text-xs pt-2 border-t border-slate-100 space-y-2.5">
            <div>
              <label className="font-semibold text-slate-700">Jog Speed ({jogSpeed} mm/min)</label>
              <input
                type="range"
                min={100}
                max={2000}
                step={50}
                value={jogSpeed}
                onChange={(e) => setJogSpeed(Number(e.target.value))}
                className="mt-1 w-full accent-emerald-600"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => handlePenToggle(false)}
                className="flex-1 rounded-lg border border-slate-300 bg-white py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
              >
                Pen UP ({profile?.servo_pen_up_angle}°)
              </button>
              <button
                onClick={() => handlePenToggle(true)}
                className="flex-1 rounded-lg border border-emerald-600 bg-emerald-50 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                Pen DOWN ({profile?.servo_pen_down_angle}°)
              </button>
              <button
                onClick={handleSetOrigin}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>Set 0,0</span>
              </button>
            </div>
          </div>

          {/* Manual Coordinate Entry */}
          <div className="flex items-end gap-2 text-xs pt-2 border-t border-slate-100">
            <div className="flex-1">
              <label className="block font-semibold text-slate-600 mb-1">Go To X (mm)</label>
              <input
                type="number"
                value={manualX}
                onChange={(e) => setManualX(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div className="flex-1">
              <label className="block font-semibold text-slate-600 mb-1">Go To Y (mm)</label>
              <input
                type="number"
                value={manualY}
                onChange={(e) => setManualY(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>
            <button
              onClick={handleManualMove}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 font-semibold text-white hover:bg-slate-800"
            >
              Move
            </button>
          </div>

          {/* Motor Torque, Distance Calibration & Load Sense Auto-Return */}
          {profile?.controller === 'arduino_nano_custom' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5 text-xs">
              <div className="font-bold text-slate-900">Motor Torque, Travel Scale &amp; Auto-Return</div>
              <p className="text-[11px] text-slate-500 leading-snug">
                If motor moves only a short distance or stalls tight, raise <strong>Step Delay</strong> (2000–2800 µs) or adjust <strong>Steps/mm</strong> for your spool/pulley.
              </p>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">X &amp; Y Steps / mm</label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      value={stepsPerMm}
                      onChange={(e) => setStepsPerMm(e.target.value)}
                      title="X steps/mm"
                      className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                    />
                    <input
                      type="number"
                      value={stepsPerMmY}
                      onChange={(e) => setStepsPerMmY(e.target.value)}
                      title="Y steps/mm"
                      className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void sendRawCommand(
                          `SET_STEPS X${parseFloat(stepsPerMm) || 130} Y${parseFloat(stepsPerMmY) || 130}`
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold hover:bg-slate-100"
                    >
                      Set
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Torque Delay ({minStepDelayUs} µs)
                  </label>
                  <input
                    type="range"
                    min={1000}
                    max={3500}
                    step={100}
                    value={minStepDelayUs}
                    onChange={(e) => {
                      const d = Number(e.target.value);
                      setMinStepDelayUs(d);
                      void sendRawCommand(`SET_DELAY ${d}`);
                    }}
                    className="w-full accent-emerald-600 mt-1"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    X/Y Acceleration ({accelMmSec2} mm/s²)
                  </label>
                  <input
                    type="range"
                    min={5}
                    max={200}
                    step={5}
                    value={accelMmSec2}
                    onChange={(e) => {
                      const a = Number(e.target.value);
                      setAccelMmSec2(a);
                      void sendRawCommand(`SET_ACCEL A${a}`);
                    }}
                    className="w-full accent-emerald-600 mt-1"
                  />
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => void sendRawCommand(`SET_SPEED F${jogSpeed}`)}
                    className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Sync Speed ({jogSpeed} mm/min)
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={autoReleaseIdle}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setAutoReleaseIdle(next);
                    void sendRawCommand(`IDLE_RELEASE ${next ? 1 : 0}`);
                  }}
                  className="accent-emerald-600"
                />
                <span>Release motor coils when idle (prevents tight shaft &amp; heat)</span>
              </label>

              <div className="border-t border-slate-200 pt-2 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Load Sense &amp; Auto-Return (0,0)</span>
                  <button
                    type="button"
                    onClick={() => void sendRawCommand('CAL_LOAD')}
                    className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold hover:bg-slate-100"
                  >
                    Calibrate Idle
                  </button>
                </div>
                <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-1.5">
                  Requires current shunt / ACS712 on <strong>A0/A1</strong> or tension switch on <strong>D11/D12</strong>. Keep OFF if pins are unwired.
                </p>
                <div className="flex flex-wrap gap-3 text-[11px]">
                  <label className="flex items-center gap-1.5 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={loadSenseEnabled}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setLoadSenseEnabled(next);
                        void sendRawCommand(`LOAD_SENSE ${next ? 1 : 0}`);
                      }}
                      className="accent-emerald-600"
                    />
                    <span>Current Sense (A0/A1)</span>
                  </label>
                  <label className="flex items-center gap-1.5 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={limitSwitchEnabled}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setLimitSwitchEnabled(next);
                        void sendRawCommand(`LIMIT_SW ${next ? 1 : 0}`);
                      }}
                      className="accent-emerald-600"
                    />
                    <span>Tension / Limit Switch (D11/D12)</span>
                  </label>
                </div>
                {loadSenseEnabled && (
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-slate-600">Trip Delta ({loadThreshold}):</span>
                    <input
                      type="range"
                      min={20}
                      max={400}
                      step={10}
                      value={loadThreshold}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setLoadThreshold(v);
                        void sendRawCommand(`LOAD_THRESH ${v}`);
                      }}
                      className="flex-1 accent-emerald-600"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Visual CNC Bed + 0-to-End-Point Calibration + Job Execution */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          {/* 0 to End Point Calibration Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900">0 → End Point Setup (Identify Machine Limits)</h3>
                <p className="text-[11px] text-slate-500">
                  1. Jog to bottom-left &amp; click <strong>Set 0,0</strong> · 2. Jog to far top-right &amp; click <strong>Capture End Point</strong> · 3. Trace box with Pen UP
                </p>
              </div>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                Range: (0,0) → ({profile?.work_area_x}, {profile?.work_area_y}) mm
              </span>
            </div>

            {/* Coordinate Mode: mm vs Step Bounds (supports inverted/negative axes like X:-50..21950, Y:19750..-450) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800">Start &amp; End Coordinate System</span>
                <div className="flex rounded-lg border border-slate-300 bg-white p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setCoordMode('mm')}
                    className={`rounded-md px-2 py-0.5 ${coordMode === 'mm' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
                  >
                    Millimeters (mm)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoordMode('steps')}
                    className={`rounded-md px-2 py-0.5 ${coordMode === 'steps' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
                  >
                    Motor Steps (Start/End)
                  </button>
                </div>
              </div>

              {coordMode === 'steps' && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600">START X (steps)</label>
                      <input
                        type="number"
                        value={startBoundX}
                        onChange={(e) => setStartBoundX(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600">START Y (steps)</label>
                      <input
                        type="number"
                        value={startBoundY}
                        onChange={(e) => setStartBoundY(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600">END X (steps)</label>
                      <input
                        type="number"
                        value={endBoundX}
                        onChange={(e) => setEndBoundX(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600">END Y (steps)</label>
                      <input
                        type="number"
                        value={endBoundY}
                        onChange={(e) => setEndBoundY(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-slate-600">
                      Span: ΔX = {(parseInt(endBoundX, 10) || 0) - (parseInt(startBoundX, 10) || 0)} · ΔY ={' '}
                      {(parseInt(endBoundY, 10) || 0) - (parseInt(startBoundY, 10) || 0)} steps
                      {(parseInt(endBoundY, 10) || 0) < (parseInt(startBoundY, 10) || 0) ? ' (Y Inverted)' : ''}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {profile?.controller === 'arduino_nano_teaching' && telemetry.connectionMode === 'web_serial' && (
                        <button
                          type="button"
                          onClick={() => void syncTeachingStatusFromSerial()}
                          className="rounded-lg border border-emerald-600 bg-emerald-50 px-2 py-1 font-semibold text-emerald-700 hover:bg-emerald-100"
                        >
                          Read Nano EEPROM (STATUS)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setStartBoundX('21000');
                          setStartBoundY('-20000');
                          setEndBoundX('0');
                          setEndBoundY('0');
                          const spm = parseFloat(stepsPerMm) || 130;
                          void handleSaveEndPoint(Math.round(21000 / spm), Math.round(20000 / spm));
                          setStartSet(true);
                          setEndSet(true);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Load (21000,-20000)→(0,0)
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const sx0 = parseInt(startBoundX, 10) || 0;
                          const sy0 = parseInt(startBoundY, 10) || 0;
                          const sx1 = parseInt(endBoundX, 10) || 0;
                          const sy1 = parseInt(endBoundY, 10) || 0;
                          const spm = parseFloat(stepsPerMm) || 130;
                          const wMm = Math.max(10, Math.abs(sx1 - sx0) / spm);
                          const hMm = Math.max(10, Math.abs(sy1 - sy0) / spm);
                          if (telemetry.connected && profile?.controller === 'arduino_nano_custom') {
                            await sendRawCommand(`SET_STEP_POS X${sx0} Y${sy0}`);
                          }
                          await handleSaveEndPoint(wMm, hMm);
                          setStartSet(true);
                          setEndSet(true);
                        }}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                      >
                        Apply Step Bounds
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                <div className="font-bold text-emerald-800">Start Point (0, 0)</div>
                <div className="flex gap-1.5">
                  <button
                    onClick={handleSetOrigin}
                    className="flex-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                  >
                    Set 0,0 Here
                  </button>
                  <button
                    onClick={handleHome}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Go 0,0
                  </button>
                </div>
              </div>

              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-800">End Point (Max X, Max Y mm)</span>
                  <span className="font-mono text-[10px] text-slate-500">
                    Head: ({telemetry.x.toFixed(1)}, {telemetry.y.toFixed(1)})
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="number"
                    value={endPointX}
                    onChange={(e) => setEndPointX(e.target.value)}
                    className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                    title="End X (mm)"
                  />
                  <span className="text-slate-400">×</span>
                  <input
                    type="number"
                    value={endPointY}
                    onChange={(e) => setEndPointY(e.target.value)}
                    className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                    title="End Y (mm)"
                  />
                  <button
                    onClick={() => handleSaveEndPoint(parseFloat(endPointX), parseFloat(endPointY))}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Save
                  </button>
                  <button
                    onClick={async () => {
                      if (profile?.controller === 'arduino_nano_teaching') {
                        await sendRawCommand('END');
                        if (telemetry.connectionMode === 'web_serial') {
                          await syncTeachingStatusFromSerial().catch(() => {});
                        }
                        setEndSet(true);
                        notify('success', 'Saved END to EEPROM');
                        return;
                      }
                      void handleSaveEndPoint(telemetry.x, telemetry.y);
                    }}
                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                  >
                    {profile?.controller === 'arduino_nano_teaching' ? 'Save END (EEPROM)' : 'Use Current Pos'}
                  </button>
                  <button
                    onClick={async () => {
                      if (!profile) return;
                      if (profile.controller === 'arduino_nano_teaching') {
                        await sendRawCommand('GEND', 50000);
                        if (telemetry.connectionMode === 'web_serial') {
                          await syncTeachingStatusFromSerial().catch(() => {});
                        }
                        return;
                      }
                      await handlePenToggle(false);
                      const cmd =
                        profile.controller === 'arduino_nano_custom'
                          ? `MOVE X${profile.work_area_x.toFixed(2)} Y${profile.work_area_y.toFixed(2)} F${jogSpeed}`
                          : `G0 X${profile.work_area_x.toFixed(2)} Y${profile.work_area_y.toFixed(2)}`;
                      await sendRawCommand(cmd);
                      updateTelemetry({ x: profile.work_area_x, y: profile.work_area_y });
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Go End
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <button
                onClick={() => handleTraceBoundary('bed')}
                disabled={tracingBoundary}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <span>{tracingBoundary ? 'Tracing...' : 'Trace 0 → End Box (Pen UP)'}</span>
              </button>
              <button
                onClick={() => handleTraceBoundary('pcb')}
                disabled={tracingBoundary}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <span>Trace PCB Footprint (Pen UP)</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2 text-xs">
              <span className="font-bold text-slate-900">
                Live CNC Bed Representation (0,0 → {profile?.work_area_x} × {profile?.work_area_y} mm)
              </span>
              <span className="font-mono text-emerald-700 font-semibold">{telemetry.status}</span>
            </div>
            <canvas ref={bedCanvasRef} className="w-full h-56 rounded-xl border border-slate-200" />
          </div>

          {/* Pre-Flight Safety Confirmation & Execution Controls */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span>Pre-Job Safety Checklist &amp; Live Execution</span>
              </div>
              {currentProject && currentProject.pcb_width > 0 && (
                <button
                  type="button"
                  onClick={() => void handlePrepareGcodeForBed(true)}
                  className="rounded-lg border border-emerald-600 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  Auto-Fit Diagram to Machine Bed
                </button>
              )}
            </div>

            {gcodeValidation && !gcodeValidation.valid && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-800 flex flex-wrap items-center justify-between gap-2">
                <span>{gcodeValidation.errors[0]?.message || 'G-code exceeds machine bed bounds.'}</span>
                <button
                  type="button"
                  onClick={() => void handlePrepareGcodeForBed(true)}
                  className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                >
                  Fix &amp; Fit Now
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {[
                ['hardwareConfirmed', '1. Motor/Driver & Tool verified compatible'],
                ['calibrationConfirmed', '2. Machine axes calibrated & homed'],
                ['originConfirmed', '3. PCB clamped & (0,0) work origin set'],
                ['workspaceConfirmed', '4. G-code validated inside working area'],
              ].map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={(safetyChecks as any)[key]}
                    onChange={(e) => setSafetyChecks((s) => ({ ...s, [key]: e.target.checked }))}
                    className="accent-emerald-600"
                  />
                  <span className="text-slate-700 font-medium">{label}</span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                onClick={handleStartJob}
                disabled={telemetry.status === 'RUNNING'}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Start Manufacturing Job</span>
              </button>
              <button
                onClick={() => {
                  jobPauseRef.current = !jobPauseRef.current;
                  updateTelemetry({ status: jobPauseRef.current ? 'PAUSED' : 'RUNNING' });
                }}
                disabled={telemetry.status !== 'RUNNING' && telemetry.status !== 'PAUSED'}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>{telemetry.status === 'PAUSED' ? 'Resume' : 'Pause'}</span>
              </button>
              <button
                onClick={() => {
                  jobAbortRef.current = true;
                  if (profile) sendRawCommand(buildResetCommand(profile));
                  updateTelemetry({ status: 'IDLE', currentOperation: 'Reset', progressPercent: 0 });
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
              <button
                onClick={async () => {
                  jobAbortRef.current = true;
                  if (profile) {
                    const cmd = buildEstopCommand(profile);
                    if (telemetry.connectionMode === 'web_serial') {
                      await sharedSerialClient.sendEmergencyStop(cmd);
                      addSerialLog('tx', cmd);
                    } else {
                      await sendRawCommand(cmd);
                    }
                  }
                  updateTelemetry({ status: 'ESTOP', currentOperation: 'EMERGENCY STOP', penDown: false });
                }}
                className="ml-auto inline-flex items-center gap-1 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                <AlertOctagon className="h-3.5 w-3.5" />
                <span>Emergency Stop</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
