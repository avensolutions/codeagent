# codeagent

A small Windows/WSL-compatible Node.js coding REPL that calls the Claude API directly through the Anthropic TypeScript SDK (`@anthropic-ai/sdk`). It runs its own agent loop and does not use or download Claude Code. Node 22+ required. No Python.

## Billing preflight (mandatory)

1. In https://platform.claude.com/settings/billing, switch to the linked organization and check the **promotional** credit balance, not just the total balance. Disable auto-recharge before running. Existing purchased credits may still be consumed. The harness cannot guarantee promotional allocation or prevent all paid consumption.
2. Create a dedicated API key in that organization. Set a low workspace spending limit where available. Do not put the key in source files or system.md.
3. Begin with a small read-only request and inspect the actual Console cost and promotional balance before increasing the budget. Costs are estimated locally from the token usage each response reports and the prices in `pricing.mjs`; they are not billing caps. Each model call's output limit is set so its output cannot cost more than what is left of the prompt budget, but the input of a single call can still overshoot. With web tools on, one call can also read several pages (up to 20,000 tokens each) and run searches ($0.01 each) before the budget is checked again. Other processes can spend concurrently. If a request fails in a way that may have been billed without a usage report (server error, timeout, dropped stream, network failure), the estimate cannot include it: codeagent says so after the prompt, keeps the session and the conversation, and `/cost` counts such requests. Check the Console before you send "continue" to retry. Each invocation starts a new budget; it is not a monthly ledger.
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

### Environment variables

- `ANTHROPIC_API_KEY` (required): a Console API key (`sk-ant-...`). There is no login fallback.
- `CODEAGENT_BUDGET_USD` (required): estimated spend limit for one session.
- `CODEAGENT_TURN_USD` (default `0.50`): estimated spend limit for one prompt.
- `CODEAGENT_MAX_CALLS` (default `10`): most model calls one prompt can make. When a prompt reaches it, tool results so far are kept and you can send "continue". In yolo mode it applies only when you set it; the default of 10 does not.
- For these three limits, `*` or `0` means no limit. That is a deliberate choice to run without the limit, and codeagent does not ask about it again: with both spend limits off, nothing in codeagent stops the spend, and only the workspace spending limit in the Console (see the billing preflight) caps it. Each model call's output limit is then 32,000 tokens. The startup lines and `/info` show `no spend limit` or `any number of model calls`.
- `CODEAGENT_MODEL` (default `claude-fable-5-2`): must be one of the models priced in `pricing.mjs`. Update that file when prices change or to add a model.
- `CODEAGENT_WEB_DOMAINS` (default: web off): domains the model may search and fetch, separated by commas or spaces, without a scheme, for example `docs.databricks.com, learn.microsoft.com, github.com/databricks`. Subdomains are included. Search accepts paths; fetch uses the hostnames only. `*` allows any domain.
- `CODEAGENT_MEMORY_DIR` (default `~/.codeagent/memory`): where memory is kept, in one folder per project.
- `CODEAGENT_SYSTEM_PROMPT` (default `system.md` in the installation directory): another Markdown file to use as the base of the system prompt.
- `NO_COLOR`: set to any value to leave out colors.

### Command line options

`codeagent` takes one option, and any other argument is an error:

- `--yolo`: start with yolo mode on (see "Yolo mode"). It stays on until you turn it off with `/yolo off`, `/full on` or `/full off`, or the session ends. The billing confirmation is still asked.

```powershell
codeagent.cmd --yolo
```

### Startup

The startup shows a masked key and asks you to confirm the billing preflight. The key is passed to the SDK client as its only credential, every other `ANTHROPIC_*` environment variable is removed at startup, and the API URL is fixed to https://api.anthropic.com. The server first checks the key on your first prompt. This is not an independent verification of server-side billing or API-key identity. Check Console after the initial test.

## REPL

Commands are typed at the prompt, each on a line of its own. `/help` lists them in the session.

