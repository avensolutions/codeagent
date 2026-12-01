# codeagent

A small Windows/WSL-compatible Node.js coding REPL that calls the Claude API directly through the Anthropic TypeScript SDK (`@anthropic-ai/sdk`). It runs its own agent loop and does not use or download Claude Code. Node 22+ required. No Python.

## Billing preflight (mandatory)

1. In https://platform.claude.com/settings/billing, switch to the linked organization and check the **promotional** credit balance, not just the total balance. Disable auto-recharge before running. Existing purchased credits may still be consumed. The harness cannot guarantee promotional allocation or prevent all paid consumption.
2. Create a dedicated API key in that organization. Set a low workspace spending limit where available. Do not put the key in source files or system.md.
3. Begin with a small read-only request and inspect the actual Console cost and promotional balance before increasing the budget. Costs are estimated locally from the token usage each response reports and the prices in `pricing.mjs`; they are not billing caps. Each model call's output limit is set so its output cannot cost more than what is left of the prompt budget, but the input of a single call can still overshoot. With web tools on, one call can also read several pages (up to 20,000 tokens each) and run searches ($0.01 each) before the budget is checked again. Other processes can spend concurrently. If a request fails in a way that may have been billed without a usage report (server error, dropped stream, network failure), the session ends. Each invocation starts a new budget; it is not a monthly ledger.
4. Official coverage: https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers lists the Claude API as covered and Claude Code as not covered. Auto-recharge can trigger even with promotional credits remaining.

## Install (PowerShell)

Extract the archive and open PowerShell in the extracted `codeagent` directory.

```powershell
npm install
npm test
npm link
```

`npm link` creates a global command shim; keep this source folder. If not found, ensure the npm global prefix (`npm prefix -g`) is on PATH. Use `codeagent.cmd` if PowerShell script execution policy blocks the shim. WSL requires its own installation and Linux paths.

```powershell
cd C:\LocalGitRepos\my-project
# If not already set, read without echo (PowerShell 7):
$env:ANTHROPIC_API_KEY = Read-Host 'Anthropic API key' -MaskInput
$env:CODEAGENT_BUDGET_USD = '1.00'
$env:CODEAGENT_TURN_USD = '0.25'
$env:CODEAGENT_MAX_CALLS = '80'
$env:CODEAGENT_WEB_DOMAINS = 'databricks.com microsoft.com teradata.com github.com/databricks github.com/databrickslabs github.com/microsoft github.com/teradata'
# or for all sites
# $env:CODEAGENT_WEB_DOMAINS = '*'
$env:CODEAGENT_MODEL = 'claude-fable-5-2'
codeagent.cmd
```

- `CODEAGENT_BUDGET_USD` (required): estimated spend limit for one session.
- `CODEAGENT_TURN_USD` (default `0.50`): estimated spend limit for one prompt.
- `CODEAGENT_MAX_CALLS` (default `10`): most model calls one prompt can make. When a prompt reaches it, tool results so far are kept and you can send "continue".
- `CODEAGENT_MODEL` (default `claude-fable-5-2`): must be one of the models priced in `pricing.mjs`. Update that file when prices change or to add a model.
- `CODEAGENT_WEB_DOMAINS` (default: web off): domains the model may search and fetch, separated by commas or spaces, without a scheme, for example `docs.databricks.com, learn.microsoft.com, github.com/databricks`. Subdomains are included. Search accepts paths; fetch uses the hostnames only. `*` allows any domain.
- `CODEAGENT_MEMORY_DIR` (default `~/.codeagent/memory`): where memory is kept, in one folder per project.

The startup shows a masked key and asks you to confirm the billing preflight. The key is passed to the SDK client as its only credential, every other `ANTHROPIC_*` environment variable is removed at startup, and the API URL is fixed to https://api.anthropic.com. The server first checks the key on your first prompt. This is not an independent verification of server-side billing or API-key identity. Check Console after the initial test.

## REPL

```text
codeagent> /add C:\LocalGitRepos\reference-project
codeagent> Compare the current implementation with the reference project. Update only the current repo's README.
codeagent> /cost
codeagent> /roots
codeagent> /full on
codeagent (full access)> Run the tests and fix what fails.
codeagent (full access)> /full off
codeagent> /memory
codeagent> /info
codeagent> /reset
codeagent> /exit
```

