# HA Planner

Plan your Heat Acclimatisation (HA) around leave, offs and holidays so it doesn't expire.

Enter the HA you've done, your unit's usual HA days and when you'll be away. The planner suggests the best days to do HA before and after. If a lapse can't be avoided, it keeps the gap as short as possible.

This is an unofficial planning aid. It is not connected to Trackr, so check Trackr for your actual status.

## Try it

https://yishi256.github.io/Trackr-planning/ (works once GitHub Pages is turned on for this repo)

## Run it

Open `index.html` in a browser. There is nothing to install.

To run it from a local server instead (needs Node.js 18 or later), then open http://localhost:8080:

```bash
npm start
```

Run the tests:

```bash
npm test
```

## HA rule used

- Two HA days inside one 7-day window make a valid pair, counting the first as day 1. HA on 18 Dec needs the next by 24 Dec.
- HA expires 14 days after the later day of the latest pair. HA on 16 and 18 Dec expires on 1 Jan.
- HA is still current on the expiry date, so completing a pair that day renews it. It lapses the day after.
- A single HA on the expiry date only renews it if there was HA in the 6 days before.
- HA can't be done on Singapore public holidays, including the Monday after one that falls on a Sunday.
- Several activities on one day count as one HA day. Double HA is not modelled.

## How it plans

`js/engine.js` checks each day from today to at least 4 weeks after your last day away. In order of importance, it aims for:

1. the fewest lapsed days
2. the fewest sessions beyond your unit's usual days
3. avoiding back-to-back days, weekends and last-minute renewals

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `styles.css` | Page and design |
| `js/engine.js` | HA rule and planner |
| `js/holidays.js` | Public holidays for 2026 and 2027. Add new years here |
| `js/app.js` | Display, input and saving |
| `test/engine.test.js` | Tests |

Dates are saved only in your browser (`localStorage`), so they don't sync between devices.
