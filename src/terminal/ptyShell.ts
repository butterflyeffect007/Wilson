import * as os from "node:os";
import * as pty from "node-pty";
import { EventEmitter } from "node:events";

export type PtySessionOptions = {
  shell?: string;
  cols?: number;
  rows?: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
};

export class WilsonPtySession extends EventEmitter {
  readonly id: string;
  private ptyProcess: pty.IPty | null = null;
  private buffer = "";
  private readonly maxBuffer = 512_000;

  constructor(id: string, private opts: PtySessionOptions = {}) {
    super();
    this.id = id;
  }

  start(): void {
    if (this.ptyProcess) return;
    const shell = this.opts.shell || (os.platform() === "win32" ? "powershell.exe" : process.env.SHELL || "bash");
    this.ptyProcess = pty.spawn(shell, [], {
      name: "xterm-256color",
      cols: this.opts.cols ?? 120,
      rows: this.opts.rows ?? 40,
      cwd: this.opts.cwd || process.env.HOME || process.cwd(),
      env: { ...process.env, ...this.opts.env, TERM: "xterm-256color" },
    });

    this.ptyProcess.onData((data) => {
      this.buffer = (this.buffer + data).slice(-this.maxBuffer);
      this.emit("data", data);
    });

    this.ptyProcess.onExit(({ exitCode, signal }) => {
      this.emit("exit", { exitCode, signal });
      this.ptyProcess = null;
    });
  }

  write(data: string): void {
    this.ptyProcess?.write(data);
  }

  writeLine(line: string): void {
    this.write(line.endsWith("\r") || line.endsWith("\n") ? line : line + "\r");
  }

  resize(cols: number, rows: number): void {
    this.ptyProcess?.resize(cols, rows);
  }

  read(clear = false): string {
    const out = this.buffer;
    if (clear) this.buffer = "";
    return out;
  }

  kill(signal = "SIGTERM"): void {
    this.ptyProcess?.kill(signal);
  }

  get pid(): number | undefined {
    return this.ptyProcess?.pid;
  }
}

export class WilsonPtyManager {
  private sessions = new Map<string, WilsonPtySession>();

  spawn(id: string, opts?: PtySessionOptions): WilsonPtySession {
    this.kill(id);
    const s = new WilsonPtySession(id, opts);
    s.start();
    this.sessions.set(id, s);
    return s;
  }

  get(id: string): WilsonPtySession | undefined {
    return this.sessions.get(id);
  }

  write(id: string, data: string): void {
    this.get(id)?.write(data);
  }

  writeLine(id: string, line: string): void {
    this.get(id)?.writeLine(line);
  }

  read(id: string, clear = false): string {
    return this.get(id)?.read(clear) ?? "";
  }

  resize(id: string, cols: number, rows: number): void {
    this.get(id)?.resize(cols, rows);
  }

  kill(id: string): void {
    const s = this.sessions.get(id);
    if (s) {
      s.kill();
      this.sessions.delete(id);
    }
  }

  list(): string[] {
    return [...this.sessions.keys()];
  }
}

export const wilsonPty = new WilsonPtyManager();