| Command | What it does |
| --- | --- |
| `/help` | List the commands and what Ctrl+C and the answers to questions do. Also works at an approval or delete question, which is then asked again. |
| `/add <directory>` | Add a directory that the model may read, and also change with full access. |
| `/roots` | Show the project root and the added directories. |
| `/full on`, `/full off` | Turn full access on, or go back to asking (see "Commands, approval and full access"). `/full` alone shows the access mode. |
| `/yolo on`, `/yolo off` | Turn yolo mode on, or go back to asking (see "Yolo mode"). `/yolo` alone shows the access mode. |
| `/cost` | Show the estimated spend and the limit of this session, and how many failed requests may have been billed without a usage report. |
| `/memory` | Show the memory folder and its files. |
| `/info` | Show the version, model, limits, access mode and other settings. |
| `/reset` | Start a new conversation. Spend, added directories, access mode and memory are kept. |
| `/exit` | End the session. |

An example session:

```text
codeagent> /add C:\LocalGitRepos\reference-project
codeagent> Compare the current implementation with the reference project. Update only the current repo's README.
codeagent> /cost
codeagent> /roots
codeagent> /full on
codeagent (full access)> Run the tests and fix what fails.
codeagent (full access)> /full off
codeagent> /yolo on
codeagent (yolo)> Upgrade the dependencies of every project under C:\LocalGitRepos\mine and get their tests to pass.
codeagent (yolo)> /yolo off
codeagent> /memory
codeagent> /info
codeagent> /reset
codeagent> /exit
```

Prompts (`codeagent> `, `... ` and the startup billing confirmation) are yellow and what you type or paste is blue, so your input stands apart from the model's replies; colors are left out when the output is not a terminal or `NO_COLOR` is set. Input can span several lines, so pasted Markdown arrives as it was copied. Line breaks inside pasted text are kept: the pasted lines are shown with a `... ` prompt and nothing is sent until you press Enter, so you can also type more before sending. No character has a special meaning in the input: backticks, code fences (```` ``` ```` and `~~~`), blockquotes (`>`), indentation, tabs and trailing spaces are sent as they are, and blank lines are dropped only before and after the input. To type a line break, end the line with `\` and press Enter; the backslash is removed. This applies only to a backslash typed as the last key before Enter: a pasted line that ends in `\`, such as a shell continuation or a Windows path, is kept as it is. Commands are recognized only as a single line, so input of several lines that starts with `/` goes to the model. Ctrl+C clears the input entered so far. Paste detection relies on the terminal sending a paste as one block of input and each key press separately, which Node's readline also relies on; Shift+Enter is not used, because most terminals send the same character for Shift+Enter as for Enter. Input can also be piped in, for example from a file: each line is one input, read in order as each prompt finishes, and the session ends when the input runs out. The first line answers the billing confirmation, so it must be `yes`. A prompt that spans several lines cannot be piped, because each line is sent on its own.

Reference directories must be explicitly added by the operator (not silently granted based on model output). Absolute or project-relative paths work. The conversation is kept in memory across prompts and is not written to disk; /reset starts a new conversation but does not reset accumulated spend. Ctrl+C with no input entered ends the session (after the current prompt, if one is running; in yolo mode it stops the prompt instead), as does closing the terminal; verify the process has stopped before restarting. The model has eight file tools, implemented locally in `cli.mjs`: Read, Glob, Grep (literal, case-insensitive search), Edit (unique exact replacement), Write (new files only, existing parent), MakeDir (existing parent), Rename (also moves; the destination must not exist) and Delete (a file or an empty directory). When PowerShell is installed it also has a PowerShell tool for running commands. It also has the memory tool and, when enabled, web search and web fetch (see below). MakeDir, Rename, Delete and every PowerShell command need your approval, unless full access or yolo mode is on (see the next sections). Changes are restricted to the current project and reference directories are read-only, unless one of these is on. Common credential paths are blocked in every mode. Symlinks and write access to hard-linked files are blocked except in yolo mode. Scan results and individual file sizes are capped, and a Glob or Grep that spends more than 30 seconds listing files stops with an error. No subagents, MCP or plugins. The file tools are a guardrail, not an OS sandbox; concurrent filesystem changes and unusual Windows filesystem aliases are not comprehensively defended against, and a command you approve runs with your account's permissions. Review diffs with git. Do not approve sensitive reference directories; approved file content and command output may be sent to Anthropic.

