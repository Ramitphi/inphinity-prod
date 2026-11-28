# Inphinity UI direction (Nov 2026)

Source: the design canvas "custom index — mood board" (mood board + seven flow screens). The files in
`design/screens/` are the canvas artboards exported as markup. They are a reference for layout, copy and
inline styles; they load a canvas runtime (`support.js`) and do not render on their own. Template holes:
`{{accent}}` = the signal colour, `{{onAccent}}` = text on it.

## Rules

1. White paper, black ink, 1px ink rules. Zero radius, zero shadow.
2. One signal colour. It is a fill, never text, and it marks the single next action on a screen
   (Build your own, Buy, Next, Create onchain). A screen with no next action has none (Portfolio).
3. Selected and current states are ink (black fill, white text), never the signal colour: nav tab, Buy/Sell/Redeem
   tab, picked stock tile, picked option.
4. Green and red are for a change in value and nothing else (from 28 Nov; DECISIONS §33): a rise is a green chip
   with ▲ and +, a fall a red chip with ▼ and −, no change a plain ink chip. The shades are deep and slightly muted
   (`--gain`, `--loss`) with a light tint behind them, so they sit with ink on paper. Never on buttons, tags,
   alerts or states; the arrow and sign always accompany the colour.
5. Passive fills (weight bars, tracks) are black dot dither on white, with a solid ink fill for the value.
6. Numbers are always mono and tabular. The dot-matrix face is for the one hero number per screen.
7. Rows are numbered like a ledger (001, 002 / 01, 02). Spec lists are dashed-rule rows, label left, value right.
8. Anything irreversible gets a full-width ink bar with a ■ prefix. Nothing else uses that treatment.

## Tokens

| token | value |
|---|---|
| paper | `#FFFFFF` |
| wash (side panels) | `#F4F4F4` |
| ink | `#0A0A0A` |
| muted text | `#5F5F5F` (passes 4.5:1 on paper and wash) |
| body text, secondary | `#2B2B2B` |
| signal | `#1A1AFF` default (white text). Not final: `#C8F031` and `#FF5A1F` (both black text) are the alternates. Keep it one CSS variable plus an on-signal variable. |
| rule | 1px solid ink; dashed ink between rows of a list |
| radius / shadow | 0 / none |

Type: `Space Grotesk` 400/500/700 for headings and prose; `JetBrains Mono` 400/500/700 for labels, data,
buttons, nav; `Doto` 900 for hero numerals only. Labels: mono 11px, uppercase, letter-spacing .08em, muted.
Page titles: Space Grotesk 500, clamp(2.25rem, 4.4vw, 4rem), letter-spacing -.035em, line-height .98.

## Components

- **Header.** Row 1: INPHINITY as an inverted label (white mono on ink) left; market status + wallet button right.
  Row 2: a full-width tab bar. Each tab is a 56px-tall cell with a right rule, mono 15px bold, uppercase,
  letter-spacing .14em, a small 01–04 index before the name. Current tab = ink fill. The ticker tape is removed.
- **Buttons.** 44px min height, 1px ink border, mono 12px bold uppercase. Variants: outlined (default), ink
  (selected), signal (the one primary). Primary on a form is 52–56px tall with the arrow pushed right.
- **Tables.** Ink rule above and below the header row, dashed rules between rows, a `no.` column first, numbers
  right-aligned. Wide tables scroll inside their own box on a phone.
- **Stat strip.** Bordered cells in a row: label on top, mono bold value under it.
- **Stepper input.** `− value +` with 44px buttons, replacing range sliders.
- **Side panel.** Wash background, left ink rule. Trade ticket on the index page; "your index, so far" on Create.

## App shell (desktop)

The app is one fixed frame, not a page that scrolls. At 961px wide and 600px tall or more:

- Brand row, tab bar and the one-line legal bar never move.
- One-column pages scroll inside the frame; table headers stay in view.
- Pages with a side panel (index page, Create) do not scroll as a page. The left column scrolls; the side panel is its
  own column from the tab bar down. Create pins its title and step tabs at the top of the column and its Back / Next
  row at the bottom.
