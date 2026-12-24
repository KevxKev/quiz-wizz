"""Makes the sound effects of the TV: original, computed here from nothing but maths.

Run from the repo root:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      -P art/olympus/build_sounds.py

(Blender only because it brings numpy and an MP3 encoder.) Writes public/sounds/*.mp3:
  reveal   the right answer lights up: a rising lyre chord with a soft bell
  rise     somebody overtakes in the standings: two quick strings
  vote     a Worthy vote: a drop of wine in a chalice (the game raises the pitch per vote)
  worthy   the gods have spoken: horns, frame drums and a sweep of the lyre
  podium   a block of the podium rises: a short drum roll, horns and strings
  victory  the champion: a drum roll, a brass fanfare, and a sweep of the lyre for the crown
  enter    a destination is chosen: one soft string, under the music
  gate     the golden doors of the Divine Gate: a heavy bolt, bronze and stone, then light
  summon   a room is created: the star of the altar gathers, rises, and opens the way
  page     from the song library to the writing desk and back: a leaf of papyrus turns
  join     a player lights a flame: a breath of fire and one warm string (higher for each player)
  ready    a flame turns to gold: two strings and a small bell (higher for each player)
  start    the game begins: one deep drum, horns that open, a sweep towards the temple
  count    three, two, one: a frame drum and a string (the game raises the pitch)
  mark     the right answer is chosen in the editor: a stylus on wax, one string
  seal     a song is saved: the seal is pressed, and the lyre answers
All are in D, the key they share so they never clash with one another.
"""
import os

import aud
import numpy as np

RATE = 44100
OUT = os.path.join(os.getcwd(), "public", "sounds")
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)


def hz(note):
    """MIDI note number to frequency; 62 is the D above middle C."""
    return 440 * 2 ** ((note - 69) / 12)


def silence(seconds):
    return np.zeros((int(seconds * RATE), 2))


def put(track, sound, at, gain=1.0, pan=0.0):
    """Adds a mono sound at a time, placed between left (-1) and right (1)."""
    i = int(at * RATE)
    n = min(len(sound), len(track) - i)
    a = (pan + 1) * np.pi / 4
    track[i:i + n] += sound[:n, None] * gain * np.array([np.cos(a), np.sin(a)]) * 1.414


def pluck(note, seconds, bright=.5):
    """A gut string (Karplus-Strong), tuned between samples."""
    f = hz(note)
    n = int(seconds * RATE)
    size = int(RATE / f)
    line = rng.uniform(-1, 1, size)
    for _ in range(int((1 - bright) * 8)):
        line = (line + np.roll(line, 1)) / 2
    line -= line.mean()
    out = np.empty(n)
    keep = .5 ** (1 / (f * min(1.4, 260 / f)))
    k = 0
    while k < n:
        m = min(size, n - k)
        out[k:k + m] = line[:m]
        line = keep * (line + np.roll(line, -1)) / 2
        k += m
    real = RATE / (size + .5)                     # resample to the exact pitch
    out = np.interp(np.arange(n) * f / real, np.arange(n), out, right=0)
    out *= np.minimum(1, np.arange(n) / 60) * np.minimum(1, (n - np.arange(n)) / 2000)
    return out / np.abs(out).max()


def bell(note, seconds, partials=((1, 1, 1), (2.0, .5, .7), (3.01, .22, .45), (4.9, .12, .25))):
    t = np.arange(int(seconds * RATE)) / RATE
    out = sum(g * np.sin(2 * np.pi * hz(note) * r * t) * np.exp(-t / (seconds * .28 * d)) for r, g, d in partials)
    return out * np.minimum(1, t / .004) * np.minimum(1, (seconds - t) / .05)


def horn(note, seconds, attack=.09, bright=1.0):
    """Brass: overtones that open up as the note grows."""
    t = np.arange(int(seconds * RATE)) / RATE
    env = np.minimum(1, t / attack) ** 1.4 * np.exp(-np.maximum(0, t - attack) / (seconds * .42)) * np.minimum(1, (seconds - t) / .25)
    f = hz(note) * (1 + .0025 * np.sin(2 * np.pi * 5.2 * t) * np.minimum(1, t / .6))
    phase = 2 * np.pi * np.cumsum(f) / RATE
    out = np.zeros_like(t)
    for h in range(1, 15):
        if hz(note) * h > 9000:
            break
        out += np.sin(phase * h + h * .3) / h ** .9 * env ** (1 + h * .22 / bright)
    return out * .4


