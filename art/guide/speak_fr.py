"""The French voice: a Quebec documentary narrator, invented from a description with the free Qwen3-TTS (Apache 2.0),
chosen by the user on 30 December 2026. This speaks every line with it, in several takes; check_fr.py writes down
what each take says, pick_fr.py joins the chosen ones. python speak_fr.py <work folder> <first take> <takes> [ids…]"""
import json, pathlib, sys, time
import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

W = pathlib.Path(sys.argv[1]); first, takes, ids = int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
HEARD = "Bienvenue à Olympus Night, où la musique, le savoir et la fête ne font qu’un. Quand une chanson touche votre cœur, déclarez-la digne sur votre téléphone. Si la moitié des joueurs sont d’accord, les dieux descendront, et la chanson jouera en entier."
m = Qwen3TTSModel.from_pretrained("Qwen/Qwen3-TTS-12Hz-1.7B-Base", device_map="cuda:0", dtype=torch.bfloat16)
voice = m.create_voice_clone_prompt(ref_audio=str(W / "voices" / "q1-2.wav"), ref_text=HEARD)
lines = json.load(open(pathlib.Path(__file__).with_name("narration.json"), encoding="utf8"))["lines"]
for take in range(first, first + takes):
    for line in lines:
        if ids and line["id"] not in ids: continue
        torch.manual_seed(40 + take); t = time.time()
        w, sr = m.generate_voice_clone(text=line["fr"], language="French", voice_clone_prompt=voice)
        sf.write(W / "voice-out" / "fr_q" / f"{line['id']}-{take}.wav", w[0], sr); print(line["id"], take, round(len(w[0]) / sr, 1), "s in", round(time.time() - t), flush=True)
