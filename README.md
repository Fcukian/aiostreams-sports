# AIOStreams with road maps, a Sports hub and a TV guide

An unofficial build of [AIOStreams](https://github.com/Viren070/AIOStreams) for people who watch on a TV: road maps
through film and TV franchises, a Sports hub on your own channels, a TV guide made for a remote, several games at once,
and YouTube and YouTube Music with each profile's own account. Not affiliated with or supported by AIOStreams: report
problems with these builds here, not there.

**Contents:** [Road maps](#road-maps) · [Sports hub](#sports-hub) · [Multiview](#multiview) ·
[TV guide](#tv-guide) · [Your channels](#your-channels) · [YouTube and Music](#youtube-and-music) ·
[On the TV](#on-the-tv) · [Just the road maps](#just-the-road-maps) · [How it stays up to date](#how-it-stays-up-to-date) ·
[Set up](#set-up-once)

![Home on a TV, with Continue watching and a row of road maps](docs/screenshots/home.jpg)

*The screenshots are of the real app, filled with made-up games, guides, posters and videos.*

## What it adds

### Road maps

Every film and show of a franchise as a road, coloured as far as you have come.

![A road through the Marvel films and shows, with the ones watched ticked](docs/screenshots/road.jpg)

- 80 franchises with their spin-offs, from Marvel, Star Wars and Star Trek to NCIS, Yellowstone and Planet of the Apes
- Story order where there is one, release order, and others such as "Road to Secret Wars"
- Progress from each profile's own watch history, down to the season and episode
- Carries on from where you are, and passes over what you chose to skip
- What isn't out yet is on the road with its date, and counts once it is out
- A row on Home with those under way first, and a choice of which it shows

![Every franchise, with how much of each is watched](docs/screenshots/roads.jpg)

### Sports hub

Live scores and fixtures, matched to the channels you already have.

![Games on now, each with its score and the channel showing it](docs/screenshots/sports.jpg)

- Finds each game in your channels' guides, and picks the best copy: resolution first, then your country
- Follow teams, leagues and names, with your next games in a row on Home
- Reminders, which can switch the TV to the game as it starts
- Score alerts, a score pinned while you watch, and scores hidden or held back to match a delayed channel
- Tables, line-ups, top players, highlights and full replays
- Another channel can be picked for a game when the match is wrong

![A league table](docs/screenshots/tables.jpg)

### Multiview

Up to three games at once, on the TV app.

| Pick the games | Watch them |
|---|---|
| ![Picking three games](docs/screenshots/multiview-pick.jpg) | ![One large game and two small ones, with the scores beneath](docs/screenshots/multiview.jpg) |

- One main screen and two smaller, or all the same size, with sizes kept for each TV
- Sound from the main screen, and any game swapped into it with one press
- Each game takes one of your provider's connections

### TV guide

![The guide, with a preview of the channel and what each channel shows](docs/screenshots/live.jpg)

- A preview plays in the corner; press again, or hold Back, for full screen
- Goes back through what was on, and plays it where the channel keeps its programmes
- From the start, rewind and forward on those channels
- Posters for programmes through AIOMetadata, and any film or show found among your streams
- Sleep timer, last channel, favourites and reminders

### Your channels

![Arranging channels into groups](docs/screenshots/arrange.jpg)

- The copies of a channel become one, best first, and the next is tried when one doesn't play
- Regional channels stay apart
- Rename, move, hide and group them from the TV
- A quality check that plays each channel briefly and marks its real resolution and frame rate
- Whole guides from M3U and Xtream providers

### YouTube and Music

| YouTube | Music |
|---|---|
| ![YouTube with its own rows](docs/screenshots/youtube.jpg) | ![Music with quick picks](docs/screenshots/music.jpg) |

- Each profile signs in to its own account with a code on a phone
- Subscriptions, Watch later, playlists and history, and the next video plays by itself
- Liked songs, playlists, radio, charts and lyrics

### On the TV

- The rest of its franchise on a film's or show's page
- Versions this device can't play are left out, so nothing has to be converted
- Earlier seasons marked watched in one go
- Descriptions that roll by themselves, and a clock over channels
- Leaving the app closes it fully

## Just the road maps

They can be taken without the rest. They are ordinary commits on the `app` branch:

```
git clone -b app https://github.com/Fcukian/aiostreams-sports
cd aiostreams-sports
git log --oneline --grep="road map"
```

Nearly all of it is in folders of its own:

- `packages/core/src/jellyfin/roadmaps`: the lists, and working out progress
- `packages/server/src/routes/jellyfin/road-maps.ts`: what the server answers
- `packages/web/src/features/road-maps` and `packages/web/src/app/road-maps`: the pages

Picked onto plain AIOStreams, those commits conflict in the few places they are joined to the app: the two `index.ts`
files, `system.ts`, Home, the side menu, `paths.ts`, `server-info.ts` and `router.tsx`. Keep AIOStreams' side of each
and add only the road map lines. They also use four things from other commits here:

- `packages/web/src/lib/kept.ts`, the whole file
- `titlePage` in `packages/core/src/jellyfin/franchise.ts`
- `useEpisodesOf` in `packages/web/src/lib/jellyfin/queries.ts`
- `aioMetadata()`, and the third argument of `getMeta`, in `packages/core/src/main`

Posters and backdrops come from AIOMetadata. This split hasn't been built by itself, so expect to fix a line or two.

Please keep [the credits](#credits) with it.

## How it stays up to date

Every day at 04:23 UTC it takes the newest AIOStreams nightly, puts the changes of the `app` branch on top, tests the result
and publishes it. If something fails, nothing is published, the last good build stays in use, and an issue opens here.

It also follows [Nuvio + IPTV](https://github.com/homelessbrian/NuvioPlusIPTV) (GPL-3.0), whose list of leagues, team
names, replay wording, highlights channels, league networks and league logos the Sports hub uses: each build takes the latest. Its screens can't be shared, as they are
written for another kind of app, so when a release of it changes them an issue opens here with what's new.

## Set up, once

1. Install [Git](https://git-scm.com) and the [GitHub CLI](https://cli.github.com), then run `gh auth login`.
2. In this folder, run `bash setup.sh`.
3. When the first build finishes, open the repository's **Packages** and make the image public, or run
   `docker login ghcr.io` on your server.

## The server

Keep the running copy in a folder of its own, not this one: this folder's repository is public.

Back up your data folder and keep your `.env`, `SECRET_KEY` above all. In your compose file, set:

```yaml
image: ghcr.io/YOUR_GITHUB_NAME/aiostreams-sports:nightly
```

(GitHub name in lower case.) Then run `docker compose up -d`.

To update by itself, copy `update-server.sh` beside your compose file and add it to `crontab -e`:

```
30 6 * * * cd /path/to/aiostreams && bash update-server.sh >> update.log 2>&1
```

It backs up `./data` before each update and keeps the last seven. If your data is in another
folder, put `DATA=/that/folder` before `bash`, and `SERVICE=name` if your service isn't called `aiostreams`. Caches are
left out of the backups. Where only root can use Docker, add the line to `sudo crontab -e` instead. If Watchtower runs on
the server, label this container `com.centurylinklabs.watchtower.enable=false`, or it updates without a backup. A database outside it, such as Postgres, needs its own backup.

### Going back

Each build also has a dated tag, such as `:2026.12.25.2149-nightly`. Put that in the compose file, restore the backup
made before the update, and start it again. Restore both: a newer version may have changed the database.

## The Windows app

Uninstall the official AIOStreams app, then run `aiostreams-desktop-win-x64-nightly.exe` from the repository's
**Windows app** release, or unpack the zip beside it. It isn't signed, so Windows asks first: **More info**, then
**Run anyway**. It updates from this repository. The download buttons on the server's configuration page point here too.

## The TV app

Uninstall the official AIOStreams app, then install the APK from the **android-nightly** release here. It then finds
its own updates in this repository, a week apart unless the changes did or a build was started by hand, as each
asks to be installed. The signing key made by `setup.sh` is what lets it update, so keep a copy of
`release.keystore` and `keystore-password.txt`.

## Changing something

The `app` branch is AIOStreams with the changes as ordinary commits on top. Commit there and push it, then on `main`
run `scripts/save.sh` and push `app.txt`, which builds it. To undo a change, put the commit before it in `app.txt`.

## Credits

- [AIOStreams](https://github.com/Viren070/AIOStreams) by Viren070, which all of this is built on (AGPL-3.0)
- [Doomsday](https://github.com/tjklint/jellyfin-doomsday) by tjklint, for 33 of the road maps' watch orders (GPL-3.0)
- [Kometa](https://github.com/Kometa-Team/Kometa), for many of the TV families (MIT)
- [game-icons.net](https://game-icons.net) by Lorc, Delapouite and contributors, for the franchises' emblems
  ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/))
- [Nuvio + IPTV](https://github.com/homelessbrian/NuvioPlusIPTV), for the Sports hub's league data (GPL-3.0)

Film, show, team and channel names belong to their owners.

## Licence

AGPL-3.0, as AIOStreams. A build's source is the AIOStreams tag it names plus the `app` branch, at the commit in `app.txt`.
