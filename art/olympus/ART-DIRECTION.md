# Celestial Olympus: art direction

The look of Olympus Night, set by the TV lobby. Use it as the reference when designing the other screens.

**In one sentence:** a divine music competition in a marble sanctuary floating above the clouds, under a night that glows.

## Direction

Olympus is a real place seen from one low, ceremonial viewpoint, not a backdrop behind panels. Everything rests on one contrast: **cool moonlight on pale marble, warm divine light from inside**. Cool means waiting; warm means alive, ready or chosen.

## Board

| | Rule |
|---|---|
| **Mood** | Luminous, calm, sacred, slightly theatrical. Never gloomy, never a casino, never sci-fi. |
| **Night** | Midnight `#060a24` → indigo `#121b48` → silver-blue mist `#2a3c78` at the horizon; violet only in the nebula. |
| **Marble** | Pale and moonlit, faint veins. It carries most of the picture. |
| **Gold** | `#e9bd62`. Sacred ornament, readiness and the main action only. If everything is gold, nothing is. |
| **Celestial blue** | `#6fb4ff`. Present but waiting: joined players, constellations. |
| **Materials** | Veined marble, dark weathered rock, brushed gold, living flame, thin lines of light, cloud. |
| **Motifs** | The lyre (logo, pediment, constellation), moon with astrolabe rings, meander, laurel, braziers, the glowing stair, floating islets. |
| **Lighting** | Moon key from the upper left, warm glow from the doorway. Only flames, the doorway, the path and the stars may bloom. |
| **Motion** | Slow and eased. When the game opens, the camera flies once round Olympus (15 seconds) to the main menu; everywhere else it only drifts at rest; it never turns sharply. Only the shadow gods move fast. A strong movement always means that something happened in the game. |
| **Interface** | Night-blue plates, thin double gold line, Greek-key corners, square edges. Cinzel for the name, code and numbers; Plus Jakarta Sans for everything people must read. |
| **Text size** | Sized with the TV through `--u` (1/1600 of the width or 1/900 of the height). Aim for 16u and up; the only smaller text is the READY line, which colour and flame repeat. |

## Players are flames

| State | Flame | Also shown by |
|---|---|---|
| Empty place | Cold bowl | "5 / 8" in the dock |
| Joined | Lights in celestial blue | Name, "NOT READY" |
| Ready | Turns gold, with a laurel and a beam | Name, "READY ✓" |
| Everyone ready | The doorway and stair flare, START GAME pulses | "8 of 8 ready" |

Colour is never the only signal. Players beyond eight appear as name tags above the dock.

## The Gateway to Olympus

Main menu, Divine Gate and room creation. They are one place: a line of light runs from the Divine Gate over the altar to the sanctuary of the lobby, and the camera really travels along it. The world is loaded once and goes on across page changes, and so does the song.

**ENTER OLYMPUS.** The first thing anyone sees is the first picture of the opening flight, as a still, with the title and ENTER OLYMPUS. Behind it the real world gets ready and quietly takes the still's place: same view, nothing moves. The click starts the flight and the song's first bar together. Pressed too early, it says OLYMPUS AWAKENS and opens by itself. In the same browser session it appears once; after that the menu is simply there. The stills (`opening.webp`, `menu.webp`, and `harbour.webp` for `/join`) are painted by the game itself: run `make_opening_art.mjs` after any change to the world, or the picture will jump.

**The main menu.** The whole realm under a great moon. Each choice is a place, with a sign standing at it:

| Choice | Place | Its light | When highlighted | When chosen |
|---|---|---|---|---|
| HOST A GAME | The sanctuary, largest and brightest | Gold | The camera leans in, the sign lights up | Flight through the opening gate to the altar |
| JOIN A GAME | The harbour, a round temple with a beacon, and Athena on its landing | Blue | Beacon and marble brighten | The camera glides down to the landing; the code and the name are asked for beside the view |
| LIBRARY OF THE MUSES | A domed library behind a second gate; nothing stands on the dome | Violet and gold | Its doors open a crack, the marble brightens | To the golden doors, and through them into the library |

The signs are ordinary links: mouse, touch, Tab, arrow keys and Enter all work.

**The Divine Gate** opens by itself.

