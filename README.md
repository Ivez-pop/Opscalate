# Opscalate

**Opscalate** is an Atlassian Forge app for Jira and Jira Service Management (JSM) that surfaces customer impact and SLA risk directly on escalated Jira issues, so engineers can set priority from evidence instead of guessing.

It includes:
- **Jira Issue Panel (`Opscalate`)**: Shows distinct customer count, linked JSM requests, affected organizations & tiers, nearest SLA breach time, and a deterministic priority suggestion with reasons.
- **Admin Settings (`Opscalate Settings`)**: Maps organizations to tiers (`Standard`, `Premium`, `Enterprise`) and configures priority rule thresholds in Forge KVS (`@forge/kvs`).
- **Rovo Agent (`Opscalate Escalation Analyst`)**: Answers questions in Rovo Chat using the same deterministic core logic (`get-escalation-context`, `suggest-priority`).
- **MCP Server (`Opscalate MCP Server`)**: Exposes `get-escalation-context` and `suggest-priority` as tools via `rovo:mcp`.

---

## Architecture

- `src/core/rules.js` — Deterministic `suggestPriority(signals, config)` rules engine (no Forge imports).
- `src/core/aggregate.js` — `aggregateRequests(requests, orgTierMap)` to deduplicate customers, compute `topTier`, and find `nearestBreachMinutes`.
- `src/core/rules.test.js` — Unit tests using `node:test`.
- `src/resolvers/index.js` — Forge resolvers (`getEscalationContext`, `getAdminConfig`, `saveAdminConfig`) using `api.asUser().requestJira()` and `@forge/kvs`.
- `src/frontend/index.jsx` — UI Kit issue panel (`@forge/react`).
- `src/frontend/admin.jsx` — UI Kit admin settings page (`jira:adminPage`).
- `src/rovo/actions.js` — Rovo action handlers (`getEscalationContextAction`, `suggestPriorityAction`).
- `scripts/seed.mjs` — Node script to seed demo organizations, customers, Jira bugs, and linked JSM requests.

---

## Priority Rules

The suggested priority is the highest priority requested by any firing rule:

| Rule | Condition | Minimum Priority | Reason Shown |
| --- | --- | --- | --- |
| Tier | Any affected organization is `Enterprise` | `High` | Enterprise customer affected |
| Spread | 5 or more distinct customers | `High` | 5 or more customers report this |
| Spread, wide | 10 or more distinct customers | `Highest` | 10 or more customers report this |
| SLA | Nearest ongoing SLA cycle breaches within 4 hours | `Highest` | SLA breaches within 4 hours |
| SLA, breached | An ongoing SLA cycle is already breached (completed cycles are ignored) | `Highest` | SLA already breached |
| SLA, paused | An SLA rule fires and the nearest breach is from a paused cycle | unchanged by this | SLA paused |
| Default | No rule fires | `Unchanged` | No escalation signal found |

---

## Prerequisites

- **Node.js** 22.x or 24.x
- **Forge CLI** (`npm install -g @forge/cli`)
- An Atlassian account and API token (https://go.atlassian.com/forge-cli-api-token)
- A Jira + Jira Service Management site (e.g., `ivez.atlassian.net`)

---

## Setup & Deployment

1. **Install dependencies:**
   ```powershell
   npm install
   ```

2. **Log in to Forge CLI:**
   ```powershell
   forge login
   ```

3. **Lint, deploy, and install/upgrade:**
   ```powershell
   forge lint -e development
   forge deploy --non-interactive -e development
   forge install --non-interactive --upgrade --site ivez.atlassian.net --product jira -e development
   ```

4. **Local development tunnel (optional):**
   ```powershell
   forge tunnel
   ```

---

## Local testing

The committed `app.id` is the production app. For local testing, each teammate registers their own app under their own name, then tells Git to ignore their local manifest:

```bash
forge register <your-app-name>
git update-index --skip-worktree manifest.yml
```

Your own app ID is then never committed. Installs of your development app show a `DEV` lozenge.

While the flag is set, Git also hides your other `manifest.yml` edits, and a pull that changes the file can fail. To commit or pull a real manifest change, run `git update-index --no-skip-worktree manifest.yml`, keep the committed `app.id` in what you commit, then set the flag again.

---

## Running Unit Tests

```powershell
node --test "src/core/*.test.js"
```

---

## Seeding Demo Data

Set your site credentials and project keys, then run `scripts/seed.mjs`:

```powershell
$env:JIRA_SITE="ivez.atlassian.net"
$env:JIRA_EMAIL="your-email@example.com"
$env:JIRA_API_TOKEN="your-api-token"
$env:JSM_PROJECT_KEY="SUP"
$env:JIRA_PROJECT_KEY="ENG"
node scripts/seed.mjs
```

---

## Testing Checklist

1. **Admin Page:** Go to **Jira admin settings → Marketplace apps → Opscalate Settings**, map organizations to tiers (`Standard`, `Premium`, `Enterprise`), and save thresholds.
2. **Issue Panel:** Open a Jira Bug linked to JSM requests and expand **Opscalate** to verify customer count, organizations/tiers, nearest SLA breach, suggested priority, and reasons.
3. **Rovo Agent:** Open **Rovo Chat**, select **Opscalate Escalation Analyst**, and ask `"How serious is <BUG-KEY>?"`.
4. **Logs:** Run `forge logs -e development --since 15m` to inspect backend resolver/action logs.
