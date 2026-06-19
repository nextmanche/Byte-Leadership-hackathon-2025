import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const STATE_DIR = path.join(here, "state");

export function statePath(name: string): string {
  return path.join(STATE_DIR, name);
}

async function ensureStateDir(): Promise<void> {
  await fs.mkdir(STATE_DIR, { recursive: true });
}

export async function readJson<T>(name: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(statePath(name), "utf8");
    return JSON.parse(raw) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function writeJson(name: string, value: unknown): Promise<void> {
  await ensureStateDir();
  const tmp = statePath(`${name}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), "utf8");
  await fs.rename(tmp, statePath(name));
}
