const nodemailer = require("nodemailer");

if (process.env.NODE_ENV === "production") {
    throw new Error("Do not run server/test.js in production.");
}

console.log("Starting email send script...");

const transporter = nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE || "gmail",
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
});

transporter.verify(function(error, success) {
    if (error) {
        console.error("Transporter verification failed:", error);
    } else {
        console.log("Server is ready to take messages");
    }
});

async function sendTestEmail() {
    console.log("Preparing to send test email...");
    try {
        const info = await transporter.sendMail({
            from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
            to: process.env.TEST_EMAIL_TO || "example@example.com",
            subject: "Test Email from Nodemailer",
            text: "Hello! This is a test email sent using Nodemailer.",
        });
        console.log("Email sent successfully!");
        console.log("Response:", info.response || info.messageId);
    } catch (error) {
        console.error("Error sending email:", error);
    }
}

sendTestEmail();
