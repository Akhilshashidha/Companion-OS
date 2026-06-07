import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import { existsSync } from 'fs';
import { homedir } from 'os';
import path from 'path';
import { BaseSession } from './base';

const isWin = process.platform === 'win32';

// Synchronous binary search — PATH first, then known fallbacks.
// Avoids the async resolveShellEnv() chain which can time out in packaged builds.
function findClaudeBinary(): string | null {
  const home = homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');

  // Search each dir in PATH
  const pathKey = isWin ? 'Path' : 'PATH';
  const pathStr = (process.env[pathKey] || process.env.PATH || '').split(isWin ? ';' : ':');
  // On Windows prefer .cmd → .exe → bare; on Unix just bare name
  const exts = isWin ? ['.cmd', '.exe', ''] : [''];
  for (const dir of pathStr) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, 'claude' + ext);
      if (existsSync(p)) return p;
    }
  }

  // Hardcoded fallbacks (common install locations)
  const fallbacks = isWin
    ? [
        path.join(appData, 'npm', 'claude.cmd'),
        path.join(appData, 'npm', 'claude'),
        path.join(localAppData, 'Programs', 'claude', 'claude.exe'),
        path.join(appData, 'Claude', 'bin', 'claude.cmd'),
        path.join(appData, 'Claude', 'bin', 'claude.exe'),
      ]
    : [
        `${home}/.local/bin/claude`,
        `${home}/.claude/local/bin/claude`,
        '/usr/local/bin/claude',
        '/opt/homebrew/bin/claude',
      ];
  for (const fb of fallbacks) {
    if (existsSync(fb)) return fb;
  }
  return null;
}

// Cached so second session start (provider switch, re-open) is instant.
let cachedBinary: string | null | undefined;

export class ClaudeSession extends BaseSession {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private lineBuffer = '';
  private currentResponseText = '';
  private pending: string[] = [];

  start(): void {
    if (cachedBinary === undefined) cachedBinary = findClaudeBinary();

    if (!cachedBinary) {
      const msg =
        'Claude CLI not found.\n\nInstall with:\n  curl -fsSL https://claude.ai/install.sh | sh\nor download from https://claude.ai/download';
      this.callbacks.onError?.(msg);
      this.history.push({ role: 'error', text: msg });
      return;
    }
    this.launch(cachedBinary);
  }

  private launch(binaryPath: string): void {
    // Core flags for stream-json interactive mode.
    // NOTE: --system-prompt is intentionally omitted — passing a multi-line string
    // via a CLI arg fails on Windows when shell:true is required for .cmd wrappers
    // (cmd.exe interprets newlines as command separators, mangling the argument).
    const args = [
      '-p',
      '--output-format', 'stream-json',
      '--input-format', 'stream-json',
      '--verbose',
      '--dangerously-skip-permissions',
    ];

    // On Windows, .cmd files cannot be exec'd directly (EINVAL).
    // shell:true routes through cmd.exe which handles the .cmd wrapper.
    // Since we removed the multi-line --system-prompt arg, cmd.exe no longer
    // misparses the argument list.
    const useShell = isWin && /\.cmd$/i.test(binaryPath);

    // Clean environment: inherit process.env, suppress terminal colours,
    // and strip Electron/Claude-Code-specific vars that confuse the CLI.
    const env: Record<string, string | undefined> = { ...process.env };
    env.TERM = 'dumb';
    env.FORCE_COLOR = '0';
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_ENTRYPOINT;

    try {
      this.proc = spawn(binaryPath, args, {
        cwd: homedir(),
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: useShell,
      });
    } catch (err) {
      const msg = `Failed to start Claude: ${(err as Error).message}`;
      this.callbacks.onError?.(msg);
      return;
    }

    this.isRunning = true;

    this.proc.stdout.on('data', (d) => this.processOutput(d.toString()));

    this.proc.stderr.on('data', (d) => {
      const text = d.toString().trim();
      if (text) this.callbacks.onError?.(text);
    });

    this.proc.on('error', (err) => {
      this.isRunning = false;
      this.isBusy = false;
      this.callbacks.onError?.(`Claude process error: ${err.message}`);
    });

    this.proc.on('exit', () => {
      this.isRunning = false;
      this.isBusy = false;
      this.callbacks.onProcessExit?.();
    });

    // Drain any messages queued before the process was ready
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
      if (line.trim()) this.parseLine(line);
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
        const msg = json.message as Record<string, unknown>;
        const content = (msg?.content as Record<string, unknown>[]) || [];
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

      case 'result': {
        this.isBusy = false;
        const finalText = (json.result as string) || this.currentResponseText;
        if (finalText) this.history.push({ role: 'assistant', text: finalText });
        this.currentResponseText = '';
        this.callbacks.onTurnComplete?.();
        break;
      }

      case 'error': {
        this.isBusy = false;
        const errObj = json.error as Record<string, unknown> | null;
        const msg =
          (errObj?.message as string) ||
          (errObj?.type as string) ||
          JSON.stringify(json.error) ||
          'Claude returned an error';
        this.callbacks.onError?.(msg);
        break;
      }
    }
  }

  private toolSummary(toolName: string, input: Record<string, unknown>): string {
    if (toolName === 'Bash') return String(input.command ?? '');
    if (['Read', 'Edit', 'Write'].includes(toolName)) return String(input.file_path ?? '');
    if (['Glob', 'Grep'].includes(toolName)) return String(input.pattern ?? '');
    return String(input.description ?? Object.keys(input).slice(0, 3).join(', '));
  }
}
