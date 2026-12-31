
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const TelegramBot = require("node-telegram-bot-api");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

const PORT = process.env.PORT || 3000;
const ADMIN_ID = String(process.env.ADMIN_ID || "");
const BOT_TOKEN = process.env.BOT_TOKEN;

const DATA_FILE = path.join(__dirname, "prompts.json");
const UPLOADS_FILE = path.join(__dirname, "uploads.json");
const ANNOUNCEMENT_FILE = path.join(__dirname, "announcement.json");

function readJson(file, fallback = []) {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return data;
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
}

function loadPrompts() {
  return readJson(DATA_FILE, []);
}

function savePrompts(data) {
  writeJson(DATA_FILE, data);
}

function loadUploads() {
  return readJson(UPLOADS_FILE, []);
}

function saveUploads(data) {
  writeJson(UPLOADS_FILE, data);
}

function loadAnnouncement() {
  return readJson(ANNOUNCEMENT_FILE, {
    text: "",
    updated_at: null
  });
}

function saveAnnouncement(data) {
  writeJson(ANNOUNCEMENT_FILE, data);
}

// API
app.get("/", (req, res) => {
  res.send("PROMPT HUB API is running");
});

app.get("/api/library", (req, res) => {
  res.json(
    loadPrompts().map(p => ({
      id: p.id,
      title: p.title,
      category: p.category,
      icon: p.icon,
      desc: p.desc
    }))
  );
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

app.get("/api/announcement", (req, res) => {
  const announcement = loadAnnouncement();

  res.json({
    text: announcement.text || "",
    updated_at: announcement.updated_at || null
  });
});

// Telegram Bot
if (BOT_TOKEN && ADMIN_ID) {
  const bot = new TelegramBot(BOT_TOKEN, {
    polling: true
  });

  const sessions = new Map();

  function keyOf(msg) {
    return `${msg.chat.id}:${msg.from.id}`;
  }

  function isAdmin(msg) {
    return msg.from &&
      String(msg.from.id) === ADMIN_ID;
  }

  function send(chatId, text, options = {}) {
    return bot.sendMessage(chatId, text, options)
      .catch(err => console.error("Telegram:", err.message));
  }

  // قائمة الأوامر مع وصف عربي
  bot.setMyCommands([
    { command: "start", description: "بدء التشغيل والترحيب" },
    { command: "help", description: "شرح جميع الأوامر" },
    { command: "list", description: "عرض البرومبتات" },
    { command: "add", description: "إضافة برومبت جديد" },
    { command: "edit", description: "تعديل برومبت" },
    { command: "delete", description: "حذف برومبت" },
    { command: "search", description: "البحث عن برومبت" },
    { command: "stats", description: "إحصائيات المكتبة" },
    { command: "file", description: "رفع ملف جديد" },
    { command: "files", description: "عرض الملفات المرفوعة" },
    { command: "getfile", description: "استرجاع ملف محفوظ" },
    { command: "message", description: "نشر رسالة أعلى التطبيق" },
    { command: "deletemessage", description: "حذف الرسالة المنشورة" },
    { command: "cancel", description: "إلغاء العملية" }
  ]).catch(err => console.error("Commands:", err.message));

  function helpText() {
    return (
      "👑 PROMPT HUB — لوحة الإدارة\n\n" +
      "/start — 👋 بدء التشغيل والترحيب\n" +
      "/help — 📖 شرح الأوامر\n" +
      "/list — 📚 عرض البرومبتات\n" +
      "/add — ➕ إضافة برومبت جديد\n" +
      "/edit ID — ✏️ تعديل برومبت\n" +
      "/delete ID — 🗑️ حذف برومبت\n" +
      "/search كلمة — 🔍 البحث\n" +
      "/stats — 📊 الإحصائيات\n" +
      "/file — 📎 رفع ملف بأي صيغة\n" +
      "/files — 📁 عرض الملفات المرفوعة\n" +
      "/getfile ID — 📥 استرجاع ملف\n" +
      "/message — 📢 نشر رسالة أعلى التطبيق\n" +
      "/deletemessage — ❌ حذف الرسالة\n" +
      "/cancel — 🚫 إلغاء العملية\n\n" +
      "لإضافة برومبت استخدم /add.\n" +
      "لرفع ملف استخدم /file.\n" +
      "لنشر رسالة استخدم /message."
    );
  }

  // START
  bot.onText(/^\/start(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) {
      return send(msg.chat.id, "غير مصرح لك باستخدام لوحة الإدارة.");
    }

    send(
      msg.chat.id,
      "👑 أهلاً بي عبد الهادي، شرفتنا ونورتا ❤️\n\n" +
      "✨ مرحب بيك في لوحة إدارة PROMPT HUB.\n" +
      "📚 مكتبة البرومبتات الذكية\n\n" +
      "استخدم /help لعرض الأوامر."
    );
  });

  // HELP
  bot.onText(/^\/help(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;
    send(msg.chat.id, helpText());
  });

  // LIST
  bot.onText(/^\/list(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    const data = loadPrompts();

    if (!data.length) {
      return send(msg.chat.id, "المكتبة فارغة.");
    }

    const lines = data.map(p =>
      `${p.id}. ${p.title}`
    );

    send(msg.chat.id, "📚 قائمة البرومبتات:\n\n" + lines.join("\n"));
  });

  // SEARCH
  bot.onText(/^\/search(?:@\w+)?(?:\s+(.+))?$/, (msg, match) => {
    if (!isAdmin(msg)) return;

    const q = String(match[1] || "").trim().toLowerCase();

    if (!q) {
      return send(msg.chat.id, "استخدم:\n/search كلمة البحث");
    }

    const found = loadPrompts().filter(p =>
      [p.title, p.category, p.desc, p.content]
        .some(v => String(v || "").toLowerCase().includes(q))
    );

    if (!found.length) {
      return send(msg.chat.id, "لم أجد نتائج مطابقة.");
    }

    send(
      msg.chat.id,
      "🔍 نتائج البحث:\n\n" +
      found.map(p => `${p.id}. ${p.title}`).join("\n")
    );
  });

  // STATS
  bot.onText(/^\/stats(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    const data = loadPrompts();
    const categories = {};

    data.forEach(p => {
      const category = p.category || "عام";
      categories[category] = (categories[category] || 0) + 1;
    });

    send(
      msg.chat.id,
      `📊 إحصائيات PROMPT HUB\n\n` +
      `إجمالي البرومبتات: ${data.length}\n` +
      `عدد التصنيفات: ${Object.keys(categories).length}\n\n` +
      Object.entries(categories)
        .map(([name, count]) => `• ${name}: ${count}`)
        .join("\n")
    );
  });

  // ADD
  bot.onText(/^\/add(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    sessions.set(keyOf(msg), {
      mode: "add",
      stage: "metadata"
    });

    send(
      msg.chat.id,
      "➕ إضافة برومبت جديد\n\n" +
      "أرسل البيانات بهذا الشكل:\n\n" +
      "الاسم: اسم البرومبت\n" +
      "التصنيف: general\n" +
      "الوصف: وصف مختصر"
    );
  });

  // EDIT
  bot.onText(/^\/edit(?:@\w+)?(?:\s+(\d+))?$/, (msg, match) => {
    if (!isAdmin(msg)) return;

    const id = match[1];

    if (!id) {
      return send(msg.chat.id, "استخدم: /edit رقم_البرومبت");
    }

    const prompt = loadPrompts().find(
      p => String(p.id) === String(id)
    );

    if (!prompt) {
      return send(msg.chat.id, "البرومبت غير موجود.");
    }

    sessions.set(keyOf(msg), {
      mode: "edit",
      stage: "metadata",
      id: id
    });

    send(
      msg.chat.id,
      `✏️ تعديل البرومبت: ${prompt.title}\n\n` +
      "أرسل البيانات الجديدة:\n\n" +
      "الاسم: الاسم الجديد\n" +
      "التصنيف: general\n" +
      "الوصف: وصف مختصر"
    );
  });

  // DELETE
  bot.onText(/^\/delete(?:@\w+)?(?:\s+(\d+))?$/, (msg, match) => {
    if (!isAdmin(msg)) return;

    const id = match[1];

    if (!id) {
      return send(msg.chat.id, "استخدم: /delete رقم_البرومبت");
    }

    const prompt = loadPrompts().find(
      p => String(p.id) === String(id)
    );

    if (!prompt) {
      return send(msg.chat.id, "البرومبت غير موجود.");
    }

    send(
      msg.chat.id,
      `هل تريد حذف:\n${prompt.title}`,
      {
        reply_markup: {
          inline_keyboard: [[
            {
              text: "🗑️ تأكيد الحذف",
              callback_data: `del_yes:${id}`
            },
            {
              text: "إلغاء",
              callback_data: `del_no:${id}`
            }
          ]]
        }
      }
    );
  });

  // FILE
  bot.onText(/^\/file(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    sessions.set(keyOf(msg), {
      mode: "file",
      stage: "attachment"
    });

    send(
      msg.chat.id,
      "📎 أرسل الملف الآن يا عبد الهادي.\n\n" +
      "يمكنك إرسال مستند أو صورة أو فيديو أو صوت أو ملصق."
    );
  });

  // FILES
  bot.onText(/^\/files(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    const files = loadUploads();

    if (!files.length) {
      return send(msg.chat.id, "لا توجد ملفات مرفوعة.");
    }

    send(
      msg.chat.id,
      "📁 الملفات المرفوعة:\n\n" +
      files.slice(-30).reverse()
        .map(f => `${f.id}. ${f.name} (${f.type})`)
        .join("\n")
    );
  });

  // GET FILE
  bot.onText(/^\/getfile(?:@\w+)?\s+(\d+)$/, async (msg, match) => {
    if (!isAdmin(msg)) return;

    const file = loadUploads().find(
      f => String(f.id) === String(match[1])
    );

    if (!file) {
      return send(msg.chat.id, "الملف غير موجود.");
    }

    try {
      if (file.type === "photo") {
        return await bot.sendPhoto(msg.chat.id, file.file_id);
      }

      if (file.type === "video") {
        return await bot.sendVideo(msg.chat.id, file.file_id);
      }

      if (file.type === "audio") {
        return await bot.sendAudio(msg.chat.id, file.file_id);
      }

      if (file.type === "voice") {
        return await bot.sendVoice(msg.chat.id, file.file_id);
      }

      if (file.type === "animation") {
        return await bot.sendAnimation(msg.chat.id, file.file_id);
      }

      if (file.type === "sticker") {
        return await bot.sendSticker(msg.chat.id, file.file_id);
      }

      return await bot.sendDocument(msg.chat.id, file.file_id);
    } catch (err) {
      send(msg.chat.id, "تعذر استرجاع الملف حالياً.");
    }
  });

  // ANNOUNCEMENT
  bot.onText(/^\/message(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    sessions.set(keyOf(msg), {
      mode: "message",
      stage: "announcement"
    });

    send(
      msg.chat.id,
      "📢 اكتب الرسالة التي تريد نشرها أعلى التطبيق.\n\n" +
      "ستظهر لكل الأشخاص الذين يدخلون التطبيق."
    );
  });

  // DELETE ANNOUNCEMENT
  bot.onText(/^\/deletemessage(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    saveAnnouncement({
      text: "",
      updated_at: new Date().toISOString()
    });

    send(msg.chat.id, "🗑️ تم حذف الرسالة من أعلى التطبيق.");
  });

  // CANCEL
  bot.onText(/^\/cancel(?:@\w+)?$/, msg => {
    if (!isAdmin(msg)) return;

    sessions.delete(keyOf(msg));
    send(msg.chat.id, "تم إلغاء العملية.");
  });

  // METADATA PARSER
  function parseMetadata(text) {
    const lines = String(text).split(/\r?\n/);

    function get(label) {
      const line = lines.find(x =>
        x.trim().toLowerCase().startsWith(label.toLowerCase())
      );

      return line
        ? line.substring(line.indexOf(":") + 1).trim()
        : "";
    }

    const title = get("الاسم:") || get("name:");
    const category = get("التصنيف:") || get("category:") || "general";
    const desc = get("الوصف:") || get("description:") || "برومبت جديد";

    if (!title) return null;

    return { title, category, desc };
  }

  // SAVE PROMPT
  function savePrompt(msg, content) {
    const key = keyOf(msg);
    const session = sessions.get(key);

    if (!session || session.stage !== "content") return;

    content = String(content || "").trim();

    if (!content) {
      return send(msg.chat.id, "محتوى البرومبت فارغ.");
    }

    const data = loadPrompts();

    if (session.mode === "edit") {
      const index = data.findIndex(
        p => String(p.id) === String(session.id)
      );

      if (index < 0) {
        sessions.delete(key);
        return send(msg.chat.id, "البرومبت غير موجود.");
      }

      data[index] = {
        ...data[index],
        title: session.title,
        category: session.category,
        desc: session.desc,
        content
      };

      savePrompts(data);
      sessions.delete(key);

      return send(msg.chat.id, "✅ تم تعديل البرومبت بنجاح.");
    }

    const prompt = {
      id: Date.now(),
      title: session.title,
      category: session.category,
      desc: session.desc,
      content,
      icon: "✨"
    };

    data.push(prompt);
    savePrompts(data);
    sessions.delete(key);

    send(
      msg.chat.id,
      `✅ تمت إضافة البرومبت بنجاح.\n\n${prompt.title}\nرقم البرومبت: ${prompt.id}`
    );
  }

  // ATTACHMENT DETECTOR
  function getAttachment(msg) {
    if (msg.document) {
      return {
        file: msg.document,
        type: "document",
        name: msg.document.file_name || "document"
      };
    }

    if (msg.photo && msg.photo.length) {
      return {
        file: msg.photo[msg.photo.length - 1],
        type: "photo",
        name: "photo.jpg"
      };
    }

    if (msg.video) {
      return {
        file: msg.video,
        type: "video",
        name: msg.video.file_name || "video"
      };
    }

    if (msg.audio) {
      return {
        file: msg.audio,
        type: "audio",
        name: msg.audio.file_name || "audio"
      };
    }

    if (msg.voice) {
      return {
        file: msg.voice,
        type: "voice",
        name: "voice.ogg"
      };
    }

    if (msg.animation) {
      return {
        file: msg.animation,
        type: "animation",
        name: "animation.gif"
      };
    }

    if (msg.sticker) {
      return {
        file: msg.sticker,
        type: "sticker",
        name: "sticker.webp"
      };
    }

    if (msg.video_note) {
      return {
        file: msg.video_note,
        type: "video_note",
        name: "video_note.mp4"
      };
    }

    return null;
  }

  // RECEIVE MESSAGES AND FILES
  bot.on("message", async msg => {
    if (!isAdmin(msg)) return;

    const key = keyOf(msg);
    const session = sessions.get(key);

    if (!session || (msg.text && msg.text.startsWith("/"))) {
      return;
    }

    // Publish announcement
    if (session.mode === "message") {
      const text = String(msg.text || "").trim();

      if (!text) {
        return send(msg.chat.id, "أرسل الرسالة كنص.");
      }

      saveAnnouncement({
        text,
        updated_at: new Date().toISOString()
      });

      sessions.delete(key);

      return send(
        msg.chat.id,
        "✅ تم نشر الرسالة أعلى التطبيق لجميع الزوار."
      );
    }

    // Upload any supported Telegram attachment
    if (session.mode === "file") {
      const attachment = getAttachment(msg);

      if (!attachment) {
        return send(msg.chat.id, "أرسل ملفاً أو صورة أو فيديو أو صوتاً.");
      }

      const files = loadUploads();

      const record = {
        id: Date.now(),
        name: attachment.name,
        type: attachment.type,
        file_id: attachment.file.file_id,
        mime_type: attachment.file.mime_type || "",
        uploaded_at: new Date().toISOString()
      };

      files.push(record);
      saveUploads(files);
      sessions.delete(key);

      return send(
        msg.chat.id,
        `✅ تم استلام الملف.\n\n${record.name}\nرقم الملف: ${record.id}`
      );
    }

    // Receive prompt metadata
    if (session.stage === "metadata") {
      if (!msg.text) {
        return send(msg.chat.id, "أرسل بيانات البرومبت كنص.");
      }

      const meta = parseMetadata(msg.text);

      if (!meta) {
        return send(
          msg.chat.id,
          "اكتب الاسم بهذا الشكل:\nالاسم: اسم البرومبت"
        );
      }

      Object.assign(session, meta);
      session.stage = "content";

      return send(
        msg.chat.id,
        "تمام. أرسل محتوى البرومبت الآن في رسالة واحدة."
      );
    }

    // Receive prompt content
    if (session.stage === "content") {
      if (msg.text) {
        return savePrompt(msg, msg.text);
      }

      if (msg.document) {
        return send(
          msg.chat.id,
          "لإضافة محتوى البرومبت أرسل النص مباشرة. ولرفع الملفات استخدم /file."
        );
      }
    }
  });

  // DELETE CONFIRMATION
  bot.on("callback_query", async query => {
    if (!query.from || String(query.from.id) !== ADMIN_ID) {
      return bot.answerCallbackQuery(query.id, {
        text: "غير مصرح لك"
      });
    }

    const [action, id] = String(query.data || "").split(":");

    if (action === "del_no") {
      await bot.answerCallbackQuery(query.id);
      return bot.editMessageText(
        "تم إلغاء الحذف.",
        {
          chat_id: query.message.chat.id,
          message_id: query.message.message_id
        }
      );
    }

    if (action === "del_yes") {
      const data = loadPrompts();
      const updated = data.filter(
        p => String(p.id) !== String(id)
      );

      if (updated.length === data.length) {
        return bot.answerCallbackQuery(query.id, {
          text: "البرومبت غير موجود"
        });
      }

      savePrompts(updated);

      await bot.answerCallbackQuery(query.id, {
        text: "تم الحذف"
      });

      return bot.editMessageText(
        "🗑️ تم حذف البرومبت بنجاح.",
        {
          chat_id: query.message.chat.id,
          message_id: query.message.message_id
        }
      );
    }
  });

  bot.on("polling_error", err => {
    console.error("Telegram polling error:", err.message);
  });

  console.log("PROMPT HUB Telegram admin enabled");

} else {
  console.warn("ضع BOT_TOKEN و ADMIN_ID في إعدادات Render.");
}

app.listen(PORT, () => {
  console.log("PROMPT HUB running on port " + PORT);
});
