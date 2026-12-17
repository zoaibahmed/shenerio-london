# SHENERIO London Admin operations guide

Sign in through the regular [SHENERIO account](http://localhost:3000/#/account). Authorised staff are taken to [Admin](http://localhost:3000/#/admin). Use the development checkout to rehearse first. Select the sandbox environment when reviewing test orders or refunds.

## Products and inventory

1. Open **Products → Add product**. Enter the approved name, SKU, URL, description and GBP price. Upload a photograph or use its approved link. Enter packaged weight when a shipping service uses weight limits.
2. Save as a draft while checking the listing. To make an approved product visible, select **Published** and save. Open **Products → Edit** to change the price. Existing orders keep their original price.
3. Open **Inventory → Adjust stock** on the relevant SKU. Select **Add stock → New stock received**, enter the quantity and reason, and add the supplier, lot and expiry when applicable. Apply the adjustment after checking the projected stock.
4. Use **Inventory → Move stock** to allocate unassigned sellable units to a dispatch location, transfer between locations, or move stock back to unassigned. If stock is allocated, the assigned location must have enough units at dispatch.
5. For a stock count discrepancy use **Stock count correction**. For damaged, quarantined or expired units use **Remove stock** and the appropriate movement type. Review **History** for the adjustment. Reserved units cannot be removed by an ordinary adjustment.
6. Use **Export inventory CSV** for the stock snapshot. Set the store-wide low-stock alert in **System settings → Inventory & dispatch**.

## Delivery and payments

1. Go to **Shipping**. Select the destinations the store is approved to serve. The customer country selector shows UK and Bangladesh independently of these controls.
2. Under **Delivery services** add or open a service, set the destination and approved charge, and enter any approved additional fee, delivery estimate, basket value limits, postcode prefixes or weight limits. Leave a service inactive until the figures are agreed. The free-delivery field uses a strict over-threshold comparison on the merchandise subtotal before discounts, and optional fees still apply.
3. Set up **Courier profiles** from the same page. Enter the courier and service name, destinations, approved dispatch instructions and an HTTPS tracking link containing `{tracking}`. A reference can still be entered manually.
4. In **System settings → Inventory & dispatch**, add the dispatch location and the countries it serves. An active courier and location are needed for dispatch on orders placed with the new delivery settings.
5. Record your reason and current password, then select **Save settings**. Saving Shipping replaces the older delivery list. Confirm the effect on checkout for each enabled destination.
6. Open **System settings → Payment methods**. Enable sandbox card or sandbox COD as required, then enter eligible COD countries and any approved fee or basket limits. Save with your current password. Bank transfer instructions are a private draft. Live payment activation is pending separate merchant approval and integration.

## Orders

1. Open **Orders** and select the appropriate environment. Search by reference or email and open **View**. Check the order lines, address and payment status before starting.
2. Select **Start fulfilment**. For a managed order, choose the courier and dispatch location under **Notes & shipping**, enter the tracking reference, and save. Select **Mark dispatched** when it leaves. The system deducts the reserved stock at dispatch. Choose **Confirm delivery** only after checking delivery evidence.
3. For sandbox COD, enter a test reconciliation reference and select **Record test collection** after the simulated collection. Keep test records out of actual revenue.
4. To cancel an eligible unshipped order, open it and select **Cancel order**. Read the confirmation. Reserved stock is released once. Older test orders restore the stock they deducted. Paid live cancellations require the authorised provider workflow.
5. Customers with accounts can request cancellation from **Account → Your orders**. To record a request on behalf of a guest, open the order and use **Record a cancellation request** or **Record a return request** as available. Review the request under **Returns & refunds**. For a cancellation you accept, cancel the eligible order from **Orders** and close the request.

## Returns and refunds

1. A customer with a dispatched, delivered or legacy fulfilled order can open **Account → Your orders**, choose **Request a return**, and select the item and quantity. They can leave the reason blank.
2. Switch **Returns & refunds** to the matching environment and select **Review**. Authorise the request, confirm receipt when the goods arrive, then record the inspection outcome. Use quarantine when sellability is unresolved. Sellable stock is restored only when explicitly selected after inspection.
3. An owner can choose **Approve refund amount**. Enter the reviewed amount, reason and current password. The server limits approval to the remaining confirmed amount on the order.
4. For a sandbox case only, choose **Record sandbox settlement** and enter a test reference and your password. The production case stays awaiting settlement until a trusted payment integration can verify it.

## Staff, settings and reports

- **Staff & permissions → Add staff member** creates a staff account under the selected role. Use the role guide and your owner password. Share the temporary credential using the agreed secure channel.
- To change access, choose the new role and confirm your current password. The staff member’s existing sessions are revoked. Selecting **Customer** removes admin access. Owner access to the signed-in account cannot be changed from its own row.
- **System settings → Checkout** controls account and guest checkout, telephone requirements, notes, separate billing and discount codes. You can require agreement after publishing the approved terms. The accepted revision is saved with the order. Guests should retain their reference and contact Customer Care for help.
- To publish reviewed Terms, Privacy or Returns copy, save the draft under **Store information** or **Returns policy**. Open **Publish a reviewed policy**, select the policy, enter the review reference, publication reason and your password. Check the live page in your review environment. A newer draft leaves the current published policy in place until you publish it.
- **System settings → Notifications** holds the selected messages and reply-to address. The approved order sender must be enabled on the server before production notifications can be sent. Sandbox orders send none. Check **Audit logs** for staff actions and settings changes.
- Owners can export customer marketing data from **Newsletter → Export subscribers CSV** after confirming their password. Use the downloaded file only for the approved business purpose.
- **Analytics** shows production or sandbox workload in separate views, alongside existing sales, customer and support reports. Use **Inventory → History** for movements on an individual SKU.
- Public policies, live tax calculations, order emails and gateway payments require the approvals and integrations listed in the readiness report.
