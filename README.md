# Tricount but better

Shared expenses for people who live together — with the part every other app
gets wrong: **you can split a shop receipt line by line.** One person pays at
the till, then the chicken goes to the two people who eat chicken and the
napkins go to everyone.

Photograph the receipt, and a vision model reads it into editable line items.

---

## What it does

- **Teams** — a flat, a trip, a household. Invite links, owners and members.
- **Balances** — who is up, who is down, and the shortest set of payments that
  clears everything. Confirm the names and amount before marking a debt as paid.
  **Recent payments** lets the group undo individual member and guest payments
  for 24 hours after confirmation, even after reloading or switching devices.
  The deadline only affects undo. Payments stay settled when the day ends.
- **Guests** — choose **Add guest** on a shared or personal expense and enter
  a name. Split the whole receipt with just that guest or select people on
  each line. A guest needs no account and only appears on this receipt.
  If you pay 1,200 ₽ for two, your budget records 600 ₽ and the guest owes
  you 600 ₽ directly. Nobody else in the team owes anything for that meal.
  A guest can also pay. Select them in **Who paid?** or use **+ Add guest**
  inside that field. A guest added there only pays unless you include them
  in the split or select individual lines. If they cover 1,200 ₽ for three,
  including themselves, the other two each owe them 400 ₽. Each person,
  including another guest, can repay their own share independently.
  Mark the debt settled under **Balances → Guest payments** or on the receipt.
  Private guest payments appear under **Personal expenses** only. The receipt
  keeps the amount already returned when its price changes. Undo restores the
  previous paid amount, including partial repayments and refunds. After a
  correction, undo the latest payment first. Personal payments and their undo
  history stay in **Personal expenses**. Older guest payments can still be
  reset from the receipt.
- **Personal expenses** — under **Expenses → Personal expenses**, record purchases
  for yourself and optional guests. You or a guest can pay. Only you can read
  or change these expenses. No notifications are sent and shared balances are unchanged.
  Open **Spending → Personal expenses** to see just your personal receipts.
  Your share of shared expenses remains in **My budget** and in the team's
  **By person** view.
  Receipt scanning, drafts, plans, categories, shops, price history
  and comparisons work as usual, in a separate private ledger per user and team.
  Personal prices and categories never appear in the team's shared catalogue.
- **Line-by-line expenses** — enter each item and its price, or read the lines from a photographed receipt. Choose who shares each line. Existing total-split expenses open as a single editable line. A new expense that is not added yet — say, a scanned receipt you were still checking — stays as a **draft**: leave the page and it waits under **Drafts** in the Expenses tab, and the form reopens as you left it, until you add it or delete it. Drafts are kept on that device only, never on the server, and are removed on sign-out or after a month.
- **Receipt scanning** — one or more photos go to Polza, which returns
  structured line items. Reading happens in the background: once the photos
  are sent, keep using the app — fill in the rest of the form, or go elsewhere
  entirely — and the top bar shows the scan reading, then ready; tap it to
  bring the lines back into the form it came from. Cancel stops the read.
  Photos and scan results are not stored by the app: the server keeps them in
  memory only while reading, and a result nobody opens is dropped after half an
  hour. Only the lines you save as an expense persist. Everyone is on every line by
  default; tap a name off a line and they stop paying towards it.
  Before reading, tap a photo to trim it and cut it into parts: the four edges
  of a box leave out the table around the receipt, and dashed lines across
  split a long one into parts that never overlap. Each part is read as its own page, at full
  size, so small print stays legible. Zoom in to place the lines (buttons,
  pinch or double tap on a phone, Ctrl/⌘ + scroll on a computer).
