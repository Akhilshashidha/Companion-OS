import { spawn, ChildProcess } from 'child_process';
import { BaseSession } from './base';
import { findBinary, processEnvironment } from '../shell-environment';
import { homedir } from 'os';
import path from 'path';
import { getProvider } from '../../shared/provider-meta';

let cachedBinary: string | null = null;

export class CopilotSession extends BaseSession {
  private proc: ChildProcess | null = null;
  private lineBuffer = '';
  private isFirstTurn = true;
  private useJson = true;

  start(): void {
    if (cachedBinary) {
      this.isRunning = true;
      this.callbacks.onSessionReady?.();
      return;
    }
    const home = homedir();
    findBinary('copilot', [`${home}/.local/bin/copilot`, `${home}/.npm-global/bin/copilot`]).then((p) => {
      if (!p) {
        const msg = `Copilot CLI not found.\n\n${getProvider('copilot').installInstructions}`;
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
    this.history.push({ role: 'user', text: message });
    this.lineBuffer = '';
    const args: string[] = [];
    if (!this.isFirstTurn) args.push('--continue');
    args.push('-p', message);
    if (this.useJson) args.push('--output-format', 'json');
    else args.push('-s');
    args.push('--allow-all');

    let plain = '';
    this.proc = spawn(cachedBinary, args, {
      cwd: homedir(),
      env: processEnvironment([path.join(homedir(), '.npm-global', 'bin')]),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.proc.stdout?.on('data', (d) => {
      const t = d.toString();
      if (this.useJson) this.processOutput(t);
      else plain += t;
    });
    this.proc.stderr?.on('data', (d) => this.callbacks.onError?.(d.toString()));
    this.proc.on('exit', () => {
      this.proc = null;
      if (!this.useJson) {
        const text = plain.trim();
        if (text) {
          this.history.push({ role: 'assistant', text });
          this.callbacks.onText?.(text);
        }
      }
      this.isBusy = false;
      this.isFirstTurn = false;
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
        const content = json.content as string | undefined;
        if (content) {
          this.history.push({ role: 'assistant', text: content });
          this.callbacks.onText?.(content);
        }
      } catch {
        /* plain line */
      }
    }
  }
}