- **Hosting** never asks for a password. The gate opens by itself as soon as the TV has its invisible pass. It stays closed, with the reason and TRY AGAIN, only when the game server cannot be reached.
- **The library** belongs to its keeper. Everybody else stops at its closed doors, before a bronze panel: UNDER CONSTRUCTION (`VaultDoor.tsx`). All four corners carry the same bronze grapes; those in the **upper left** turn the panel round to a username and password. Then the panel rises, the doors open and the camera goes in. It stays open until LOCK or until the tab is closed (`lib/vault.ts`). The database checks the same account, so the panel is not the only lock. Nothing hints at the grapes: no pointer, no outline, no Tab stop. The way out is the large gold BACK TO MAIN MENU below the panel.

**The Summoning.** Golden rings turn around a light on the altar. CREATE ROOM speeds them up; when the room exists, the light leaps to the sanctuary and the camera follows it into the lobby. If creating fails, the altar calms down and the message appears. A TV that still has a room goes straight to its lobby.

**Reduced motion:** no flights; the next place is simply there. **Phones:** the menu is flat, silent and loads nothing of the 3D world.

**Sounds:** three from `build_sounds.py`, all in D: choosing (one soft string, quieter than the music), the gate, the summoning. Dionysos After Dark starts with the first click or key when the browser blocks it before.

## The party: five shadow gods

Pure black figures, in the spirit of Greek vase painting: sculpted bodies with simulated cloth, moved by motion capture of real dancers. Each has its own outline and its own dance. Five is the maximum.

| God | Recognised by | Place | Dance |
|---|---|---|---|
| Zeus | Broad shoulders, laurel wreath, beard, thunderbolt that floats around him | The glowing doorway | Medley: the Swim (the thunderbolt flies into his raised fist), the Twist, the Cabbage Patch, free steps |
| Poseidon | Trident, crown of pearls | Left end of the colonnade in the main menu, right end for the Summoning and the lobby | Charleston; skips when he changes sides |
| Dionysus | Belly, vine wreath, cup | Right islet | The Twist |
| Athena | Crested helmet, long dress | Always on the landing of the harbour, wherever that is (see "The travelling harbour") | Whirling dance |
| Hermes | Winged hat and ankles | Right islet | Russian squat kicks |

**Poseidon changes sides.** When the camera sets off he turns and skips along the colonnade towards the back of the temple; the steps are a recording of their own (`skip` in `build_gods.py`) and follow the ground he covers, so his feet do not slide. He crosses over while the gate's marble hides both places, and comes skipping round to his place, where the dance takes over, as the camera comes to rest (`Poseidon` in `Sanctuary.tsx`, `hides` in `unseen.ts`). The same happens the other way round.

**A thin edge of moonlight** follows each figure where it turns towards the moon. The rest stays black; it must never look like a lit statue.

In the temple they dance on the roof during the opening only, so the great frame has the room it needs. Dionysus, Zeus and Poseidon return for the first five seconds of a Worthy song. They gather from glowing embers and scatter into them on the spot; they never sink through the marble or the video.

They are decoration and never carry information. Their dances do not follow the music.

**Rebuild one:** the first lines of `build_gods.py` give the command.

**Sources, both free to use in the game:** bodies from Blender Studio's Human Base Meshes (CC0); dances from the Carnegie Mellon motion capture database, mocap.cs.cmu.edu (created with funding from NSF EIA-0196217; the motion data itself may not be sold).

## The Temple of Dionysus

Where every question is played: an open-air marble theatre behind the lobby's doorway, under the same moon.

**The opening** happens once, at the start of a game, and lasts 12 seconds on the database clock. Question time starts after it.

| Seconds | What happens |
|---|---|
| 0 – 4.6 | The camera climbs the stair and enters the light of the doorway; the music fades |
| 4.6 – 9 | The theatre appears, with its name; the camera comes down to the stage |
| 9 – 12 | 3, 2, 1 in the great frame, in silence |

Later rounds have a one-second introduction. With reduced motion, the camera is already in place.

**The question.** The stage front holds everything: the question on the lintel, the clip in the great frame, who answered on the left, the time on the right, the four answers below.

- A player's grapes ripen from outline to violet when their answer is in. This never shows which answer.
- The picture stays hidden until the clip plays, so YouTube cannot show its title. In sound-only rounds, golden rings fill the frame.
- Violet belongs to Dionysus: grapes, curtains and the sky inside the frame. Answer letters keep the colours of the phones.

