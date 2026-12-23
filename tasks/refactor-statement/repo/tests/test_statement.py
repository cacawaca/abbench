from depot.errors import InvalidInput
from depot.statement import customer_statement
from tests.helpers import DAY, ShopTest


class StatementTest(ShopTest):
    def test_text(self):
        order = self.shipped("C1", [("BOOK-1", 2, 0)])
        self.shop.return_items(order.id, {"BOOK-1": 1})
        self.assertEqual(
            customer_statement(self.shop, "C1"),
            "Statement for Corner Shop (C1)\n\n"
            "2026-11-02  Invoice 2026-00001             39.90         39.90\n"
            "            Credit note 2026-00002        -19.95         19.95\n\n"
            "Please pay 19.95.\n",
        )

    def test_csv(self):
        self.shipped("C1", [("BOOK-1", 1, 0)])
        self.assertEqual(customer_statement(self.shop, "C1", fmt="csv").splitlines()[1], "2026-11-02,2026-00001,invoice,O0001,19.95,19.95")

    def test_bad_period(self):
        with self.assertRaises(InvalidInput):
            customer_statement(self.shop, "C1", start=DAY, end=DAY.replace(day=1))
