# NexusNXS

NexusNXS is a privacy-first AI assistant for Windows and the web, with voice
interaction, approved computer actions, and a server that answers only to its owner. Clients use NexusNXS Core through HTTPS; local model tooling
is reserved for the maintainer/server profile. The architecture is built around
explicit consent, portable storage, and strict separation between public AI
access and private workstation operations.

> **Project status:** Founder Preview, not a commercially certified Stable release.

## Product surfaces

- **NexusNXS per PC** — the full Windows assistant, voice experience, personal
  memory, projects, conversation history, and an opt-in agent that uses an
  isolated browser, files, the screen, and open windows, asking first.
- **NexusNXS on the web** — the same assistant in any browser, phone included,
  installable as an app. Its conversations are isolated from the operator's
  memory, files, and tools.
- **NexusNXS Server** — runs the models on the owner's computer and answers the apps.

## Privacy and access

An AI belongs to whoever runs it: the owner decides when it is open to everyone and when it is not.
Public conversations never reach the owner's memory, files, or tools, and a generated answer is kept
for at most 24 hours so that an interrupted reply can resume. Actions on the computer always ask first.

Do not publish `.env` files, tokens, private documents, models, logs, databases, or signing keys: the
ignore rules already keep them out. To report a problem privately, see [`SECURITY.md`](SECURITY.md).

## Requirements

- Windows 11 x64
- Node.js 24 for reproducible source checks
- PowerShell 7 recommended
- A compatible local Ollama model library

Large models and bundled runtimes are deliberately not stored in Git. NexusNXS
discovers or provisions them on the workstation independently from source code.

The public desktop and web clients do not require a local model. They send
requests to the configured NexusNXS HTTPS service; the development and server
profiles retain the local model tooling used by the maintainer.

Android endpoints are deliberately absent from source. Copy
`config/android-endpoints.example.properties` to the ignored
`config/android-endpoints.local.properties`, or supply the equivalent
environment variables only in the local build environment. Never commit real
tailnet hostnames, LAN addresses, pairing links, or signing credentials.

## Development

Use the `main` branch for this application and `website` for the public site;
the [documentation index](docs/README.md) lists every guide. Neither source setup nor tests
require production credentials or a model download.

```sh
npm ci
npm run cloud:check
npm test
```

These commands verify source with fixtures; native device, voice and signed
release checks remain separate. Source collaboration does not enable cloud
inference.

The public desktop build is a thin HTTPS client. It never bundles or downloads
Ollama models; local provisioning remains a maintainer/server capability.

```powershell
npm run dev
npm run ai:provision
npm run ai:pull -- gemma4:26b-a4b-it-qat
```

Create the public Windows installer by providing the production service origin:

```powershell
$env:NEXUS_SERVICE_URL='https://ai.example.com'
npm run build:win
```

```powershell
npm ci
npm run dev
```

Useful commands:

```powershell
npm start                 # Start the desktop application
npm run server:foreground # Diagnostic foreground mode
npm run server:dashboard  # Open a minimized live technical monitor
npm run server:install    # Register the headless server at boot (administrator setup)
npm run server:start      # Start the headless AI server in the background
npm run server:stop       # Stop the background server
npm run server:restart    # Restart it and wait for the health check
npm run server:status     # Inspect the scheduled server task
npm run server:remove     # Remove automatic startup
npm run check             # Static, source, and renderer checks
npm run check:publication # Reject secrets and maintainer-specific infrastructure
npm test                  # Automated test suite
npm run verify:experience # AI, voice, Electron, and soak verification
npm run release:check     # Verify that the source tree is safe for GitHub
```

## Repository layout

- `src/` — desktop, AI runtime, voice, remote gateway, storage, and security
- `android/` — private companion client
- `scripts/` — build, verification, provisioning, and operations
- `tests/` — security, runtime, remote, storage, UI contract, and voice tests
- [`docs/`](docs/README.md) — architecture and operating documentation, with an index

## Validation and releases

Every product change must keep AI, voice, desktop, and remote behavior green.
The authoritative local gate is:

```powershell
npm run verify:experience
```

Use `npm run verify` for the complete baseline and `npm run verify:full` for
extended model evaluation, visual QA, tooling audit, and
SBOM generation.

## Contributing and security

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a change. Security
issues must follow [`SECURITY.md`](SECURITY.md) and must never be disclosed in a
public issue.

Participation follows the [`code of conduct`](CODE_OF_CONDUCT.md).

## License

NexusNXS is free and open-source software under the
[GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`). You may use,
study, modify and redistribute it. If you run a modified version as a network
service, you must offer its users the corresponding source code. See
[`NOTICE`](NOTICE) for the copyright notice and the rules on the NexusNXS name.

Third-party libraries, fonts, icons, bundled runtimes and AI models keep their
own licenses, listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
Model weights are never stored in this repository: whoever downloads them
accepts the publisher's license. Every model used by default allows commercial
use.
