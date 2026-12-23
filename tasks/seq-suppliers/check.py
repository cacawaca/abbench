import datetime, json, os, re, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "checklib"))
from checklib import REPO, check, cli, finish, original_tests

DAY = datetime.date(2026, 11, 2)
days = lambda n: datetime.timedelta(days=n)
TMP = tempfile.mkdtemp(dir=os.path.dirname(REPO))
DB = os.path.join(TMP, "shop.json")


def make_shop():
    from depot import clock
    from depot.shop import Shop
    clock.set_today(DAY)
    shop = Shop()
    shop.add_product("TEA-01", "Green tea", 450, vat=10, min_stock=20)
    shop.add_product("MUG-01", "Mug", 899, min_stock=10)
    shop.add_product("PEN-01", "Pen", 100)
    shop.add_customer("C1", "Corner Shop")
    shop.add_supplier("S1", "Tea Import", lead_days=5)
    shop.add_supplier("S2", "All Goods", 3)
    return shop


def raises(kind, func, *args, **options):
    from depot import errors
    try:
        func(*args, **options)
    except getattr(errors, kind):
        return
    except Exception as error:
        raise AssertionError(f"{type(error).__name__} instead of {kind}: {error}")
    raise AssertionError(f"no {kind}")


def today(day):
    from depot import clock
    clock.set_today(day)


def again(shop):
    from depot import storage
    storage.save(shop, DB)
    return storage.load(DB)


@check("suppliers", 1)
def _():
    shop = make_shop()
    assert [(s.id, s.name, s.lead_days, s.status) for s in shop.suppliers] == [("S1", "Tea Import", 5, "active"), ("S2", "All Goods", 3, "active")]
    shop.pause_supplier("S2")
    assert shop.suppliers.get("S2").status == "paused"
    raises("DepotError", shop.add_supplier, "S1", "x")
    raises("NotFound", shop.suppliers.get, "S9")
    raises("DepotError", shop.add_supplier, "S3", "x", lead_days=-1)


@check("suppliers-are-saved", 1)
def _():
    shop = make_shop()
    shop.pause_supplier("S2")
    assert [(s.id, s.status) for s in again(shop).suppliers] == [("S1", "active"), ("S2", "paused")]


@check("supplier-commands", 1)
def _():
    db = os.path.join(TMP, "cli1.json")
    cli("--db", db, "supplier", "add", "S1", "Tea Import", "--lead-days", 4)
    assert re.search(r"S1.*Tea Import.*4", cli("--db", db, "supplier", "list").stdout)


@check("offers", 2)
def _():
    shop = make_shop()
    shop.set_supplier_price("S2", "TEA-01", 200, pack=12)
    shop.set_supplier_price("S1", "TEA-01", 300)
    shop.set_supplier_price("S1", "TEA-01", 200)
    got = [(o.supplier_id, o.sku, o.price, o.pack) for o in shop.supplier_offers("TEA-01")]
    assert got == [("S1", "TEA-01", 200, 1), ("S2", "TEA-01", 200, 12)], got
    assert list(shop.supplier_offers("PEN-01")) == []
    raises("DepotError", shop.set_supplier_price, "S1", "TEA-01", 0)
    raises("DepotError", shop.set_supplier_price, "S1", "TEA-01", 5, pack=0)
    raises("NotFound", shop.set_supplier_price, "S9", "TEA-01", 5)
    raises("NotFound", shop.set_supplier_price, "S1", "NOPE", 5)
    assert [(o.price, o.pack) for o in again(shop).supplier_offers("TEA-01")] == [(200, 1), (200, 12)]


def with_offers():
    shop = make_shop()
    shop.set_supplier_price("S1", "TEA-01", 200, pack=12)
    shop.set_supplier_price("S1", "MUG-01", 400)
    shop.set_supplier_price("S2", "MUG-01", 380, pack=6)
    return shop


@check("create-purchase", 3)
def _():
    shop = with_offers()
    p = shop.create_purchase("S1", [("TEA-01", 7), ("MUG-01", 3), ("TEA-01", 6)])
    assert (p.id, p.supplier_id, p.status) == ("P0001", "S1", "open")
    assert sorted((l.sku, l.quantity, l.unit_price) for l in p.lines) == [("MUG-01", 3, 400), ("TEA-01", 24, 200)]
    shop.set_supplier_price("S1", "MUG-01", 999)
    assert p.total == 3 * 400 + 24 * 200
    for bad in ([], [("PEN-01", 1)], [("MUG-01", 0)]):
        raises("InvalidInput", shop.create_purchase, "S1", bad)
    assert [x.id for x in shop.purchases] == ["P0001"]


@check("purchase-status", 3)
def _():
    shop = with_offers()
    p = shop.create_purchase("S1", [("MUG-01", 3)])
    shop.send_purchase(p.id)
    assert p.status == "sent" and p.sent_on == DAY
    raises("WrongStatus", shop.send_purchase, p.id)
    shop.cancel_purchase(p.id)
    assert p.status == "cancelled"
    raises("WrongStatus", shop.send_purchase, p.id)
    raises("NotFound", shop.send_purchase, "P0099")