**The alignment rule.** The stage front is one flat plane. 50u on the page is 1 unit in the model, and the centre of the screen is at height 9. The lens keeps this plane still while the camera drifts, so text and video always sit exactly on the marble. When you move a panel, change `build_theatre.py`, `THEATRE` in `layout.ts` and `TvTemple.module.css` together.

**The reveal (15 seconds).** Nothing is replaced: the same temple answers. The song goes on from where it is, in the same player: no jump, nothing loads again. (Only after a refresh of the TV does it start again at the first second of its clip.)

| Seconds | What happens |
|---|---|
| 0.1 | The right panel turns to gold with a check mark and lights the marble; the others fall into shadow. The lintel names the song |
| 0.5 – 1.7 | The camera moves a little to the right; the marble tablet with the standings comes down from the sky. Signs show who was right, wrong or silent |
| 2.0 | Points are added and counted |
| 3.2 | Players change places. The leader's plate is gold, with a crown |

- On the left, Dionysus's chalice fills with every Worthy vote, and the flames grow with it. The time left stands below it.
- The tablet shows 16 players at most, and says so when there are more. There is no separate scoreboard.

**The gods have spoken (Worthy).** The song plays from its first second; the celebration runs around it and delays nothing.

| Seconds | What happens |
|---|---|
| 0 – 3.4 | A burst of gold and violet; the camera shows the whole temple with rays, celestial rings, violet flames and dancers, and the title |
| 3.4 – 5.5 | The camera goes to the video; title and dancers leave |
| Until the end | The video fills most of the screen. Only embers, flames and rings move, beside and behind it. CONTINUE stays |

After a refresh, each phase appears in the state it should have reached. With reduced motion there is no travel, burst or embers.

**Sounds.** Original effects, all in D, made by `build_sounds.py`: reveal, places changing, vote (each one higher), Worthy, and for the results a drum roll per block and the victory fanfare. The lobby adds a warm string when a player joins and two when one is ready, higher with each player; then a cue for START GAME and one for three, two, one. How loud each is stands in one table (`LOUD`). While a clip runs they drop to a whisper (`stage-sounds.ts`). SOUND, in the main menu and in the PLAYERS drawer, sets music and effects separately and is remembered on that computer (`lib/sound.ts`). Phones stay silent.

## The Hall of Champions

The results: an open marble colonnade at the summit, where a dark moon stands in front of the sun. It has its own light. The hall waits in the blue of the night; when the champion is known, the corona opens and turns everything to gold.

**Players are flames, to the end.** On the podium burn the flames of the first three: gold and tall for the champion, silver-blue for the second, a small ember for the third.

| Seconds after the last round | What happens (three or more players) |
|---|---|
| 0 – 4.7 | The last song has faded. The camera rises from the temple into the stars, and comes down in the hall. No flash of light |
| 4.7, 6.5 | THIRD PLACE: a block rises without a name, to a drum roll; then its flame, name and points |
| 8.1, 9.9 | After a pause, SECOND PLACE in the same way |
| 11.6, 14.4 | AND THE CHAMPION IS: the longest roll, the night deepens; then the flame lights, the eclipse turns to gold, the fanfare begins |
| 15.9 | The camera draws back; both steles rise with the full ranking and the votes |
| 18 | The golden laurel crown lands around the flame |
| After that | Dionysos After Dark comes back, slowly |

- Suspense comes from waiting: a block always stands there without its name first. Golden laurel leaves fall the whole time, and that is all the confetti there is.
- With two players or one, the missing blocks and their part of the ceremony are left out. With nobody, the hall stays in its night: NO WINNER.
- PLAY AGAIN and MAIN MENU are there from the first moment. SKIP CEREMONY shows the final state at once.
- Up to 16 players, the right stele lists everyone. From 17 on it starts with the fourth, because the podium shows the first three; from 21 on it changes pages every seven seconds. The steles rise only as high as they need.
- Equal scores keep the order of the game (faster right answers). When that decides the champion, the podium says so.
- Every vote for another game makes the champion's flame leap.
- All five gods dance on top of the colonnade: Dionysus and Zeus on the left, Poseidon, Athena and Hermes on the right, beside the champion's name and never over it.
- **PLAY AGAIN** rises into the stars and comes down to the Temple of Dionysus. **BACK TO THE LOBBY** rises into the same stars and comes down to the great temple.

