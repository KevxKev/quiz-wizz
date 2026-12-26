# The Gathering of the Muses: how it works

Accounts, a library of one's own, a fair mix of everybody's music and the Muse's Rule. What was decided and why;
the way to the live game is in [GATHERING-RELEASE.md](GATHERING-RELEASE.md).

## In one minute

| | Before | Now |
|---|---|---|
| Playing, hosting | no login | no login; signing in is optional on the phone |
| Songs | one library, one keeper | the **Grand Library** (no owner) and one private library per account |
| Choosing songs | one at a time, during the game | all of them at the start, once, in the database |
| Points | right answer 100, up to 50 for speed | the same, except: your own question gives 75, without speed |
| Special accounts | `app_admins` | none; every account is ordinary |

## Two connections in one browser

- **The TV** keeps its anonymous guest pass (`lib/supabase.ts`). A room belongs to that pass. Signing in or out on
  the same computer cannot touch it.
- **The account** has a connection of its own (`lib/account.ts`, stored under `olympus-account`). The library and a
  signed-in phone use it. An account never counts because it is signed in on the TV; only a *player* brings songs.

A player is still a row in `players` with a secret of its own. `room_players.account_id` says which account sits there;
only the database sets it, from the signed login. One account holds one seat in a room. The nickname is never an identity.

## Whose a song is

`quiz_entries.owner_id`: empty is the Grand Library, otherwise the account. The Forge writes without an account, so its
songs are Grand Library songs without any change to it. A browser can read, add, change and delete songs of its own
account only, and cannot write `owner_id`, `song_id`, `recording_mbid` or `isrcs` at all. The Grand Library cannot be
read from a browser that way.

One account looks after it from inside the game: its library page has a second shelf, *Grand Library*. The way there is
`grand_songs`, `grand_save` and `grand_remove`, which refuse everybody but the account in `grand_keeper`. That table
holds one row at most, no browser can read or write it, and the row is set by hand in the database:
`insert into public.grand_keeper (account_id) select id from auth.users where email = '…';` Hiding the shelf is only
tidiness; the refusal is in the database. Songs that are set aside (no owner, not active) are not shown there.

Deleting an account deletes its profile, its songs and its list of written questions. Games already played keep their
players, questions and points; only the link to the account goes.

## Which recording a song is

`songs` gives every recording one identity from artist and title: accents, "feat.", "Official Video", "VEVO", "2009
Remaster" and the like say nothing; "live", "remix", "acoustic", "cover" make it another recording. A game treats two
entries as **the same song** when any of these agree: identity, YouTube video, MusicBrainz id, an ISRC. Live and studio
versions are two recordings of the same *work*: they appear together only when nothing else is left. The same *question* is stricter: the same
recording **and** the same right answer.

## The Divine Mix

`start_game` draws the whole game at once into `game_songs`, which nobody can read from outside. Later changes, deletions,
departures and removals do not alter it.

| Players who bring songs | Grand Library | Their libraries |
|---|---|---|
| 0 | 100 % | – |
| 1 | 70 % | 30 % |
| 2 | 60 % | 40 % |
| 3 | 55 % | 45 % |
| 4 to 8 | 50 % | 50 % |

The personal part is shared equally between the people, not by the size of their libraries. What somebody cannot fill goes
to the others, then to the Grand Library, and the other way round. Remainders are drawn by lot. The order avoids the same
library and the same artist close together. A rematch draws again and avoids the songs of the previous game.

The TV can choose another mix in the lobby: **Grand Library Only**, or **Among Friends** (about 70 % personal). It cannot
switch anybody's library on: that is each player's own answer on their phone, for this room, until the game starts.

### No song twice

`heard_songs` remembers what was played, and when, for every TV (its guest pass, which survives MAIN MENU and other
evenings) and for every player with an account, also on somebody else's TV. A song is written down once its clip has been
played. `start_game` looks at the TV and everybody present: first what none of them knows, then by chance from the
older half of the rest, so that no fixed order or fixed group of songs comes back; never by how often. The same recording under another name, or with another question,
counts as known. The shares of the table above come first: a small personal library repeats itself sooner than the Grand
Library. Clearing the browser's data makes a TV forget; an account does not forget.

## The Muse's Rule

At the start the database notes for every song who brought it (`contributor_player_id`) and everybody who has ever
written this question (`author_ids`, from `authored_questions`, which survives changes and deletions).
For them a right answer is worth **75**: half of the most anybody can get (150), whatever their speed. A wrong one is
worth 0. Songs from the Grand Library belong to nobody: they count in full for everybody, also for whoever wrote them
before they were moved there. The points are stored with the answer (`answers.points`), and all screens and rankings add up exactly those.

## What is told to whom, and when

| | Before the reveal | After the reveal |
|---|---|---|
| Whose library a song is from | nobody | everybody, by player name |
| That the rule applies to you | nobody | you alone |
| Points of an answer | nobody | everybody |
| The coming songs | nobody | the TV alone, the next one, to load it |
| How many players bring songs | everybody, as a number | – |

## The files

- Database: `supabase/migrations/20261226100000_accounts_and_libraries.sql`, `20261226110000_divine_mix.sql`
- Accounts: `lib/account.ts`, `components/account/`, `app/account/confirm/`; emails in `supabase/templates/`
- Phone and TV: `components/phone/PhoneMusic.tsx`, `components/host/MusicPicker.tsx`
- Tests: `npm run test:accounts` (screens and emails), `npm run test:catalogue` (rights, mix, points)
- Tools: `npm run songs:ownership`, `npm run backup:songs`

## The Forge

The Forge that is running works with the new database unchanged. A version that asks only for the Grand Library, and sends
the MusicBrainz id and ISRCs along, waits on the branch `gathering-of-the-muses` of its own project. It works with the
database before and after.
