# classManage organisation_service

NestJS API built with TypeScript.

## Getting started

```bash
npm install
npm run start:dev
```

The server listens on port `3003` by default. Set `PORT` to use a different port. The starter endpoint is `GET /api`.

## Commands

- `npm run build` — compile to `dist/`
- `npm run start:dev` — run in watch mode
- `npm run start:prod` — run the compiled application
- `npm run lint` — lint TypeScript source

## Email Provider Configuration

The notifications module selects the email provider via `EMAIL_PROVIDER` (`ses` or `mailjet`, defaulting to `ses` when unset). Configuration is validated only for the active provider on startup.

### Mailjet (`EMAIL_PROVIDER=mailjet`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `EMAIL_PROVIDER` | Yes | `ses` | Set to `mailjet` to enable Mailjet Send API v3.1 |
| `MAILJET_API_KEY` | Yes | — | Mailjet API key (HTTP Basic username) |
| `MAILJET_SECRET_KEY` | Yes | — | Mailjet Secret key (HTTP Basic password) |
| `MAILJET_FROM_EMAIL` | Yes | — | Verified sender address (e.g. `support@edbook.in`) |
| `MAILJET_FROM_NAME` | No | `EdBook` | Sender display name |
| `MAILJET_REPLY_TO_EMAIL` | No | — | Optional default Reply-To address (Mailjet supports a single Reply-To address per message) |
| `MAILJET_TIMEOUT_MS` | No | `10000` | Request timeout in milliseconds |
| `MAILJET_VERIFICATION_TEMPLATE_ID` | No | `8605712` | Mailjet template ID used for user email verification |

### AWS SES (`EMAIL_PROVIDER=ses` or unset)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `AWS_SES_REGION` (or `AWS_REGION`) | Yes | — | AWS region for SESv2 |
| `AWS_SES_FROM_EMAIL` | Yes | — | Verified SES sender address |
| `AWS_SES_FROM_NAME` | No | `EdBook` | Sender display name |
| `AWS_SES_REPLY_TO_EMAIL` | No | — | Optional default Reply-To address |
| `AWS_SES_CONFIGURATION_SET` | No | — | Optional SES configuration set |

## Deployment & Rollback

On the EC2 host, backend environment variables are loaded from `/etc/edumanage/backend.env` (mode `600`) by `.github/workflows/deploy-backend-dev.yml`:

1. Add `EMAIL_PROVIDER=mailjet`, `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, `MAILJET_FROM_EMAIL=support@edbook.in`, and `MAILJET_FROM_NAME=EdBook` to `/etc/edumanage/backend.env` on the target instance before deploying (or restart `edumanage-backend` after updating it).
2. Deploy via the existing GitHub Actions workflow on `dev`. No database migrations are required.
3. To roll back email delivery without a code deploy, set `EMAIL_PROVIDER=ses` (with valid `AWS_SES_*` variables) in `/etc/edumanage/backend.env` and restart `edumanage-backend`, or redeploy the `edumanage-backend:rollback` image tag.
