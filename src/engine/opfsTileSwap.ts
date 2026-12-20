/**
 * OPFS (Origin Private File System) Tile & History Snapshot Swap Manager.
 *
 * Offloads cold raster tiles (hidden/old layers) and deep history snapshots out of tab RAM
 * using an LRU policy bounded by configurable RAM and OPFS disk budgets.
 * Provides an injectable backing store interface so unit tests run deterministically in Node
 * and falls back gracefully when OPFS is unavailable.
 */

import {
  DEFAULT_PERFORMANCE_CONFIG,
  PerformanceConfig,
  normalizePerformanceConfig,
} from './opfsSwapConfig';

export type SwapEntryKind = 'tile' | 'history';

export interface SwapBackingStore {
  readonly kind: 'opfs' | 'memory';
  write(key: string, data: Uint8Array): Promise<void>;
  read(key: string): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

export interface SwapEntryMeta {
  key: string;
  kind: SwapEntryKind;
  bytes: number;
  lastAccessTick: number;
  pinned: boolean;
  location: 'ram' | 'opfs';
}

export interface OpfsSwapStats {
  enabled: boolean;
  backingKind: 'opfs' | 'memory';
  hotTileCount: number;
  hotBytes: number;
  swappedCount: number;
  swappedBytes: number;
  evictedToOpfsTotal: number;
  hydratedFromOpfsTotal: number;
  droppedOverQuotaTotal: number;
  maxRamBytes: number;
  maxOpfsBytes: number;
}

const OPFS_SWAP_DIR_NAME = 'camaleon-tile-swap-v1';

function sanitizeOpfsFilename(key: string): string {
  const encoded = key.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (encoded.length <= 160) return encoded;
  // Deterministic 32-bit FNV-1a hash suffix to avoid collisions on long keys
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${encoded.slice(0, 120)}_${(hash >>> 0).toString(16)}`;
}

/**
 * Pure in-memory SwapBackingStore (used as fallback when OPFS isn't available or in tests).
 */
export class InMemorySwapBackingStore implements SwapBackingStore {
  public readonly kind = 'memory' as const;
  private readonly files = new Map<string, Uint8Array>();

  public async write(key: string, data: Uint8Array): Promise<void> {
    this.files.set(key, new Uint8Array(data));
  }

  public async read(key: string): Promise<Uint8Array | null> {
    const found = this.files.get(key);
    return found ? new Uint8Array(found) : null;
  }

  public async remove(key: string): Promise<void> {
    this.files.delete(key);
  }

  public async clear(): Promise<void> {
    this.files.clear();
  }

  public size(): number {
    return this.files.size;
  }
}

/**
 * Real browser Origin Private File System backing store.
 */
export class BrowserOpfsBackingStore implements SwapBackingStore {
  public readonly kind = 'opfs' as const;
  private dirPromise: Promise<FileSystemDirectoryHandle | null> | null = null;
  private readonly fallback = new InMemorySwapBackingStore();

  private async getDir(): Promise<FileSystemDirectoryHandle | null> {
    if (this.dirPromise) return this.dirPromise;
    this.dirPromise = (async () => {
      try {
        if (
          typeof navigator === 'undefined' ||
          !navigator.storage ||
          typeof navigator.storage.getDirectory !== 'function'
        ) {
          return null;
        }
        const root = await navigator.storage.getDirectory();
        return await root.getDirectoryHandle(OPFS_SWAP_DIR_NAME, { create: true });
      } catch {
        return null;
      }
    })();
    return this.dirPromise;
  }

  public async write(key: string, data: Uint8Array): Promise<void> {
    const dir = await this.getDir();
    if (!dir) {
      await this.fallback.write(key, data);
      return;
    }
    const fname = sanitizeOpfsFilename(key);
    const handle = await dir.getFileHandle(fname, { create: true });
    const writable = await handle.createWritable();
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    await writable.write(copy.buffer);
    await writable.close();
  }

  public async read(key: string): Promise<Uint8Array | null> {
    const dir = await this.getDir();
    if (!dir) {
      return this.fallback.read(key);
    }
    const fname = sanitizeOpfsFilename(key);
    try {
      const handle = await dir.getFileHandle(fname, { create: false });
      const file = await handle.getFile();
      const buf = await file.arrayBuffer();
      return new Uint8Array(buf);
    } catch {
      return null;
    }
  }

  public async remove(key: string): Promise<void> {
    const dir = await this.getDir();
    if (!dir) {
      await this.fallback.remove(key);
      return;
    }
    const fname = sanitizeOpfsFilename(key);
    try {
      await dir.removeEntry(fname);
    } catch {
      // Ignore missing entry
    }
  }

  public async clear(): Promise<void> {
    const dir = await this.getDir();
    if (!dir) {
      await this.fallback.clear();
      return;
    }
    try {
      const anyDir = dir as FileSystemDirectoryHandle & {
        keys?: () => AsyncIterable<string>;
      };
      if (typeof anyDir.keys === 'function') {
        const names: string[] = [];
        for await (const name of anyDir.keys()) {
          names.push(name);
        }
        for (const name of names) {
          try {
            await dir.removeEntry(name);
          } catch {
            // Ignore per-file cleanup error
          }
        }
      } else {
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(OPFS_SWAP_DIR_NAME, { recursive: true });
        this.dirPromise = null;
      }
    } catch {
      // Ignore directory clear failure
    }
  }
}

export function isOpfsSupported(): boolean {
  try {
    return (
      typeof navigator !== 'undefined' &&
      Boolean(navigator.storage) &&
      typeof navigator.storage.getDirectory === 'function'
    );
  } catch {
    return false;
  }
}

export interface OpfsTileSwapOptions {
  config?: Partial<PerformanceConfig>;
  backingStore?: SwapBackingStore;
}

/**
 * Manages hot in-RAM buffers and cold OPFS-backed swap buffers with LRU eviction.
 */
export class OpfsTileSwapManager {
  private config: PerformanceConfig;
  private backing: SwapBackingStore;
  private readonly hotData = new Map<string, Uint8Array>();
  private readonly meta = new Map<string, SwapEntryMeta>();
  private tick = 0;
  private evictedToOpfsTotal = 0;
  private hydratedFromOpfsTotal = 0;
  private droppedOverQuotaTotal = 0;

  constructor(options: OpfsTileSwapOptions = {}) {
    this.config = normalizePerformanceConfig(options.config ?? DEFAULT_PERFORMANCE_CONFIG);
    this.backing =
      options.backingStore ??
      (isOpfsSupported() ? new BrowserOpfsBackingStore() : new InMemorySwapBackingStore());
  }

  public getConfig(): PerformanceConfig {
    return { ...this.config };
  }

  public updateConfig(next: Partial<PerformanceConfig>): PerformanceConfig {
    this.config = normalizePerformanceConfig({ ...this.config, ...next });
    return this.getConfig();
  }

  public get maxRamBytes(): number {
    return this.config.maxRamTilesMB * 1024 * 1024;
  }

  public get maxOpfsBytes(): number {
    return this.config.maxOpfsSwapMB * 1024 * 1024;
  }

  /**
   * Stores a tile or history snapshot buffer in RAM, automatically offloading coldest
   * unpinned entries to OPFS when the configured RAM budget is exceeded.
   */
  public async put(
    key: string,
    data: Uint8Array,
    kind: SwapEntryKind = 'tile',
    pinned = false
  ): Promise<void> {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    this.hotData.set(key, copy);
    this.meta.set(key, {
      key,
      kind,
      bytes: copy.byteLength,
      lastAccessTick: ++this.tick,
      pinned,
      location: 'ram',
    });
    // Ensure stale swapped copy is removed if overwritten
    await this.backing.remove(key);

    if (this.config.opfsSwapEnabled) {
      await this.enforceRamBudget();
    }
  }

  /**
   * Directly offloads a cold buffer (e.g. a deep history snapshot or hidden layer tile) to OPFS.
   */
  public async offloadDirect(
    key: string,
    data: Uint8Array,
    kind: SwapEntryKind = 'history'
  ): Promise<boolean> {
    if (!this.config.opfsSwapEnabled) {
      await this.put(key, data, kind, false);
      return false;
    }
    if (kind === 'history' && !this.config.swapHistorySnapshots) {
      await this.put(key, data, kind, false);
      return false;
    }
    await this.backing.write(key, data);
    this.hotData.delete(key);
    this.meta.set(key, {
      key,
      kind,
      bytes: data.byteLength,
      lastAccessTick: ++this.tick,
      pinned: false,
      location: 'opfs',
    });
    this.evictedToOpfsTotal += 1;
    await this.enforceOpfsBudget();
    return true;
  }

  /**
   * Retrieves a buffer by key, transparently hydrating it from OPFS if it was swapped out.
   */
  public async get(key: string): Promise<Uint8Array | null> {
    const entry = this.meta.get(key);
    if (!entry) return null;

    entry.lastAccessTick = ++this.tick;
    if (entry.location === 'ram') {
      const buf = this.hotData.get(key);
      return buf ? new Uint8Array(buf) : null;
    }

    const restored = await this.backing.read(key);
    if (!restored) {
      this.meta.delete(key);
      return null;
    }
    this.hydratedFromOpfsTotal += 1;
    this.hotData.set(key, restored);
    entry.location = 'ram';
    entry.bytes = restored.byteLength;
    await this.backing.remove(key);

    if (this.config.opfsSwapEnabled) {
      await this.enforceRamBudget(key);
    }
    return new Uint8Array(restored);
  }

  /**
   * Synchronous read for hot RAM entries only (returns null if swapped to OPFS).
   */
  public getHotSync(key: string): Uint8Array | null {
    const entry = this.meta.get(key);
    if (!entry || entry.location !== 'ram') return null;
    entry.lastAccessTick = ++this.tick;
    return this.hotData.get(key) ?? null;
  }

  public setPinned(key: string, pinned: boolean): void {
    const entry = this.meta.get(key);
    if (entry) {
      entry.pinned = pinned;
      entry.lastAccessTick = ++this.tick;
    }
  }

  public has(key: string): boolean {
    return this.meta.has(key);
  }

  public getLocation(key: string): 'ram' | 'opfs' | null {
    return this.meta.get(key)?.location ?? null;
  }

  public async delete(key: string): Promise<void> {
    const entry = this.meta.get(key);
    this.hotData.delete(key);
    this.meta.delete(key);
    if (entry?.location === 'opfs') {
      await this.backing.remove(key);
    }
  }

  /**
   * Evicts coldest unpinned RAM entries until hot RAM usage <= maxRamBytes.
   */
  public async enforceRamBudget(excludeKey?: string): Promise<number> {
    let hotBytes = 0;
    const candidates: SwapEntryMeta[] = [];
    for (const entry of this.meta.values()) {
      if (entry.location === 'ram') {
        hotBytes += entry.bytes;
        if (!entry.pinned && entry.key !== excludeKey) {
          candidates.push(entry);
        }
      }
    }
    if (hotBytes <= this.maxRamBytes) return 0;

    candidates.sort((a, b) => a.lastAccessTick - b.lastAccessTick);
    let evicted = 0;
    for (const entry of candidates) {
      if (hotBytes <= this.maxRamBytes) break;
      const buf = this.hotData.get(entry.key);
      if (!buf) continue;
      if (entry.kind === 'history' && !this.config.swapHistorySnapshots) continue;
      await this.backing.write(entry.key, buf);
      this.hotData.delete(entry.key);
      entry.location = 'opfs';
      hotBytes -= entry.bytes;
      evicted += 1;
      this.evictedToOpfsTotal += 1;
    }
    if (evicted > 0) {
      await this.enforceOpfsBudget();
    }
    return evicted;
  }

  /**
   * Removes oldest OPFS entries when swapped bytes exceed maxOpfsBytes.
   */
  public async enforceOpfsBudget(): Promise<number> {
    let swappedBytes = 0;
    const candidates: SwapEntryMeta[] = [];
    for (const entry of this.meta.values()) {
      if (entry.location === 'opfs') {
        swappedBytes += entry.bytes;
        candidates.push(entry);
      }
    }
    if (swappedBytes <= this.maxOpfsBytes) return 0;

    candidates.sort((a, b) => a.lastAccessTick - b.lastAccessTick);
    let dropped = 0;
    for (const entry of candidates) {
      if (swappedBytes <= this.maxOpfsBytes) break;
      await this.backing.remove(entry.key);
      this.meta.delete(entry.key);
      swappedBytes -= entry.bytes;
      dropped += 1;
      this.droppedOverQuotaTotal += 1;
    }
    return dropped;
  }

  /**
   * Evicts all unpinned hot entries to OPFS immediately (e.g. when tab goes hidden).
   */
  public async flushColdToOpfs(): Promise<number> {
    if (!this.config.opfsSwapEnabled) return 0;
    const candidates = Array.from(this.meta.values()).filter(
      e => e.location === 'ram' && !e.pinned
    );
    let evicted = 0;
    for (const entry of candidates) {
      const buf = this.hotData.get(entry.key);
      if (!buf) continue;
      await this.backing.write(entry.key, buf);
      this.hotData.delete(entry.key);
      entry.location = 'opfs';
      evicted += 1;
      this.evictedToOpfsTotal += 1;
    }
    if (evicted > 0) {
      await this.enforceOpfsBudget();
    }
    return evicted;
  }

  public async clearAll(): Promise<void> {
    this.hotData.clear();
    this.meta.clear();
    await this.backing.clear();
  }

  public getStats(): OpfsSwapStats {
    let hotTileCount = 0;
    let hotBytes = 0;
    let swappedCount = 0;
    let swappedBytes = 0;
    for (const entry of this.meta.values()) {
      if (entry.location === 'ram') {
        hotTileCount += 1;
        hotBytes += entry.bytes;
      } else {
        swappedCount += 1;
        swappedBytes += entry.bytes;
      }
    }
    return {
      enabled: this.config.opfsSwapEnabled,
      backingKind: this.backing.kind,
      hotTileCount,
      hotBytes,
      swappedCount,
      swappedBytes,
      evictedToOpfsTotal: this.evictedToOpfsTotal,
      hydratedFromOpfsTotal: this.hydratedFromOpfsTotal,
      droppedOverQuotaTotal: this.droppedOverQuotaTotal,
      maxRamBytes: this.maxRamBytes,
      maxOpfsBytes: this.maxOpfsBytes,
    };
  }
}

export const opfsTileSwapManager = new OpfsTileSwapManager();
