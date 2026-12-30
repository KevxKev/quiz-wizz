"""The chosen take of every French line: shorter silences, as loud as the English voice. Writes voice-out/fr."""
import json, pathlib, numpy as np, soundfile as sf
D = pathlib.Path("C:/dev/olympus-guide/voice-out"); (D / "fr").mkdir(exist_ok=True)
TAKE = dict(zip([f"{i:02}" for i in range(1, 20)], "1 1 1 0 0 0 1 1 1 1 0 0 0 1 0 0 0 0 1".split()))
voiced = lambda x: float(np.sqrt(np.mean(x[np.abs(x) > 0.02] ** 2)))
goal = np.median([voiced(sf.read(f)[0]) for f in (D / "george").glob("*.wav")]); times = {}
for i, s in TAKE.items():
    x, sr = sf.read(D / "fr_q" / f"{i}-{s}.wav"); q = np.where(np.abs(x) > 0.01)[0]; x = x[max(0, q[0] - 600): q[-1] + 2400]; q = np.where(np.abs(x) > 0.01)[0]
    keep = np.ones(len(x), bool)
    for a, b in zip(q[:-1], q[1:]):
        if b - a > 0.6 * sr: m = (a + b) // 2; h = int((b - a - 0.5 * sr) / 2); keep[m - h: m + h] = False
    x = x[keep]; x = np.clip(x * goal / voiced(x), -0.98, 0.98); n = 240; x[:n] *= np.linspace(0, 1, n); x[-n:] *= np.linspace(1, 0, n)
    sf.write(D / "fr" / f"{i}.wav", x, sr); times[i] = round(len(x) / sr, 2)
json.dump(times, open(D / "fr" / "times.json", "w")); print(times, round(sum(times.values()), 1), "s")
