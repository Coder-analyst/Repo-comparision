# Repo Comparison Project

This project allows for real-time synchronization and comparison of file trees between users. It consists of a Server, a Client UI, and a Tracker script.

## Project Structure

- **server/**: Node.js/Express server with Socket.io and Redis (optional). Handles file state and comparison logic.
- **client/**: React (Vite) application for the frontend interface.
- **tracker/**: Node.js script that watches a local directory and syncs changes to the server.

## Prerequisites

- Node.js (v14+ recommended)
- Redis (Optional, falls back to in-memory store if not available)

## Installation & Running

### 1. Server

Navigate to the `server` directory and install dependencies:

```bash
cd server
npm install
```

Start the server:

```bash
npm start
# Server runs on http://localhost:3001
```

### 2. Client

Navigate to the `client` directory and install dependencies:

```bash
cd client
npm install
```

Start the development server:

```bash
npm run dev
# Application usually runs on http://localhost:5173
```

### 3. Tracker

The tracker syncs a local folder to the server. Open a new terminal:

```bash
cd tracker
npm install
```

Run the tracker with a username and the directory you want to watch:

```bash
# Usage: node track.js --user <username> --dir <path_to_watch>
node track.js --user user1 --dir ../project-a
```

(Replace `../project-a` with the actual path you want to sync).

To simulate a second user, run another tracker instance in a separate terminal watching a different folder:

```bash
node track.js --user user2 --dir ../project-b
```

## Usage

1. Open the Client in your browser.
2. Select users to compare from the UI (e.g., compare `user1` vs `user2`).
3. View the file tree comparison (Added, Deleted, Modified files).
