// Whether and where the widgets show bb's Account Pooler (the built-in
// `account-pool` plugin): `off` hides it; `first` makes the pool the first
// tab of the limits card and the source the compact widgets (band, header,
// sidebar ring, floating widget) draw from; `after` adds it as the last tab,
// after the machines, and leaves the compact widgets on the machines.

import { oneOf } from "./language";

export const ACCOUNT_POOL = ["off", "first", "after"] as const;
export type AccountPool = (typeof ACCOUNT_POOL)[number];
export const DEFAULT_ACCOUNT_POOL: AccountPool = "off";

/** A stored setting value, or the default for anything unknown. */
export const parseAccountPool = (value: unknown): AccountPool => oneOf(ACCOUNT_POOL, value, DEFAULT_ACCOUNT_POOL);
