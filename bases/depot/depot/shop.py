"""Ties the parts together. Every use case of the CLI is one method here."""
from . import invoices as invoicing
from . import returns as returning
from .catalog import Catalog, Product
from .customers import Customer, Customers
from .orders import Orders
from .pricing import price_order
from .stock import Stock


class Shop:
    def __init__(self, catalog=None, customers=None, stock=None, orders=None, invoices=None, returns=None):
        self.catalog = catalog or Catalog()
        self.customers = customers or Customers()
        self.stock = stock or Stock()
        self.orders = orders or Orders()
        self.invoices = invoices if invoices is not None else []
        self.returns = returns if returns is not None else []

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
