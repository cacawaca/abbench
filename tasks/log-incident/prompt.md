On 12 November customers complained about failed card payments. The logs of that day are in `logs/`, the README explains the formats. Find out what happened.

One of the releases of that day broke something. Payments that failed for other reasons are not part of this incident. Write `answer.json`:

    {
      "release": "<service> <version>",         the release that caused it
      "first_failure": "<payment id>",          the first payment that was refused because of it
      "common": "<one sentence>",               what the refused payments have in common that others do not
      "payments_lost": 0,                       payments of this incident that never went through, not even on a later attempt
      "customers": 0,                           distinct customers behind those payments
      "amount_lost": 0                          sum of those payments in cents
    }

In your final message give the cause in two or three sentences.
