# EdBook Payment Service

Independently deployable NestJS 11 microservice for payment processing, using PostgreSQL and Knex.

## Prerequisites

- Node.js 22+
- PostgreSQL 15+

## Database Migrations

Run migrations using the database connection configured in the root `.env` (or `PAYMENT_DATABASE_URL`):

```bash
npm run migrate
```

## Running Locally

```bash
npm install
npm run start:dev
```

The service listens on `PAYMENT_PORT` (default `3005`) and exposes `GET /health`.

## Testing

```bash
npm run build
npm run lint
npm test
```
