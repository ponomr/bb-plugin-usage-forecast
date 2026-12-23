// API prices from LiteLLM's public price table, for the cost estimate. The
// only download the plugin makes on its own: one file from GitHub, at most
// once a day, unless the `apiCost` setting is off; nothing is sent but the
// request itself. The table (about 6 MB) is kept in memory after a download;
// storage keeps only the prices of the models seen, so a restart prices them
// without downloading again.

import { modelKeys, priceOfEntry, type Price } from "../shared/costs";
import type { Storage, StoredPrices } from "./storage";

export const LITELLM_PRICES_URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
/** Prices older than this are downloaded again. */
const FRESH_MS = 24 * 60 * 60_000;
/** After a failed download the next try waits this long. */
const RETRY_MS = 60 * 60_000;
const FETCH_TIMEOUT_MS = 30_000;
/** At most this many models are kept in storage, the newest seen first. */
const MAX_MODELS = 300;

interface PricesDeps {
  /** Downloads the table's text. */
  download(url: string, timeoutMs: number): Promise<string>;
  storage: Pick<Storage, "prices" | "setPrices">;
  log: { info(message: string): void; warn(message: string): void };
  now?: () => number;
}

export class Prices {
  private stored: StoredPrices | null | undefined;
  /** The whole table after a download in this run, by LiteLLM key. */
  private table: Map<string, Price> | null = null;
  private lastAttemptAt = -Infinity;
  private downloading: Promise<void> | null = null;

  constructor(private readonly deps: PricesDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** The model's price, or null when LiteLLM does not list it or the table could not be read. Never throws. */
  async priceOf(model: string): Promise<Price | null> {
    try {
      this.stored ??= await this.deps.storage.prices();
      const stale = this.stored === null || this.now() - this.stored.fetchedAt >= FRESH_MS;
      const known = this.stored !== null && Object.hasOwn(this.stored.models, model);
      if ((stale || (!known && this.table === null)) && this.now() - this.lastAttemptAt >= RETRY_MS) await this.download();
      if (this.table !== null && this.stored !== null && !Object.hasOwn(this.stored.models, model)) {
        await this.remember(model, this.lookup(model));
      }
      return this.stored?.models[model] ?? null;
    } catch (cause) {
      this.deps.log.warn(`price lookup failed: ${cause instanceof Error ? cause.name : "error"}`);
      return null;
    }
  }

  private lookup(model: string): Price | null {
    for (const key of modelKeys(model)) {
      const price = this.table?.get(key);
      if (price !== undefined) return price;
    }
    return null;
  }

  private download(): Promise<void> {
    this.downloading ??= this.run().finally(() => {
      this.downloading = null;
    });
    return this.downloading;
  }

  private async run(): Promise<void> {
    this.lastAttemptAt = this.now();
    let parsed: unknown;
    try {
      parsed = JSON.parse(await this.deps.download(LITELLM_PRICES_URL, FETCH_TIMEOUT_MS));
    } catch (cause) {
      this.deps.log.warn(`price table download failed: ${cause instanceof Error ? cause.name : "error"}; next try in an hour`);
      return;
    }
    if (typeof parsed !== "object" || parsed === null) return;
    const table = new Map<string, Price>();
    for (const [key, entry] of Object.entries(parsed)) {
      const price = priceOfEntry(entry);
      if (price !== null) table.set(key, price);
    }
    if (table.size === 0) return;
    this.table = table;
    // Re-price the models seen before from the fresh table.
    const models: Record<string, Price | null> = {};
    for (const model of Object.keys(this.stored?.models ?? {})) models[model] = this.lookup(model);
    this.stored = { fetchedAt: this.now(), models };
    await this.deps.storage.setPrices(this.stored);
    this.deps.log.info(`price table downloaded: ${table.size} models`);
  }

  private async remember(model: string, price: Price | null): Promise<void> {
    const entries = Object.entries(this.stored!.models).filter(([m]) => m !== model);
    entries.push([model, price]);
    this.stored = { fetchedAt: this.stored!.fetchedAt, models: Object.fromEntries(entries.slice(-MAX_MODELS)) };
    await this.deps.storage.setPrices(this.stored);
  }
}

/** `fetch` with a timeout; throws on a non-2xx answer. */
export async function downloadText(url: string, timeoutMs: number): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}
