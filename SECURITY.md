# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.8.x | Yes |
| < 0.8 | No |

The plugin targets OpenCode Desktop with a plugin contract of 1.22 or newer. Security fixes are
released as patch versions. Host API changes that are not security issues are tracked as
compatibility work.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Use GitHub's private vulnerability reporting:

1. Go to the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Include:
   - affected version or commit;
   - OpenCode Desktop version and OS;
   - a description of the impact;
   - reproduction steps or a minimal proof of concept;
   - any suggested fix.

If private reporting is unavailable, open a minimal public issue asking for a private channel; do
not include exploit details, keys or personal data.

## What is in scope

- Reading or exposing Console credentials, login tokens or session content from disk or logs.
- Sending limit data to a host other than the connected local OpenCode server or the workspace usage
  URL returned by that server.
- Injection through server responses, workspace names, model names or `I18n` placeholders.
- Escalation from the plugin into host capabilities beyond its manifest.

## Out of scope

- OpenCode Desktop, its local server or `opencode.ai` — report those to the OpenCode project.
- A malicious local process that can already read your user profile or attach a debugger.
- False limit data supplied by a compromised local OpenCode server.
- Rate limits, quotas or billing decisions made by OpenCode.

## Handling

- Reports are acknowledged on a best-effort basis.
- A fix is prepared privately and released with a short advisory when appropriate.
- Credit is given unless you ask to remain anonymous.
- No bug bounty is offered.

## Secrets in the repository

The project does not accept real credentials in issues, pull requests, fixtures, documentation or
screenshots. CI runs `scripts/check.mjs`. If you accidentally commit a key, revoke it immediately;
removing the commit is not enough because the value may already be public.
