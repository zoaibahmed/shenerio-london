# SHENERIO post-Stripe client handover

## Review status on 15 December 2026

| Environment | Observed state |
| --- | --- |
| Main local app | The main NestJS API authenticated against Stripe with the saved Test credentials. Stripe returned the same UK account already bound to Admin. Main payment notifications are waiting for a matching signed update, and Test checkout is off on this backend. No test orders or stock were copied into the main database. The replacement endpoint returned HTTP 401 without an owner session. |
| Isolated Stripe rehearsal | The [genuine hosted rehearsal](SHENERIO_STRIPE_HOSTED_TEST_REHEARSAL.md) passed a £30.00 Test payment, decline, signed notification and replay, stock hold and release, staff packing and courier handover, customer tracking, and a £9.00 Test refund against the original payment. After the merchant-attribution change, a fresh real Test session was recorded against its merchant and expired without charging. Stripe's signed expiry event returned 200 and stock was released. |
| Clean local client review | The dedicated review backend passed its empty-data and startup checks. The two product listings load with zero on-hand stock and no customer, order, staff, payment or warehouse records. Private hosted review still needs approved access and onboarding. |
| Live selling | **Blocked.** No Live Stripe credentials or charging are enabled in the main backend. Live checkout also requires the non-secret account ID approved for SHENERIO, plus the existing provider, notification, store readiness and explicit approval checks. |

## Payment identity and Test-account replacement

The verified UK Test merchant's account API returned **Britsync UK** as its dashboard display name. The actual hosted Checkout Session returned **Ascentra** in `branding_settings.display_name`, and that was the name rendered above the order. SHENERIO's session creation supplies a SHENERIO order description and does not override that display name. The selected merchant's Checkout branding therefore supplied the customer-facing name. The existing merchant identity and legal details were left unchanged. [Stripe Checkout branding](https://docs.stripe.com/payments/checkout/customization/appearance)

1. In SHENERIO's authorised Stripe account, confirm the business details and set the approved public name and logo in Stripe's business and branding settings. Confirm the branding in Stripe-hosted Test Checkout before approving the merchant account for Live payments.
2. Finish open Test payments and approved refunds in the original account. Pause the isolated hosted Test checkout if it is running. In **Payment Setup → Test → Advanced Setup**, choose **Replace Test account**. Enter the new UK Test credentials and its own webhook signing secret. The owner confirms their identity using the existing password or a current elevated session.
3. The replacement operation verifies the proposed UK account with Stripe before it changes the saved connection. It preserves the original Stripe account on historical orders, leaves their provider references intact, and removes the retired signing secret from the new connection. Existing transactions show the original account suffix in the detail drawer. Refunds and cancellations for earlier payments cannot be sent using the new merchant. Use the original account's Stripe dashboard for that work.
4. Point the new account's Test CLI listener or HTTPS endpoint at the appropriate Test route (`/api/v1/payment-events/GB/stripe/test`). In Admin, choose **Verify Payment Notifications** after the new account sends a signed update. The Live endpoint has its own secret and remains separate. Saving or replacing Test credentials does not start live selling. [Stripe local forwarding](https://docs.stripe.com/cli/listen)

The replacement flow was exercised with isolated provider fixtures, including a blocked change with an open payment, a retired signing secret that was rejected, and a cross-account callback that could not update the original order. It was not performed on the main account. SHENERIO's own merchant credentials and branding were not supplied for this handover.

## Client review and email

Use a private HTTPS review hostname with access restricted at the proxy. Point it at the dedicated `shenerio_client_review` replica database and keep Test identities, local owner bypass, payment simulations, and live charging off. Build the frontend against the private review API and keep its assets and API access within the protected environment. The clean review site is for layout, workflows, approved catalogue and configuration review. Use the separate isolated Test store for any payment rehearsal.

Provision the actual owner using the existing initial-owner procedure with their approved email in the dedicated review database. Test that the owner receives the sign-in code and can complete email MFA before giving client access. Approve the sender and reply-to details separately, and verify receipt in an approved mailbox before enabling review email. SMTP authentication passed without sending a message. A client mailbox receipt, owner onboarding and real order email delivery are still unverified. Isolated sign-in, MFA capture, short-lived verification and market permissions were tested with dedicated fixtures.

## Integration and regression coverage

- **Payments.** Payment Setup now groups connection, editable keys and verification. An unavailable Live drawer shows an explanation and a Test navigation action without credential fields or Save. The transaction table exposes order number, customer, amount, payment status, method and date. The detail view links to orders and refunds and retains the Stripe reference and last unsuccessful attempt.
- **Browser.** Opened Dashboard, Products, Orders, Website Content, Store Settings, Team & Access and Payment Setup. Exercised Test and Live switching, editable fields, invalid entry, owner verification, encrypted save and reload, notification verification, payment-to-order navigation, paid and declined isolated checkout, packing, delivery, My Orders and secure guest access. Scoped axe checks passed on the desktop and mobile drawer and the order details. Keyboard dismissal restored focus. Reduced motion was used for the acceptance checks.
- **Review API.** Clean-database startup and catalogue, unauthenticated access rejection, tax draft and retained approval, disabled courier save, staff permissions and directory passed. The isolated Orders check also verified that the owner can read the full delivery address after fresh verification, that customer summaries mask contact information, and that viewing the address creates an audit entry. The first review check used an expired fixture sign-in. It passed after it was changed to obtain fresh sessions for its isolated staff.
- **Technical.** Frontend and backend TypeScript builds and lint passed, as did all 39 existing frontend tests and the Stripe and merchant-isolation contracts. Browser checks cover the listed actions and screens. Other primary actions on those screens still need the client's approved-data walkthrough. No genuine charge or refund was repeated to validate styling.

## Evidence

- Payment Setup [before](admin-acceptance/payment-tracking/after-payment-setup.png) and [after](admin-acceptance/payment-handover/after-payment-setup.png)
- [Test key drawer](admin-acceptance/payment-handover/after-key-entry.png), [Live unavailable](admin-acceptance/payment-handover/after-live-unavailable.png), [mobile Test form](admin-acceptance/payment-handover/mobile-key-entry.png) and [mobile actions](admin-acceptance/payment-handover/mobile-key-entry-actions.png)
- [Payment setup walkthrough](admin-acceptance/payment-handover/payment-setup.webm) and [Payment Transaction](admin-acceptance/payment-handover/payment-transaction.png)
- [Customer order and tracking](admin-acceptance/payment-handover/customer-my-orders-and-timeline.png) and [private guest lookup](admin-acceptance/payment-handover/secure-guest-tracking.png)

Client review was verified locally. A private hostname and access policy, client owner onboarding, and approved mail delivery are pending. Live selling still requires the approved SHENERIO merchant, branding, live signed notifications, verified communications and approved delivery, inventory, tax and policies. There has been no push, deployment, real charge or application-level activation.
