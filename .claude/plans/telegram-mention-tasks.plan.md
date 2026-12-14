# Plan: tasks from @mentions in Telegram (general tasks)

Status: proposed 2026-12-14, waiting for Max's confirmation. Proposed ADR-075 (renumber if taken).

## Ask (Max, 2026-12-14)

"if i mark specified person in telegram using @ - it shall create a task for this user in CRM as everyone in the group has linked telegram acc to crm acc". On the decision card "Where should a task from an @mention in Telegram go?" Max chose **"General tasks for everyone"**: a new task list that is not tied to a project.

## Today

CRM tasks exist only inside installation projects (`projects.task.project_id` and `stage` are NOT NULL), and only people with `projects.task.work` see My Tasks. A mention in the maintenance group has no project, so it has nowhere to go.

## Scope

1. **New module `tasks`** with its own schema and the table `tasks.task`. Columns: `title`, `description`, `assignee_id`, `created_by`, `due_on`, and `status` (`open`, `done` or `cancelled`), plus `done_at`/`done_by`. It also has optional links `elevator_id` and `project_id` (ids only, no cross-schema joins), `source` (`crm` or `telegram`), and `source_ref` (the Telegram message id). There is one migration, next free number.
   - Permissions: `tasks.work` for every staff role (see and close your own tasks, create tasks), and `tasks.manage` for Global Admin (see, edit or cancel anyone's).
   - Every change writes an audit row.
2. **Telegram trigger.** A message in an approved group, from a linked sender, that mentions a linked person creates one task for each person mentioned.
   - A mention is either an `@username` matched to `user_link.tg_username`, or a Telegram text mention, which carries the user id.
   - The title is the message text without the mentions (at most 200 characters). The description is the full text.
   - The lift or project is the message's target once the picker knows it. The task shows it, and it is updated when the report gets its lift.
   - The report still goes through the normal lift intake as before.
3. **Confirmation and notification.**
   - The bot replies once under the message: "📝 Задача для Ion Popescu создана".
   - The assignee gets a bell notification in the CRM and a private bot message. That message has the task and a "✅ Готово" button.
   - When the task is done, its creator gets a bell notification.
4. **Where people see it.**
   - **Overview > My Tasks** lists general tasks and, for people with `projects.task.work`, project tasks. Filters: open/done, created by me.
   - The lift page and the project page show their linked open tasks.
   - `/mytasks` in the bot lists both kinds.
   - A "New Task" form in the CRM lets anyone give a task to a colleague without Telegram.
5. **Docs:** ADR-075, DATABASE, API, SECURITY (permissions), ARCHITECTURE (new module), navigation, and PROGRESS.

## Not in scope

Due-date reminders, recurring tasks, task comments, and tasks from the Mail inbox. These can come later on the same table.

## Defaults for small questions (used unless Max says otherwise)

- **Who may be given a task:** any active staff member whose Telegram is linked. A mention of an unlinked person gets the reply "@name is not linked to the CRM", once a day per chat.
- **Who creates:** only linked senders. Mentions of the bot itself and self-mentions create nothing.
- **Where:** both groups (maintenance and installation). Private chats are not covered.
- **Several people in one message:** one task each.
- **A photo with only "@ivan" as its caption:** the title is "Photo from <group>", with the lift once it is known.
- **Due date:** none from Telegram. It can be set in the CRM.
- **Who can edit or cancel:** the creator, or Global Admin. The assignee closes the task.

## Steps

1. **Tests first:** mention parsing (engine, pure), and task create/close/permission tests (integration, real Postgres).
2. `tasks` module: schema, migration, db, service (authorize first, audit), index, and an entry in permission-coverage.
3. Telegram: mention detection in intake, `createTaskFromMention` via `@/modules/tasks`, the confirmation reply, the DM with the "Готово" button (`tk:<id>`), and `/mytasks` merged.
4. Notifications: templates `task.assigned` and `task.done` (ro, ru, en).
5. UI: My Tasks screen (reusing the projects table and filter components), the New Task form, and task cards on the lift and project pages.
6. Reviews (TypeScript, database, security) and verification-loop, then a PR.

## Acceptance criteria

1. In an approved group, a linked sender's "@ion schimbați contactorul L-000123" creates one open task for Ion, linked to L-000123, with an audit row. Integration test.
2. Ion gets the bell notification and the private bot message. Pressing "✅ Готово" closes the task and notifies the creator. Integration test.
3. A mention of an unlinked person, a mention from an unlinked sender, and a mention in a private chat create no task. Integration test.
4. Ion sees the task in My Tasks and in `/mytasks`. Another technician does not; Global Admin does. RBAC test.
5. Typecheck, lint, format, i18n, `sql:check`, unit, integration and e2e for My Tasks all pass.

## Risks

- Telegram only sends an `@username` mention as text. A person who has no username or changed it is matched only by a text mention. The link page will show the stored username, and the username is refreshed whenever the person writes.
- Spam: there is at most one task per person per message, and the bot's reply is idempotent per message.
