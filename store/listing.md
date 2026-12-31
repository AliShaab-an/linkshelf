# Chrome Web Store: what to enter for 1.0.0

Upload `.output/linkshelf-1.0.0-chrome.zip` (made by `npm run release`). Never upload `.output/test-copy`.

## Store listing

**Summary** (from the manifest): Park tabs, organize useful links, and return to them at the right time.

**Description**

> Close distracting tabs without losing why they mattered.
>
> LinkShelf parks your tabs in projects, with notes, tags and reminders, and brings them back when you need them.
>
> FREE, ON YOUR DEVICE, NO ACCOUNT NEEDED
> • Park one tab, the whole window, or the tabs beside it, and undo it from the notification
> • Projects, notes, tags and reminders
> • One search for everything: this project first, then your other projects, the archive and Chrome bookmarks
> • Type "ls" in the address bar to search your saved links
> • Restore one link, a session or a whole project
> • A sidebar for every day, and a full-page Manager for reviewing and organizing
> • Automatic local backups, export, and import from OneTab, Session Buddy, Toby and Pocket
>
> OPTIONAL PREMIUM
> • Sync your library between computers
> • Cloud backup
> • Share a project as a read-only page
> • Choose Private protection and your synced data and backups are end-to-end encrypted
> Try it free for 14 days, no card needed. Everything on your device stays free.
>
> PRIVACY
> No ads, analytics or tracking. Your links stay in Chrome unless you sign in and turn on sync, cloud backup or sharing.

**Links:** website `https://linkshelf.space`, support `https://linkshelf.space/support`.

**In-app purchases / payments:** say that the item offers paid features (sold on the website through Paddle).

## Privacy tab

**Single purpose:** Save browser tabs and links into projects, and reopen them later.

**Permissions**

| Permission | Why |
| --- | --- |
| `tabs` | Read the title and address of the tabs the user parks, close them once they are saved, and reopen them. |
| `bookmarks` | Search the user's bookmarks together with saved links, and create a bookmark when asked. |
| `storage` | Keep the user's projects, links and settings on the device. |
| `alarms` | Reminders, automatic backups, and checking for synced changes. |
| `notifications` | Show reminders, and the result of parking with Undo. |
| `contextMenus` | Right-click actions to park tabs and save links. |
| `sidePanel` | The LinkShelf sidebar. |
| `tabGroups` (optional) | Only if the user turns on "Keep tab groups": remember and recreate a tab's group. |

**Remote code:** No.

**Data collected** (only from people who sign in; all tied to the features they turn on). Tick:

- Personally identifiable information: name and email address of the account.
- Authentication information: the token that keeps the browser signed in.
- Web history: titles and addresses of the links the user saved, when sync, cloud backup or sharing is on.
- Website content: notes and tags stored with those links.

Do not tick health, financial (Paddle takes payments on the website, not in the extension), personal communications,
location or user activity.

Tick all three certifications: not sold to third parties, not used for unrelated purposes, not used for creditworthiness.

**Privacy policy:** `https://linkshelf.space/privacy`

## Notes for the reviewer (Test instructions)

> Every local feature works without an account. The account is optional: open the Manager (sidebar → Manage) →
> Settings → Account → Log in. This opens linkshelf.space, where you approve the browser with a short code.
> Sync, cloud backup and sharing are Premium; the test account below has Premium.

Create a test account for the reviewer on the website, give it Premium with
`php artisan linkshelf:premium:grant <email> --reason="store review"`, and enter its email and password in the dashboard only.
