"""Makes test/fixtures/shop.xlsx, a small made-up workbook used by test/xlsx.test.js.

    pip install -r reference/requirements.txt
    python reference/make_workbook.py

The workbook is written by openpyxl, a different program from the reader under test, with the features a
real file has: packed parts, shared strings, real date cells, number formats, a formula, an empty row, a notes sheet first and the data sheet second.
"""
import datetime
import pathlib
import random

from openpyxl import Workbook

random.seed(7)
book = Workbook()
notes = book.active
notes.title = "Read me"
notes["A1"] = "Made-up numbers for testing. Nothing here is real."

sales = book.create_sheet("Monthly sales")
sales.append(["Month", "Sales (Rs)", "Bills", "Note"])
year, month = 2021, 1
for i in range(48):
    season = 1.35 if month in (10, 11) else 0.9 if month in (6, 7) else 1.0
    amount = round((150000 + 1200 * i) * season + random.uniform(-6000, 6000))
    row = [datetime.date(year, month, 1), amount, 300 + i + random.randint(-15, 15), None]
    if i == 20:
        row[3] = 'Shop "shut" for repairs & paint <1 week>'
    sales.append(row)
    cell = sales.cell(row=sales.max_row, column=1)
    cell.number_format = "mmm yyyy"
    sales.cell(row=sales.max_row, column=2).number_format = "#,##0"
    if i == 30:
        sales.append([None, None, None, None])
    month += 1
    if month == 13:
        year, month = year + 1, 1
sales["F1"] = "Total"
sales["F2"] = "=SUM(B2:B50)"

daily = book.create_sheet("Daily units")
daily.append(["Date", "Product", "Units"])
day = datetime.date(2024, 2, 26)
for i in range(10):
    for product, base in (("Tea 250g", 30), ("Bath soap", 20)):
        daily.append([day + datetime.timedelta(days=i), product, base + random.randint(-5, 5)])
        daily.cell(row=daily.max_row, column=1).number_format = "dd/mm/yyyy"

out = pathlib.Path(__file__).resolve().parent.parent / "test" / "fixtures" / "shop.xlsx"
book.save(out)
print("wrote", out.name)