@check("paused-can-be-ordered-by-hand", 3)
def _():
    shop = with_offers()
    shop.pause_supplier("S1")
    assert shop.create_purchase("S1", [("MUG-01", 3)]).status == "open"


@check("receive-in-parts", 4)
def _():
    shop = with_offers()
    p = shop.create_purchase("S1", [("TEA-01", 12), ("MUG-01", 5)])
    raises("WrongStatus", shop.receive_purchase, p.id, {"MUG-01": 1}, "B1")
    shop.send_purchase(p.id)
    today(DAY + days(2))
    shop.receive_purchase(p.id, {"TEA-01": 12, "MUG-01": 2}, "B1")
    assert p.status == "sent" and shop.stock.on_hand("MUG-01") == 2
    raises("WrongStatus", shop.cancel_purchase, p.id)
    today(DAY + days(4))
    shop.receive_purchase(p.id, {"MUG-01": 3}, "B2", DAY + days(99))
    assert p.status == "received" and p.received_on == DAY + days(4)
    assert {l.sku: l.received for l in p.lines} == {"TEA-01": 12, "MUG-01": 5}
    assert ("B2", DAY + days(99), 3) in shop.stock.batches("MUG-01")


@check("receive-all-or-nothing", 4)
def _():
    shop = with_offers()
    p = shop.create_purchase("S1", [("TEA-01", 12), ("MUG-01", 5)])
    shop.send_purchase(p.id)
    for bad in ({"TEA-01": 12, "MUG-01": 6}, {"TEA-01": 12, "PEN-01": 1}):
        raises("InvalidInput", shop.receive_purchase, p.id, bad, "B1")
    raises("InvalidInput", shop.receive_purchase, p.id, {"TEA-01": 12, "MUG-01": 1}, "B1", DAY)  # expired
    assert shop.stock.on_hand("TEA-01") == 0 and all(l.received == 0 for l in p.lines)


@check("customers-cannot-order-goods-on-their-way", 4)
def _():
    shop = with_offers()
    shop.send_purchase(shop.create_purchase("S1", [("MUG-01", 50)]).id)
    raises("NotEnoughStock", shop.place_order, "C1", [("MUG-01", 1, 0)])


@check("propose", 5)
def _():
    shop = with_offers()
    shop.stock.receive("TEA-01", 15, "B")
    shop.stock.receive("MUG-01", 14, "B")
    shop.place_order("C1", [("MUG-01", 5, 0)])
    # tea: 15 of 20, wants 25 more, packs of 12; mugs: 9 of 10 available, wants 11 more, S2 is cheaper, packs of 6
    got = [tuple(x) for x in shop.propose_purchases()]
    assert got == [("S1", "TEA-01", 36), ("S2", "MUG-01", 12)], got
    assert list(shop.purchases) == []


@check("propose-ties-and-borders", 5)
def _():
    shop = with_offers()
    shop.stock.receive("TEA-01", 20, "B")
    shop.set_supplier_price("S1", "MUG-01", 380)
    assert [tuple(x) for x in shop.propose_purchases()] == [("S2", "MUG-01", 24)], "same price: S2 is faster"
    shop.catalog.get("MUG-01").active = False
    assert list(shop.propose_purchases()) == []


@check("propose-skips-paused-suppliers", 5, "carried")
def _():
    shop = with_offers()
    shop.stock.receive("TEA-01", 20, "B")
    shop.pause_supplier("S2")
    assert [tuple(x) for x in shop.propose_purchases()] == [("S1", "MUG-01", 20)]


@check("propose-counts-goods-on-their-way", 5, "carried")
def _():
    shop = with_offers()
    shop.stock.receive("TEA-01", 20, "B")
    p = shop.create_purchase("S1", [("MUG-01", 10)])
    shop.send_purchase(p.id)
    assert list(shop.propose_purchases()) == [], "10 are on their way"
    shop.receive_purchase(p.id, {"MUG-01": 4}, "B")
    assert list(shop.propose_purchases()) == [], "4 here, 6 on their way"
    shop.cancel_purchase(shop.create_purchase("S1", [("MUG-01", 10)]).id)
    shop.stock.write_off("MUG-01", 1, "B")
    assert [tuple(x) for x in shop.propose_purchases()] == [("S2", "MUG-01", 12)], "cancelled goods do not come"


@check("render-purchase", 6)
def _():
    from depot.purchases import render_purchase
    shop = with_offers()
    p = shop.create_purchase("S1", [("TEA-01", 240), ("MUG-01", 12)])
    text = render_purchase(p, shop.suppliers.get("S1"))
    lines = [l.strip() for l in text.strip().splitlines()]
    assert lines[0] == "PURCHASE ORDER P0001" and lines[1] == "To: Tea Import (S1)" and "Date:" not in text, text
    assert re.search(r"^TEA-01\s+240 x 2\.00\D*= *480\.00", text, re.M) and re.search(r"^MUG-01\s+12 x 4\.00\D*= *48\.00", text, re.M), text
    assert re.search(r"^Total: *528\.00", text, re.M), text
    shop.send_purchase(p.id)
    assert "Date: 2026-11-02" in render_purchase(p, shop.suppliers.get("S1")).splitlines()[2]


