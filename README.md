# Montra Personal Finance

A personal-finance workspace built with React, Vite, Node.js, and Express. It stores records in a JSON file locally or in private Vercel Blob storage when deployed—there is no database.

## Features

- JWT-based registration, login, logout, profile updates, and password changes
- Dashboard with account balance, monthly income and expenses, savings, budget progress, and spending charts
- Income and expense transaction history with add, edit, and delete actions
- Monthly and category budgets with spending alerts
- Savings goals and emergency-fund tracking
- Manually maintained investment portfolio for stocks, mutual funds, gold, and fixed deposits
- Recurring payments and bill reminders
- Monthly reports, browser print-to-PDF, and local rule-based financial insights
- Indian rupee formatting and light/dark themes

## Requirements

- Node.js 20 or newer
- npm

## Run locally

Install dependencies and start the API and frontend together:

```sh
npm install
npm run start
```

Open the Vite URL shown in the terminal (normally `http://localhost:5173`). The API listens on port `3002`; Vite proxies `/api` requests to it.

To run either process separately, use `npm run server` and `npm run dev` in separate terminals.

## Configuration and data

The API reads `PORT` and `JWT_SECRET` from the environment (or a root `.env` file). `PORT` defaults to `3002`. The Vite `/api` proxy target can be overridden with `API_URL` if that port is already in use. Set a unique, long `JWT_SECRET` before using the app beyond local development; Vercel deployments require it to be configured.

Locally, user accounts and finance records are stored in `server/data.json`. On Vercel, the same JSON data is stored in a private Blob object named `finance-data.json`; connect a private Blob store to the Vercel project. Passwords are hashed, and each account's transactions, budgets, savings goals, investments, recurring payments, and reminders are stored under that user's account. The local data file and `.env` are excluded from Git.

Password recovery creates a reset URL in the API server or Vercel function logs and expires after 15 minutes. No email provider is configured. Insights are generated locally from entered data, investment values are entered manually (not live market prices), and PDF reports use the browser's print dialog.

## Deploy on Vercel

The repository includes a Vercel catch-all API function at `api/[...path].js`. Connect a **private** Vercel Blob store to the project; the server uses it for `finance-data.json`. Configure a strong `JWT_SECRET` for production and preview deployments, then deploy the `main` branch. The existing local `server/data.json` is intentionally excluded from Git and is not copied to the cloud; create a new account in the deployed app.

## Checks

```sh
npm run lint
npm run build
```
