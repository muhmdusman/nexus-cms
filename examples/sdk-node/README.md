# Example: @nexus-cms/sdk from Node

A runnable script (Node 22.18+, TypeScript run directly through type stripping) that exercises the API end to end:

1. lists the content types of the key's site,
2. creates a draft (`--type`, default `post`),
3. updates it (summary, body, SEO description) with optimistic concurrency (`baseUpdatedAt`),
4. publishes it,
5. reads it back through the public delivery API (site info and the entry with rendered HTML),
6. unpublishes and deletes it (skip with `--keep`, which leaves it published).

If a step fails after the draft exists, the script still tries to delete it (unless `--keep`).

## Run

Create an API key in the dashboard under **Developers** with the scopes `content:read`, `content:write` and
`content:publish`. The key's creator also needs permission to publish and delete content on the site.

```
cd examples/sdk-node
NEXUS_URL=http://localhost:3000 NEXUS_API_KEY=nxk_... node src/main.ts
NEXUS_URL=http://localhost:3000 NEXUS_API_KEY=nxk_... node src/main.ts --type page --keep
```

Exit code 0 on success, 1 on an API error (its status, code and details are printed), 2 when the environment is missing.

Typecheck: `../../node_modules/.bin/tsc -p .`
