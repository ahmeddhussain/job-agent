# Daily use

What to do each day, what each command does, and what to do when something looks wrong.
Everything runs from the project folder, in a terminal **on your desktop** (the apply
window and the dashboard open there). Commands use your active profile; another one with
`./agent.sh --profile <name> <command>`.

```bash
cd ~/job-agent
```

---

## 1. The daily routine (about 10 minutes)

| Step | Command | What happens |
|---|---|---|
| 1 | `./agent.sh run` | Reads new jobs from your sources (LinkedIn search, company boards; WhatsApp and job-alert emails if connected); drops duplicates; scores every job; prepares a one-page CV and a cover letter for each good match; **drafts** email applications in Gmail (or writes them out for you without Gmail); **submits** web forms it can finish |
| 2 | `./agent.sh dashboard` | Opens the tracker at http://127.0.0.1:8080. Two sections at the top: **Apply yourself** and **Email drafts waiting** |
| 3 | Gmail → Drafts | Read each application draft; edit or delete any you don't want (without Gmail: **Write the email** on each one in the dashboard) |
| 4 | `./agent.sh send` | Lists the drafts still in Gmail, asks once, sends them all (your edits are kept). Needs Gmail |
| 5 | `./agent.sh apply` | Opens each job in your own browser; click the add-on there (section 7), check, submit, press Enter in the terminal |
| 6 (weekly) | `./agent.sh skipped 7` | What the agent skipped and why, with links. Rescue anything it missed (section 4) |

The run takes a while when there are many new posts (each job needs a few Claude calls).
It stops cleanly at your Claude usage limit; the next run continues where it stopped.

**Expected end of `./agent.sh run`:**

```
run 12: SUCCESS
Next: ./agent.sh dashboard (review), ./agent.sh apply (finish the rest), ./agent.sh send (send drafts)
```

`PARTIAL` means a source failed or the usage limit was reached: the digest and the dashboard's
"Last run" tile say which. Nothing is lost; run again later.

---

## 2. What the agent does for each kind of job

| How the job says to apply | What the agent does | What is left for you |
|---|---|---|
| Email ("send your CV to hr@…") | With Gmail: a **draft** (the cover letter is the body, the CV attached, the required subject used). Without Gmail: **Apply yourself** with the email written out | With Gmail: review in Gmail, then `./agent.sh send`. Without: **Write the email** in the dashboard opens your mail app with it filled in; attach the CV |
| Company form without a captcha (Google Forms, many careers pages) | Fills it, uploads the CV, **submits**, checks the confirmation, keeps screenshots | Nothing: the job shows as Applied |
| Company form with a captcha (Greenhouse, Lever, Ashby) | Tries; if the site doesn't confirm, the job goes to **Apply yourself** | `./agent.sh apply`: opens in your browser; the add-on fills it, you submit |
| A required question your profile can't answer (e.g. current salary) | Does not guess; **Apply yourself** with the question named | Answer it in the window, or answer it in the dashboard (Needs action → Questions) so it's saved to your profile and used next time |
| LinkedIn Easy Apply, Wuzzuf, Bayt, Indeed | Prepares the CV and letter; **Apply yourself** | `./agent.sh apply` opens the job in your own browser, the letter is on the clipboard: click Easy Apply, attach the CV |
| WhatsApp ("send your CV on WhatsApp") | Prepares the CV and the message | **Message on WhatsApp**: the add-on puts both in the chat; you press Send |

Every application uses a CV that is exactly one page, passed the ATS check, and contains only
facts from your profile.

---

## 3. The dashboard

`./agent.sh dashboard` (Ctrl-C stops it); `./agent.sh dashboard settings` opens a section directly.
Only reachable from this machine (127.0.0.1). Click any job for its detail panel.

- **Top bar:**
  - **▶ Run** menu: run, process the queue only, dry run, retry waiting forms, recheck dates. It shows live output and a desktop notification at the end.
  - **Send all drafts:** confirm once, then the reviewed drafts are sent.
  - **Apply next:** opens the next "apply yourself" job in your browser; after Mark applied (or Skip / Not a fit) the next one opens.
  - **＋ Add a job:** paste a post. Quicker from the browser: right-click a post, **Send this post to Job Agent** (section 7).
- **Keyboard:** `?` lists the shortcuts.

| Section | What it's for |
|---|---|
| **Today** | What needs you, rules learned from your "Not a fit" choices, tiles, last-run health, the funnel, applications per day |
| **Needs action** | In order: questions forms asked (answer once), email drafts to send, **answers from companies** (found in your Gmail, if application emails are on), **Apply yourself**, **follow-ups due** (a week without a reply: one click drafts a follow-up in the same Gmail thread), needs review, queued |
| **Applied** | A board, newest first, with a search: drag a card to Interview, Offer or Rejected. With application emails on, a run moves the cards and adds the jobs you applied to yourself |
| **Skipped** | Grouped by reason (not a fit, too old, low fit, too many years…). **Prepare anyway** queues a job. Search, filter by reason and sort; **Select all** takes what is shown, or tick one group; **Delete** hides them (**show deleted** restores them) |
| **All jobs** | Search (`/`), filter, sort; tick rows for **bulk actions** (prepare, mark applied, skip, not a fit) |
| **Sources** | Which group, channel, search title, alert or board leads to applications and replies |
| **Companies / Runs** | Boards polled; every run with its numbers |
| **Profile** | Your facts, **ready answers** (edit, add, remove), questions waiting |
| **Settings** | **LinkedIn search titles** and locations, source switches (channels, alerts, boards, application emails), job age, years, fit thresholds, excluded titles, **favorite** and **blocked** companies, and the learned rules to apply |