- **Spending analytics** — **Shared expenses** opens by default and shows the
  same team purchases for every member. **Personal expenses** has its own
  week, month and year totals, history, categories and receipts. Switching
  between them keeps the selected period and clears the participant filter.
  Choose **Total** or **By person** on the same chart. **Who it was for**
  uses each person's share. **Who paid** uses the full amount paid at the till,
  grouping purchases paid by receipt-local guests under **Guests**.
  Select a person to compare their spending with the previous period.
  Personal receipts with guests also have a **You and guests** breakdown.
  Weeks start on Monday. Totals use purchase dates and deduct refunds.
  Plans and paybacks are excluded.
  Tap the chart to see purchases next to the selected point. Both dates appear
  when comparing periods. Tap another point to switch dates or press Escape to close.
  In **Everyone**, select a person's amount to see their purchases for the day.
  **By category** follows the selected period and person. Select a category to
  see the receipts behind the total. Each item uses its own category when set
  and falls back to the receipt category. **What could that buy?** converts a
  total or a single category to whole packs or kilograms using the lowest
  price in the selected catalog. Shuffle the product or try a custom price without saving it.
- **Reactions** — tap the smiley or reaction badge on the right of any shared
  purchase, including your own. Choose 💀, 🤨, 🔥 or 🗿 in the floating picker.
  Double-tap or double-click the purchase to toggle your favorite (🔥 by
  default). Use **Double tap** in the picker to change that shortcut for this
  account on this device. Each person gets one reaction per expense.
  A deleted expense goes through a little paper shredder once
  the server confirms the deletion.
- **Monthly awards** — open **People** to see the winners for a month. Tap an
  avatar for that member's collection. Everyone tied for first earns a badge.
  The third, sixth and twelfth wins in a category unlock higher rarity levels.
  Only group activity counts. Purchases are credited to the payer. Paparazzi
  counts successful group receipt scans starting when the feature is deployed.
  The counter stores only the membership, month and count.
- **Planned purchases** — keep a shopping list with optional prices. Finish the
  purchase through the expense form; plans do not affect balances.
- **Budget** — the jar shows the all-time balance. Its label gives the exact
  amount and the coins show the share of income left after expenses. Tap the
  jar to make it hop, shuffle the coins and occasionally uncover a diamond.
  Ten taps in three seconds send the lid and coins flying. Motion is on by
  default on supported phones. Tilt to roll the coins or shake the phone to
  shuffle them with a short clink and light vibration where supported. Tap
  the phone icon if the browser needs permission, or to turn motion off on
  this device. When you revisit a budget, the jar animates changes since the
  last confirmed balance in the session.
  Choosing a month changes the chart and income list. **My budget** is private to you. It
  deducts your share of personal and shared purchases, regardless
  of who paid. Compare income and expenses across the six months ending with
  the selected month, or inspect the running balance for each day of that month.
  Legacy team income is retained but neither shown nor included in personal budgets.
  Refunds reduce spending; plans and paybacks are excluded. Recording income
  does not change anyone's debts. The daily bars compare income and expenses
  for the selected month. Select a day to see both exact amounts.
