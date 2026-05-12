
# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a **社交媒体账号管理系统** (social media account management system) for Xiaohongshu (小红书). It consists of a backend service and a frontend web application.

## Repository Structure

- **server/**: Backend service built with Node.js, Express, TypeScript, and Prisma ORM.
- **web/**: Frontend application built with React, TypeScript, Vite, and Ant Design.

## Backend (server/)

### Key Technologies
- Node.js + Express + TypeScript
- Prisma ORM with SQLite database
- JWT authentication
- Playwright for browser automation
- Winston for logging

### Available Scripts
```bash
cd server/
npm run dev                # Start development server with auto-reload
npm run build              # Compile TypeScript to JavaScript
npm start                  # Start production server
npm run prisma:migrate     # Run Prisma migrations
npm run prisma:seed        # Seed the database
npm run prisma:studio      # Open Prisma Studio (database GUI)
```

### Backend Routes
- `/api/user` - User authentication (public)
- `/api/post` - Post management (protected)
- `/api/upload` - File uploads (protected)
- `/api/dashboard` - Dashboard data (protected)
- `/api/workflow` - Workflow operations (protected)
- `/api/webhook` - Webhook handling (public)
- `/api/notes` - RedBook note management (protected)
- `/api/accounts` - Social account management (protected)
- `/api/ai-model` - AI model configuration (protected)
- `/api/playwright` - Playwright automation (protected)
- `/api/publish` - Publishing operations (protected)
- `/api/crawler` - Crawler operations (protected)

## Frontend (web/)

### Key Technologies
- React 19 + TypeScript
- Vite (build tool)
- Ant Design (UI component library)
- React Router (client-side routing)
- Zustand (state management)
- Axios (HTTP client)

### Available Scripts
```bash
cd web/
npm run dev                # Start Vite dev server
npm run build              # Build for production
npm run lint               # Run ESLint
npm run preview            # Preview production build
```

## Database

The backend uses Prisma ORM with SQLite. The schema is defined in `server/prisma/schema.prisma` and includes models for:
- `User` - System users
- `Post` - User posts
- `RedBookNote` - Xiaohongshu notes
- `SocialAccount` - Social media accounts
- `AiModel` - AI model configurations
- `PublishLog` / `NotePublishLog` - Publishing history logs

## Deployment

The repository includes several Python scripts for deployment and server management (e.g., `deploy.py`, `deploy-backend-changes.py`, `restart-backend.py`, etc.).
