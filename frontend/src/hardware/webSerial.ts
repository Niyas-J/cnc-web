/**
 * Web Serial API Manager for direct browser-to-CNC controller communication.
 * Uses direct Uint8Array reader/writer (no pipeTo) so stream locks release cleanly
 * and ports never get wedged as "already open".
 */

export interface SerialPortInfoLabel {
  usbVendorId?: number;
  usbProductId?: number;
}

export class WebSerialClient {
  private port: any = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private encoder = new TextEncoder();
  private decoder = new TextDecoder();
  private reading = false;
  private lineBuffer = '';
  private pendingResolvers: Array<(line: string) => void> = [];
  private commandQueue: Promise<any> = Promise.resolve();
  private queueGeneration = 0;

  public onLine: ((line: string) => void) | null = null;
  public onDisconnect: ((reason: string) => void) | null = null;

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  isConnected(): boolean {
    return Boolean(this.port && this.writer && this.reading);
  }

  private async closeAnyStaleGrantedPorts(targetPort?: any): Promise<void> {
    try {
      const navSerial = (navigator as any).serial;
      if (!navSerial?.getPorts) return;
      const ports: any[] = await navSerial.getPorts();
      for (const p of ports) {
        if (targetPort && p !== targetPort) continue;
        if (p.readable || p.writable) {
          const unlocked = !p.readable?.locked && !p.writable?.locked;
          if (unlocked) {
            try {
              await p.close();
            } catch {
              // ignore
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  async connect(baudRate = 115200): Promise<SerialPortInfoLabel> {
    if (!WebSerialClient.isSupported()) {
      throw new Error('Web Serial API is not supported in this browser. Use Chrome or Edge over localhost/HTTPS.');
    }

    // Tear down any existing client connection cleanly first
    await this.disconnect();

    const navSerial = (navigator as any).serial;
    const selectedPort = await navSerial.requestPort();

    // If the browser returned a port still open from an earlier interrupted attempt, close it first
    await this.closeAnyStaleGrantedPorts(selectedPort);

    if (selectedPort.readable || selectedPort.writable) {
      if (selectedPort.readable?.locked || selectedPort.writable?.locked) {
        throw new Error(
          'This serial port is still locked by an earlier session in this browser tab. Reload the tab once (Ctrl+R) and click Connect again.'
        );
      }
      // Port is open and unlocked; attach directly without calling open()
    } else {
      try {
        await selectedPort.open({ baudRate });
      } catch (err: any) {
        const msg = String(err?.message || err);
        if (msg.toLowerCase().includes('already open')) {
          if (selectedPort.readable?.locked || selectedPort.writable?.locked) {
            throw new Error(
              'This serial port is already open and locked in this tab. Reload the page (Ctrl+R) and reconnect.'
            );
          }
          // Otherwise port is already open and unlocked; proceed to acquire reader/writer
        } else if (msg.toLowerCase().includes('failed to open')) {
          throw new Error(
            'Could not open COM port. Close Arduino IDE Serial Monitor or any other app using this port and retry.'
          );
        } else {
          throw err;
        }
      }
    }

    if (!selectedPort.readable || !selectedPort.writable) {
      throw new Error('Serial port opened without readable/writable streams. Replug USB and try again.');
    }

    this.port = selectedPort;
    this.lineBuffer = '';
    this.pendingResolvers = [];
    this.decoder = new TextDecoder();

    // Assert DTR/RTS so CH340/FTDI Arduino Nano clones communicate cleanly
    try {
      if (this.port.setSignals) {
        await this.port.setSignals({ dataTerminalReady: true, requestToSend: true });
      }
    } catch {
      // Ignore if driver doesn't support explicit signal control
    }

    this.writer = this.port.writable.getWriter();
    this.reader = this.port.readable.getReader();

    this.reading = true;
    this.readLoop();

    const info = this.port.getInfo ? this.port.getInfo() : {};
    return info;
  }

  async reopenAtBaud(baudRate: number): Promise<void> {
    if (!this.port) throw new Error('No serial port selected.');
    const existingPort = this.port;
    this.reading = false;
    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch {
        // ignore
      }
      try {
        this.reader.releaseLock();
      } catch {
        // ignore
      }
      this.reader = null;
    }
    if (this.writer) {
      try {
        this.writer.releaseLock();
      } catch {
        // ignore
      }
      this.writer = null;
    }
    try {
      await existingPort.close();
    } catch {
      // ignore
    }
    await existingPort.open({ baudRate });
    try {
      if (existingPort.setSignals) {
        await existingPort.setSignals({ dataTerminalReady: true, requestToSend: true });
      }
    } catch {
      // ignore
    }
    this.port = existingPort;
    this.lineBuffer = '';
    this.pendingResolvers = [];
    this.decoder = new TextDecoder();
    this.writer = this.port.writable.getWriter();
    this.reader = this.port.readable.getReader();
    this.reading = true;
    this.readLoop();
  }

  private async readLoop(): Promise<void> {
    if (!this.reader) return;
    try {
      while (this.reading) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value && value.length > 0) {
          this.lineBuffer += this.decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = this.lineBuffer.indexOf('\n')) >= 0) {
            const line = this.lineBuffer.slice(0, idx).replace(/\r/g, '').trim();
            this.lineBuffer = this.lineBuffer.slice(idx + 1);
            if (line) {
              this.onLine?.(line);
              const resolver = this.pendingResolvers.shift();
              if (resolver) resolver(line);
            }
          }
        }
      }
    } catch (err: any) {
      if (this.reading) {
        this.reading = false;
        this.onDisconnect?.(err?.message || 'Serial connection lost');
      }
    }
  }

  async waitForBootOrLine(timeoutMs = 2000): Promise<string | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const idx = this.pendingResolvers.indexOf(onLine);
        if (idx >= 0) this.pendingResolvers.splice(idx, 1);
        resolve(null);
      }, timeoutMs);

      const onLine = (line: string) => {
        clearTimeout(timer);
        resolve(line);
      };
      this.pendingResolvers.push(onLine);
    });
  }

  async sendAndCollectLines(cmd: string, idleTimeoutMs = 450, maxWaitMs = 3000): Promise<string[]> {
    if (!this.writer) throw new Error('Serial port is not connected.');
    const lines: string[] = [];
    const prevOnLine = this.onLine;
    let idleTimer: any = null;

    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(maxTimer);
        clearTimeout(idleTimer);
        this.onLine = prevOnLine;
        resolve(lines);
      };

      const maxTimer = setTimeout(finish, maxWaitMs);
      idleTimer = setTimeout(finish, maxWaitMs);

      this.onLine = (line: string) => {
        prevOnLine?.(line);
        lines.push(line);
        clearTimeout(idleTimer);
        idleTimer = setTimeout(finish, idleTimeoutMs);
      };

      const payload = this.encoder.encode(`${cmd.trim()}\n`);
      this.writer!.write(payload).catch((err) => {
        if (!settled) {
          settled = true;
          clearTimeout(maxTimer);
          clearTimeout(idleTimer);
          this.onLine = prevOnLine;
          reject(err);
        }
      });
    });
  }

  async sendCommand(cmd: string, waitAck = true, timeoutMs = 6000): Promise<string> {
    if (!this.writer) throw new Error('Serial port is not connected.');
    const myGen = this.queueGeneration;

    // Serialize all non-emergency commands through an async mutex so commands never overlap on the wire
    const run = async (): Promise<string> => {
      if (myGen !== this.queueGeneration) {
        throw new Error('Command cancelled due to emergency stop or disconnect.');
      }
      if (!this.writer) throw new Error('Serial port is not connected.');
      const payload = this.encoder.encode(`${cmd.trim()}\n`);
      await this.writer.write(payload);
      if (!waitAck) return 'SENT';

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = this.pendingResolvers.indexOf(onResp);
          if (idx >= 0) this.pendingResolvers.splice(idx, 1);
          reject(new Error(`Controller timeout waiting for response to: ${cmd}`));
        }, timeoutMs);

        const onResp = (line: string) => {
          clearTimeout(timer);
          resolve(line);
        };
        this.pendingResolvers.push(onResp);
      });
    };

    const next = this.commandQueue.then(run, run);
    this.commandQueue = next.catch(() => {});
    return next;
  }

  async sendEmergencyStop(stopCmd = 'STOP'): Promise<void> {
    // Invalidate queued commands immediately and transmit STOP directly
    this.queueGeneration++;
    for (const r of this.pendingResolvers) {
      try {
        r('ERROR ABORTED_BY_ESTOP');
      } catch {
        // ignore
      }
    }
    this.pendingResolvers = [];
    if (this.writer) {
      await this.writer.write(this.encoder.encode(`${stopCmd.trim()}\n`));
    }
  }

  async disconnect(): Promise<void> {
    this.reading = false;
    this.queueGeneration++;
    this.commandQueue = Promise.resolve();

    for (const r of this.pendingResolvers) {
      try {
        r('DISCONNECTED');
      } catch {
        // ignore
      }
    }
    this.pendingResolvers = [];

    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch {
        // ignore
      }
      try {
        this.reader.releaseLock();
      } catch {
        // ignore
      }
      this.reader = null;
    }

    if (this.writer) {
      try {
        this.writer.releaseLock();
      } catch {
        // ignore
      }
      this.writer = null;
    }

    if (this.port) {
      try {
        if (this.port.readable || this.port.writable) {
          await this.port.close();
        }
      } catch {
        // ignore
      }
      this.port = null;
    }
  }
}
