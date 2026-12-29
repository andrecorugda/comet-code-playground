# Hosting comet

This guide takes a fresh **Ubuntu 24.04** server to a public comet at `https://play.burxt-lang.org`.
Follow it from top to bottom. There is no proxy in front: comet serves HTTPS itself through Burxt's
`std/tls.bx`, with a Let's Encrypt certificate from `certbot`, and answers port 80 with ACME
challenges and a redirect.

Every command here was run on an Ubuntu 24.04 machine **except the ones marked
`[not run here]`**. Those need a public server, a DNS name, or root on a real host, so they come from
the tools' documentation and have not been tested end to end. The first person to follow this on a
real server should remove each mark once its command has worked.

Replace `play.burxt-lang.org` with your own name throughout, in `deploy/comet.service` too.

**On Google Cloud:** start with [gcp.md](gcp.md). It creates the VM, its fixed address, the firewall and
the DNS record, and then sends you back here at step 2.

## 0. What you need

- A server with a public IPv4 address, 2+ CPUs and 4+ GB RAM (sixteen workers, four sandboxes).
- Somewhere to edit DNS for your domain.
- **Burxt 1.10.0 or later.** 1.8.0 is the first release whose `std/tls.bx` can serve TLS
  (`tls_server_context`), but its `std/json.bx` used quadratic memory on output with many newlines.
  One visitor's print loop took a worker to 13.7 GB, so 1.8.0 is not safe to expose; 1.8.1 fixed
  that, 1.8.3 lets an interface method return `Option<T>`, which the multi-file SOLID sample
  needs. 1.9.0 shipped `std/blackhole.bx`, which packs the page (`blackhole/build.bx`), and compiles
  WebAssembly multiplication without a host call; 1.10.0 moved Black Hole onto `[u8]`, which
  `blackhole/build.bx` and `blackhole/open.bx` now use, so 1.9.x no longer builds them. Step 3 installs 1.13.0, the release comet is tested on. Building comet against 1.7.0's library fails with `unknown type TlsServer`, and comet's own
  build says which release to install.

## 1. DNS `[not run here]`

At your DNS host, add an **A record**: name `play`, value your server's IPv4 address. Add an AAAA
record too if the server has IPv6. Before going on, check it from your laptop:

```sh
dig +short play.burxt-lang.org        # must print the server's address
```

Let's Encrypt validates over this name, so certbot fails until the record has propagated.

## 2. Packages

```sh
sudo apt-get update
sudo apt-get install -y docker.io certbot openssl curl git build-essential libssl-dev
sudo systemctl enable --now docker
```

`build-essential` gives Burxt the C compiler it links with, and `libssl-dev` lets comet link
OpenSSL, because `std/tls.bx` binds it. No Rust and no LLVM: the Burxt release is a single binary
with LLVM inside it. *(`apt-get install` was not run on a fresh server.)*

## 3. Burxt 1.13.0

The release is a tarball with the compiler and its standard library, checked against the release's
own `SHA256SUMS`:

```sh
cd /tmp
ARCH=$(uname -m)                            # x86_64, or aarch64 on ARM servers
curl -fsSLO https://github.com/andrecorugda/burxt/releases/download/v1.13.0/burxt-1.13.0-linux-$ARCH.tar.gz
curl -fsSLO https://github.com/andrecorugda/burxt/releases/download/v1.13.0/SHA256SUMS
grep "linux-$ARCH.tar.gz" SHA256SUMS | sha256sum -c -      # must print: ... OK
tar xzf burxt-1.13.0-linux-$ARCH.tar.gz
cd burxt-1.13.0-linux-$ARCH
sudo cp burxt /usr/local/bin/
sudo mkdir -p /usr/local/lib/burxt && sudo cp -r lib/* /usr/local/lib/burxt/
burxt --version                             # burxt 1.13.0 — the Burxt compiler
```