The alignment rule is the same as in the temple: change `build_hall.py`, `HALL` in `layout.ts` and `TvHall.module.css` together. The timings are in `ceremony()` in `lib/ceremony.ts`; the fanfare in `build_sounds.py` follows them.

## The Celestial Companion

The phone is the player's divine instrument; the television is the world. The phone never competes with it: no 3D, no sound, no information before the TV shows it.

- **One world behind, one screen in front.** `PhoneStage` keeps the place (gate, temple, theatre, hall) while screens change; each screen names its place through `PhoneShell`. The places are still pictures of the game's own 3D scenes. The only live drawing is the player's flame, which uses the TV's flame shader on one small surface.
- **The flame is the player.** Blue while waiting, gold when ready, as on the TV. It stands at the same height in both states: text that comes or goes never moves it.
- **Answering comes first.** Four large plates in their fixed colours, at the bottom, under the thumb. The answer is sent on the tap itself; no animation comes before it. The ring lasts as long as the round really does. A locked answer never hints at being right.
- **The ceremony is the TV's secret.** TV and phones read the same moment from the database (`phase_started_at`) and the same timetable (`lib/ceremony.ts`). Phones name the champion 0.4 seconds later. Until a phone has measured the database's clock, it says nothing. SKIP CEREMONY on the TV moves the shared moment, so phones follow. Only the winner's phone says CHAMPION OF OLYMPUS; every other phone shows its own name and place, and who won in one small line.
- **Vibration** (`lib/haptics.ts`): only where the browser has it, which excludes iPhones. The switch at the top right is hidden where it would do nothing.
- **Sizes** follow the screen (`--s`). Needs iOS 16 or Chrome 111, or newer. Sideways phones get two columns.
- **Reduced motion** stops every decoration, but not the countdown ring, which is information.

New artwork: `build_phone.py` renders the brazier, chalice and laurel; `make_phone_art.mjs` photographs the places from `/preview` and compresses everything into `public/olympus/phone/` (about 550 KB in all).

## The Library of the Muses and the Scriptorium

One quiet hall for the host's work. The Library (`/entries`) is where songs are found; the Scriptorium (`/submit`, and `/submit?edit=…`) is its writing desk. Here reading comes before ornament.

- **On a computer it is a real place.** `build_muses.py` builds the interior behind the treasury's doors: a nave with shelves, a round hall with a golden lyre under a night-blue dome, three great windows with the real Olympus outside, and the Scriptorium's desk in a bay of its own that looks at the great temple. `library_plan.py` has the measures that inside and outside share, so windows, dome and doors are the same from both sides. Between shelves and desk the camera only turns and takes a few steps (at most 1.7 s), and the page never waits for it.
- **It is loaded only when somebody goes there** (3.3 MB), and drawn only while its doors are open. At rest it is drawn 24 times a second.
- **Pictures for phones, the 2D version and the first moment of a direct visit:** `make_library_art.mjs` photographs the 3D library, wide and tall, into `public/olympus/library/`. Run it again after any change to the hall.
- **One place, two rooms.** `app/(treasury)/layout.tsx` keeps the hall while the page changes, so going from one to the other is a short glide. Search, selection, scroll position and unsaved work are kept while the tab is open. Only the keeper signs in, at the doors.
- **Browsing is dense.** Compact rows with picture, title, artist, mode and category. The chosen song opens beside the list on wide screens and as a sheet on phones.
- **Writing has three parts:** I the video, II the song, III the question. The correct answer is a gold plate with the word CORRECT, never colour alone.
- **The database has the last word.** Only songs that failed to reach it are shown from the browser, marked "Only in this browser".
- **Sound:** a page, a mark and a seal, short and quiet. Never while a clip plays, never on phones, and they follow the shared audio settings.

## Moving through the world