def drum(seconds=1.0, low=58):
    t = np.arange(int(seconds * RATE)) / RATE
    f = low * (1 + 1.3 * np.exp(-t / .028))
    skin = np.sin(2 * np.pi * np.cumsum(f) / RATE) * np.exp(-t / .26)
    slap = np.convolve(rng.uniform(-1, 1, len(t)), np.ones(9) / 9, "same") * np.exp(-t / .02)
    return (skin + .5 * slap) * np.minimum(1, (seconds - t) / .1)


def hall(track, amount, seconds):
    """Marble around the sound: a short, dark echo."""
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    size = len(track) + n
    out = track.copy()
    for c in range(2):
        tail = rng.normal(0, 1, n) * np.exp(-t / (seconds * .22))
        tail = np.convolve(tail, np.ones(6) / 6, "same")
        tail[:int(.012 * RATE)] = 0
        tail /= np.sqrt((tail ** 2).sum())
        out[:, c] += amount * np.fft.irfft(np.fft.rfft(track[:, c], size) * np.fft.rfft(tail, size), size)[:len(track)]
    return out


# How loud each sound is: the loudest 0.4 seconds, in decibels below full scale. Small gestures
# whisper, the great moments of the evening are twice as loud, and nothing stands out by accident.
LOUD = {
    "page": -29, "enter": -29, "mark": -26, "join": -24, "rise": -22, "vote": -21, "count": -20.5, "ready": -21,
    "seal": -19, "reveal": -18, "podium": -16.5, "start": -16, "gate": -15.5, "summon": -15.5, "worthy": -14.5, "victory": -14,
}
PEAK = .84                            # room for what the MP3 adds


def without_end(path, frames=4):
    """Blender's encoder fills the last frame with noise, which cracked after every sound."""
    data = open(path, "rb").read()
    rates = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)
    at = data.find(b"\xff\xfb")
    starts = []
    while 0 <= at < len(data) - 4 and data[at] == 0xff and data[at + 1] & 0xe0 == 0xe0:
        starts.append(at)
        at += 144000 * rates[data[at + 2] >> 4] // RATE + (data[at + 2] >> 1 & 1)
    open(path, "wb").write(data[:starts[-frames]])


def save(name, track):
    n = len(track)
    track = track * np.minimum(1, (n - np.arange(n)) / (.12 * RATE))[:, None]
    m = int(.4 * RATE)
    power = np.concatenate([[0], np.cumsum((track ** 2).mean(1))])
    track = track * 10 ** (LOUD[name] / 20) / np.sqrt((power[m:] - power[:-m]).max() / m)
    over = np.abs(track) > PEAK * .7      # rounds off the few highest peaks
    track[over] = np.sign(track[over]) * PEAK * (.7 + .3 * np.tanh((np.abs(track[over]) / PEAK - .7) / .3))
    track = np.vstack([track, np.zeros((int(.15 * RATE), 2))])
    path = os.path.join(OUT, name + ".mp3")
    aud.Sound.buffer(track.astype(np.float32), RATE).write(path, RATE, aud.CHANNELS_STEREO, aud.FORMAT_S16, aud.CONTAINER_MP3, aud.CODEC_MP3, 128000)
    without_end(path)
    print("SOUND", name, f"{n / RATE:.2f}s peak {np.abs(track).max():.2f}", os.path.getsize(path))


s = silence(1.9)
for i, note in enumerate((50, 57, 62, 66, 69, 74)):
    put(s, pluck(note, 1.5, .55), .02 + i * .055, .8, (i - 2.5) * .22)
put(s, bell(86, 1.4), .36, .16)
put(s, bell(93, 1.1), .42, .07, .4)
save("reveal", hall(s, .35, 1.3))

