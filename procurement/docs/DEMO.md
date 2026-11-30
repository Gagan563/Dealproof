# End-to-end demonstration

Use a freshly seeded local demonstration database. The source catalog and stock are illustrative. No real goods are purchased or reserved outside this app.

## Primary Hinglish rehearsal — one order

1. **Retailer:** Dictate “Dolo ke das strips bhejo… nahi, barah.” Select **Review my order**. It shows 12 strips with no SKU selected. Open **Transcript evidence** to see the correction.
2. **Retailer:** Dictate “six fifty” in **Answer with a strength**, then apply the reply. The draft selects Dolo 650 mg. Read-aloud is hidden until that language’s browser voice is tested. Review, check availability, and confirm explicitly.
3. **Packer:** With 12 strips reserved, dictate “Dolo 650, aath strips pack kiye, chaar short.” Preview the exception and apply the proposed eight to the checklist. Scan the exact batch and confirm packing. The other four are left outstanding. Finalize packing, generate the invoice, and dispatch.
4. **Receiver:** On that dispatched order, dictate “Dolo 650, do strips missing.” Preview the spoken count, verify the exact SKU, then apply the count. The checklist shows six received out of eight packed. Review and confirm to record the discrepancy against the exact SKU.

The separate five-product walkthrough below is a separate demo with the ₹4,000 requested, ₹2,760 billed and ₹1,240 excluded figures. The three-handoff example uses different quantities and therefore different totals. All values are demo data.


## Separate five-product monetary demo

1. Start the app as described in README; sign in as `retailer@dealproof.demo`. Choose **New voice order → Dictate with Wispr Flow** and hold your Flow shortcut while saying: “Send twenty strips of Dolo 650, ten strips of Azithral 500, five bottles of Benadryl 100 ml, thirty strips of Cetirizine 10 mg and fifteen strips of Pantop 40. Deliver tomorrow morning.” Release and review the transcript. With approved API access, you can also use **Record with Wispr Flow**. **Demo order language** loads the full five-item sample in any of the 11 transcript modes and sets the review language. These are authored text samples. The transcript requests Dolo 650: 20 strips; Azithral 500: 10 strips; Benadryl 100 ml: 5 bottles; Cetirizine 10 mg: 30 strips; Pantop 40: 15 strips.
2. Select **Review my order**. Confirm the exact catalog variant where asked by choosing the strength or using the displayed **Yes** button. Stock is checked automatically. The requested items total **INR 4,000**, and Azithral has zero supply. Select **Confirm available items** to accept partial fulfilment and reserve stock. An address is optional. Add it once and select **Use this address for future orders** to prefill later orders. The persistent shortage notification is created in the same transaction.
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

## Rehearse the three new features

- **Reorder, Hinglish · unverified live:** First confirm an order with 10 Dolo 650 strips and an Azithral line. Say “pichli baar jaisa, par Dolo barah, Azithral hata do.” Select the prior order if asked. Show the Dolo count changing from 10 to 12 and approve the proposed Azithral removal. Review the stock summary before confirming.
- **Look-alike guard · unverified live:** Say “Dolo ke das strips bhejo.” Show **Why we asked** beside the shared Dolo variants. Answer “six fifty.” For an explicit-strength phrase such as “ten strips of Dolo 650,” confirm the exact SKU before checking availability. Admins can see the pair on **Confusable SKUs**.
- **Voice receipt:** After the three-handoff demo, open **Voice receipt → Verify record**. Show the original 10-to-12 correction, the confirmed product, the packed and billed eight, the received six, and the recorded dispute. The chain should show **intact**.

### One starter utterance per mode

All phrases below are authored, unverified rehearsal inputs. No live output is implied.

- **English · unverified:** “Dolo 650, ten strip”
- **Hindi · unverified:** “डोलो ६५०, दस स्ट्रिप”
- **Hinglish · unverified:** “Dolo 650, das strip”
- **Kanglish · unverified:** “Dolo 650, hattu strip”
- **Kannada · unverified:** “ಡೋಲೋ ೬೫೦, ಹತ್ತು ಸ್ಟ್ರಿಪ್”
- **Manglish · unverified:** “Dolo 650, pathu strip”
- **Malayalam · unverified:** “ഡോളോ ൬൫൦, പത്ത് സ്ട്രിപ്പ്”
- **Tamil · unverified:** “டோலோ ௬௫௦, பத்து ஸ்ட்ரிப்”
- **Tanglish · unverified:** “Dolo 650, pathu strip”
- **Telugu · unverified:** “డోలో ౬౫౦, పది స్ట్రిప్”
- **Tenglish · unverified:** “Dolo 650, padi strip”

## Ledger — unrehearsed

Open an order and select **Ledger**. For the five-product example, show requested INR 4,000, packed and billed INR 2,760, and INR 1,240 excluded. Azithral is unavailable at order and two Benadryl bottles are short at packing. For the primary Hinglish order, show 12 requested, eight packed/billed, six received, four short at packing and two missing at receipt. Administrators can select **Ledger** in navigation for their organization summary. Amounts are illustrative.

## Guided demo controls — unrehearsed

With DEMO_MODE=true (the Compose default), the illustrative-data banner and role cards appear. Each role card signs in using the normal login endpoint and the seeded demo credentials. Switch roles while keeping the same order reference.

Open **Guided Hinglish demo**. Use **Load sample phrase** for the retailer correction, then review the draft. Load the strength reply and apply it explicitly. After opening that same order as packer, load the packing phrase, preview and confirm the physical count. As admin, issue the invoice and dispatch. As receiver, open the same dispatched order, load the receipt phrase, preview and confirm the discrepancy. Loaded text shows **Source · sample phrase**. Loading text performs no stock or billing action.

An administrator can select **Reset demo data**, then confirm erasing all local demo records. This resets all demo organizations atomically. Use only the illustrative local database. DEMO_MODE=false hides guided controls and credentials, leaves normal sign-in available, and disables the reset endpoint.
