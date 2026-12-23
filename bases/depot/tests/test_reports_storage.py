import os
import tempfile

from depot import reports, storage
from depot.importer import import_delivery
from depot.errors import InvalidInput
from tests.helpers import DAY, ShopTest


class ReportTest(ShopTest):
    def test_sales(self):
        order = self.shipped("C1", [("MUG-01", 1, 0)])
        self.shop.return_items(order.id, {"MUG-01": 1})
        self.assertEqual(reports.sales_by_day(self.shop.invoices), [(DAY, 0, 0, 0)])
        self.assertEqual(reports.sales_by_category(self.shop), [("ware", 1, 899)])

    def test_low_stock(self):
        self.shipped("C1", [("TEA-01", 85, 0)])
        self.assertEqual(reports.low_stock(self.shop), [("TEA-01", "Green tea", 15, 20)])


class StorageTest(ShopTest):
    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = folder.name

    def test_round_trip(self):
        order = self.shipped("C2", [("MUG-01", 3, 10), ("BOOK-1", 1, 0)], coupon=250)
        self.shop.return_items(order.id, {"MUG-01": 1})
        path = os.path.join(self.folder, "shop.json")
        storage.save(self.shop, path)
        again = storage.load(path)
        self.assertEqual(storage.to_dict(again), storage.to_dict(self.shop))

    def test_delivery_is_all_or_nothing(self):
        path = os.path.join(self.folder, "delivery.csv")
        with open(path, "w", encoding="utf-8") as f:
            f.write("sku,quantity,batch,expires\nTEA-01,10,N1,2027-01-01\nNOPE,1,N1,\n")
        with self.assertRaises(InvalidInput) as caught:
            import_delivery(self.shop, path)
        self.assertIn("line 3: no such product: NOPE", str(caught.exception))
        self.assertEqual(self.shop.stock.on_hand("TEA-01"), 100)
