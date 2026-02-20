require("dotenv").config();
const express = require("express");
const { executeAgent } = require("./agentEngine");

const app = express();
app.use(express.json());

// 💬 chat endpoint
app.post("/chat", async (req, res) => {
  const { userId, message } = req.body;

  if (!userId || !message) {
    return res.status(400).json({ error: "userId and message required" });
  }

  const result = await executeAgent(userId, message);
  res.json(result);
});

app.listen(3000, () => {
  console.log("Mini agent running on port 3000 🚀");
});
