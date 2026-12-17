# Daily Routine

A phone-first daily routine and to-do app. Your routine resets every morning, fixed blocks check themselves off when they end, and every checked block logs hours toward your priorities. A Scriptable widget shows the current block on your Home Screen and lets you check things off without opening the app.

- `supabase/`: database schema, security rules, functions and your seed data
- `web/`: the app, served by GitHub Pages and installable to your Home Screen
- `scriptable/`: the Home Screen widget
- `.github/workflows/`: deploys the app, and keeps the free Supabase project awake

Opening `web/index.html` before setup runs the app in demo mode with sample data stored in that browser.

## Setup (about 20 minutes)

### 1. Supabase

1. Create a free project at supabase.com.
2. Turn off public sign-ups: Authentication → Sign In / Providers → turn off "Allow new users to sign up". You only need one account, yours.
3. Create your user: Authentication → Users → Add user → Create new user. Tick "Auto confirm user". Copy the user's UID.
4. SQL Editor → New query → paste all of `supabase/schema.sql` → Run.
5. Open `supabase/seed.sql` (gitignored, so your routine stays private), replace `YOUR-USER-UUID` with your UID, paste it into a new query and run it.
6. Project Settings → API: copy the Project URL and the anon / public key. Never use the service_role key anywhere in this project.

### 2. GitHub Pages

1. Put your Project URL and anon key into `web/config.js`. The anon key is designed to be public: row-level security means it can't read anything without your login.
2. Create a GitHub repo named `daily-routine` and push this folder to `main`.
3. Repo → Settings → Pages → Source: **GitHub Actions**. The "Deploy to GitHub Pages" workflow publishes `web/` at `https://<username>.github.io/daily-routine/`.
4. Repo → Settings → Secrets and variables → Actions: add `SUPABASE_URL` and `SUPABASE_ANON_KEY` for the keep-alive workflow. Run it once from the Actions tab to check it passes.
5. On your iPhone, open the site in Safari, sign in, then Share → Add to Home Screen.

### 3. Scriptable widget

1. Install Scriptable (free; the check-off toggles need Scriptable 1.8 and iOS 17 or later).
2. In `scriptable/Today Widget.js`, set `WEB_APP_URL` to your GitHub Pages URL.
3. In Scriptable, tap +, paste the script, name it "Today Widget" and run it. Enter your Supabase URL, anon key, email and password. They're saved in the iOS Keychain.
4. Long-press the Home Screen → Edit → Add Widget → Scriptable (medium recommended). Long-press the widget → Edit Widget → Script: Today Widget, When Interacting: **Run Script**.

## How it works

- **Daily reset**: `ensure_today()` copies your routine into `day_blocks` for the day the first time the app or widget opens. The day rolls over at 4 am (`resetHour` in `config.js`, `RESET_HOUR` in the widget), so studying past midnight still counts toward the previous day.
- **Auto-check**: fixed blocks (BlueDot, Gym) are marked done when their end time passes, and their hours are logged. Unchecked flexible blocks from earlier days become "missed".
- **Choice blocks**: checking one in the app opens a sheet to split the minutes. Checking it on the widget logs the whole block to its default option (neural networks); tap the widget body to split it instead.
- **Hours**: each checked block logs minutes to its activity in `time_logs`. Review and History read from there.
- **Errands**: rows in `errands` stay on the Today screen until you check them off.

## Changing your routine

Edit rows in the `routine_blocks` table (Table Editor). Changes apply from the next day that hasn't been created yet; to rebuild today, delete today's rows from `day_blocks` and reopen the app.

- `kind`: `fixed` auto-checks at its end time; `flex` needs a tap; `choice` offers `options`; `signal` is a flex block for your main goal.
- `active_from` / `active_until`: limit a block to a date range. The seed uses these to swap the BlueDot slot for neural networks from Sunday, Dec 20. Delete the "Neural networks / Replaces BlueDot" row if you'd rather keep that slot free.
- `daily_target_min` in `activities` sets the target shown on the Review screen.

## Things to know

- iOS decides when widgets refresh, so the widget's "Now" can lag behind by several minutes. Tapping a toggle refreshes it right away.
- Supabase pauses free projects after about a week without database activity. The keep-alive workflow covers trips where you don't open the app. GitHub disables scheduled workflows in repos with no commits for 60 days; re-enable it from the Actions tab if that happens.
- `activities.id` is a global key, so this schema supports one user. That's the intended setup.
