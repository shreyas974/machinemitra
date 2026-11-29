"""Draw docs/architecture.png: the phone app (where every check runs), Firebase (sign-in and sync), Vercel (site, firewall,
API) and the Python reference."""
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

INK, MUTED = "#232323", "#5d5d5d"
W, H = 2.55, 1.2
BOXES = {
    "mic":    (0.55, 5.05, "Microphone\nWeb Audio, 10 s\nresampled to 16 kHz", "#ffffff"),
    "dsp":    (3.35, 5.05, "Log-mel features\n128 mel bands, 10 s\nsame code as training", "#ffffff"),
    "model":  (6.15, 5.05, "Neural encoder (AI)\nCNN trained on 5,000 clips\nONNX on WebAssembly", "#e3f8ec"),
    "exp":    (8.95, 5.05, "Healthy memory\ndistance to 5+ healthy clips\nalert line from own clips", "#ffffff"),
    "db":     (0.55, 3.35, "IndexedDB, per person\nmachines · embeddings\nchecks · tickets · outbox", "#ffffff"),
    "stat":   (3.35, 3.35, "Explainers\npattern + band detectors\n16-band change (dB)", "#ffffff"),
    "agent":  (6.15, 3.35, "Ticket agent\nrules + guardrails\nEnglish / Hindi", "#ffffff"),
    "ui":     (8.95, 3.35, "Result and ticket\ncharts · voice note\nshare · confirm healthy", "#ffffff"),
    "auth":   (0.55, 1.05, "Firebase Auth\nGoogle · email · email link\nverified before sync", "#fff7e6"),
    "fs":     (3.35, 1.05, "Firestore, Mumbai\nusers/{uid}/… only\nrules: 22/22 tests", "#fff7e6"),
    "api":    (6.15, 1.05, "Vercel edge + API\nfirewall · CSP · HSTS\n/api/agent, /api/ticket: tokens", "#eef4ff"),
    "llm":    (8.95, 1.05, "AI copilot (LLM)\ntickets + Ask MachineMitra\nguardrails in code", "#eef4ff"),
}
ARROWS = [("mic", "dsp"), ("dsp", "model"), ("model", "exp"), ("exp", "agent"), ("dsp", "stat"), ("stat", "agent"),
          ("agent", "ui"), ("agent", "api"), ("api", "llm"), ("db", "fs"), ("auth", "fs")]

fig, ax = plt.subplots(figsize=(12.4, 6.9), dpi=140)
ax.set_xlim(0, 12.1); ax.set_ylim(0.3, 7.05); ax.axis("off")
ax.add_patch(FancyBboxPatch((0.25, 2.95), 11.55, 3.75, boxstyle="round,pad=0.02,rounding_size=0.25", fc="#e9f9ef", ec="#2fbf71", lw=1.4))
ax.text(0.5, 6.42, "On the phone (PWA): the trained network scores every recording; audio is never uploaded", fontsize=11, weight="bold", color="#17784a")
ax.add_patch(FancyBboxPatch((0.25, 0.45), 11.55, 2.15, boxstyle="round,pad=0.02,rounding_size=0.25", fc="none", ec="#2563eb", lw=1.2, ls="--"))
ax.text(0.5, 0.62, "In the cloud, for a signed-in person only: scores, tickets and learned models sync; recordings never leave the phone", fontsize=9, color="#2563eb")
for k, (x, y, text, c) in BOXES.items():
    ax.add_patch(FancyBboxPatch((x, y), W, H, boxstyle="round,pad=0.05,rounding_size=0.18", fc=c, ec=INK, lw=1.0))
    title, *rest = text.split("\n")
    ax.text(x + W / 2, y + H * 0.68, title, ha="center", va="center", fontsize=10.5, weight="bold", color=INK)
    ax.text(x + W / 2, y + H * 0.32, "\n".join(rest), ha="center", va="center", fontsize=8.6, color=MUTED, linespacing=1.35)


def anchor(a, b):
    xa, ya = BOXES[a][0] + W / 2, BOXES[a][1] + H / 2
    xb, yb = BOXES[b][0] + W / 2, BOXES[b][1] + H / 2
    dx, dy = xb - xa, yb - ya
    if abs(dx) / W > abs(dy) / H:
        return (xa + W / 2 * (1 if dx > 0 else -1), ya), (xb - W / 2 * (1 if dx > 0 else -1), yb)
    return (xa, ya + H / 2 * (1 if dy > 0 else -1)), (xb, yb - H / 2 * (1 if dy > 0 else -1))


for a, b in ARROWS:
    p, q = anchor(a, b)
    style = "<|-|>" if (a, b) == ("db", "fs") else "-|>"   # sync runs both ways
    ax.add_patch(FancyArrowPatch(p, q, arrowstyle=style, mutation_scale=13, color=INK, lw=1.1, shrinkA=2, shrinkB=2))
ax.text(0.3, 6.82, "MachineMitra architecture", fontsize=14, weight="bold", color=INK)
fig.savefig("docs/architecture.png", bbox_inches="tight", facecolor="white")
print("docs/architecture.png")
