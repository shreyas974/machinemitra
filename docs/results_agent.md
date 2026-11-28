# Maintenance agent evaluation

The app's ticket writer (web/app/js/agent.js), on 15 scripted alert scenarios × 2 languages = 30 tickets.

- Tickets passing every check: **30/30**
- Guardrails passed (2+ evidence lines quote measured numbers, no diagnosis or "replace" wording, severity consistent, 3+ checks): 30/30
- Correct script for the language: 30/30

The rule-based writer is built to satisfy these rules, so this run mainly guards against regressions. The same guardrails decide whether an LLM draft from the optional server may be shown (server/ticket.py), and a draft that fails twice is replaced by the rule-based ticket.

| # | Lang | Severity | Guardrails | Script |
|---|---|---|---|---|
| 1 | en | watch | pass | pass |
| 1 | hi | watch | pass | pass |
| 2 | en | inspect-soon | pass | pass |
| 2 | hi | inspect-soon | pass | pass |
| 3 | en | stop-and-inspect | pass | pass |
| 3 | hi | stop-and-inspect | pass | pass |
| 4 | en | watch | pass | pass |
| 4 | hi | watch | pass | pass |
| 5 | en | stop-and-inspect | pass | pass |
| 5 | hi | stop-and-inspect | pass | pass |
| 6 | en | inspect-soon | pass | pass |
| 6 | hi | inspect-soon | pass | pass |
| 7 | en | inspect-soon | pass | pass |
| 7 | hi | inspect-soon | pass | pass |
| 8 | en | inspect-soon | pass | pass |
| 8 | hi | inspect-soon | pass | pass |
| 9 | en | stop-and-inspect | pass | pass |
| 9 | hi | stop-and-inspect | pass | pass |
| 10 | en | watch | pass | pass |
| 10 | hi | watch | pass | pass |
| 11 | en | inspect-soon | pass | pass |
| 11 | hi | inspect-soon | pass | pass |
| 12 | en | inspect-soon | pass | pass |
| 12 | hi | inspect-soon | pass | pass |
| 13 | en | stop-and-inspect | pass | pass |
| 13 | hi | stop-and-inspect | pass | pass |
| 14 | en | inspect-soon | pass | pass |
| 14 | hi | inspect-soon | pass | pass |
| 15 | en | stop-and-inspect | pass | pass |
| 15 | hi | stop-and-inspect | pass | pass |
