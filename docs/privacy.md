# Privacy

## Stays on this machine

- Session statistics, Go limits and the model list are read from the OpenCode server you are already connected to.
- For the last 50 sessions the plugin keeps each message's id, type, times and token count, never its text.
- The report's **All** source reads Codex CLI's and Claude Code's session files on this computer and keeps only hours,
  model names and token counts. Prompts and replies are not kept, shown or sent.
- Display preferences and the last figures read (days, model names, token counts and cost; no ids) live in the plugin
  stores on this computer. The Console export key lives in the system's credential store; the key read from it is held
  in memory only while the plugin runs.
- Nothing in this repository is an API key, a session id, a prompt or a personal path.

## Requests to `opencode.ai`

The plugin contacts only `https://opencode.ai` (hardcoded Go/Console endpoints) and opens the workspace usage page in
your browser with `System:OpenExternal`. No other host is contacted by the plugin itself.

### Go limits with an active OpenCode API key (automatic)

The server's `GET /api/experimental/usage/limits` returns `null` when the active OpenCode connection is an API key
(key credentials carry no workspace id). On each limits read that gets `null`, while the limits are shown or refreshed
(about every 30-120 seconds, or on Refresh), the plugin then:

- reads `GET /api/credential` on the local OpenCode server. That endpoint lists **every** stored credential, including
  other providers' keys; the plugin keeps only the active `opencode` API key in memory;
- reads `GET /api/provider` for the workspace's directory to get `x-opencode-org-id` from the provider config headers;
- requests `https://opencode.ai/zen/go/v1/usage` and
  `https://opencode.ai/console/api/policies/current-budgets` with that key in the `Authorization` header (plus
  `x-opencode-org-id` / `x-org-id` when the workspace id is known; without it, both are still requested without the org
  header and the workspace label/URL are omitted). A 403 from budgets means the key has no budgets.

This path is not opt-in. The key is held in memory for those requests only, sent only to `opencode.ai`, and never
saved in a store, cache, data file, error or log.

### Console usage export (only if you connect Console)

Connecting Console sends the usage-read key and the export request to `https://opencode.ai/console/api/v2/usage/export`.
The key is kept in the system's credential store (Windows Credential Manager, macOS Keychain or Linux Secret Service).
A key that a version before 0.8.0 encrypted with Windows DPAPI is moved there the first time it is used. The plugin
does not log it.

**Open usage in Console** opens the workspace usage page with `System:OpenExternal`. That is the same browser link the
report already shows.

## Go plan name (off by default)

The plan name (Go, Go Plus or Go Teams) is an option under **Display options** and is off by default. When it is on, the
plugin reads `GET /api/credential` on the OpenCode server, which lists every credential stored there (other providers'
keys included), keeps only the active OpenCode account connection (OAuth access token or API key), and asks
`https://opencode.ai/console/api/go/status` with it. For an API key without a metadata workspace id it may also read
`GET /api/provider` for the workspace id in the provider config headers. That token or key is held in memory for the
request only, never saved or logged, and sent only to `opencode.ai`. With the option off, nothing is read and the label
stays Go. If the request fails, the label stays Go.

## Claude and ChatGPT plan limits

Read only when Claude Agent or ChatGPT is connected in OpenCode. The plugin starts the Claude Code or Codex CLI installed on
this computer and asks it for the limits; that program contacts Anthropic or OpenAI with its own sign-in. The plugin does not
open login files, see tokens or contact those services. To check that Codex and OpenCode use the same ChatGPT account it
compares their e-mail addresses in memory, where OpenCode gives one; nothing is stored or sent.

## Not collected by this plugin

No telemetry endpoint, no proxy, and no copy of your chats beyond what the local OpenCode server already stores.
