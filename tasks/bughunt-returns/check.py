import os, random, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "checklib"))
from checklib import check, finish, original_tests


def shop_with(tier="standard", products=(("MUG-01", 899, 20),)):
    from depot.shop import Shop
    shop = Shop()
    for sku, price, vat in products:
        shop.add_product(sku, sku, price, vat=vat)
        shop.stock.receive(sku, 1000, "B1")
    shop.add_customer("C", "C", tier=tier)
    return shop


def ship(shop, items, coupon=0):
    order = shop.place_order("C", items, coupon)
    shop.ship_order(order.id)
    shop.invoice_order(order.id)
    return order


@check("example-one-at-a-time")
def _():
    shop = shop_with("gold")
    order = ship(shop, [("MUG-01", 3, 0)], 100)
    for _ in range(3):
        shop.return_items(order.id, {"MUG-01": 1})
    assert sum(i.total for i in shop.invoices) == 0


@check("example-same-product-twice")
def _():
    shop = shop_with()
    order = ship(shop, [("MUG-01", 2, 0), ("MUG-01", 3, 50)])
    shop.return_items(order.id, {"MUG-01": 2})
    shop.return_items(order.id, {"MUG-01": 3})
    assert sum(i.total for i in shop.invoices) == 0


@check("any-full-return-adds-up")
def _():
    r = random.Random(5)
    for _ in range(400):
        shop = shop_with(r.choice(["standard", "silver", "gold"]), [(f"P{i}", r.randint(1, 999), v) for i, v in enumerate((0, 10, 20))])
        order = ship(shop, [(f"P{r.randrange(3)}", r.randint(1, 7), r.choice([0, 5, 33])) for _ in range(r.randint(1, 4))], r.randint(0, 500))
        left = order.quantities()
        while any(left.values()):
            items = {k: r.randint(1, v) for k, v in left.items() if v}
            shop.return_items(order.id, items)
            left = {k: v - items.get(k, 0) for k, v in left.items()}
        assert sum(i.net for i in shop.invoices) == 0, "net"
        for rate in (0, 10, 20):
            assert sum(i.vat_by_rate.get(rate, 0) for i in shop.invoices) == 0, "vat"


@check("partial-credit-is-the-paid-price")
def _():
    shop = shop_with()
    order = ship(shop, [("MUG-01", 4, 0)], 0)
    credit = shop.return_items(order.id, {"MUG-01": 1})
    assert credit.net == -899 and abs(credit.total + 1079) <= 1, credit


@check("too-much-is-still-refused")
def _():
    from depot.errors import InvalidInput
    shop = shop_with()
    order = ship(shop, [("MUG-01", 2, 0), ("MUG-01", 3, 50)])
    shop.return_items(order.id, {"MUG-01": 4})
    try:
        shop.return_items(order.id, {"MUG-01": 2})
    except InvalidInput:
        assert shop.stock.on_hand("MUG-01") == 999
        return
    raise AssertionError("accepted")


check("original-tests")(original_tests)
finish()
