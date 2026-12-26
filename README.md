# WhatsApp Complaint Desk with SMS Updates

Customers report a problem on WhatsApp. An admin updates its status, and the customer gets an SMS and a WhatsApp message.

## Features
- Collects name, mobile number, problem and optional photo
- Gives a complaint ID such as CMP001
- Status check only from the chat that raised the complaint
- Admin page: Open → In Progress → Resolved
- Twilio SMS on each status change, recorded as sent or failed
- Failed SMS retried 3 times, then flagged

## Tech
Node.js, Express, Baileys (WhatsApp), Firebase Firestore, Twilio

## Setup
1. Install Node.js 22 or later.
2. Run `npm install`.
3. In Firebase, create a Firestore database. Generate a service account key and save it as `serviceAccount.json`.
4. Copy `.env.example` to `.env` and fill in your values.
5. Run `npm start`, then scan the QR code with WhatsApp > Linked devices.
6. Open http://localhost:3001 and sign in.

## Use
Send `hi` from another phone and follow the questions. Send the complaint ID to check status. Send `cancel` to stop.

## Test a failed SMS
Set `SIMULATE_SMS_FAIL=true`, restart and change a status. The page shows the retries, then the failed flag.

## Limitations
- A Twilio trial sends only to verified numbers, using fixed template text. The exact status is sent on WhatsApp.
- Baileys is an unofficial WhatsApp library.
- Unfinished chats reset when the app restarts.