# SHENERIO Stripe-hosted Test rehearsal

Completed on 15 December 2026 in the [isolated UK storefront](http://127.0.0.1:3397/#/shop). The app ran against the isolated API at `127.0.0.1:4397` and a separate loopback MongoDB replica on port `27157`. The isolated database contained zero live Stripe credentials and zero live orders. The main application database was read only for this task. There was no deployment, push, or real charge.

## Stripe CLI and environment

The original Stripe CLI listener was forwarding to port `4000`. Its authenticated account matched the verified UK Test merchant in Admin, but its signing secret differed from the saved secret. The old local Test listener was redirected for this rehearsal by stopping it and starting a Test-only listener for the isolated store. Genuine Stripe events arrived through a local forwarding process on port `4407` and reached the actual NestJS endpoint `http://127.0.0.1:4397/api/v1/payment-events/GB/stripe/test` with their original body and Stripe signature. Only relevant isolated orders and the readiness event were forwarded. The matched secret was saved encrypted in the isolated store. The main store's saved settings were left as found. [Stripe CLI forwarding](https://docs.stripe.com/cli/listen)

The test catalogue contained LUMICLEAR Target Serum at £26 and LUMICLEAR Radiance Cream at £36, with five verified test units of each in a synthetic UK warehouse. The approved rehearsal-only shipping fixture accepted `SW1A` addresses and charged £4. Packing and dispatch used a synthetic courier and tracking reference inside the isolated app.

## Actual outcomes

| Check | Result |
| --- | --- |
| Genuine listener readiness | **Pass.** A Test `payment_intent.created` event from Stripe returned HTTP 200. Admin displayed **Stripe test checkout ready**. |
| Hosted card payment | **Pass.** Stripe's sandbox card form collected Stripe's documented success test card. £30.00 GBP paid for `TEST-STRIPE-GB-1BE6A3D0356D43D4A650`. Stripe's API independently reported the original Checkout Session was paid and its PaymentIntent was in Test mode. [Stripe test cards](https://docs.stripe.com/testing) |
| Order, transaction and customer history | **Pass.** Payment Transactions linked to the correct order. The checkout return showed payment confirmed and My Orders displayed the verified payment and subsequent delivery timeline. |
| Duplicate webhook delivery | **Pass.** One genuine signed `checkout.session.completed` event was sent twice to the backend. Both requests returned HTTP 200. MongoDB showed one payment-confirmed event for the order. |
| Decline and cancellation | **Pass.** Stripe declined test order `TEST-STRIPE-GB-0698F2600CA14DE4A2EE`. The genuine `payment_intent.payment_failed` event recorded `card_declined`, with the order still unpaid and one unit held. The owner cancelled the open Stripe session. `checkout.session.expired` returned HTTP 200. The stock worker released the hold about 56 seconds after expiry. Stripe independently reported the session expired. |
| Packing, tracking and handover | **Pass.** Staff packed the paid order, recorded a booking, confirmed handover, and entered in-transit, out-for-delivery and delivered updates. The customer timeline reflected the recorded stages. A second handover and delivery left physical stock unchanged. A Bangladesh order manager was denied the UK order. |
| Authorised partial refund | **Pass.** The owner approved £9.00 after the test return was received and inspected as damaged. Genuine `refund.created` and `refund.updated` notifications returned HTTP 200. The app settled the return. Stripe reported `succeeded` and the refund referenced the original PaymentIntent. Sellable stock stayed at four units. |

The rehearsal used browser and API checks against the same isolated store. The browser harness had to switch into Stripe's hosted iframe and accommodate navigation replacing the checkout response body. The first stock poll stopped at 50 seconds, before the one-minute worker ran. A follow-up checked the same records and continued through the refund without repeating the successful charge.

### MongoDB stock evidence

| Step | Serum physical stock | Serum held | Serum dispatched |
| --- | ---: | ---: | ---: |
| Before checkout | 5 | 0 | 0 |
| Reserved and paid | 5 | 1 | 0 |
| Packed and courier booking saved | 5 | 1 | 0 |
| Courier handover | 4 | 0 | 1 |
| After duplicate handover, delivery and refund | 4 | 0 | 1 |

The declined cream order held one of five units. After genuine session expiry and stock recovery, the cream had five physical units, zero held, and zero dispatched.

## Browser and webhook evidence

- [Stripe setup ready](admin-acceptance/stripe-hosted-rehearsal/01-stripe-test-ready.png)
- [Actual Stripe sandbox card form before entering any card details](admin-acceptance/stripe-hosted-rehearsal/02-stripe-hosted-card-entry.png)
- [Customer payment confirmation](admin-acceptance/stripe-hosted-rehearsal/03-storefront-payment-confirmed.png)
- [Payment Transactions](admin-acceptance/stripe-hosted-rehearsal/04-payment-transaction.png)
- [Staff delivery update](admin-acceptance/stripe-hosted-rehearsal/05-manual-delivery-update.png)
- [My Orders and delivery timeline](admin-acceptance/stripe-hosted-rehearsal/06-customer-order-and-tracking.png)
- [Stripe test decline](admin-acceptance/stripe-hosted-rehearsal/07-stripe-decline.png)
- [Return and verified refund](admin-acceptance/stripe-hosted-rehearsal/08-return-and-refund.png)
- [Redacted Stripe webhook evidence](admin-acceptance/stripe-hosted-rehearsal/webhook-evidence.json)

The Stripe-hosted page displayed **Ascentra** as the merchant name. The order line displayed SHENERIO London. The merchant display name was left untouched for the owner to review in the selected Stripe account before launch.
