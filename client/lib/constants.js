// Global constants for the frontend application

export const BACKEND_URL =
    process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

export const BACKEND_API_URL =
    process.env.NEXT_PUBLIC_BACKEND_API_URL || `${BACKEND_URL}/api`;

// Add other global constants here as needed