Prompts (`codeagent> `, `... ` and the startup billing confirmation) are yellow and what you type or paste is blue, so your input stands apart from the model's replies; colors are left out when the output is not a terminal or `NO_COLOR` is set. Input can span several lines, so pasted Markdown arrives as it was copied. Line breaks inside pasted text are kept: the pasted lines are shown with a `... ` prompt and nothing is sent until you press Enter, so you can also type more before sending. No character has a special meaning in the input: backticks, code fences (```` ``` ```` and `~~~`), blockquotes (`>`), indentation, tabs and trailing spaces are sent as they are, and blank lines are dropped only before and after the input. To type a line break, end the line with `\` and press Enter; the backslash is removed. This applies only to a backslash typed as the last key before Enter: a pasted line that ends in `\`, such as a shell continuation or a Windows path, is kept as it is. Commands are recognized only as a single line, so input of several lines that starts with `/` goes to the model. Ctrl+C clears the input entered so far. Paste detection relies on the terminal sending a paste as one block of input and each key press separately, which Node's readline also relies on; Shift+Enter is not used, because most terminals send the same character for Shift+Enter as for Enter. Input can also be piped in, for example from a file: each line is one input, read in order as each prompt finishes, and the session ends when the input runs out. The first line answers the billing confirmation, so it must be `yes`. A prompt that spans several lines cannot be piped, because each line is sent on its own.

Reference directories must be explicitly added by the operator (not silently granted based on model output). Absolute or project-relative paths work. The conversation is kept in memory across prompts and is not written to disk; /reset starts a new conversation but does not reset accumulated spend. Ctrl+C with no input entered ends the session (after the current prompt, if one is running), as does closing the terminal; verify the process has stopped before restarting. The model has eight file tools, implemented locally in `cli.mjs`: Read, Glob, Grep (literal, case-insensitive search), Edit (unique exact replacement), Write (new files only, existing parent), MakeDir (existing parent), Rename (also moves; the destination must not exist) and Delete (a file or an empty directory). When PowerShell is installed it also has a PowerShell tool for running commands. It also has the memory tool and, when enabled, web search and web fetch (see below). MakeDir, Rename, Delete and every PowerShell command need your approval, unless full access is on (see the next section). Changes are restricted to the current project and reference directories are read-only, unless full access is on. Common credential paths, symlinks and write access to hard-linked files are blocked in either mode. Scan results and individual file sizes are capped. No subagents, MCP or plugins. The file tools are a guardrail, not an OS sandbox; concurrent filesystem changes and unusual Windows filesystem aliases are not comprehensively defended against, and a command you approve runs with your account's permissions. Review diffs with git. Do not approve sensitive reference directories; approved file content and command output may be sent to Anthropic.

Each prompt runs a loop: send the conversation, run any tool calls locally, send the results back, and repeat until the model finishes, the prompt budget runs out, or `CODEAGENT_MAX_CALLS` calls have been made. Responses are printed as they stream in. While the model is thinking or writing a tool call, a status line shows what it is doing and for how long, and after each call that leads to tool use, a line shows that call's estimated cost. Prompt caching is on, so the earlier part of the conversation is billed at the cache-read rate on later calls. The system prompt and tool definitions stay fixed for the session, because the API rejects the model's earlier reasoning if either changes mid-conversation. On models listed in `FALLBACK_MODELS` in `pricing.mjs`, the server-side refusal fallback is on: if the model declines a request, the API retries it on a fallback model, billed at that model's rates. A prompt that is still declined is removed from the conversation. The API can pause a long web tool run; codeagent resumes it by sending the conversation back unchanged, because the API rejects a new message after a paused run. If a prompt stops at its call or budget limit right after a pause, the next prompt resumes the run first: "continue" only resumes it, and any other message is sent once the run has finished.

Edit `system.md` in the installation directory, or set `CODEAGENT_SYSTEM_PROMPT` to another Markdown file. Configuration is via environment variables. No API key fallback is intended.

## Commands, approval and full access

At startup `codeagent` looks for PowerShell: `pwsh` (PowerShell 7+) first, then Windows PowerShell 5.1 on Windows. If one is found, the model gets a PowerShell tool, which is how it runs tests, builds and experiments. If none is found, there is no command tool and the model is told so; under WSL or Linux that means installing `pwsh`. The startup lines and `/info` show which one is used.

Each command runs in a new PowerShell process that starts in the project root, without your profile, without a console window and without input, so a command that asks a question fails instead of waiting. It runs as you, with your account's permissions. It inherits the environment of `codeagent`, from which every `ANTHROPIC_*` variable has been removed, so the API key is not passed on. A command may run for 120 seconds, or for as long as the model asks, up to 600 seconds; after that it is stopped together with the processes it started. Ctrl+C while a command runs stops that command, not the session. Standard output and errors are collected together, and the first 10,000 and last 20,000 characters go to the model, billed as input tokens like any other tool result. You see the command, its exit code, how long it took and how much output it produced, not the output itself. PowerShell reports exit code 1 for a program that failed with any other code, unless the command itself calls `exit`.

By default you approve each command before it runs. The whole command is shown, and control or invisible characters in it are shown by their code point, such as `<U+001B>`, so what you read is what runs. Answer `y` or `yes` to run it. Answer `/full on` to run it and turn on full access. Any other answer declines it, and text other than `n` or `no` is passed to the model as your reason, for example `use npm test instead`. MakeDir, Rename and Delete are approved the same way, with the full path shown; what the path policy refuses anyway is not asked about. With piped input there is no one to ask, so nothing that needs approval runs unless full access is on. The model's own text and the tool lines are also printed with control characters shown by their code point, so that output cannot hide or imitate an approval question.

