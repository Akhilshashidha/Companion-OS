import { spawn, ChildProcess } from 'child_process';
import { BaseSession } from './base';
import { findBinary, processEnvironment } from '../shell-environment';
import { homedir } from 'os';
import { getProvider } from '../../shared/provider-meta';

let cachedBinary: string | null = null;

export class OpenCodeSession extends BaseSession {
  private proc: ChildProcess | null = null;
  private lineBuffer = '';
  private currentResponseText = '';

  start(): void {
    if (cachedBinary) {
      this.isRunning = true;
      this.callbacks.onSessionReady?.();
      return;
    }
    const home = homedir();
    findBinary('opencode', [`${home}/.local/bin/opencode`]).then((p) => {
      if (!p) {
        const msg = `OpenCode CLI not found.\n\n${getProvider('opencode').installInstructions}`;
        this.callbacks.onError?.(msg);
        this.history.push({ role: 'error', text: msg });
        return;
      }
      cachedBinary = p;
      this.isRunning = true;
      this.callbacks.onSessionReady?.();
    });
  }

  send(message: string): void {
    if (!cachedBinary) return;
    this.isBusy = true;
    this.currentResponseText = '';
    this.history.push({ role: 'user', text: message });
    this.lineBuffer = '';
    this.proc = spawn(cachedBinary, ['run', message, '--format', 'json'], {
      cwd: homedir(),
      env: processEnvironment(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.proc.stdout?.on('data', (d) => this.processOutput(d.toString()));
    this.proc.stderr?.on('data', (d) => this.callbacks.onError?.(d.toString()));
    this.proc.on('exit', () => {
      this.proc = null;
      if (this.currentResponseText) {
        this.history.push({ role: 'assistant', text: this.currentResponseText });
      }
      this.isBusy = false;
      this.callbacks.onTurnComplete?.();
    });
  }

  terminate(): void {
    this.proc?.kill();
    this.proc = null;
    this.isRunning = false;
    this.isBusy = false;
  }

  private processOutput(text: string): void {
    this.lineBuffer += text;
    let idx: number;
    while ((idx = this.lineBuffer.indexOf('\n')) >= 0) {
      const line = this.lineBuffer.slice(0, idx);
      this.lineBuffer = this.lineBuffer.slice(idx + 1);
      if (!line) continue;
      try {
        const json = JSON.parse(line) as Record<string, unknown>;
        const part = (json.part as Record<string, unknown>) || json;
        const t = part.text as string | undefined;
        if (t) {
          this.currentResponseText += t;
          this.callbacks.onText?.(t);
        }
      } catch {
        /* ignore */
      }
    }
  }
}
