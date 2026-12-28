# AIOStreams with a Sports hub and TV guide

An unofficial build of [AIOStreams](https://github.com/Viren070/AIOStreams) that adds a Sports hub, a TV guide
made for a remote, channel arranging, and YouTube and YouTube Music with each profile's own account. Not affiliated with or supported by AIOStreams: report problems with these builds here, not there.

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

## Licence

AGPL-3.0, as AIOStreams. A build's source is the AIOStreams tag it names plus the `app` branch, at the commit in `app.txt`.