The compiler finds its library in `/usr/local/lib/burxt`, beside `/usr/local/bin/burxt`, so neither
building comet nor running it needs `BURXT_LIB`. This matters because comet also runs `burxt check`
for every visitor's keystroke, and it finds the compiler on the service's `PATH`. *(Verified here:
the published linux-x86_64 tarball passed its checksum, and comet built with it passed
`tests/server.bx`, 117 checked, 0 broken, 0 skipped, and `tests/browser.bx`, 21 checks in real
Chrome. The `sudo cp` into `/usr/local` was not run on this machine.)*

## 4. The `comet` user, and docker

**Give comet's data its own fixed-size filesystem first.** Everything comet writes lives under
`/var/lib/comet`: workspaces, uploaded images, runs, and every run's scratch directory (the unit sets
`TMPDIR=/var/lib/comet/tmp`). A run's `/work` is a host directory, and Docker cannot cap the size of a
bind mount. comet caps each FILE a run writes at 64 MB (`--ulimit fsize`), but many files are bounded
only by the 10 s deadline and the disk's speed. On its own 10 GB filesystem, the worst a visitor can do
is fill comet's directory until the next cleanup. The system disk, journald and Docker are unaffected.
A loop-mounted file is enough, and needs no second disk:

```sh
sudo fallocate -l 10G /var/lib/comet.img                                           # [not run here]
sudo mkfs.ext4 -q -m 0 /var/lib/comet.img                                          # [not run here]
sudo install -d /var/lib/comet                                                     # [not run here]
echo '/var/lib/comet.img /var/lib/comet ext4 loop,nodev,nosuid 0 2' | sudo tee -a /etc/fstab   # [not run here]
sudo mount /var/lib/comet && df -h /var/lib/comet                                  # [not run here]
```

Then the user, and the directories on that filesystem:

```sh
sudo useradd --system --home-dir /var/lib/comet --shell /usr/sbin/nologin comet   # [not run here]
sudo usermod -aG docker comet                                                      # [not run here]
sudo install -d -o comet -g comet -m 0750 /var/lib/comet
sudo install -d -o comet -g comet -m 0700 /var/lib/comet/tls
```

**Being in the `docker` group is equivalent to being root.** Anyone who can talk to
`/var/run/docker.sock` can run `docker run -v /:/host` and own the machine. The group is accepted
here for these reasons:

- **Visitors' code never holds that power.** comet starts each container itself, with arguments
  the visitor cannot influence: `--network=none --read-only --cap-drop ALL --security-opt
  no-new-privileges --pids-limit 128 --memory`, as comet's own uid (not root and not in the docker
  group), killed from outside by `timeout`. A visitor's program gets no socket, no writable root
  filesystem and no capability with which to reach the daemon.
- **The real exposure is a bug in comet itself.** Remote code execution in the comet process would
  be root on this host. The systemd unit narrows what that process can do (read-only system,
  no new privileges, one capability). It cannot narrow the docker socket, which is the point of the
  group.
- **The server runs comet and nothing else.** Rootless Docker, or a separate runner that holds the
  socket and takes requests from comet, would remove this exposure. Both are more machinery than a
  one-purpose host needs today, and they are the next step if it ever hosts anything else.

The docker CLI needs only the group, not a writable home. Checked here: with `HOME=/nonexistent`,
`docker info` still answered for a non-root user reaching a `root:docker 0660` socket through the
group, without sudo.

## 5. comet

```sh
sudo install -d -o "$USER" /opt/comet
git clone https://github.com/andrecorugda/comet-code-playground /opt/comet   # a deploy key if the repository is private
cd /opt/comet
burxt fetch                                         # star and bmx, at the commits burxt.lock records
burxt build service/comet.bx -o comet -lssl -lcrypto
sudo -u comet ./comet --provision --data /var/lib/comet
```

`--provision` builds every sandbox image under `environments/`. The first build takes several
minutes, and later builds are cached. It must run as `comet` so the data directory stays comet's.
`-lssl -lcrypto` links OpenSSL; without it the build ends in undefined `SSL_*` symbols.

`/opt/comet` belongs to you and comet only reads it. The unit runs comet from there, because comet
reads `environments/`, `web/` and `.burxt/` relative to its working directory.

## 6. The first certificate