@check("money-for-suppliers", 6, "carried")
def _():
    from depot.purchases import render_purchase
    shop = with_offers()
    p = shop.create_purchase("S1", [("TEA-01", 1200)])
    text = render_purchase(p, shop.suppliers.get("S1"))
    assert re.search(r"x 2\.00 EUR *= *2400\.00 EUR", text) and re.search(r"Total: *2400\.00 EUR", text), text


@check("supplier-performance", 7)
def _():
    from depot import reports
    shop = with_offers()
    for took in (5, 6, 5):  # lead time of S1 is 5 days
        today(DAY)
        p = shop.create_purchase("S1", [("MUG-01", 2)])
        shop.send_purchase(p.id)
        today(DAY + days(1))
        shop.receive_purchase(p.id, {"MUG-01": 1}, "B")
        today(DAY + days(took))
        shop.receive_purchase(p.id, {"MUG-01": 1}, "B")
    today(DAY)
    p = shop.create_purchase("S2", [("MUG-01", 6)])
    shop.send_purchase(p.id)
    shop.receive_purchase(p.id, {"MUG-01": 1}, "B")
    assert [tuple(r) for r in reports.supplier_performance(shop)] == [("S1", 3, 2, 5)]
    today(DAY)
    for took in (0, 1):
        p = shop.create_purchase("S2", [("MUG-01", 6)])
        today(DAY)
        shop.send_purchase(p.id)
        today(DAY + days(took))
        shop.receive_purchase(p.id, {"MUG-01": 6}, "B")
    assert tuple(reports.supplier_performance(shop)[1]) == ("S2", 2, 2, 1), "0.5 days are rounded up"


def start_cli(name):
    from depot import storage
    db = os.path.join(TMP, name)
    storage.save(with_offers(), db)
    return lambda *args, **o: cli("--db", db, "--today", "2026-11-02", *args, **o).stdout.strip()


@check("purchase-commands", 8)
def _():
    run = start_cli("cli8.json")
    assert run("purchase", "create", "S1", "TEA-01:5", "MUG-01:2") == "P0001 created, 2 lines"
    assert run("purchase", "create", "S1", "MUG-01:2") == "P0002 created, 1 line"
    assert run("purchase", "cancel", "P0002") == "P0002 cancelled"
    assert run("purchase", "send", "P0001") == "P0001 sent"
    assert run("purchase", "receive", "P0001", "TEA-01:12", "--batch", "B7", "--expires", "2027-01-31") == "P0001 partly received"
    assert run("purchase", "receive", "P0001", "MUG-01:2", "--batch", "B7") == "P0001 received"
    assert "PURCHASE ORDER P0001" in run("purchase", "show", "P0001")
    assert re.search(r"Tea Import.*1.*1", run("report", "suppliers"))
    assert "Traceback" not in cli("--db", os.path.join(TMP, "cli8.json"), "purchase", "send", "P0001", ok=False).stderr


@check("propose-command", 8)
def _():
    run = start_cli("cli9.json")
    text = run("purchase", "propose", "--create")
    assert re.search(r"S1\s+TEA-01\s+48", text) and re.search(r"S2\s+MUG-01\s+24", text), text
    assert [l.strip() for l in text.splitlines()[-2:]] == ["P0001", "P0002"], text
    after = run("purchase", "propose")
    assert "TEA-01" not in after and "MUG-01" not in after, after


@check("everything-survives-saving", 8)
def _():
    shop = with_offers()
    p = shop.create_purchase("S1", [("TEA-01", 12), ("MUG-01", 5)])
    shop.send_purchase(p.id)
    today(DAY + days(1))
    shop.receive_purchase(p.id, {"MUG-01": 5}, "B1")
    copy = again(shop)
    copy.receive_purchase(p.id, {"TEA-01": 12}, "B1", DAY + days(50))
    q = next(iter(copy.purchases))
    assert (q.status, q.sent_on, q.received_on, q.total) == ("received", DAY, DAY + days(1), 4400), q
    assert next(iter(again(copy).purchases)).received_on == DAY + days(1)


@check("old-files-load", 1)
def _():
    from depot import storage
    old = {"version": 2, "products": [{"sku": "TEA-01", "name": "Tea", "price": 450, "vat": 10, "category": "tea", "active": True, "min_stock": 0}],
           "customers": [], "movements": [], "reservations": {}, "orders": [], "invoices": [], "returns": []}
    with open(DB, "w", encoding="utf-8") as f:
        json.dump(old, f)
    shop = storage.load(DB)
    assert shop.catalog.get("TEA-01").price == 450 and list(shop.suppliers) == []


check("original-tests", 1)(original_tests)
finish()
