# J.U.L.I.E.T. setup guide

This guide takes you from nothing to a working JULIET, including creating your own Bungie application. Allow about 30 minutes. You can follow it yourself, or give this guide to Claude and ask it to walk you through it one step at a time.

## What you need

- A Mac with Claude Desktop installed and signed in.
- A Bungie.net account that has your Destiny 2 characters on it. This is the account you sign in with at bungie.net.
- Node 18 or newer. Run `node --version` in Terminal to check. If it is missing or older, install the LTS version from https://nodejs.org, then open a new Terminal window.
- Git. The first time you run `git` in Terminal, macOS offers to install Apple's command line tools. Accept.

## Step 1: Get the code

In Terminal:

```
ICLOUD="$HOME/Library/Mobile Documents/com~apple~CloudDocs"
mkdir -p "$ICLOUD/Developer" && cd "$ICLOUD/Developer"
git clone https://github.com/HaZMaTiC/destiny-juliet
cd destiny-juliet
```

This puts the code in a `Developer` folder in your iCloud Drive. macOS may ask whether Terminal can access iCloud Drive. Allow it. Only the code lives here. Your keys go in a separate local folder, `~/Library/Application Support/JULIET`, which stays on your Mac, outside iCloud, and never goes into Git.

## Step 2: Run the guided setup

```
node src/cli.js setup
```

It walks you through everything else and can be stopped and run again at any time. It keeps what is already done. In order, it:

1. Shows the Bungie application form values (below) and opens the Bungie page for you.
2. Asks you to paste the three values from your application's page. Nothing you paste is shown on screen, and each value is checked for the usual copy mistakes.
3. Saves them privately in `~/Library/Application Support/JULIET/.env`.
4. Checks the setup and asks Bungie whether the API key works.
5. Opens Bungie's approval page for the sign-in. Approve, then paste the address it ends on, as described in "Signing in" below.
6. Adds JULIET to Claude Desktop's config, after making a backup.

When it finishes, fully quit Claude with Cmd+Q (closing the window is not enough) and reopen it.

### Creating your Bungie application

Each person needs their own Bungie application. It is what gives JULIET permission to read and manage your Destiny 2 account. It takes about ten minutes and costs nothing.

1. Open https://www.bungie.net/en/Application and sign in with your Bungie.net account.
2. Choose to create a new application.
3. Fill in the form with the values below, and save it.
4. Open the application's page and find three values: the API Key, the OAuth client_id, and the OAuth client_secret. The setup command asks for them.

Form values:

- **Application name:** anything, for example `JULIET`.
- **Application Status:** `Private`. This only means the app is not listed in Bungie's public app directory. It works the same.
- **Website:** any valid https link, for example `https://github.com/HaZMaTiC/destiny-juliet`.
- **OAuth Client Type:** `Confidential`. This is what gives you a client secret.
- **Redirect URL:** exactly `https://localhost:7777/callback`. This address will not load in your browser during sign-in, and that is expected.
- **Scope:** tick the one for reading your Destiny 2 information and the one for moving or equipping Destiny gear. The wording on the form may differ slightly. Leave the other scopes off.
- **Origin Header:** leave it empty.

The API Key, client_id, and client_secret are credentials. Never paste them into a chat (Claude included), an email, or Git. If one leaks, disable it or generate a new one on the same Bungie page. The most common setup failure is a stray space or a missing character when copying them, and the setup command catches that.

### Signing in

Your browser opens Bungie's approval page. Sign in and approve. The browser then goes to `https://localhost:7777/callback` and shows an error page. That is expected. Copy the full address from the browser's address bar (it contains `code=` and `state=`), paste it into Terminal, and press Return.

The sign-in lasts a limited time. `node src/cli.js doctor` shows how many days are left. Run `node src/cli.js auth` again when it expires, then restart Claude.

## Step 3: Try it

In a new chat in Claude Desktop, ask: "Use JULIET to show which Bungie account I am signed in as." Allow the tool if Claude asks. Then try: "What is my main character wearing?"

