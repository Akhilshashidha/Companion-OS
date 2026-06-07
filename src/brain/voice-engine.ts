import { ChildProcess, spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';

const FORCE_FILE = path.join(os.tmpdir(), 'companion-voice-force.txt');

export type VoiceEngineCallbacks = {
  onWakeWord:    (charName: string) => void;
  onCommand:     (charName: string, text: string) => void;
  onTimeout:     (charName: string) => void;
  onNotAvailable: () => void;
};

export class VoiceEngine {
  private proc: ChildProcess | null = null;
  private awaitingChar = 'Sunny';

  constructor(private readonly cb: VoiceEngineCallbacks) {}

  start(): void {
    const scriptPath = path.join(__dirname, 'voice-worker.ps1');
    console.log('[voice-engine] launching', scriptPath);

    this.proc = spawn('powershell', [
      '-NonInteractive', '-NoProfile', '-ExecutionPolicy', 'Bypass',
      '-File', scriptPath,
    ], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let buf = '';
    this.proc.stdout?.on('data', (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) this.handleLine(line.trim());
    });

    this.proc.stderr?.on('data', (d: Buffer) => {
      const msg = d.toString().trim();
      if (msg) console.error('[voice-engine] ps err:', msg);
    });

    this.proc.on('error', (err) => {
      console.error('[voice-engine] spawn error:', err);
      this.cb.onNotAvailable();
    });

    this.proc.on('exit', (code) => {
      console.log('[voice-engine] worker exited code=', code);
      if (code !== 0 && code !== null) this.cb.onNotAvailable();
    });
  }

  forceListen(charName: string): void {
    try {
      fs.writeFileSync(FORCE_FILE, `force:${charName}`, 'utf8');
    } catch (err) {
      console.error('[voice-engine] forceListen write failed:', err);
    }
  }

  stop(): void {
    try { fs.unlinkSync(FORCE_FILE); } catch { /* ignore */ }
    if (this.proc) { this.proc.kill(); this.proc = null; }
  }

  private handleLine(line: string): void {
    if (!line) return;
    console.log('[voice-engine] <<', line);

    if (line.startsWith('READY:')) {
      console.log('[voice-engine] ready, passive wake-word listening active');

    } else if (line.startsWith('WAKE:')) {
      const text = line.slice(5).toLowerCase();
      const charName = /sinnu|sinny|sini/.test(text) ? 'Sinnu' : 'Sunny';
      this.awaitingChar = charName;
      this.cb.onWakeWord(charName);

    } else if (line.startsWith('COMMAND:')) {
      const text = line.slice(8).trim();
      this.cb.onCommand(this.awaitingChar, text);

    } else if (line.startsWith('TIMEOUT:')) {
      this.cb.onTimeout(this.awaitingChar);

    } else if (line.startsWith('ERROR:')) {
      console.error('[voice-engine] worker error:', line.slice(6));
      this.cb.onNotAvailable();
    }
  }
}
