import datetime

from depot.errors import InvalidInput, NotEnoughStock, NotFound, WrongStatus
from tests.helpers import DAY, ShopTest


class OrderTest(ShopTest):
    def test_reserve_ship_cancel(self):
        order = self.shop.place_order("C1", [("TEA-01", 30, 0)])
        self.assertEqual(self.shop.stock.available("TEA-01"), 70)
        self.assertEqual(self.shop.stock.on_hand("TEA-01"), 100)
        self.shop.ship_order(order.id)
        self.assertEqual(self.shop.stock.on_hand("TEA-01"), 70)
        self.assertEqual(order.shipped_on, DAY)
        with self.assertRaises(WrongStatus):
            self.shop.cancel_order(order.id)

    def test_not_enough(self):
        with self.assertRaises(NotEnoughStock):
            self.shop.place_order("C1", [("TEA-01", 60, 0), ("TEA-01", 41, 5)])

    def test_unknown(self):
        with self.assertRaises(NotFound):
            self.shop.place_order("C9", [("TEA-01", 1, 0)])

    def test_first_expiring_batch_goes_first(self):
        self.shop.stock.receive("TEA-01", 5, "SOON", DAY + datetime.timedelta(days=10))
        order = self.shop.place_order("C1", [("TEA-01", 7, 0)])
        self.shop.ship_order(order.id)
        self.assertEqual(self.shop.stock.batches("TEA-01"), [("B1", None, 98)])

    def test_expired_batch_is_refused(self):
        with self.assertRaises(InvalidInput):
            self.shop.stock.receive("TEA-01", 5, "OLD", DAY)
