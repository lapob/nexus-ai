# NexusNXS Server Operations

## Purpose

The server profile keeps NexusNXS reachable without opening the desktop interface.
It starts the local model runtime and the protected remote gateway, while voice,
visualizers, renderer, and desktop warm-up remain disabled.

## Storage

Source code lives in `.AI`. Mutable server state lives in the sibling
`.nexus-data` directory on the same external SSD. Model libraries remain in the
configured portable Ollama location. The operating system contains only the
scheduled-task registration required to start the server.

On Windows, a portable library under square brackets uses the existing
`NexusNXS-Models` name at the volume root. Its root is now a real directory:
recent Ollama versions reject some manifest paths through a root junction.
Only small catalogs are materialized; `blobs` links to the original weights.
The owner marker records source-manifest hashes. Unchanged converted v2
manifests survive restart; a changed or removed source invalidates its derived
entry. Unowned directories and links outside the manifest/blob scope are
rejected. Runtime-created tags and metadata in this catalog are persistent
model state, not disposable files; retain them when backing up model aliases.
Original manifests and weights are not moved or modified by this adapter.

## Pinned local runtime

`config/ollama-runtime.json` pins the official Windows and ROCm archives by
version, URL, size and SHA256. Provisioning verifies both archives before
extraction, verifies executable/library publishers and runs the distribution
security gate before and after publication. Cached archives may be supplied
with `-BaseArchivePath` and `-RocmArchivePath`; use `-KeepBackup` for rollback.
The development loopback exception is not accepted by provisioning.

Ollama 0.40.22 passed the distribution gate on 12 December 2026: official
Authenticode signature and zero High/Critical Grype matches. It replaced
0.40.9, blocked once the reviewed exception for GO-2026-6860 (golang.org/x/net
v0.61.0) expired; 0.40.22 ships x/net v0.63.0, so the exception was removed.
A reviewed exception lasts at most 30 days: when one is close to expiry, check
for a fixed official runtime and run `npm run prepare:ollama -- -ReplaceBlocked`
before it lapses, otherwise the server stays not_ready. The headless server
checks the policy one minute after start and every 6 hours: when an exception
expires within 7 days, has expired or the policy is unreadable, it logs a
warning and sends NexusNXS Control an opaque `runtime-security` notification
(at most once a day per state) that opens Sistema; the Runtime AI card shows
"Eccezioni sicurezza" with the days left, never advisories or hashes. This is not
proof that every native dependency or execution path is vulnerability-free.
Malformed or incomplete scanner output is rejected. The owned runtime also
sets `OLLAMA_NO_CLOUD=1`, independently of application-level preferences.
Updating this runtime restores the selected baseline; it does not promote an
experimental model or certify model quality, signatures or commercial readiness.

Stable-release questions use a shorter product query, and a retrieved GitHub
release index may be enriched from the fixed public GitHub API. Only one
repository is looked up, without a token; draft/prerelease, mismatched links,
invalid dates, API errors and cancellation do not invent a release. The source
is the direct release page with publication/retrieval dates, within the normal
cache budget. This is public web retrieval, not cloud model inference.

## Commands

```powershell
npm run nexus:start
npm run nexus:stop
npm run nexus:restart
npm run nexus:status
npm run nexus:repair

npm run server:install
npm run server:start
npm run server:stop
npm run server:restart
npm run server:status
npm run server:remove
npm run server:dashboard
npm run server:check:production
npm run load:gateway
npm run funnel
npm run funnel:status
npm run funnel:disable
```

The `nexus:*` commands are the preferred operator interface. They coordinate
the visible desktop, hidden server, private AI runtime and Tailscale service.
`nexus:repair` is intentionally conservative: it restarts configured services
that fail local health checks, but never changes accounts, models, Funnel,
personal data or user preferences. The lower-level `server:*` commands remain
available for diagnosis and automation.

`npm run server:install` registers a boot trigger with the current owner's
S4U identity and limited privileges. Registration requires Windows administrative
permission; a failed registration preserves the previous tasks. It stores no
Windows password and never runs the Core as SYSTEM. Run the command from an
elevated terminal belonging to the same owner, not a different administrator.
For an explicitly interactive installation, use
`npm run server:install -- -StartupMode Logon`; this starts only after sign-in.

