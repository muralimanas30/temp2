const nodemailer = require("nodemailer");
const User = require("../models/User");
const { CustomError } = require("../errorHandler/errorHandler");
const path = require("path");

// Configure nodemailer transporter (use environment variables for credentials)
const EMAIL_SERVICE = process.env.EMAIL_SERVICE || "gmail";
const EMAIL_USER = process.env.EMAIL_USER;
const EMAIL_PASS = process.env.EMAIL_PASS;

if (!EMAIL_USER || !EMAIL_PASS) {
    console.warn("[EMAIL] EMAIL_USER/EMAIL_PASS missing. Email sending will fail until configured.");
}

const transporter = nodemailer.createTransport({
    service: EMAIL_SERVICE,
    auth: {
        user: EMAIL_USER,
        pass: EMAIL_PASS,
    },
});

/**
 * Haversine formula to calculate distance between two [lng, lat] points in meters.
 */
function getDistanceMeters([lng1, lat1], [lng2, lat2]) {
    const toRad = deg => deg * Math.PI / 180;
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat/2)**2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
        Math.sin(dLng/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

/**
 * Send disaster rescue email to all users (commented: within 50km of the incident location).
 * @param {Object} incident - Incident object with location, title, description, etc.
 * @param {Array} resourcesNeeded - Array of resource/help strings.
 * @param {String} websiteUrl - DRCP website link.
 */
async function sendIncidentNotificationEmail(incident, resourcesNeeded = [], websiteUrl = "https://drcp.example.com") {
    if (!incident || !incident.location || !incident.location.coordinates) {
        throw new CustomError("Incident location missing", 400);
    }
    const incidentCoords = incident.location.coordinates; // [lng, lat]
    // Find all users with currentLocation
    const users = await User.find({ currentLocation: { $exists: true } });
    // Send to all users (comment out radius filter)
    // const nearbyUsers = users.filter(u =>
    //     u.currentLocation &&
    //     Array.isArray(u.currentLocation.coordinates) &&
    //     getDistanceMeters(u.currentLocation.coordinates, incidentCoords) <= 50000
    // );
    // if (nearbyUsers.length === 0) return;

    // Prepare email details
    const subject = `[Disaster Alert] ${incident.title} - Immediate Help Needed`;
    const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${incidentCoords[1]},${incidentCoords[0]}`;
    // Use local qr.jpg as attachment and embed in email
    const qrImagePath = path.join(__dirname, "./qr.jpg");
    let qrImageCid = "qrimage@drcp";
    const resourceList = resourcesNeeded.length
        ? `<ul>${resourcesNeeded.map(r => `<li>${r}</li>`).join("")}</ul>`
        : "<p>No specific resources listed.</p>";

    const html = `
        <h2>Disaster Alert: ${incident.title}</h2>
        <p><strong>Description:</strong> ${incident.description}</p>
        <p><strong>Location:</strong> <a href="${googleMapsUrl}">Google Maps Navigation</a></p>
        <img src="cid:${qrImageCid}" alt="Donation/Help Needed" style="max-width:300px; margin:16px 0;" />
        <h3>Immediate Help Needed:</h3>
        ${resourceList}
        <p>Please coordinate with other volunteers and victims via the platform.</p>
        <p><a href="${websiteUrl}">Open Disaster Connect</a></p>
        <hr>
        <p>This is an automated alert. Please respond only if you can help.</p>
    `;

    // Send email to each user (no radius filter) - send asynchronously for performance
    const sendPromises = [];
    for (const user of users) {
        if (!user.email) continue;
        sendPromises.push(
            transporter.sendMail({
                from: process.env.EMAIL_FROM || EMAIL_USER,
                to: user.email,
                subject,
                html,
                attachments: [
                    {
                        filename: "qr.jpg",
                        path: qrImagePath,
                        cid: qrImageCid
                    }
                ]
            })
            .then(info => {
                console.log(`[EMAIL] Sent to ${user.email}: ${info.response || info.messageId}`);
            })
            .catch(err => {
                console.error(`[EMAIL] Failed to send to ${user.email}: ${err.message}`);
            })
        );
    }
    // Fire all emails in parallel, do not await in main flow
    Promise.allSettled(sendPromises);
}

/**
 * Send a welcome/thank you email after registration.
 * @param {Object} user - User object with name, email, role, etc.
 */
async function sendWelcomeEmail(user) {
    if (!user || !user.email) return;
    const subject = `Welcome to Disaster Connect, ${user.name}!`;
    const html = `
        <h2>Thank You for Registering!</h2>
        <p>Dear ${user.name},</p>
        <p>Welcome to <strong>Disaster Connect</strong>! You are now part of a community dedicated to helping each other during emergencies.</p>
        <ul>
            <li>Report incidents and request help as a victim.</li>
            <li>Accept and coordinate relief efforts as a volunteer.</li>
            <li>Track incidents, chat in real time, and manage resources.</li>
        </ul>
        <p>Visit <a href="https://drcp.example.com">Disaster Connect</a> to get started.</p>
        <hr>
        <p>Stay safe, stay connected!</p>
    `;
    try {
        await transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: user.email,
            subject,
            html,
        });
        console.log(`[EMAIL] Welcome sent to ${user.email}`);
    } catch (err) {
        console.error(`[EMAIL] Failed to send welcome to ${user.email}: ${err.message}`);
    }
}

/**
 * Send instructions to volunteer when they accept an incident.
 * @param {Object} volunteer - Volunteer user object.
 * @param {Object} incident - Incident object.
 */
async function sendVolunteerAssignmentEmail(volunteer, incident) {
    if (!volunteer || !volunteer.email || !incident) return;
    const subject = `You have been assigned to Incident: ${incident.title}`;
    const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${incident.location.coordinates[1]},${incident.location.coordinates[0]}`;
    const html = `
        <h2>Incident Assignment: ${incident.title}</h2>
        <p>Dear ${volunteer.name},</p>
        <p>You have accepted responsibility for the following incident:</p>
        <ul>
            <li><strong>Title:</strong> ${incident.title}</li>
            <li><strong>Description:</strong> ${incident.description}</li>
            <li><strong>Location:</strong> <a href="${googleMapsUrl}">Google Maps</a></li>
        </ul>
        <h3>Instructions:</h3>
        <ul>
            <li>Contact the victim(s) using the platform chat.</li>
            <li>Coordinate with other volunteers if assigned.</li>
            <li>Mark the incident as resolved when your task is complete.</li>
            <li>Use the map for navigation and live location updates.</li>
        </ul>
        <p>Thank you for volunteering!</p>
        <hr>
        <p>Disaster Connect Team</p>
    `;
    try {
        await transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: volunteer.email,
            subject,
            html,
        });
        console.log(`[EMAIL] Volunteer assignment sent to ${volunteer.email}`);
    } catch (err) {
        console.error(`[EMAIL] Failed to send volunteer assignment to ${volunteer.email}: ${err.message}`);
    }
}

