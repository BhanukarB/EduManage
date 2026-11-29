# EduManage

EduManage manages classes, staff, students and courses for educational institutes.

## Frontend development

Install the project's Node.js dependencies with `npm ci` in `frontend/`. Run the following npm commands from that directory.

| Command | Server-side API destination |
| --- | --- |
| `npm run dev` or `npm run dev:local` | Local NestJS at `http://localhost:3003/api` |
| `npm run dev:cloud` | AWS NestJS through SSM at `http://127.0.0.1:13003/api` |

For local development, start the configured backend with `npm run start:dev` in `backend/`. For cloud development, start `npm run tunnel:backend` in a separate terminal and wait for the session to report that the port is open. Restart the frontend with the desired command when switching. The launcher sets the server-only `BACKEND_API_URL` from `frontend/config/local.env` or `cloud.env`. Keep these tracked files limited to the public development settings shown above. Keep credentials in private, Git-ignored environment files or your AWS credential provider.

## AWS tunnel setup

Install AWS CLI v2 and the AWS Session Manager plugin on your Mac and ensure both executables and macOS `lsof` are on PATH. The instance must be online in Systems Manager in `ap-southeast-2`, and your existing AWS identity must have access to start the specified sessions. Use your organisation's approved AWS sign-in method. For IAM Identity Center, configure a named profile once and sign in before starting a tunnel.

```sh
aws configure sso --profile education-dev
aws sso login --profile education-dev
export AWS_PROFILE=education-dev
```

Set the profile in the terminal running the tunnel. Omit AWS_PROFILE to use the default AWS credential chain. Both tunnel commands check prerequisites, local port availability and AWS identity before starting a foreground session through instance `i-0f4e07a56eabf63b2`. Keep the terminal open while connected and press Ctrl-C to disconnect.

## pgAdmin access to cloud PostgreSQL

Run `npm run tunnel:db` from `frontend/` (or `./scripts/tunnel-db.sh` from the repository root). Wait for port 5433 to open, then register a server in pgAdmin with these settings.

| Setting | Value |
| --- | --- |
| Host | `127.0.0.1` |
| Port | `5433` |
| Maintenance database | `education_dev` |
| Username | `dbadmin` |
| Password | Retrieve privately from the approved AWS Secrets Manager entry and enter directly in pgAdmin |
| SSL mode | `require` |
| SSH tunneling | Disabled |

The SSM remote-host session connects from EC2 to `education-dev-db.cf2w2iogkmi6.ap-southeast-2.rds.amazonaws.com:5432` using existing private network access.

## Troubleshooting

- For a missing command, check `aws --version` and `session-manager-plugin --version` in the tunnel terminal.
- If identity verification fails, confirm the active profile and network connection. Renew an expired Identity Center login with `aws sso login --profile education-dev`.
- If a port is busy, inspect its listener with `lsof -nP -iTCP:13003 -sTCP:LISTEN` (use 5433 for pgAdmin). Reuse the intended tunnel or stop the conflicting process.
- For AccessDenied or TargetNotConnected, confirm the profile, existing session permissions and managed instance status with your AWS administrator.
- For proxy connection errors, check the selected frontend command, tunnel terminal and backend listener on port 3003. For pgAdmin timeouts, confirm the DB session is open and EC2 can reach the private RDS endpoint. For database login errors, verify the database name, username and current secret.

### Bootstrap the initial platform administrator

From the repository root, put the following variables in a private, Git-ignored environment file such as `.env.cloud` (mode 600). Use `DB_HOST` for the actual database hostname on its TLS certificate. Set `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`. Quote values containing a hash character. For RDS, set `NODE_EXTRA_CA_CERTS` to the path to the trusted AWS RDS CA bundle. Use a unique administrator password of at most 72 UTF-8 bytes.

With the cloud DB tunnel open, run the following from the repository root using Node.js with `--env-file` support. Use a clean shell because exported variables take precedence over file values.

```sh
npm --prefix backend run build
node --env-file=.env.cloud backend/dist/db/tasks/seed-super-admin.js education_dev 127.0.0.1 5433
```

For another environment with the variables already exported, run `npm --prefix backend run seed:super-admin -- EXPECTED_DATABASE`. The optional second and third arguments override the TCP host and port while preserving the TLS hostname. Apply the existing application migrations before bootstrapping.

The seed checks the connected database name and inspects matching records before writing. It uses one transaction to synchronize application permission names, map them to the global `super_admin` role and create an unscoped user assignment. Reruns verify the password and grant. A conflicting role, an existing ordinary account, or additional assignments require manual review.
