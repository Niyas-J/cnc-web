/**
 * Optional Firebase Realtime Database REST + Server-Sent Events (SSE) Live Sync.
 * Enables live movement telemetry streaming and remote CNC control from any device
 * using a standard Firebase RTDB URL (works on Firebase Spark free tier).
 */

export interface FirebaseConfig {
  databaseUrl: string;
  deviceId: string;
  authToken?: string;
}

export interface FirebaseLiveTelemetry {
  x: number;
  y: number;
  z: number;
  sx?: number;
  sy?: number;
  penDown: boolean;
  servoAngle: number;
  status: string;
  currentOperation: string;
  progressPercent: number;
  lastLine?: string;
  updatedAt: number;
}

function buildUrl(cfg: FirebaseConfig, path: string): string {
  const base = cfg.databaseUrl.trim().replace(/\/+$/, '');
  const dev = encodeURIComponent(cfg.deviceId.trim() || 'nano-cnc-1');
  const qs = cfg.authToken?.trim() ? `?auth=${encodeURIComponent(cfg.authToken.trim())}` : '';
  return `${base}/cnc_machines/${dev}/${path}.json${qs}`;
}

export async function testFirebaseConnection(cfg: FirebaseConfig): Promise<boolean> {
  const url = buildUrl(cfg, 'telemetry');
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Firebase responded HTTP ${res.status}. Check RTDB URL and database rules/auth token.`);
  }
  return true;
}

export async function publishFirebaseTelemetry(
  cfg: FirebaseConfig,
  telemetry: FirebaseLiveTelemetry
): Promise<void> {
  const url = buildUrl(cfg, 'telemetry');
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...telemetry, updatedAt: Date.now() }),
  });
  if (!res.ok) {
    throw new Error(`Firebase write error HTTP ${res.status}`);
  }
}

export async function sendFirebaseCommand(cfg: FirebaseConfig, cmd: string): Promise<void> {
  const url = buildUrl(cfg, 'commands');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cmd: cmd.trim(), ts: Date.now() }),
  });
  if (!res.ok) {
    throw new Error(`Firebase command send failed HTTP ${res.status}`);
  }
}

export function subscribeFirebaseTelemetry(
  cfg: FirebaseConfig,
  onData: (data: Partial<FirebaseLiveTelemetry>) => void,
  onError?: (err: string) => void
): () => void {
  const url = buildUrl(cfg, 'telemetry');
  const es = new EventSource(url);

  const handleEvt = (ev: MessageEvent) => {
    try {
      const parsed = JSON.parse(ev.data);
      const payload = parsed?.data ?? parsed;
      if (payload && typeof payload === 'object') {
        onData(payload);
      }
    } catch {
      // ignore heartbeat/null
    }
  };

  es.addEventListener('put', handleEvt);
  es.addEventListener('patch', handleEvt);
  es.onerror = () => {
    onError?.('Firebase live stream interrupted (retrying automatically).');
  };

  return () => {
    es.close();
  };
}