The single automatic task retries transient failures, rejects duplicate
instances, and has no execution time limit. It starts only
the headless Core, model runtime and protected gateways. The desktop interface
is never started by this workstation task; open it with
`npm start`, `npm run nexus:start`, or an approved action from NexusNXS Control.
Boot mode also registers `NexusNXS Desktop Bridge` at owner sign-in. It reuses
the lightweight authenticated tray process with no AI or gateway ownership.
This routes Control's application actions into the visible owner session;
Session 0 launches would otherwise appear successful while showing no window.
Without a live owner bridge, the boot Core exposes no desktop actions and
rejects direct launches instead of creating invisible windows.
The bootstrap locates the SSD by volume identity, waits up to 120 seconds for
the volume and script, and propagates the runner's exit code so Task Scheduler
can retry. A different drive mounted at the old letter is never executed.
It captures the Node executable at installation, rather than relying on the
noninteractive user's PATH. If the SSD remains unavailable, reconnect it and
start the task manually from Windows Task Scheduler.
The manager allows up to 360 seconds for a cold start because Windows may scan
the portable AI runtime after an update; readiness, rather than process age, is
the success condition. A successful task registration alone is not proof of
boot readiness: test owner secrets, private pairing and public readiness under
the task's noninteractive identity. Self-hosted search runs from its own task in
the owner's session, so it is not guaranteed before sign-in. S4U cannot access EFS files or network
credentials; encrypted owner data must remain readable without weakening its
protection. If these dependencies fail, provision an appropriate Windows
service or a password-logon task through Windows' secure UI; never send a
Windows password in chat or silently replace the owner profile.
`npm run server:start` starts only the hidden background task. The optional dashboard
opens visibly in PowerShell 7 and shows health latency, active gateway clients,
remote IP addresses, Tailscale devices, peer ping, processes, storage, and recent
events. Closing the dashboard does not stop the server.

## Network topology

1. Ollama listens on loopback and is never published.
2. The owner gateway listens on loopback for remote access, requires its
   protected device flow, and is never forwarded by the router. Direct private
   LAN listening is enabled only by the explicit home-only setup path.
3. Tailscale carries the owner's private NexusNXS per PC traffic.
4. Tailscale Serve publishes the loopback owner gateway on HTTPS 443.
5. Tailscale Funnel publishes a separate guest-only listener on HTTPS 8443.

The stable public client origin is `https://ai.nexusnxs.com`. Cloudflare
routes that hostname to the guest-only listener; the `*.ts.net:8443` Funnel
address remains a bounded fallback. Administrative and Console traffic never
uses the public domain and remains available only through Tailscale Serve.

The two entrances are separate. The private one always serves its owner: phone and watch through
Tailscale with their hardware keys, and the desktop app on this PC through `src/remote/private-door.js`,
a loopback address plus a key renewed at every start in `~/.nexusnxs/private-door.json`. The public one
(`ai.nexusnxs.com`) starts closed: every `/api/` route answers 403 `OWNER_ONLY` (401 for old sessions)
until the owner opens it from Control with a signed, confirmed request (`public-open`). Closing it
(`public-close`) drops visitor sessions, queued and running answers and open sockets at once. The choice
is `publicOpen` in the state file and survives restarts; the owner is always served first.

`npm run funnel` enables the public route only after the guest listener on
`127.0.0.1:32147` is healthy. The private gateway remains on
`127.0.0.1:32145`; Funnel cannot route to it. The public listener rejects
Console, system telemetry, actions, security administration and privileged
pairing before authentication is evaluated.

Never forward either local port on the router. The free `*.ts.net` hostname is
stable for this workstation, but Funnel has provider bandwidth limits and no
production SLA. Reassess the public edge before commercial distribution.

Before inviting public testers, `npm run server:check:production` must pass.
This gate rejects a vendored Ollama runtime with known High or Critical module
findings, then verifies publication boundaries, dependencies, the SBOM,
security regressions and bounded gateway load. The loopback exception used by
local development is not sufficient evidence for a public service.

### Speech recognition process

`src/voice/parakeet-transcriber.js` runs the recogniser in its own process: Electron uses
`utilityProcess`, so the RunAsNode fuse stays disabled. Every file is checked against
`config/parakeet-runtime.json` before it is loaded; if anything is missing or changed,
Whisper takes over. Prepare it with `npm run voice:provision:listening`.

## Resource policy

- The selected fast model warms after server readiness without delaying the
  gateway. Larger models remain request-driven when the hardware profile only
  permits one resident model, preventing paging and visual stalls.
- The fast model handles ordinary prompts; deep routing is request-driven.
- Request concurrency is bounded at the gateway.
- Short peaks enter a bounded in-memory queue; saturation and excessive waiting
  fail explicitly instead of overloading the model runtime.
