# quota-band

A Claude Code mod that shows a band above the prompt with your 5-hour and 7-day rate-limit usage.

## What it shows

**Desktop app:** a glowing HUD bar of slanted stripes for each window, the reset time beside it, and a ⚙ at the right end of the band:

```
⏱ 5h  ▰▰▰▰▱▱▱▱▱▱▱▱  29%  ↻ 18:00   │   📅 7d  ▰▰▰▱▱▱▱▱▱▱▱▱  30%  ↻ 15/12 21:00      ⚙
```

Both windows sit on one row; when the window is narrow the bars shrink, and when it is narrower still the two windows stack.

**Terminal:** block-character bars in a rounded box, the unused part in grey:

```
5h ███████████ 68% · reset 14:30  │  7d ███████████ 22% · reset 15/12 09:00  ⚙
```

**Colours:** green below 60%, yellow from 60%, red from 85%.

**Warnings:** a toast (in Thai) once per window when usage crosses 80% and again at 95%.

**Freshness:** the numbers update after each turn, and every open session picks up the latest numbers any session measured, within 15 seconds.

**Why it can read a little lower than Settings → Usage:** the band reads the usage figures that arrive with each response Claude Code gets, which count usage up to just before that request. The Usage page asks the server directly. So the band can trail by about 1–2%, more if you have since used Claude elsewhere (claude.ai on the web or phone, or a session without this mod), and it catches up with the next response. The mod never calls the server itself, since that would mean handing it your account's credentials.

Shows only on a Claude subscription plan: other accounts get no rate-limit numbers, and the band stays hidden.

It is light: no network calls and no model calls of its own (the numbers come with the responses Claude Code already gets), one 15-second timer, and the band redraws only when a number or a setting changes.

## Install

At the prompt of a terminal session:

```
/plugin install quota-band --marketplace devGreenPink/claude-quota-band
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```
claude plugin install quota-band --marketplace devGreenPink/claude-quota-band
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `devGreenPink/claude-quota-band`, then Add plugin.

## Settings

Click the ⚙ at the end of the band, or run `/quota-settings`, to open the settings pane (its labels are in Thai):

- Bar style: HUD (SVG bars in the desktop app) or text
- Windows shown: both, 5h only, 7d only
- Layout: automatic, one row, stacked
- Warning toasts: on / off
- Warn at (%), comma-separated, e.g. `80,95`
- Yellow from (%) and red from (%)
- Reset to defaults

Changes apply at once and are kept for every session. A value out of range is refused with a note in the pane.

## Updates

Auto-update is off by default for third-party marketplaces. To turn it on, in a terminal session: `/plugin` → Marketplaces → `claude-quota-band` → Enable auto-update.

Or update by hand:

```
claude plugin marketplace update claude-quota-band
claude plugin update quota-band
```

Then start a new session, or run `/reload-plugins` in a terminal session.

## Upgrading from an older version

Whatever version you installed, run the two update commands above once, start a new session, and turn on auto-update so it happens by itself from then on.

If the update does not take (an early 0.1.0 install can miss it, since the first few changes shipped without a version bump), reinstall:

```
claude plugin uninstall quota-band
claude plugin install quota-band --marketplace devGreenPink/claude-quota-band
```

Settings now live behind the ⚙ at the end of the band. Values set on the install screen of 0.4.0 are no longer read; set them again there.

## License

MIT, see [LICENSE](LICENSE).
