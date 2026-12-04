# Admin messaging settings

The admin Settings page configures the mNotify sender ID and API key, and the Google account and app password used for outgoing email. The mNotify sender ID must already be approved. Google app passwords require 2-Step Verification and might not be available for every Workspace account.

Before saving credentials in the admin page, set `SETTINGS_ENCRYPTION_KEY` in the server's secret environment to a random 32-byte base64 key. Generate one locally with `openssl rand -base64 32`. Use the same key on every server instance and retain it securely across deployments and backups. Changing or losing the key makes previously saved secrets unreadable; restore the original key or replace the secrets in admin settings. Never put the key in source control or share it with the database.

Secrets are encrypted with AES-256-GCM before storage and are never returned to the admin browser. Only accounts in `ADMIN_EMAILS` can access the settings API. Use HTTPS for the admin site. Saved values override the existing `MNOTIFY_SENDER_ID`, `MNOTIFY_API_KEY`, `GMAIL_USER`, and `GMAIL_APP_PASSWORD` environment settings. When a saved value is removed or empty, the corresponding environment setting is used if present.

Synchronize the Prisma schema as part of deployment before using the settings. Configuration is separate from actual provider validation: test email delivery and an mNotify SMS with your own accounts after setup.

## Admin notifications

Enter an admin notification phone number and email address in Settings. If no notification email is saved, the first address in `ADMIN_EMAILS` is used. Configure both mNotify and Google email credentials above. A new order generates an alert marked awaiting payment; a verified payment generates another alert. Buy for me requests and confirmed quote payments also generate alerts. SMS and email are independent and delivery failures are logged; these notifications are best effort and are not automatically retried.