Two problems meet at the first start. comet with TLS will not start without a certificate, and
Let's Encrypt will not issue one unless something on port 80 answers its challenge. The answer is
**`--acme-only`**: comet on port 80, serving `/.well-known/acme-challenge/<token>` from
`/var/lib/comet/acme` and refusing everything else with a sentence. It runs as a temporary unit, so
it gets port 80 the same way the real service does:

```sh
sudo systemd-run --unit comet-acme --uid comet --gid comet \
    -p AmbientCapabilities=CAP_NET_BIND_SERVICE --working-directory /opt/comet \
    /opt/comet/comet --acme-only --data /var/lib/comet                             # [not run here]
```

Check from your laptop that port 80 reaches it (open the firewall first, step 8, if it is on):

```sh
curl -i http://play.burxt-lang.org/        # 503: "…answers ACME challenges and nothing else"
```

Then issue the certificate. certbot writes the token into the webroot, and comet serves it:

```sh
sudo certbot certonly --webroot -w /var/lib/comet/acme -d play.burxt-lang.org \
    --deploy-hook 'install -o comet -g comet -m 0600 "$RENEWED_LINEAGE/privkey.pem" /var/lib/comet/tls/privkey.pem && install -o comet -g comet -m 0644 "$RENEWED_LINEAGE/fullchain.pem" /var/lib/comet/tls/fullchain.pem'
                                           # [not run here]: asks for an email and the terms once
sudo systemctl stop comet-acme
ls -l /var/lib/comet/tls                   # fullchain.pem and privkey.pem, owned by comet
```

**The deploy hook copies, and that is all it does.** certbot keeps `/etc/letsencrypt/live/` and the
private key readable by root only, and comet does not run as root. So the hook installs a copy into
comet's data directory, the key first and then the chain. certbot runs it after the first issuance
and after every renewal, because it records the hook in
`/etc/letsencrypt/renewal/play.burxt-lang.org.conf`. *(The hook's `install` command was run here
with a scratch lineage and destination.)*

**The hook does not restart comet, and it does not need to.** Every worker re-reads the chain file
about once a minute (every 60 requests or idle seconds, `--tls-recheck`). When the chain has
changed, the worker loads the new pair and serves it from the next handshake on, and connections
already open finish with the old one. If the worker catches the copy half-written, for example a
new chain beside the old key, the reload is refused, the worker keeps serving the certificate it
had, and it logs one line. The next check, a minute later, succeeds. `tests/server.bx` checks
exactly this sequence.

## 7. The service

```sh
sudo cp /opt/comet/deploy/comet.service /etc/systemd/system/comet.service
sudo systemctl daemon-reload
sudo systemctl enable --now comet                                               # [not run here]
curl -I https://play.burxt-lang.org/api/status       # 200, with Strict-Transport-Security
curl -I http://play.burxt-lang.org/some/page         # 301 Location: https://play.burxt-lang.org/some/page
```

`systemd-analyze verify deploy/comet.service` passes on this machine (systemd 255). No other
complaint remained once the binary path existed.

How the unit runs comet:

- **Ports 80 and 443 without root**: `AmbientCapabilities=CAP_NET_BIND_SERVICE`, with
  `CapabilityBoundingSet` limiting the process to that one capability. This is better than
  `setcap cap_net_bind_service=+ep /opt/comet/comet`. setcap also works, but every rebuild writes
  a new binary that loses the capability, and the capability belongs to the file, not the service.
- **Hardening that keeps docker and the data directory working**: `ProtectSystem=strict` (only
  `/var/lib/comet` is writable, through `StateDirectory`), `ProtectHome`, `NoNewPrivileges`,
  `PrivateTmp`, and the kernel-protection settings.
- **`TMPDIR=/var/lib/comet/tmp` is required, not tidiness.** A run's files go into a scratch
  directory that is bind-mounted into the container (`docker run -v <dir>:/work`). The Docker
  daemon resolves `<dir>` in the host's mount namespace, so a directory in comet's private `/tmp`
  reaches the container as an empty one the daemon creates, and every run fails. This was observed
  here, with Docker Desktop's engine: from a process in its own mount namespace with a private
  `/tmp`, a file written to `/tmp/x` was not visible inside a container mounting `/tmp/x`. The
  daemon created an empty, root-owned `/tmp/x` on the host instead. A native Docker Engine does the
  same for `-v`. comet's scratch directories honour `TMPDIR`, which moves them to a path both sides
  see.
