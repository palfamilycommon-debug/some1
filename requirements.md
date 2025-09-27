# Project Dependencies

This document outlines all the dependencies required to run the EcomMitra project.

## Prerequisites

- Node.js (v18 or higher)
- npm (v9 or higher) or yarn
- PostgreSQL (v14 or higher)

## Core Dependencies

### Backend Dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| express | ^4.19.2 | Web framework for Node.js |
| pg | ^8.16.3 | PostgreSQL client for Node.js |
| socket.io | ^4.8.1 | Real-time bidirectional event-based communication |
| jsonwebtoken | ^9.0.2 | JSON Web Token implementation |
| bcrypt | ^5.1.1 | Password hashing |
| dotenv | ^16.4.5 | Loads environment variables from .env file |
| express-session | ^1.18.0 | Session middleware for Express |
| cors | ^2.8.5 | Enable CORS |
| compression | ^1.7.4 | Response compression |
| cookie-parser | ^1.4.6 | Parse Cookie header |
| csv-parser | ^3.2.0 | CSV parsing |
| express-rate-limit | ^7.5.1 | Basic rate-limiting middleware |
| multer | ^1.4.5 | File upload handling |
| jspdf | ^3.0.2 | PDF generation |
| jspdf-autotable | ^5.0.2 | Generate PDF tables |
| xlsx | ^0.18.5 | Excel file generation/parsing |

### Frontend Dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| react | ^18.2.0 | Frontend library |
| react-dom | ^18.2.0 | React DOM rendering |
| react-query | ^3.39.3 | Data fetching and state management |
| framer-motion | ^11.0.25 | Animation library |
| recharts | ^3.2.0 | Charting library |
| wouter | ^3.1.1 | Routing |
| @radix-ui/react-slot | ^1.2.3 | UI primitives |
| class-variance-authority | ^0.7.1 | Class name utilities |
| lucide-react | ^0.368.0 | Icons |
| tailwind-merge | ^3.3.1 | Merge Tailwind CSS classes |
| react-dropzone | ^14.3.8 | File upload component |
| socket.io-client | ^4.8.1 | Client-side WebSocket |

## Development Dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| typescript | ^5.2.2 | Type checking |
| vite | ^5.2.0 | Build tool and dev server |
| tsx | ^4.16.2 | TypeScript execution |
| @types/* | various | TypeScript type definitions |
| eslint | ^8.57.0 | Linting |
| prettier | ^3.0.0 | Code formatting |
| tailwindcss | ^3.4.3 | CSS framework |
| postcss | ^8.4.38 | CSS processing |
| autoprefixer | ^10.4.19 | CSS vendor prefixing |

## Installation

1. Clone the repository:
   ```bash
   git clone <repository-url>
   cd Rcommitra
   ```

2. Install dependencies:
   ```bash
   npm install
   # or
   yarn
   ```

3. Set up environment variables:
   - Copy `.env.example` to `.env`
   - Update the database connection details and other environment variables

4. Start the development servers:
   ```bash
   # Start both frontend and backend in development mode
   npm run dev
   
   # Or run them separately
   npm run dev:frontend  # Frontend on http://localhost:5173
   npm run dev:backend   # Backend on http://localhost:5000
   ```

## Database Setup

1. Make sure PostgreSQL is installed and running
2. Create a new database
3. Update the database connection details in `.env`
4. The application will create the necessary tables on first run

## Build for Production

```bash
# Build both frontend and backend
npm run build

# Start production server
npm start
```

## Environment Variables

Create a `.env` file in the root directory with the following variables:

```env
# Server
PORT=5000
NODE_ENV=development

# Database
DB_HOST=localhost
DB_PORT=5432
DB_NAME=your_database_name
DB_USER=your_database_user
DB_PASSWORD=your_database_password

# JWT
JWT_SECRET=your_jwt_secret_key
JWT_EXPIRES_IN=24h

# Session
SESSION_SECRET=your_session_secret

# CORS (comma-separated origins)
ALLOWED_ORIGINS=http://localhost:5173
```

## Troubleshooting

- If you encounter any dependency issues, try deleting `node_modules` and `package-lock.json`, then run `npm install` again
- Make sure all environment variables are properly set in the `.env` file
- Check the console logs for any error messages
- Ensure PostgreSQL is running and accessible with the provided credentials