- Model state uses a finite keep-alive and is released after inactivity.
- Logs are structured and stored on the SSD for diagnosis.

The private Console scope can read `/api/system/service` for aggregate uptime,
queue occupancy, connected streams, anonymous-session count, and latency
percentiles. It never exposes conversation text or private data.
It can also open or close the NexusNXS and Claude desktop applications through
an explicit allowlist. Server shutdown is a separate critical operation: it
requires the enrolled device proof, an expiring approval ticket and local
biometric confirmation. There is intentionally no remote start button after
shutdown, because the stopped listener cannot authenticate a new request.
Start it again with `npm run server:start`, the `NexusNXS Server` scheduled task,
or the next Windows sign-in.

Public clients may be built with up to three HTTPS fallback origins through
`NEXUS_SERVICE_FALLBACK_URLS`. Failover is used for health, model discovery,
and session bootstrap. An in-flight chat is deliberately not replayed on a
second origin, preventing duplicate generations and duplicate billing/work.

## Recovery

If mobile clients report offline:

1. Confirm the external SSD is mounted.
2. Run `npm run nexus:status`.
3. Run `npm run nexus:repair`; it repairs only headless services and never opens
   the desktop assistant. Use `server:*` only for deeper diagnosis.
4. Confirm Tailscale is connected for NexusNXS per PC.
5. Run `npm run funnel:status` and confirm both the public listener and Funnel.

Do not make Ollama or the gateway listen on a public interface to bypass a
failed tunnel.

## Verification drills

`npm run load:gateway` creates an isolated loopback gateway, opens twenty
anonymous sessions concurrently, verifies the configured execution ceiling,
the bounded queue and explicit HTTP 429 back-pressure, then writes the result to
`qa-artifacts/gateway-load-test.json`. It does not contact the production
service or retain prompts.

`npm run backup:drill` creates only synthetic temporary records, produces a
crash-consistent SQLite snapshot, protects it, restores it into a separate
temporary directory, verifies both databases, and performs an encrypted archive
round trip. Its privacy-safe receipt is written to
`qa-artifacts/backup-recovery-drill.json`; no real conversation or workstation
path is included.

The v2 drill uses the actual ConversationStore and PersonalMemoryStore schemas,
with synthetic turns, incomplete conversation state, artifact revisions,
memory provenance/expiry and a forgotten record. It snapshots while source
stores remain open in WAL mode, then opens the restored stores and compares
application records. Founder/Stable require this evidence; the old two-table
demonstration is no longer sufficient.

Restore stages and validates all selected files before publishing any. On an
I/O error it rolls published files back and preserves original SQLite sidecars.
If rollback itself fails, it raises an aggregate error and retains `.previous`
files for recovery. Stop the service and close stores before a real restore.
This is not a cross-file filesystem transaction across power loss: after abrupt
termination, keep remaining `.restore`/`.previous` files and recover against
the verified snapshot with the service stopped; never delete them blindly.

Workflow proposals are session-bound. After a runtime restart or ticket expiry,
request a fresh preview and approval; completed steps and receipts remain in
the checkpoint. An executing checkpoint with no active controller is flagged
as requiring outcome verification. It is not replayed or reported cancelled.
Prepare a separate activity only after checking the effect of the old one.

`ai:eval:continuous:plan` writes `planned`, not `pass`. `ai:eval:continuous`
executes schema and synthetic voice-runtime checks; `checks-passed`
means only those checks succeeded. The v2 report always marks the product gate
unmeasured and lists model quality, human voice, public readiness and physical
clients separately. Child stdout/stderr content is excluded. Use the actual
model/SLO and platform gates before promotion, not this command's exit code.

The resident availability sampler also records only genuine `online` to
`degraded` and `degraded` to `online` transitions in the private security
journal. It never stores endpoint URLs, prompts, responses, IP addresses, or
request bodies, so the operational console can surface incidents without
turning telemetry into another source of sensitive data.

`npm run qa:android:device:strict` requires a physically connected Android
device. It installs both Preview APKs, exercises five display/font profiles,
captures the UI hierarchy, reads `dumpsys gfxinfo`, and fails when a profile has
fewer than 20 rendered frames or more than 18% janky frames. A dedicated manual
self-hosted workflow preserves these artifacts without pretending that an
emulator proves real-device behavior.

## Scheduled availability observations