- **Shops and prices** — say where an expense was bought, and every line's
  price is remembered for that shop. A scanned receipt is matched to one of the
  team's shops by the name it prints (or the model recognises it); an unknown
  shop is offered as a new one, and the printed name is remembered so the next
  receipt from there matches by itself. Under each line the form shows whether
  another shop sells it cheaper — in red when you paid more here, in green when
  this shop is the cheapest known — and a card shows what the same items would
  have cost elsewhere. The **Prices** tab lists every good with its lowest price
  and where, searchable in any case and by the name a till printed; each good
  has a page with its price in every shop and a history of what was paid.
  *How price changes work:* the first price seen at a shop is saved. A later
  receipt with a different price asks whether it is the shop's **new price**,
  a **sale** (kept beside the regular price with an end date — a week unless
  you say — and the regular price returns by itself when it ends), or a one-off
  to **keep** the old price for. An old receipt entered late never rolls a
  price back. Unanswered questions wait on the Prices tab as "price changed".
  Every saved price remembers the expense whose receipt brought it in: under
  each shop's price the product page says "from the receipt of 12 Oct", and
  tapping it opens that expense (a waiting question links its receipt the same
  way). Seeing the same price again keeps the link to the receipt that first
  showed it; a price typed in or read off a screenshot links to none.
  *How goods are recognised:* the model describes every line in levels, from
  general to specific — what it is, which one, whose and how big ("хлеб ·
  белый нарезной · 350 г") — and a line is suggested for the good described
  the same way, however the till cut or coded its name: "КГ БАНАНЫ К" is still
  bananas by weight. A different pack size, fat percentage or brand is always
  another good, and when only a brand would tell two goods apart and the line
  prints none, you choose. The codes a till prints in front of a name — the
  "[M+]0829" on marked goods, a leading article number — are not part of it,
  so three packs of one good are one good. The product page, and every line of
  the expense form linked to a good, show what that good is recognised as, as a
  tree: the kind, the variety under it, then the brand and the pack size. The kinds of goods the team already has are offered to the
  model, so it keeps to the same words.
  Shops name the same good differently, so two products can be **merged**.
  Prices can also be added and edited by hand — a price seen on a shelf, a
  correction, or a sale with its end date — and a product can be added without
  a receipt.
  *Prices from a screenshot:* **Prices → From screenshot** reads a shop's app or
  website, a promotion leaflet or photos of price tags. The model proposes the
  shop, each good, its current price, a crossed-out old price and a promotion
  end date; every row is checked and editable before **Save** stores them as
  that shop's prices (a higher old price makes it a sale). Nothing is bought,
  so no expense is added, and the names shown are remembered per shop so the
  next screenshot links the same goods by itself.
  *Savings:* each purchase is compared with that good's usual price at the time
  (every known shop's regular price nearest the purchase date, averaged).
  Coming in under it — a sale, or a cheaper shop — counts as saved; over it is
  shown too, never hidden. Full price at the usual shop counts as zero. The
  Prices tab shows the total, how much came from sales, and the Spending tab's
  own week/month/year chart for it. Price differences on single items are shown
  as information only; another shop is suggested only when a receipt would cost
  at least 10% less there across three or more items.
- **Team categories** — any member can create shared categories from the Categories tab or while entering an expense or planned purchase, with an optional emoji and a spending breakdown.
- **Notifications** — when someone adds an expense (or finishes a planned
  purchase), everyone else in the team hears about it: who added what, the
  total, and their own share. A bell in the header counts what is unread; the
  Notifications page lists it and marks it read. Turn on **Push notifications**
  there to get them on the phone's lock screen too — opt-in per device, written
  in the language that device uses, and tapping one opens the expense. On iPhone
  and iPad, push needs the app added to the Home Screen first (iOS 16.4+).
- Works on a phone and on a desktop; light and dark. English and Russian can be selected from the account menu (or on the sign-in screen). The home screen shows how much you owe across teams, separated by currency.
- **Glass design (optional)** — frosted, translucent panels over a soft backdrop
  of coloured glows, switched on under **Appearance** in the account menu. Pick
  a built-in palette or make your own from two colours, tune the glow strength,
  frost and panel opacity, shuffle the glow layout, and let the backdrop drift
  at the speed and range you like. The look is saved to your account, so it
  follows you to every device. Balance and spending colours never take the
  palette, so "owes" and "is owed" always stay distinguishable.

## How it is built

| | |
|---|---|
| Backend | FastAPI, SQLAlchemy 2, Alembic, SQLite |
| Frontend | React 19, Vite, TypeScript, Tailwind v4 |
| Auth | JWT access/refresh, Argon2 password hashing |
| Receipt parsing | Polza OpenAI-compatible vision API (`qwen/qwen3.8-omni-flash` by default) |
| Deploy | systemd + nginx, GitHub Actions |

### Money is never a float

Every amount is an integer in minor units (kopecks). Splits use the
largest-remainder method, so a three-way split of 100 ₽ is 34/33/33 and **not**
33/33/33 with a kopeck lost. `sum(shares) == total` is enforced on every write
and asserted in tests.

Item-level splits are the source of truth for an itemised expense. The app
recomputes each participant's total on every write. Each share identifies
either a member by `user_id` or a guest by `guest_name` within one expense.
The payer is either a member (`payer_id`) or a guest (`payer_guest_name`).
Only shares with a member on both sides enter team balances. A share involving
a guest is settled directly with the payer, skipping the payer's own share.
**Who it was for** groups guest shares under **Guests** so the two views add up
to the same amount. Guest repayments never count as income or spending.

---

## Running it locally

Needs Python 3.13, Node 22 and [uv](https://docs.astral.sh/uv/).

```bash
uv sync --all-extras
cp .env.example .env          # then set POLZA_API_KEY for receipt scanning
uv run alembic upgrade head
uv run uvicorn tricount_but_better.main:app --reload
```

In a second terminal:

```bash
cd frontend && npm install && npm run dev
```

Open <http://localhost:5173>. API docs are at <http://localhost:8000/docs>.

To look at it with realistic numbers in it:

```bash
uv run python scripts/seed_demo.py
```

### Receipt scanning locally

The parser sends receipt photos to Polza's vision API. Set your API key in the
ignored `.env` file:

```bash
# .env
VLM_MODEL=qwen/qwen3.8-omni-flash
POLZA_API_KEY=pza_...
```

The key stays on the backend; the browser never receives it. On a computer,
use **Upload photos**, drag receipt images into the scanner, or paste a copied
image with **Ctrl+V** / **⌘V** while the scanner is open. On a phone, use
**Take a photo**, **Choose from gallery**, or **Paste photo** to add an image
from the clipboard. If clipboard access is unavailable or denied, the scanner
provides a field for the native **Paste** action. All input methods add to the
same preview queue before **Read the receipt**; the image count and size limits
apply to each method.
You can add lines by hand first, then use **Add from receipt** to append scanned
lines to the same expense.

Check the whole path, including proxy settings, without touching the UI:

```bash
uv run python scripts/check_vlm.py              # synthetic receipt
uv run python scripts/check_vlm.py photo.jpg    # your own
```

## Tests

```bash
uv run pytest                       # in-memory SQLite, no network
uv run ruff check src tests scripts
cd frontend && npm test && npx tsc -b --noEmit && npx eslint . && npm run build
```

No test calls a real model: the parser sits behind a `Protocol`, and the suite
substitutes a fake, so the conversion, status and failure paths are all covered
offline.

## Deploying

The deployment guide covers model-provider availability and GitHub secrets.
See **[deploy/README.md](deploy/README.md)**.

```bash
sudo bash deploy/bootstrap.sh   # once, on the server
git push origin main            # every time after that
```

## Layout

```
src/tricount_but_better/
├── money.py        minor-unit arithmetic and the split algorithm
├── balances.py     net positions and debt simplification
├── services.py     keeps sum(shares) == total on every write
├── catalog.py      shops and goods: name matching, saved prices, sales, price review
├── notifications.py  who hears about a new expense, and push delivery
├── webpush.py      Web Push: VAPID signing and aes128gcm encryption (RFC 8291/8292)
├── models.py       SQLAlchemy schema
├── images.py       in-memory validation, EXIF stripping, re-encoding
├── scan_jobs.py    background scans: read in memory, picked up by whoever started them
├── routers/        auth, teams, invites, categories, expenses, plans, receipts, shops,
│                   products (goods and prices), price_scans (screenshots), notifications
└── vlm/            receipt and price-list reading — schemas, prompts, Polza provider
frontend/src/
├── lib/            API client, money formatting (mirrors money.py), price comparison,
│                   glass palettes
├── components/     UI primitives, charts, team tabs, receipt scanner, glass backdrop
├── pages/          login, register, teams, team detail, expense and plan forms, product
│                   prices, appearance, notifications
├── index.css       design tokens
└── glass.css       the optional glass look: retunes those tokens from a palette
```

The glass look never restyles a component directly. `useAppearance` puts a
`glass` class and the palette's two colours on `<html>`; `glass.css` derives
every other colour from them with `color-mix()` and retunes the app's own
tokens, so a screen that has never heard of glass still blends in. Panels frost
through a `::before` layer rather than `backdrop-filter` on the panel itself,
so anything `position: fixed` inside a panel still anchors to the window.
