# Privacy

## Stays on this machine

- Session statistics, Go limits and the model list are read from the OpenCode server you are already connected to.
- Display preferences and the encrypted Console key live in the plugin stores on this computer.
- Nothing in this repository is an API key, a session id, a prompt or a personal path.

## Leaves the machine only if you connect Console

Connecting Console sends the usage-read key and the export request to `https://opencode.ai`. The key is encrypted with Windows DPAPI for the current user before it is stored. The plugin does not log it.

**Open usage in Console** opens the workspace usage page with `System:OpenExternal`. That is the same browser link the report already shows.

## Not collected by this plugin

No telemetry endpoint, no proxy, and no copy of your chats beyond what the local OpenCode server already stores.
