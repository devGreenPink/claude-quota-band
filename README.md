# quota-band

A Claude Code mod that shows a band above the prompt with your 5-hour and 7-day rate-limit usage:

```
5h ███████░░░ 68% · reset 14:30     7d ██░░░░░░░░ 22% · reset 15/12 09:00
```

Green below 60%, yellow 60–85%, red above 85%. Updates after each turn, and every session picks up the latest numbers any session measured within 15 seconds. A toast warns once per window at 80% and 95%.

When usage is climbing fast enough to hit 100% before the reset (rate measured over the last hour), the band adds `· เต็มราว 13:50` in red, and a toast warns once when that is within 30 minutes. Shows only on a subscription plan.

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

## Updates

Auto-update is off by default for third-party marketplaces. To turn it on: `/plugin` → Marketplaces → `claude-quota-band` → Enable auto-update.

Or update by hand:

```
claude plugin marketplace update claude-quota-band
claude plugin update quota-band
```
