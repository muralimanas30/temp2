# DRCP Socket Usage Summary

Socket.io is used in the following places in your frontend codebase:

1. **useSocket.js (custom hook)**
   - Centralizes socket connection logic.
   - Connects with `auth: { token }` (JWT).

2. **IncidentChat.jsx**
   - For real-time group chat per incident.
   - Emits: `joinIncident`, `sendMessage`
   - Listens: `newMessage`
   - Note: **sender identity is derived server-side from JWT**, not from a client-sent user object.

3. **IncidentMap.jsx**
   - For live location sharing and updates.
   - Emits: `joinIncident`, `updateLocation`
   - Listens: `locationUpdate`
   - Note: **userId is derived server-side from JWT**.

4. **AlertTasks.jsx**
   - For volunteers to send incident alerts.
   - Emits: `sendAlert`
   - Listens: `incidentAlert`
   - Note: **userId is derived server-side from JWT**.

**Summary:**  
- Sockets are used in: `useSocket.js`, `IncidentChat.jsx`, `IncidentMap.jsx`, and `AlertTasks.jsx`.
- All socket events are joined to the incident room using `joinIncident`.
- All realtime actions are authenticated via JWT in the socket handshake.
