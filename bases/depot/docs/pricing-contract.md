# Pricing contract (agreed with accounting, version 7)

1. Prices in the catalogue are net, in cents.
2. Discounts apply in this order: line discount (percent), customer tier (percent of what is left), coupon (last).
3. Percentages are rounded half up to a cent, per line.
4. A coupon is spread over the lines in proportion to their amounts, using the largest remainder method, so the parts add up exactly.
   A coupon never makes an order negative.
5. VAT is calculated once per VAT rate on the sum of the net lines of an invoice, then rounded half up. It is NOT calculated per line:
   the tax office checks the sum per rate, and rounding each line gives differences of some cents.
6. A credit note for returned goods uses the price that was really paid, including the shares of tier discount and coupon.
   If everything is returned, in however many steps, the credit notes add up to the invoice exactly.