- **The game opens with one flight round all of Olympus:** from the dancers' islet behind the temple, past the vault and the altar, over the Divine Gate to the main menu (`PANORAMA` in `CameraRig.tsx`). It plays once per browser session, after ENTER OLYMPUS, never on the way back. After a game, BACK TO THE LOBBY flies the same round once more, from the stars to the lobby (`planReturn`); its panels wait until the camera has landed. Any click or key takes the camera to its goal in two to three seconds.
- **No sound when a destination of the menu is highlighted;** only choosing one is heard.
- **One floor.** The forecourt with its star belongs to the sanctuary, so it is the same on arrival and in the lobby. Nothing in view may appear or vanish when a flight ends.
- **Every flight is one movement** (`flight.ts`). The way and the direction of view are rounded off beforehand, and time runs by how much the picture changes, so the camera never jerks or hurries a turn. A flight that gets a new destination keeps its momentum. Fly straight to where the next page leads: from HOST A GAME the camera goes directly through the gate to the altar.
- **Moves begin and end at rest:** `smootherstep`, not `smoothstep`. Anything heavy waits until `camera.userData.flying` is false.
- **Turning:** use `mixTurn`, never `slerpQuaternions` with the same object as input and output; that one silently does not turn and ends in a jump.
- **The gate** stays open until the camera is through. Names and panels appear only when the camera is nearly there.
- **The travelling islands.** There is one Athena, on one harbour: on the left in the main menu, on the right of the temple in the Summoning and the lobby. The islet of Dionysus and Hermes takes the other side. Nobody may see them change places, so nothing goes by the clock: `unseen.ts` works out what the camera can see past the gate's marble and through its open doors, and an island leaves or appears only where nobody can see it. After the gate one only sees it come to rest, never arrive from far. On the way in the harbour uses a trick of the cinema: it already stands at its new place, hidden by the gate, while the old one slips out of the picture on the left.
- **What does not belong to the lobby floats away** (`floatAway` in `Realm.tsx`): the library and the far islets drift out of the picture while the camera arrives, and are no longer drawn only after that. They come back the same way.
- **No mist in an open doorway.** Behind the Divine Gate one sees what is really there; the library's light returns only when its doors are closed.
- **Every change of place has its own way:** doors for the gate and the library, stars between the temple, the theatre and the hall (all places share one sky), clouds only for what is far apart. No plain colour, no flash. A page's panels come when the camera is nearly there (`lib/camera-place.ts`), or at once on a click or key.
- **Backwards is a journey, too.** MAIN MENU in the lobby, the browser's Back and Forward, and turning round halfway all lead through the same gates. Leaving closes the room and its game, so the TV always asks first (`lib/back-guard.ts`); HOST A GAME then leads to the altar again. A refresh or a closed tab keeps the room.
- **From round to round** the video sinks into the dark of its frame, a golden ring opens there with the number of the round, and the answer panels turn to the new answers. All of it fits into the second there always was.
- **After a refresh** the temple shows the running game at once and asks for one touch, in its own words, for the sound (`TvResume.tsx`). The clock is the database's and never waits.
- **Joining on a computer** happens at the harbour (`TvHarbour.tsx`). Whoever opens `/join` directly gets the same view as a picture, without 3D; phones keep their own.
- **Nothing is shown for the first time during a flight.** While the menu loads or rests, everything is drawn once unseen (`backstage.ts` for the 3D world, `Rehearsals.tsx` for text and panels, one after the other). The theatre is prepared while the camera rests at the altar.

## Speed and quality

- **Three levels** (`lib/quality.ts`): High (up to 2560 × 1440 pixels), Medium (1920 × 1080) and Low (1280 × 720, light pictures at half width, gods moving with every second picture). All keep every building, god and flame; text is always as sharp as the screen. Without a graphics card the flat version appears by itself.
- **Automatic** starts with a guess and changes only after five bad seconds. If a lower level does not help, the better one returns. The host can choose by hand: GRAPHICS in the main menu and in the PLAYERS list.
- **Baked light is KTX2.** The originals are in `art/olympus/light/`; after baking, run `pack_light.mjs` **at once**: a new model with the old light looks as if it were covered in tar. The marble stays an ordinary picture, for its fine veins.
- **One of everything:** `textures.ts` and `stone.ts` share pictures and materials. A new material costs a shader and a pause; reuse one.
- **Whatever nobody sees rests:** hidden places and gods outside the view are not calculated.

## Why it works for the game

- **It supports play.** The scene is the room's status: a glance shows who is in, who is ready and when to start.
- **It stays readable.** The left third is quiet sky reserved for joining. Plates are dark behind light text. The camera moves too little to disturb reading.
- **It is reusable.** The sanctuary, flames, sky and frame are separate pieces, and one place can hold every phase of the game.

