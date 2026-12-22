# Privacy

## Stays on this machine

- Session statistics, Go limits and the model list are read from the OpenCode server you are already connected to.
- The report's **All** source reads Codex CLI's and Claude Code's session files on this computer and keeps only hours,
  model names and token counts. Prompts and replies are not kept, shown or sent.
- Display preferences, the encrypted Console key and the last figures read (days, model names, token counts and cost;
  no ids) live in the plugin stores on this computer. The unlocked key is held in memory only while the plugin runs.
- Nothing in this repository is an API key, a session id, a prompt or a personal path.

## Leaves the machine only if you connect Console

Connecting Console sends the usage-read key and the export request to `https://opencode.ai`. The key is encrypted with Windows DPAPI for the current user before it is stored. The plugin does not log it.

**Open usage in Console** opens the workspace usage page with `System:OpenExternal`. That is the same browser link the report already shows.

## Claude and ChatGPT plan limits

Read only when Claude Agent or ChatGPT is connected in OpenCode. The plugin starts the Claude Code or Codex CLI installed on
this computer and asks it for the limits; that program contacts Anthropic or OpenAI with its own sign-in. The plugin does not
open login files, see tokens or contact those services. To check that Codex and OpenCode use the same ChatGPT account it
compares their e-mail addresses in memory, where OpenCode gives one; nothing is stored or sent.

## Not collected by this plugin

No telemetry endpoint, no proxy, and no copy of your chats beyond what the local OpenCode server already stores.
