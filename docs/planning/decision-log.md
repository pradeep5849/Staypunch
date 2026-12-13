# Decision log

Preserve the approved source baseline and existing architecture decisions. Resolve conflicts with the owner.

| ID    | Decision                                                                                                                           | Basis                                        |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| D-001 | Preserve 39 modules and 146 requirement IDs; reuse the existing roadmap and register.                                              | Approved source baseline                     |
| D-002 | Build canonical inventory and rates before direct bookings/PMS and OTA distribution; separate rate plans from shared availability. | Approved roadmap                             |
| D-003 | Keep unreleased modules Coming Soon; no booking, payment or OTA activation before release gates.                                   | README and roadmap                           |
| D-004 | Preserve existing architecture, independent authentication and restricted database roles; never rebootstrap existing admin.        | Existing architecture and owner instructions |
| D-005 | SMTP sending disabled by default; follow separate approval gates.                                                                  | hostinger-smtp.md                            |
| D-006 | Codex and Antigravity share GitHub checkpoints; one writer per task branch; commit and push before switching.                      | Owner approval 2026-12-13                    |
| D-007 | Feature branch, PR, mandatory green checks and explicit merge approval; automatic Hostinger deployment only.                       | Existing README and owner workflow           |

For new decisions record date, approval, alternatives, impact, affected requirement IDs and superseded decisions. Never record secrets.