s = silence(.75)
put(s, pluck(69, .6, .5), .0, .7, -.2)
put(s, pluck(74, .6, .5), .085, .8, .2)
save("rise", hall(s, .22, .7))

s = silence(.95)
t = np.arange(int(.09 * RATE)) / RATE
put(s, np.sin(2 * np.pi * np.cumsum(500 + 900 * (t / .09) ** 2) / RATE) * np.sin(np.pi * t / .09), 0, .3)
put(s, bell(74, .85, ((1, 1, 1), (2.76, .3, .5), (5.4, .1, .25))), .05, .5)
save("vote", hall(s, .25, .8))

s = silence(4.2)
for note, gain in ((43, .8), (50, .8), (55, .7), (59, .55), (62, .5)):            # IV: the horns call
    put(s, horn(note, .75, .05, .8), .0, gain, (note - 55) * .03)
for note, gain in ((38, .9), (50, .9), (57, .8), (62, .75), (66, .65), (69, .5), (74, .35)):   # I: the sky opens
    put(s, horn(note, 3.4, .16, 1.15), .5, gain, (note - 58) * .03)
for at, gain in ((0, 1.0), (.25, .45), (.375, .6), (.5, 1.5)):
    put(s, drum(), at, gain * 1.5)
scale = [62, 64, 66, 67, 69, 71, 72]                                             # a festive D scale
for i in range(18):
    put(s, pluck(scale[i % 7] + 12 * (i // 7), 1.6, .6), .52 + i * .042, .5, -0.8 + i * .09)
for i in range(10):
    put(s, bell(int(rng.choice([86, 90, 93, 98])), 1.2), 1.2 + i * .13, .09, float(rng.uniform(-.9, .9)))
save("worthy", hall(s, .42, 2.2))


# ── The Hall of Champions ──────────────────────────────────────────────────
def roll(seconds, low=66):
    """A drum roll that swells."""
    out = np.zeros(int((seconds + .6) * RATE))
    at = 0.0
    while at < seconds:
        k = at / seconds
        d = drum(.6, low) * (.12 + .5 * k ** 2)
        i = int(at * RATE)
        out[i:i + len(d)] += d[:len(out) - i]
        at += .088 - .034 * k + float(rng.uniform(-.004, .004))
    return out


HIT = 1.8                             # ceremony() in layout.ts waits this long before a name
s = silence(3.7)                      # a block rises without a name; the hit shows whose it is
put(s, roll(HIT - .12), 0, .9)
put(s, horn(45, HIT + .1, HIT * .8, .7), 0, .28)
put(s, drum(1.1, 52), HIT, 1.8)
for note, gain in ((50, .8), (57, .7), (62, .65), (69, .4)):
    put(s, horn(note, 1.5, .05, .9), HIT, gain, (note - 59) * .03)
for i, note in enumerate((62, 69, 74)):
    put(s, pluck(note + 12, 1.3, .6), HIT + .02 + i * .06, .35, (i - 1) * .5)
save("podium", hall(s, .38, 1.8))

CALL = 2.8                            # the longest wait of all, then the champion
s = silence(CALL + 7.9)
BEAT = .30
CHORDS = {"D": (38, 50, 57, 62, 66), "G": (43, 50, 55, 62, 67), "A": (45, 52, 57, 61, 69), "Bm": (47, 54, 59, 62, 66)}
put(s, roll(CALL - .14), 0, 1.0)
for note, gain in ((33, .3), (45, .34), (52, .2)):         # the dominant, swelling underneath
    put(s, horn(note, CALL + .1, CALL * .85, .7), 0, gain)
LEAD = [(CALL, 69, .34), (CALL + BEAT * .67, 69, .2), (CALL + BEAT, 69, .34), (CALL + BEAT * 2, 74, 1.1),            # ta-ta ta taa
        (CALL + BEAT * 4.5, 73, .3), (CALL + BEAT * 5, 74, .4), (CALL + BEAT * 6, 76, 1.0),
        (CALL + BEAT * 8, 78, .55), (CALL + BEAT * 9, 76, .4), (CALL + BEAT * 10, 74, .5), (CALL + BEAT * 11, 76, .45),
        (CALL + BEAT * 12, 81, 4.4)]
for at, note, length in LEAD:
    put(s, horn(note, length + .35, .035 if length < .6 else .07, 1.25), at, .85, .12)
    put(s, horn(note - 12, length + .35, .05, .9), at, .5, -.25)
for beat, chord, beats in ((0, "D", 2), (2, "G", 2.5), (4.5, "Bm", 1.5), (6, "A", 2), (8, "Bm", 2), (10, "G", 1), (11, "A", 1), (12, "D", 12)):
    for note in CHORDS[chord]:
        put(s, horn(note, beats * BEAT + .5, .06, .75), CALL + beat * BEAT, .42 if note > 45 else .62, (note - 55) * .035)
for beat, gain in ((0, 1.3), (1, .5), (2, 1.2), (4, .4), (4.5, .5), (5, .5), (6, 1.2), (8, .9), (9, .5), (10, .9), (11, .7), (11.33, .6), (11.67, .75), (12, 2.0), (14, .7), (16, .5)):
    put(s, drum(1.1, 54), CALL + beat * BEAT, gain)
GRAND = CALL + BEAT * 12
for i in range(22):                    # the lyre sweeps up as the crown comes down
    put(s, pluck((62, 66, 69, 74, 76)[i % 5] + 12 * (i // 5) - 12 * (i // 15), 1.8, .6), GRAND + i * .045, .4, -.85 + i * .077)
for i in range(16):
    put(s, bell(int(rng.choice([86, 90, 93, 98])), 1.5), GRAND + .35 + i * .17, .085, float(rng.uniform(-.9, .9)))
save("victory", hall(s, .40, 2.4))


# ── The way to Olympus: menu, gate and altar ───────────────────────────────
s = silence(1.5)
put(s, pluck(62, 1.4, .35), 0, .7)
save("enter", hall(s, .3, 1.1))


def breath(seconds, low, high, shape):
    """Air or stone: noise between two pitches that glide."""
    n = int(seconds * RATE)
    t = np.arange(n) / n
    out, raw = np.zeros(n), rng.normal(0, 1, n)
    y = z = 0.0
    a, b = 1 - np.exp(-2 * np.pi * high(t) / RATE), 1 - np.exp(-2 * np.pi * low(t) / RATE)
    for i in range(n):
        y += a[i] * (raw[i] - y)
        z += b[i] * (y - z)
        out[i] = y - z
    return out / np.abs(out).max() * shape(t)


s = silence(4.0)                      # a bolt falls back, two leaves swing, light comes through
put(s, drum(1.1, 46), .02, 1.7)
put(s, bell(38, 1.6, ((1, 1, .6), (2.41, .6, .4), (3.9, .4, .25), (5.3, .3, .15))), .02, .55)
put(s, drum(.7, 70), .17, .6)
put(s, breath(2.3, lambda t: 40 + 30 * t, lambda t: 210 + 160 * np.sin(np.pi * t), lambda t: np.sin(np.pi * np.minimum(1, t * 1.02)) ** .8 * (.75 + .25 * np.sin(2 * np.pi * (9 * t + 3 * t * t)))), .22, .85)
for note, pan in ((45, -.3), (50, .3)):   # bronze that sings while it turns
    put(s, horn(note, 2.4, 1.1, .5), .3, .30, pan)
for i, note in enumerate((62, 66, 69, 74, 78, 81)):
    put(s, bell(note, 2.0), 1.0 + i * .11, .16, (i - 2.5) * .28)
for note, gain in ((50, .4), (57, .35), (62, .3), (66, .22)):
    put(s, horn(note, 2.4, .7, .6), 1.1, gain, (note - 58) * .04)
save("gate", hall(s, .5, 2.2))

s = silence(5.0)                      # the star gathers, then opens the way to the temple
put(s, breath(1.25, lambda t: 200 + 900 * t ** 2, lambda t: 700 + 5200 * t ** 2, lambda t: t ** 2.2 * np.minimum(1, (1 - t) * 14)), 0, .32)
for i in range(14):                    # faster and higher
    at = 1.15 * (1 - (1 - i / 14) ** 1.7)
    put(s, pluck((50, 57, 62, 66, 69)[i % 5] + 12 * (i // 5), 1.3, .55), at, .22 + i * .022, np.sin(i * 1.9) * .8)
put(s, horn(45, 1.35, 1.1, .7), 0, .4)
put(s, drum(1.4, 48), 1.22, 2.0)
for note, gain in ((38, .7), (50, .65), (57, .55), (62, .5), (66, .42), (69, .34), (74, .24)):
    put(s, horn(note, 3.3, .22, .8), 1.22, gain, (note - 57) * .03)
for i in range(20):
    put(s, bell((74, 78, 81, 86, 90, 93)[i % 6], 1.8), 1.3 + i * .085, .10 * (1 - i / 30), np.sin(i * 2.4) * .9)
save("summon", hall(s, .48, 2.4))


# ── The Library of the Muses ───────────────────────────────────────────────
s = silence(.8)
put(s, breath(.42, lambda t: 900 + 1500 * t, lambda t: 3200 + 4200 * np.sin(np.pi * t), lambda t: np.sin(np.pi * t) ** 1.6 * (.6 + .4 * np.sin(2 * np.pi * 23 * t ** 1.4))), 0, .8, -.2)
put(s, breath(.16, lambda t: 500 + 200 * t, lambda t: 2400 - 900 * t, lambda t: (1 - t) ** 2), .36, .5, .25)
save("page", hall(s, .2, .6))

s = silence(.9)
put(s, breath(.07, lambda t: 1500 + 0 * t, lambda t: 6000 + 0 * t, lambda t: (1 - t) ** 2), 0, .25)
put(s, pluck(74, .8, .55), .03, .6, -.1)
put(s, bell(86, .7), .05, .16, .1)
save("mark", hall(s, .28, .8))

s = silence(2.6)
put(s, drum(.7, 62), .0, 1.1)
put(s, breath(.12, lambda t: 200 + 0 * t, lambda t: 1500 + 0 * t, lambda t: (1 - t) ** 2), 0, .5)
for i, note in enumerate((50, 57, 62, 66, 69, 74, 78)):
    put(s, pluck(note, 2.0, .5), .16 + i * .06, .6, (i - 3) * .2)
for i, note in enumerate((81, 86, 90)):
    put(s, bell(note, 1.6), .55 + i * .09, .12, (i - 1) * .4)
save("seal", hall(s, .4, 1.6))


# ── The lobby, and the way into the game ───────────────────────────────────
s = silence(1.2)
put(s, breath(.42, lambda t: 260 + 200 * t, lambda t: 1500 + 900 * np.sin(np.pi * t), lambda t: np.sin(np.pi * t ** .55) ** 1.5), 0, .16)
put(s, pluck(57, 1.1, .35), .05, .8, -.1)
put(s, pluck(62, 1.0, .4), .11, .35, .15)
save("join", hall(s, .32, 1.0))

s = silence(1.5)
put(s, pluck(62, 1.2, .5), 0, .65, -.2)
put(s, pluck(69, 1.3, .5), .10, .75, .2)
put(s, bell(81, 1.1), .12, .13)
save("ready", hall(s, .34, 1.1))

s = silence(4.4)                      # the music sinks away underneath, so this may bloom slowly
put(s, drum(1.4, 46), 0, 1.7)
for note, gain in ((38, .5), (50, .5), (57, .45), (62, .36)):
    put(s, horn(note, 2.0, .5, .7), .05, gain, (note - 52) * .03)
for note, gain in ((43, .5), (55, .45), (59, .38), (62, .34), (67, .25)):      # up to the open chord of G ...
    put(s, horn(note, 2.6, .55, .75), 1.35, gain, (note - 57) * .03)
for i, note in enumerate((50, 57, 62, 66, 69, 74, 78, 81, 86)):                 # ... that leaves the question open
    put(s, pluck(note, 1.8, .5), 1.2 + i * .085, .36, (i - 4) * .18)
save("start", hall(s, .5, 2.2))

s = silence(.85)
put(s, drum(.6, 62), 0, 1.0)
put(s, pluck(62, .7, .5), .01, .7)
put(s, pluck(50, .7, .4), .01, .4)
save("count", hall(s, .22, .7))
