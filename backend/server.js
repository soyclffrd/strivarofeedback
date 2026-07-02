const express = require("express");
const cors = require("cors");
const path = require("path");
const Database = require("better-sqlite3");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const app = express();
const PORT = process.env.PORT || 3000;

/* ---------- Database setup ---------- */
const db = new Database(path.join(__dirname, "feedback.db"));
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL DEFAULT 'idea',
    name TEXT DEFAULT '',
    message TEXT NOT NULL,
    time TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

/* ---------- Type labels ---------- */
const typeLabels = { idea: "Suggestion", bug: "Bug report", praise: "Praise", other: "Other" };

/* ---------- Middleware ---------- */
app.use(cors());
app.use(express.json());

/* ---------- Serve static files (parent dir = project root where index.html lives) ---------- */
app.use(express.static(path.join(__dirname, "..")));

/* ---------- API Routes ---------- */

// GET /api/feedback — retrieve all feedback (newest first)
app.get("/api/feedback", (req, res) => {
  try {
    const rows = db
      .prepare("SELECT id, type, name, message, time FROM feedback ORDER BY id DESC")
      .all();
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error("GET /api/feedback error:", err);
    res.status(500).json({ success: false, error: "Failed to retrieve feedback." });
  }
});

// POST /api/feedback — submit new feedback
app.post("/api/feedback", async (req, res) => {
  try {
    const { type, name, message, time } = req.body;

    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ success: false, error: "Message is required." });
    }
    if (message.length > 1200) {
      return res.status(400).json({ success: false, error: "Message must be under 1200 characters." });
    }

    const sanitizedType = ["idea", "bug", "praise", "other"].includes(type) ? type : "idea";
    const sanitizedName = typeof name === "string" ? name.trim() : "";
    const timestamp = time || new Date().toISOString();

    const stmt = db.prepare(
      "INSERT INTO feedback (type, name, message, time) VALUES (?, ?, ?, ?)"
    );
    const result = stmt.run(sanitizedType, sanitizedName, message.trim(), timestamp);

    const newFeedback = {
      id: result.lastInsertRowid,
      type: sanitizedType,
      name: sanitizedName,
      message: message.trim(),
      time: timestamp,
    };

    // Forward to Formspree → sends email to kimgella50@gmail.com (non-blocking)
    forwardToEmail(newFeedback);

    res.status(201).json({ success: true, data: newFeedback });
  } catch (err) {
    console.error("POST /api/feedback error:", err);
    res.status(500).json({ success: false, error: "Failed to save feedback." });
  }
});

// DELETE /api/feedback — clear all feedback
app.delete("/api/feedback", (req, res) => {
  try {
    db.prepare("DELETE FROM feedback").run();
    res.json({ success: true, message: "All feedback has been cleared." });
  } catch (err) {
    console.error("DELETE /api/feedback error:", err);
    res.status(500).json({ success: false, error: "Failed to clear feedback." });
  }
});

/* ---------- Forward feedback to email via Formspree ---------- */
async function forwardToEmail(feedback) {
  const endpoint = process.env.FORMSPREE_ENDPOINT;
  if (!endpoint || endpoint.includes("YOUR_FORM_ID")) {
    console.log("Formspree not configured — skipping email forward.");
    return;
  }

  const typeLabel = typeLabels[feedback.type] || "Other";
  const nameDisplay = feedback.name || "Anonymous";

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Accept": "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        _subject: `Strivaro Feedback — ${typeLabel} from ${nameDisplay}`,
        type: typeLabel,
        name: nameDisplay,
        message: feedback.message,
        time: feedback.time,
      }),
    });

    if (res.ok) {
      console.log(`Email forwarded for feedback #${feedback.id}`);
    } else {
      console.warn(`Formspree returned ${res.status} for feedback #${feedback.id}`);
    }
  } catch (err) {
    console.error("Failed to forward feedback to email:", err.message);
  }
}

/* ---------- Start server ---------- */
app.listen(PORT, () => {
  console.log(`Strivaro Feedback Server running at http://localhost:${PORT}`);
  console.log(`Serving frontend at http://localhost:${PORT}/index.html`);

  const endpoint = process.env.FORMSPREE_ENDPOINT;
  if (endpoint && !endpoint.includes("YOUR_FORM_ID")) {
    console.log("Email forwarding enabled — feedback will be sent to kimgella50@gmail.com via Formspree");
  } else {
    console.log("Email not configured. To enable:");
    console.log("  1. Sign up at https://formspree.io with kimgella50@gmail.com");
    console.log("  2. Create a new form and confirm your email");
    console.log("  3. Copy the endpoint and paste it into backend/.env");
  }
});