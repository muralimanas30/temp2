const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const { errorHandler } = require('./errorHandler/errorHandler');
const routes = require('./routes');
const http = require('http');
const socketio = require('socket.io');
const Chat = require('./models/Chat');
const app = express();

// --- DB connection (REST + socket handlers depend on Mongo) ---
const connectDB = require("./db/connect");

const ready = (async () => {
    await connectDB();
})();

// Professional request logger middleware
app.use((req, res, next) => {
    const user = req.user ? `[user:${req.user._id}]` : "[user:anonymous]";
    const auth = req.headers?.authorization ? "[REDACTED]" : undefined;

    const redactBody = (body) => {
        if (!body || typeof body !== "object") return body;
        const clone = Array.isArray(body) ? [...body] : { ...body };
        const keysToRedact = ["password", "token", "accessToken", "refreshToken"];
        for (const k of keysToRedact) {
            if (k in clone) clone[k] = "[REDACTED]";
        }
        return clone;
    };

    const includeBody = process.env.LOG_BODY === "1" && req.method !== "GET";
    const bodyPart = includeBody ? ` | body: ${JSON.stringify(redactBody(req.body))}` : "";

    console.log(
        `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} ${user}` +
        (auth ? ` | auth: ${auth}` : "") +
        bodyPart
    );
    next();
});

app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

// Mount all API routes
app.use('/api', routes);

// Centralized error handler
app.use(errorHandler);

// Create HTTP server and attach Socket.io
const server = http.createServer(app);
const io = socketio(server, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST']
    }
});

// Add low-level engine.io error logging (helps diagnose 400)
io.engine.on("connection_error", (err) => {
    console.error("[SOCKET] connection_error", {
        code: err.code,
        message: err.message,
        context: err.context,
    });
});

// --- Socket JWT auth (major security) ---
const jwt = require("jsonwebtoken");
function verifySocketToken(token) {
    if (!token) return null;
    try {
        return jwt.verify(token, process.env.JWT_SECRET);
    } catch {
        return null;
    }
}

// Socket.io chat logic with enhanced logging
io.on('connection', (socket) => {
    // If you enabled strict JWT rejection earlier, temporarily log token status:
    const token = socket?.handshake?.auth?.token;
    if (!token) {
        console.warn(`[SOCKET] Connected without token | socket:${socket.id}`);
    }

    socket.on("error", (err) => {
        console.error(`[SOCKET] socket error | socket:${socket.id}`, err);
    });

    const decoded = verifySocketToken(token);

    if (!decoded?.userId) {
        console.warn(`[SOCKET] Unauthorized socket rejected: ${socket.id}`);
        socket.emit("unauthorized", { error: "Invalid/expired token" });
        socket.disconnect(true);
        return;
    }

    socket.userId = decoded.userId;
    console.log(`[SOCKET] Client connected: ${socket.id} | userId: ${socket.userId}`);

    socket.on('joinIncident', ({ incidentId } = {}) => {
        if (!incidentId) {
            console.warn(`[SOCKET] joinIncident missing incidentId | socket: ${socket.id}`);
            return;
        }
        socket.join(`incident_${incidentId}`);
        console.log(`[SOCKET] User joined incident room: ${incidentId} | socket: ${socket.id} | userId: ${socket.userId}`);
    });

    socket.on('sendMessage', async ({ incidentId, message } = {}) => {
        if (!incidentId || !message) {
            console.warn(`[SOCKET] Invalid sendMessage payload from socket: ${socket.id}`);
            return;
        }
        try {
            const chat = new Chat({
                incident: incidentId,
                sender: socket.userId, // SECURITY: derive from JWT
                message
            });
            await chat.save();
            const populated = await chat.populate('sender', 'name email role');

            io.to(`incident_${incidentId}`).emit('newMessage', {
                _id: populated._id,
                incident: populated.incident,
                sender: populated.sender,
                message: populated.message,
                sentAt: populated.sentAt
            });
            console.log(`[SOCKET] Message sent in incident ${incidentId} by user ${socket.userId}`);
        } catch (err) {
            console.error(`[SOCKET] Error saving chat: ${err.message}`);
        }
    });

    // Live location update event
    socket.on('updateLocation', async ({ incidentId, location } = {}) => {
        if (!incidentId || !location) {
            console.warn(`[SOCKET] Invalid updateLocation payload | socket: ${socket.id}`);
            return;
        }

        const userId = socket.userId; // SECURITY
        console.log(`[SOCKET] Received location update from user ${userId} for incident ${incidentId}: ${JSON.stringify(location)}`);

        let name, role;
        try {
            const User = require('./models/User');
            const userDoc = await User.findById(userId).select('name role');
            if (userDoc) {
                name = userDoc.name;
                role = userDoc.role;
            }
        } catch (err) {
            console.error(`[SOCKET] Error fetching user for location broadcast: ${err.message}`);
        }

        io.to(`incident_${incidentId}`).emit('locationUpdate', { userId, name, role, location });

        setTimeout(async () => {
            try {
                const User = require('./models/User');
                await User.findByIdAndUpdate(userId, { currentLocation: location });
                console.log(`[SOCKET] Location saved to DB for user ${userId} (${name}) in incident ${incidentId}`);
            } catch (err) {
                console.error(`[SOCKET] Error saving location to DB: ${err.message}`);
            }
        }, 10000);
    });

    // Volunteer alert event
    socket.on('sendAlert', async ({ incidentId, alertType } = {}, ack) => {
        if (!incidentId) {
            if (typeof ack === 'function') ack({ status: 'error', error: 'incidentId required' });
            return;
        }

        const userId = socket.userId; // SECURITY

        try {
            const User = require('./models/User');
            const userDoc = await User.findById(userId).select('name role');

            let alertMessage;
            switch (alertType) {
                case 'comeToMe':
                    alertMessage = `${userDoc?.name || 'A volunteer'} requests everyone to come to their location.`;
                    break;
                case 'stayTogether':
                    alertMessage = `${userDoc?.name || 'A volunteer'} requests everyone to stay together.`;
                    break;
                default:
                    alertMessage = `${userDoc?.name || 'A volunteer'} sent an alert.`;
            }

            const alertPayload = {
                userId,
                name: userDoc?.name,
                role: userDoc?.role,
                alertType,
                message: alertMessage,
                timestamp: new Date().toISOString()
            };

            io.to(`incident_${incidentId}`).emit('incidentAlert', alertPayload);
            console.log(`[SOCKET] Alert "${alertType}" sent by ${userDoc?.name} (${userId}) in incident ${incidentId}`);
            if (typeof ack === 'function') ack({ status: 'ok' });
        } catch (err) {
            console.error(`[SOCKET] Error sending alert: ${err.message}`);
            if (typeof ack === 'function') ack({ status: 'error', error: err.message });
        }
    });

    socket.on('disconnect', () => {
        console.log(`[SOCKET] Client disconnected: ${socket.id} | userId: ${socket.userId}`);
    });
});

module.exports = { app, server, ready };