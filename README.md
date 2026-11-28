# FlagPilot 🚀

### A Developer Control Center for Flagsmith

FlagPilot is an open-source feature flag management dashboard built using React, Node.js, Express and Flagsmith.

It helps developers manage feature flags across Development and Production environments, compare configurations, review pending releases, and monitor changes.

## Features

- Live Flagsmith integration
- Development and Production environment management
- Enable and disable feature flags
- Production change confirmation
- Environment comparison
- Production readiness check
- Activity log
- Dashboard analytics
- Search and filtering 

## Tech Stack

**Frontend**
- React
- Vite
- JavaScript
- CSS

**Backend**
- Node.js
- Express.js

**Integration**
- Flagsmith API

## Getting Started

### Prerequisites
- Node.js and npm
- A Flagsmith account
- Git

### 1. Clone the repository

git clone https://github.com/DADDY-LEON/FlagPilot.git

cd FlagPilot

### 2. Install frontend dependencies

npm install

### 3. Configure frontend

Create a `.env.local` file in the project root.

Add this line:

VITE_FLAGSMITH_ENVIRONMENT_KEY=your_development_environment_key

### 4. Configure backend

Open a terminal inside the server folder.

Run:

cd server

npm install

Create a `.env` file inside the server folder.

Add these placeholder variables:

FLAGSMITH_API_TOKEN=your_flagsmith_api_token

PORT=5000

FLAGSMITH_ENVIRONMENT_KEY=your_development_environment_key

PRODUCTION_FLAGSMITH_ENVIRONMENT_KEY=your_production_environment_key

Never upload your environment files or private API tokens.

### 5. Start the backend

From the server folder, run:

npm run dev

### 6. Start the frontend

Open another terminal in the project root and run:

npm run dev

Open the local URL shown by Vite, usually:

http://localhost:5173

## Security

- Private API tokens remain on the backend.
- Environment variables are stored locally.
- Environment files are excluded using `.gitignore`.
- Production changes require confirmation.

## Built With

Flagsmith — An open-source feature flag and remote configuration platform.

https://www.flagsmith.com/

## Project Goal

FlagPilot aims to make feature flag management easier and safer through environment comparison, release review, and feature flag monitoring.

