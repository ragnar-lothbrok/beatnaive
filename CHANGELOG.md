# Changelog

## Unreleased

- Festivals and special dates: mark them on past and coming dates, and their measured effect moves with them.
- Hourly, quarterly and yearly data, and adding periods up into quarters or years.
- Stock in hand and delivery time for each product, a stock list on the command line, and run-out columns in the CSV.
- `--leave-out` can name one series.
- More than 60 products: go through them 60 at a time or find one by name.
- A new method, "Two patterns at once": weekly and yearly for daily data, a true year for weekly data, daily and weekly for hourly data.
- Old Excel (.xls, 97 to 2003) and LibreOffice (.ods) workbooks.
- Copy the result as text, and print it or save it as PDF.
- Slow sellers are compared by the root of the mean squared miss. Wrong wins on them fell from 7.6% to 0.4%.
- Ranges for totals are wider. An 80% range held 83% of the time, up from 74%.
- Fixed: the time of day in a workbook's date cells was dropped.
- Fixed: a semicolon or tab inside a cell could split a comma file in the wrong places.
- Fixed: `buildSeries` returns the same keys while the date order is still a question.
- New look for the tool and the docs: a racing form, where each method is a runner and its distance from the winning post is its average miss. Light and dark, with a switch that saves nothing.
- The page opens on a worked, made-up example instead of an empty form.
- When no date or number column is recognised, the column pickers stay open so one can be chosen.
- Titles, descriptions, preview picture, site map and plain-language questions and answers for search.
- Excel workbooks, pasted cells, leaving out a one-off period, and when stock in hand may run out.

## 0.1.0

- First version: nine methods, testing on past points, the verdict, measured ranges, unusual points, the CSV download, the page, the command line tool and the engine.
