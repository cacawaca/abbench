"""CSV files from suppliers."""
import csv

from .clock import parse_date
from .errors import DepotError, InvalidInput

DELIVERY_COLUMNS = ["sku", "quantity", "batch", "expires"]


def read_rows(path, columns):
    with open(path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        missing = [c for c in columns if c not in (reader.fieldnames or [])]
        if missing:
            raise InvalidInput(f"{path}: missing column {', '.join(missing)}")
        return [(reader.line_num, row) for row in reader]


def import_delivery(shop, path):
    """Books all rows or none. Returns the number of booked rows; raises with all problems at once."""
    problems = []
    booked = []
    for line, row in read_rows(path, DELIVERY_COLUMNS):
        try:
            product = shop.catalog.get(row["sku"].strip())
            if not row["quantity"].strip().isdigit():
                raise InvalidInput(f"not a quantity: {row['quantity']!r}")
            expires = parse_date(row["expires"].strip()) if row["expires"].strip() else None
            booked.append((product.sku, int(row["quantity"]), row["batch"].strip(), expires))
        except DepotError as error:
            problems.append(f"line {line}: {error}")
    if problems:
        raise InvalidInput("nothing was imported\n" + "\n".join(problems))
    for sku, quantity, batch, expires in booked:
        shop.stock.receive(sku, quantity, batch, expires)
    return len(booked)
