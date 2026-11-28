# Impact case — MachineMitra

## Who it is for

Owners and maintenance fitters of **small machine shops** — 5 to 50 people running lathes, CNC spindles,
compressors, pumps, grinders and fans. Our first market is the Indore–Pithampur belt:

- Pithampur's auto cluster has **over 120 large units and about 450 small and medium units** on about 2,000 ha
  ([Invest India](https://www.investindia.gov.in/state/madhya-pradesh/automobile-incentives)).
- Indore district registered **18,376 enterprises in 2024-25 and 26,125 in 2025-26**
  ([Free Press Journal](https://www.freepressjournal.in/indore/indore-news-over-44000-industrial-units-registered-in-2-years-more-than-170l-jobs-created)).

## The pain

An unplanned stop means lost production, rush repairs and missed delivery dates to OEM customers. Small shops have
no condition monitoring: problems are found by ear, or when the machine stops.

## Why today's options don't reach them

| Option | Who it serves | Barrier for a small shop |
|---|---|---|
| Industrial predictive-maintenance vendors (e.g. Infinite Uptime, ~800 facilities) | Steel, cement, mining, large plants | Proprietary sensors, enterprise pricing ([TechCrunch](https://techcrunch.com/2025/03/10/infinite-uptime-bags-35m-to-help-factories-optimize-equipment-usage/)) |
| Low-cost academic system (IIT Madras, for an MSME foundry) | One pilot foundry | Still about ₹3–5 lakh for ~10 critical machines ([IIT Madras](https://wcte.iitm.ac.in/?p=1448)) |
| Fitter listening by ear | Everyone | Depends on one person's experience; no record, no trend |
| **MachineMitra** | **Small shops** | **₹0 hardware to start (the phone they own); learns from healthy sound only** |

## What MachineMitra changes

- **Cost:** start with the owner's phone; an optional always-on node later (ESP32 + MEMS microphone, roughly
  ₹500–1,000 — our estimate, to be validated).
- **Data:** no failure library needed; 3–5 healthy recordings per machine to start, improving as confirmed-healthy
  checks are added.
- **Action, not a dashboard:** each alert becomes a ticket in Hindi or English that quotes the evidence and lists
  what to check, with a voice note for the shop floor.
- **Trust:** it never claims a diagnosis; it says what changed and what to inspect, and a person decides.

## Evidence so far

- On the public **DCASE 2025 Task 2** benchmark, our CPU-only detector reaches a **57.7 % harmonic mean** of AUC and
  pAUC over five machine types, against **56.3 % / 56.9 %** for the official baseline autoencoders, with fan
  target-domain AUC 67.0 % vs 38.8 % ([results](results_dcase.md)).
- In the app's JavaScript, learning a machine takes about **65 ms** and scoring a 10-second clip about **40 ms** on a laptop CPU (phones untested at the time of writing).
- The app's ticket agent passes its guardrail checks on **30/30** scripted tickets in English and Hindi
  ([results](results_agent.md)).
- **Not yet done:** field tests in real shops. Results on subtle faults improve with more healthy data
  ([learning curve](results_curve.md)).

## Path to adoption

1. **Pilot (Dec 2026 – Feb 2027):** 2–3 machine shops in Pithampur / Sanwer, 5 machines each; measure alerts,
   false alarms per hour and fitter feedback.
2. **Product:** per-machine monthly subscription after a free pilot; optional sensor node for critical machines.
3. **Channel (hypothesis):** cluster associations and common-facility centres, and maintenance contractors who
   already visit many shops.

## Assumptions to validate

- Willingness to pay per machine per month.
- How often small shops lose a day to an unplanned stop, and the cost of one stop.
- Detection rate on real faults in noisy shop floors with phone recordings.
