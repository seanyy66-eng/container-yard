# Dylan's Shipment Yard 6-7

A browser first-person shooter with bots, online 1v1 and free-for-all rooms, loot boxes and an admin panel.

```
container-yard/
├── client/            ← the game (deploy this folder to Vercel)
│   ├── index.html
│   ├── shared.js      ← weapons, map and hit maths used by client AND server
│   └── config.js      ← put your game server address here
├── server/
│   └── server.js      ← multiplayer server (deploy the repo to Railway)
└── package.json       ← tells Railway how to start the server
```

The game page and the multiplayer server are hosted separately:

- **Vercel** hosts the game page (free).
- **Railway** runs the always-on multiplayer server. Players stay connected for the whole match, and everyone in a room is on the same server.

---

## 1. Put the project on GitHub

1. Create a new repository on GitHub, for example `container-yard`.
2. Upload everything in this folder (or `git push` it).
   Don't upload `node_modules` (the `.gitignore` already skips it).

## 2. Deploy the multiplayer server on Railway

1. Go to [railway.com/new](https://railway.com/new) and sign in with GitHub.
2. Choose **Deploy from GitHub repo** and pick `container-yard`.
   Railway finds `package.json` at the top of the repo and runs `npm start`. You don't need to change any settings.
3. When the deploy finishes, open the service → **Settings → Networking → Generate Domain**.
4. Copy the address it gives you, e.g. `https://container-yard-production.up.railway.app`.
   Open it in a browser. You should see "Dylan's Shipment Yard 6-7 game server is running."

Optional: under **Variables**, add `CLIENT_ORIGIN` = your Vercel address (step 3). Then only your game site can connect.

## 3. Point the game at your server

Edit `client/config.js`:

```js
window.CY_SERVER_URL = "https://container-yard-production.up.railway.app";
```

Commit and push.

## 4. Deploy the game on Vercel

1. Go to [vercel.com/new](https://vercel.com/new) and import the same GitHub repo.
2. Set **Root Directory** to `client`.
3. Leave the framework preset as **Other**. There's no build command.
4. Click **Deploy**. You get a link like `https://container-yard.vercel.app`.

From now on, every push to GitHub redeploys both automatically.

## 5. Play a 1v1

1. Open your Vercel link → **Play online** → enter your name → **Create room**.
2. Send the 4-letter code to your opponent. They open the same link → **Play online** → enter the code → **Join**.
3. As the room creator you're the admin. Set kills to win and time, then press **Start match**.
4. Use **Admin panel** (or Esc → Admin panel during the match) to set loadouts, give weapons, control loot and pickups, heal or kick players, and set your own powers.

---

## Run everything on your own computer

```bash
npm install
npm start                 # server on http://localhost:3000
```

Then open `client/index.html` in your browser. On `localhost` it connects to `http://localhost:3000` automatically.
To test a 1v1 alone, open a second browser window and join your own room.

## How the multiplayer works

- Rooms have 4-letter codes. **1v1** rooms hold 2 players, and **free-for-all** rooms hold up to 8.
- The server owns health, damage, kills, ammo, loot boxes, weapon pickups, health packs, grenades and the match timer.
- Every shot is re-checked on the server against the map and the target's position at the moment the shooter saw them (lag compensation).
  This stops players giving themselves damage or ammo.
- Movement is checked for speed so players can't teleport. Admin speed powers and dashes are allowed for.
- The room admin is the player who created the room. If they leave, the next player becomes admin.
- Admin powers (health, god mode, damage, fire rate, abilities) apply only to the admin and are enforced by the server.
- Bots are offline-only for now. Online matches are players only.

## Costs

- Vercel: the free Hobby plan is enough for the game page.
- Railway: new accounts get a free trial credit. After that, the Hobby plan is $5/month and includes $5 of usage, which comfortably covers a small game server.
  There's also a free plan where the server sleeps when no one is playing, so the first connection takes a few seconds longer.
