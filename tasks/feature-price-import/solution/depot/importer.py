"""CSV files from suppliers."""
import csv
import re

from .clock import parse_date
from .errors import DepotError, InvalidInput
from .money import parse_amount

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


def _price_rows(path):
    """[(line number, sku, price text)] of a price list, whatever separator and column order it has."""
    with open(path, newline="", encoding="utf-8-sig") as f:
        text = f.read()
    first = text.lstrip("\r\n").split("\n", 1)[0]
    reader = csv.reader(text.splitlines(keepends=True), delimiter=";" if ";" in first else ",")
    columns = None
    rows = []
    for row in reader:
        if not any(cell.strip() for cell in row):
            continue
        if columns is None:
            columns = [cell.strip().lower() for cell in row]
            missing = [c for c in ("sku", "price") if c not in columns]
            if missing:
                raise InvalidInput(f"{path}: missing column {', '.join(missing)}")
            continue
        cells = dict(zip(columns, row))
        rows.append((reader.line_num, cells.get("sku", "").strip().upper(), cells.get("price", "")))
    if columns is None:
        raise InvalidInput(f"{path}: missing column sku, price")
    return rows


def _parse_price(text):
    price = parse_amount(re.sub(r"[\s\u00a0\u202f]", "", text).replace(",", "."))
    if price < 0:
        raise InvalidInput(f"a price cannot be negative: {text.strip()}")
    return price


def import_prices(shop, path, dry_run=False, max_change=50):
    """Sets all prices or none. Returns (changed, unchanged); raises with all problems at once."""
    problems = []
    prices = {}
    for line, sku, text in _price_rows(path):
        try:
            product = shop.catalog.get(sku)
            price = _parse_price(text)
            if sku in prices:
                raise InvalidInput(f"{sku} is in the file twice")
            if product.price and abs(price - product.price) * 100 > max_change * product.price:
                raise InvalidInput(f"the price of {sku} changes by more than {max_change}%")
            prices[sku] = price
        except DepotError as error:
            problems.append(f"line {line}: {error}")
    if problems:
        raise InvalidInput("nothing was imported\n" + "\n".join(problems))
    changed = {sku: price for sku, price in prices.items() if shop.catalog.get(sku).price != price}
    if not dry_run:
        for sku, price in changed.items():
            shop.catalog.set_price(sku, price)
    return len(changed), len(prices) - len(changed)
