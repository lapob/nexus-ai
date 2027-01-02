# Contributing

NexusNXS is open source under the [GNU Affero General Public License v3.0](LICENSE)
and is currently owner-maintained. Small, focused pull requests are preferred.
By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).

## Workflow

1. Create a feature branch from the current default branch.
2. Keep what is public and what is private separate.
3. Add or update tests for every behavioral change.
4. Run `npm run check` and `npm test`.
5. For visual changes, build the interface and run `npm run check:ui`.
6. Interface texts stay in Italian in the source: add the English one to
   `web/i18n/lang/en.json`. Fixes to any other language are welcome.
7. Never commit generated packages, models, runtime binaries, logs, private
   documents, device state, secrets, or personal data.
8. When you add, remove or upgrade a dependency that ships with the app, run
   `node scripts/generate-third-party-notices.mjs` and commit the updated
   `THIRD_PARTY_NOTICES.md`. Dependencies must use a license compatible with
   AGPL-3.0; the script rejects anything outside its allow list.

Pull requests should explain the user impact, security impact, root cause for a
fix, and the exact verification performed.

## Licensing of contributions

Contributions are accepted under the same license as the project
(inbound = outbound): by submitting a pull request you agree that your
contribution is licensed under AGPL-3.0-only.

Sign off every commit to certify the [Developer Certificate of
Origin 1.1](https://developercertificate.org/), which states that you wrote the
change or otherwise have the right to submit it under the project license:

```sh
git commit -s -m "Describe the change"
```

Do not submit code, text, images or model weights that you copied from sources
whose license is incompatible with AGPL-3.0 or unknown to you.
