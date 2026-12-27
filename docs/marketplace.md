# BB marketplace listing

What the listing is built from and how to check it before a release.

- Repository: public `ponomr/bb-plugin-usage-forecast`, MIT, with the GitHub
  topic `bb-plugin`. The BB marketplace lists it self-published (since
  0.4.60): its crawler reads the newest `vX.Y.Z` tag, never `main`, so a
  release updates the listing within a crawl (the schedule says 30 min,
  GitHub runs it every 3-6 h). The listing's name and description are
  `bb.name` and `bb.description`, its icon `bb.branding.icon`, its tags
  `keywords` (at most 10; `bb-plugin` is dropped), its category and up to six
  screenshots `bbMarketplace` (each a file in `docs/screenshots/`, at least
  1200 px wide, at most 2 MB), its long description `PLUGIN_OVERVIEW.md` (at
  most 4000 characters, else it is left out). Run `bb plugin publish --check`
  before tagging; the crawl's verdict is under
  `github:ponomr/bb-plugin-usage-forecast` in
  <https://getbb.app/marketplace/index/v1/report.json>. It replaces the
  legacy entry `entries/usage-forecast.json` in get-bb/marketplace (same
  source); no marketplace PR is needed. Screenshots show host names as Server
  and Laptop and placeholder thread titles.