The public GitHub schedule records HTTP failures and timeouts in raw samples and
its report, with the actual current state in the run summary. Scheduled success
means collection succeeded; it does not mean the AI was online or its SLO passed.
This avoids repeated Actions failure emails for the same unavailable workstation.
Manual runs retain `--strict-current` and fail if any endpoint is unavailable.
Collection, persistence and artifact-upload errors still fail normally. Release,
readiness, security and commercial gates are unchanged. A single scheduled run
cannot establish a 30-day availability window. The browser shell can remain
available independently while the local inference service reports not ready.
## Controls outside software

The application can verify its own restore path, but it cannot create physical
redundancy. Before Stable, keep one encrypted backup on media physically
separate from the portable SSD, test an appropriately sized UPS for workstation
and router, and prove a second Internet path. Record dates and outcomes outside
the repository. `npm run release:stable:gate` accepts those confirmations only
as explicit release-environment inputs and still requires the automated checks.
# Desktop e collegamento locale

Il task Desktop Bridge parte al login senza finestra, tray o ascolto del
microfono. Mantiene soltanto il collegamento autenticato ai comandi della
sessione proprietario. Aprire esplicitamente l'app ripristina il tray e la
barra rapida (Ctrl+Maiusc+Spazio). Il Core al boot non apre finestre in sessione 0.

Il collegamento dell'app usa `--ui` e resta distinto dal servizio. Configurare
una volta `scripts/refresh-desktop-shortcut.ps1 -Destination <cartella esistente>`:
la destinazione resta in `.nexus-data/desktop-shortcut.json`, esclusa dal repository.
Dopo ogni installazione o aggiornamento locale eseguire `npm run shortcut:refresh`.
Il comando aggiorna soltanto `NexusNXS.lnk`, verifica destinazione e argomenti e
non avvia l'app. Non inserire il percorso personale nei sorgenti pubblici.
## Startup I/O and accessory ordering — 26 October 2026

The headless launcher admits the AI runtime with the full existing signature,
identity, version and vulnerability checks. A local operational Grype database
cache can be selected with `runtime/scanner-cache.json` under the private data
root: `{"schemaVersion":1,"cacheDirectory":"<existing-local-directory>"}`.
Explicit `GRYPE_DB_CACHE_DIR` takes precedence. Invalid or unavailable settings
fall back to the portable cache. Keep this machine-specific configuration out
of Git, provision the official database before selection, and retain the
portable cache for rollback. Neither scan verdicts nor admission checks are
cached or skipped; Grype database validation and updates remain enabled.

The model weights follow the same pattern. A copy of the portable `.ollama`
library on a fast local disk can be selected with `runtime/model-library.json`:
`{"schemaVersion":1,"libraryDirectory":"<directory-with-blobs-and-manifests>"}`.
The launcher sets `NEXUS_OLLAMA_MODELS` only when the directory, `blobs` and
`manifests` exist as real directories; an explicit `NEXUS_OLLAMA_MODELS` wins,
and an invalid file or missing disk falls back to the portable library with a
warning. Copy only `blobs`, `manifests` and `manifests-v2`, verify every blob
against its `sha256-<digest>` name before selecting the copy, and keep the
portable library for rollback. Models added later with `ollama pull` land in
the selected copy: `npm run models:mirror` (`-WhatIf` to preview) adds them to
the portable library, verifying each weight through a `.partial` file and never
deleting anything. NexusNXS Control shows, under Runtime AI → «Archivio
modelli», which disk chat and images use and whether the portable copy is
behind (checked at most every ten minutes; labels and counts only, no paths).

The same file may also name `imageModelDirectory`: a ComfyUI model root with
`diffusion_models`, `text_encoders` and `vae`. The image manager uses it only
when every active component from `config/local-image-runtime.json` is present
with its exact size; it then writes `runtime/comfyui-model-paths.yaml` with
`is_default: true`, so the fast copy is searched first and the portable models
remain the fallback. Copy only the active components and verify them against
the SHA-256 values in that configuration. Restart the image service
(`manage-local-image-service.ps1 -Action stop`, then the coordinated server
restart) to apply a change. Measured on 29 November 2026: qwen3:14b loaded in
105.6 s from the USB SSD and 13.6 s from NVMe.

Search and image managers start asynchronously after `/readyz` reports the AI
ready. Their wait is bounded to ten minutes and tied to the launcher's PID and
creation time, so an abandoned watcher cannot start services on a later boot.
An unavailable accessory cannot block chat startup; its existing startup log
records cancellation. Already running accessories remain running. This gives
model preload priority over new accessory initialization; measure an actual
restart and distinguish warm OS caches from cold-PC performance.
