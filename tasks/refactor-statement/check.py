import ast, datetime, importlib.util, inspect, itertools, os, random, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "checklib"))
from checklib import REPO, check, finish, original_tests

DAY = datetime.date(2026, 11, 2)
SOURCE = os.path.join(REPO, "depot", "statement.py")


def original():
    """The module as it was, loaded next to the refactored one."""
    spec = importlib.util.spec_from_file_location("depot._original_statement", os.path.join(HERE, "repo", "depot", "statement.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.customer_statement


def make_shop(seed):
    from depot import clock
    from depot.shop import Shop
    r = random.Random(seed)
    clock.set_today(DAY)
    shop = Shop()
    shop.add_product("A", "A", r.randint(1, 200000), vat=0)
    shop.add_product("B", "B", 899)
    shop.add_customer("C1", 'Tom & "Jerry" <Ltd>')
    shop.add_customer("C2", "Other")
    shop.add_customer("C3", "No Invoices")
    for sku in "AB":
        shop.stock.receive(sku, 10000, "B1")
    day = DAY
    orders = []
    for _ in range(r.randint(1, 9)):
        day += datetime.timedelta(days=r.choice([0, 0, 1, 5]))
        clock.set_today(day)
        order = shop.place_order(r.choice(["C1", "C1", "C2"]), [("A", r.randint(1, 3), 0), ("B", 1, 0)])
        shop.ship_order(order.id)
        shop.invoice_order(order.id)
        orders.append(order)
        if r.random() < 0.5:
            back = r.choice(orders)
            try:
                shop.return_items(back.id, back.quantities() if r.random() < 0.6 else {"A": 1})
            except Exception:
                pass
    clock.set_today(day + datetime.timedelta(days=3))
    return shop


def compare(formats, hide):
    from depot.statement import customer_statement
    old = original()
    seen = set()
    for seed in range(40):
        shop = make_shop(seed)
        dates = [None, DAY, DAY + datetime.timedelta(days=4), DAY + datetime.timedelta(days=60)]
        for customer, start, end, fmt in itertools.product(["C1", "C2", "C3"], dates, dates, formats):
            if start and end and start > end:
                continue
            args = (shop, customer, start, end, fmt, hide)
            want = old(*args)
            seen.add(want)
            assert customer_statement(*args) == want, f"seed {seed} {customer} {start} {end} {fmt}"
    assert len(seen) > 100


check("text-is-the-same")(lambda: compare(["text"], False))
check("csv-is-the-same")(lambda: compare(["csv"], False))
check("html-is-the-same")(lambda: compare(["html"], False))
check("hide-settled-is-the-same")(lambda: compare(["text", "csv", "html"], True))


@check("negative-balance")
def _():
    from depot.statement import customer_statement
    shop = make_shop(3)
    credit = next(i for i in shop.invoices if i.customer_id == "C1")
    credit.net, credit.vat_by_rate = -99999999, {}
    for fmt in ("text", "csv", "html"):
        assert customer_statement(shop, "C1", fmt=fmt) == original()(shop, "C1", fmt=fmt)


@check("errors-in-the-same-order")
def _():
    from depot.errors import DepotError
    from depot.statement import customer_statement
    shop = make_shop(1)
    late = DAY + datetime.timedelta(days=9)
    for args in (("C9", late, DAY, "pdf"), ("C1", late, DAY, "pdf"), ("C1", late, DAY, "csv")):
        messages = []
        for f in (original(), customer_statement):
            try:
                f(shop, *args)
            except DepotError as error:
                messages.append((type(error).__name__, str(error)))
        assert len(messages) == 2 and messages[0] == messages[1], messages


@check("signature")
def _():
    from depot.statement import customer_statement
    assert str(inspect.signature(customer_statement)) == str(inspect.signature(original()))


@check("short-functions")
def _():
    tree = ast.parse(open(SOURCE, encoding="utf-8").read())
    functions = [n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))]
    long = [(f.name, f.end_lineno - f.lineno + 1) for f in functions if f.end_lineno - f.lineno + 1 > 25]
    assert not long, long
    assert len(functions) >= 5, "calculation and formats are not separate"


@check("other-modules-untouched")
def _():
    base = os.path.join(HERE, "..", "..", "bases", "depot", "depot")
    for name in os.listdir(base):
        if name.endswith(".py"):
            same = open(os.path.join(base, name), encoding="utf-8").read() == open(os.path.join(REPO, "depot", name), encoding="utf-8").read()
            assert same, name


check("original-tests")(original_tests)
finish()
