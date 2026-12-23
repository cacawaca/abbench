import unittest

from depot.errors import InvalidInput
from depot.money import format_amount, parse_amount, percent_of, split


class MoneyTest(unittest.TestCase):
    def test_parse_and_format(self):
        self.assertEqual(parse_amount("12.5"), 1250)
        self.assertEqual(parse_amount("-0.07"), -7)
        self.assertEqual(format_amount(123456), "1,234.56")
        self.assertEqual(format_amount(-7), "-0.07")
        for bad in ("", "1,5", "1.234", "abc"):
            with self.assertRaises(InvalidInput):
                parse_amount(bad)

    def test_percent_rounds_half_up(self):
        self.assertEqual(percent_of(50, 1), 1)
        self.assertEqual(percent_of(49, 1), 0)
        self.assertEqual(percent_of(-50, 1), -1)

    def test_split_adds_up(self):
        self.assertEqual(split(100, [1, 1, 1]), [34, 33, 33])
        self.assertEqual(split(10, [0, 0]), [0, 0])
        self.assertEqual(sum(split(997, [3, 5, 11, 17])), 997)
