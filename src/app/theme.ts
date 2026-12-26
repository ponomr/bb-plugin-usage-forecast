// bb's light or dark theme, for colours that cannot be Tailwind classes:
// inline styles outside the plugin's scoped CSS (the sidebar ring) and
// colours picked at run time (the token charts' provider colours).

import { useSyncExternalStore } from "react";

function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
  return () => observer.disconnect();
}

/** True while bb's theme is dark (the `dark` class on the root, as Tailwind's `dark:` reads it). */
export function useDark(): boolean {
  return useSyncExternalStore(subscribeTheme, () => document.documentElement.classList.contains("dark"));
}
