import datetime
import unittest

from depot import clock
from depot.shop import Shop

DAY = datetime.date(2026, 11, 2)


class ShopTest(unittest.TestCase):
    def setUp(self):
        clock.set_today(DAY)
        self.addCleanup(clock.set_today, None)
        self.shop = Shop()
        self.shop.add_product("TEA-01", "Green tea", 450, vat=10, category="tea", min_stock=20)
        self.shop.add_product("MUG-01", "Mug", 899, category="ware")
        self.shop.add_product("BOOK-1", "Tea book", 1995, vat=0, category="books")
        self.shop.add_customer("C1", "Corner Shop")
        self.shop.add_customer("C2", "Gold Hotel", tier="gold")
        for sku in ("TEA-01", "MUG-01", "BOOK-1"):
            self.shop.stock.receive(sku, 100, "B1")

    def shipped(self, customer, items, coupon=0):
        order = self.shop.place_order(customer, items, coupon)
        self.shop.ship_order(order.id)
        self.shop.invoice_order(order.id)
        return order