- `Restart=always`. A stopped master takes its workers with it within a second, because each
  worker checks its parent between requests.

## 8. Firewall `[not run here]`

```sh
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

Allow OpenSSH **before** `enable`, or the SSH session is cut off. Port 80 must stay open after the
first certificate, because renewals answer their challenge there. The sandboxes publish no ports
(`--network=none`), so Docker's habit of bypassing ufw for published ports does not apply.

## 9. Renewal `[not run here]`

Ubuntu's certbot package installs `certbot.timer`, which tries renewal twice a day. A renewal uses
the same webroot, served by the running comet on port 80, so nothing stops.

```sh
systemctl list-timers certbot.timer
sudo certbot renew --dry-run       # exercises the challenge; a dry run skips deploy hooks
```

To see a reload happen, run `sudo certbot renew --force-renewal` once and watch the log (step 10)
for `loaded the renewed certificate`.

## 10. Logs

```sh
journalctl -u comet -f              # follow
journalctl -u comet --since today
journalctl -u comet -g certificate  # the reload lines
```

The lines to know:

- `comet on https://play.burxt-lang.org:443 (http on 80 redirects) — 16 workers, …` at start.
- `comet: worker <pid> loaded the renewed certificate`: once per worker after a renewal.
- `comet: worker <pid> kept the certificate it had — the one on disk was refused: …`: a renewal
  the worker could not load yet. The rest of the line says which file and why. One line per worker,
  not one a minute.
- `comet: cannot serve HTTPS — …` at start: the certificate or key is missing, unreadable, or not
  a pair. The service restarts every 2 s until it is fixed.

## 11. Updating

```sh
cd /opt/comet
git pull
burxt fetch
burxt build service/comet.bx -o comet.new -lssl -lcrypto && mv comet.new comet
sudo -u comet ./comet --provision --data /var/lib/comet    # only if environments/ changed
sudo systemctl restart comet
```

`mv` swaps the binary atomically, so the running service never executes a half-written file. The
restart drops connections that are open at that moment, which takes about a second. To update
Burxt itself, repeat step 3 and then rebuild comet.

## 12. The operator's report

comet records each page load, check and run under `/var/lib/comet/analytics/`, one file per event,
and deletes a day's record after 90 days (`service/analytics.bx`; the page's footer links to
`/privacy.html`, which says so). The report at `https://play.burxt-lang.org/admin/` is off until it
has a password. Set one from standard input, so it is in no shell history:

```sh
cd /opt/comet
read -rs P && printf '%s\n' "$P" | sudo -u comet ./comet --set-admin-password --data /var/lib/comet; unset P
```

The browser then asks for it (any user name). Only a PBKDF2 hash is stored, in
`/var/lib/comet/admin.password`; run the command again to change it, delete the file to turn the
report off.

## 13. Without Docker: the native sandbox

Burxt runs natively on any Linux, and Docker was never what made a run possible: it was what kept a
stranger's run away from the machine. The same walls come from Linux itself, so comet can build them
without Docker:

```sh
COMET_BACKEND=native ./comet --port 8090 --data /var/lib/comet
```

Each run then gets its own empty root: its folder at `/work`, a private `/tmp`, read-only system and
tool folders, no network, no view of other processes, no privileges (`unshare`, `pivot_root`,
`setpriv`), plus the deadline, memory and file-size limits, and `TasksMax` where a user systemd
answers. `tests/server.bx` checks that a host file does not exist for the program, that there is no
network, and that `/usr` is read-only.

- **It needs unprivileged user namespaces.** `unshare --user --map-root-user true` must succeed as the
  comet user. Some distributions restrict them (Ubuntu 24.04's AppArmor setting
  `kernel.apparmor_restrict_unprivileged_userns`); where it fails, use Docker.
