"""Speaks art/guide/narration.json with the free Kokoro voice (runs on this computer, nothing is sent away).
   python speak.py <folder with the model> <output folder> [voice] [ids…]"""
import json, sys, pathlib, numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
model, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
n = json.load(open(pathlib.Path(__file__).with_name("narration.json"), encoding="utf8"))
voice, ids = (sys.argv[3] if len(sys.argv) > 3 else n["voice"]["name"]), sys.argv[4:]
k = Kokoro(str(model / "kokoro-v1.0.onnx"), str(model / "voices-v1.0.bin")); total = 0
# As it should sound, where that differs from how it is written.
SAY = {"Dionysus": "Dionysus", "HDMI": "H D M I"}
out.mkdir(parents=True, exist_ok=True); times = {}
for line in n["lines"]:
    if ids and line["id"] not in ids: continue
    text = line["en"]
    for a, b in SAY.items(): text = text.replace(a, b)
    x, sr = k.create(text, voice=voice, speed=n["voice"]["speed"], lang="en-gb")
    loud = np.where(np.abs(x) > 0.01)[0]; x = x[max(0, loud[0] - 600): loud[-1] + 2400]
    sf.write(out / f"{line['id']}.wav", x, sr); times[line["id"]] = round(len(x) / sr, 2); total += len(x) / sr
json.dump(times, open(out / "times.json", "w")); print(voice, times, "spoken", round(total, 1), "s")
