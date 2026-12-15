# KontraBand

Your private art and music studio. It replaces Midjourney, Suno and Higgsfield for your own use. Only you can sign in.

It lives at https://kingjordanapps.com/kontraband on your AppHub server, next to Reel Quick. It uses the same domain, so nothing changes in Cloudflare.

## What it does

- **Art:** make pictures from a prompt with Nano Banana Pro (best) or Flux 2 (fast and cheap). Add up to 8 reference pictures. Upscale any picture 2x or 4x.
- **Music:** make beats (instrumentals) and songs from your own lyrics with Mureka. Pick male, female or your own cloned voice.
- **Stems:** split any song or beat into vocals, drums, bass, guitar, piano and other.
- **Voice:** clone your singing voice once (about $3.50), then use it on songs. It works with Mureka songs only.
- **Library:** everything you make is saved. Search it, favorite it, download it.
- **Import:** bring in your old Midjourney pictures, Suno songs and Higgsfield files from your hard drive. Files already in KontraBand are skipped, so you can run an import twice safely.

## What things cost (paid to fal, listed prices Dec 2026)

| What | About |
|---|---|
| Picture, Pro 1K or 2K | 15¢ each |
| Picture, Pro 4K | 30¢ each |
| Picture, Fast | 1.5¢ each |
| Upscale | 3¢ per megapixel of the bigger picture |
| Beat, Best / Cheaper | 15¢ / 4.5¢ |
| Song from your lyrics, Best / Cheaper | 15¢ / 4.5¢ |
| Song with no lyrics (AI writes them), Best / Cheaper | 50¢ / 30¢ |
| Stems | about 0.07¢ per second of song |
| Clone your voice | about $3.50, one time |

The app shows the price on every button before you press it, and the top of the screen shows your fal balance and what you spent this month.

## Install on the AppHub server

You need your Windows PowerShell and the AppHub server password.

**1. Connect to the server.** In PowerShell type this and press Enter, then type the server password:

```
ssh root@2.28.76.227
```

**2. Copy the code onto the server.** Type these one at a time:

```
cd /opt
```

```
git clone https://github.com/Stonez215/kontraband.git
```

GitHub asks for your user name and a token, the same way it did for Reel Quick.

**3. Run the setup.**

```
cd /opt/kontraband
```

```
sh setup.sh
```

It asks you to pick a KontraBand password (you will not see it as you type). It looks for your fal key in Reel Quick's settings and uses the same one. If it can't find it, it asks you to type it.

**4. Check it works.** In your browser open https://kingjordanapps.com/kontraband and sign in with the password from step 3.

**5. Put it on your phone.** On your Android phone open https://kingjordanapps.com/kontraband in Chrome, sign in, tap the three dots at the top right, then tap **Add to Home screen** (on some phones it says **Install app**).

## Updating later

```
cd /opt/kontraband
```

```
git pull
```

```
docker compose up -d --build
```

## Settings

All settings live in `/opt/kontraband/.env`. To change one, type `nano .env` in `/opt/kontraband`, change it, press **Ctrl+O**, **Enter**, **Ctrl+X**, then run `docker compose up -d`.

Your files live in `/opt/kontraband/data`. Hetzner's daily backups cover them. That folder takes space on the server's disk, and the Import tab shows how much is free.

## Good to know

- Files over 95 MB can't be imported, because Cloudflare refuses uploads over 100 MB.
- If the app restarts while something is being made, that job shows as failed. Make it again.
- fal sometimes turns a prompt down for content reasons. The job says so. Change the wording and try again.
