# Sea of Sound relay

The host browser runs [the room](../sea/room.mjs) and the encounter engine. The Worker assigns a random room ID, then a Durable Object relays events over WebSockets. The original host socket owns the room. Anyone with the invitation can join one of the five guest seats. The host's departure or a two-hour alarm ends the room. The relay does not write messages, scores or invitation lists to storage.

The invitation carries the room ID in the URL fragment. The guest browser sends that ID to the relay when it connects. Treat the entire link as private. The origin check limits browser access to the configured site. It does not verify a person's identity.

## Running a separate deployment

1. Choose a Worker name in `wrangler.jsonc`, and set the exact site origin in `worker.mjs`. The origin includes the scheme and port when applicable.
2. From this directory, deploy to your Cloudflare Workers account with `npx wrangler deploy`. Check that `GET /health` returns `Sea of Sound · v1`.
3. Set the matching WebSocket endpoint in [remote.mjs](../sea/remote.mjs), keeping the `/v1/` suffix. Publish the static site with the same origin used in step 1. GitHub Pages deploys only the client. Worker changes require a separate deployment.

Run `node --test tests/*.test.cjs` from the repository root for offline checks. With the Node package `ws` installed, `node tests/sea-live.cjs` opens and closes an actual test room on the public relay. It verifies both directions, shared timing, matching phrases, rejoining and expired invitations. No invitations are sent to people.
