# Story check

Checks a news story before a company posts it as its own.

1. Was the feature switched on at that center?
2. Was it used that day?
3. What did the center say? Only a person's answer can clear a story.

Rules, no AI. See `decide` in `lib/logic.js`.

## Run
`npm install`, then `DEV_USER=you@example.com npm start`. Tests: `npm test`, with `TEST_DATABASE_URL` for Postgres.

## Settings
- `APP_CONFIG`: JSON with the company's names, sign-in and data requests. Keys are in `lib/config.js`.
- `DATABASE_URL`: Postgres. Without it, stories are lost on restart.
- `NODE_ENV=production`: turns off the local sign-in.
- `REDIRECT_TO`: runs a front door instead of the app. It holds no data and forwards every page to this address.
- `PORT`: set by the platform. Health check: `/healthz`.

Keep company data, names and requests out of this repository.
