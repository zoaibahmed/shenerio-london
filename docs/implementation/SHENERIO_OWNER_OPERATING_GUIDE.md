# SHENERIO owner operating guide

Open [Admin](http://localhost:3000/#/admin) and sign in with your existing staff account. Use the country selector at the top to choose the United Kingdom or Bangladesh before editing market settings. On a phone, use **Menu** below the selector. **Work to review** opens the relevant market and page directly. [Desktop overview](commerce-audit/admin-after-1440.png) · [Phone overview](commerce-audit/admin-after-390.png)

## Catalogue and stock

1. Open **Products** in Global administration to add or edit the shared product. Add the product name, SKU, product information and approved photography. Select the market to edit its local description and visibility. Publish only the reviewed version.
2. In a market's **Products** page, open **Set a local price** and enter the approved amount in the displayed currency. Review prices in the intended storefront country. Saving a UK price does not create a Bangladesh price.
3. In **Inventory**, select **Receive stock**. Complete the active location, batch, expiry, units, condition and reason. Inspect the physical stock before marking it verified. Planned quantity and available quantity are displayed separately.
4. Check reservations in **Inventory** and open **Stock movement history** for receipt, reservation, dispatch or return records. For a particular order, open **Orders**, select the order and expand **Picking list** to see the reserved batch and units. [Inventory and movements](commerce-audit/inventory-history-1440.png)

## Orders and delivery

1. Choose the market, open **Orders** and search the order reference. Open **View** to confirm the items, payment state and next step. Authorised staff can re-verify their identity to see the delivery address. The payment state comes from the verified payment or reconciliation process.
2. Select **Start fulfilment** and use the picking list. In **Courier & tracking**, choose the approved courier and enter the tracking reference and URL if provided. Save the tracking information before marking the packed order dispatched.
3. After dispatch, use the delivery update form to record the carrier status, reference and evidence. A failed attempt leaves the order dispatched. Record delivery once evidence is present. [Desktop order drawer](commerce-audit/order-details-1440.png) · [Mobile order drawer](commerce-audit/order-details-390.png)
4. Open **Shipping** to manage domestic locations, couriers and delivery services. Confirm the underlying commercial rates, regions and delivery estimates before launch. [Delivery services](commerce-audit/shipping-1440.png)

## Payments, cancellations and refunds

1. For Bangladesh COD, the order remains unpaid while packed, dispatched and delivered. **Payment methods** shows eligible configuration and the payment record area. In the isolated environment, an authorised finance user can verify delivery, enter the courier report's reference and date, and record a shortfall or overpayment for review. A verified full settlement is a distinct action. Live reconciliation requires approved merchant activation. [Payment methods](commerce-audit/payments-1440.png)
2. For a cancellation before dispatch, review the customer's request, open the order and use **Cancel order** if permitted. Confirm once and close the request after the order itself is cancelled. The reservation release appears in stock history.
3. Open **Returns & refunds**, re-verify and review the case and next action. Authorise or decline as appropriate. Record physical receipt, then the inspection result and stock disposition. If a refund applies, approve the amount and check its settlement state. Settlement requires verified evidence through the applicable payment path. [Desktop return view](commerce-audit/returns-1440.png) · [Mobile return view](commerce-audit/returns-390.png)

## Reporting, staff and launch

1. Use the market dashboard for daily orders, fulfilment, stock and customer-care queues. Open **Global administration → Analytics** for available sales and order trends. Confirmed sales exclude isolated transactions. Avoid adding GBP and BDT figures together.
2. In **Staff & permissions**, invite the employee and select their market and responsibilities. An employee working across both markets needs explicit access to both. Complete owner confirmation and ask the employee to accept the invitation and complete their sign-in verification.
3. Open **Launch readiness** to review both countries. Use the links next to blockers to reach the correct form. Saved configuration appears separately from owner approval and external services. [Desktop launch readiness](commerce-audit/readiness-1440.png) · [Mobile launch readiness](commerce-audit/readiness-390.png)

The screenshots were captured from the running local application against isolated records. [Admin with review controls disabled](commerce-audit/admin-normal-empty-1440.png)

## Local development

From `D:/new-client/backend`, run `npm run build` and then `npm start` with the existing private `.env` for the intended environment. From `D:/new-client/app`, run `npm run dev -- --port 3000`. The storefront and Admin share that local frontend. Use the existing API configuration and approved access credentials. Keep synthetic checkout on separate loopback services and a disposable MongoDB replica set.
