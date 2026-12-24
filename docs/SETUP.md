# J.U.L.I.E.T. setup guide

This guide takes you from nothing to a working JULIET, including creating your own Bungie application. Allow about 30 minutes. You can follow it yourself, or give this guide to Claude and ask it to walk you through it one step at a time.

## What you need

- A Mac with Claude Desktop installed and signed in.
- A Bungie.net account that has your Destiny 2 characters on it. This is the account you sign in with at bungie.net.
- Node 18 or newer. Run `node --version` in Terminal to check. If it is missing or older, install the LTS version from https://nodejs.org, then open a new Terminal window.
- Git. The first time you run `git` in Terminal, macOS offers to install Apple's command line tools. Accept.

## Step 1: Create your Bungie application

Each person needs their own Bungie application. It is what gives JULIET permission to read and manage your Destiny 2 account. It takes about ten minutes and costs nothing.

1. Open https://www.bungie.net/en/Application and sign in with your Bungie.net account.
2. Choose to create a new application.
3. Fill in the form with the values below.
4. Save it, then open the application's page and find three values: the API Key, the OAuth client_id, and the OAuth client_secret. You need all three in Step 3.

Form values:

- **Application name:** anything, for example `JULIET`.
- **Application Status:** `Private`. This only means the app is not listed in Bungie's public app directory. It works the same.
- **Website:** any valid https link, for example `https://github.com/HaZMaTiC/destiny-juliet`.
- **OAuth Client Type:** `Confidential`. This is what gives you a client secret.
- **Redirect URL:** exactly `https://localhost:7777/callback`. This address will not load in your browser during sign-in, and that is expected.
- **Scope:** tick the one for reading your Destiny 2 information and the one for moving or equipping Destiny gear. The wording on the form may differ slightly. Leave the other scopes off.
- **Origin Header:** leave it empty.

The API Key, client_id, and client_secret are credentials. Never paste them into a chat (Claude included), an email, or Git. If one leaks, disable it or generate a new one on the same Bungie page. The most common setup failure is a stray space or a missing character when copying them, and Step 4 catches that.

## Step 2: Get the code

In Terminal:

```
ICLOUD="$HOME/Library/Mobile Documents/com~apple~CloudDocs"
mkdir -p "$ICLOUD/Developer" && cd "$ICLOUD/Developer"
git clone https://github.com/HaZMaTiC/destiny-juliet
cd destiny-juliet
```

This puts the code in a `Developer` folder in your iCloud Drive. macOS may ask whether Terminal can access iCloud Drive. Allow it. Only the code lives here. Your keys go in a separate local folder in the next step.

## Step 3: Save your keys privately

Your keys, sign-in, and caches live in a separate local folder, `~/Developer/destiny-juliet`. It stays on your Mac, outside iCloud, and never goes into Git. Create the file and open it in TextEdit:

```
mkdir -p ~/Developer/destiny-juliet
touch ~/Developer/destiny-juliet/.env && chmod 600 ~/Developer/destiny-juliet/.env
open -e ~/Developer/destiny-juliet/.env
```

Type these three lines with your own values, with no quotes and no spaces around the `=`, then save and close:

```
BUNGIE_API_KEY=paste-your-api-key
BUNGIE_CLIENT_ID=paste-your-client-id
BUNGIE_CLIENT_SECRET=paste-your-client-secret
```

## Step 4: Check the setup

```
node src/cli.js doctor
```

It lists what is ready and what to fix, and it never prints your secrets. At this point the Node, `.env`, and API key checks should pass. The sign-in and Claude registration checks fail until the next two steps.

## Step 5: Sign in to Bungie

```
node src/cli.js auth
```

Your browser opens Bungie's approval page. Sign in and approve. The browser then goes to `https://localhost:7777/callback` and shows an error page. That is expected. Copy the full address from the browser's address bar (it contains `code=` and `state=`), paste it into Terminal, and press Return.

The sign-in lasts a limited time. `doctor` shows how many days are left. Run `auth` again when it expires.

## Step 6: Connect JULIET to Claude

```
node src/cli.js register
```

This adds JULIET to Claude Desktop's config after making a backup, and leaves any other servers alone. Then fully quit Claude with Cmd+Q (closing the window is not enough) and reopen it. Run `node src/cli.js doctor` again. Everything should now pass.

## Step 7: Try it

In a new chat in Claude Desktop, ask: "Use JULIET to show which Bungie account I am signed in as." Allow the tool if Claude asks. Then try: "What is my main character wearing?"

## Step 8: Add the Destiny 2 skill

The `destiny-2` skill teaches Claude the game and how to use JULIET's tools. It is provided separately from this repository. Add it in Claude's settings under skills. On first use, Claude asks for your Bungie name and creates a player file for your gear, goals, and preferences.

## Updating

```
cd "$HOME/Library/Mobile Documents/com~apple~CloudDocs/Developer/destiny-juliet"
git pull
node --test
```

Then fully quit Claude with Cmd+Q and reopen it. Releases are tagged, and `git checkout <tag>` stays on one.

## Troubleshooting

- **Bungie shows an error before you can approve:** the Redirect URL on your Bungie application must be exactly `https://localhost:7777/callback`.
- **`doctor` says the API key looks wrong, or Bungie rejects it:** copy it again from your application's page. It is 32 characters with no spaces.
- **Sign-in fails after you paste the address:** check the client id and secret in `.env` for stray spaces, and confirm the application's OAuth Client Type is Confidential.
- **"The state in that address does not match":** run `auth` again and paste the address from that same run.
- **JULIET's tools are missing in Claude:** quit with Cmd+Q, reopen, and run `doctor`. If it reports that JULIET is not registered, run `register` again.
- **`doctor` says `.env` is not private:** run `chmod 600 ~/Developer/destiny-juliet/.env`.
- **A command says a file is missing or empty:** iCloud may not have downloaded it. In Finder, right-click the `destiny-juliet` code folder in iCloud Drive and choose Keep Downloaded.
- **`node` is not found:** install Node from https://nodejs.org and open a new Terminal window.
- **Gear changes fail with a character error:** the character must be in orbit, in a social space, or offline.
- **A write says "already there" or "slot is empty":** Bungie reads lag writes by one to three minutes. Wait and retry.

## If you are Claude helping with this setup

- Go one step at a time and wait for the user to confirm each step before the next.
- Never ask for, read, print, or store the API key, client id, client secret, tokens, or the contents of `.env`. The user types them into the file themselves. Use `doctor`, which reports whether they look right without showing them.
- The Bungie portal form is the user's to fill in, signed in as themselves. Give them the values from Step 1.
- `auth` needs the user's own browser, so the user runs it. If you have a shell on their Mac you can run `doctor` and `register`. Otherwise give them the commands.
- Do not edit Claude's config by hand. `register` backs it up and edits only JULIET's entry.
- When `doctor` fails, fix the first failure first, then run it again.
- Write tools (equip, transfer, locks, sockets, perks) apply immediately unless `dryRun` is true. Preview first and get the user's approval before applying.
