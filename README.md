# NexusNXS

An open source AI assistant that answers, creates and gets things done. On Windows and in any browser, in your language.

[Website](https://nexusnxs.com) · [Web app](https://ai.nexusnxs.com) · [Download for Windows](https://github.com/lapob/nexus-ai/releases)

## What it does

- **Answers and reasons.** You choose how long it thinks, and you can follow its reasoning while it does.
- **Searches the web.** It looks things up when it needs to and always shows its sources.
- **Creates images** from a description, edits them in words and enlarges them.
- **Reads your files.** Documents, spreadsheets, photos and handwritten pages.
- **Writes real files.** Word, Excel and PDF, ready to use.
- **Talks with you.** Speak, listen, interrupt it at any time.
- **Writes code** and shows a live preview of what it builds.

On your PC it can also work on your files and apps. It always shows what it is about to do and asks first.

## Your language

The interface follows the language of your device and covers more than forty of them. The translations live in
[`web/i18n/lang`](web/i18n/lang): corrections from native speakers are very welcome.

## Build it

You need Node.js 24. No account, key or model download is required to build and test.

```sh
npm ci
npm run check
npm test
npm run build:web
```

The [documentation](docs/ARCHITECTURE.md) explains how the code is organized.

## Contribute

Ideas, fixes and translations are welcome: start from [CONTRIBUTING.md](CONTRIBUTING.md) and our
[code of conduct](CODE_OF_CONDUCT.md). To report a security problem privately, follow [SECURITY.md](SECURITY.md).

## License

NexusNXS is free software under the [GNU Affero General Public License v3.0](LICENSE). You may use, study, change and
share it. If you run a modified version as a network service, you must offer its source code to the people who use it.
The [NOTICE](NOTICE) explains the rules on the NexusNXS name. Libraries, fonts, icons and AI models keep their own
licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

NexusNXS is a preview. It can make mistakes: check important things.