/**
 * Notify victim when a volunteer accepts their incident.
 * @param {Object} victim - Victim user object.
 * @param {Object} volunteer - Volunteer user object.
 * @param {Object} incident - Incident object.
 */
async function sendVictimVolunteerAcceptedEmail(victim, volunteer, incident) {
    if (!victim || !victim.email || !volunteer || !incident) return;
    const subject = `A Volunteer Has Accepted Your Incident: ${incident.title}`;
    const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${incident.location.coordinates[1]},${incident.location.coordinates[0]}`;
    const html = `
        <h2>Help is on the Way!</h2>
        <p>Dear ${victim.name},</p>
        <p>Good news! <strong>${volunteer.name}</strong> has accepted your incident and will assist you soon.</p>
        <ul>
            <li><strong>Incident:</strong> ${incident.title}</li>
            <li><strong>Description:</strong> ${incident.description}</li>
            <li><strong>Location:</strong> <a href="${googleMapsUrl}">Google Maps</a></li>
        </ul>
        <h3>What to Expect:</h3>
        <ul>
            <li>The volunteer will contact you via the platform chat.</li>
            <li>Coordinate your location and needs using the chat and map.</li>
            <li>Stay safe and follow instructions from the volunteer.</li>
        </ul>
        <p>If you need urgent help, use the chat or alert features in the app.</p>
        <hr>
        <p>Disaster Connect Team</p>
    `;
    try {
        await transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: victim.email,
            subject,
            html,
        });
        console.log(`[EMAIL] Victim notified of volunteer assignment: ${victim.email}`);
    } catch (err) {
        console.error(`[EMAIL] Failed to notify victim ${victim.email}: ${err.message}`);
    }
}

module.exports = {
    sendIncidentNotificationEmail,
    sendWelcomeEmail,
    sendVolunteerAssignmentEmail,
    sendVictimVolunteerAcceptedEmail,
};
