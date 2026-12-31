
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

  function sendLongText(chatId, value) {
    const text = String(value || "");
    const chunks = text.match(/[\s\S]{1,3900}/g) || ["لا توجد نتائج."];
    return chunks.reduce(
      (promise, chunk) => promise.then(() => bot.sendMessage(chatId, chunk)),
      Promise.resolve()
    );
  }

  bot.onText(/^\/start(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) {
      return bot.sendMessage(msg.chat.id, "غير مصرح لك باستخدام لوحة الإدارة.");
    }

    bot.sendMessage(
      msg.chat.id,
      "👑 PROMPT HUB ADMIN\n\n" +
      "/list - عرض البرومبتات\n" +
      "/add - إضافة برومبت طويل\n" +
      "/delete ID - حذف برومبت\n" +
      "/edit ID - تعديل برومبت\n" +
      "/search كلمة - البحث\n" +
      "/stats - إحصائيات المكتبة\n" +
      "/done - حفظ العملية\n" +
      "/cancel - إلغاء العملية\n" +
      "/help - المساعدة"
    );
  });

  bot.onText(/^\/help(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    bot.sendMessage(
      msg.chat.id,
      "📚 أوامر PROMPT HUB:\n\n" +
      "/list - عرض جميع البرومبتات\n" +
      "/add - إضافة برومبت طويل\n" +
      "/delete ID - حذف برومبت\n" +
      "/edit ID - تعديل برومبت\n" +
      "/search كلمة - البحث عن برومبت\n" +
      "/stats - إحصائيات المكتبة\n" +
      "/done - حفظ العملية\n" +
      "/cancel - إلغاء العملية\n\n" +
      "للإضافة أو التعديل:\n" +
      "أرسل العنوان | التصنيف | الوصف\n" +
      "ثم أرسل المحتوى على رسالة أو عدة رسائل.\n" +
      "وفي النهاية أرسل /done."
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

    sendLongText(msg.chat.id, result);
  });

  // البحث
  bot.onText(/^\/search(?:@\w+)?(?:\s+([\s\S]+))?$/, (msg, match) => {
    if (!isAdmin(msg)) return;

    const query = (match[1] || "").trim();

    if (!query) {
      return bot.sendMessage(
        msg.chat.id,
        "استخدم الأمر هكذا:\n/search برمجة"
      );
    }

    const data = loadPrompts();
    const q = query.toLowerCase();

    const results = data.filter(p =>
      [p.title, p.category, p.desc, p.content]
        .some(value => String(value || "").toLowerCase().includes(q))
    );

    if (!results.length) {
      return bot.sendMessage(msg.chat.id, "لم أجد نتائج لهذا البحث.");
    }

    const output = results.map(p =>
      `🆔 ${p.id}\n📌 ${p.title}\n📂 ${p.category}\n📝 ${p.desc || ""}`
    ).join("\n\n");

    sendLongText(msg.chat.id, output);
  });

  // الإحصائيات
  bot.onText(/^\/stats(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    const data = loadPrompts();
    const categories = {};

    data.forEach(p => {
      const category = p.category || "بدون تصنيف";
      categories[category] = (categories[category] || 0) + 1;
    });

    const categoryText = Object.entries(categories)
      .map(([name, count]) => `• ${name}: ${count}`)
      .join("\n");

    bot.sendMessage(
      msg.chat.id,
      "📊 إحصائيات PROMPT HUB\n\n" +
      `📚 إجمالي البرومبتات: ${data.length}\n` +
      `📂 عدد التصنيفات: ${Object.keys(categories).length}\n\n` +
      "تفاصيل التصنيفات:\n" +
      (categoryText || "لا توجد تصنيفات بعد.")
    );
  });

  // بدء الإضافة
  bot.onText(/^\/add(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    sessions.set(String(msg.from.id), {
      stage: "metadata",
      mode: "add",
      chunks: []
    });

    bot.sendMessage(
      msg.chat.id,
      "➕ إضافة برومبت جديد\n\n" +
      "أرسل:\nالعنوان | التصنيف | الوصف"
    );
  });

  // بدء التعديل
  bot.onText(/^\/edit(?:@\w+)?\s+(\d+)$/, (msg, match) => {
    if (!isAdmin(msg)) return;

    const id = match[1];
    const prompt = loadPrompts().find(p => String(p.id) === id);

    if (!prompt) {
      return bot.sendMessage(msg.chat.id, "لم أجد هذا البرومبت.");
    }

    sessions.set(String(msg.from.id), {
      stage: "metadata",
      mode: "edit",
      id,
      chunks: []
    });

    bot.sendMessage(
      msg.chat.id,
      "✏️ تعديل البرومبت\n\n" +
      `البرومبت الحالي: ${prompt.title}\n\n` +
      "أرسل البيانات الجديدة بهذا الشكل:\n" +
      "العنوان | التصنيف | الوصف\n\n" +
      "بعدها أرسل المحتوى الجديد، ثم /done."
    );
  });

  // حذف مع التأكيد
  bot.onText(/^\/delete(?:@\w+)?\s+(\d+)$/, (msg, match) => {
    if (!isAdmin(msg)) return;

    const id = match[1];
    const prompt = loadPrompts().find(p => String(p.id) === id);

    if (!prompt) {
      return bot.sendMessage(msg.chat.id, "لم أجد برومبت بهذا الرقم.");
    }

    bot.sendMessage(
      msg.chat.id,
      `هل أنت متأكد من حذف:\n\n${prompt.title}`,
      {
        reply_markup: {
          inline_keyboard: [[
            { text: "🗑 نعم، احذف", callback_data: `delete_yes:${id}` },
            { text: "❌ إلغاء", callback_data: `delete_no:${id}` }
          ]]
        }
      }
    );
  });

  bot.on("callback_query", query => {
    if (!isAdminCallback(query)) {
      return bot.answerCallbackQuery(query.id, {
        text: "غير مصرح لك."
      });
    }

    const data = query.data || "";
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    if (data.startsWith("delete_no:")) {
      bot.answerCallbackQuery(query.id, { text: "تم إلغاء الحذف." });
      return bot.editMessageText("تم إلغاء عملية الحذف.", {
        chat_id: chatId,
        message_id: messageId
      });
    }

    if (data.startsWith("delete_yes:")) {
      const id = data.split(":")[1];
      const prompts = loadPrompts();
      const updated = prompts.filter(p => String(p.id) !== id);

      if (updated.length === prompts.length) {
        return bot.answerCallbackQuery(query.id, {
          text: "البرومبت غير موجود."
        });
      }

      savePrompts(updated);
      bot.answerCallbackQuery(query.id, { text: "تم الحذف بنجاح." });

      return bot.editMessageText("🗑 تم حذف البرومبت بنجاح.", {
        chat_id: chatId,
        message_id: messageId
      });
    }
  });

  // حفظ الإضافة أو التعديل
  bot.onText(/^\/done(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    const key = String(msg.from.id);
    const session = sessions.get(key);

    if (!session) {
      return bot.sendMessage(msg.chat.id, "لا توجد عملية حالية.");
    }

    if (session.stage !== "content") {
      return bot.sendMessage(msg.chat.id, "أرسل بيانات البرومبت أولاً.");
    }

    const content = session.chunks.join("\n").trim();

    if (!content) {
      return bot.sendMessage(msg.chat.id, "لم ترسل محتوى البرومبت.");
    }

    const prompts = loadPrompts();

    if (session.mode === "edit") {
      const index = prompts.findIndex(
        p => String(p.id) === String(session.id)
      );

      if (index === -1) {
        sessions.delete(key);
        return bot.sendMessage(msg.chat.id, "البرومبت غير موجود.");
      }

      prompts[index] = {
        ...prompts[index],
        title: session.title,
        category: session.category,
        desc: session.desc,
        content
      };

      savePrompts(prompts);
      sessions.delete(key);

      return bot.sendMessage(
        msg.chat.id,
        `✅ تم تعديل البرومبت بنجاح!\n📌 ${session.title}`
      );
    }

    const prompt = {
      id: Date.now(),
      title: session.title,
      category: session.category,
      desc: session.desc,
      content,
      icon: "✨"
    };

    prompts.push(prompt);
    savePrompts(prompts);
    sessions.delete(key);

    bot.sendMessage(
      msg.chat.id,
      `✅ تمت إضافة البرومبت!\n📌 ${prompt.title}\n🆔 ${prompt.id}`
    );
  });

  // إلغاء العملية
  bot.onText(/^\/cancel(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    sessions.delete(String(msg.from.id));
    bot.sendMessage(msg.chat.id, "تم إلغاء العملية.");
  });

  // استقبال بيانات البرومبت
  bot.on("message", msg => {
    if (!isAdmin(msg) || !msg.text) return;

    const text = msg.text.trim();
    if (text.startsWith("/")) return;

    const key = String(msg.from.id);
    const session = sessions.get(key);

    if (!session) return;

    if (session.stage === "metadata") {
      const parts = text.split("|");

      if (parts.length < 3) {
        return bot.sendMessage(
          msg.chat.id,
          "الصيغة غير صحيحة.\nالعنوان | التصنيف | الوصف"
        );
      }

      const title = parts[0].trim();
      const category = parts[1].trim();
      const desc = parts.slice(2).join("|").trim();

      if (!title || !category || !desc) {
        return bot.sendMessage(msg.chat.id, "كل البيانات مطلوبة.");
      }

      session.title = title;
      session.category = category;
      session.desc = desc;
      session.stage = "content";
      session.chunks = [];

      return bot.sendMessage(
        msg.chat.id,
        "✅ وصلت البيانات.\n\n" +
        "أرسل محتوى البرومبت الآن، ويمكنك تقسيمه لعدة رسائل.\n" +
        "بعد الانتهاء أرسل /done."
      );
    }

    if (session.stage === "content") {
      session.chunks.push(msg.text);

      bot.sendMessage(
        msg.chat.id,
        `تم استلام الجزء ${session.chunks.length} ✓\n` +
        "واصل الإرسال أو أرسل /done للحفظ."
      );
    }
  });
}

app.listen(PORT, () => {
  console.log("PROMPT HUB running on port " + PORT);
});
