/**
 * Web Serial API Manager for direct browser-to-CNC controller communication.
 */

export interface SerialPortInfoLabel {
  usbVendorId?: number;
  usbProductId?: number;
}

export class WebSerialClient {
  private port: any = null;
  private reader: ReadableStreamDefaultReader<string> | null = null;
  private writer: WritableStreamDefaultWriter<string> | null = null;
  private reading = false;
  private lineBuffer = '';
  private pendingResolvers: Array<(line: string) => void> = [];

  public onLine: ((line: string) => void) | null = null;
  public onDisconnect: ((reason: string) => void) | null = null;

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  async connect(baudRate = 115200): Promise<SerialPortInfoLabel> {
    if (!WebSerialClient.isSupported()) {
      throw new Error('Web Serial API is not supported in this browser. Use Chrome or Edge over localhost/HTTPS.');
    }
    const navSerial = (navigator as any).serial;
    this.port = await navSerial.requestPort();
    await this.port.open({ baudRate });

    const textEncoder = new TextEncoderStream();
    textEncoder.readable.pipeTo(this.port.writable);
    this.writer = textEncoder.writable.getWriter();

    const textDecoder = new TextDecoderStream();
    this.port.readable.pipeTo(textDecoder.writable);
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
    try {
      await this.reader?.cancel();
      this.reader?.releaseLock();
    } catch {
      // ignore
    }
    try {
      await this.writer?.close();
      this.writer?.releaseLock();
    } catch {
      // ignore
    }
    try {
      await this.port?.close();
    } catch {
      // ignore
    }
    this.reader = null;
    this.writer = null;
    this.port = null;
  }
}
