# Three-minute keyless demo

Run `docker compose up --build -d`, open http://localhost:3000 and expand Demo access. All stock/prices/accounts are illustrative. Do not reset an existing development database.

1. Retailer demo: choose ಕನ್ನಡ on first login or from the header. Open New Voice Order; choose MedTrust Distribution and Kannada utterance mode. Dictate with installed Wispr Flow using your configured shortcut, or use the clearly labelled authored sample `ನನಗೆ Dolo 650 ಇಪ್ಪತ್ತು ಸ್ಟ್ರಿಪ್ ಬೇಕು.`. If typed/sample input is used, say so.
2. Extract and review Dolo **650 mg**, exact SKU p1/DP00001, **20 strips**, pack of 15 tablets. Enter an illustrative delivery address, check the review box and submit. No reservation is created yet.
3. Sign out and choose Distributor demo (historical email admin@dealproof.demo). Set हिन्दी. Open Notifications, observe the Hindi new-order message and cleared unread badge. Open the order. Database stock is shown; no physical scan is claimed.
4. Dictate/type `Dolo 650, पंद्रह स्ट्रिप उपलब्ध`, preview the adjustment, review **15**, then confirm the proposal. Reservation becomes 15; the order awaits retailer acceptance.
5. Return as Retailer. The Kannada notification shows 15 proposed, 5 unavailable and INR 450 payable at the seeded INR 30/strip. Accept the displayed version. Open Unavailable Items and review a separate five-strip order from an exact-SKU alternative distributor; submission is explicit.
6. Return as Distributor, dispatch the accepted original order. Return as Retailer, confirm delivery, open the English ledger and download English confirmation. Payable is not payment received.

For automated evidence against a **disposable** instance:

```sh
DEALPROOF_TEST_URL=http://localhost:3020 node procurement/scripts/keyless-e2e.js
```

This script creates illustrative orders and modifies test stock. It does not reset data. It expects fresh seed availability (w1-p1 on-hand 50), verifies a material price revision invalidates earlier acceptance, and checks the final English PDF/ledger and 35 on-hand/zero reserved after original dispatch. Do not run against business records. Speech samples are authored text, not live recognition evidence.
