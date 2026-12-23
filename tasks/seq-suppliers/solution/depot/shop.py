"""Ties the parts together. Every use case of the CLI is one method here."""
from . import clock
from . import invoices as invoicing
from . import returns as returning
from .catalog import Catalog, Product
from .customers import Customer, Customers
from .errors import InvalidInput
from .orders import Orders
from .pricing import price_order
from .purchases import Purchases, make_lines
from .stock import Stock
from .suppliers import Offer, Offers, Supplier, Suppliers


class Shop:
    def __init__(self, catalog=None, customers=None, stock=None, orders=None, invoices=None, returns=None, suppliers=None, offers=None, purchases=None):
        self.catalog = catalog or Catalog()
        self.customers = customers or Customers()
        self.stock = stock or Stock()
        self.orders = orders or Orders()
        self.invoices = invoices if invoices is not None else []
        self.returns = returns if returns is not None else []
        self.suppliers = suppliers or Suppliers()
        self.offers = offers or Offers()
        self.purchases = purchases or Purchases()

    def create_purchase(self, supplier_id, items):
        """items: [(sku, quantity)]. Quantities are rounded up to full packs, prices are today's offers.
        A person may order from a paused supplier; only automatic suggestions have to skip them."""
        self.suppliers.get(supplier_id)
        lines = make_lines(supplier_id, items, self.offers.find)
        return self.purchases.create(supplier_id, lines)

    def send_purchase(self, purchase_id):
        purchase = self.purchases.get(purchase_id)
        purchase.move_to("sent")
        return purchase

    def receive_purchase(self, purchase_id, items, batch, expires=None):
        """items: {sku: quantity}. Books the goods into the stock under `batch`. All or nothing.
        Goods that are only ordered are not in the stock, so customers can not order them."""
        purchase = self.purchases.get(purchase_id)
        purchase.check_delivery(items)
        if not batch:
            raise InvalidInput("a delivery needs a batch")
        if expires and expires <= clock.today():
            raise InvalidInput(f"batch {batch} has expired already ({expires})")
        for sku, quantity in items.items():
            self.stock.receive(sku, quantity, batch, expires)
        purchase.book_delivery(items)
        return purchase

    def cancel_purchase(self, purchase_id):
        purchase = self.purchases.get(purchase_id)
        purchase.move_to("cancelled")
        return purchase

    def set_supplier_price(self, supplier_id, sku, price, pack=1):
        """price: cents for one piece. Replaces the earlier offer of this supplier for this product."""
        self.suppliers.get(supplier_id)
        self.catalog.get(sku)
        return self.offers.set(Offer(supplier_id, sku, price, pack))

    def supplier_offers(self, sku):
        """The cheapest first, the same price by supplier id."""
        self.catalog.get(sku)
        return self.offers.for_sku(sku)

    def incoming(self, sku):
        """Pieces ordered from suppliers that have not arrived yet (`open` and `sent` purchases).
        For planning only: they are not in the stock, so customers can not order them."""
        return sum(line.quantity - line.received
                   for purchase in self.purchases if purchase.status in ("open", "sent")
                   for line in purchase.lines if line.sku == sku)

    def propose_purchases(self):
        """[(supplier_id, sku, quantity)] sorted by supplier id and SKU. Only suggests, changes nothing.
        For every active product whose available stock plus incoming pieces is below `min_stock`, enough is
        suggested to reach twice `min_stock`, rounded up to full packs, from the active supplier with the cheapest
        offer (then the fewer lead days, then the supplier id). Paused suppliers are never suggested."""
        proposals = []
        for product in self.catalog:
            if not product.active:
                continue
            position = self.stock.available(product.sku) + self.incoming(product.sku)
            if position >= product.min_stock:
                continue
            candidates = []
            for offer in self.offers.for_sku(product.sku):
                supplier = self.suppliers.get(offer.supplier_id)
                if supplier.status == "active":
                    candidates.append((offer.price, supplier.lead_days, supplier.id, offer))
            if not candidates:
                continue
            offer = min(candidates, key=lambda c: c[:3])[3]
            packs = -(-(2 * product.min_stock - position) // offer.pack)
            proposals.append((offer.supplier_id, product.sku, packs * offer.pack))
        return sorted(proposals)

    def create_proposed_purchases(self):
        """Makes what `propose_purchases` suggests: one open purchase per supplier. Returns the purchases.
        The new purchases count as incoming, so a second call has nothing left to suggest."""
        by_supplier = {}
        for supplier_id, sku, quantity in self.propose_purchases():
            by_supplier.setdefault(supplier_id, []).append((sku, quantity))
        return [self.create_purchase(supplier_id, items) for supplier_id, items in by_supplier.items()]

    def add_supplier(self, supplier_id, name, lead_days=7):
        return self.suppliers.add(Supplier(supplier_id, name, lead_days))

    def pause_supplier(self, supplier_id):
        supplier = self.suppliers.get(supplier_id)
        supplier.status = "paused"
        return supplier

    def add_product(self, sku, name, price, **extra):
        return self.catalog.add(Product(sku, name, price, **extra))

    def add_customer(self, customer_id, name, **extra):
        return self.customers.add(Customer(customer_id, name, **extra))

    def place_order(self, customer_id, items, coupon=0):
        """items: [(sku, quantity, discount percent)]. Reserves the stock and confirms the order."""
        self.customers.get(customer_id)
        products = [(self.catalog.get(sku), quantity, discount) for sku, quantity, discount in items]
        order = self.orders.create(customer_id)
        order.coupon = coupon
        for product, quantity, discount in products:
            order.add_line(product.sku, quantity, product.price, discount)
        self.stock.reserve(order.id, order.quantities())
        order.move_to("confirmed")
        return order

    def cancel_order(self, order_id):
        order = self.orders.get(order_id)
        order.move_to("cancelled")
        self.stock.release(order_id)
        return order

    def ship_order(self, order_id):
        order = self.orders.get(order_id)
        order.move_to("shipped")
        self.stock.ship(order_id)
        return order

    def priced(self, order):
        return price_order(order, self.customers.get(order.customer_id), self.catalog)

    def invoice_order(self, order_id):
        order = self.orders.get(order_id)
        return invoicing.make_invoice(self.invoices, order, self.priced(order))

    def return_items(self, order_id, items):
        """items: {sku: quantity}. Puts the goods back and makes the credit note."""
        order = self.orders.get(order_id)
        credit = returning.make_return(self.returns, self.invoices, order, self.priced(order), items)
        for sku, quantity in items.items():
            self.stock.take_back(order_id, sku, quantity)
        return credit