- The Feed pins your rules and the Moves / Maybe / News tabs; stories scroll under them.
- Phones and short windows scroll as a document; only the tab bar stays in view.

## Visual direction (from 27 Nov; DECISIONS §26)

The ledger look read as text-heavy. The direction from here: show, don't list. Built so far: the Indexes list.

- A basket is drawn, not written: one bar, a segment per stock, as wide as its weight (`BasketBar`).
- The signal colour means "this spends money or commits". A list may repeat it (Buy on every card). It still never
  marks a selected state. This replaces "one per screen" in rule 2.
- Labels inside cards are sentence case in the text face. Mono is for tickers and figures.
- No made-up figures: a chart is drawn only where there is data for it.

## Screen decisions

**Indexes** — the list is the page; one headline, then the table. Column `NAV` is renamed `Total NAV` (the
index page calls the per-token figure NAV). One signal button: Build your own. Rows end in an outlined Open.

**Index + buy** — NAV per token is the dot-matrix hero. Constituents get a share-of-basket bar. The ticket
shows what you receive, the fee in dollars and the minimum before the button. The three first-buy wallet
confirmations are shown as 01 / 02 / 03. Once the eligibility attestation is stored, the ticket shows it as a
one-line status instead of the box (display only: the attestation logic and its wording do not change).

**Create** — three steps, a live "your index, so far" panel on the right that becomes the term sheet. Stock
tiles show depth. Weights use steppers and a dither bar. The fee split is shown as three rows (Bankr / you /
holders). The permanent-fee warning is the ink bar. The final button names the thing: Create TICKER onchain.

**Index page** (from 28 Nov; DECISIONS §31; canvas B2) — ticker and NAV per token on top; the basket as a map,
a block per stock sized by its share; four facts as large words; the creator's description and the full table
folded away. The ticket has four quick amounts, shows where the money goes as a bar in dollars, and its button names
the amount. Under 961px the ticket follows the map. The price chart is one ink line, hourly or daily, read onchain,
with its low, high and end times printed; no fill, no colour for direction.

**Portfolio** (from 28 Nov; DECISIONS §30; canvas B4) — one figure (your index tokens at NAV) with the two P&L
chips under it; beside it, where the money sits as one bar with a legend, and the USDC balance with the page's one
signal action, Buy an index. Then a card per holding, largest first: ticker, name and token count, the value, P&L
and cost, the basket bar, and Buy / Sell / Redeem as three buttons (Sell and Redeem open the index page on that
tab). An index you created is tagged Yours. A creator also gets an "Earned as a creator" card: fees ready to claim,
earned per index, and Claim. No value chart and no lock timer until there is data behind them.

**Feed** (from 27 Nov; DECISIONS §28) — the rules are a four-cell strip at the top (one line on a phone). A card
is story left, move right (stacked on a phone). The story is a headline, tickers and two short lines shown without
a click: what the source says, and our read (marked AI), each cut at two lines. The move is one figure, the basket
as one bar with the story's stocks in ink, and one button. No paragraph on the move side. The signal button is the
one that spends money or changes a standing rule; a loose fit gets an outlined button. How sure the AI was is three
squares. Blocked by the cap is drawn as two bars (how full the basket gets now, and with the fix). A rule changed
from a card and a skipped story can each be undone. The AI disclaimer is one block under the feed.

## Behaviour changes (separate PR)

1. Create wizard order: Basket → Name & rules → Review & create (was Name → Stocks → Settings).
2. Stocks stays in the top nav (Ramit, 26 Nov). Its depth figure is also shown on the stock tiles in the Create picker.
3. Index fee is four fixed choices (0.25 / 0.50 / 0.75 / 1.00%) instead of a slider.

## Open questions for Ramit

- Final signal colour.
- A one-line definition of "Strength" to sit next to the number.
- States not designed yet: wallet connect, signing, failed transaction, created receipt, Sell and Redeem tabs.
