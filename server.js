
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const TelegramBot = require("node-telegram-bot-api");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 3000;
const ADMIN_ID = String(process.env.ADMIN_ID || "");
const BOT_TOKEN = process.env.BOT_TOKEN;

const DATA_FILE = path.join(__dirname, "prompts.json");

function loadPrompts() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return Array.isArray(data) ? data : [];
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

  if (!prompt) {
    return res.status(404).json({ error: "Not found" });
  }

  res.json(prompt);
});

if (BOT_TOKEN && ADMIN_ID) {
  const bot = new TelegramBot(BOT_TOKEN, { polling: true });

  const sessions = new Map();

  function isAdmin(msg) {
    return msg.from && String(msg.from.id) === ADMIN_ID;
  }

  function isAdminCallback(query) {
    return query.from && String(query.from.id) === ADMIN_ID;
  }

  bot.onText(/^\/start(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) {
      return bot.sendMessage(
        msg.chat.id,
        "غير مصرح لك باستخدام لوحة الإدارة."
      );
    }

    bot.sendMessage(
      msg.chat.id,
      "👑 PROMPT HUB ADMIN\n\n" +
      "/list - عرض البرومبتات\n" +
      "/add - إضافة برومبت طويل\n" +
      "/delete ID - حذف برومبت\n" +
      "/done - إنهاء الإضافة\n" +
      "/cancel - إلغاء العملية\n" +
      "/help - المساعدة"
    );
  });

  bot.onText(/^\/help(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    bot.sendMessage(
      msg.chat.id,
      "📚 طريقة إضافة برومبت:\n\n" +
      "1- أرسل /add\n" +
      "2- أرسل العنوان والتصنيف والوصف بهذا الشكل:\n" +
      "العنوان | التصنيف | الوصف\n\n" +
      "3- أرسل محتوى البرومبت، ويمكن تقسيمه إلى عدة رسائل.\n" +
      "4- بعد الانتهاء أرسل /done للحفظ.\n\n" +
      "للحذف:\n" +
      "/delete رقم البرومبت\n\n" +
      "للإلغاء:\n" +
      "/cancel"
    );
  });

  bot.onText(/^\/list(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    const data = loadPrompts();

    if (!data.length) {
      return bot.sendMessage(msg.chat.id, "المكتبة فارغة.");
    }

    const result = data.map(p =>
      `🆔 ${p.id}\n📌 ${p.title}\n📂 ${p.category}`
    ).join("\n\n");

    bot.sendMessage(
      msg.chat.id,
      result.slice(0, 4000)
    );
  });

  // بدء إضافة برومبت
  bot.onText(/^\/add(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    sessions.set(String(msg.from.id), {
      stage: "metadata",
      chunks: []
    });

    bot.sendMessage(
      msg.chat.id,
      "➕ إضافة برومبت جديد\n\n" +
      "أرسل الآن في رسالة واحدة:\n" +
      "العنوان | التصنيف | الوصف\n\n" +
      "مثال:\n" +
      "خبير برمجة | programming | مساعد برمجي محترف"
    );
  });

  // حذف برومبت مع طلب التأكيد
  bot.onText(/^\/delete(?:@\w+)?\s+(\d+)$/, (msg, match) => {
    if (!isAdmin(msg)) return;

    const id = match[1];
    const data = loadPrompts();
    const prompt = data.find(p => String(p.id) === id);

    if (!prompt) {
      return bot.sendMessage(
        msg.chat.id,
        "لم أجد برومبت بهذا الرقم."
      );
    }

    bot.sendMessage(
      msg.chat.id,
      `هل أنت متأكد من حذف:\n\n${prompt.title}\n\nلن يتم الحذف إلا بعد التأكيد.`,
      {
        reply_markup: {
          inline_keyboard: [[
            {
              text: "🗑 نعم، احذف",
              callback_data: `delete_yes:${id}`
            },
            {
              text: "❌ إلغاء",
              callback_data: `delete_no:${id}`
            }
          ]]
        }
      }
    );
  });

  // التعامل مع أزرار تأكيد الحذف
  bot.on("callback_query", query => {
    if (!isAdminCallback(query)) {
      return bot.answerCallbackQuery(query.id, {
        text: "غير مصرح لك."
      });
    }

    const data = query.data || "";
    const chatId = query.message.chat.id;

    if (data.startsWith("delete_no:")) {
      bot.answerCallbackQuery(query.id, {
        text: "تم إلغاء الحذف."
      });

      return bot.editMessageText(
        "تم إلغاء عملية الحذف.",
        {
          chat_id: chatId,
          message_id: query.message.message_id
        }
      );
    }

    if (data.startsWith("delete_yes:")) {
      const id = data.split(":")[1];
      const prompts = loadPrompts();
      const updated = prompts.filter(
        p => String(p.id) !== id
      );

      if (updated.length === prompts.length) {
        return bot.answerCallbackQuery(query.id, {
          text: "البرومبت غير موجود."
        });
      }

      savePrompts(updated);

      bot.answerCallbackQuery(query.id, {
        text: "تم الحذف بنجاح."
      });

      bot.editMessageText(
        "🗑 تم حذف البرومبت بنجاح.",
        {
          chat_id: chatId,
          message_id: query.message.message_id
        }
      );
    }
  });

  // إنهاء الإضافة وحفظ البرومبت
  bot.onText(/^\/done(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    const key = String(msg.from.id);
    const session = sessions.get(key);

    if (!session) {
      return bot.sendMessage(msg.chat.id, "لا توجد عملية إضافة حالية.");
    }

    if (session.stage !== "content") {
      return bot.sendMessage(
        msg.chat.id,
        "أرسل بيانات العنوان والتصنيف والوصف أولاً."
      );
    }

    const content = session.chunks.join("\n").trim();

    if (!content) {
      return bot.sendMessage(
        msg.chat.id,
        "لم ترسل محتوى البرومبت بعد."
      );
    }

    const prompts = loadPrompts();

    const prompt = {
      id: Date.now(),
      title: session.title,
      category: session.category,
      desc: session.desc,
      content: content,
      icon: "✨"
    };

    prompts.push(prompt);
    savePrompts(prompts);
    sessions.delete(key);

    bot.sendMessage(
      msg.chat.id,
      "✅ تمت إضافة البرومبت بنجاح!\n\n" +
      `📌 ${prompt.title}\n` +
      `🆔 ${prompt.id}\n` +
      `📂 ${prompt.category}`
    );
  });

  // إلغاء الإضافة
  bot.onText(/^\/cancel(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    sessions.delete(String(msg.from.id));

    bot.sendMessage(
      msg.chat.id,
      "تم إلغاء العملية."
    );
  });

  // استقبال بيانات البرومبت ومحتواه
  bot.on("message", msg => {
    if (!isAdmin(msg) || !msg.text) return;

    const text = msg.text.trim();

    // تجاهل الأوامر لأنها تعالج في handlers أعلاه
    if (text.startsWith("/")) return;

    const key = String(msg.from.id);
    const session = sessions.get(key);

    if (!session) return;

    if (session.stage === "metadata") {
      const parts = text.split("|");

      if (parts.length < 3) {
        return bot.sendMessage(
          msg.chat.id,
          "صيغة غير صحيحة.\nأرسل:\nالعنوان | التصنيف | الوصف"
        );
      }

      const title = parts[0].trim();
      const category = parts[1].trim();
      const desc = parts.slice(2).join("|").trim();

      if (!title || !category || !desc) {
        return bot.sendMessage(
          msg.chat.id,
          "يجب كتابة العنوان والتصنيف والوصف."
        );
      }

      session.title = title;
      session.category = category;
      session.desc = desc;
      session.stage = "content";
      session.chunks = [];

      return bot.sendMessage(
        msg.chat.id,
        "✅ تم استلام البيانات.\n\n" +
        "أرسل الآن محتوى البرومبت.\n" +
        "يمكنك إرساله على عدة رسائل متتالية.\n\n" +
        "عندما تنتهي أرسل /done للحفظ."
      );
    }

    if (session.stage === "content") {
      session.chunks.push(msg.text);

      bot.sendMessage(
        msg.chat.id,
        "تم استلام جزء من البرومبت ✓\n" +
        `عدد الأجزاء: ${session.chunks.length}\n\n` +
        "واصل الإرسال أو أرسل /done للحفظ."
      );
    }
  });
}

app.listen(PORT, () => {
  console.log("PROMPT HUB running on port " + PORT);
});
