# MachineMitra · मशीनमित्र

**AI sound checks for workshop machines.** Record a machine running well for 30 seconds. A neural network trained on
5,000 machine recordings learns that sound on your phone, warns you when it changes, and an AI copilot tells the fitter
what to check, in Hindi or English.

- **Website:** https://machinemitra.vercel.app
- **App (works on a phone, nothing to install):** https://machinemitra.vercel.app/app/ · sign in (optional): https://machinemitra.vercel.app/signin/
- **Demo video:** https://machinemitra.vercel.app/media/MachineMitra-demo.mp4
- **Pitch deck:** [PowerPoint](https://machinemitra.vercel.app/media/MachineMitra-Build2036.pptx) · [PDF](https://machinemitra.vercel.app/media/MachineMitra-Build2036.pdf)
- **Security notes:** https://machinemitra.vercel.app/security.html
- Built for **Build 2036**, the hackathon of the TiE Global Summit 2026, Indore · Frontier: **Manufacturing Renaissance**

> No machine nearby? Open the app and tap **Try a sample machine**. It sets up a fan with a synthetic sound, a week
> of checks and one alert, so every screen can be seen in a minute. Then tap **Check now → Sample: bearing fault**.
> No account is needed; **Sign in** with Google or email to keep machines on every phone.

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
| See the sound | A 3D view of the check: frequency across, time back to front, level up, with the bands outside the healthy range in red |
| Act on the ticket | On a change, a ticket in English or Hindi quotes the measured numbers and lists 3 to 5 things to check, with a voice note, share and a checklist |
| Keep learning | If a fitter finds nothing wrong, **Inspected: it is fine** adds that recording to the machine's healthy memory |
| Sync every phone | Sign in with Google, an email and password, or an email link: machines, their learned sound, checks and tickets follow the account |

Every recording is scored **in the phone's browser** and never uploaded. Without an account everything stays in the
browser (IndexedDB). With one, only results sync: scores, tickets, the learned model and a 6 KB picture of the sound.

## The AI

**1. A trained neural sound encoder, running on the phone** ([train/](train), [web/src/app/encoder.ts](web/src/app/encoder.ts))

- A 685,000-parameter CNN that turns 10 seconds of sound (128 log-mel bands, the app's own front end) into a
  128-number embedding. Trained on the GPU on the 5,000 healthy clips of the DCASE 2025 development set, to tell
  apart each machine type's 21 operating conditions and four synthetic fault-like versions of every clip (a new
  tone, a frequency shift, an amplitude wobble, a time stretch), with an ArcFace head. The last epoch is reported,
  fixed before training.
- Exported to ONNX (2.75 MB; same output as PyTorch to 1.6e-7) and run in the browser with ONNX Runtime Web on
  WebAssembly. A machine's healthy memory is the embeddings of its own healthy clips; a check scores its cosine
  distance to the nearest of them against an alert line set from those clips. Audio never leaves the phone.

**2. Two statistical detectors that explain** each alert: which frequency bands moved, by how many dB (below), and
take over if the network cannot load on a device.

**3. An AI maintenance copilot** ([api/agent.ts](api/agent.ts), the **Ask AI** tab): an LLM answers questions about
your machines in English or Hindi from your own checks and tickets only, and drafts tickets; code rejects any answer
that diagnoses, tells you to replace a part, or quotes a number that is not in your data. It needs a signed-in,
verified account and the server's model key (`GEMINI_API_KEY`); without one, tickets are written on the phone.

## How the explainers work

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
| DCASE 2025 Task 2 benchmark, 5 machine types: **trained neural encoder** | **62.6 %** harmonic mean of AUC (source, target) and pAUC, against **56.3 %** and **56.9 %** for the two official baseline autoencoders; valve source AUC 95.6 % | [docs/results_encoder.md](docs/results_encoder.md) |
| Same benchmark, statistical detectors alone | 57.8 % | [docs/results_dcase.md](docs/results_dcase.md) |
| The app's setting: a machine learned from **5 healthy clips** | AUC **62.7 %** with the neural encoder against 52.7 % with the statistical detectors | [docs/results_neural.md](docs/results_neural.md) |
| Fan, target domain | AUC **56.6 %** against **38.8 %** and **38.6 %** for the baselines | same |
| Phone microphone path (sample fan, learned and checked by mic) | healthy **0.83×**, faulty **6.22×** the alert line | [web/app/test](web/app/test) |
| Browser vs Python | Identical log-mel features to 3 decimals; scores within 0.01 | [web/app/test/parity.mjs](web/app/test/parity.mjs) |
| Speed in the app's JavaScript (laptop CPU) | Learning a machine about 65 ms; scoring a 10-second clip about 40 ms | same |
| Ticket agent, 15 scenarios × 2 languages | **30/30** pass the guardrails, correct script for Hindi | [docs/results_agent.md](docs/results_agent.md) |
| Firestore security rules, emulator tests | **22/22** behave as expected: only a verified owner reads or writes; bad fields refused | [docs/results_rules.md](docs/results_rules.md) |
| Cloud copy of a model (half floats) | A check scores within **0.01** of the device copy | [web/src/core/test/codec.test.ts](web/src/core/test/codec.test.ts) |
| How much healthy sound it needs | Accuracy on subtle DCASE faults grows with more healthy clips | [docs/results_curve.md](docs/results_curve.md), [docs/results_fewshot.md](docs/results_fewshot.md) |

Baseline figures: Table 1 of the DCASE 2025 Task 2 paper ([arXiv:2506.10097](https://arxiv.org/abs/2506.10097)).

> **Honest limits.** MachineMitra is early warning for clear changes in sound, not fault prediction. DCASE faults are
> subtle and recorded with factory noise; from only 5 healthy clips the model is close to chance on them, which is why
> the app keeps learning from confirmed healthy checks. Field trials with Pithampur workshops are the next step and are
> not part of these results. The sample machine's sounds are synthetic. A one-off noise during a recording (a
> dropped tool) can raise a score; the ticket's first step is to record again.

## Security

- **Accounts:** Firebase Authentication (Google, email and password, email link). Email accounts sync only after the
  address is verified; passwords need 8+ characters with a lowercase letter and a number (enforced by the server).
- **Data:** Cloud Firestore in Mumbai under `users/{uid}`, with rules that admit only that verified account and check
  every field ([firebase/firestore.rules](firebase/firestore.rules), 22 emulator tests). Recordings never leave the phone.
- **Web:** Vercel, HTTPS only (HSTS), a strict Content Security Policy with hashed inline scripts, no framing,
  `nosniff`, a permissions policy that allows only the microphone, self-hosted fonts, no trackers ([vercel.json](vercel.json)).
- **API:** `/api/ticket` verifies each Firebase ID token against Google's keys, limits requests per account and per
  address, caps and validates the body, and keeps the model key on the server ([api/](api)).
- **Edge:** Vercel's platform firewall in front of every request; project firewall rules for the API are staged.

Details: [security notes](https://machinemitra.vercel.app/security.html).

## Run it

```bash
npm ci
npm run dev            # http://localhost:5173: website, /app/, /signin/
npm test               # detector, codec and agent unit tests (Vitest)
npm run typecheck
npm run build          # dist/, with the inline-script hashes checked against vercel.json
```

Sign-in and sync against local emulators (needs Java): `npm run emulators`, then open
`http://localhost:5173/signin/?emu=1`; `npm run test:rules` runs the security-rules tests.

The phone's browser needs **HTTPS** (or `localhost`) to allow the microphone. Deploy: `vercel deploy --prod`.

Self-hosted, with the optional LLM ticket writer: `npm run build`, then

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # optional: add GEMINI_API_KEY or OPENAI_API_KEY
uvicorn server.main:app --port 8000
```

or `docker build -t machinemitra . && docker run -p 8000:8000 --env-file .env machinemitra`.

Train and evaluate the neural encoder (needs the DCASE data and, for speed, a CUDA GPU; about 13 minutes on an RTX 3050):

```bash
bash scripts/get_dcase.sh                   # DCASE 2025 dev set, about 1.9 GB
python -m train.features                    # the app's log-mel front end for all 6,000 clips
python -m train.train_encoder --epochs 40   # -> data/encoder/encoder.pt
python -m train.export_onnx                 # -> web/public/models/encoder.onnx, checked against PyTorch
python -m train.report                      # -> docs/results_encoder.md, the website's 3D embedding data
python -m train.eval_app                    # 5-clip setting -> docs/results_neural.md
```

Evaluations of the statistical detectors and the agent:

```bash
pytest -q                                   # Python reference and server
npm run eval:agent                          # ticket agent        -> docs/results_agent.md
bash scripts/get_dcase.sh                   # DCASE 2025 dev set, about 1.9 GB
python -m eval.dcase_eval                   # benchmark           -> docs/results_dcase.md
python -m eval.dcase_eval --few-shot 5      #                     -> docs/results_fewshot.md
python -m eval.dcase_eval --curve           #                     -> docs/results_curve.md
python -m scripts.make_demo_audio && npx tsx scripts/parity.ts demo_audio   # browser vs Python
```

## Repository

The project's own code is about 300 KB: `train/`, `web/src/`, `api/`, `firebase/`, `scripts/` and `mm/`.
`web/public/assets/` is a vendored design kit (marked so in `.gitattributes`), trimmed to the parts the pages load.
The demo video and decks are served by the website rather than kept in Git, and the DCASE audio is never redistributed.

```
web/index.html, signin/, app/   the website, the sign-in page and the app shell (Vite multi-page build)
train/                  the neural sound encoder: features, training, ONNX export, evaluations
web/src/core/           the detectors, neural memory and ticket agent, pure TypeScript shared by the app and the API
web/src/app/            the app: screens, recorder, per-person IndexedDB, Firestore sync engine with an outbox
web/src/viz/            the 3D sound view (three.js)
web/src/shared/         sign-in session, loaded only when needed
web/public/             the trained model (models/encoder.onnx), 3D demo data, icons, the vendored design kit
api/                    Vercel functions: /api/health, /api/ticket, /api/agent (token check, rate limits, LLM + guardrails)
firebase/               Firestore rules and indexes; firebase.json sets the sign-in providers
vercel.json             security headers, the /__/auth proxy for first-party sign-in, redirects
mm/, eval/              Python reference of the detector and the DCASE 2025 evaluation
server/                 FastAPI for a self-hosted copy
docs/                   results, architecture, impact case
tests/, web/src/core/test/   Python tests (detector, server) and Vitest unit tests (detector, codec, agent, neural)
scripts/                agent eval, rules tests, parity, the 3D demo data, CSP and prune build steps
```

## Roadmap

1. Pilot with 2–3 machine shops in Pithampur or Sanwer: detection and false alarms per hour on real machines.
2. An always-on ESP32 + MEMS-microphone node for critical machines (about ₹500–1,000, our estimate).
3. A per-machine subscription after the pilot; shared workshop accounts with roles for owner and fitters.

## Data, licences and tools

- **Data:** DCASE 2025 Task 2 development set ([challenge page](https://dcase.community/challenge2025/task-first-shot-unsupervised-anomalous-sound-detection-for-machine-condition-monitoring)), read from the Hugging Face mirror `HTill/dcase2025_task2_dev`; no audio is redistributed here.
- **Website design kit:** the layout, motion and UI components under `web/public/assets/` come from the design kit used to build the site; only the parts the pages load are kept.
- **Icons:** Chrome, Safari, Android and Apple marks via the SVG Logos collection (CC0); product names and logos are trademarks of their owners.
- **Cloud:** Vercel (hosting, firewall, functions) and Firebase (Authentication, Cloud Firestore).
- **Libraries:** PyTorch (training), ONNX Runtime Web (on-device inference), three.js (3D views), Firebase JS SDK, jose (token checks), Vite, Vitest; fonts Epilogue, JetBrains Mono and Noto Sans Devanagari (OFL), served from the site.
- **AI tools used to build this project:** Claude Code (Anthropic) helped with research, code, tests, documentation, the slide deck and the demo video. Optional runtime LLM for tickets and the Ask MachineMitra copilot: Google Gemini or OpenAI models (not required; without a key, tickets are written on the phone).

Built by **Shreyas Gowda G S** · B.E. AI & ML, Sri Krishna Institute of Technology, Bengaluru.
