# Hosting comet on Google Cloud

This page gets you a Google Cloud VM with a fixed address, an open web firewall and a DNS name. After
that you continue with [README.md](README.md) from **step 2**, because the VM is the "fresh Ubuntu 24.04
server" that guide starts from.

**Nothing on this page was run against a real Google Cloud project.** Every command is marked
`[not run here]`. What was checked, on 2026-12-26:

- Each `gcloud` flag used here appears in the help output of Google Cloud SDK 594.0.0. No account was
  signed in.
- Image families, machine shapes, the IAP address range, OS Login, snapshot schedules, the Ops Agent
  and pricing links come from Google's documentation pages, read that day. They are linked where used.

## Why a Compute Engine VM, and not Cloud Run or GKE

comet runs every visitor's program in a Docker container that it starts itself, through the host's own
Docker daemon, with `--network=none`, a read-only root, a memory cap and `--cap-drop ALL`. That needs
a machine where comet can talk to a Docker daemon. Cloud Run runs your container but gives it no Docker
daemon to start more containers with, so runs could not happen at all. GKE could provide one, but it
is a cluster to operate and pay for, for a single service that fits on one machine. A Compute Engine
VM with Docker installed is exactly the "one Linux server with Docker" comet was built for, and
nothing in the rest of the guide changes.

## G1. Project, region and zone `[not run here]`

```sh
gcloud auth login
gcloud config set project PROJECT_ID
gcloud config set compute/region asia-southeast1      # choose a region near your visitors
gcloud config set compute/zone asia-southeast1-b
gcloud services enable compute.googleapis.com
```

The rest of this page uses the configured region and zone, so no command repeats `--zone` or
`--region` unless it needs to. Pick the zone with the machine type you want; the Arm note in G3 is
the case where that matters.

## G2. A static external address `[not run here]`

```sh
gcloud compute addresses create comet-ip --region=asia-southeast1
gcloud compute addresses describe comet-ip --region=asia-southeast1 --format="value(address)"
```

The second command prints the address. The DNS record in G6 points at it. Without a reserved address,
a VM's external address can change when the VM is stopped, and the DNS record would then point
somewhere else.

