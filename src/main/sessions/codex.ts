import { spawn, ChildProcess } from 'child_process';
import { BaseSession } from './base';
import { findBinary, processEnvironment } from '../shell-environment';
import { homedir } from 'os';
import path from 'path';
import type { AgentMessage } from '../../shared/types';
import { getProvider } from '../../shared/provider-meta';

let cachedBinary: string | null = null;

export class CodexSession extends BaseSession {
  private proc: ChildProcess | null = null;
  private lineBuffer = '';

  start(): void {
    if (cachedBinary) {
      this.isRunning = true;
      this.callbacks.onSessionReady?.();
      return;
    }
    const home = homedir();
    findBinary('codex', [`${home}/.local/bin/codex`, `${home}/.npm-global/bin/codex`]).then((p) => {
      if (!p) {
        const msg = `Codex CLI not found.\n\n${getProvider('codex').installInstructions}`;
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
    const prompt = buildPrompt(this.history.slice(0, -1), message);
    this.proc = spawn(
      cachedBinary,
      ['exec', '--json', '--full-auto', '--skip-git-repo-check', prompt],
      {
        cwd: homedir(),
        env: processEnvironment([path.join(homedir(), '.npm-global', 'bin')]),
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    this.proc.stdout?.on('data', (d) => this.processOutput(d.toString()));
    this.proc.stderr?.on('data', (d) => this.callbacks.onError?.(d.toString()));
    this.proc.on('exit', () => {
      this.proc = null;
      if (this.isBusy) {
        this.isBusy = false;
        this.callbacks.onTurnComplete?.();
      }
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
      if (line) this.parseLine(line);
    }
  }

  private parseLine(line: string): void {
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(line);
    } catch {
      return;
    }
    const type = (json.type as string) || '';
    switch (type) {
      case 'item.started': {
        const item = json.item as Record<string, unknown>;
        if (item?.type === 'command_execution') {
          const command = String(item.command ?? '');
          this.history.push({ role: 'toolUse', text: `Bash: ${command}` });
          this.callbacks.onToolUse?.('Bash', { command });
        }
        break;
      }
      case 'item.completed': {
        const item = json.item as Record<string, unknown>;
        if (item?.type === 'agent_message') {
          const text = String(item.text ?? '');
          if (text) {
            this.history.push({ role: 'assistant', text });
            this.callbacks.onText?.(text);
          }
        } else if (item?.type === 'command_execution') {
          const isError = item.status === 'failed';
          const command = String(item.command ?? '');
          const summary = command.slice(0, 80) || String(item.status ?? '');
          this.history.push({ role: 'toolResult', text: isError ? `ERROR: ${summary}` : summary });
          this.callbacks.onToolResult?.(summary, isError);
        }
        break;
      }
      case 'turn.completed':
        this.isBusy = false;
        this.callbacks.onTurnComplete?.();
        break;
      case 'turn.failed':
      case 'error':
        this.isBusy = false;
        const msg = String(json.message ?? json.error ?? 'Turn failed');
        this.callbacks.onError?.(msg);
        this.callbacks.onTurnComplete?.();
        break;
    }
  }
}

function buildPrompt(prior: AgentMessage[], latest: string): string {
  if (!prior.length) return latest;
  const parts = prior.map((m) => {
    switch (m.role) {
      case 'user':
        return `User: ${m.text}`;
      case 'assistant':
        return `Assistant: ${m.text}`;
      case 'toolUse':
        return `Tool: ${m.text}`;
      case 'toolResult':
        return `Tool result: ${m.text}`;
      default:
        return `Error: ${m.text}`;
    }
  });
  return `Conversation so far (for context; respond only to the follow-up):\n\n${parts.join('\n\n')}\n\n---\n\nUser (follow-up): ${latest}`;
}