- **Tools outside `/usr`** are exposed read-only by naming their folders: `COMET_SANDBOX_PATHS` (colon
  separated, the tools' real folders and anything they load) and `COMET_SANDBOX_PATH` (PATH inside).
  `BURXT_LIB` is exposed automatically. star previews also need `star-build`, `star-generate` and
  `wasm-ld` on that PATH.
- **For a public server, Docker remains the default.** It caps processes even where no user systemd
  runs; natively, a fork bomb is bounded only where `systemd-run --user` works.

## 12. The abuse limits, and where to tune them

| Limit | Value | Where |
|---|---|---|
| checks per client address | 120 a minute | `CHECKS_PER_MINUTE`, `service/comet.bx` |
| runs per client address | 20 a minute | `RUNS_PER_MINUTE`, `service/comet.bx` |
| image uploads per client address | 30 an hour | `UPLOADS_PER_HOUR`, `service/comet.bx` |
| workspaces made per client address | 60 an hour | `WORKSPACES_PER_HOUR`, `service/comet.bx` |
| checks running at once (a fourth waits up to 10 s) | 3 | `CHECKS_AT_ONCE`, `service/lang.bx` |
| memory per check's compiler | 2 GiB | `CHECK_MEMORY_KB`, `service/lang.bx` |
| a BMX document's processing, in its own process | 512 MB, 5 s | `BMX_MEMORY_KB`, `BMX_SECONDS`, `service/lang.bx` |
| a worker's memory before it is replaced | 256 MB, checked after each request | `WORKER_RSS_MAX_KB`, `service/comet.bx` |
| comet's processes together | 60% of the machine's memory | `MemoryMax` in the unit |
| JSON nesting in a request body | 64 levels | `JSON_DEPTH_MAX`, `service/comet.bx` |
| messages in one MCP batch | 16 | `MCP_BATCH_MAX`, `service/mcp.bx` |
| sandboxes at once (a fifth run gets 503) | 4 | `--sandboxes` in the unit |
| workers (connections served at once) | 16 HTTPS, 2 on port 80 | `--workers` in the unit; `DOOR_WORKERS` |
| request body | 4 MiB, refused from its header | `BODY_MAX_BYTES`, `service/comet.bx` |
| source per check or run | 64 KiB | `SOURCE_MAX_BYTES`, `service/lang.bx` |
| image size, images per workspace | 2 MiB, 20 | `ASSET_MAX_BYTES`, `ASSET_MAX_COUNT`, `service/store.bx` |
| run time | 10 s Burxt, 60 s star build | `timeout_ms` in `environments/*.json` |
| sandbox memory, processes | 2 GiB per vCPU, 128 | `vcpus` in `environments/*.json`; `service/sandbox.bx` |
| a run's output handed back | 1 MiB per stream, then a note saying it was cut | `OUTPUT_MAX_BYTES`, `service/sandbox.bx` |
| a run's output Docker keeps on disk | 16 MB per run (two 8 MB files) | `RUN_LOG_MAX` × `RUN_LOG_FILES`, `service/sandbox.bx` |
| any single file a run writes | 64 MB | `RUN_FILE_MAX_BYTES`, `service/sandbox.bx` |
| everything comet stores | the size of its own filesystem (10 GB in step 4); below 2 GB free, new workspaces, events and uploads pause | `fallocate` in step 4; `DISK_FREE_MIN_KB`, `service/store.bx` |
| one event, events kept, one page of events | 160 KB (larger keeps no source), 200 per workspace, 1 MB | `EVENT_MAX_BYTES`, `EVENTS_KEPT`, `EVENTS_PAGE_MAX_BYTES`, `service/store.bx` |
| request head arriving / TLS handshake | 5 s per read; 15 s for a whole request | `read_request`, `REQUEST_SECONDS`, `HANDSHAKE_SECONDS`, `service/comet.bx` |
| runs and unused workspaces kept | 24 hours; 7 days for a workspace holding images | `cleanup`, `WORKSPACE_WITH_ASSETS_MINUTES`, `service/store.bx` |

With TLS on, the client address is the TCP peer. `x-forwarded-for` is believed only from
127.0.0.1, and with no proxy nothing legitimate sends it from there. After changing a constant,
rebuild and restart (step 11). After changing an `environments/*.json` file, run `--provision`
again too.
