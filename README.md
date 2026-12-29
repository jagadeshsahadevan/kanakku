# Kanakku

A personal money app for phone and computer. It is a static website: your Google Sheet is the database, and the browser talks to Google Sheets directly. There is no server, and this repository contains no personal data.

**It covers:** bank balances, loans you owe and gave, shared credit card spends, friends' EMIs on your cards, savings goals, gold, planned expenses, routine payments, card benefits, and loan schedules on reducing balance or fixed interest.

Add `?demo` to the address to look around with made-up data.

## Set up Google sign-in (once)

Use the Google account that owns the sheet.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project.
2. In **APIs & Services → Library**, enable the **Google Sheets API**.
3. Open **Google Auth Platform** and fill in the app name and your email. Choose **External**, then add your own Google accounts under **Audience → Test users**.
4. In **Clients**, create a client of type **Web application**. Add your site to both lists:
   - Authorised JavaScript origins: `https://YOUR-NAME.github.io`
   - Authorised redirect URIs: `https://YOUR-NAME.github.io/kanakku/` (keep the last slash)
5. Copy the client ID into `config.js`. It is a public identifier, not a secret. Never add the client secret; the app does not use one.

Open the app, paste the link to your sheet, and sign in. For your phone, use **Settings → Copy setup link**.

## How your data is kept

- The app reads `CB`, `JS LOAN`, `JS OTHER ASSETS`, `BILL`, `PLANNED EXPENSES`, `Valid Value` and `CC Benefit`. It adds rows there and can mark a planned expense as settled. It never deletes rows from them.
- Everything else is in tabs that start with `APP_`. Keep their headings and the ID column as they are. You can edit the other cells by hand.
- Before changing a row, the app checks that it is still the same row in the sheet.
- The sheet link is saved only in your browser. The Google session lasts about an hour, then renews.

## Develop

`python3 -m http.server 4173` and open `http://localhost:4173/?demo`. Run the tests with `npm test`.
