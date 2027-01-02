"""Makes test/fixtures/shop.xlsx, shop.xls and shop.ods, small made-up workbooks used by test/xlsx.test.js.

    pip install -r reference/requirements.txt
    python reference/make_workbook.py

They are written by openpyxl, xlwt and odfpy, different programs from the readers under test, with the features a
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

# The same cells again as an old .xls file, with enough long text that the list of texts spans several records.
# One sheet more: hourly rows, where the time of day matters.
import xlwt  # noqa: E402
from odf import table, text  # noqa: E402
from odf.opendocument import OpenDocumentSpreadsheet  # noqa: E402

hourly = [["Hour", "Visitors"]] + [
    [datetime.datetime(2024, 3, 1) + datetime.timedelta(hours=i), 20 + (i % 24) + i % 5] for i in range(72)]
sheets = [(s.title, [[c.value for c in row] for row in s.iter_rows()]) for s in book.worksheets] + [("Hourly", hourly)]
long = [["Text"]] + [[f"Line {i} " + ("\u0939\u093f\u0928\u094d\u0926\u0940 " if i % 3 == 0 else "caf\u00e9 ") * (i % 40 + 1)] for i in range(300)]
sheets.append(("Long texts", long))

old = xlwt.Workbook()
day_style, time_style = xlwt.easyxf(num_format_str="dd/mm/yyyy"), xlwt.easyxf(num_format_str="yyyy-mm-dd hh:mm")
for title, rows in sheets:
    sheet = old.add_sheet(title)
    for r, row in enumerate(rows):
        for c, v in enumerate(row):
            if v is None:
                continue
            if isinstance(v, str) and v.startswith("="):
                sheet.write(r, c, xlwt.Formula(v[1:]))
            elif isinstance(v, datetime.date):
                timed = isinstance(v, datetime.datetime) and title == "Hourly"
                sheet.write(r, c, v, time_style if timed else day_style)
            else:
                sheet.write(r, c, v)
old.save(str(out.with_suffix(".xls")))

doc = OpenDocumentSpreadsheet()
for title, rows in sheets:
    t = table.Table(name=title)
    for row in rows:
        line = table.TableRow()
        for v in row:
            if v is None or (isinstance(v, str) and v.startswith("=")):
                cell = table.TableCell()
            elif isinstance(v, datetime.date):
                timed = title == "Hourly"
                cell = table.TableCell(valuetype="date", datevalue=v.strftime("%Y-%m-%dT%H:%M:%S" if timed else "%Y-%m-%d"))
                cell.addElement(text.P(text=v.strftime("%d %b %y")))  # what is shown is not what should be read
            elif isinstance(v, str):
                cell = table.TableCell(valuetype="string")
                cell.addElement(text.P(text=v))
            else:
                cell = table.TableCell(valuetype="float", value=v)
                cell.addElement(text.P(text=f"{v:,}"))
            line.addElement(cell)
        t.addElement(line)
    t.addElement(table.TableRow(numberrowsrepeated=1000000))
    doc.spreadsheet.addElement(t)
doc.save(str(out.with_suffix(".ods")))
print("wrote shop.xls and shop.ods")
