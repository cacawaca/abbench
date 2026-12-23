from depot.errors import InvalidInput
from tests.helpers import ShopTest


class ReturnTest(ShopTest):
    def test_full_return(self):
        order = self.shipped("C2", [("MUG-01", 2, 0)])
        credit = self.shop.return_items(order.id, {"MUG-01": 2})
        self.assertEqual(credit.kind, "credit")
        self.assertEqual(credit.total, -self.shop.priced(order).total)
        self.assertEqual(self.shop.stock.on_hand("MUG-01"), 100)

    def test_too_much(self):
        order = self.shipped("C1", [("MUG-01", 2, 0)])
        self.shop.return_items(order.id, {"MUG-01": 1})
        with self.assertRaises(InvalidInput):
            self.shop.return_items(order.id, {"MUG-01": 2})
