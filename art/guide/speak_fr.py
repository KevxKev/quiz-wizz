"""Speaks the French lines with the same voice: the free Chatterbox (MIT licence) learns it from 12 seconds of the computer voice George.
   Several takes a line; pick_fr.py writes down what each one says and joins the chosen ones."""
import json,sys,time,pathlib,numpy as np,torch,soundfile as sf
from chatterbox.mtl_tts import ChatterboxMultilingualTTS
m=ChatterboxMultilingualTTS.from_pretrained(device="cuda")
n=json.load(open("C:/dev/quiz-wizz/art/guide/narration.json",encoding="utf8"))
out=pathlib.Path("C:/dev/olympus-guide/voice-out/"+sys.argv[1]);out.mkdir(exist_ok=True);cfg=float(sys.argv[2]);ids=sys.argv[4:];seeds=int(sys.argv[3])
for l in n["lines"]:
    if ids and l["id"] not in ids: continue
    for s in range(seeds):
        torch.manual_seed(100+s);t=time.time()
        w=m.generate(l["fr"].replace("HDMI","H D M I"),language_id="fr",audio_prompt_path="C:/dev/olympus-guide/george-ref.wav",cfg_weight=cfg,exaggeration=0.5,temperature=0.7)
        sf.write(out/f"{l['id']}-{s}.wav",w.squeeze().cpu().numpy(),m.sr);print(l["id"],s,round(w.shape[-1]/m.sr,2),"s in",round(time.time()-t,1),flush=True)
