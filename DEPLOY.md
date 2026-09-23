# Deploying Overwatch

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
| Compose path | `docker-compose.yml` |

Then add these under **Environment variables**:

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_PB_URL` | PocketBase origin, e.g. `https://order-api.graver-elite.com`. No trailing slash. |
| `AUTH_SECRET` | `openssl rand -base64 32`. Changing it signs everyone out. |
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

## Instagram publishing needs a public PocketBase

Publishing does not upload the picture: Meta is handed a URL and fetches it.
If `NEXT_PUBLIC_PB_URL` is a private or loopback address the app refuses to
publish and says so, because Meta would otherwise fail with a download error
that explains nothing.

## What lives in the volume

`overwatch-data` holds `data/`: the AI gateway key, WooCommerce and WordPress
credentials, Instagram tokens, the extraction review queue, and the record of
which shop orders and conversations already became orders.

It is deliberately **not** in the image and **not** in the repository. Back it
up; losing it means re-entering every credential and re-importing threads that
are already done.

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
