# Current task — agent entry point
Updated 2026-12-13. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: S1A readiness, Hostinger SMTP approval gates. SMTP implementation documentation exists on main; actual production credential configuration, TLS verification, test inbox receipt, migration and sending are not verified by this handover. Follow [SMTP instructions](../hostinger-smtp.md) in order, with separate owner approvals. Do not enable sending or run production workflows autonomously.

Next engineering phase: S1B canonical inventory/rates, subject to owner approval and reconciliation of S1A gates. Before coding, inspect current main, open PRs, recent CI, register and stage report; identify any newer evidence. Do not infer that all S1A requirements are complete. Preserve all 39 modules and 146 requirements. All operational modules remain Coming Soon until their gates pass.

Active implementation branch: none assigned by this documentation change. Check live GitHub before claiming ownership. Next action: reconcile latest evidence and propose the next bounded task for approval.
