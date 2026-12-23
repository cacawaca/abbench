"""The whole shop as one JSON file."""
import datetime
import json
import os
from dataclasses import asdict

from .catalog import Catalog, Product
from .customers import Customer, Customers
from .errors import InvalidInput
from .invoices import Invoice
from .orders import Order, OrderLine, Orders
from .returns import Return
from .shop import Shop
from .stock import Movement, Stock

VERSION = 2


def _default(value):
    if isinstance(value, datetime.date):
        return value.isoformat()
    raise TypeError(type(value))


def _day(text):
    return datetime.date.fromisoformat(text) if text else None


def to_dict(shop):
    return {
        "version": VERSION,
        "products": [asdict(p) for p in shop.catalog],
        "customers": [asdict(c) for c in shop.customers],
        "movements": [asdict(m) for m in shop.stock.movements],
        "reservations": shop.stock.reservations,
        "orders": [asdict(o) for o in shop.orders],
        "invoices": [asdict(i) for i in shop.invoices],
        "returns": [asdict(r) for r in shop.returns],
    }


def _order(data):
    data = dict(data)
    data["created"] = _day(data["created"])
    data["shipped_on"] = _day(data.get("shipped_on"))
    data["lines"] = [OrderLine(**line) for line in data["lines"]]
    data["history"] = [(_day(day), status) for day, status in data["history"]]
    return Order(**data)


def from_dict(data):
    if data.get("version", 1) > VERSION:
        raise InvalidInput(f"the file was written by a newer version ({data['version']})")
    return Shop(
        Catalog(Product(**p) for p in data["products"]),
        Customers(Customer(**c) for c in data["customers"]),
        Stock(
            [Movement(**{**m, "day": _day(m["day"]), "expires": _day(m.get("expires"))}) for m in data["movements"]],
            data.get("reservations"),
        ),
        Orders(_order(o) for o in data["orders"]),
        [
            Invoice(**{**i, "day": _day(i["day"]), "vat_by_rate": {int(r): v for r, v in i["vat_by_rate"].items()}})
            for i in data["invoices"]
        ],
        [Return(r["order_id"], _day(r["day"]), {int(k): v for k, v in r["items"].items()}) for r in data.get("returns", [])],
    )


def load(path):
    if not os.path.exists(path):
        return Shop()
    with open(path, encoding="utf-8") as f:
        return from_dict(json.load(f))


def save(shop, path):
    temp = f"{path}.tmp"
    with open(temp, "w", encoding="utf-8") as f:
        json.dump(to_dict(shop), f, ensure_ascii=False, indent=1, default=_default)
    os.replace(temp, path)
