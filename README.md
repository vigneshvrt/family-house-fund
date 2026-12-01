# House Fund — Netlify setup

A shared house-construction fund tracker for Vignesh, Appa (Venkatesh) and Gowtham.
English / Tamil, works in Chrome on phones and laptops. Data is saved free in **Netlify Blobs**.
Each person signs in with their **own PIN**, and every change is recorded in the Activity log with their name and time.

## What's in this folder

| Path | What it is |
|---|---|
| `public/index.html` | The app screen |
| `netlify/functions/api.mjs` | The server function (runs on Netlify) |
| `netlify/lib/core.mjs` | Server logic: PIN check, saving, activity log |
| `netlify.toml` | Netlify settings |
| `package.json` | The one library the server needs (`@netlify/blobs`) |

## One-time setup (about 15 minutes)

1. **Install Node.js** (the "LTS" version) from https://nodejs.org.
2. **Unzip** this folder and open a terminal inside it.
   - Windows: right-click the folder → *Open in Terminal*.
   - Mac: right-click the folder → *New Terminal at Folder*.
3. Install the library:
   ```
   npm install
   ```
4. Sign in to Netlify. A browser window opens; sign up free if you don't have an account.
   ```
   npx netlify-cli login
   ```
5. Create the site and publish it:
   ```
   npx netlify-cli deploy --prod
   ```
   When asked, choose **Create & configure a new project**, pick your team, and give it a name
   (e.g. `vv-house-fund`). Your app will be at `https://vv-house-fund.netlify.app`.
6. **Set the three PINs.** Use 6 digits or more, and a different one for each person:
   ```
   npx netlify-cli env:set PIN_VIGNESH 482913
   npx netlify-cli env:set PIN_VENKATESH 730158
   npx netlify-cli env:set PIN_GOWTHAM 915264
   ```
   (Or in the Netlify website: your project → *Project configuration* → *Environment variables*.)
7. **Publish once more** so the server picks up the PINs:
   ```
   npx netlify-cli deploy --prod
   ```
8. Open the link, choose your name, enter your PIN. The people, pledges and categories are created
   automatically on first use.

## Sharing with Appa and Gowtham

- Send them the link, and tell each one **their own PIN** privately (in person or a phone call is best).
- On the phone: open the link in Chrome → ⋮ menu → **Add to Home screen**. It then opens like an app.
- They stay signed in on that phone until they tap **Sign out**.

## Good to know

- **Wrong PINs:** after 5 wrong tries, that person is locked out for 5 minutes.
- **Change a PIN:** run the `env:set` command again with the new PIN, then `npx netlify-cli deploy --prod`.
- **Updating the app later:** change the files and run `npx netlify-cli deploy --prod`. Your saved data is kept;
  it lives in Netlify Blobs, separate from the app files.
- **Several people saving at once** is handled safely; nobody's entry overwrites another's.
- **Refreshing:** the app reloads the latest data every 30 seconds and whenever you come back to it.
- **Cost:** a 3-person app uses a tiny part of Netlify's free monthly allowance.
- **Backup:** there is no export button yet. Ask for an "Export to CSV" feature if you want one.
