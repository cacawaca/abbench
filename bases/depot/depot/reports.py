"""Read-only summaries. Functions return data; the CLI turns it into text."""
from . import clock
from .money import format_amount
from .textfmt import table


def _in_period(day, start, end):
    return (start is None or day >= start) and (end is None or day <= end)


def sales_by_day(invoices, start=None, end=None):
    """[(day, net, vat, total)]; credit notes reduce the day they were made on."""
    days = {}
    for invoice in invoices:
        if _in_period(invoice.day, start, end):
            net, vat = days.get(invoice.day, (0, 0))
            days[invoice.day] = (net + invoice.net, vat + sum(invoice.vat_by_rate.values()))
    return [(day, net, vat, net + vat) for day, (net, vat) in sorted(days.items())]


def sales_by_category(shop, start=None, end=None):
    """[(category, quantity, net)] of shipped orders, the biggest first."""
    totals = {}
    for order in shop.orders:
        if order.shipped_on and _in_period(order.shipped_on, start, end):
            for line in shop.priced(order).lines:
                category = shop.catalog.get(line.sku).category
                quantity, net = totals.get(category, (0, 0))
                totals[category] = (quantity + line.quantity, net + line.net)
    return sorted(((c, q, n) for c, (q, n) in totals.items()), key=lambda r: (-r[2], r[0]))


def top_customers(shop, limit=10, start=None, end=None):
    totals = {}
    for invoice in shop.invoices:
        if _in_period(invoice.day, start, end):
            totals[invoice.customer_id] = totals.get(invoice.customer_id, 0) + invoice.net
    ranked = sorted(totals.items(), key=lambda item: (-item[1], item[0]))[:limit]
    return [(customer_id, shop.customers.get(customer_id).name, net) for customer_id, net in ranked]


def low_stock(shop):
    """[(sku, name, available, min_stock)] of active products below their minimum."""
    rows = []
    for product in shop.catalog:
        available = shop.stock.available(product.sku)
        if product.active and available < product.min_stock:
            rows.append((product.sku, product.name, available, product.min_stock))
    return rows


def expiring(shop, days):
    """[(sku, batch, expires, quantity)] of batches that expire within `days` days, or have expired."""
    today = clock.today()
    rows = [
        (product.sku, batch, expires, quantity)
        for product in shop.catalog
        for batch, expires, quantity in shop.stock.batches(product.sku)
        if expires and (expires - today).days <= days
    ]
    return sorted(rows, key=lambda r: (r[2], r[0], r[1]))


def sales_text(rows):
    body = [[str(day), format_amount(net), format_amount(vat), format_amount(total)] for day, net, vat, total in rows]
    body.append(["Total", *(format_amount(sum(r[i] for r in rows)) for i in (1, 2, 3))])
    return table(["Day", "Net", "VAT", "Total"], body, right={1, 2, 3})
