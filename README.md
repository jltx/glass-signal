# glass-signal

A Claude Code mod that restyles the transcript: a dark glass theme over a still aurora, colored tool badges, colored callout lines, inline diffs, and a session overview pane.

- **Theme:** frosted message cards, light grey body text with white headings.
- **Tool badges:** READ, SHELL, EDIT, AGENT, WEB and MCP tags on tool rows; failed calls turn red.
- **Callouts:** lines Claude starts with a bold label (Bottom line, Cause, Fix, Risk, Needs you, Verified, Not verified, Assumption, TODO) are drawn in that label's color. The mod asks Claude to use them.
- **Inline diffs:** shell commands that changed files, and folded tool groups, show their patches underneath. A "Changes this turn" row above the prompt counts the files the last turn changed; press Show to see the patches.
- **Session overview:** `/overview` opens a pane with the Needs you, TODO, Risk and Not verified callouts from Claude's final replies, each kept until you press Dismiss or send your next prompt, and the files changed this session, each opening to its patches. The callouts come back when a session is resumed; the file list starts over. Notebook edits are not listed.

Diffs appear only for calls made while the mod is loaded. Shell diffs appear only inside git repositories.

## Screenshots

Mockups of the desktop app with the mod on, using an imaginary project.

**Callouts and tool badges:** a Bottom line at the top, white headings over grey body text, and each callout in its label's color.

![A reply with a Bottom line, a heading, and Cause, Fix, Risk and Needs you callouts under badged tool rows](docs/transcript.png)

**Inline diffs:** patches under a folded tool group and a shell row, and the "Changes this turn" row above the prompt, here with its patches shown.

![Diff cards under a folded tool group and a shell command, with a Changes this turn summary above the prompt](docs/diffs.png)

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
