# Buy for me payments

Configure an enabled mNotify v2 API key and an approved sender ID (at most 11 characters) in admin Settings or via `MNOTIFY_API_KEY` and `MNOTIFY_SENDER_ID` in the server environment. See [messaging settings](messaging-settings.md) for the encryption key required by admin Settings. Keep the key secret. Configure matching Paystack keys and the existing Paystack webhook URL; the webhook must be publicly reachable. `PUBLIC_APP_URL` must be the public HTTPS storefront address.

The admin enters the total including all fees in GHS. A quote's amount and Paystack reference cannot be changed once created, because an issued checkout link can still be paid. The admin can resend the same link. mNotify acceptance means it accepted the message, not that it was delivered. The quick SMS endpoint does not support all international destinations; check mNotify for rejected recipients.

If initialization times out or the server fails before saving Paystack's checkout URL, the transaction may have been created even though no link is available. Check the reference in Paystack before retrying or resolving the request manually. A signed webhook must match the reference, amount, currency, account mode and customer email before a quote is marked paid. Run the normal database schema synchronization before deploying the updated server.
