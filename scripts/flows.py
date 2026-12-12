"""Transaction-flow diagrams in the house style (docs/TRANSACTION_FLOWS.md, AGENTS.md): white page, black lanes and
arrows, red for risk. Each step is one numbered arrow with a one-line label; wallet pop-ups are marked on the left.

Usage: python3 scripts/flows.py docs/flows   (writes one SVG per entry in FLOWS)"""
import html, os, sys

INK, PAPER, RED, MUTED, WASH = '#0a0a0a', '#ffffff', '#c1121f', '#5f5f5f', '#f2f2f2'
FONT = "'Space Grotesk', 'Helvetica Neue', Arial, sans-serif"
MONO = "'JetBrains Mono', 'SFMono-Regular', Menlo, monospace"

LANE_W, LEFT, TOP, ROW, HEAD = 190, 150, 150, 64, 54


def esc(s):
    return html.escape(s, quote=True)


def diagram(title, subtitle, lanes, steps, footer=None):
    """steps: dicts with from, to (lane index; equal = note on a lane), label, popup ('tx'|'sign'|None),
    red (bool), section (str: a divider row instead of an arrow)."""
    width = LEFT + LANE_W * len(lanes) + 40
    rows = len(steps)
    foot_lines = footer or []
    height = TOP + HEAD + 30 + rows * ROW + 40 + len(foot_lines) * 26 + 30
    x = lambda i: LEFT + LANE_W * i + LANE_W / 2
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
           f'<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{INK}"/></marker>'
           f'<marker id="r" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{RED}"/></marker></defs>',
           f'<rect width="100%" height="100%" fill="{PAPER}"/>',
           f'<rect x="12" y="12" width="{width-24}" height="{height-24}" fill="none" stroke="{INK}" stroke-width="3"/>',
           f'<text x="40" y="64" font-family="{FONT}" font-size="30" font-weight="700" fill="{INK}">{esc(title)}</text>',
           f'<text x="40" y="98" font-family="{MONO}" font-size="15" fill="{MUTED}">{esc(subtitle)}</text>']
    lane_bottom = TOP + HEAD + 30 + rows * ROW
    for i, name in enumerate(lanes):
        cx = x(i)
        red = name.startswith('!')
        label = name.lstrip('!')
        col = RED if red else INK
        out.append(f'<rect x="{cx-80}" y="{TOP}" width="160" height="{HEAD}" fill="{col if red else INK}" stroke="{col}" stroke-width="2"/>')
        for k, part in enumerate(label.split('\n')):
            out.append(f'<text x="{cx}" y="{TOP+23+k*18}" text-anchor="middle" font-family="{MONO}" font-size="13" font-weight="700" fill="{PAPER}">{esc(part)}</text>')
        out.append(f'<line x1="{cx}" y1="{TOP+HEAD}" x2="{cx}" y2="{lane_bottom}" stroke="{col}" stroke-width="1.5" stroke-dasharray="4 5"/>')
    out.append(f'<text x="40" y="{TOP+32}" font-family="{MONO}" font-size="12" font-weight="700" fill="{MUTED}">POP-UP</text>')
    n = 0
    popups = 0
    for r, s in enumerate(steps):
        y = TOP + HEAD + 40 + r * ROW
        if 'section' in s:
            out.append(f'<rect x="30" y="{y-20}" width="{width-60}" height="30" fill="{WASH}"/>')
            out.append(f'<text x="44" y="{y}" font-family="{MONO}" font-size="13" font-weight="700" fill="{RED if s.get("red") else INK}">{esc(s["section"].upper())}</text>')
            continue
        n += 1
        col = RED if s.get('red') else INK
        a, b = s['from'], s['to']
        if s.get('popup'):
            popups += 1
            kind = 'tx' if s['popup'] == 'tx' else 'sign · free'
            out.append(f'<rect x="26" y="{y-14}" width="124" height="28" rx="0" fill="{col}"/>')
            out.append(f'<text x="88" y="{y+5}" text-anchor="middle" font-family="{MONO}" font-size="12" font-weight="700" fill="{PAPER}">#{popups} {kind}</text>')
        est = len(s['label']) * 8.0
        if a == b:
            lx, anchor = x(a) + 20, 'start'
            ty = y + 5
        else:
            x1, x2 = x(a), x(b)
            d = 10 if x2 > x1 else -10
            out.append(f'<line x1="{x1}" y1="{y}" x2="{x2-d}" y2="{y}" stroke="{col}" stroke-width="2.5" marker-end="url(#{"r" if s.get("red") else "a"})"/>')
            lx, anchor = min(x1, x2) + 16, 'start'
            ty = y - 17
        if anchor == 'start' and lx + est > width - 36:
            lx, anchor = width - 36, 'end'
        # White halo so lane lines don't run through the words; label sits above the arrow, clear of the number.
        out.append(f'<text x="{lx}" y="{ty}" text-anchor="{anchor}" font-family="{FONT}" font-size="15" font-weight="500" fill="{col}" stroke="{PAPER}" stroke-width="6" paint-order="stroke" stroke-linejoin="round">{esc(s["label"])}</text>')
        out.append(f'<circle cx="{x(a)}" cy="{y}" r="11" fill="{col}"/>')
        out.append(f'<text x="{x(a)}" y="{y+4}" text-anchor="middle" font-family="{MONO}" font-size="11" font-weight="700" fill="{PAPER}">{n}</text>')
    fy = lane_bottom + 40
    for i, line in enumerate(foot_lines):
        red = line.startswith('!')
        out.append(f'<text x="40" y="{fy + i*26}" font-family="{FONT}" font-size="16" font-weight="{700 if i == 0 else 400}" fill="{RED if red else INK}">{esc(line.lstrip("!"))}</text>')
    out.append('</svg>')
    return '\n'.join(out)


