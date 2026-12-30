# Writes down what each take says, and takes the one closest to the script.
import json,re,sys,pathlib,difflib,unicodedata,numpy as np,soundfile as sf
import torch  # its folder holds the graphics card's libraries
from faster_whisper import WhisperModel
w=WhisperModel("large-v3-turbo",device="cuda",compute_type="int8_float16")
n=json.load(open("C:/dev/quiz-wizz/art/guide/narration.json",encoding="utf8"));D=pathlib.Path("C:/dev/olympus-guide/voice-out");norm=lambda s:re.sub(r"[^a-z0-9 ]","",unicodedata.normalize("NFD",s.lower().replace("’"," ").replace("'"," ").replace("-"," "))).split()
res={}
for f in sorted(D.glob("fr_try/*-*.wav")):
    i,s=f.stem.split("-");t=next(l["fr"] for l in n["lines"] if l["id"]==i);x,sr=sf.read(f);seg,info=w.transcribe(str(f),beam_size=5)
    seg=list(seg);said=" ".join(g.text.strip() for g in seg);lp=np.mean([g.avg_logprob for g in seg]) if seg else -9
    r=difflib.SequenceMatcher(None,norm(t),norm(said)).ratio();a=np.abs(x)>.01;q=np.where(a)[0];gap=max(np.diff(q))/sr
    res.setdefault(i,[]).append((round(r,2),round(float(lp),2),s,round((q[-1]-q[0])/sr,2),round(gap,2),info.language,round(info.language_probability,2),said))
for i,l in res.items():
    for r in sorted(l,reverse=True):print(i,*r)
