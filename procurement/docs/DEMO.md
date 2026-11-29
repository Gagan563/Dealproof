# End-to-end demonstration

Use a freshly seeded local demonstration database. The source catalog and stock are illustrative. No real goods are purchased or reserved outside this app.

1. Start the app as described in README; sign in as `retailer@dealproof.demo`. Choose **New voice order → Dictate with Wispr Flow** and hold your Flow shortcut while saying: “Send twenty strips of Dolo 650, ten strips of Azithral 500, five bottles of Benadryl 100 ml, thirty strips of Cetirizine 10 mg and fifteen strips of Pantop 40. Deliver tomorrow morning.” Release and review the transcript. With approved API access, you can also use **Record with Wispr Flow**. **Load demo transcript** is available to reset the example. The transcript requests Dolo 650: 20 strips; Azithral 500: 10 strips; Benadryl 100 ml: 5 bottles; Cetirizine 10 mg: 30 strips; Pantop 40: 15 strips.
2. Extract and review exact catalog variants, quantities and units. The default mode says deterministic fallback. Check availability. Requested value is **INR 4,000**. Azithral has zero supply. Explicitly accept partial fulfilment and confirm the review checkbox, then confirm/reserve. The persistent shortage notification is created in the same transaction.
3. Sign out; sign in as `packer@dealproof.demo`. Open the order. Enter each physical barcode and batch, or use a supported camera barcode. Demonstration identifiers:

| Product | Barcode | Batch | Packed quantity |
| --- | --- | --- | --- |
| Dolo 650 | DP00001 | DEMO-1 | 20 strips |
| Benadryl 100 ml | DP00003 | DEMO-3 | 3 bottles |
| Cetirizine 10 mg | DP00004 | DEMO-4 | 30 strips |
| Pantop 40 | DP00005 | DEMO-5 | 15 strips |

4. Dictate or type **Only three bottles of Benadryl are physically available. Two bottles are missing from this order.** Preview the exception and apply the proposed count to the exact batch checklist. Verify barcode/batch and explicitly confirm the physical count. Two reserved bottles are released, a persistent shortage notice is created and the inventory batch is flagged. On-hand remains 12 until an administrator verifies the physical inventory; it is not silently reset to zero.
5. Confirm the other physical counts and finalize packing. Azithral has no reservation and remains packed zero. Packed value is **INR 2,760**. Picked/packed/billed columns remain separately visible.
6. Sign in as `admin@dealproof.demo`. Open the order. **Test legacy overbilling rejection** proposes billing requested quantities; the application rejects the Azithral and Benadryl mismatches. Generate the packed-only invoice. It contains **INR 2,760**, with **INR 1,240 excluded** from the requested value, before demo taxes/discounts. Download the PDF.
7. Verify and dispatch. This checks invoice lines against packed quantities, consumes eligible reserved inventory, and creates a unique versioned parcel manifest and QR. Open the retailer's outstanding view to see 10 Azithral strips and 2 Benadryl bottles. Exact-SKU alternatives come from actual seeded supplier inventory. A separate reviewed order is required for recovery.
8. Sign in as `receiver@dealproof.demo`. Open the QR URL or the dispatched order. Verify products physically and explicitly confirm actual received quantities. Exact counts produce delivered state; missing/damaged/unexpected entries produce a dispute evidence report without modifying the invoice.
9. Inspect notifications and analytics. Metrics reflect only records created in this illustrative database. For a separate partial-delivery scenario, confirm fewer received units and review the preserved dispute snapshot.

Automated equivalent: `npm test` runs the full INR 4,000 / 2,760 / 1,240 scenario with isolated databases. The browser automation host was unavailable during implementation; camera hardware and live Wispr dictation must be checked manually.
