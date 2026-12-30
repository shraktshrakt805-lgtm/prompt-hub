
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const TelegramBot = require("node-telegram-bot-api");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const ADMIN_ID = String(process.env.ADMIN_ID || "");
const BOT_TOKEN = process.env.BOT_TOKEN;

const DATA_FILE = path.join(__dirname, "prompts.json");

function loadPrompts() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return [];
  }
}

function savePrompts(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

app.get("/", (req, res) => {
  res.send("PROMPT HUB API is running");
});

app.get("/api/library", (req, res) => {
  res.json(loadPrompts().map(p => ({
    id: p.id,
    title: p.title,
    category: p.category,
    icon: p.icon,
    desc: p.desc
  })));
});

app.get("/api/prompt/:id", (req, res) => {
  const prompt = loadPrompts().find(
    p => String(p.id) === String(req.params.id)
  );

  if (!prompt) return res.status(404).json({ error: "Not found" });
  res.json(prompt);
});

if (BOT_TOKEN && ADMIN_ID) {
  const bot = new TelegramBot(BOT_TOKEN, { polling: true });

  function isAdmin(msg) {
    return String(msg.from.id) === ADMIN_ID;
  }

  bot.onText(/\/start/, msg => {
    if (!isAdmin(msg)) {
      return bot.sendMessage(msg.chat.id, "غير مصرح لك باستخدام لوحة الإدارة.");
    }

    bot.sendMessage(msg.chat.id,
      "👑 PROMPT HUB ADMIN\n\n" +
      "/list - عرض البرومبتات\n" +
      "/add - إضافة برومبت\n" +
      "/help - المساعدة"
    );
  });

  bot.onText(/\/help/, msg => {
    if (!isAdmin(msg)) return;
    bot.sendMessage(msg.chat.id,
      "للإضافة أرسل:\n" +
      "/add\n" +
      "العنوان | التصنيف | الوصف | المحتوى"
    );
  });

  bot.onText(/\/list/, msg => {
    if (!isAdmin(msg)) return;

    const data = loadPrompts();
    if (!data.length) return bot.sendMessage(msg.chat.id, "المكتبة فارغة.");

    const result = data.map(p => `${p.id} - ${p.title}`).join("\n");
    bot.sendMessage(msg.chat.id, result.slice(0, 4000));
  });

  bot.onText(/\/add(?:\s+([\s\S]+))?/, (msg, match) => {
    if (!isAdmin(msg)) return;

    const input = (match[1] || "").trim();
    const parts = input.split("|").map(x => x.trim());

    if (parts.length < 4 || parts.some(x => !x)) {
      return bot.sendMessage(msg.chat.id,
        "أرسل البيانات بهذا الشكل:\n" +
        "/add\nالعنوان | التصنيف | الوصف | المحتوى"
      );
    }

    const data = loadPrompts();
    const prompt = {
      id: Date.now(),
      title: parts[0],
      category: parts[1],
      desc: parts[2],
      content: parts.slice(3).join(" | "),
      icon: "✨"
    };

    data.push(prompt);
    savePrompts(data);

    bot.sendMessage(msg.chat.id, "تمت إضافة البرومبت بنجاح ✓");
  });
}

app.listen(PORT, () => {
  console.log("PROMPT HUB running on port " + PORT);
});
