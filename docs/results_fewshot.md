# Few-shot enrollment (K = 5 healthy clips)

Same scorer, enrolled from only K random healthy source-domain clips. Mean of 5 random draws.
- **Mixed conditions:** test on all source-domain test clips, which span several operating settings (speeds/loads) the K clips may not cover.
- **Same condition:** enroll and test within one labelled operating setting, then average over settings. This mirrors the app, where one machine is enrolled at its usual setting.

| Machine | AUC, mixed conditions | AUC, same condition |
|---|---|---|
| bearing | 55.2 | — |
| fan | 54.5 | 55.4 |
| gearbox | 53.8 | 55.2 |
| slider | 54.9 | — |
| valve | 47.3 | 42.2 |
