# Deploying GEMA

Next.js in standalone mode, one container, one volume.

The image has not been built here — this machine has no Docker — so the
Dockerfile itself is unproven. What was tested is the layout it produces: the
standalone output was assembled exactly as the runner stage assembles it and
run, serving `/prijava` with 200 and redirecting `/nalozi` to sign-in.

## Portainer

**Stacks → Add stack → Repository**

| | |
| --- | --- |
| Repository URL | `https://github.com/Chook01/overwatch` |
| Repository reference | `refs/heads/main` |
| Compose path | `docker-compose.yml` |
| Authentication | on — username `Chook01`, and a GitHub token (below) |

The repository is private, so Portainer needs a token to clone it. On GitHub:
**Settings → Developer settings → Personal access tokens → Fine-grained
tokens → Generate new token**, repository access *Only select repositories*
→ this one, permission **Contents: Read-only**. Nothing broader is needed.

Then add these under **Environment variables**:

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_PB_URL` | PocketBase origin, e.g. `https://order-api.graver-elite.com`. No trailing slash. |
| `AUTH_SECRET` | `openssl rand -base64 32`. Changing it signs everyone out. |
| `PB_INTERNAL_URL` | Optional; where the server reaches PocketBase without Cloudflare. See below. |
| `TRACKING_URL` | Optional; the parcel tracking service. |
| `PORT` | Host port, default `3100`. |

Deploy. The first build takes a few minutes.

## The one thing that catches people

`NEXT_PUBLIC_PB_URL` is **compiled in at build time**, not read at run time.
Next replaces `NEXT_PUBLIC_*` with literals, and in this app that happens in
the server bundle — the address was found baked into four server chunks of a
production build. It also decides which host the image optimiser will accept,
so order photographs stop appearing if it is wrong.

So it is passed as a build argument as well as an environment variable, and
changing it needs a rebuild: in Portainer, **Update the stack** with *re-pull
and rebuild* ticked. Editing the environment variable alone leaves the compiled
address in place.

## Reaching PocketBase without Cloudflare

`NEXT_PUBLIC_PB_URL` is the address handed out in links: browsers, the image
optimiser and Instagram all fetch photographs from it, so it stays public.
The server's own API calls — sign-in, every read and write — go to
`PB_INTERNAL_URL` when it is set, and fall back to the public address when it
is not.

It matters because Cloudflare's Bot Fight Mode (free plan, zone-wide, no
exceptions) answers the server's POSTs with a challenge page. Sign-in then
fails with "Neispravan e-mail ili lozinka" for every account, while the same
login works from a laptop. Cloudflare → Security → Events shows it as
*Managed Challenge / Bot fight mode* from the server's IP.

- PocketBase on the same machine, published on a port:
  `http://host.docker.internal:8090` (the compose file maps that name to the
  host).
- PocketBase in a container on a shared Docker network: `http://<its service
  name>:8090`.

It is read at run time, so changing it needs only a restart, not a rebuild.
Postavke → Veza shows the address the server is actually using. A failed
sign-in that is not a wrong password is logged as `[auth] PocketBase sign-in
failed at …`.

## Instagram publishing needs a public PocketBase

Publishing does not upload the picture: Meta is handed a URL and fetches it.
If `NEXT_PUBLIC_PB_URL` is a private or loopback address the app refuses to
publish and says so, because Meta would otherwise fail with a download error
that explains nothing.

## What lives in the volume

The volume holds `data/`: the AI gateway key, WooCommerce and WordPress
credentials, Instagram tokens, the extraction review queue, and the record of
which shop orders and conversations already became orders.

It is deliberately **not** in the image and **not** in the repository. Back it
up; losing it means re-entering every credential and re-importing threads that
are already done.

Portainer prefixes volume names with the stack name, so a stack called `gema`
creates `gema_gema-data`. That is the name to look for under **Volumes**.

A fresh deployment starts with it empty: every credential is entered again in
Postavke, or the local `data/` folder is copied in once:

    docker cp ./data/. gema:/app/data/
    docker exec -u root gema chown -R nextjs:nodejs /app/data
    docker restart gema

The `chown` matters: `docker cp` writes files as root, and the app runs as an
unprivileged user that could then read its settings but never save them.

## Credentials are never baked into the image

`data/` is excluded from the build context, and the runner stage deletes the
directory before creating an empty one. Next's file tracing copies `data/` into
the standalone output, so without both of those a build run in a directory
holding real settings would ship live tokens inside an image layer.

## Updating

Portainer → the stack → **Update the stack**, with *re-pull image and rebuild*
ticked. The volume is untouched, so settings and tokens survive.

## Health

The container reports healthy once `/prijava` answers, not merely once the
port is open — Next accepts connections before it has finished starting.

## Instagram messages in real time (webhook)

Optional; without it Poruke checks Instagram once a minute.

1. Postavke → Instagram → **Poruke uživo**: press **Generiraj** for a verify
   token. The callback address is shown there, built from how the deployed
   GEMA is reached. It must be public `https://` — a local address cannot be
   reached by Meta.
2. Meta App Dashboard → Instagram → API setup with Instagram login →
   **Configure webhooks**: paste the callback URL and verify token, **Verify
   and save**, then switch on the **messages** field.
3. The Instagram app secret must be saved in Postavke: every delivery is
   checked against it, and one without a valid signature is refused (401).

Postavke shows when the last delivery arrived. The inbox shows **uživo** once
one has, and then checks Instagram only every five minutes as a safety net.

If a reverse proxy sits in front of the container, it must not buffer
`/api/instagram/events` (Server-Sent Events). The route sends
`X-Accel-Buffering: no`, which nginx honours.