The job panel shows:

- the fit breakdown and the matched and missing requirements;
- what the agent typed into the form;
- a **CV preview**;
- **Interview prep** (likely questions with answers from your real projects, honest gaps, questions to ask; about a minute);
- the cover letter (editable until you apply), notes and the original post;
- buttons: **Not a fit** (with a reason; deletes the agent's own unsent draft), **Favorite company**, **Block company**, Mark applied.

---

## 4. Catching what the agent missed

```bash
./agent.sh skipped 7
```

Lists every skipped job of the last 7 days, grouped by reason, with its id, fit score and link:

| Reason | Meaning |
|---|---|
| `low_fit` | Scored below the threshold for its title tier |
| `excluded_title` | Sales, HR, accounting… (your profile's `titles.yaml`) |
| `over_experience` | Asks for more than 3 years |
| `location` | Outside Egypt and not remote |
| `deadline_passed` | Past its deadline |
| `duplicate` | Same job seen before (hidden unless `--all`) |

To apply to one anyway:

```bash
./agent.sh redo <id>
```

That prepares it now (CV, letter, draft or form). Or set its status to **New** in the dashboard:
the next run prepares it.

---

## 5. Weekly and occasional tasks

| When | Command | Why |
|---|---|---|
| Every 6 days (Gmail app in Testing mode) | `./agent.sh gmail-auth` | Google expires Testing tokens after 7 days. `./agent.sh run` warns a day before |
| If WhatsApp shows "logged out" | `./agent.sh whatsapp-login` | Scan the QR again (WhatsApp → Linked devices) |
| A form question you just answered in the dashboard | `./agent.sh retry` | Submits the forms that waited only for it (the next run does it anyway) |
| Jobs prepared before the age check existed | `./agent.sh recheck` | Reads their real posting dates; moves those older than 30 days to Skipped |
| A job the agent shouldn't have brought | Dashboard → job → **Not a fit** + reason | After a couple of the same kind, Settings suggests a rule (exclude a title word, block a company) |
| A new job title to search | Dashboard → Settings → Job titles | Used from the next run |
| A WhatsApp channel full of noise | Dashboard → Settings → Channels to leave out | |
| Before trying a config change | `./agent.sh dry-run` | A full run on a copy of the database; nothing is sent, drafted or submitted |
| An old post or a forwarded email | `./agent.sh add post.txt --name "where it came from"` then `./agent.sh run` | Adds it to the queue |
| A job's CV or letter needs redoing (after a profile edit) | `./agent.sh redo <id>` | Delete the old Gmail draft yourself first (the agent can't delete) |

---

## 6. When something looks wrong

| Symptom | Check | Fix |
|---|---|---|
| `Gmail unavailable` / `invalid_grant` | `./agent.sh status` | `./agent.sh gmail-auth` |
| `agent run is already running (pid …)` | Another `run`, `apply` or `redo` is going | Wait, or stop that process |
| WhatsApp stuck at start | Another WhatsApp command running | One at a time (troubleshooting #14, #16) |
| `usage limit reached` | Your Claude usage limit | Nothing: the next run continues |
| A form asked something your profile doesn't hold | The run output, the digest, or the dashboard badge on Profile | Answer it once in **Needs action** or **Profile**; it's saved to your profile and used on every form after |
| Old jobs in the list | Dashboard → job → "Posted" | They're skipped as `stale` once the real date is known (limit: `filters.max_job_age_days`) |
| A good job was skipped | `./agent.sh skipped` | `./agent.sh redo <id>`; if it keeps happening, tell the scoring (config `scoring.thresholds`) |

Every real problem and its fix: `docs/dev/troubleshooting.md`.

---

## 7. Apply with the add-on

**Once:** in Brave or Chrome open `brave://extensions`, turn on **Developer mode**, press **Load unpacked** and choose this repository's `extension` folder, then pin it. After an update, press its reload arrow there. To use a browser other than your default one, set `forms.browser` (for example `brave-browser`) in your `config.yaml`.

| Job | Do this |
|---|---|
| A company form | **Open to apply**, then click the add-on. It fills the empty fields and attaches the CV and letter. Check, finish what it lists, submit |
| LinkedIn, Indeed, Wuzzuf, Bayt | **Open to apply**, press the board's own Apply button, then click the add-on on the company's form. Easy Apply stays by hand |
| A form with several steps | Click the add-on again on each step |
| WhatsApp | **Message on WhatsApp**; when the chat has loaded, click the add-on. Check the chat and the message, press Send |
| A job in a post (LinkedIn or anywhere) | Double-click a word in the post, right-click, **Send this post to Job Agent**. It is prepared at once; a post that says "DM me" opens with **Open to apply**, and you message the poster |

Press **Mark applied** afterwards. The first time, WhatsApp Web asks you to link this browser (WhatsApp → Linked devices).

**It learns:** what you type or correct is remembered when you go on, and used on the next form. See and remove it in Profile → Learned from your forms; the switch is in the add-on's settings.
