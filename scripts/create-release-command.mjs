import { execFileSync } from 'node:child_process';

export function createReleaseCommand(root) {
  return function command(binary, args, options = {}) {
    try {
      return execFileSync(binary, args, {
        cwd: options.cwd ?? root,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    } catch (error) {
      if (options.allowFailure) {
        return { code: error.status, output: `${error.stdout ?? ''}\n${error.stderr ?? ''}` };
      }
      throw new Error(`${binary} ${args.join(' ')} failed:\n${error.stderr ?? error.message}`);
    }
  };
}
