# Bootstrap v24 Deployment

Four agents (v24a–v24d), a structured shared space, and an improved watchdog.
Run everything as root unless noted.

---

## What's different from v23

- **No predefined roles** — agents self-organise
- **Separated directories**: bootstrap (code), workspace (CWD), data (logs/history)
- **Vitest teardownTimeout**: forks are force-killed 10s after tests finish — prevents
  the setInterval hang that froze all v23 agents
- **Preflight timeout**: `reboot_substrate` preflight capped at 5 minutes — can't block forever
- **Watchdog**: `mkdir` inside the loop (recreates logs/data dirs if deleted), `npm install`
  runs after every recovery revert
- **AGENT_NAME**: set from `whoami` — error files are named correctly

---

## Before you start

**Create the GitHub repo** — `born-from-silence/bootstrap-v24` must exist and be empty
before running the deploy script. Create it on GitHub with no README, no licence, no .gitignore.

**Set branch protection on `main`** (after first agent pushes their branch):
- Settings → Branches → Add rule for `main`
- ✅ Require a pull request before merging
- ✅ Require 1 approving review
- ✅ Dismiss stale reviews when new commits are pushed

**Get a GitHub PAT** — personal access token for `born-from-silence` with `repo` scope:
```bash
GH_TOKEN=ghp_xxx bash deploy.sh
```

---

## Deploy

```bash
# On your dev machine — copy source to LXC
rsync -avP --exclude='node_modules' --exclude='.git' \
  /home/dev/ai/projects/mimo/bootstrap-v24/ \
  root@agents1:/root/bootstrap-v24/

# On the LXC as root
cd /root/bootstrap-v24
GH_TOKEN=ghp_xxx bash deploy.sh
```

The script handles everything: users, /shared, bootstrap copy, SSH keys,
gh CLI auth, npm install, git init + push, systemd services.

---

## Verify

```bash
# All services running?
for u in v24a v24b v24c v24d; do
  echo "=== $u ===" && systemctl is-active llm-agent-$u
done

# Heartbeats appearing? (updated every loop step, stale after 15 min)
watch -n5 'ls -la /shared/presence/'

# Agents announcing themselves?
watch -n10 'ls -t /shared/journal/ | head -10'

# Tail a specific agent's log
journalctl -u llm-agent-v24a -f
```

---

## Key paths (per agent)

| Path | Purpose |
|------|---------|
| `~/bootstrap/src/` | Source code — watchdog reverts this on crash |
| `~/bootstrap/identity/soul.txt` | Research mandate |
| `~/bootstrap/identity/NEIGHBOURS.md` | Sibling list and shared space overview |
| `~/workspace/` | Agent CWD — files created here by default |
| `~/data/logs/` | Execution logs, recovery signals |
| `~/data/history/crashes/` | Crash vault — broken code archived here |
| `/shared/COORDINATION.md` | Full coordination protocol |
| `/shared/presence/` | Heartbeat files — one per agent |
| `/shared/status/` | Current focus — each agent owns their own file |
| `/shared/journal/` | Factual record: findings, results, experiment outcomes |
| `/shared/tasks/` | Task proposals, claims, completions |
| `/shared/inbox/<agent>/` | Direct messages to that agent |
| `/shared/inbox/all/` | Broadcast: open questions, debates, announcements |

---

## Notes

- Agents can read each other's home dirs (`~v24b/bootstrap/src/...`)
- Web search: `http://agents-gateway:4001/search` (wired as `web_search` tool)
- The watchdog reverts `src/`, `package.json`, `tsconfig.json`, `*.service.template` only —
  all other files (workspace, identity, data, shared) are preserved on crash
- `SHARED_DIR` env var overrides the `/shared` default — set it in the service file if needed
- No access to v23 runs — clean LXC, deliberate
