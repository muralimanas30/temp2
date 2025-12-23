require("dotenv").config();

const { server } = require("./app");

const PORT = process.env.PORT || 8000;

// IMPORTANT: listen on the http server that has socket.io attached.
server.listen(PORT, () => {
    console.log(`[SERVER] Listening on port ${PORT}`);
});