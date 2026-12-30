# Disaster recovery: the Railway account is stolen, blocked or gone

What to do **today**, with what exists on 2026-12-30. The guided way (`pnpm recover`, a ready Compose file) is planned in [truenas-disaster-recovery.plan.md](../../.claude/plans/truenas-disaster-recovery.plan.md) ([ADR-125](../DECISIONS.md#adr-125)) and will replace part 3. **Part 3 has not been rehearsed end to end**; allow a day for it, not two hours. For bad data while Railway is fine, use [restore.md](restore.md).

## Emergency kit: keep it outside Railway, GitHub and the CRM

In Max's password manager, and printed in a sealed envelope outside the office. Never in Git, chats or tickets.

- [ ] `BACKUP_ENCRYPTION_KEY` (without it no backup opens) and `CREDENTIALS_MASTER_KEY` (Railway, shared variables; without it the passwords saved in the CRM are typed in again)
- [ ] R2: endpoint, bucket `lift-backups`, prefix `dev`, the read-only token
- [ ] Logins with 2FA recovery codes: Railway, Cloudflare, GitHub, the registrar of `lift.md`, the mailbox that resets their passwords, the Telegram account that owns the bot, ZeptoMail
- [ ] An account at a server host, opened and verified in advance
- [ ] This page, printed

Each login has its own password and 2FA. If one login opens several of them, a thief gets several at once.

## 1. First half hour: cut the thief off

Only for a theft. For an outage or a closed account go to part 2. Write down the time, and the last time everything was certainly fine.

The thief has every secret stored in Railway and a copy of the database. Changing them **at the service itself** is what counts, in this order:

1. **Cloudflare R2:** revoke both backup tokens (write and read), make a new read-only one. Check that the lock rules are still there. **Don't delete anything.**
2. **Cloudflare DNS:** remove `crm` (and later point it to the new server), so staff no longer sign in at the stolen CRM. Change the Cloudflare password if there is any doubt about it.
3. **Telegram:** BotFather, `/revoke`, new token.
4. **Mail:** ZeptoMail SMTP password; the Zoho app passwords of connected mailboxes; the Google sign-in client if Gmail was used.
5. **Money and state:** the e-Factura API user's password; the sms.md token.
6. **Paid keys:** Anthropic, ElevenLabs, AllRatesToday.
7. **GitHub:** remove the Railway app from the repository (Settings, Integrations); check recent commits, deploy keys and members.
8. **Railway:** try to take the account back: reset the password, use the recovery codes, write to support. If you get in, end all sessions and stop `app`, `worker`, `voice` and `backup`. Don't delete the project: it's evidence and may hold the newest data.
9. **Tell people:** staff (don't sign in, change this password wherever else it was used) and a lawyer. A personal data breach is reported to the National Center for Personal Data Protection within 72 hours of learning about it ([rules since August 2026](https://logos-pres.md/en/news/the-notice-regarding-a-personal-data-breach-has-taken-effect/)).

## 2. Choose the backup

- **Outage or closed account:** the newest dump.
- **Theft:** a dump from **before** the last time everything was certainly fine. Go by the upload time shown in R2, not by the date in the file name: the thief has the backup key and could have made a false dump.
- R2 unreachable: the local copy, `--from <folder>` (from the day the office NAS exists; there is none yet).

## 3. Bring the CRM up elsewhere

The proven setup is Railway, so today the way back is a **new Railway account and project**, or a server with Docker if Railway itself is the problem.

1. Create the services of [DEPLOYMENT.md section 11](../DEPLOYMENT.md#11-railway-dev-environment): Postgres 17, a files bucket, `gotenberg`, `app`, `worker`, and `telegram-bot-api` (or leave `TELEGRAM_API_ROOT` empty). `voice` and `backup` can follow later. Keep `app` and `worker` stopped.
2. Set the variables of [section 4](../DEPLOYMENT.md#4-configuration-and-secrets). New: `BETTER_AUTH_SECRET`, database and storage passwords, the webhook secret, push keys, everything replaced in part 1. From the kit: `CREDENTIALS_MASTER_KEY` with a new version added after the old one (`1:<old>,2:<new>`; the highest seals, the old one only opens).
3. Restore the database and files with [restore.md](restore.md), steps 2 to 4, including the two roles for a new server.
4. **After a theft, before anyone signs in,** end old sessions and trusted devices in the restored database, and check the lists of users, their roles and rights, and the company's bank details:

   ```sql
   BEGIN;
   DELETE FROM identity.session;
   DELETE FROM identity.verification;
   COMMIT;
   ```

5. Read the warning in [restore.md, step 5](restore.md#5-start-and-check) about waiting messages, then start `worker` and `app`.
6. In Cloudflare DNS point `crm` to the new address (DNS only).
7. Sign in as the Global Admin; the code comes by email, so `SMTP_URL` must work. Enter the new e-Factura, SMS and mailbox passwords. Have every user set a new password.
8. Make a new R2 write token and a **new version** of `BACKUP_ENCRYPTION_KEY`, start the `backup` service, and check that a dump appears.
9. Tell the team from what time data is missing and must be entered again.

## 4. Afterwards

Add a row to the drill log in [restore.md](restore.md#drill-log): what happened, times, what was missing from this page. Renew the kit.
