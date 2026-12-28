# comet

<!-- not-burxt: docs -->

**The playground for Burxt, BMX and star-burxt.** Write code in your browser and it is checked as you
type by the real compilers, then run in a sandbox. Or connect your own AI agent and watch it write,
check and run code in your tab.

- **Burxt**: a strict, compiled language. Every keystroke is checked by the real compiler (about
  10 ms), and **Run** compiles and runs the program in a sandbox with no network.
- **BMX**: write a document and it becomes a web page as you type, with a **Values** tab for the
  data its slots need.
- **star-burxt**: a component framework, like Svelte or Vue. **Run** builds it to WebAssembly and
  shows the live app.

Each language starts with graded samples, from "Hello" to a small real app, listed in the Explorer
for the language you picked. Save your own as samples, add images to use in your code, and share a
link to what you wrote.

**A Burxt or star program can be many files in folders**, the way a real one is built. The Explorer
works like a desktop's file manager: right-click a file or folder to create, rename or delete it, add
`.bx` files from your computer (or drop them on the editor), or download a file or the whole project
as a zip. Renaming moves the imports with it, and a delete can be undone. The sample "A layered app:
SOLID across folders" splits a bank transfer into domain, ports, adapters, policies and services,
wired together by interfaces, with no inheritance.

comet is itself built with what it teaches: the server is Burxt and the page is one star-burxt
component. The only JavaScript on the page is star-burxt's own driver.

## Let your agent do it

Press **Connect agent** in comet and copy one line:

```sh
claude mcp add --transport http comet https://play.burxt-lang.org/mcp/<your-workspace>
```

Your agent gets six tools: `guide` (a reference for each language, every example in it checked),
`check`, `run`, `show` (put code in your open editor), `list_assets` and `upload_asset`. What it does
appears live in your tab, marked as the agent's. Your agent runs on your own account: comet never
calls a model, so it costs the host nothing per visitor.

## Run it on your machine

You need Burxt 1.10.0 or later (`burxt --version`), a C compiler, OpenSSL's development files, and
Docker for the Run button.

```sh
git clone https://github.com/andrecorugda/comet-code-playground
cd comet-code-playground
burxt fetch                 # star-burxt and BMX, pinned in burxt.lock
burxt run app.bx            # builds comet, prepares the sandbox images, serves http://localhost:3000
```

Checking works without Docker; only Run needs it. Press Enter to stop.

## Host it

[`deploy/README.md`](deploy/README.md) takes a fresh Ubuntu 24.04 server to a public HTTPS comet,
step by step: DNS, Burxt 1.12.0, a `comet` user, the sandbox images, a Let's Encrypt certificate
through certbot, a systemd unit, and the firewall. comet serves HTTPS itself (no nginx or Caddy) and
picks up a renewed certificate without a restart.

What a public host needs, and has:

- **A sandbox for every run:** no network, a read-only filesystem, memory and process limits, every
  capability dropped, a non-root user, and a hard time limit enforced from outside.
- **Abuse limits per visitor:** checks, runs and uploads per minute, at most four sandboxes at once,
  64 KiB of source, 2 MB per image. Old workspaces are cleaned up after a day.
- **Nothing of the host's leaks into an error:** a `use` line outside the standard library and the
  project's own files is refused before the compiler can read it, and a path that climbs out of the
  project is refused the same way.
- **Idle connections cannot hold workers:** handshakes and requests are bounded by timeouts.

## How it is built

| | |
|---|---|
| `service/comet.bx` | The server: pre-forked workers on one port, the API, HTTPS, and the abuse limits |
| `service/lang.bx` | Checking and running each language |
| `service/store.bx` | Workspaces, assets and the events feed |
| `service/mcp.bx` | The MCP endpoint for agents |
| `service/sandbox.bx` | The Docker sandbox |
| `Playground.sbmx`, `ui/` | The page: one star-burxt component and its Burxt modules |
| `guides/` | The language references agents read through `guide` |
| `web/` | What the browser loads: the page, the stylesheet, the compiled component, star's driver |
| `deploy/` | Hosting: the guide and the systemd unit |

### Rebuilding the page

`web/playground.wasm` is committed, so a server never needs a wasm toolchain. Rebuild it after
changing `Playground.sbmx` or `ui/`, **and after moving to a new Burxt**, because the component
compiles Burxt's standard library in with it. CI rebuilds it and refuses a stale copy. The
bytes depend on the linker, so use the one CI pins, Rust 1.97.1's `rust-lld`; nothing compiles
Rust.

```sh
rustup toolchain install 1.97.1 --profile minimal
star=.burxt/packages/https---github-com-andrecorugda-star-burxt-v0-3-0   # the tag burxt.lock pins
cp -r "$star" /tmp/star && (cd /tmp/star && burxt fetch && mkdir -p bin \
  && burxt build examples/build.bx -o bin/star-build \
  && burxt build examples/generate.bx -o bin/star-generate)
mkdir -p /tmp/page/build && cp -r ui /tmp/page/ui && cp -r ui /tmp/page/build/ui && cp Playground.sbmx /tmp/page/
(cd /tmp/page && PATH="/tmp/star/bin:$PATH" star-build Playground.sbmx playground build)
cp /tmp/page/build/playground.wasm web/playground.wasm
```

After rebuilding it, repack it — `web/playground.wasm.bh` and its decoder `web/blackhole.wasm`
come from it, and CI refuses a stale copy of either:

```sh
burxt build blackhole/build.bx -o /tmp/bh-build && /tmp/bh-build
```

### How the page loads

The interface arrives packed by **Black Hole**, Burxt's own compressor (`std/blackhole.bx`), and is
opened in the browser by a 57 KB decoder that Burxt compiled to WebAssembly (`blackhole/open.bx`,
driven by `web/blackhole.js`). On the wire that is 174 KB (the 151 KB page, the decoder gzipped to
20 KB, and 3 KB of script) against 302 KB for the gzipped module. If the decoder cannot open the
file, the page loads the gzipped module instead and says why in the console.

First load in Chromium, measured 2026-12-27 on Burxt 1.10.0, against gzip given the same preloading
(ms):

| network | gzip module | Black Hole | saved |
|---|---|---|---|
| 20 Mbps, 40 ms | 355 | 256 | 28% |
| 9 Mbps, 60 ms | 631 | 475 | 25% |
| 1.6 Mbps, 150 ms | 3,291 | 2,093 | 36% |
| 0.5 Mbps, 400 ms | 10,307 | 6,458 | 37% |

On every real connection measured, it saves between a quarter and over a third of the wait.

## Tests

```sh
burxt build tests/server.bx -o /tmp/comet-server-test && /tmp/comet-server-test
burxt build tests/browser.bx -o /tmp/comet-browser-test && /tmp/comet-browser-test
```

`tests/server.bx` checks every answer the API promises over a real socket, including the sandbox,
MCP, and HTTPS with a certificate made at test time. `tests/browser.bx` drives real Chrome with
real clicks and keys. Both are Burxt, and both fail every check when the
behaviour they guard is broken on purpose (`-- --prove-it`).

## Licence

MIT.
