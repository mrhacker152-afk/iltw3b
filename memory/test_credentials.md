# Test Credentials for ILTMC Website

Credentials are not stored in this file. Provide them through environment variables
(or the Vault) before running tests.

## Admin Panel
- **URL**: /admin
- **Email**: `ADMIN_EMAIL` env var (default `admin@iltmc.com`)
- **Password**: `ADMIN_PASSWORD` env var (the app's seeded default is documented in `DEPLOYMENT_GUIDE.md`)

## Member Portal
- **URL**: /member
- **Test Member Email**: `TEST_MEMBER_EMAIL` env var
- **Test Member Password**: `TEST_MEMBER_PASSWORD` env var

## Gmail SMTP (for email notifications)
- **Email**: `SMTP_USER` env var
- **App Password**: `SMTP_PASS` env var (configured in `.env`)