## Working on it

- **See it without a game:** `npm run dev`, then `/preview` (buttons at the top, or `/preview?players=8&ready=3`). For the gateway: `/preview?arrival=menu`, `gate`, `problem`, `altar` or `lobby`. For the temple: `/preview?phase=opening` or `/preview?phase=question&mode=audio-only&players=8&answered=3`. For the reveal: `/preview?phase=reveal&players=8&votes=2`, with `&case=ties`, `nobody right`, `nobody answered` or `first round`, and `&text=long`. For the celebration: `/preview?phase=worthy`. For the results: `/preview?phase=hall&players=8&votes=3`, with `&finish=tie for first`, `all equal` or `no points`.
- **See the phone:** `/preview`, button "Phones", or `/preview/phone` on a real phone. Any state directly: `/preview/phone?state=question`, with `join`, `lobby`, `opening`, `intro`, `question`, `reveal`, `worthy`, `hall`, `standings`, `loading`, `expired` or `offline`. Extras: `&ready`, `&picked=B`, `&answer=wrong`, `&voted`, `&after=30&place=2&players=8&tie`, `&text=long`, `&bare`.
- **Rooms and players on phones:** `/preview/phone?state=taken`, `already`, `waiting`, `removed` or `notice`.
- **See the Library and the Scriptorium:** `/preview`, buttons "Library" and "Scriptorium", with invented songs and nothing saved. Directly: `/preview/treasury?room=library&songs=300` or `?room=scriptorium&edit=song-3`, with `&case=loading`, `empty`, `unreachable` or `refused`.
- **Test song administration:** `npm run test:songs`, on the local database only. Never at the same time as `npm run test:game`: they share the same songs.
- **2D version:** add `?scene=off`. It is also used automatically when 3D is missing or fails. Reduced-motion settings stop the camera.
- **Test the opening and the graphics levels:** `npm run test:graphics`, best on a production build.
- **Test every way through the world, there and back:** `npm run test:world`, on the local database.
- **Change the model or its baked light:** edit `build_gateway.py`, `build_muses.py`, `build_sanctuary.py`, `build_theatre.py`, `build_tablet.py` or `build_hall.py`; their first lines give the command. `kit.py` holds the pieces they share. Keep `components/olympus3d/layout.ts` in step.
- **Code:** `components/host/WorldStage.tsx` (keeps the one 3D world alive across pages), `TvWorld.tsx` (the world behind all TV screens), `TvMenu.tsx`, `TvGate.tsx`, `TvSummoning.tsx`, `TvLobby.tsx`, `TvTemple.tsx`, `TvReveal.tsx` and `TvHall.tsx` (interface), `components/olympus3d/` (3D), `components/phone/` (phones). None of them touches game logic.
- **Real YouTube playback** works in a normal browser (confirmed by hand in December 2026). YouTube does not send video to automated browsers, so the automated test plays with a stand-in. It proves that the game gives the player the right orders, not that a given clip still plays.

## Confirmed decisions (24 December 2026)

1. **At most 8 players** in a room: a party game, one flame for each. Done (first 24, then 8).
2. **ENTER OLYMPUS:** a first click before the opening flight, so that its music may play. Done.
3. **Only the host removes a player**, by hand. Nobody is removed or left out for being inactive. Done.
4. **The song administration is called LIBRARY OF THE MUSES** everywhere, also in the main menu. Done.
5. **The Worthy celebration after seven rounds without one stays.**
6. **The gods get a subtle moonlit outline** and stay mysterious silhouettes. Done.
7. **A real, light 3D Library of the Muses.** Done.
8. **One Athena:** her harbour travels with the camera. Nothing stands on the library's dome. Done.
9. **No username or password to play.** The library alone asks its keeper, behind the bronze panel (user's decision, 24 December 2026). Done.

## The host's desk

The host's controls (`HostDesk.tsx`) stay out of the show: one quiet PLAYERS button at the bottom left, in every part of the game. Nothing serious happens without a question, and the first, golden button always leaves everything as it is. Whoever lost their phone shows a two-digit number; the TV shows the same number beside LET IN and REFUSE. Messages say what happens to the game, never why in technical terms.

## Still to do

The release: `docs/GO-LIVE.md`. Everything else is a possible later update.
