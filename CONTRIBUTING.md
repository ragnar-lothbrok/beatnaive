# Contributing to beatnaive

Thank you for wanting to help. beatnaive is open source under the MIT licence, and changes from anyone are welcome. By sending a change you agree that it is released under the same licence.

## What you need

- [Node.js](https://nodejs.org) 20 or later
- git
- A current browser, if you change the page

There are no dependencies. There is no `npm install`, no build step, no lint step and no type check. Please keep it that way: a change that adds a dependency or a build step needs a very good reason.

Python is needed only if you want to remake the reference numbers (see below).

## Set up

```
git clone https://github.com/ragnar-lothbrok/beatnaive.git
cd beatnaive
npm test
```

To try your change:

```
node bin/beatnaive.js samples/shop-monthly-sales.csv   # the command line tool
npm run serve                                          # the page, at http://127.0.0.1:8123/
npm run serve -- 8377                                  # the same on another port
```

The docs pages are at http://127.0.0.1:8123/docs/ while the server runs.

## The tests

`npm test` runs everything, in about a second. To run one file, use `node --test` with its path.

| File | What it checks |
|---|---|
| `test/reference.test.js` | The smoothing and slow-seller code against numbers from `statsmodels` and `statsforecast` |
| `test/load.test.js` | Reading files: separators, numbers, dates, spacing, gaps, repeats, part-finished periods |
| `test/backtest.test.js` | No look-ahead, the verdict, ranges, odd inputs (short, all zeros, constant, one huge outlier), CSV export |
| `test/cli.test.js` | The command line tool on every sample, the page's content security policy, no browser storage |
| `test/xlsx.test.js` | Reading Excel workbooks: a file written by another program, every kind of cell, and files that must be refused |
| `test/stock.test.js` | Leaving out a period, and when stock in hand may run out |
| `test/docs.test.js` | The docs and the README list exactly the functions, options, methods and CSV columns the code has |

The same tests run on GitHub for Node 20, 22 and 24 on every push and pull request.

Two slower scripts are not part of `npm test`:

- `npm run measure` runs the tool on 5,600 made-up series with known answers and rewrites `eval/results.json`. It takes about two and a half minutes. Run it when you change a method, the testing or the verdict rule. If the numbers move, update `eval/results.md` and the "Measured results" part of the README, and say so in your pull request.
- `npm run samples` remakes the files in `samples/`. It gives the same files every time.

To remake the reference numbers after changing `reference/make_reference.py`, or the test workbook after changing `reference/make_workbook.py`:

```
python3 -m venv .venv
.venv/bin/pip install -r reference/requirements.txt
.venv/bin/python reference/make_reference.py
.venv/bin/python reference/make_workbook.py
```

## Where things are

- `src/csv.js`, `src/dates.js`, `src/load.js`: from CSV text to evenly spaced series.
- `src/methods.js`: the forecasting methods.
- `src/backtest.js`: testing on the past, the verdict, ranges, unusual points.
- `src/xlsx.js`: reading Excel workbooks. `src/stock.js`: when stock in hand may run out.
- `src/export.js`: the CSV download. `src/index.js`: what the engine exports.
- `src/app.js`, `src/chart.js`, `src/track.js`, `src/worker.js`, `index.html`, `theme.css`, `style.css`: the page. Colours go in `theme.css` only, in both the light and the dark block.
- `bin/`: the command line tool and a small local server.
- `test/`, `reference/`, `eval/`, `samples/`, `docs/`: tests, reference numbers, measurements, sample files, docs pages.

The engine must not touch the page or the file system. It has to run the same in a browser, a Web Worker and Node.

## Conventions the code follows

- Plain ES modules. Two-space indent, single quotes, semicolons.
- Small functions and plain words. A comment says why, not what.
- A method sees only the array it is given. Nothing may look at values after a test point.
- Anything a person should decide (date order, what a gap means) is returned as a question. Do not guess, and do not fill gaps quietly.
- Messages are written for someone who has never read a statistics book. Say "average miss", not "MAE", in anything a user reads.
- The page loads nothing from another site and saves nothing: no cookies, no local storage, no analytics. The content security policy in `index.html` stays as strict as it is.
- When you add or rename an exported function, a command line option, a method or a CSV column, update `docs/` and the README in the same change. `test/docs.test.js` fails until you do.
- Commit messages are one short line in plain English that says what changed, for example "Fix a small wording slip in the no-range message".

## Data rule

Use made-up data only, in samples, tests, issues and pull requests.

- Never add a real business file, real names, phone numbers, addresses or any other personal data.
- Never add secrets, keys, tokens or `.env` files.
- If you report a bug that needs a file to show it, cut it down to a few rows and change the numbers and names first.
- New sample files should come from a script in `eval/`, so anyone can remake them.

## Proposing a change

1. For anything larger than a small fix, open an issue first and say what you want to change and why. This saves you work if the idea does not fit.
2. Fork the repository and make a branch from `main`.
3. Make the change, with tests. A bug fix comes with a test that fails without the fix. A new method comes with reference numbers from trusted software, or a clear reason why there are none.
4. Run `npm test`. If you changed the page, open it at desktop and phone width and check the browser console is clean.
5. Open a pull request. Say what changed, how you tested it, and whether the measured results moved.

What a reviewer checks:

- The tests pass on all three Node versions, and the new behaviour is tested.
- No method can see the future, and settings are chosen only from earlier data.
- The tool still says "Nothing here beats..." and "Not enough history to tell" when that is the truth. A change that makes models win more often has to show, with `npm run measure`, that false wins did not go up.
- No new dependency, no request to another site, no browser storage.
- Wording is plain, and the docs and README match the code.
- Only made-up data was added.

## What fits and what does not

Good fits: more date and number layouts, clearer messages, accessibility fixes, more browsers tested, translations, better measurements.

Unlikely to be merged in this version: methods that cannot be written in a few dozen lines of plain code and checked against a reference, anything that sends data off the device, accounts or saved state.

## Reporting a security problem

If you find a way to make the page run code from a file, send data somewhere, or produce a download that harms the person who opens it, please use "Report a vulnerability" under the Security tab of the repository on GitHub instead of a public issue.
