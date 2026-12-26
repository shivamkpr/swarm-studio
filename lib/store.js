// One small JSON file per team and per run, in a folder outside the project.
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

export const defaultHome = () => process.env.SWARM_STUDIO_HOME || join(homedir(), '.swarm-studio');

// `valid` says what a usable file of each kind looks like. It may return false or throw.
export function openStore(home = defaultHome(), valid = {}) {
  const usable = (kind, value) => { try { return valid[kind]?.(value) ?? true; } catch { return false; } };
  const file = (kind, id) => {
    if (!/^[a-z0-9-]{8,40}$/.test(id ?? '')) throw Object.assign(new Error('That item doesn’t exist.'), { status: 404 });
    return join(home, kind, id + '.json');
  };
  const missing = error => {
    throw error.code === 'ENOENT' ? Object.assign(new Error('That item doesn’t exist any more.'), { status: 404 }) : error;
  };
  return {
    home,
    async save(kind, value) {
      const target = file(kind, value.id);
      await mkdir(join(home, kind), { recursive: true, mode: 0o700 });
      const draft = target + '.' + randomUUID().slice(0, 8) + '.tmp';
      await writeFile(draft, JSON.stringify(value, null, 1), { mode: 0o600 });
      // Swap in the finished file so a crash can't leave half of one. Antivirus can briefly block this on Windows.
      for (let attempt = 1; ; attempt++) {
        try { return void await rename(draft, target); }
        catch (error) {
          if (attempt === 5) {
            await rm(draft, { force: true });
            throw error;
          }
          await wait(60 * attempt);
        }
      }
    },
    async load(kind, id) {
      const raw = await readFile(file(kind, id), 'utf8').catch(missing);
      let value = null;
      try { value = JSON.parse(raw); } catch { /* Reported below. */ }
      if (!value || !usable(kind, value)) throw Object.assign(new Error('That file is damaged and can’t be opened.'), { status: 422 });
      return value;
    },
    // One damaged file must not hide the rest.
    async list(kind) {
      const names = (await readdir(join(home, kind)).catch(() => [])).filter(name => name.endsWith('.json'));
      const damaged = [];
      const items = await Promise.all(names.map(async name => {
        try {
          const value = JSON.parse(await readFile(join(home, kind, name), 'utf8'));
          if (value?.id + '.json' !== name || !usable(kind, value)) throw new Error();
          return value;
        } catch {
          damaged.push(name);
          return null;
        }
      }));
      return { items: items.filter(Boolean), damaged };
    },
    remove: (kind, id) => rm(file(kind, id)).catch(missing),
    clear: kind => rm(join(home, kind), { recursive: true, force: true })
  };
}
