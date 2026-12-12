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

npm run server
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
the task's noninteractive identity. Docker Desktop requires an interactive
Windows session, so self-hosted search is not guaranteed before sign-in with
the current Docker Desktop deployment. S4U cannot access EFS files or network
credentials; encrypted owner data must remain readable without weakening its
protection. If these dependencies fail, provision an appropriate Windows
service or a password-logon task through Windows' secure UI; never send a
Windows password in chat or silently replace the owner profile.
`npm run server` starts only the hidden background task. The optional dashboard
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

### Native runtime candidate

`node scripts/inspect-native-runtime.js <absolute-executable-path>` reads every
flat-directory EXE/DLL without loading it. It records bounded x64 PE imports,
delay imports, sizes and SHA256 hashes, including backend DLLs not referenced
by the main executable. It rejects malformed tables, native symlinks, duplicate
names, local loader redirects and files changing during the read. Its output
is diagnostic evidence, not a trusted release policy or a complete SBOM.

`native-runtime-security.js` is now the manager's default verifier. A source-trusted
policy must bind the whole inventory, executable, reviewed model hash/size/alias,
usage, provenance identifiers and a dependency review expiring within 30 days.
The external import set must match the review, with hash/size checks for its
reviewed host files and any explicitly covered dynamic driver files. Review
evidence must cover embedded, dynamically loaded and host components; a zero-match
scanner report cannot substitute for that review. Changing the caller's policy
object after construction cannot alter the verifier's private copy. The trusted
release/model lists remain empty: no native distribution has been approved.

The real b11789 inventory contains 30 PE modules and 21 external import names.
The old two-header review did not cover all these components. Four host libraries
checked separately have valid signatures, but this does not establish complete
dependency coverage or prove the loader's dynamic resolution. LLVM OpenMP binary
metadata also illustrates why its API/product version is insufficient to infer
the compiler's release. The pinned source/build, embedded code, plugin behavior,
driver selection and actual loader resolution still require review before adding
an entry to the trusted policy. Rehashing files is not an OS sandbox or protection
against a privileged attacker changing them between verification and loading.

`ManagedLlamaRuntime` now owns the isolated candidate process. Startup and crash
recovery are single-flight; probes require its private token and selected model.
A failed stop retains ownership and prevents overlapping launches. Shutdown
invalidates pending admission and waits for confirmed process exit, with close
as a fallback when spawn fails. Application stdio is ignored; an IPC-disconnected
supervisor can emit exit without a later close. The
manager reuses the existing environment filter and process-tree termination.
An internal IPC supervisor also terminates the native child if the owner exits
abruptly. It refuses standalone startup without that channel and cannot accept
replacement commands through messages. A real parent SIGKILL/listener test
covers this boundary, separately from a normal application shutdown. Electron
uses [utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)
and a private owner MessagePort, while Node uses its IPC channel. The packaged
RunAsNode fuse remains disabled. Real Electron checks cover normal shutdown,
owner death and the actual Vulkan candidate; these are not installer tests.

After an authenticated owned listener has exited, startup allows a bounded
five-second wait for exclusive port release. A persistent foreign listener is
still rejected. Shutdown requests owner-channel closure, then forces only the
still-owned process tree/group if needed; failed termination never clears
ownership to permit a competing model launch.
Its default verifier rejects all currently unreviewed launches. A trusted verifier must bind
its explicit admission to canonical executable/model paths, alias and usage;
this interface is not a completed distribution verifier. Evaluation mode cannot
satisfy `assertRuntimeAdmission(..., { requireDistribution: true })`, and a
missing/disabled native manager is rejected by that public gate.

