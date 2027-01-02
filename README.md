# beatnaive

Free sales forecasting from a CSV or Excel file, in your browser. beatnaive forecasts sales, demand or any other numbers over time, backtests ten methods on your own history, and tells you honestly whether the forecast beats simply repeating last year (a naive forecast). The file never leaves your browser.

![The tool on a made-up shop: a headline says seasonal smoothing beats repeating last year, above a track where each method stands as far from the winning post as its average miss](docs/screenshots/desktop-light.png)

**Try it: https://ragnar-lothbrok.github.io/beatnaive/**

It is for shop owners and small businesses who keep sales in a spreadsheet and want to know how much to order, for anyone who has been handed a forecast and wants to know if it is worth more than "same as last year", and for developers who want a small forecasting engine with no dependencies.

Docs: [overview](https://ragnar-lothbrok.github.io/beatnaive/docs/), [file formats](https://ragnar-lothbrok.github.io/beatnaive/docs/file-format.html), [command line](https://ragnar-lothbrok.github.io/beatnaive/docs/cli.html), [engine API](https://ragnar-lothbrok.github.io/beatnaive/docs/api.html). The same pages are in the `docs/` folder.

Most forecasting tools hand you a line into the future and stop there. This one first tests every method on your own history, the way you would have used it, and compares it with three things anyone can do without a tool: repeat the last number, repeat the same period last season, or use the average. If nothing clearly beats those, it says so:

> Nothing here beats repeating last year. Use that.

or

> Not enough history to tell.

A forecast is an estimate made from past numbers. It is not financial or business advice, and it knows nothing about things the past does not show: a new competitor, a price change, or a festival you have not marked.

## Contents

- [What it does](#what-it-does)
- [Quick start for a shop owner](#quick-start-for-a-shop-owner)
- [Architecture and design](#architecture-and-design)
- [Run it locally](#run-it-locally)
- [A worked example](#a-worked-example)
- [The methods](#the-methods)
- [How the verdict is decided](#how-the-verdict-is-decided)
- [Every option](#every-option)
- [Use the engine in your own code](#use-the-engine-in-your-own-code)
- [How it looks](#how-it-looks)
- [Project layout](#project-layout)
- [Measured results](#measured-results)
- [Checked against other software](#checked-against-other-software)
- [The tests](#the-tests)
- [Privacy](#privacy)
- [Limits](#limits)
- [Decisions made for the owner to confirm](#decisions-made-for-the-owner-to-confirm)
- [Contributing](#contributing)
- [Licence](#licence)

## What it does

- **Reads the file you already have.** A CSV file, an Excel workbook (.xlsx or .xls), a LibreOffice workbook (.ods), or cells copied from a spreadsheet and pasted in. A date column and number columns, or one row per date and product. Commas, semicolons or tabs; Indian (1,23,456) and western grouping; currency signs; decimal commas; many date layouts. Hourly, daily, weekly, monthly, quarterly or yearly.
- **Asks when the file is unclear.** It asks which way round a date such as 03/04/2026 is, and whether a period with no number means zero or not known. It never fills gaps quietly.
- **Shows what it found.** Gaps, dates that appear twice, zeros, cells it could not read, and a last period that is not over yet.
- **Tests ten methods on your own history.** Three simple ones (last value, same period last season, average) and seven models (simple, trend and fading-trend smoothing, two kinds of seasonal smoothing, two patterns at once, one for slow sellers).
- **Gives one plain verdict.** A model is used only when it clearly beats the best simple method. Otherwise it says to use the simple method, or that there is not enough history to tell.
- **Gives ranges it can stand behind.** Ranges come from how far the method missed in testing. The tool reports how often such ranges held, and shows no range when there are too few test points.
- **Knows your festivals, once you mark them.** Mark a festival, a sale or a closure on its past and coming dates, even when it falls on a different date each year. The tool measures what it did to your numbers before, moves that to the coming date, and says whether marking it helped in testing. Diwali, Eid al-Fitr, Easter and Christmas have built-in dates to check and change.
- **Lists unusual points** as worth a look, without removing or changing them. If one was a one-off that will not come again, such as a closure, you can leave it out with one press, and put it back the same way.
- **Turns the forecast into "how much you may need"**, less the stock you type in, and says when that stock may run out and whether it lasts until an order placed now would arrive. With several products, each has its own stock and delivery time.
- **Downloads the forecast as CSV**, with the method, settings and test results, safe to open in a spreadsheet. You can also copy the result as text for a message, or print it and save it as PDF.
- **Handles several products in one file**, each with its own verdict. The page forecasts 60 at a time, largest first, and any other can be found by name.
- **Keeps the file on your device.** No upload, no account, nothing saved.
- **Also works as a command line tool and as a library** in Node, with nothing to install.

Everything here is real and runs on your device. There are no stand-ins, no demo modes and no outside services.

## Quick start for a shop owner

1. Have your sales in a spreadsheet with one column of dates and one or more columns of numbers. One row per hour, day, week, month, quarter or year.
2. Open https://ragnar-lothbrok.github.io/beatnaive/ and choose the file: a workbook (.xlsx, .xls or .ods) or a CSV file. Or copy the cells, open "Or paste cells copied from a spreadsheet" and paste them in. To see how it works first, press one of the sample buttons.
3. Answer the questions it asks, if any. It asks when a date such as 03/04/2026 could be 3 April or 4 March, and when some days have no number: does an empty day mean you sold nothing, or that the number is not known?
4. Read the sentence at the top of the forecast. It tells you which method to trust and why.
5. Look at "How much you may need". It turns the forecast into a range for the next few weeks, and takes off what you already have in hand if you type that in. It then says when that stock may run out. Type how long an order takes to arrive and it says whether the stock lasts until then.
6. If "Unusual points" lists a month when the shop was shut, or some other one-off, press "Leave out" next to it. The forecast is made again without it.
7. If a festival or a sale matters to you, open "Festivals and special dates", add it and check its dates.
8. Press "Download the forecast (CSV)" to keep the numbers.

Numbers written the Indian way (1,23,456) and with a rupee sign are read as they are.

## Architecture and design

### Architecture diagram

There is no server and no database. The page is a set of static files; once the browser has them, everything happens inside the tab. The command line tool runs the same engine in Node.

```mermaid
flowchart TB
  subgraph Outside["Outside the browser"]
    Pages["GitHub Pages: static files only"]
  end

  subgraph Tab["One browser tab on your device"]
    Input["Your CSV or Excel file, or pasted cells"]
    Page["Page: index.html, app.js, chart.js, track.js"]
    Worker["Web Worker: worker.js"]
    EngineB["Engine: read, build series, test, forecast"]
    Download["Forecast CSV saved by you"]
    Input -->|"read by the browser's file reader"| Page
    Page -->|"file text or bytes, and the options"| Worker
    Worker -->|"calls"| EngineB
    Worker -->|"questions, progress, results"| Page
    Page -->|"number format, run-out estimate, CSV text"| EngineB
    Page -->|"download"| Download
  end

  Pages -->|"page, scripts, styles, sample files"| Page

  subgraph Terminal["Your own computer, in a terminal"]
    CLI["Command line tool: bin/beatnaive.js"]
    EngineN["The same engine, in Node"]
    Serve["Local server for the page: bin/serve.js"]
    Disk["Files on disk: input file, optional CSV out"]
    CLI -->|"calls"| EngineN
    Disk -->|"reads"| CLI
    CLI -->|"writes the CSV when asked"| Disk
  end

  Serve -->|"same static files, on 127.0.0.1"| Page
```

The only arrow into the tab from outside carries the page's own files and the made-up samples. No arrow leaves the tab: the file you load is never sent anywhere, and nothing is saved in the browser.

| Part | What it does | Where the code is |
|---|---|---|
| Page | Takes the file, drop or paste, asks the open questions, shows the verdict, chart, tables and stock view, and makes the download | `index.html`, `theme.css`, `style.css`, `src/app.js`, `src/track.js`, `src/chart.js` |
| Web Worker | Runs the reading and testing off the main thread so the page stays responsive; sends back questions, progress and results | `src/worker.js` |
| Engine: reading | CSV text, numbers, dates, Excel workbooks; turns a table into evenly spaced series and returns questions it will not answer itself | `src/csv.js`, `src/dates.js`, `src/xlsx.js`, `src/load.js` |
| Engine: methods | The three simple methods and the seven models | `src/methods.js` |
| Engine: testing | Test points in the past, the verdict, ranges from past misses, unusual points | `src/backtest.js` |
| Engine: after the forecast | The run-out estimate and the CSV export | `src/stock.js`, `src/export.js` |
| Engine: marked dates | What a festival or sale did to past numbers, and where it falls next | `src/events.js` |
| Engine entry point | The one file that lists what the engine exports | `src/index.js` |
| Command line tool | The same flow from a terminal: text report, JSON or CSV | `bin/beatnaive.js` |
| Local server | Serves the page on 127.0.0.1 for local use, because a browser will not start a worker from a file opened directly | `bin/serve.js` |
| GitHub Pages | Hosts the static files of the page, the samples and the docs pages. It runs no code of this project | repository root, `samples/`, `docs/` |
| Tests and checks | Tests, numbers from other software, measurements on made-up series, run on GitHub Actions for Node 20, 22 and 24 | `test/`, `reference/`, `eval/`, `.github/workflows/ci.yml` |

### Main flows

**From a file to a forecast, on the page.** A question stops the flow until you answer it; nothing is guessed.

```mermaid
sequenceDiagram
  actor You
  participant Page as Page (app.js)
  participant Worker as Web Worker (worker.js)
  participant Engine as Engine (src)

  You->>Page: choose a file, drop it, or paste cells
  Page->>Worker: text or bytes, load options, run options
  Worker->>Engine: readTable, or readWorkbook then tableFromRows
  Worker->>Engine: buildSeries(table, load options)
  Engine-->>Worker: series, questions, notes, what was found
  alt a question is open (date order, or what a gap means)
    Worker-->>Page: questions and what was found, no results
    Page-->>You: shows the question
    You->>Page: answers it
    Page->>Worker: the same file with the answer added
  else nothing to ask
    loop each series, 60 at a time, largest first
      Worker-->>Page: progress line
      Worker->>Engine: analyse(series, run options)
      Engine-->>Worker: verdict, forecast, ranges, unusual points
    end
    Worker-->>Page: all results
    Page-->>You: verdict, chart, tables, stock view
  end
  You->>Page: Download the forecast
  Page->>Engine: toCSV(results)
  Page-->>You: a CSV file made inside the tab
```

**How one series gets its verdict, inside `analyse`.** Each method only ever sees the numbers before its test point.

```mermaid
sequenceDiagram
  participant A as analyse (backtest.js)
  participant M as Methods (methods.js)

  A->>A: pick the test points, the last 40 that fit by default
  loop each test point
    A->>A: cut the series off just before the point
    loop each of the 9 methods that can run on that much history
      A->>M: fit on the earlier numbers only
      M-->>A: forecast for the steps ahead
      A->>A: record the miss against what happened
    end
  end
  A->>A: baseline to beat is the best of the 3 simple methods
  A->>A: a model wins only with 8 or more test points, a miss 5% smaller, and a gap larger than chance
  A->>M: fit the chosen method on all the numbers
  M-->>A: the forecast
  A->>A: ranges from that method's own past misses, per step ahead
  A->>A: check how often such ranges held on earlier test points
  A->>A: list past numbers far from what was expected
```

### Data model

There is no database. These are the structures the code builds in memory and passes from one step to the next.

```mermaid
classDiagram
  class Workbook {
    list names
    string name
    list rows
  }
  class Table {
    list headers
    list rows
    boolean unclosedQuote
  }
  class Loaded {
    list series
    list preview
    list questions
    list notes
    object columns
    object settings
    boolean indian
  }
  class Question {
    string kind
    string text
  }
  class Series {
    string name
    string every
    number start
    number anchor
    list values
    object issues
  }
  class Issues {
    number gaps
    number repeats
    number zeros
    string partial
    object droppedLast
    list leftOut
  }
  class Result {
    string chosen
    string reference
    number tests
    number season
    number horizon
    number offset
    number n
    object settings
    list notes
  }
  class Verdict {
    string kind
    string headline
    string detail
  }
  class MethodRow {
    string id
    string name
    string kind
    number tests
    number miss
    number mase
    number vsReference
    string result
  }
  class ForecastStep {
    number step
    number value
    number low
    number high
  }
  class Total {
    number steps
    number value
    number low
    number high
  }
  class Range {
    number level
    number wanted
    number have
    number need
    number coverage
    number checked
    string reason
  }
  class Unusual {
    number index
    number value
    number expected
    number times
  }
  class RunOut {
    number stock
    number likely
    number early
    number late
    string beforeDelivery
    object short
    list text
  }
  class EventEffect {
    string name
    number past
    number effect
    list ahead
    list marked
  }
  class Method {
    string id
    string kind
    string name
    string about
    why(y, m)
    fit(y, m)
  }

  Workbook ..> Table : tableFromRows
  Table ..> Loaded : buildSeries
  Loaded "1" *-- "0..*" Question : questions
  Loaded "1" *-- "0..*" Series : series
  Series "1" *-- "1" Issues : issues
  Series ..> Result : analyse
  Result "1" *-- "1" Verdict : verdict
  Result "1" *-- "3..10" MethodRow : methods
  Result "1" *-- "0..*" ForecastStep : forecast
  Result "1" *-- "0..*" Total : totals
  Result "1" *-- "0..1" Range : range
  Result "1" *-- "0..*" Unusual : unusual
  Result "1" *-- "0..*" EventEffect : events
  MethodRow ..> Method : one row per method
  Result ..> RunOut : runOut
```

- **Series** is the centre of it: a name, a spacing (`hourly`, `daily`, `weekly`, `monthly`, `quarterly` or `yearly`) and an array of numbers where `null` means not known. `start` and `anchor` place the first value on the calendar. Dates are whole day numbers counted from 1 January 1970, so time zones cannot move them.
- **Loaded** holds either questions or series, never both: while a question is open, `series` is empty.
- **Result** is one series tested and forecast. `forecast` and `totals` have one entry per step ahead; their `low` and `high` are `null` when no range can be shown.
- Every field is described in the [engine API](https://ragnar-lothbrok.github.io/beatnaive/docs/api.html) page.

**Where state is kept.** In memory only, and only while the tab is open or the command runs.

| Place | Used? |
|---|---|
| Memory of the tab or the Node process | Yes. The file, the answers to questions, the options and the results live here until the tab closes or the command ends |
| Cookies, local storage, any other browser storage | No. A test fails if the code names any of them |
| The address bar | No. Options are not written into the URL |
| A server or database | No. There is none |
| Files | Read only on request: the file you choose. Written only on request: the download on the page, `--csv FILE` on the command line |

**File formats read and written.**

| Direction | Format | Details |
|---|---|---|
| Read | CSV text | Comma, semicolon, tab or `\|` separated; also cells pasted from a spreadsheet |
| Read | Workbook (`.xlsx`, `.xls` from Excel 97 to 2003, `.ods`) | One sheet at a time; date cells as dates, formula cells by their stored result |
| Read | Stock list (CSV or a workbook) | Command line only, with `--stock-file` |
| Written | Forecast CSV | One row per series and future period, 20 columns, formula-safe text cells |
| Written | JSON | Command line only, with `--json` |

The exact layouts are on the [file formats](https://ragnar-lothbrok.github.io/beatnaive/docs/file-format.html) page.

### Design decisions

1. **Everything runs on the user's device.** Sales figures are private, so there is no server to send them to. A content security policy of `default-src 'none'` with `connect-src 'self'` blocks any request to another site.
2. **Nothing is saved in the browser.** All pages under one GitHub Pages address share storage, and a shop's numbers should not outlive the tab.
3. **No dependencies and no build step.** The code that makes the forecast is short enough to read, there is no supply chain to trust, and the files on GitHub Pages are the files in the repository.
4. **The engine is separate from the page.** It touches neither the page nor the file system, so the same code runs in the worker, in Node and in the tests, and the command line tool gives the same numbers as the page.
5. **The work is done in a Web Worker.** Testing ten methods at 40 or more points on up to 60 series would freeze the page if it ran on the main thread. A newer request ends the unfinished one.
6. **Questions are returned, not answered.** Which way round a date is, and whether an empty period means zero, change the forecast, so the loader hands them back and gives no series until they are answered.
7. **A forecast has to beat something simple.** The headline compares every model with the best of three methods anyone could apply by hand, and a model is used only when it is clearly better, so the tool can say "use last year".
8. **Ranges come from past misses, not from a formula.** They need no assumption about the shape of the errors, they can be checked on earlier test points, and they are withheld when there are too few misses to build them.
9. **Methods are plain code checked against other software.** Classic smoothing recursions fit in about 250 lines and can be compared number by number with `statsmodels` and `statsforecast`, which a larger model could not.
10. **Dates are whole day numbers and missing values stay `null`.** Day numbers avoid time zone and clock-change slips; `null` keeps "not known" apart from zero all the way through.

## Run it locally

You need:

- [Node.js](https://nodejs.org) 20 or later
- git
- a current browser for the page (it was tested in Chrome)

There are no dependencies, so there is no `npm install` and no build step. There is no sign-in and no database.

1. Get the code.

   ```
   git clone https://github.com/ragnar-lothbrok/beatnaive.git
   cd beatnaive
   ```

2. Try the command line tool on a sample.

   ```
   node bin/beatnaive.js samples/shop-monthly-sales.csv
   ```

   You should see a report that starts with `Sales (Rs): 72 monthly numbers, 2019-01 to 2024-12` and the line `"Seasonal smoothing (multiplies)" beats repeating last year.`

3. Start the page.

   ```
   npm run serve
   ```

   It prints `beatnaive is at http://127.0.0.1:8123/  (Ctrl+C to stop)`. Open http://127.0.0.1:8123/ in the browser and press "Shop sales by month". The same headline appears above a chart. The docs pages are at http://127.0.0.1:8123/docs/.

   If port 8123 is taken, pick another:

   ```
   npm run serve -- 8377
   ```

4. Run the tests.

   ```
   npm test
   ```

   It takes about a second and ends with `fail 0`.

5. Stop it. Press Ctrl+C in the terminal where the page is being served. Nothing else keeps running, and nothing was saved on your computer.

## A worked example

The sample `samples/shop-monthly-sales.csv` is six years of made-up monthly sales for a shop, growing slowly, with a festival peak in October and November and one month when the shop was shut for repairs. This is the real output of the command line tool on it:

```
$ node bin/beatnaive.js samples/shop-monthly-sales.csv

Sales (Rs): 72 monthly numbers, 2019-01 to 2024-12
  "Seasonal smoothing (multiplies)" beats repeating last year.
  It missed by 17,021 per month on average, against 32,115 for "Same period last season" (47% less), and was closer on 35 of 40 test points. It was the best of 5 models tried, and the best of several always looks a little better in testing than it will be in use.

  Method                           Average miss   MASE   Against the baseline to beat   Test points
  Last value                             46,407   1.73   45% more                      40
  Same period last season                32,115   1.20   the baseline to beat          40
  Average of all history                 63,044   2.32   96% more                      40
  Simple smoothing                       47,308   1.76   47% more, no better           40
  Smoothing with trend                   46,698   1.74   45% more, no better           40
  Smoothing with fading trend            48,719   1.81   52% more, no better           40
  Seasonal smoothing (adds)              19,478   0.72   39% less, clearly better      40
  Seasonal smoothing (multiplies)        17,021   0.64   47% less, clearly better      40
  Slow seller (TSB)                                      not tested: only for series with zeros

  Forecast with "Seasonal smoothing (multiplies)", with the 80% range
  2025-01          2,97,207   2,76,524 to 3,24,429
  2025-02          2,96,731   2,77,077 to 3,30,105
  2025-03          3,24,226   3,04,879 to 3,55,791
  Over the next 3 months you may need between 8,54,517 and 9,93,436 (most likely about 9,18,164).
  In testing, ranges built this way held 73% of the time (90 checks).
  Worth a look: 2023-04 was 1,16,350, expected about 2,48,814.
  Note: The numbers never go below zero, so forecasts and ranges are not allowed to either.

A forecast is an estimate from past numbers. It is not advice.
```

How to read it:

- **Average miss** is in your own units: on average the forecast was off by this much per month.
- **MASE** divides the miss by how far "same month last year" was off inside the earlier data. Below 1 is better than that, above 1 is worse.
- **Test points** is how many times the method was tested. Here each method forecast 3 months ahead from 40 different months in the past, each time seeing only the numbers before that month.
- **In testing, ranges built this way held 73% of the time** is an honest warning: the 80% range was a little too narrow on this history, because of the repair month. The tool reports this and does not hide it.
- **Worth a look** is the repair month. Nothing was changed or removed because of it.

The other samples show the other verdicts: `weekly-visitors.csv` gives "Nothing here beats repeating the last value. Use that.", `new-product-short-history.csv` gives "Not enough history to tell.", and `daily-units-by-product.csv` has three products, missing days and a slow seller.

## The methods

Three simple ones that any forecast has to beat:

- **Last value.** Repeats the most recent number.
- **Same period last season.** Repeats the same weekday last week (daily data), the same week, month or quarter last year, or the same hour yesterday (hourly data). Yearly data has no season, so this method is not run.
- **Average of all history.** Uses the average of every number so far.

Seven models:

- **Simple smoothing.** A running average that trusts recent numbers more than old ones. No trend, no season.
- **Smoothing with trend** (Holt). Also follows a steady rise or fall and continues it in a straight line.
- **Smoothing with fading trend** (damped trend). Follows a rise or fall but lets it flatten out, which is usually safer further ahead.
- **Seasonal smoothing (adds)** (Holt-Winters, additive). Level, trend and a seasonal pattern that adds or takes away the same amount each season. Needs two full seasons of history.
- **Seasonal smoothing (multiplies)** (Holt-Winters, multiplicative). The same, but the seasonal pattern is a percentage, so the peaks grow as sales grow. Needs every number to be above zero.
- **Two patterns at once.** For data with a short pattern and a longer one on top: weekdays and the year for daily data, a true year of 365.25 days for weekly data, hours and weekdays for hourly data. A level for each weekday (or hour), a straight trend and a few smooth waves are fitted by least squares, and simple smoothing follows what is left. Needs two full years, or two weeks of hours.
- **Slow seller** (TSB, Teunter-Syntetos-Babai). For items that often sell nothing. It tracks how often a sale happens and how big a sale is, separately. Only tried when the series has zeros.

There is no ARIMA and no neural model in this version. All of the code is in `src/methods.js`, about 350 lines, with no dependencies.

Each model has a few settings (how fast it forgets, how fast the trend and the season adapt). They are chosen by trying a grid of values and then smaller steps around the best, to make the one-step miss on the training data as small as possible.

## How the verdict is decided

1. **Test points.** Take a point in the past. Give each method only the numbers before it, let it choose its own settings from those, forecast the number of steps you asked for, and compare with what happened. Move forward one period and repeat. By default the last 40 possible points are used, or 5 times the steps ahead if that is more.
2. **The baseline to beat** is the best of the three simple methods on those test points.
3. **A model is called better** only when all three are true: it has at least 8 test points, its miss is at least 5% smaller than the baseline's, and the gap between them is larger than chance usually gives (a one-sided test at the 1% level on the differences, which allows for the fact that neighbouring test points overlap).
   The miss is the plain average, except for slow sellers (at least a quarter of the numbers are zero). Those are compared by the root of the mean squared miss, because the average miss rewards always forecasting too low.
4. If several models pass, the one with the smallest average miss is used, and the result says that the best of several always looks a little better in testing than it will be in use.
5. If no model passes, the baseline is used and the headline says so.
6. With fewer than 6 test points the headline is "Not enough history to tell." A forecast is still shown, with no range.

**Ranges** start from measured misses, not from a formula. For each step ahead, the tool takes how far the chosen method missed at that distance in testing and uses those misses to mark the range. The range for a total over several periods is made wider, because totals from neighbouring test points share most of their periods and so hold less information than their number suggests. An 80% range needs at least 9 misses and a 95% range needs at least 39; with fewer, the range is not shown. It then reports how often a range built the same way from earlier misses held on later test points.

**Unusual points** are past numbers far from what the chosen method expected one step earlier (more than four times the typical gap). They are listed as worth a look. They are never removed or corrected.

## Every option

On the page these are under "Columns and options". On the command line run `node bin/beatnaive.js --help`.

| Option | Command line | What it does | Default |
|---|---|---|---|
| Date column | `--date NAME` | Which column holds the dates | guessed |
| Numbers to forecast | `--value NAME` (repeatable) | Which number columns to forecast | every number column |
| Product column | `--product NAME` | For files with one row per date and product | guessed |
| Date order | `--date-order dmy\|mdy` | How to read 03/04/2026. Asked only when the file does not settle it | asked |
| Empty periods | `--gap zero\|missing` | Whether a period with no number means zero or not known. Asked when there are gaps | asked |
| Forecast by | `--every daily\|weekly\|monthly\|quarterly\|yearly` | Add smaller periods up into larger ones. Weeks run Monday to Sunday | as in the file |
| A date that appears twice | `--repeats sum\|mean\|last` | Add up, average or keep the last | sum |
| Last period | `--last-period auto\|keep\|drop` | A period that is not over yet looks like a drop, so it is left out when it is clearly part-finished | auto |
| Sheet | `--sheet NAME` | Which sheet of an Excel workbook to read | the first sheet that holds a table |
| Leave out (next to an unusual point) | `--leave-out DATE` or `--leave-out "SERIES=DATE"` (repeatable) | Treat one past period as not known, for a one-off such as a closure. With no series name it applies to every series in the file | nothing left out |
| How far ahead | `--steps N` | Periods to forecast. Testing is done at this distance | 24 hours, 14 days, 8 weeks, 3 months, 2 quarters or 1 year |
| Festivals and special dates | `--event "NAME=DATE,DATE"` or `--event diwali` (repeatable) | Mark a festival or sale on its past and coming dates. `diwali`, `eid`, `easter` and `christmas` have built-in dates: check them | none |
| Days before, days after | `--event-days B,A` | Days around each marked date that belong to it | 0,0; for the built-in ones 7,0, and 14,0 for Christmas |
| Season length | `--season N` | Periods in one repeat of the pattern; 1 for none | 24 hourly, 7 daily, 52 weekly, 12 monthly, 4 quarterly |
| Range | `--range 80\|95` | Which range to show | 80 |
| Most test points | `--tests N` | More is steadier but reaches further back | 40, or 5 times the steps ahead |
| Already in hand | `--stock N` or `--stock "SERIES=N"` (repeatable) | Units in hand now. Adds when the stock may run out | not used |
| Days, weeks or months an order takes to arrive | `--lead-time N` or `--lead-time "SERIES=N"` (repeatable) | Used with the stock in hand: says whether it lasts until an order placed now arrives, and how much it may fall short | not used |
| | `--stock-file FILE` | The same for many products, from a CSV or workbook list with a product column, a stock column and, if you like, a lead time column | not used |
| | `--csv FILE` | Write the forecast as CSV | |
| | `--json` | Print everything as JSON | |

On the command line, use `-` in place of the file name to read CSV text or pasted cells from standard input.

The CSV has one row per series and period: the forecast, the range, the running total and its range, the method and its settings, the season length, the number of test points, the average miss, MASE and the verdict, and when you gave the stock in hand, when it may run out. Text cells that a spreadsheet could run as a formula (starting with `=`, `+`, `-` or `@`) get a leading apostrophe.

## Use the engine in your own code

After the steps in [Run it locally](#run-it-locally):

```js
import { readTable, buildSeries, analyse } from './src/index.js';
import { readFileSync } from 'node:fs';

const table = readTable(readFileSync('samples/shop-monthly-sales.csv', 'utf8'));
const { series, questions } = buildSeries(table, { gap: 'zero' });
if (questions.length) throw new Error(questions[0].text);
const result = analyse(series[0], { horizon: 3 });
console.log(result.verdict.headline);
console.log(result.forecast); // [{ step, value, low, high }, ...]
```

There is no configuration file and no environment variable. `npm run serve -- 8377` serves the page on another port. Every setting is an option on the page, on the command line or in the function call. The full list of functions is in the [engine API](https://ragnar-lothbrok.github.io/beatnaive/docs/api.html) page (`docs/api.html`).

## How it looks

The page is laid out like a racing form. Every method is a runner on a turf track, and its distance from the red winning post is its average miss, so "does anything beat repeating the past?" is answered by who stands past the dashed line. The same numbers are in the table further down.

| Dark | Phone |
|---|---|
| ![The same result in the dark theme](docs/screenshots/desktop-dark.png) | ![The track on a phone](docs/screenshots/phone.png) |

Light and dark follow the system setting. The switch at the top right changes it for the open tab only: nothing is saved, so it goes back to the system setting when the page is opened again. All colours, type and spacing are in `theme.css`, used by the tool and the docs.

## Project layout

```
index.html, style.css   the page
theme.css               colours, type, spacing and motion, light and dark, for the page and the docs
src/csv.js              reading CSV text and numbers
src/dates.js            reading dates
src/load.js             from a table to evenly spaced series, and the questions to ask
src/methods.js          the three simple methods and seven models
src/backtest.js         test points, the verdict, ranges, unusual points
src/export.js           the CSV download
src/xlsx.js, xls.js     reading Excel workbooks (.xlsx and .xls)
src/ods.js, cells.js    reading .ods, and what the three readers share
src/stock.js            when stock in hand may run out, and reading a stock list
src/events.js           festivals and other marked dates
src/index.js            what the engine exports
src/app.js, chart.js    page logic and the chart
src/track.js            the track of runners
src/worker.js           runs the engine off the main thread
bin/beatnaive.js        the command line tool
bin/serve.js            a small local server for the page
samples/                made-up sample files
test/                   the tests
reference/              numbers from other software, and the script that made them
eval/                   made-up series with known answers, and the measured results
docs/                   the docs pages, screenshots and the preview picture
sitemap.xml, robots.txt for search engines
```

The engine (everything in `src/` except the page files `app.js`, `chart.js`, `track.js` and `worker.js`) does not touch the page or the file system, so it runs the same in a browser, a Web Worker and Node.

## Measured results

`npm run measure` makes series where the right answer is known, runs the tool on each, and checks the ranges against future values the tool never saw. The full table is in [eval/results.md](eval/results.md). These numbers are from 200 series of each kind and shape (5,600 in all), monthly, weekly and daily, and from 40 of each kind of 900-day series.

| What was measured | Result |
|---|---|
| Series with nothing to find (noise, random walk, seasonal random walk, slow seller): a model was wrongly called better | 33 of 3,320 (1.0%) |
| ...of which noise, random walk and seasonal random walk | 30 of 2,520 (1.2%) |
| ...of which slow sellers | 3 of 800 (0.4%) |
| Series with a fixed seasonal pattern: a model was called better | 1,365 of 1,600 (85%) |
| Daily series with a weekly and a yearly pattern, 900 days: a model was called better | 40 of 40, with an average gain of 29% |
| 80% range held for each future value | 79% |
| 80% range held for the future total over all steps | 83% |

Where it does badly:

- **Slow sellers.** The range for a single period held only 71% to 80% of the time, because most periods are zero and a few are not. An earlier version compared slow sellers by average miss, which rewards forecasting too low, and wrongly called a model better 7.6% of the time. They are now compared by the root of the mean squared miss. That test is cautious: a real change in how often an item sells may take many periods to show.
- **Random walks.** A model was wrongly called better on 4% of weekly random walks. That is the worst kind and shape measured.
- **Totals.** The range for a total now allows for the fact that totals from neighbouring test points share most of their periods. It held 83% of the time where 80% was asked, against 74% before. The lowest was 76% and the highest 90%.
- **Weak seasonal patterns with short history.** With 6 years of monthly data and a seasonal pattern about five times the size of the noise, a model was called better only 34% of the time; the rest of the time the tool said to repeat last year. That is the cautious direction, but it means a real improvement can be missed.
- **One unusual month** widens or skews the range for a long time, as in the worked example.

## Checked against other software

The smoothing code is compared with `statsmodels` 0.15.0 and the slow-seller code with `statsforecast` 1.7.6, on fixed settings, in `test/reference.test.js`. The numbers from those libraries are in `reference/reference.json` and the script that made them is `reference/make_reference.py`.

- Simple, trend and damped trend: one-step values and 12 forecasts agree to 8 decimal places.
- Seasonal, additive and multiplicative: one-step values, the final level, trend and seasonal values, and forecasts 1 to 11 agree to 8 decimal places. For the forecast exactly one season ahead (step 12), `statsmodels` uses the seasonal value from a year earlier than the textbook formula does. This tool follows the textbook, and the test checks step 12 against the textbook formula applied to the `statsmodels` states.
- Two patterns at once: the least-squares part agrees to 8 decimal places, for the last 14 fitted values and the next 14.
- Slow seller (TSB): agrees to 6 decimal places (`statsforecast` works in 32-bit numbers).

## The tests

`npm test` runs 95 tests with Node's own test runner, in about a second. They cover:

- the reference values above;
- no look-ahead: every method is only ever handed values from before its test point, and changing later values changes no earlier result;
- workbooks: `.xlsx`, `.xls` and `.ods` files written by other programs (in `test/fixtures/`, made by `reference/make_workbook.py`), date cells, shared and inline text, formulas, workbooks counted from 1904, sheets chosen by name, and damaged, locked, very old-format and oversized files;
- pasted cells, leaving out a period, and the run-out estimate, including the case with too little history for a range;
- reading files: quotes, semicolons, Indian and western grouping, currency signs, decimal commas, twelve date layouts, ambiguous date order, weekly and monthly detection, gaps, repeated dates, leap years, a part-finished last period, long and wide tables, files with no header;
- hourly, quarterly and yearly data, and adding periods up;
- marked dates: the built-in Diwali and Eid dates fit the new moon, a moving festival is measured and moved, and no later number is seen;
- stock for one product, for all of them and from a list;
- short history, all zeros, a constant series, one huge outlier, missing values and several products;
- noise, a random walk and a seasonal random walk keep the simple method; a known seasonal pattern is found;
- ranges are withheld when there are too few misses;
- the CSV export defuses formulas;
- the command line tool on every sample, on a workbook and on standard input;
- the page's content security policy, and that the code uses no browser storage;
- the look: text contrast on every background in both themes, the light and dark switch, and that the track matches the measured misses;
- search details: every page has its own title, description, address and preview picture, and the site map lists them all;
- the docs: every exported function, command line option, method and CSV column is documented, and nothing is documented that does not exist.

To run one file: `node --test test/load.test.js`. `npm run samples` remakes the sample files and `npm run measure` remakes the measured results (about two and a half minutes); both give the same files every time.

The page was also checked in Chrome, Firefox and WebKit (the engine in Safari) at desktop and phone width: the three workbook kinds, the colour switch and copying. It was not checked with a screen reader.

## Privacy

The page reads the file with the browser's own file reader and does the work in a Web Worker on your device. It makes no requests except for its own files and the samples; a content security policy blocks anything else. It saves nothing: no cookies, no local storage. Closing the tab forgets everything.

## Limits

- The dates must be evenly spaced: by hour, day, week, month, quarter or year. Nothing finer than an hour. Hourly data must sit on the hour, and clock changes are not adjusted.
- Workbooks with a password, and those from Excel 95 or older, are refused with a message. Formula cells use the result stored in the file. Tested with files written by openpyxl, xlwt and odfpy and by hand; files saved by Excel, Numbers, Google Sheets or LibreOffice themselves were not tried.
- Leaving a period out is for one-offs. For festivals that come back, mark them under "Festivals and special dates".
- The run-out estimate looks no further than the forecast. Forecast further ahead to see further.
- A yearly pattern in daily data is found only with two full years of history, and only as a smooth wave: a sharp peak of a few days is better marked under "Festivals and special dates".
- Weekly data uses 52 weeks as a year, so "the same week last year" drifts by a day or two each year. "Two patterns at once" follows the true year.
- A marked festival is taken to do the same each time, as a percentage. It is spread evenly over the days marked. With one or two past festivals the measured effect is rough. In monthly data a festival that always falls in the same month cannot be told apart from that month, and needs no marking.
- The built-in Diwali and Eid dates run from 2015 to 2030, are for India, and can differ by a day from place to place.
- No outside information: no prices, weather or public holidays, apart from the dates you mark yourself.
- The seasonal models need two full seasons of history, so two years for monthly or weekly data.
- Each product is forecast on its own. The page forecasts 60 series at a time; the command line tool does all of them.
- Ranges assume the future misses look like the past ones. See "Where it does badly".
- Tested in Chrome. It should work in current Firefox and Safari, which support the same features, but that was not checked.
- The page and messages are in English only.

## Decisions made for the owner to confirm

These were choices with more than one reasonable answer. Each took the cautious side and is easy to overturn.

1. **Excel files are read by a small reader written for this project, not by a bundled library.** This keeps the project free of dependencies and of other people's licences. The cost is a narrower reader: no workbooks older than Excel 97, no password-protected files, and it was tested with workbooks written by openpyxl and by hand, not with files saved by Excel, Numbers or Google Sheets themselves.
2. **When a workbook has several sheets, the first sheet that holds a table is read**, and the others are named so you can switch. The alternative was to stop and ask every time.
3. **A formula cell uses the result stored in the file.** Formulas are never worked out again. A workbook saved by a program that stores no results gives empty cells there.
4. **Festival dates are a start to check, not a fact to rely on.** The built-in Diwali and Eid dates are the main day in most of India. They are shown in the box so they can be changed, and the page says to check them. No festival is marked unless you add it.
5. **A period is left out only when you ask.** The tool lists unusual points but never leaves one out on its own, and every period left out is listed with a "Put back" button and in the notes of the result.
6. **Marked dates go to every method, the simple ones too.** Someone repeating last year by hand would also move the festival, so that is what a model has to beat. Otherwise marking dates would make the models look better than they are.
7. **The run-out estimate is worded as an estimate.** It says stock "may run out around" a period and "should last", gives the early and late case from the same range as the forecast, and never says how much to order or when. The existing line still applies: delivery time and how much risk of running out you accept are for you to judge.
8. **Lead time is counted in whole periods of the forecast** (days for daily data, weeks for weekly, months for monthly), and an order is taken to arrive at the end of that many periods.
9. **Stock can be given for one series or for all.** What is said about one series beats a stock list, and a list beats a figure given for all of them. `--leave-out` works the same way: with a series name it applies to that one only.
10. **Slow sellers are compared by squared misses.** A series counts as a slow seller when at least a quarter of its numbers are zero.
11. **Language stays English.** Another language needs someone who speaks it well to check the sentences, above all the verdicts.

## Contributing

Fixes, tests and new file layouts are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, conventions and what a change needs before it can be merged.

## Licence

MIT. See [LICENSE](LICENSE). The sample files are made up by `eval/make-samples.js` and contain no real data.
