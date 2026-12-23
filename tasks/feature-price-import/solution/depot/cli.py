import argparse
import sys

from . import clock, importer, reports, storage
from .errors import DepotError, InvalidInput
from .invoices import render_invoice
from .money import format_amount, parse_amount
from .textfmt import table


def _items(texts):
    """'TEA-01:3' or 'TEA-01:3:10' (quantity, discount percent)"""
    items = []
    for text in texts:
        parts = text.split(":")
        if len(parts) not in (2, 3) or not all(p.isdigit() for p in parts[1:]):
            raise InvalidInput(f"expected SKU:QUANTITY or SKU:QUANTITY:DISCOUNT, got {text!r}")
        items.append((parts[0], int(parts[1]), int(parts[2]) if len(parts) == 3 else 0))
    return items


def product_add(shop, args):
    p = shop.add_product(args.sku, args.name, parse_amount(args.price), vat=args.vat, category=args.category, min_stock=args.min_stock)
    print(f"added {p.sku}")


def product_list(shop, args):
    rows = [[p.sku, p.name, format_amount(p.price), f"{p.vat}%", p.category, shop.stock.available(p.sku)] for p in shop.catalog]
    print(table(["SKU", "Name", "Price", "VAT", "Category", "Available"], rows, right={2, 3, 5}))


def product_import_prices(shop, args):
    changed, unchanged = importer.import_prices(shop, args.file, args.dry_run, args.max_change)
    print(f"{changed} prices changed, {unchanged} unchanged{' (dry run)' if args.dry_run else ''}")


def customer_add(shop, args):
    print(f"added {shop.add_customer(args.id, args.name, tier=args.tier, email=args.email).id}")


def stock_receive(shop, args):
    expires = clock.parse_date(args.expires) if args.expires else None
    shop.stock.receive(shop.catalog.get(args.sku).sku, args.quantity, args.batch, expires)
    print(f"{args.sku}: {shop.stock.on_hand(args.sku)} on hand")


def stock_import(shop, args):
    print(f"{importer.import_delivery(shop, args.file)} rows booked")


def order_place(shop, args):
    order = shop.place_order(args.customer, _items(args.items), parse_amount(args.coupon))
    print(f"{order.id} confirmed, total {format_amount(shop.priced(order).total)}")


def order_ship(shop, args):
    print(f"{shop.ship_order(args.order).id} shipped")


def order_cancel(shop, args):
    print(f"{shop.cancel_order(args.order).id} cancelled")


def order_invoice(shop, args):
    invoice = shop.invoice_order(args.order)
    order = shop.orders.get(args.order)
    print(render_invoice(invoice, shop.customers.get(order.customer_id), shop.priced(order)))


def order_return(shop, args):
    credit = shop.return_items(args.order, {sku: quantity for sku, quantity, _ in _items(args.items)})
    print(f"credit note {credit.number}: {format_amount(credit.total)}")


def report_sales(shop, args):
    print(reports.sales_text(reports.sales_by_day(shop.invoices, args.start, args.end)))


def report_low_stock(shop, args):
    print(table(["SKU", "Name", "Available", "Minimum"], reports.low_stock(shop), right={2, 3}))


def report_expiring(shop, args):
    print(table(["SKU", "Batch", "Expires", "Quantity"], reports.expiring(shop, args.days), right={3}))


def build_parser():
    parser = argparse.ArgumentParser(prog="depot")
    parser.add_argument("--db", default="depot.json")
    parser.add_argument("--today", type=clock.parse_date, help="pretend it is this day")
    areas = parser.add_subparsers(dest="area", required=True)

    def command(area, name, func, *arguments):
        p = area.add_parser(name)
        for flags, options in arguments:
            p.add_argument(*flags, **options)
        p.set_defaults(func=func)

    def arg(*flags, **options):
        return flags, options

    product = areas.add_parser("product").add_subparsers(required=True)
    command(product, "add", product_add, arg("sku"), arg("name"), arg("price"), arg("--vat", type=int, default=20),
            arg("--category", default="other"), arg("--min-stock", type=int, default=0))
    command(product, "list", product_list)
    command(product, "import-prices", product_import_prices, arg("file"), arg("--dry-run", action="store_true"),
            arg("--max-change", type=int, default=50))

    customer = areas.add_parser("customer").add_subparsers(required=True)
    command(customer, "add", customer_add, arg("id"), arg("name"), arg("--tier", default="standard"), arg("--email", default=""))

    stock = areas.add_parser("stock").add_subparsers(required=True)
    command(stock, "receive", stock_receive, arg("sku"), arg("quantity", type=int), arg("--batch", required=True), arg("--expires"))
    command(stock, "import", stock_import, arg("file"))

    order = areas.add_parser("order").add_subparsers(required=True)
    command(order, "place", order_place, arg("customer"), arg("items", nargs="+"), arg("--coupon", default="0"))
    for name, func in (("ship", order_ship), ("cancel", order_cancel), ("invoice", order_invoice)):
        command(order, name, func, arg("order"))
    command(order, "return", order_return, arg("order"), arg("items", nargs="+"))

    report = areas.add_parser("report").add_subparsers(required=True)
    period = (arg("--from", dest="start", type=clock.parse_date), arg("--to", dest="end", type=clock.parse_date))
    command(report, "sales", report_sales, *period)
    command(report, "low-stock", report_low_stock)
    command(report, "expiring", report_expiring, arg("--days", type=int, default=30))
    return parser


def main(argv=None):
    try:
        args = build_parser().parse_args(argv)
        if args.today:
            clock.set_today(args.today)
        shop = storage.load(args.db)
        args.func(shop, args)
        if args.area != "report":
            storage.save(shop, args.db)
        return 0
    except DepotError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    finally:
        clock.set_today(None)
