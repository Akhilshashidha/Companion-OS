import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import { BaseSession } from './base';
import { findBinary, processEnvironment } from '../shell-environment';
import { homedir } from 'os';
import { getProvider } from '../../shared/provider-meta';

let cachedBinary: string | null = null;

export class ClaudeSession extends BaseSession {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private lineBuffer = '';
  private currentResponseText = '';
  private pending: string[] = [];

  start(): void {
    if (cachedBinary) {
      this.launch(cachedBinary);
      return;
    }
    const home = homedir();
    findBinary('claude', [
      `${home}/.local/bin/claude`,
      `${home}/.claude/local/bin/claude`,
    ]).then((path) => {
      if (!path) {
        const msg = `Claude CLI not found.\n\n${getProvider('claude').installInstructions}`;
        this.callbacks.onError?.(msg);
        this.history.push({ role: 'error', text: msg });
        return;
      }
      cachedBinary = path;
      this.launch(path);
    });
  }

  private launch(binaryPath: string): void {
    this.proc = spawn(
      binaryPath,
      ['-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--dangerously-skip-permissions'],
      { cwd: homedir(), env: processEnvironment(), stdio: ['pipe', 'pipe', 'pipe'] }
    );
    this.isRunning = true;
    this.proc.stdout.on('data', (d) => this.processOutput(d.toString()));
    this.proc.stderr.on('data', (d) => this.callbacks.onError?.(d.toString()));
    this.proc.on('exit', () => {
      this.isRunning = false;
      this.isBusy = false;
      this.callbacks.onProcessExit?.();
    });
    for (const m of this.pending) this.writeMessage(m);
    this.pending = [];
  }

  send(message: string): void {
    if (!this.isRunning || !this.proc?.stdin.writable) {
      this.pending.push(message);
      return;
    }
    this.writeMessage(message);
  }

  private writeMessage(message: string): void {
    this.isBusy = true;
    this.currentResponseText = '';
    this.history.push({ role: 'user', text: message });
    const payload = { type: 'user', message: { role: 'user', content: message } };
    this.proc?.stdin.write(JSON.stringify(payload) + '\n');
  }

  terminate(): void {
    this.proc?.kill();
    this.proc = null;
    this.isRunning = false;
    this.isBusy = false;
    this.pending = [];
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
      case 'system':
        if ((json.subtype as string) === 'init') this.callbacks.onSessionReady?.();
        break;
      case 'assistant': {
        const message = json.message as Record<string, unknown>;
        const content = (message?.content as Record<string, unknown>[]) || [];
        for (const block of content) {
          if (block.type === 'text' && typeof block.text === 'string') {
            this.currentResponseText += block.text;
            this.callbacks.onText?.(block.text);
          } else if (block.type === 'tool_use') {
            const toolName = (block.name as string) || 'Tool';
            const input = (block.input as Record<string, unknown>) || {};
            const summary = this.toolSummary(toolName, input);
            this.history.push({ role: 'toolUse', text: `${toolName}: ${summary}` });
            this.callbacks.onToolUse?.(toolName, input);
          }
        }
        break;
      }
      case 'result':
        this.isBusy = false;
        const finalText = (json.result as string) || this.currentResponseText;
        if (finalText) this.history.push({ role: 'assistant', text: finalText });
        this.currentResponseText = '';
        this.callbacks.onTurnComplete?.();
        break;
    }
  }

  private toolSummary(toolName: string, input: Record<string, unknown>): string {
    if (toolName === 'Bash') return String(input.command ?? '');
    if (['Read', 'Edit', 'Write'].includes(toolName)) return String(input.file_path ?? '');
    if (['Glob', 'Grep'].includes(toolName)) return String(input.pattern ?? '');
    return String(input.description ?? Object.keys(input).slice(0, 3).join(', '));
  }
}
