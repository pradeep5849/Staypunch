# Codex / Antigravity handover
GitHub is the shared source of truth; chat history is not required. Read root AGENTS.md and current-task.md first.

## Protocol
1. Check main, open PRs, branch head, CI and latest handover before starting. Confirm task and exclusive writer ownership with the owner. Never run both agents on the same branch concurrently.
2. Continue an existing task branch if assigned; otherwise branch from current main. Preserve existing changes and requirement IDs. Do not reset, force-push or discard another agent's work.
3. At each meaningful checkpoint, commit and push safe work (no secrets), update this log and current-task.md, and update the existing requirements register with actual evidence. Use a draft PR for unfinished work when useful. Record failing or unrun tests honestly.
4. Before switching agents, stop the outgoing writer and confirm its pushed commit is accessible. If interrupted before pushing, recover the original workspace; never assume local-only changes are in GitHub.
5. Incoming agent fetches the recorded branch and verifies its head, reviews changes and resumes the exact next step. Reconcile stale records against live GitHub. Merge only after mandatory checks pass and explicit owner approval; no manual production deploy.

## Latest checkpoint — 2026-12-13
- Task: documentation-only cross-agent continuity setup.
- Implementation ownership: unassigned; no application work authorized by this checkpoint.
- Branch: docs/agent-handover (documentation PR); use GitHub PR/head for exact commit, not a self-referential SHA.
- Evidence: main README, source-baseline.md, roadmap.md, stage-report.md, status.md and hostinger-smtp.md inspected; recent SMTP implementation PR listed closed and SMTP documentation present on main.
- Tests: no application tests run for this documentation change; CI pending.
- Blockers: live SMTP configuration/receipt and production gates not independently verified; local-only work in other agents cannot be inspected here.
- Next: review documentation PR, then reconcile S1A readiness and obtain owner approval for next task.

## Append checkpoint template
Date/time UTC; outgoing agent; incoming agent/owner; task and requirement IDs; branch; pushed commit SHA (preceding checkpoint commit or PR head); PR URL; completed work; changed files; tests/results/evidence; remaining work; blockers; exact next command/action; approvals required; writer released yes/no. Never include secrets.
