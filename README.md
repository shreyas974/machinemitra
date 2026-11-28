# MachineMitra · मशीनमित्र

**Sound checks for workshop machines.** Record a machine running well for 30 seconds. MachineMitra learns that
sound, warns you when it changes, and writes the fitter a ticket in Hindi or English that says what to check.

- **Website:** https://shreyas974.github.io/machinemitra/
- **App (works on a phone, nothing to install):** https://shreyas974.github.io/machinemitra/app/
- **Demo video (2.5 min):** https://shreyas974.github.io/machinemitra/media/MachineMitra-demo.mp4
- **Pitch deck:** [PowerPoint](https://shreyas974.github.io/machinemitra/media/MachineMitra-Build2036.pptx) · [PDF](https://shreyas974.github.io/machinemitra/media/MachineMitra-Build2036.pdf)
- Built for **Build 2036**, the hackathon of the TiE Global Summit 2026, Indore · Frontier: **Manufacturing Renaissance**

> No machine nearby? Open the app and tap **Try a sample machine**. It sets up a fan with a synthetic sound, a week
> of checks and one alert, so every screen can be seen in a minute. Then tap **Check now → Sample: bearing fault**.

![Architecture](docs/architecture.png)

## The problem

- The Pithampur auto cluster alone has **over 120 large units and about 450 small and medium units**
  ([Invest India](https://www.investindia.gov.in/state/madhya-pradesh/automobile-incentives)); Indore district
  registered **26,125 new enterprises in 2025-26**
  ([Free Press Journal](https://www.freepressjournal.in/indore/indore-news-over-44000-industrial-units-registered-in-2-years-more-than-170l-jobs-created)).
- A small machine shop runs lathes, CNC spindles, compressors, pumps and fans with **no condition monitoring**:
  a worn bearing or a loose belt is found when the machine stops.
- Predictive-maintenance products serve large plants: Infinite Uptime monitors about **800 facilities** in steel,
  cement and mining ([TechCrunch](https://techcrunch.com/2025/03/10/infinite-uptime-bags-35m-to-help-factories-optimize-equipment-usage/)).
  Even a low-cost IIT Madras MSME project estimates **₹3–5 lakh for about 10 machines** ([IIT Madras](https://wcte.iitm.ac.in/?p=1448)).
- Small shops have **no recordings of failures**, only of machines running normally.

## What it does

| Step | In the app |
|---|---|
| Add a machine | Name, type, location, rated speed, last service |
| Learn its healthy sound | Record 3 to 5 clips of 10 seconds while it runs well. The model is learned on the phone and its alert line is set from held-out healthy clips |
| Check it any time | Record 10 seconds from the same spot: healthy, watch or alert, its score against the alert line, the two detectors, and a chart of the frequency bands that changed |
| Act on the ticket | On a change, a ticket in English or Hindi quotes the measured numbers and lists 3 to 5 things to check, with a voice note, share and a checklist |
| Keep learning | If a fitter finds nothing wrong, **Inspected: it is fine** adds that recording to the machine's healthy memory |

Every recording is scored **in the phone's browser** and never uploaded. Only the numbers the model needs are kept,
in the browser's IndexedDB.

## How the detection works

Two detectors, each calibrated on held-out healthy recordings of that machine
([web/app/js/model.js](web/app/js/model.js), Python reference [mm/scorer.py](mm/scorer.py)):

1. **Pattern detector:** stacked log-mel frames (1024-point FFT, hop 512, 128 mel bands pooled to 64, 5 frames of
   context) compared with a nearest-neighbour memory of healthy frames; a clip scores the mean of its most unusual
   10% of moments.
2. **Band detector:** the clip's average energy in each of the 64 bands against the healthy mean and spread; it
   catches a new tone, such as a bearing whine, that barely moves a distance over 320 dimensions. Its alert line is
   never under 4 healthy spreads, so a machine enrolled from few clips is not over-sensitive.

Both detectors compare the **shape** of the sound, not its loudness: each clip's mean level is removed, so a
phone held closer or a different microphone gain does not raise an alert (the level change is shown separately).

The score is the larger of the two, each divided by its own alert line, so **1.0 is the alert line**: up to 1.0 is
healthy, up to 1.25 watch, above that alert. This is the "first-shot", normal-only setting of the DCASE 2025
Task 2 challenge.

The **ticket agent** ([web/app/js/agent.js](web/app/js/agent.js)) gathers the facts (score history, changed bands,
machine profile), writes the ticket and enforces guardrails in code: at least two evidence lines must quote measured
numbers, no diagnosis or "replace" wording, severity consistent with the score. When the optional server has an LLM
key, the server drafts the ticket and the same guardrails decide whether it may be shown; otherwise the app's
rule-based writer is used, so it works fully offline.

## Results

| Evidence | Result | Details |
|---|---|---|
| DCASE 2025 Task 2 benchmark, 5 machine types | **57.8 %** harmonic mean of AUC (source, target) and pAUC, against **56.3 %** and **56.9 %** for the two official baseline autoencoders, with no neural-network training | [docs/results_dcase.md](docs/results_dcase.md) |
| Fan, target domain | AUC **56.6 %** against **38.8 %** and **38.6 %** for the baselines | same |
| Phone microphone path (sample fan, learned and checked by mic) | healthy **0.83×**, faulty **6.22×** the alert line | [web/app/test](web/app/test) |
| Browser vs Python | Identical log-mel features to 3 decimals; scores within 0.01 | [web/app/test/parity.mjs](web/app/test/parity.mjs) |
| Speed in the app's JavaScript (laptop CPU) | Learning a machine about 65 ms; scoring a 10-second clip about 40 ms | same |
| Ticket agent, 15 scenarios × 2 languages | **30/30** pass the guardrails, correct script for Hindi | [docs/results_agent.md](docs/results_agent.md) |
| How much healthy sound it needs | Accuracy on subtle DCASE faults grows with more healthy clips | [docs/results_curve.md](docs/results_curve.md), [docs/results_fewshot.md](docs/results_fewshot.md) |

Baseline figures: Table 1 of the DCASE 2025 Task 2 paper ([arXiv:2506.10097](https://arxiv.org/abs/2506.10097)).

> **Honest limits.** MachineMitra is early warning for clear changes in sound, not fault prediction. DCASE faults are
> subtle and recorded with factory noise; from only 5 healthy clips the model is close to chance on them, which is why
> the app keeps learning from confirmed healthy checks. Field trials with Pithampur workshops are the next step and are
> not part of these results. The sample machine's sounds are synthetic. A one-off noise during a recording (a
> dropped tool) can raise a score; the ticket's first step is to record again.

## Run it

The website and app are static files: open them from GitHub Pages, or serve `web/` with any web server. The phone's
browser needs **HTTPS** (or `localhost`) to allow the microphone.

Full stack, with the optional LLM ticket writer:

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # optional: add GEMINI_API_KEY or OPENAI_API_KEY
uvicorn server.main:app --port 8000
# website http://localhost:8000/ · app http://localhost:8000/app/ · API docs http://localhost:8000/api/docs
```

Or `docker build -t machinemitra . && docker run -p 8000:8000 --env-file .env machinemitra`.

Tests and evaluations:

```bash
pytest -q                                   # Python reference and server
node web/app/test/agent_eval.mjs            # ticket agent        -> docs/results_agent.md
node web/app/test/synth.mjs                 # sample machine: healthy vs fault
bash scripts/get_dcase.sh                   # DCASE 2025 dev set, about 1.9 GB
python -m eval.dcase_eval                   # benchmark           -> docs/results_dcase.md
python -m eval.dcase_eval --few-shot 5      #                     -> docs/results_fewshot.md
python -m eval.dcase_eval --curve           #                     -> docs/results_curve.md
python -m scripts.make_demo_audio && node web/app/test/parity.mjs demo_audio   # browser vs Python
```

## Repository

```
web/index.html          the website
web/app/                the app (PWA): js/dsp.js, model.js, agent.js, recorder.js, db.js, synth.js, main.js
web/app/test/           parity, sample-machine and agent tests (Node)
server/                 FastAPI: serves the site and app, /api/health, /api/ticket (LLM + guardrails), /api/benchmark
mm/                     Python reference of the detector (audio, scorer, explain)
eval/dcase_eval.py      DCASE 2025 benchmark, few-shot and learning curve
docs/                   results, architecture, impact case
tests/                  pytest for the reference and the server
```

## Roadmap

1. Pilot with 2–3 machine shops in Pithampur or Sanwer: detection and false alarms per hour on real machines.
2. An always-on ESP32 + MEMS-microphone node for critical machines (about ₹500–1,000, our estimate).
3. A per-machine subscription after the pilot; a team dashboard on the server.

## Data, licences and tools

- **Data:** DCASE 2025 Task 2 development set ([challenge page](https://dcase.community/challenge2025/task-first-shot-unsupervised-anomalous-sound-detection-for-machine-condition-monitoring)), read from the Hugging Face mirror `HTill/dcase2025_task2_dev`; no audio is redistributed here.
- **Website design kit:** the layout, motion and UI components under `web/assets/` come from the design kit used to build the site.
- **Icons:** Chrome, Safari, Android and Apple marks via the SVG Logos collection (CC0); product names and logos are trademarks of their owners.
- **AI tools used to build this project:** Claude Code (Anthropic) helped with research, code, tests, documentation, the slide deck and the demo video. Optional runtime LLM for tickets: Google Gemini or OpenAI models (not required).

Built by **Shreyas Gowda G S** · B.E. AI & ML, Sri Krishna Institute of Technology, Bengaluru.