**A reserved address costs money whether or not it is in use.** Google charges more for one that is
reserved but not attached. Release it if you take the VM down for good
(`gcloud compute addresses delete comet-ip --region=asia-southeast1`). See
[IP address pricing](https://cloud.google.com/vpc/network-pricing#ipaddress).

## G3. The VM `[not run here]`

```sh
gcloud compute instances create comet \
    --machine-type=e2-standard-8 \
    --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
    --boot-disk-size=50GB --boot-disk-type=pd-balanced \
    --address=comet-ip \
    --tags=comet-web \
    --metadata=enable-oslogin=TRUE
```

**Machine type: `e2-standard-8` (8 vCPUs, 32 GB)**, for the unit's `--workers 16 --sandboxes 4`.
Each sandbox gets 1 vCPU and 2 GiB (`vcpus` in `environments/*.json`, `--cpus` and `--memory` in
`service/sandbox.bx`). Four busy sandboxes therefore hold 4 vCPUs and 8 GiB. The other half is for the
compiler that every keystroke's check runs, so typing stays fast while runs are going.

**Cheaper: `e2-standard-4` (4 vCPUs, 16 GB)**, with `--sandboxes 2 --workers 8` in
`deploy/comet.service`. Two runs at a time is enough for light traffic. A third run gets the
"every sandbox is in use" answer, and nothing breaks. Lower `--sandboxes` first, because a sandbox
holds a whole vCPU for up to 10 s (60 s for a star build). `--workers` only caps how many
connections are served at once. The shapes are from Google's
[general-purpose machine families](https://cloud.google.com/compute/docs/general-purpose-machines).

**Boot disk: 50 GB, balanced persistent disk.** Ubuntu takes a few GB. The two sandbox images (one
with Burxt, one with Burxt plus star and a wasm linker) and Docker's build cache take a few more. The
`/var/lib/comet` workspaces are small and deleted after 24 hours. 50 GB leaves room for image
rebuilds after an update without watching the disk. The disk can be grown later, but not shrunk.

**`--address=comet-ip`** attaches the reserved address. The flag takes an address resource's name or
the IP itself. **`--tags=comet-web`** is what the firewall rules in G4 select.

**Arm (T2A, Ampere Altra): not today.** The host side works, because Burxt ships a
`linux-aarch64` tarball and step 3 of the README picks it with `uname -m`. The sandboxes do not:
`environments/burxt.json` and `environments/star.json` download the **`linux-x86_64`** Burxt tarball
inside the container, so on an Arm host every sandbox image would hold a compiler that cannot run.
Use Arm once those two files choose the tarball by `$(uname -m)`. Then the command above becomes
`--machine-type=t2a-standard-8 --image-family=ubuntu-2404-lts-arm64`. T2A is only offered in some
zones, so check yours with
`gcloud compute machine-types list --filter="name=t2a-standard-8"` `[not run here]`.

## G4. Firewall `[not run here]`

```sh
gcloud compute firewall-rules create comet-web \
    --network=default --direction=INGRESS --action=ALLOW \
    --rules=tcp:80,tcp:443 --source-ranges=0.0.0.0/0 --target-tags=comet-web

gcloud compute firewall-rules create comet-ssh-from-iap \
    --network=default --direction=INGRESS --action=ALLOW \
    --rules=tcp:22 --source-ranges=35.235.240.0/20 --target-tags=comet-web
```

Port 80 must stay open even with HTTPS, because certificate renewals answer their challenge there
(README step 9). Port 443 is the site.

**SSH only through IAP, not open to the internet.** The default network comes with a rule,
`default-allow-ssh`, that opens port 22 to `0.0.0.0/0` for every VM in it. The second rule above
lets SSH in only from Google's Identity-Aware Proxy range, `35.235.240.0/20`
([IAP TCP forwarding](https://cloud.google.com/iap/docs/using-tcp-forwarding)). `gcloud compute ssh
--tunnel-through-iap` connects through it, after checking your Google account. If this project hosts
nothing else, delete the open rule:

```sh
gcloud compute firewall-rules delete default-allow-ssh      # [not run here]: affects every VM on the network
```

To use IAP, your account needs `roles/iap.tunnelResourceAccessor`, which a project owner already
has.

## G5. SSH in `[not run here]`

```sh
gcloud compute ssh comet --tunnel-through-iap
```

With OS Login on (`enable-oslogin=TRUE` in G3), you sign in as your Google account's POSIX user, and
access follows IAM (`roles/compute.osAdminLogin` for sudo) rather than SSH keys stored in metadata.
`gcloud` creates and registers the key on the first connection.

## G6. DNS at Hostinger `[not run here]`

In Hostinger's control panel, open the DNS records of `burxt-lang.org` and add:

| Type | Name | Points to | TTL |
|---|---|---|---|
| A | `play` | the address from G2 | 3600, or lower while you are testing |

Remove any other A or AAAA record named `play`, so the name points only at the VM. The VM has no IPv6
address unless you configure one, so add no AAAA record. Check the record from your own machine before
step 6, because Let's Encrypt validates over it:

```sh
dig +short play.burxt-lang.org        # must print the address from G2
```

This replaces README step 1.

## Continue with the README from step 2

Three differences on Google Cloud:

- **Step 2 (packages):** the Ubuntu image is a normal Ubuntu 24.04. Install the packages exactly as
  written.
- **Step 6 (first certificate):** the `curl` check from your laptop needs the G4 firewall rule
  already in place. It is.
- **Step 8 (ufw): skip it.** The VPC firewall from G4 already admits only 80, 443, and 22 from IAP,
  and it does so before traffic reaches the VM, where you can see the rules in one place. ufw on top
  of it is a second list that has to agree with the first. If you keep ufw anyway, its
  `ufw allow OpenSSH` is still required, because IAP's SSH arrives on port 22 like any other, from
  `35.235.240.0/20`.

## Costs

Use Google's [pricing calculator](https://cloud.google.com/products/calculator) with the VM from G3:
the machine type, a 50 GB balanced disk, and one static external address. The rate pages behind it:

- [VM instance pricing](https://cloud.google.com/compute/vm-instance-pricing)
- [Disk and image pricing](https://cloud.google.com/compute/disks-image-pricing)
- [Static and external IP address pricing](https://cloud.google.com/vpc/network-pricing#ipaddress)
- Outbound traffic is billed too, on the same network pricing page. comet's pages and run results are
  small.

This page gives no dollar figures. On 2026-12-26 the VM rates for these machine types could not be read
from Google's pages as text, and a figure copied from anywhere else would go stale quietly. The
calculator is current.

## Optional hardening, each worth doing

- **OS Login and IAP-only SSH:** already set up by G3 to G5. Deleting `default-allow-ssh` finishes
  it.
- **Automatic security updates:** Ubuntu's `unattended-upgrades` applies security fixes daily. Check
  it with `systemctl status unattended-upgrades`, or set it up with
  `sudo apt-get install -y unattended-upgrades && sudo dpkg-reconfigure -plow unattended-upgrades`
  `[not run here]`. A kernel update still needs a reboot, which restarts comet through systemd.
- **Boot disk snapshots: not needed.** Workspaces expire after 24 hours, the code is in git, the
  sandbox images rebuild with `--provision`, and the certificate can be issued again. A rebuild from
  this page and the README is the recovery plan. If you want a faster restore anyway,
  `gcloud compute resource-policies create snapshot-schedule comet-weekly --region=asia-southeast1 --max-retention-days=14 --weekly-schedule=sunday --start-time=03:00`
  and then
  `gcloud compute disks add-resource-policies comet --resource-policies=comet-weekly`
  `[not run here]` ([scheduled snapshots](https://cloud.google.com/compute/docs/disks/scheduled-snapshots)).
- **Logs in Cloud Logging:** install the Ops Agent with
  `curl -sSO https://dl.google.com/cloudagents/add-google-cloud-ops-agent-repo.sh && sudo bash add-google-cloud-ops-agent-repo.sh --also-install`
  `[not run here]`
  ([installation](https://cloud.google.com/stackdriver/docs/solutions/agents/ops-agent/installation)).
  By default it collects the syslog files (`/var/log/syslog`). It reads the journal, where comet logs
  (README step 10), only if you add a `systemd_journald` receiver to its configuration
  ([configuration](https://cloud.google.com/stackdriver/docs/solutions/agents/ops-agent/configuration)).