Each prompt runs a loop: send the conversation, run any tool calls locally, send the results back, and repeat until the model finishes, the prompt budget runs out, or `CODEAGENT_MAX_CALLS` calls have been made. Responses are printed as they stream in. While the model is thinking or writing a tool call, a status line shows what it is doing and for how long, and after each call that leads to tool use, a line shows that call's estimated cost. Prompt caching is on, so the earlier part of the conversation is billed at the cache-read rate on later calls. The system prompt and tool definitions stay fixed for the session, because the API rejects the model's earlier reasoning if either changes mid-conversation. On models listed in `FALLBACK_MODELS` in `pricing.mjs`, the server-side refusal fallback is on: if the model declines a request, the API retries it on a fallback model, billed at that model's rates. A prompt that is still declined is removed from the conversation. The API can pause a long web tool run; codeagent resumes it by sending the conversation back unchanged, because the API rejects a new message after a paused run. If a prompt stops at its call or budget limit right after a pause, the next prompt resumes the run first: "continue" only resumes it, and any other message is sent once the run has finished.

A prompt that stops early, because a call failed, it reached `CODEAGENT_MAX_CALLS` or the prompt budget, or you pressed Ctrl+C in yolo mode, returns you to the `codeagent>` prompt with the conversation kept: every earlier prompt and response, and the tool calls the stopped prompt made, with their results. Your next input is added to the conversation, so "continue" carries on. Only `/reset` and the end of the session clear it. A failed call stops the prompt but not the session. A request the API rejects (4xx) has generated nothing; if it was the first call of the prompt, the prompt is removed and the conversation is as it was before it. Any other failure (5xx, timeout, dropped stream, network failure such as an unreachable endpoint) comes after the SDK has retried it twice where it can. The prompt is kept even when it got no response, so "continue" retries it; if you send a different prompt instead, the model gets both together. Text that the failed call streamed before the error is not kept, because the response did not complete, so the retry runs that step again. Memory files are not affected, and spend keeps adding up across prompts.

Edit `system.md` in the installation directory, or set `CODEAGENT_SYSTEM_PROMPT` to another Markdown file. Configuration is via environment variables and the `--yolo` option. No API key fallback is intended.

## Commands, approval and full access

At startup `codeagent` looks for PowerShell: `pwsh` (PowerShell 7+) first, then Windows PowerShell 5.1 on Windows. If one is found, the model gets a PowerShell tool, which is how it runs tests, builds and experiments. If none is found, there is no command tool and the model is told so; under WSL or Linux that means installing `pwsh`. The startup lines and `/info` show which one is used.

Each command runs in a new PowerShell process that starts in the project root, without your profile, without a console window and without input, so a command that asks a question fails instead of waiting. It runs as you, with your account's permissions. It inherits the environment of `codeagent`, from which every `ANTHROPIC_*` variable has been removed, so the API key is not passed on. A command may run for 120 seconds, or for as long as the model asks, up to 600 seconds; after that it is stopped together with the processes it started. Ctrl+C while a command runs stops that command, not the session. Standard output and errors are collected together, and the first 10,000 and last 20,000 characters go to the model, billed as input tokens like any other tool result. You see the command, its exit code, how long it took and how much output it produced, not the output itself. PowerShell reports exit code 1 for a program that failed with any other code, unless the command itself calls `exit`.

