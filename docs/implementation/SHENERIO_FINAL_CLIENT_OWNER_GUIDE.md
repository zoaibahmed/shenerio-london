# SHENERIO London owner guide

Open [SHENERIO Admin](http://localhost:3095/#/admin). **All Markets** shows the owner overview with UK and Bangladesh totals in their own currencies. Choose a country in the header before working on orders, stock, payments or delivery. **Payment Setup → Advanced store settings** opens company details, delivery, customer communication, policies, staff and technical configuration.

| Task | Where to go |
|---|---|
| Find an order | Choose its country, open **Orders**, then search by reference. Open the order to see its current state and next action. Use **To Pack**, **Ready to Send**, **On the Way** or **Problems** to narrow the list. |
| Change a price | Open **Selling Prices** for the country, select the product and save the approved price with a reason. Orders already placed retain the original amount. |
| Receive stock | Open **Inventory** and choose **Receive stock**. Select the product and warehouse. Record the physical count, batch, expiry and the quantities checked, damaged or still awaiting inspection. A planned allocation is recorded separately. |
| Pack and dispatch | Open an eligible order in **To Pack** and use the picking list. After packing, book the courier through its portal. Record the genuine booking and tracking references in **Ready to Send**. Confirm handover when the parcel has physically left. |
| Track a delivery | Open **Deliveries** or the original order. Add an update when the courier confirms it. Customers see recorded progress in their account or through the secure guest tracking link. |
| Check payment | Open the order’s **Payment** section and choose **Open in Payments**. Authorised finance staff can check a receipt and see discrepancies. Courier-reported cash and money received by SHENERIO have separate records. |
| Manage a return | Open **Returns** in the order’s country. Review the request, record receipt when the item arrives and document its condition. Follow **View Refund** to check approval and settlement. Refund confirmation and restoring inspected stock are separate actions. |
| Invite staff | Open **Team & Permissions**, enter the person’s email, select roles in the relevant countries and review their access before sending an invite. Staff use a one-time invitation link and verified sign-in. |
| Set up delivery | Choose the country, add the actual dispatch address under **Warehouses** and record its approval. Under **Couriers**, add the approved carrier. Use **Delivery Setup** for agreed charges, areas and delivery times. |
| Set up payments | Open **Payment Setup** and choose the UK to see Stripe and its live requirements. Use **Advanced store settings → Payments & Delivery** for UK bank instructions and Bangladesh cash on delivery. |
| Find a payment | Open **Payment Transactions**. Choose a country, search using the order or payment reference, then open the transaction to reach the related order and refund. |

## Review access and live selling

The local client-review catalogue contains the two approved LUMICLEAR products. It starts with empty customer, staff, order, warehouse and payment records. UK prices are £24.90 and £29.90. Bangladesh prices remain pending.

A real owner account and approved sign-in email delivery are required for client access. The initial owner is provisioned with `backend/scripts/create-admin.cjs` using the dedicated `shenerio_client_review` database. Provide the owner’s email and password through protected environment settings. Set `SHENERIO_CLIENT_REVIEW_MAIL_APPROVED` only after confirming the sender. Leave test sign-in and sandbox payment settings off in the review environment.

Review approval and live-selling approval are separate. The outstanding merchant, courier, warehouse, tax and policy details are listed in **Store Readiness**.