`providerConfig()` contains an ephemeral secret for trusted provider construction
only: never persist it or expose it in IPC, settings, telemetry or logs. Environment
variables do not provide arbitrary flags, remote URLs, inherited model credentials
or a native admission bypass. The fixed server arguments were checked against the
[pinned b11789 server contract](https://github.com/ggml-org/llama.cpp/blob/b531e4c7494e5a9349e40d2ea9efc3686f635cdf/tools/server/README.md).
This manager remains absent from production composition until the remaining
admission, capability and quality requirements below are met.

The validated optional `reasoningBudget` maps to the pinned server's thinking
budget; default `-1` preserves unrestricted behavior. With 768 total tokens and
an explicit 512-token thinking cap, the existing 100-case holdout completes at
88% raw/89% pipeline, about 6.7s median. It still fails mandatory/category gates.
The uncapped attempt is retained as incomplete, not silently replaced. None of
these measurements admits the runtime, proves voice quality or selects a model
for production; raw/pipeline and Quick/Deep remain separate comparisons. The
final smoke measured Node startup/recovery at 6.57s/6.65s and Electron at 21.83s/
25.60s, including the harness's full integrity verification. The Electron path
needs further profiling; do not present Node timings as packaged-app timings.

Follow-up profiling located most of the Electron startup cost in full model
hashing: 20.38s of a 23.40s isolated start, compared with 3.83s of 6.73s under
Node. The shared verifier now streams 4 MiB blocks, maintaining full SHA256 and
cancellation without accepting cached trust verdicts. A declared 1 MiB variant
and separate 1/4 MiB full-hash comparison preceded the choice. Final isolated
startup measured 5.16s under Node and 8.56s under Electron, including model
hashes at 2.35s and 5.61s; real chat/shutdown passed with no owned child left.
The multi-block/final-byte regression preserves integrity across buffer boundaries.
These are individual local measurements with uncontrolled cache/run variance,
not cold-boot SLAs, a new recovery benchmark or an installed-app update.

`src/ai/providers/llama-cpp-provider.js` implements the existing AIProvider
contract for isolated local comparisons. It is intentionally absent from the
production configuration allowlist and bootstrap registry. Importing it or
obtaining a successful `health()` checks connectivity and the selected model;
neither admits a binary for distribution. No cloud fallback is introduced.

The candidate requires an explicit numeric loopback endpoint and a private
bearer token, refuses HTTP redirects, bounds JSON/SSE consumption and keeps
reasoning separate from the final answer. Cancellation belongs to AIRuntime;
buffered events stop after abort and request timeouts cover response bodies.
Deep supports the existing hardware-profile request budgets up to ten minutes.
Only one loaded model is exposed: model download/creation, native tool calls,
vision, embeddings and granular reasoning effort are explicitly unsupported.
Do not silently discard an image or reinterpret a tool message as ordinary text.
Existing application-level research and action permissions are separate from
native tool calling; they must retain their existing authorization boundaries.

The native server must use its separated reasoning parser, authenticated
loopback binding and offline mode, with web UI, agent execution, MCP proxy and
slot exposure disabled. This is a test setup, not a deployment recipe. See the
[pinned server contract](https://github.com/ggml-org/llama.cpp/blob/b11707/tools/server/README.md).
Before any production registration, implement admission for the exact native
binary and its dependencies, executable ownership and recovery; preserve the
public distribution gate on every request path. A C++ archive with zero Grype
matches is not proof of dependency coverage. Official provenance and artifact
hashes prove origin and integrity, not absence of vulnerabilities.

Evaluation reuses the reviewed `config/evals/nexusnxs-core-v1.json` holdout,
`buildInferencePayload`, `scoreCase` and `buildModelReport`. Keep raw-model
results distinct from the application pipeline, deterministic tools or repair
passes. Preserve failed cases, mode, exact sampling parameters, model/runtime
hashes, resource/isolation checks and cancellation evidence. Do not train on
the holdout, lower its thresholds or promote a model from a selected subset.

`evaluateInferenceModel` in `scripts/run-ai-eval-lab.js` is the shared,
network-free evaluation core. A trusted harness injects its isolated inference
transport; the existing Ollama CLI retains its endpoint/RAM/CPU admission checks.
This low-level function does not provision or admit a server. `raw: true` skips
both deterministic tools and review, and reports `quick-raw`/`deep-raw`; default
pipeline reports distinguish deterministic cases, first-pass quality and reviews.
Do not expose the injected transport as a public endpoint or point it at the
active service. The scorer's expected answers are not inference payload fields.

Native templates that accept only one initial system message receive existing
system instructions joined in their original order at the beginning. User and
assistant turns remain separate and unchanged; text resembling system tags
inside user content never gains a system role. This covers the application's
late internal review instruction in both chat and streaming. It resolved a real
native HTTP500 during evaluation without changing the Ollama transport.
Explicit validated MinP and presence-penalty parameters allow reproducing a
publisher's sampling recipe; they do not change the live service's defaults.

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
percentiles. It never exposes conversation text or private knowledge.
It can also open or close the NexusNXS and ChatGPT desktop applications through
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
executes schema, knowledge and synthetic voice-runtime checks; `checks-passed`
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
