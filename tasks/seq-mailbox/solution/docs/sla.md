# Deadlines

The first answer is due after a number of business minutes that depends on the priority:
urgent 60, high 240, normal 480 (one working day is 540 minutes), low 1440.
These numbers are for customers on the plan `pro`. For `vip` the time is halved (urgent 30, high 120, normal 240, low 720),
for `free` it is doubled (urgent 120, high 480, normal 960, low 2880).

- The plan is that of the customer whose address is the `from` of the ticket (case does not matter). A sender who is not a customer, or a ticket without `from`, counts as `pro`.
- The plan is looked up each time a deadline is calculated, not stored in the ticket. When the plan of a customer changes, the deadlines of all their tickets change with it, also those already answered (the statistics judge them by the current plan).
- The `due` command and the statistics (`in time`) both use these deadlines.

- Business hours are 09:00 to 18:00, Monday to Friday, except holidays (`calendar.holidays` in the data file). All times are UTC.
- A ticket that arrives outside business hours starts to count at the next opening.
- A deadline that falls exactly on closing time stays at 18:00 of that day; it is not moved to the next morning.
- While a ticket is `waiting` (for the customer) the clock stands still. The time spent waiting, in business minutes, is added to the deadline.
- Changing the priority recalculates the deadline from the moment the ticket was created.
