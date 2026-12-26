# Study Desk

Study Desk is a personal study planner built with React, Node.js, Express, and MongoDB. It brings notes, tasks, and a calendar together in one account.

## Live application

Try Study Desk at [https://study-desk-qeb1.onrender.com](https://study-desk-qeb1.onrender.com). The application is hosted on Render and uses MongoDB Atlas for its database.

## Features

| Area | What you can do |
| --- | --- |
| Account | Sign up, log in, stay signed in after refreshing, and log out from the profile dropdown. |
| Notes | Create, edit, and delete plain-text study notes. |
| Tasks | Add tasks with optional due dates, edit them, mark them complete, reopen them, and delete them. |
| Calendar | Browse months, select a day, and create, edit, or delete scheduled events. Dated tasks also appear on the calendar. |
| Focus sessions | Start a 25-minute timer, optionally link an open task, pause or resume, and review your 50 most recent completed sessions. An active session survives refreshes. |

Each account has its own notes, tasks, events, and focus sessions. Changing a task’s due date on the Tasks page moves its deadline on the Calendar.

## Tech stack

- **Frontend:** React, Vite, and React Router
- **Backend:** Node.js and Express
- **Database:** MongoDB, hosted on MongoDB Atlas
- **Application hosting:** Render
- **Authentication:** Cookie-based sessions stored in MongoDB and passwords hashed with Argon2

## Local setup

### Prerequisites

- Node.js 22.19 or Node.js 24 LTS, with npm
- MongoDB Community Server running locally on port `27017`
- Git

### 1. Clone the repository and install dependencies

```bash
git clone https://github.com/Ohil09/Study-desk.git study-desk
cd study-desk

cd server
npm ci

cd ../client
npm ci
```

### 2. Configure the backend

For local development, create a `.env` file inside the `server` folder:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/study_desk
SESSION_SECRET=replace_with_a_generated_secret
```

Generate the session secret:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Paste the generated value into `SESSION_SECRET`. Keep `server/.env` out of Git.

For the hosted deployment, set `MONGODB_URI` to your MongoDB Atlas connection string and set `SESSION_SECRET` in the Render service's environment variables.

### 3. Start the backend

From the repository root, open a terminal and run:

```bash
cd server
npm run dev
```

Open [http://127.0.0.1:3000/api/health](http://127.0.0.1:3000/api/health). The API should return `{"ok":true}`.

### 4. Start the frontend

Keep the backend running. Open a second terminal at the repository root and run:

```bash
cd client
npm run dev
```

Open the URL printed by Vite, usually [http://localhost:5173](http://localhost:5173). Create an account and log in to get started.

## Try it out

1. Create a note with your study goals for the week.
2. Add a task with a due date.
3. Open the Calendar, select that date, and schedule a study session.
4. Change the task’s due date on the Tasks page. Open the Calendar again to see the task move while the study session stays on its original date.