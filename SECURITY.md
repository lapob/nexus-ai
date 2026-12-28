# Security Policy

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability. Use the repository's
private GitHub Security Advisory reporting flow and include:

- the affected version or commit;
- the smallest reproducible proof;
- the expected security boundary;
- the observed impact;
- any temporary mitigation already tested.

Do not include real device tokens, private URLs, personal conversation data,
signing material, model prompts containing private documents, or credentials.

## Supported code

Only the latest default branch and the most recent published release receive
security fixes during active development.

## Your own deployment

Keep the model runtime and the owner functions off the Internet, publish only through a hardened HTTPS
edge, and never commit tokens, databases, logs, private documents, models, or signing keys.
