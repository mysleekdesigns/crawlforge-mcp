# domutils-compat

A temporary replacement for `domutils` 3, which has six open advisories
(GHSA-42h4-gpjh-8xhf and others) and no patched 3.x release. cheerio 1.2.0 still
needs 3.x, and a plain override to 4.x breaks every selector with
"adapter.isTag is not a function". This is `domutils` 4.1.2 with that export added back.

- `package.json` installs `vendor/domutils-compat-4.1.2.tgz` as a dev dependency and
  points the `domutils` override at it. It is a packed file, not a linked folder, so a
  copied `node_modules` (Docker, `.mcpb`) works on its own.
- npm ignores overrides in an installed package, so people who install
  `crawlforge-mcp-server` from npm still get `domutils` 3.
- After changing this folder, run `npm pack ./vendor/domutils-compat --pack-destination vendor`,
  rename the result to `domutils-compat-4.1.2.tgz`, and reinstall.

Remove the folder, the `.tgz`, the dev dependency, the override and the Dockerfile
`COPY vendor` lines once cheerio publishes a release that uses `domutils` 4.1 or later
(cheeriojs/cheerio issue 5852).
