# Trying lift.md on your own computer (Windows)

*Owner of: the step-by-step guide for running the platform on Max's Windows PC. Services, ports and variables are owned by [DEPLOYMENT.md](DEPLOYMENT.md); the preview's rules by [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#8-dev-only-surfaces).*

Everything runs on your computer only. Nothing is uploaded, and the pages are reachable only from this PC (`localhost`).

## Once: install Docker Desktop

1. Download **Docker Desktop for Windows** from docker.com and install it. Keep the default **"Use WSL 2"** option; Windows may ask to restart.
2. Start Docker Desktop and wait until it says **Engine running**.

## Get the code

1. On GitHub, open the repository `maxridman/lift.md`, switch the branch to **`claude/project-thread-uvz78f`**, click **Code → Download ZIP**.
2. Unzip it, for example to `C:\lift`.
3. Open the folder in File Explorer, click the address bar, type `powershell` and press Enter. A PowerShell window opens in that folder.

To update later, download the ZIP again and unzip it over the old folder.

## Now (M0): the UI preview with sample data

In PowerShell, in the project folder:

```powershell
docker compose -f docker/compose.yml --profile preview up --build ui-preview
```

The first start takes 5 to 10 minutes (it downloads Node and builds the app); later starts take seconds. When the window shows **Ready**, open:

- <http://localhost:3000/ro/ui-preview>: the component catalogue and the nine review screens (menu on the left).
- Switch role with the **Previzualizare** selector in the top bar, language and theme in the user menu (top right).

All data on these screens is invented sample data; nothing is saved. To stop, press **Ctrl+C** in PowerShell (or stop the container in Docker Desktop).

If port 3000 is busy, close the other program using it, or change `"127.0.0.1:3000:3000"` to `"127.0.0.1:3001:3000"` in `docker/compose.yml` and open `localhost:3001` instead.

## From M1: the real app

Available since M1 phase 6: sign-in, users and permissions; since phase 9 the register (clients, buildings, elevators, contracts, fees) and the search box; since phase 10 the Excel import; since phase 11 QR stickers. Demo data, a reset command and phone scans over Wi-Fi (local HTTPS) come with phase 12 ([plan](../.claude/plans/m1-access-register-qr.plan.md#local-demo-on-maxs-computer-added-2026-12-11)).

1. Get the code as above, from the branch named in the latest message (for now **`claude/project-thread-uvz78f`**).
2. Start everything (the first build takes 10 to 15 minutes):

   ```powershell
   docker compose -f docker/compose.yml --profile demo up --build -d
   ```

3. Create your admin account (use your own email; it doesn't have to be real, every email lands in the local inbox):

   ```powershell
   docker compose -f docker/compose.yml --profile demo run --rm demo-tools tsx scripts/admin-create.ts --name "Max" --email max@lift.md
   ```
   This first user is an **Administrator Global** (Global Admin: every right of every role, plus the Roles page). An administrator created before 2026-12-12 keeps the narrower "Administrator" role and can't give anyone the Global Admin role; to get one, wipe the demo data with `down -v` (see the end of this section) and create the admin again.

4. Open the inbox at <http://localhost:8025>, open the email "Contul dvs. lift.md Operations" and click the link. Choose a password of at least 8 characters with a capital letter, a lowercase letter and a digit. The language buttons under the form switch between Romanian, Russian and English.
5. Sign in at <http://localhost:3000>. Under **Administrare → Utilizatori** you can create users, change roles, grant or revoke single permissions and deactivate users. Each new user's set-password email also appears in the inbox, so you can sign in as them in a private window.

   Optional, to get a full fake register at once (about 210 clients and 630 elevators, all with QR stickers; names and IDNOs are invented). Running it twice changes nothing:

   ```powershell
   docker compose -f docker/compose.yml --profile demo run --rm -e NODE_ENV=development demo-tools tsx scripts/seed.ts
   ```

6. To try the register: the admin role edits clients only. Buildings, elevators, contracts and fees belong to accounting and servicing (SECURITY.md section 2). Create a user with the role **Contabilitate** (accounting) and grant them **Editarea ascensoarelor** (edit elevators) on their page. Sign in as them in a private window, then under **Registru → Clienți**: new client, add a building, add an elevator, a new contract, add the elevator to it, and set the monthly fee (for example `1 234,56`). Press `Ctrl K` to search for the client or the elevator code.

7. Import from Excel: **Registru → Import**, download the template, fill it in, upload it, read the check, then press **Importă în registru**.

8. QR stickers (a Global Admin, or anyone with "Gestionarea etichetelor QR"): open an elevator; the **Sticker QR** card shows when it was issued and its address. **Tipărește stickerul** downloads an A4 PDF (24 stickers of 70 x 37 mm). On **Registru → Ascensoare**, **Emite stickerele lipsă** gives a sticker to every serviced elevator without one, and **Tipărește stickerele netipărite** prints them all. To try a scan on the PC, open the address from the card (it starts with `http://localhost:3000/e/`) in a private window: you see the login page, then the phone page of the elevator after signing in. Printed demo stickers point at `localhost`, so a phone can't open them yet. To put your service phone on stickers, start with `SERVICE_PHONE="+373 ..."` in a `.env` file next to `docker/compose.yml`.

9. Field records (from M2 phase 4): open an elevator's phone page (from its sticker address, or `http://localhost:3000/ro/m/elevators/...`; narrow the browser window to see it as a phone). **Înregistrează vizita** adds a visit with photos, videos or PDFs; **Raportează oprirea** and **Repus în funcțiune** record a stop; **Cere piesă** requests a part. In the office, **Deservire → Opriri De Confirmat** and **Piese De Aprobat** confirm or approve them; the elevator page shows everything under **Istoric deservire**. Nothing reaches billing until it is confirmed. A phone on your Wi-Fi can't upload yet: the browser needs https for that (comes with the hosted test server).

10. Bank (from M3): under **Bancă → Conturi Bancare** add the demo account `MD07FT000000000000000777` (any name). Then **Bancă → Extrase** uploads a FinComBank XML statement; use the synthetic one, `demo-fincombank-statement.xml` (28 fake lines for the demo register, 7 to 11 December 2026), never a real export. Read the check and press **Importați Liniile Noi**. **De Verificat** then shows 21 payments from demo clients waiting for one click (found by fiscal code or contract number), 3 unknown payers and 4 expenses: confirm a suggestion, match an unknown payer by hand, give an expense a category and tick the box to remember it, reverse a decision with a reason. Uploading the same file again adds nothing. **Categorii și Reguli** lists the remembered rules and archives them. A developer makes the file with `pnpm bank:demo-statement <out.xml>`; after approving statements, `--quote SW-2026-00001=1350.00` adds an exact payment quoting that number, which is matched automatically.

Keep the demo on your PC only: it uses a simple database password and the inbox shows every password link. Don't change the `127.0.0.1` port bindings or put it behind a router port forward.

Stop with `docker compose -f docker/compose.yml --profile demo down`. Your data stays for the next start. To wipe everything, add `-v`; that deletes the demo database and its secrets.
