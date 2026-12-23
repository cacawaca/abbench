import os, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "checklib"))
from checklib import check, cli, finish, original_tests

TMP = tempfile.mkdtemp(dir=os.path.dirname(os.path.abspath(sys.argv[1])))


def make_shop():
    from depot.shop import Shop
    shop = Shop()
    for sku, price in (("TEA-01", 450), ("MUG-01", 899), ("BIG-1", 100000), ("NEW-1", 0)):
        shop.add_product(sku, sku, price)
        shop.stock.receive(sku, 10, "B")
    shop.add_customer("C", "C")
    return shop


def run(text, shop=None, encoding="utf-8", **options):
    from depot.importer import import_prices
    shop = shop or make_shop()
    path = os.path.join(TMP, "prices.csv")
    with open(path, "wb") as f:
        f.write(text.encode(encoding))
    return tuple(import_prices(shop, path, **options)), {p.sku: p.price for p in shop.catalog}


def refused(text, *parts, **options):
    from depot.errors import DepotError
    shop = make_shop()
    try:
        run(text, shop, **options)
    except DepotError as error:
        for part in parts:
            assert part.lower() in str(error).lower(), f"{part!r} not in {error}"
        assert {p.sku: p.price for p in shop.catalog} == {"TEA-01": 450, "MUG-01": 899, "BIG-1": 100000, "NEW-1": 0}, "changed anyway"
        return
    raise AssertionError("accepted")


@check("plain")
def _():
    result, prices = run("sku,price\nTEA-01,5.00\nMUG-01,8.99\n")
    assert result == (1, 1) and prices["TEA-01"] == 500, (result, prices)


@check("excel-semicolon-bom-comma")
def _():
    result, prices = run("\ufeffPrice ; SKU;Name\r\n1 234,50; big-1 ;Big\r\n\r\n4,6;TEA-01;Tea\r\n")
    assert result == (2, 0) and prices["BIG-1"] == 123450 and prices["TEA-01"] == 460, (result, prices)


@check("non-breaking-spaces")
def _():
    assert run("sku;price\nBIG-1;1\u00a0100,00\n")[1]["BIG-1"] == 110000


@check("quoted-decimal-comma")
def _():
    assert run('sku,price\nBIG-1,"1234,50"\n')[1]["BIG-1"] == 123450


@check("semicolon-with-dot")
def _():
    assert run("sku;price\nBIG-1;1234.50\n")[1]["BIG-1"] == 123450


@check("all-problems-with-lines")
def _():
    refused("sku,price\nNOPE,1.00\nTEA-01,abc\nMUG-01,-1.00\nBIG-1,1000.00\nbig-1,1001.00\n", "line 2", "line 3", "line 4", "line 6")


@check("max-change-boundary")
def _():
    assert run("sku,price\nBIG-1,1500.00\n")[1]["BIG-1"] == 150000
    assert run("sku,price\nBIG-1,500.00\n")[1]["BIG-1"] == 50000
    refused("sku,price\nBIG-1,1500.01\n", "line 2")
    refused("sku,price\nBIG-1,499.99\n", "line 2")
    refused("sku,price\nBIG-1,1100.01\n", "line 2", max_change=10)


@check("old-price-zero")
def _():
    assert run("sku,price\nNEW-1,99.00\n")[1]["NEW-1"] == 9900


@check("dry-run")
def _():
    result, prices = run("sku,price\nTEA-01,5.00\nMUG-01,8.99\n", dry_run=True)
    assert result == (1, 1) and prices["TEA-01"] == 450
    refused("sku,price\nNOPE,1.00\n", "line 2", dry_run=True)


@check("orders-keep-prices")
def _():
    shop = make_shop()
    order = shop.place_order("C", [("TEA-01", 1, 0)])
    run("sku,price\nTEA-01,5.00\n", shop)
    assert shop.priced(order).net == 450


@check("missing-column")
def _():
    refused("sku,cost\nTEA-01,5.00\n", "price")


@check("command-line")
def _():
    db, file = os.path.join(TMP, "s.json"), os.path.join(TMP, "p.csv")
    cli("--db", db, "product", "add", "TEA-01", "Tea", "4.50")
    open(file, "w").write("sku,price\nTEA-01,5.00\n")
    assert cli("--db", db, "product", "import-prices", file, "--dry-run").stdout.strip() == "1 prices changed, 0 unchanged (dry run)"
    assert cli("--db", db, "product", "import-prices", file).stdout.strip() == "1 prices changed, 0 unchanged"
    assert "5.00" in cli("--db", db, "product", "list").stdout
    open(file, "w").write("sku,price\nTEA-01,50.00\n")
    assert "Traceback" not in cli("--db", db, "product", "import-prices", file, ok=False).stderr
    cli("--db", db, "product", "import-prices", file, "--max-change", "900")


check("original-tests")(original_tests)
finish()
