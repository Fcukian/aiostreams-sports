import fs from 'node:fs/promises';
import path from 'node:path';
import { createLogger } from '../../logging/logger.js';
import { getDataFolder } from '../../utils/index.js';
import { namesake, type RoadMap } from './road.js';

const logger = createLogger('jellyfin');

const MOST_BYTES = 1_000_000;
const TIMEOUT_MS = 15_000;
/** How long before a title that had no logo is looked at again. */
const LOOK_AGAIN_MS = 7 * 24 * 60 * 60_000;
/** And one that couldn't be read. */
const RETRY_MS = 60 * 60_000;
const AT_ONCE = 3;

interface Saved {
  /** The title it was taken from. */
  stop: string;
  /** Unset where that title has no logo. */
  type?: string;
  at: number;
}

/** Franchises' logos, each fetched once and kept on disk. */
export class RoadMapLogos {
  private static instance: RoadMapLogos;
  private readonly folder = path.join(getDataFolder(), 'road-maps', 'logos');
  private readonly indexPath = path.join(this.folder, 'index.json');
  private saved?: Promise<Map<string, Saved>>;
  private readonly failed = new Map<string, number>();
  private filling = false;

  static getInstance(): RoadMapLogos {
    return (this.instance ??= new RoadMapLogos());
  }

  private index(): Promise<Map<string, Saved>> {
    return (this.saved ??= fs.readFile(this.indexPath, 'utf8').then(
      (text) => new Map(Object.entries(JSON.parse(text))),
      () => new Map()
    ));
  }

  private file = (id: string) => path.join(this.folder, `${id}.img`);

  /** What names the copy held of each logo, by franchise. */
  async tags(maps: RoadMap[]): Promise<Map<string, string>> {
    const index = await this.index();
    return new Map(
      maps.flatMap((map): [string, string][] => {
        const one = index.get(map.id);
        return one?.type && one.stop === namesake(map)
          ? [[map.id, one.at.toString(36)]]
          : [];
      })
    );
  }

  async read(id: string): Promise<{ type: string; body: Buffer } | null> {
    const type = (await this.index()).get(id)?.type;
    if (!type) return null;
    const body = await fs.readFile(this.file(id)).catch(() => null);
    return body && { type, body };
  }

  /**
   * Fetches those not held yet, and says whether any are on their way.
   * `urlOf` finds a title's logo: null where it has none, and it throws where
   * that couldn't be read.
   */
  async fill(
    maps: RoadMap[],
    urlOf: (map: RoadMap, stop: string) => Promise<string | null>
  ): Promise<boolean> {
    const index = await this.index();
    if (this.filling) return true;
    const now = Date.now();
    const settled = (id: string, stop: string) => {
      const one = index.get(id);
      if (one?.stop === stop) return !!one.type || now - one.at < LOOK_AGAIN_MS;
      return now - (this.failed.get(id) ?? 0) < RETRY_MS;
    };
    const wanted = maps.flatMap((map) => {
      const stop = namesake(map);
      return stop && !settled(map.id, stop) ? [{ map, stop }] : [];
    });
    if (!wanted.length) return false;
    wanted.sort((a, b) => b.map.popularity - a.map.popularity);
    this.filling = true;
    const work = async () => {
      for (let one = wanted.shift(); one; one = wanted.shift()) {
        const { map, stop } = one;
        try {
          const url = await urlOf(map, stop);
          const type = url ? await this.fetch(map.id, url) : undefined;
          index.set(map.id, { stop, type, at: Date.now() });
          this.failed.delete(map.id);
        } catch (error) {
          this.failed.set(map.id, Date.now());
          logger.debug({ id: map.id, err: String(error) }, 'logo not saved');
        }
      }
    };
    void Promise.all(Array.from({ length: AT_ONCE }, work))
      .then(() => this.write(index))
      .catch((error) =>
        logger.warn({ err: String(error) }, 'road map logos not saved')
      )
      .finally(() => (this.filling = false));
    return true;
  }

  private async fetch(id: string, url: string): Promise<string> {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const type = response.headers.get('content-type')?.split(';')[0].trim();
    if (!response.ok || !type?.startsWith('image/'))
      throw new Error(`no picture: ${response.status}`);
    if (Number(response.headers.get('content-length') ?? 0) > MOST_BYTES)
      throw new Error('too large');
    const body = Buffer.from(await response.arrayBuffer());
    if (!body.length || body.length > MOST_BYTES) throw new Error('wrong size');
    await fs.mkdir(this.folder, { recursive: true });
    await fs.writeFile(this.file(id), body);
    return type;
  }

  private async write(index: Map<string, Saved>) {
    await fs.mkdir(this.folder, { recursive: true });
    const temp = `${this.indexPath}.tmp`;
    await fs.writeFile(temp, JSON.stringify(Object.fromEntries(index)));
    await fs.rename(temp, this.indexPath);
  }
}