`/full on` turns on full access, `/full off` turns it off and `/full` shows which is in effect. While it is on, the prompt reads `codeagent (full access)> `. It lasts until you turn it off or the session ends; `/reset` does not change it. With full access on:

- MakeDir, Rename, Delete and PowerShell commands run without asking.
- Every approved root is writable. Directories added with `/add` are no longer read-only: Edit, Write, MakeDir, Rename and Delete work in them as they do in the project. `/full on` lists the directories this covers.
- The file tools still refuse everything outside the approved roots, credential paths, symlinks, hard-linked files, and removing or renaming a root itself.
- A PowerShell command whose text points outside the approved roots is still shown for approval. That covers an absolute path elsewhere, `..`, `~`, `$HOME`, `$PROFILE`, the value of an environment variable such as `$env:USERPROFILE` (setting one, as in `$env:CI='1'`, is fine), the registry and other non-file drives, URLs, and any word that starts with `/` or `\`, which includes the switches of Windows programs such as `cmd /c`.

The last point is a check of the command's text, not a sandbox, because a PowerShell process cannot be confined to a directory. A command that runs a script or a program, such as your tests, `npm install` or `git push`, does whatever that program does, including outside the roots and over the network, and a path that a command builds in a variable is not seen. Turn full access on for projects whose code you trust. Web pages and file contents are untrusted input to the model, so consider leaving web access off while full access is on.

The model is told about the access mode: the system prompt describes approval and full access, and a `[codeagent]` note goes out with your next prompt when the added roots or the mode change.

## Project instructions (CODEAGENT.md)

If the project root has a `CODEAGENT.md`, its contents are added to the system prompt at startup, after `system.md`. Use it for standing instructions for that project, such as formatting conventions. Changes take effect in the next session, because the system prompt stays fixed for a session.

## Memory

The model has Anthropic's memory tool. It keeps files under `/memories`, which `codeagent` stores outside the project in `~/.codeagent/memory/<project folder name>-<id>/memories` (change the base with `CODEAGENT_MEMORY_DIR`). The system prompt asks the model to check memory at the start of each task and to record the plan, progress, decisions and verified facts with their sources, so work continues after `/reset` or in a new session. `/memory` shows the folder and its files. Memory files are plain text you can read, edit or delete; the model is told never to store secrets there.

## Web access

Off by default. Set `CODEAGENT_WEB_DOMAINS` to give the model Anthropic's server-side web search and web fetch tools, limited to those domains. Searches cost $0.01 each; fetched pages are billed as input tokens, capped at 20,000 tokens per page. Fetch can only open URLs that already appear in the conversation, such as search results or URLs in your prompt. Each search and fetch is printed as `[web_search] <query>` or `[web_fetch] <url>`. Web content is treated as untrusted data. When web is off, the system prompt tells the model to mark claims that need a live source as unverified.

## Long sessions

Server-side compaction is on: once a request's input passes 150,000 tokens, the API summarizes the earlier conversation and the session carries on with the summary, so a session can run past the context window. Detail is lost in the summary, which is what memory is for. The summary step is billed like any other call and included in the cost estimate.

## Versioning

The version in `package.json` follows semver and is shown at startup and by `/info`. Bump it with each change you commit: patch for fixes, minor for new features or behavior changes (major once the tool is past 1.0). There is no build step, so `/info` shows the git commit and commit date of the folder `codeagent` runs from instead of a build date, and says when that folder has uncommitted changes. It also shows the Node and SDK versions, the model with its prices, and the budgets.

## Validation

`npm test` runs the path policy, cost calculation, input and shell tests. The policy tests cover MakeDir, Rename and Delete, full access, and the text check for commands that point outside the roots. The shell tests run real PowerShell commands (quoting, text that is not ASCII, errors, timeouts, stopping a command with the processes it started) and are skipped when PowerShell is not installed; they pass with PowerShell 7.7 and with Windows PowerShell 5.1 on Windows 11, and have not been run under WSL or Linux. Approval and full access were checked for 0.6.0 by running `cli.mjs` against a local fake API, once through a simulated terminal (approving, declining with and without a reason, `/full on` and `/full off`, commands that point outside the roots, a timeout, Ctrl+C during a command and at an approval question) and once with piped input. They have not been run against the live API. The input tests type and paste into a simulated terminal, including Markdown with fences, inline code, blockquotes and trailing backslashes, with CR, CRLF and LF line breaks. The request loop has been checked against a local fake API (tool calls, refusals, fallbacks, API errors, budget limits, web search and fetch, paused server tool runs including a pause that lands on the call or budget limit, memory, compaction). The live API has confirmed billing against promotional credits and the budget limits; the memory, web and compaction features had not been run live when 0.3.0 was released.

SDK: https://www.npmjs.com/package/@anthropic-ai/sdk