By default you approve each command before it runs. The whole command is shown, and control or invisible characters in it are shown by their code point, such as `<U+001B>`, so what you read is what runs. Answer `y` or `yes` to run it. Answer `/full on` or `/yolo on` to run it and turn on full access or yolo mode. Any other answer declines it, and text other than `n` or `no` is passed to the model as your reason, for example `use npm test instead`. MakeDir, Rename and Delete are approved the same way, with the full path shown; what the path policy refuses anyway is not asked about. With piped input there is no one to ask, so nothing that needs approval runs unless full access or yolo mode is on. The model's own text and the tool lines are also printed with control characters shown by their code point, so that output cannot hide or imitate an approval question.

`/full on` turns on full access, `/full off` turns it off and `/full` shows which is in effect. While it is on, the prompt reads `codeagent (full access)> `. It lasts until you turn it off or the session ends; `/reset` does not change it. With full access on:

- MakeDir, Rename, Delete and PowerShell commands run without asking.
- Every approved root is writable. Directories added with `/add` are no longer read-only: Edit, Write, MakeDir, Rename and Delete work in them as they do in the project. `/full on` lists the directories this covers.
- The file tools still refuse everything outside the approved roots, credential paths, symlinks, hard-linked files, and removing or renaming a root itself.
- A PowerShell command whose text points outside the approved roots is still shown for approval. That covers an absolute path elsewhere, `..`, `~`, `$HOME`, `$PROFILE`, the value of an environment variable such as `$env:USERPROFILE` (setting one, as in `$env:CI='1'`, is fine), the registry and other non-file drives, URLs, and any word that starts with `/` or `\`, which includes the switches of Windows programs such as `cmd /c`.

The last point is a check of the command's text, not a sandbox, because a PowerShell process cannot be confined to a directory. A command that runs a script or a program, such as your tests, `npm install` or `git push`, does whatever that program does, including outside the roots and over the network, and a path that a command builds in a variable is not seen. Turn full access on for projects whose code you trust. Web pages and file contents are untrusted input to the model, so consider leaving web access off while full access is on.

The model is told about the access mode: the system prompt describes approval, full access and yolo mode, and a `[codeagent]` note goes out with your next prompt when the added roots or the mode change, or with the next tool results when you change the mode at an approval question.

## Yolo mode

Yolo mode is for long unattended runs. Only you can turn it on: with `/yolo on` at the prompt or at an approval question, or by starting with `codeagent --yolo`. There is no environment variable for it, and without `--yolo` it is off in every new session. `/yolo off` goes back to asking, `/full on` goes to full access and `/yolo` shows which mode is in effect. While it is on, the prompt reads `codeagent (yolo)> `. `/reset` does not change it. With yolo mode on:

- The model runs any PowerShell command without asking, including ones that point outside the approved roots. Commands still start in the project root; the model uses `Set-Location` to run one from another directory.
- The file tools read, create, change, rename and move files in any directory on the system, with your account's permissions. Symlinks and hard links are followed, and `.git`, `.claude` and `node_modules` are open to direct use (searches still skip them). Files that hold credentials (`.env`, `.ssh`, `.aws`, `.npmrc`, `credentials`, key and certificate files) stay blocked for the file tools, also behind a link.
- The model is told to work on its own: not to ask questions or report partial progress, to note its assumptions and progress in memory, and to finish with one message that says what was done, assumed and left over.
- `CODEAGENT_MAX_CALLS` applies only when you set it, so a prompt with it unset can make any number of model calls. The spending limits apply unless you set them to `*` or `0`: a prompt stops at `CODEAGENT_TURN_USD` (default `0.50`) and the session at `CODEAGENT_BUDGET_USD`, so raise the first one, or set it to `*`, for a long run. Set `CODEAGENT_MAX_CALLS` as well to stop a run after that many calls. These are read when codeagent starts, and turning on yolo mode lists which of them apply.
- Ctrl+C stops the prompt after the current step and keeps what was done, so you can send "continue" or something else. While a command runs, the first Ctrl+C stops the command only.

Deletes still need your approval, and they do not hold up the run. A Delete call in yolo mode deletes nothing; it recommends the path to you, and the model is told to do that only when the delete is required or reasonable. A PowerShell command that looks like a delete is refused. When the response has ended, you see the recommended deletes as commands you can paste into another PowerShell terminal, followed by a question:

````text
Recommended deletes. To make them yourself, copy this into another PowerShell terminal:

```powershell
Remove-Item -LiteralPath 'C:\temp\scratch' -Recurse -Force
Remove-Item -LiteralPath 'C:\LocalGitRepos\mine\old.txt' -Force
```

Would you like me to delete these files and directories? y = yes, n = no, or type your next prompt:
````

`y` or `yes` deletes exactly the paths listed, without another model call; a directory goes with everything in it, which is what `-Recurse` shows. Anything else deletes nothing. `n` or Enter returns to the prompt, and other text, including a `/` command, is taken as your next input. The model is told the outcome with your next prompt. A project root, an added root, your home directory, a drive, and any directory that holds one of these cannot be recommended. With piped input the list is printed and nothing is deleted. For a delete that the Delete tool cannot make, such as a git branch or a cloud resource, the model is told to end its message with the commands for you to run. Its own memory folder is not covered: it deletes its memory files without asking in every mode.

Refusing commands that delete is a check of the command's text, not a sandbox. It knows `Remove-Item` and its aliases, `del`, `rm` and similar programs, `git clean` and git's other deletes, delete calls in .NET, node and Python one-liners, delete subcommands of common command line tools such as `gh`, `az`, `aws` and `docker`, and SQL `DELETE FROM` and `DROP`. A script or program that the command runs, such as your build or tests, can still delete files, and overwriting a file is a change, not a delete. A command that only mentions a delete can be refused as well; the model is told how to rephrase it. Commit or back up what you cannot lose before a run, and consider leaving web access off, because web pages and file contents are untrusted input to a model that now runs commands without you.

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

`npm test` runs the path policy, cost calculation, input and shell tests. The policy tests cover MakeDir, Rename and Delete, full access, yolo mode, and the text checks for commands that point outside the roots and for commands that delete. The shell tests run real PowerShell commands (quoting, the delete commands shown in yolo mode, text that is not ASCII, errors, timeouts, stopping a command with the processes it started) and are skipped when PowerShell is not installed; they pass with PowerShell 7.7 and with Windows PowerShell 5.1 on Windows 11, and have not been run under WSL or Linux. Approval and full access were checked for 0.6.0 by running `cli.mjs` against a local fake API, once through a simulated terminal (approving, declining with and without a reason, `/full on` and `/full off`, commands that point outside the roots, a timeout, Ctrl+C during a command and at an approval question) and once with piped input. Yolo mode was checked for 0.7.0 in the same way: work outside the project, a refused delete command, more calls than `CODEAGENT_MAX_CALLS`, each answer to the delete question, switching between modes, `/yolo on` at an approval question, Ctrl+C during a model call, and piped input. `--yolo` and `/help` were checked for 0.8.0 in the same way. Keeping the session after a failed request was checked for 0.9.0 against a fake API: a timeout (with the SDK retries), a 500 on the first call of a prompt and after a tool call, each followed by "continue", a 400, and `/cost`. For 0.11.0, `*` and `0` for each limit were checked by running `cli.mjs` with piped input and no prompt, in ask mode and with `--yolo`: the startup lines, the yolo mode note, `/info`, `/cost` and invalid values; a prompt with the limits off was not run against the fake API. None of this has been run against the live API, so how well the model follows the yolo mode instructions is untested. The input tests type and paste into a simulated terminal, including Markdown with fences, inline code, blockquotes and trailing backslashes, with CR, CRLF and LF line breaks. The request loop has been checked against a local fake API (tool calls, refusals, fallbacks, API errors, budget limits, web search and fetch, paused server tool runs including a pause that lands on the call or budget limit, memory, compaction). The live API has confirmed billing against promotional credits and the budget limits; the memory, web and compaction features had not been run live when 0.3.0 was released.

SDK: https://www.npmjs.com/package/@anthropic-ai/sdk
