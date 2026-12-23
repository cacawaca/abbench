# Deadlines

The first answer is due after a number of business minutes that depends on the priority:
urgent 60, high 240, normal 480 (one working day is 540 minutes), low 1440.

- Business hours are 09:00 to 18:00, Monday to Friday, except holidays (`calendar.holidays` in the data file). All times are UTC.
- A ticket that arrives outside business hours starts to count at the next opening.
- A deadline that falls exactly on closing time stays at 18:00 of that day; it is not moved to the next morning.
- While a ticket is `waiting` (for the customer) the clock stands still. The time spent waiting, in business minutes, is added to the deadline.
- Changing the priority recalculates the deadline from the moment the ticket was created.
