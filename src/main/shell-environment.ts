import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { homedir } from 'os';
import path from 'path';

let cachedEnv: Record<string, string> | null = null;

function parseEnvOutput(output: string): Record<string, string> | null {
  const start = output.indexOf('---ENV_START---');
  const end = output.indexOf('---ENV_END---');
  if (start < 0 || end < 0) return null;
  const envString = output.slice(start + '---ENV_START---'.length + 1, end);
  const env: Record<string, string> = {};
  for (const line of envString.split('\n')) {
    const eq = line.indexOf('=');
    if (eq > 0) {
      env[line.slice(0, eq)] = line.slice(eq + 1);
    }
  }
  return env;
}

export function resolveShellEnv(): Promise<Record<string, string> | null> {
  if (cachedEnv) return Promise.resolve(cachedEnv);

  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const shell = isWin ? process.env.COMSPEC || 'cmd.exe' : process.env.SHELL || '/bin/zsh';
    const args = isWin
      ? ['/c', 'echo ---ENV_START--- && set && echo ---ENV_END---']
      : ['-l', '-i', '-c', "echo '---ENV_START---' && env && echo '---ENV_END---'"];

    const proc = spawn(shell, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    proc.stdout.on('data', (d) => (stdout += d.toString()));
    proc.on('close', () => {
      const env = parseEnvOutput(stdout);
      if (env) cachedEnv = env;
      resolve(env);
    });
    proc.on('error', () => resolve(null));
  });
}

export async function findBinary(name: string, fallbackPaths: string[]): Promise<string | null> {
  const env = await resolveShellEnv();
  const pathKey = process.platform === 'win32' ? 'Path' : 'PATH';
  const pathStr = env?.[pathKey] || process.env[pathKey] || process.env.PATH || '';

  const sep = process.platform === 'win32' ? ';' : ':';
  const ext = process.platform === 'win32' ? '.exe' : '';

  for (const dir of pathStr.split(sep)) {
    if (!dir) continue;
    const candidate = path.join(dir, name + ext);
    if (existsSync(candidate)) return candidate;
  }

  for (const fallback of fallbackPaths) {
    const withExt = fallback.endsWith(ext) ? fallback : fallback + ext;
    if (existsSync(withExt)) return withExt;
  }

  return null;
}

export function processEnvironment(extraPaths: string[] = []): NodeJS.ProcessEnv {
  const home = homedir();
  const env = { ...(cachedEnv ?? process.env) };
  const essential = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.local', 'share', 'claude', 'versions'),
    path.join(home, '.npm-global', 'bin'),
    '/usr/local/bin',
    '/opt/homebrew/bin',
    ...extraPaths,
  ];
  const pathKey = process.platform === 'win32' ? 'Path' : 'PATH';
  const current = env[pathKey] || '';
  const missing = essential.filter((p) => p && !current.includes(p));
  if (missing.length) {
    env[pathKey] = [...missing, current].join(process.platform === 'win32' ? ';' : ':');
  }
  env.TERM = 'dumb';
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  return env;
}
