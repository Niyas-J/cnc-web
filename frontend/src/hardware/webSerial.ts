/**
 * Web Serial API Manager for direct browser-to-CNC controller communication.
 * Handles clean stream teardown, already-open port recovery, and Nano DTR reset timing.
 */

export interface SerialPortInfoLabel {
  usbVendorId?: number;
  usbProductId?: number;
}

export class WebSerialClient {
  private port: any = null;
  private reader: ReadableStreamDefaultReader<string> | null = null;
  private writer: WritableStreamDefaultWriter<string> | null = null;
  private readablePipeDone: Promise<void> | null = null;
  private writablePipeDone: Promise<void> | null = null;
  private pipeAbort: AbortController | null = null;
  private reading = false;
  private lineBuffer = '';
  private pendingResolvers: Array<(line: string) => void> = [];

  public onLine: ((line: string) => void) | null = null;
  public onDisconnect: ((reason: string) => void) | null = null;

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  isConnected(): boolean {
    return Boolean(this.port && this.writer && this.reading);
  }

  async connect(baudRate = 115200): Promise<SerialPortInfoLabel> {
    if (!WebSerialClient.isSupported()) {
      throw new Error('Web Serial API is not supported in this browser. Use Chrome or Edge over localhost/HTTPS.');
    }

    // Always tear down any prior session in this tab before opening a new one
    await this.disconnect();

    const navSerial = (navigator as any).serial;
    const selectedPort = await navSerial.requestPort();

    // If the browser returned a SerialPort instance that is still open from an interrupted attempt,
    // close it cleanly (if unlocked) or reuse its open streams safely.
    if (selectedPort.readable || selectedPort.writable) {
      const canClose = !selectedPort.readable?.locked && !selectedPort.writable?.locked;
      if (canClose) {
        try {
          await selectedPort.close();
        } catch {
          // If close fails, we will attempt to attach or report clearly below
        }
      }
    }

    if (!selectedPort.readable && !selectedPort.writable) {
      try {
        await selectedPort.open({ baudRate });
      } catch (err: any) {
        const msg = String(err?.message || err);
        if (msg.toLowerCase().includes('already open')) {
          if (selectedPort.readable?.locked || selectedPort.writable?.locked) {
            throw new Error(
              'This serial port is locked by an earlier connection in this tab. Refresh the page once to release it.'
            );
          }
          // Otherwise port is already open & unlocked — continue attaching streams below
        } else if (msg.toLowerCase().includes('failed to open')) {
          throw new Error(
            'Could not open COM port. Close Arduino IDE Serial Monitor or any other app using the port and retry.'
          );
        } else {
          throw err;
        }
      }
    } else if (selectedPort.readable?.locked || selectedPort.writable?.locked) {
      throw new Error(
        'Selected serial port is already open and locked. Refresh the browser tab or unplug/replug USB and try again.'
      );
    }

    this.port = selectedPort;
    this.lineBuffer = '';
    this.pendingResolvers = [];

    const abortController = new AbortController();
    this.pipeAbort = abortController;

    const textEncoder = new TextEncoderStream();
    this.writablePipeDone = textEncoder.readable.pipeTo(this.port.writable).catch(() => {});
    this.writer = textEncoder.writable.getWriter();

    const textDecoder = new TextDecoderStream();
    this.readablePipeDone = this.port.readable
      .pipeTo(textDecoder.writable, { signal: abortController.signal })
      .catch(() => {});
    this.reader = textDecoder.readable.getReader();

    this.reading = true;
    this.readLoop();

    const info = this.port.getInfo ? this.port.getInfo() : {};
    return info;
  }

  private async readLoop(): Promise<void> {
    if (!this.reader) return;
    try {
      while (this.reading) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          this.lineBuffer += value;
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

  async waitForBootOrLine(timeoutMs = 2200): Promise<string | null> {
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

  async sendCommand(cmd: string, waitAck = true, timeoutMs = 6000): Promise<string> {
    if (!this.writer) throw new Error('Serial port is not connected.');
    await this.writer.write(`${cmd.trim()}\n`);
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
  }

  async disconnect(): Promise<void> {
    this.reading = false;

    for (const r of this.pendingResolvers) {
      try {
        r('DISCONNECTED');
      } catch {
        // ignore
      }
    }
    this.pendingResolvers = [];

    try {
      this.pipeAbort?.abort();
    } catch {
      // ignore
    }

    try {
      await this.reader?.cancel();
    } catch {
      // ignore
    }
    try {
      this.reader?.releaseLock();
    } catch {
      // ignore
    }

    try {
      await this.writer?.close();
    } catch {
      // ignore
    }
    try {
      this.writer?.releaseLock();
    } catch {
      // ignore
    }

    await Promise.allSettled([
      this.readablePipeDone || Promise.resolve(),
      this.writablePipeDone || Promise.resolve(),
    ]);

    try {
      if (this.port && (this.port.readable || this.port.writable)) {
        await this.port.close();
      }
    } catch {
      // ignore
    }

    this.pipeAbort = null;
    this.readablePipeDone = null;
    this.writablePipeDone = null;
    this.reader = null;
    this.writer = null;
    this.port = null;
  }
}
