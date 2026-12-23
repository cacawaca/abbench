from tests.helpers import ShopTest


class PricingTest(ShopTest):
    def test_discount_order(self):
        order = self.shop.place_order("C2", [("MUG-01", 3, 10)], coupon=100)
        priced = self.shop.priced(order)
        # 26.97 - 2.70 = 24.27; gold 7% = 1.70 -> 22.57; coupon 1.00 -> 21.57
        self.assertEqual(priced.net, 2157)
        self.assertEqual(priced.vat_by_rate, {20: 431})

    def test_vat_is_rounded_once_per_rate(self):
        self.shop.add_product("PIN-1", "Pin", 3)
        self.shop.add_product("PIN-2", "Pin", 3)
        self.shop.stock.receive("PIN-1", 1, "B1")
        self.shop.stock.receive("PIN-2", 1, "B1")
        order = self.shop.place_order("C1", [("PIN-1", 1, 0), ("PIN-2", 1, 0)])
        self.assertEqual(self.shop.priced(order).vat, 1)  # 20% of 6, not 2 x (20% of 3)

    def test_coupon_never_makes_an_order_negative(self):
        order = self.shop.place_order("C1", [("TEA-01", 1, 0)], coupon=9999)
        self.assertEqual(self.shop.priced(order).total, 0)
