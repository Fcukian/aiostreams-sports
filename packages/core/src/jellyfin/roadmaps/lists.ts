import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import pLimit from 'p-limit';
import { BaseDataset } from '../../builtins/base/dataset.js';
import { config as appConfig } from '../../config/index.js';
import { createLogger } from '../../logging/logger.js';
import { getDataFolder, makeRequest } from '../../utils/index.js';
import bundled from './packs.json' with { type: 'json' };
import more from './more.json' with { type: 'json' };
import { readMore, readRoadMaps, withMore, type RoadMap } from './road.js';

const logger = createLogger('jellyfin');

/** Where the Doomsday project publishes its lists (github.com/tjklint/jellyfin-doomsday). */
const SOURCE =
  'https://raw.githubusercontent.com/tjklint/jellyfin-doomsday/gh-pages/packs/';
const MOST_LISTS = 300;
const MOST_BYTES = 2_000_000;

const MORE = new Map(readMore(more).map((one) => [one.id, one]));
const filled = (maps: RoadMap[]) =>
  maps.map((map) => withMore(map, MORE.get(map.id)));

interface Listed {
  id?: unknown;
  sha256?: unknown;
}

async function read(file: string): Promise<string> {
  const response = await makeRequest(`${SOURCE}${file}`, {
    method: 'GET',
    timeout: 15_000,
    headers: {
      'User-Agent': appConfig.http.defaultUserAgent,
      Accept: 'application/json',
    },
  });
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  const text = await response.text();
  if (text.length > MOST_BYTES) throw new Error(`${file}: too long`);
  return text;
}

/** The franchise lists: those shipped with the server, with newer copies read daily. */
export class RoadMapLists extends BaseDataset {
  private static instance: RoadMapLists;
  private maps: RoadMap[] = filled(readRoadMaps(bundled));

  private constructor() {
    super({
      dataPath: path.join(getDataFolder(), 'road-maps', 'lists.json'),
      refreshIntervalSeconds: 24 * 60 * 60,
      logger,
      taskId: 'road-maps-refresh',
      taskLabel: 'Road maps refresh',
      taskDescription: 'Read newer franchise lists for road maps.',
    });
  }

  static getInstance(): RoadMapLists {
    return (this.instance ??= new RoadMapLists());
  }

  all(): RoadMap[] {
    return this.maps;
  }

  protected async performSync(): Promise<void> {
    const index = JSON.parse(await read('index.json')) as {
      packs?: Listed[];
    };
    const listed = (Array.isArray(index.packs) ? index.packs : [])
      .filter(
        (p): p is { id: string; sha256?: unknown } =>
          typeof p.id === 'string' && /^[a-z0-9-]{1,60}$/.test(p.id)
      )
      .slice(0, MOST_LISTS);
    const pool = pLimit(4);
    const found = await Promise.all(
      listed.map(({ id, sha256 }) =>
        pool(async () => {
          try {
            const text = await read(`${id}.json`);
            if (
              typeof sha256 === 'string' &&
              createHash('sha256').update(text).digest('hex') !==
                sha256.toLowerCase()
            )
              return [];
            return readRoadMaps([JSON.parse(text)]);
          } catch (error) {
            logger.debug({ id, err: String(error) }, 'franchise list not read');
            return [];
          }
        })
      )
    );
    const maps = found.flat();
    if (!maps.length) throw new Error('no franchise lists read');
    // One that couldn't be read today keeps its last copy.
    const fresh = new Set(maps.map((map) => map.id));
    const kept = await this.stored();
    const all = [...maps, ...kept.filter((map) => !fresh.has(map.id))];
    await fs.mkdir(path.dirname(this.DATA_PATH), { recursive: true });
    const temp = `${this.DATA_PATH}.tmp`;
    await fs.writeFile(temp, JSON.stringify(all));
    await fs.rename(temp, this.DATA_PATH);
  }

  private async stored(): Promise<RoadMap[]> {
    try {
      return readRoadMaps(
        JSON.parse(await fs.readFile(this.DATA_PATH, 'utf8'))
      );
    } catch {
      return [];
    }
  }

  protected async reloadDataFromFile(): Promise<void> {
    const stored = await this.stored();
    const ids = new Set(stored.map((map) => map.id));
    this.maps = filled([
      ...stored,
      ...readRoadMaps(bundled).filter((map) => !ids.has(map.id)),
    ]);
  }
}
