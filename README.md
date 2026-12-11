# quota-band

A Claude Code mod that shows a band above the prompt with your 5-hour and 7-day rate-limit usage.

In the desktop app it draws glowing HUD bars: a solid bar for the 5-hour window and a ten-cell bar for the 7-day window, side by side when there is room and stacked when the window is narrow. In a terminal it draws block-character bars:

```
5h ███████░░░ 68% · reset 14:30     7d ██░░░░░░░░ 22% · reset 15/12 09:00
```

Green below 60%, yellow from 60%, red from 85%. A toast warns once per window at 80% and 95%. The numbers update after each turn, and every session picks up the latest numbers any session measured within 15 seconds. Shows only on a subscription plan.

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

Click the small ⚙ at the end of the band, or run `/quota-settings`, to open the settings pane:

- Bar style: HUD (SVG bars in the desktop app) or text
- Windows shown: both, 5h only, 7d only
- Layout: automatic, one row, stacked
- Warning toasts: on / off
- Warn at (%), comma-separated, e.g. `80,95`
- Yellow from (%) and red from (%)
- Reset to defaults

Changes apply at once and are kept for every session.

## Updates

Auto-update is off by default for third-party marketplaces. To turn it on: `/plugin` → Marketplaces → `claude-quota-band` → Enable auto-update.

Or update by hand:

```
claude plugin marketplace update claude-quota-band
claude plugin update quota-band
```
