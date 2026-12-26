// bb takes the settings form's labels once, when the plugin defines the form,
// and the plugin reads its settings only through that definition. The server
// therefore defines the form in the language it stored at the last load
// (`Storage.formLanguage`). When the `language` setting differs from it (a
// user's change, or the first load after an upgrade), the relabeler stores
// the new language and reloads the plugin, which defines the form anew.
// `bb.sdk.plugins.reload({pluginId})` reloads only this plugin; the settings
// schema showed the new labels within a second (checked 2026-12-09, bb 0.51.0).

import type { Lang } from "../shared/setting-enums";
import { cleanMessage } from "../shared/messages";

/**
 * A reported browser language that differs from the stored one is taken only
 * this long after the last change: two open browsers in different languages
 * would otherwise reload the plugin in turn.
 */
export const CLIENT_LANGUAGE_HOLD_MS = 10 * 60_000;

/** Whether a reported browser language replaces the stored one. */
export function takesClientLanguage(stored: { lang: Lang; at: number } | null, lang: Lang, now: number): boolean {
  return stored === null || (stored.lang !== lang && now - stored.at >= CLIENT_LANGUAGE_HOLD_MS);
}

/** The reload runs after the settings write that changed the language has settled. */
export const RELOAD_DELAY_MS = 100;

export interface RelabelDeps {
  stored: () => Promise<Lang>;
  store: (lang: Lang) => Promise<void>;
  reload: () => Promise<unknown>;
  log: { info(message: string): void; warn(message: string): void };
  schedule?: (run: () => void, ms: number) => void;
}

/**
 * Returns the function that brings the form to `lang`: it stores `lang`,
 * reads it back and schedules one reload. A language equal to `formLang`
 * needs nothing, unless the form is `stale`: this load defined settings the
 * next one will not (`settings-move.ts`). One load reloads at most once, and
 * only after the stored language reads back as `lang`, so a failed write
 * cannot loop; the next change tries again.
 */
export function formRelabeler(formLang: Lang, deps: RelabelDeps, stale = false): (lang: Lang) => Promise<void> {
  const schedule = deps.schedule ?? ((run, ms) => void setTimeout(run, ms));
  let reloading = false;
  return async (lang) => {
    if ((lang === formLang && !stale) || reloading) return;
    reloading = true;
    try {
      await deps.store(lang);
      if ((await deps.stored()) !== lang) {
        deps.log.warn(`settings form language ${lang} was not stored; the form stays in ${formLang}`);
        reloading = false;
        return;
      }
    } catch (e) {
      deps.log.warn(`settings form language ${lang} was not stored: ${cleanMessage(e)}`);
      reloading = false;
      return;
    }
    deps.log.info(lang === formLang ? "settings form without the old settings, reloading" : `settings form language ${formLang} -> ${lang}, reloading`);
    schedule(() => {
      deps.reload().catch((e: unknown) => deps.log.warn(`reload for the settings form failed: ${cleanMessage(e)}`));
    }, RELOAD_DELAY_MS);
  };
}
