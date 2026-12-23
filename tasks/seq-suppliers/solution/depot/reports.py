"""Read-only summaries. Functions return data; the CLI turns it into text."""
from . import clock
from .money import div_half_up, format_amount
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


def supplier_performance(shop):
    """[(supplier_id, received, on_time, average_days)] of suppliers with a completely received purchase.
    Days are calendar days from the day a purchase was sent to the day its last piece arrived; it is on time
    when that is at most the supplier's lead days. The average is rounded half up."""
    days = {}
    for purchase in shop.purchases:
        if purchase.status == "received":
            days.setdefault(purchase.supplier_id, []).append((purchase.received_on - purchase.sent_on).days)
    rows = []
    for supplier in shop.suppliers:
        took = days.get(supplier.id)
        if took:
            on_time = sum(1 for d in took if d <= supplier.lead_days)
            rows.append((supplier.id, len(took), on_time, div_half_up(sum(took), len(took))))
    return rows


def supplier_text(shop, rows):
    body = [[supplier_id, shop.suppliers.get(supplier_id).name, received, on_time, average]
            for supplier_id, received, on_time, average in rows]
    return table(["Supplier", "Name", "Received", "On time", "Average days"], body, right={2, 3, 4})


def sales_text(rows):
    body = [[str(day), format_amount(net), format_amount(vat), format_amount(total)] for day, net, vat, total in rows]
    body.append(["Total", *(format_amount(sum(r[i] for r in rows)) for i in (1, 2, 3))])
    return table(["Day", "Net", "VAT", "Total"], body, right={1, 2, 3})