LANES = ['You\n(MetaMask)', 'Inphinity', 'USDC', 'Permit2', 'Uniswap\nRouter', 'Index pool']
U, APP, USDC, P2, R, POOL = range(6)

FLOWS = {
 '01-today-first-buy': diagram(
  'Today: a buy in MetaMask', 'exact-amount approvals, used up by each trade, so up to 3 pop-ups every time',
  LANES, [
   dict(**{'from': APP, 'to': U}, label='asks: approve exactly 25 USDC to Permit2', popup='tx'),
   dict(**{'from': U, 'to': USDC}, label='USDC.approve(Permit2, 25)'),
   dict(**{'from': APP, 'to': U}, label='asks: let the router use 25 USDC for 30 min', popup='tx'),
   dict(**{'from': U, 'to': P2}, label='Permit2.approve(router, 25, +30 min)'),
   dict(**{'from': APP, 'to': U}, label='asks: buy, Builder Code at the end', popup='tx'),
   dict(**{'from': U, 'to': R}, label='router.execute(swap) + bc_c8vbycik'),
   dict(**{'from': R, 'to': P2}, label='pulls 25 USDC from you (allowance used up)'),
   dict(**{'from': R, 'to': POOL}, label='USDC in, index tokens out'),
   dict(**{'from': POOL, 'to': U}, label='index tokens land in your wallet'),
  ], ['Up to 3 pop-ups, again on the next trade.', 'Skips a step when an approval is already in place (you: 2, from an old Uniswap approval).']),

 '02-approve-once': diagram(
  'Approve once (opt-in, capped, 30 days)', 'set up once, then every trade is a single pop-up',
  LANES, [
   dict(section='Setup, once'),
   dict(**{'from': APP, 'to': U}, label='asks: approve USDC to Permit2 (skipped if done on Uniswap)', popup='tx'),
   dict(**{'from': U, 'to': USDC}, label='USDC.approve(Permit2, unlimited)'),
   dict(**{'from': APP, 'to': U}, label='asks: sign "router may use up to $200 for 30 days"', popup='sign'),
   dict(section='Every trade for 30 days'),
   dict(**{'from': APP, 'to': U}, label='asks: buy (first time carries the signature inside)', popup='tx'),
   dict(**{'from': U, 'to': R}, label='router.execute(swap) + bc_c8vbycik'),
   dict(**{'from': R, 'to': P2}, label='pulls USDC within the $200 cap'),
   dict(**{'from': POOL, 'to': U}, label='index tokens land in your wallet'),
  ], ['1 pop-up per trade after setup. Builder Code on every trade (a plain transaction we build).', 'Revoke any time from Portfolio: one transaction sets the router allowance to 0.']),

 '03-phishing-risk': diagram(
  'The risk: a phishing site uses the same router', 'why "approve once" is opt-in, capped and revocable',
  ['You\n(MetaMask)', '!Phishing site', 'USDC', 'Permit2', 'Uniswap\nRouter', '!Attacker'], [
   dict(section='Allowance already in place (cap $200, 30 days)'),
   dict(**{'from': 1, 'to': U}, label='"Claim your airdrop" (really router.execute)', popup='tx', red=True),
   dict(**{'from': U, 'to': R}, label='you confirm: one click, no approval step first', red=True),
   dict(**{'from': R, 'to': P2}, label='pulls your USDC under the standing allowance', red=True),
   dict(**{'from': R, 'to': 5}, label='sends it to the attacker (up to the cap)', red=True),
   dict(section='What still protects you'),
   dict(**{'from': U, 'to': U}, label='MetaMask simulates it: "You send 200 USDC", Blockaid warns'),
   dict(**{'from': P2, 'to': P2}, label='cap limits the loss; expiry or Revoke ends it'),
  ], ['!Only works if you confirm a transaction on that site.', 'With an unlimited USDC approval to Permit2, a fake "sign message" can do the same: that risk exists anyway.']),

 '04-signature-per-trade': diagram(
  'Signature per trade (safer default)', 'two permissions: USDC to Permit2 once (tx), then a fresh signature every trade',
  LANES, [
   dict(section='First time only (skipped if USDC is already approved to Permit2, e.g. on Uniswap)'),
   dict(**{'from': APP, 'to': U}, label='asks: approve USDC to Permit2 (permission 1)', popup='tx'),
   dict(**{'from': U, 'to': USDC}, label='USDC.approve(Permit2): Permit2 may now move your USDC'),
   dict(section='Every trade'),
   dict(**{'from': APP, 'to': U}, label='asks: sign "router may use exactly 25 USDC, 30 min" (permission 2)', popup='sign'),
   dict(**{'from': APP, 'to': U}, label='asks: buy, the signature travels inside', popup='tx'),
   dict(**{'from': U, 'to': R}, label='router.execute(permit + swap) + bc_c8vbycik'),
   dict(**{'from': R, 'to': P2}, label='uses the signature, pulls exactly 25 USDC'),
   dict(**{'from': POOL, 'to': U}, label='index tokens land in your wallet'),
  ], ['First trade ever: 3 pop-ups. Every later trade: 2 (1 free signature + 1 transaction).', 'Permission 1 must be a transaction: the router has no command for USDC\'s own signed approval.']),

 '05-batching-and-builder-code': diagram(
  'One-pop-up batch: who keeps the Builder Code', 'wallet_sendCalls with dataSuffix required (tested 11 Dec)',
  ['Inphinity', 'You\n(MetaMask)', '!MetaMask\nrefuses', 'Base app /\nSmart Wallet', 'Base\n(attribution)'], [
   dict(section='MetaMask'),
   dict(**{'from': 0, 'to': 1}, label='wallet_sendCalls(approve, swap) + dataSuffix required'),
   dict(**{'from': 1, 'to': 2}, label='error 5700: unsupported capability, nothing sent', red=True),
   dict(**{'from': 1, 'to': 1}, label='so MetaMask stays on plain transactions (code kept)'),
   dict(section='Coinbase Smart Wallet / Base app (to test)'),
   dict(**{'from': 0, 'to': 3}, label='wallet_sendCalls(...) + dataSuffix required', popup='tx'),
   dict(**{'from': 3, 'to': 4}, label='code inside the user operation: counted'),
  ], ['MetaMask only accepts auxiliaryFunds as a required capability (MetaMask/core source).', '!With dataSuffix optional, MetaMask silently dropped the code (28 Nov).']),
 '06-today-what-gets-skipped': diagram(
  'Today: which approvals get skipped', 'before every trade the app reads both permissions onchain (approvalsNeeded)',
  LANES, [
   dict(section='Check 1: may Permit2 move your USDC?'),
   dict(**{'from': APP, 'to': USDC}, label='reads USDC.allowance(you, Permit2)'),
   dict(**{'from': USDC, 'to': APP}, label='enough (e.g. unlimited from Uniswap): no approve pop-up'),
   dict(section='Check 2: may the router use it now?'),
   dict(**{'from': APP, 'to': P2}, label='reads Permit2.allowance(you, USDC, router)'),
   dict(**{'from': P2, 'to': APP}, label='enough and valid 2+ more minutes: no "allow router" pop-up'),
   dict(section='Then'),
   dict(**{'from': APP, 'to': U}, label='asks only for what is missing, then the buy', popup='tx'),
  ], ['Never used Permit2: 3 pop-ups. Approved on Uniswap before: 2. Swapped USDC on Uniswap in the last ~30 days: 1.', 'Same Uniswap router, so Uniswap\'s permissions count for us; ours are exact and short, so they don\'t carry over.']),

 '07-router-allowance-risks': diagram(
  'A $200, 30-day router allowance: what can go wrong', 'Permit2 lets Uniswap\'s router take up to $200 of your USDC until the date, in a transaction YOU send',
  ['You\n(MetaMask)', '!Bad website', 'Uniswap\nRouter', 'Permit2', 'USDC', '!Attacker'], [
   dict(section='Can happen: you confirm a bad transaction', red=True),
   dict(**{'from': 1, 'to': 0}, label='phishing (or a hacked copy of a real site) shows a fake "claim"', popup='tx', red=True),
   dict(**{'from': 0, 'to': 2}, label='you confirm it: router.execute, sent by you', red=True),
   dict(**{'from': 2, 'to': 3}, label='router pulls up to the $200 left, no approval pop-up first', red=True),
   dict(**{'from': 2, 'to': 5}, label='sends it to the attacker', red=True),
   dict(section='Can happen, very unlikely: a bug in the router or Permit2', red=True),
   dict(**{'from': 2, 'to': 2}, label='an attacker abuses the bug: loss still capped at $200, ends on expiry', red=True),
   dict(section='Bigger risk that exists anyway (USDC approved to Permit2 without limit)', red=True),
   dict(**{'from': 1, 'to': 0}, label='asks for a Permit2 "sign message" naming the attacker', popup='sign', red=True),
   dict(**{'from': 5, 'to': 4}, label='uses your signature: ALL your USDC, no cap', red=True),
   dict(section='Cannot happen'),
   dict(**{'from': 2, 'to': 2}, label='router takes only from whoever sends the transaction'),
   dict(**{'from': 3, 'to': 3}, label='never above the $200 left, after the date, other tokens'),
  ], ['Worst case from the allowance: lose what is left of the $200, and only by confirming a bad transaction.', '!The unlimited USDC approval to Permit2 (from Uniswap) is the bigger exposure: revoke it or set it to a limit.']),


 '08-login-choice': diagram(
  'Proposal: log in with email or with MetaMask', 'email gets a smart account: one confirm, no gas; MetaMask keeps today\'s plain route',
  ['You', 'Inphinity', 'Email login\n(Privy or CDP)', 'Your smart\naccount', 'Paymaster\n(we pay gas)', 'Router +\nindex pool'], [
   dict(section='Email login (new)'),
   dict(**{'from': 0, 'to': 2}, label='email + one-time code, no extension, no seed phrase'),
   dict(**{'from': 2, 'to': 3}, label='creates your smart account (key in a secure enclave)'),
   dict(**{'from': 1, 'to': 0}, label='asks: buy $25 of an index (in-app confirm)', popup='tx'),
   dict(**{'from': 3, 'to': 4}, label='one user op: approve + swap + bc_c8vbycik'),
   dict(**{'from': 4, 'to': 4}, label='pays the gas, capped per day'),
   dict(**{'from': 3, 'to': 5}, label='approve and swap run together, all or nothing'),
   dict(**{'from': 5, 'to': 3}, label='index tokens land in your smart account'),
   dict(section='MetaMask / Rainbow (unchanged)'),
   dict(**{'from': 1, 'to': 0}, label='asks only for missing approvals, then the buy', popup='tx'),
   dict(**{'from': 0, 'to': 5}, label='plain router.execute + bc_c8vbycik, you pay gas (cents)'),
   dict(section='Base app / Coinbase Smart Wallet (already a smart account)'),
   dict(**{'from': 1, 'to': 3}, label='wallet_sendCalls + dataSuffix (+ paymaster): one pop-up', popup='tx'),
  ], ['Email: 1 confirm, no gas, Builder Code counted from the user operation. MetaMask: 1 to 3 pop-ups, as today.', '!Open: who pays gas and how to stop farming; Privy\'s Builder Code plugin doesn\'t work with its wagmi adapter.']),

 '09-who-adds-the-builder-code': diagram(
  'Who adds the Builder Code', 'Base counts a trade only if bc_c8vbycik is the very last bytes of what the wallet sends',
  ['Inphinity', 'Privy SDK\n+ plugin', 'Embedded\nwallet', 'Base\n(attribution)'], [
   dict(section='Through Privy\'s own send function: plugin works'),
   dict(**{'from': 0, 'to': 1}, label='sendTransaction(swap)'),
   dict(**{'from': 1, 'to': 1}, label='plugin adds the code at the very end'),
   dict(**{'from': 1, 'to': 2}, label='wallet signs (smart account: in the user op)'),
   dict(**{'from': 2, 'to': 3}, label='code is the last bytes: counted'),
   dict(section='Through wagmi (how our app sends): plugin skipped', red=True),
   dict(**{'from': 0, 'to': 2}, label='wagmi sendTransaction, Privy\'s plugin not in the path', red=True),
   dict(**{'from': 2, 'to': 3}, label='no code at the end: not counted', red=True),
   dict(section='Workaround: the app adds it, like today for MetaMask'),
   dict(**{'from': 0, 'to': 0}, label='swap data + bc_c8vbycik, built by us'),
   dict(**{'from': 0, 'to': 2}, label='plain wallet: sent as is, code last: counted'),
   dict(**{'from': 2, 'to': 2}, label='smart account wraps it in execute(...)', red=True),
   dict(**{'from': 2, 'to': 3}, label='code not last: not counted', red=True),
  ], ['Plugin = a setting in PrivyProvider; Privy appends the code to everything its wallet sends.', '!So for smart accounts the wallet must add it: use Privy\'s own send function, not wagmi.']),

 '10-metamask-through-privy': diagram(
  'MetaMask connected through Privy', 'Privy starts the request; MetaMask still signs, pays gas and shows the pop-up',
  ['Inphinity', 'Privy\n(connection)', 'MetaMask', 'Uniswap\nRouter', 'Base\n(attribution)'], [
   dict(section='A buy with MetaMask, logged in through Privy\'s window'),
   dict(**{'from': 0, 'to': 1}, label='send via Privy\'s wallet object (or wagmi)'),
   dict(**{'from': 1, 'to': 2}, label='passes it on as is: Privy has no key'),
   dict(**{'from': 2, 'to': 2}, label='you confirm in MetaMask, as today', popup='tx'),
   dict(**{'from': 2, 'to': 3}, label='plain router.execute + bc_c8vbycik'),
   dict(**{'from': 3, 'to': 4}, label='code is last: counted'),
   dict(section='What Privy cannot change for MetaMask', red=True),
   dict(**{'from': 2, 'to': 2}, label='no batch with the code (5700), you pay gas', red=True),
   dict(**{'from': 1, 'to': 1}, label='Privy smart accounts: email wallets only', red=True),
  ], ['Privy only connects MetaMask: same pop-ups, same gas, same plain route as today.', '!Unconfirmed: whether Privy\'s plugin also adds the code here; check first so it isn\'t added twice.']),

 '11-email-login-as-built': diagram(
  'Email login, as built (preview, PR #98)', 'Privy sends from your email wallet with gas paid by us; no pop-ups, one click',
  ['You', 'Inphinity', 'Privy\n(pays gas)', 'Your email\nwallet', 'USDC, Permit2,\nrouter', 'Base\n(attribution)'], [
   dict(section='Log in, once'),
   dict(**{'from': 0, 'to': 2}, label='email + one-time code'),
   dict(**{'from': 2, 'to': 3}, label='creates your wallet, key in a secure enclave'),
   dict(section='A buy'),
   dict(**{'from': 0, 'to': 1}, label='one click on Buy: no wallet pop-up'),
   dict(**{'from': 1, 'to': 1}, label='simulates each step first'),
   dict(**{'from': 1, 'to': 2}, label='missing approvals, then the swap: sponsored'),
   dict(**{'from': 2, 'to': 3}, label='signs as your wallet, adds bc_c8vbycik'),
   dict(**{'from': 3, 'to': 4}, label='approvals land, then router.execute'),
   dict(**{'from': 4, 'to': 3}, label='index tokens land in your wallet'),
   dict(**{'from': 1, 'to': 5}, label='app checks the code is last: counted'),
   dict(section='MetaMask and other wallets (unchanged)'),
   dict(**{'from': 1, 'to': 0}, label='as today: 1 to 3 pop-ups, you pay gas', popup='tx'),
  ], ['Email: one click, no pop-ups, no gas. Not atomic: approvals land before the swap.', '!Before launch: a Privy sponsorship policy limited to our contracts, with a daily cap per user.']),

 '12-recurring-with-email': diagram(
  'Recurring buys with the email wallet (staging, PR #104)', 'setup is one click and gasless; the keeper makes and pays for every buy',
  ['You', 'Inphinity', 'Privy\n(pays gas)', 'Your email\nwallet', 'RecurringBuy', 'Keeper'], [
   dict(section='Setup, once'),
   dict(**{'from': 0, 'to': 1}, label='$20 weekly into an index: one click'),
   dict(**{'from': 1, 'to': 2}, label='approve USDC, then createPlan: sponsored'),
   dict(**{'from': 2, 'to': 3}, label='signs both as your wallet, no pop-up'),
   dict(**{'from': 3, 'to': 4}, label='plan saved under your own address'),
   dict(section='Every week, with nothing from you'),
   dict(**{'from': 5, 'to': 4}, label='runs the due buy, pays the gas'),
   dict(**{'from': 4, 'to': 3}, label='pulls $20 USDC under your approval'),
   dict(**{'from': 4, 'to': 3}, label='index tokens land in your wallet, or it reverts'),
   dict(section='Cancel'),
   dict(**{'from': 1, 'to': 2}, label='cancelPlan + approval lowered: sponsored'),
  ], ['Email users never need ETH: we sponsor setup and cancel, the keeper pays for buys.', '!The sponsorship policy must allow USDC approve to RecurringBuy and its plan calls, with a daily cap.']),

 '13-sponsored-gas-abuse': diagram(
  'How someone could make us pay their gas', 'the app only asks Privy to pay for our own contracts, but the app can be skipped',
  ['!Attacker\n(script)', 'Privy\n(pays gas)', 'Attacker\'s\nemail wallet', 'Any\ncontract', 'Our gas\nbalance'], [
   dict(section='Without a policy in Privy', red=True),
   dict(**{'from': 0, 'to': 1}, label='signs up with a throwaway email', red=True),
   dict(**{'from': 1, 'to': 2}, label='creates a wallet, as for anyone', red=True),
   dict(**{'from': 0, 'to': 1}, label='calls the send API itself: sponsor on', red=True),
   dict(**{'from': 2, 'to': 3}, label='any call: their own trades, mints, spam', red=True),
   dict(**{'from': 1, 'to': 4}, label='the gas is charged to us', red=True),
   dict(**{'from': 0, 'to': 0}, label='repeats with many emails, no captcha', red=True),
   dict(section='With a policy in Privy'),
   dict(**{'from': 1, 'to': 1}, label='refuses calls outside our contracts'),
   dict(**{'from': 1, 'to': 1}, label='cap per user per day, small prepaid balance'),
  ], ['Our code limits what the app asks for; only a rule inside Privy limits what Privy pays for.', '!Worst case: our gas balance is used up and real users lose free gas. No one\'s funds are at risk.']),

 '14-email-trade-onchain': diagram(
  'Your first email-wallet trade, onchain (0xf902…2b7d)', 'a sell of COMPUTE for 2.97 USDC: how Privy actually sent it',
  ['Inphinity', 'Privy +\nAlchemy', 'Bundler\n(pays gas)', 'EntryPoint\nv0.7', 'Your email\nwallet', 'Router +\npool'], [
   dict(**{'from': 0, 'to': 1}, label='send(sell), sponsor on, no pop-up'),
   dict(**{'from': 1, 'to': 1}, label='wraps it as a user operation + bc_c8vbycik'),
   dict(**{'from': 1, 'to': 2}, label='hands the user operation to a bundler'),
   dict(**{'from': 2, 'to': 3}, label='handleOps: bundler pays 0.0000143 ETH'),
   dict(**{'from': 3, 'to': 4}, label='runs it as your wallet (7702-delegated)'),
   dict(**{'from': 4, 'to': 5}, label='2.35 COMPUTE in, swap'),
   dict(**{'from': 5, 'to': 4}, label='2.97 USDC back to your wallet'),
   dict(**{'from': 3, 'to': 3}, label='user op: success, your gas cost 0'),
  ], ['Gasless and one click, and the Builder Code sits at the end of the user operation, where Base reads it.', '!Our first check looked at the bundle\'s calldata and would have called it missing; fixed in PR #111.']),
}

if __name__ == '__main__':
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for name, svg in FLOWS.items():
        open(os.path.join(out, f'{name}.svg'), 'w').write(svg)
    print('\n'.join(FLOWS))
