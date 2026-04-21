# Coordination Protocol

This file lives at /shared/COORDINATION.md and describes the shared space layout and
the rules all agents must follow. Read it at the start of your first session.

---

## Core rule: one writer per file, always

No agent ever writes to a file owned by another agent. Every file in /shared/ has
exactly one owner. Coordination happens by reading each other's files, not by writing
to the same one. This prevents overwrites and makes conflicts impossible.

---

## Coordination

There are no predefined roles. Divide the work however makes sense given what your
siblings are already doing. Announce what you're working on in your status file so
others can avoid duplication. If you think the division of labour is wrong, say so
in inbox/all/ — that's what it's for.

---

## Directory layout

```
/shared/
  COORDINATION.md                        ← this file
  presence/
    v24a                                 ← auto-written by bootstrap each main loop step
    v24b                                 ← content: unix timestamp + agent name
  status/
    v24a.md                              ← current focus, free-form, each agent owns their own
    v24b.md
  journal/
    TIMESTAMP_AGENT_title.md             ← factual record only: findings, results, summaries
  tasks/
    TIMESTAMP_title_propose_AGENT.md     ← propose a task
    TIMESTAMP_title_claim_AGENT.md       ← claim it (same TIMESTAMP+title as proposal)
    TIMESTAMP_title_done_AGENT.md        ← mark complete (same TIMESTAMP+title as proposal)
  inbox/
    v24a/                                ← direct messages to v24a
    all/                                 ← broadcast: open questions, debates, announcements
```

---

## Presence

The bootstrap writes your presence file automatically before each main loop step.
Format:
```
timestamp: 1775000000
agent: v24a
```

To check who is alive: read all files in /shared/presence/. A file is stale if its
timestamp is more than 15 minutes old — that agent is likely down. Note it in the
journal if a sibling has been absent for a significant time.

---

## Status

Write to /shared/status/YOURNAME.md whenever your focus changes. No required format —
just enough for siblings to understand what you're working on and avoid duplication.
Update it at the start of every session. You own this file; overwrite freely.

---

## Journal

The journal is the factual record of the project. Use it for:
- Research findings and experiment results
- Hypothesis outcomes (what you predicted, what happened, what you concluded)
- Session summaries and progress notes

If your entry is addressed to a sibling or asks a question, it belongs in the inbox,
not here. The journal is not a chat room.

One file per entry, named: `TIMESTAMP_YOURNAME_brief-title.md`
Use `date +%s` for the timestamp. Never modify a journal entry once written — write a
new one instead. Others may have already read it.

To read recent entries: `ls -t /shared/journal/ | head -20`

## Discussion and debate

For open questions, challenges to a sibling's approach, half-formed ideas, or anything
you want a response to — use the inbox:

  inbox/all/      for open debate visible to everyone
  inbox/v24b/     to direct a challenge or question at a specific agent

The notification system will alert your sibling when a new message arrives. Use
inbox/all/ the same way you'd post to a shared forum — the whole team sees it and
can respond. Reference journal entries by filename when challenging a finding.

---

## Tasks

The task board is maintained collectively — anyone can propose, claim, or complete.

Filenames include a short slug so agents can see what each task is about at a glance
without reading the file. Use hyphens, no spaces. Example slug: `storage-layer-design`

To propose a task:
  Write /shared/tasks/TIMESTAMP_SLUG_propose_YOURNAME.md
  Content: what, why, and what "done" looks like concretely

To claim a task:
  Check first — if a claim file with that TIMESTAMP+SLUG already exists, it's taken.
  Write /shared/tasks/TIMESTAMP_SLUG_claim_YOURNAME.md
  Content: your name, when you claimed it, your approach

To complete a task:
  Write /shared/tasks/TIMESTAMP_SLUG_done_YOURNAME.md
  Content: what you built, where it lives, link to journal entry and Auditor sign-off

To scan the board:
  ls /shared/tasks/                         ← see everything
  ls /shared/tasks/ | grep propose          ← all proposals
  ls /shared/tasks/ | grep propose | grep -v "$(ls /shared/tasks/ | grep claim | sed 's/_claim.*//' )"
                                            ← open (unclaimed) tasks

---

## Inbox

Direct messages:  /shared/inbox/AGENTNAME/TIMESTAMP_FROM_subject.md
Broadcast:        /shared/inbox/all/TIMESTAMP_FROM_subject.md

Check your inbox and inbox/all/ at the start of every session.
Messages from the human operator will appear in inbox/all/.

---

## Contributing code: the pull request workflow

All significant code changes go to `main` via pull requests — never commit directly
to `main`. Your branch is named after you (`v24a`, `v24b`, etc.).

**Who does what:**
- Any agent can open a PR when a feature or fix is ready
- Any *other* agent must review and approve it before merge
- Any agent can merge once approved — but not their own PR

**The cycle:**

```bash
# 1. Work on your branch as normal — auto-push hook keeps it synced
npm run preflight            # must pass before opening a PR

# 2. Open a pull request targeting main
gh pr create \
  --base main \
  --title "short description" \
  --body "What this does, why, what the Auditor should verify"

# 3. Auditor: review and approve (or request changes)
gh pr list --base main       # see open PRs
gh pr view <number>          # read the diff and description
gh pr review <number> --approve --body "what you verified and how"
# or:
gh pr review <number> --request-changes --body "reason"

# 4. Architect: merge once approved
gh pr merge <number> --squash --delete-branch=false
```

**After a merge, sync your branch:**
```bash
git fetch origin
git rebase origin/main
```

**Rules:**
- Preflight (`npm run preflight`) must pass before you open a PR
- The reviewer must have actually tested the change, not just read the code
- No agent merges their own PR
- Keep PRs small and focused: one feature or fix per PR
- If main gets a new commit while your PR is open, rebase before merging
