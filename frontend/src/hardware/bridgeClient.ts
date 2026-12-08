/**
 * WebSocket client for CNC PCB Studio Local Python Serial Bridge (ws://127.0.0.1:8765).
 * Works in any browser (Chrome, Firefox, Edge, Safari) and bypasses Web Serial quirks.
 */

export class LocalBridgeClient {
  private ws: WebSocket | null = null;
  private reqCounter = 0;
  private pending = new Map<number, { resolve: (v: string) => void; reject: (e: Error) => void; timer: number }>();

  public onLine: ((line: string) => void) | null = null;
  public onTelemetry: ((t: Record<string, any>) => void) | null = null;
  public onDisconnect: ((reason: string) => void) | null = null;

  connect(url = 'ws://127.0.0.1:8765'): Promise<Record<string, any>> {
    return new Promise((resolve, reject) => {
      this.disconnect();
      let settled = false;
      const ws = new WebSocket(url);
      this.ws = ws;

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(
            new Error(
              `Could not reach Local Bridge at ${url}. Run "python nano_serial_bridge.py" on your PC first.`
            )
          );
        }
      }, 3500);

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'hello') {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(msg.telemetry || {});
            }
          } else if (msg.type === 'serial_rx') {
            if (msg.line) this.onLine?.(msg.line);
            if (msg.telemetry) this.onTelemetry?.(msg.telemetry);
          } else if (msg.type === 'status' && msg.telemetry) {
            this.onTelemetry?.(msg.telemetry);
          } else if (msg.type === 'ack') {
            if (msg.telemetry) this.onTelemetry?.(msg.telemetry);
            const item = this.pending.get(msg.reqId);
            if (item) {
              clearTimeout(item.timer);
              this.pending.delete(msg.reqId);
              item.resolve(msg.resp || 'OK');
            }
          } else if (msg.type === 'error') {
            const item = this.pending.get(msg.reqId);
            if (item) {
              clearTimeout(item.timer);
              this.pending.delete(msg.reqId);
              item.reject(new Error(msg.error || 'Bridge error'));
            }
          }
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`WebSocket connection failed to ${url}`));
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          if (settled) {
            this.onDisconnect?.('Local bridge closed');
          }
        }
      };
    });
  }

  sendCommand(cmd: string, timeoutMs = 10000): Promise<string> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Local bridge WebSocket is not connected.'));
    }
    const reqId = ++this.reqCounter;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`Bridge timeout waiting for: ${cmd}`));
      }, timeoutMs);
      this.pending.set(reqId, { resolve, reject, timer });
      this.ws!.send(JSON.stringify({ type: 'cmd', reqId, cmd }));
    });
  }

  disconnect(): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('Disconnected'));
    }
    this.pending.clear();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

export const sharedBridgeClient = new LocalBridgeClient();
