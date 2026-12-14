/** Cactus user data folder shared by the desktop editor, CLI and MCP server. */
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export function cactusDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env['KEDIT_USER_DATA']) return resolve(env['KEDIT_USER_DATA']);
  if (env['APPDATA']) return join(env['APPDATA'], 'Cactus');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Cactus');
  if (env['XDG_CONFIG_HOME']) return join(env['XDG_CONFIG_HOME'], 'Cactus');
  return join(homedir(), '.config', 'Cactus');
}
