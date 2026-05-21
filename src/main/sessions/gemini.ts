import { spawn, ChildProcess } from 'child_process';
import { BaseSession } from './base';
import { findBinary, processEnvironment } from '../shell-environment';
import { homedir } from 'os';
import path from 'path';
import { getProvider } from '../../shared/provider-meta';

let cachedBinary: string | null = null;

export class GeminiSession extends BaseSession {
  private proc: ChildProcess | null = null;
  private lineBuffer = '';
  private isFirstTurn = true;

  start(): void {
    if (cachedBinary) {
      this.isRunning = true;
      this.callbacks.onSessionReady?.();
      return;
    }
    const home = homedir();
    findBinary('gemini', [`${home}/.local/bin/gemini`, `${home}/.npm-global/bin/gemini`]).then((p) => {
      if (!p) {
        const msg = `Gemini CLI not found.\n\n${getProvider('gemini').installInstructions}`;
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
    const args = this.isFirstTurn
      ? ['--yolo', '-p', message]
      : ['--yolo', '--resume', 'latest', '-p', message];
    let collected = '';
    this.proc = spawn(cachedBinary, args, {
      cwd: homedir(),
      env: processEnvironment([
        path.join(homedir(), '.npm-global', 'bin'),
        path.join(homedir(), '.local', 'bin'),
      ]),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.proc.stdout?.on('data', (d) => {
      collected += d.toString();
      this.processOutput(d.toString());
    });
    this.proc.stderr?.on('data', (d) => this.callbacks.onError?.(d.toString()));
    this.proc.on('exit', () => {
      this.proc = null;
      const text = collected.trim();
      if (text && !this.history.some((m) => m.role === 'assistant' && m.text === text)) {
        this.history.push({ role: 'assistant', text });
        this.callbacks.onText?.(text);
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
      if (!line.startsWith('{')) continue;
      try {
        const json = JSON.parse(line) as Record<string, unknown>;
        const response = json.response as string | undefined;
        if (response) {
          this.callbacks.onText?.(response);
        }
      } catch {
        /* ignore */
      }
    }
  }
}