## Step 4: Add the Destiny 2 skill and a reference folder

The `destiny-2` skill teaches Claude the game and how to use JULIET's tools. It is provided separately from this repository, as a `destiny-2.skill` file from whoever set this up for you. Add it in Claude's settings under skills.

Create a Destiny 2 reference folder for your notes, for example `~/Documents/Destiny 2`, and add it to Claude Desktop with its Add folder button. On first use, Claude asks for your Bungie name and creates your player file there, in a hidden `.claude` folder. It holds your gear, goals, and preferences, and stays on your Mac.

## Updating

```
cd "$HOME/Library/Mobile Documents/com~apple~CloudDocs/Developer/destiny-juliet"
git pull
node --test
```

Then fully quit Claude with Cmd+Q and reopen it. Releases are tagged, and `git checkout <tag>` stays on one.

## Doing it by hand

The setup command does these in order. You can also run each one yourself, from the code folder:

```
node src/cli.js doctor
node src/cli.js auth
node src/cli.js register
```

`doctor` checks the setup and says what to fix. `auth` signs in to Bungie. `register` adds JULIET to Claude's config. For the keys, create the file and open it in TextEdit:

```
mkdir -p "$HOME/Library/Application Support/JULIET"
touch "$HOME/Library/Application Support/JULIET/.env" && chmod 600 "$HOME/Library/Application Support/JULIET/.env"
open -e "$HOME/Library/Application Support/JULIET/.env"
```

Type these three lines with your own values, with no quotes and no spaces around the `=`, then save and close:

```
BUNGIE_API_KEY=paste-your-api-key
BUNGIE_CLIENT_ID=paste-your-client-id
BUNGIE_CLIENT_SECRET=paste-your-client-secret
```

## Troubleshooting

- **Bungie shows an error before you can approve:** the Redirect URL on your Bungie application must be exactly `https://localhost:7777/callback`.
- **Setup says the API key looks wrong, or Bungie rejects it:** copy it again from your application's page. It is 32 characters with no spaces.
- **Sign-in fails after you paste the address:** check that the application's OAuth Client Type is Confidential, then run `node src/cli.js setup --replace` to enter the keys again.
- **"The state in that address does not match":** run `node src/cli.js auth` again and paste the address from that same run.
- **JULIET's tools are missing in Claude:** quit with Cmd+Q, reopen, and run `node src/cli.js doctor`. If it reports that JULIET is not registered, run `node src/cli.js register`.
- **`doctor` says `.env` is not private:** run `chmod 600 "$HOME/Library/Application Support/JULIET/.env"`.
- **A command says a file is missing or empty:** iCloud may not have downloaded it. In Finder, right-click the `destiny-juliet` code folder in iCloud Drive and choose Keep Downloaded.
- **`node` is not found:** install Node from https://nodejs.org and open a new Terminal window.
- **Gear changes fail with a character error:** the character must be in orbit, in a social space, or offline.
- **A write says "already there" or "slot is empty":** Bungie reads lag writes by one to three minutes. Wait and retry.

## If you are Claude helping with this setup

- Go one step at a time and wait for the user to confirm each step before the next.
- Never ask for, read, print, or store the API key, client id, client secret, tokens, or the contents of `.env`. The setup command takes them through hidden prompts in the user's own Terminal. Use `doctor`, which reports whether they look right without showing them.
- The user runs `node src/cli.js setup` themselves, because it needs their Terminal and their browser. You can explain each prompt and read its output if they paste it. That output contains no secrets.
- The Bungie portal form is the user's to fill in, signed in as themselves. Give them the form values from this guide.
- Do not edit Claude's config by hand. `register` backs it up and edits only JULIET's entry.
- When `doctor` fails, fix the first failure first, then run it again.
- Write tools (equip, transfer, locks, sockets, perks) apply immediately unless `dryRun` is true. Preview first and get the user's approval before applying.
