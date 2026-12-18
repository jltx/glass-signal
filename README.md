# glass-signal

A Claude Code mod that restyles the transcript: a dark glass theme over a drifting aurora, colored tool badges, colored callout lines, inline diffs, and a session timeline.

- **Theme:** frosted message cards, light grey body text with white headings.
- **Tool badges:** READ, SHELL, EDIT, AGENT, WEB and MCP tags on tool rows; failed calls turn red.
- **Callouts:** lines Claude starts with a bold label (Bottom line, Cause, Fix, Risk, Needs you, Verified, Not verified, Assumption, TODO) are drawn in that label's color. The mod asks Claude to use them.
- **Inline diffs:** shell commands that changed files, and folded tool groups, show their patches underneath. A "Changes this turn" row above the prompt lists every patch the last turn made.
- **Timeline:** `/timeline` opens a pane with the session's tool calls by kind, failures, and files touched.

Diffs appear only for calls made while the mod is loaded. Shell diffs appear only inside git repositories.

## Install

At the prompt of a terminal session:

```
/plugin install glass-signal --marketplace jltx/glass-signal
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```
claude plugin install glass-signal --marketplace jltx/glass-signal
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `jltx/glass-signal`, then Add plugin.
