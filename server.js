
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
const BOT_TOKEN = process.env.BOT_TOKEN || "";
const ADMIN_ID = String(process.env.ADMIN_ID || "");

const DATA = {
  prompts: path.join(__dirname, "prompts.json"),
  uploads: path.join(__dirname, "uploads.json"),
  announcement: path.join(__dirname, "announcement.json")
};

const SECTIONS = {
  general: "البرومبتات",
  image: "تعديل الصور",
  video: "إنشاء الفيديوهات",
  useful: "مفيد جداً"
};

function readJSON(file, fallback) {
  try {
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify(fallback, null, 2));
      return fallback;
    }
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    console.error("Read error:", file, e.message);
    return fallback;
  }
}

function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

let prompts = readJSON(DATA.prompts, []);
let uploads = readJSON(DATA.uploads, []);
let announcement = readJSON(DATA.announcement, { message: "" });

if (!Array.isArray(prompts)) prompts = [];
if (!Array.isArray(uploads)) uploads = [];

function savePrompts() {
  writeJSON(DATA.prompts, prompts);
}

function saveUploads() {
  writeJSON(DATA.uploads, uploads);
}

function saveAnnouncement() {
  writeJSON(DATA.announcement, announcement);
}

function nextId(items) {
  return items.reduce((max, item) =>
    Math.max(max, Number(item.id) || 0), 0) + 1;
}

function inferSection(p) {
  const s = String(p.section || p.category || "").toLowerCase();

  if (["image", "images", "photo", "تعديل الصور"].includes(s))
    return "image";

  if (["video", "videos", "إنشاء الفيديوهات"].includes(s))
    return "video";

  if (["useful", "مفيد جداً"].includes(s))
    return "useful";

  return "general";
}

function isTextFile(name) {
  return /\.(txt|md|json|html?|js|css|csv|xml|log|yaml|yml|ini|sql|py)$/i.test(name || "");
}

function sectionPrompts(section) {
  return prompts
    .filter(p => inferSection(p) === section)
    .map(p => ({ ...p, section: inferSection(p) }));
}

// ================= API =================

app.get("/", (req, res) => {
  res.send("PROMPT HUB SERVER IS RUNNING");
});

app.get("/api/library", (req, res) => {
  res.json(
    prompts.map(p => ({
      id: p.id,
      title: p.title,
      category: p.category || "",
      section: inferSection(p),
      icon: p.icon || "✍️",
      desc: p.desc || ""
    }))
  );
});

app.get("/api/prompt/:id", (req, res) => {
  const p = prompts.find(x => String(x.id) === String(req.params.id));

  if (!p) {
    return res.status(404).json({ error: "Prompt not found" });
  }

  res.json({ ...p, section: inferSection(p) });
});

app.get("/api/files", (req, res) => {
  res.json(
    uploads
      .filter(f => isTextFile(f.name))
      .map(f => ({
        id: f.id,
        name: f.name,
        size: f.file_size || 0,
        mime_type: f.mime_type || ""
      }))
  );
});

app.get("/api/file/:id/content", async (req, res) => {
  try {
    const file = uploads.find(
      f => String(f.id) === String(req.params.id)
    );

    if (!file) {
      return res.status(404).json({ error: "File not found" });
    }

    if (!isTextFile(file.name)) {
      return res.status(400).json({ error: "Not a text file" });
    }

    if (!BOT_TOKEN) {
      return res.status(500).json({ error: "Bot not configured" });
    }

    const telegramUrl =
      `https://api.telegram.org/file/bot${BOT_TOKEN}/`;

    const bot = new TelegramBot(BOT_TOKEN);
    const filePath = await bot.getFileLink(file.file_id);

    const response = await fetch(filePath);

    if (!response.ok) {
      throw new Error("Telegram file download failed");
    }

    const buffer = Buffer.from(await response.arrayBuffer());

    if (buffer.length > 1024 * 1024) {
      return res.status(413).json({ error: "File too large" });
    }

    res.json({
      id: file.id,
      name: file.name,
      content: buffer.toString("utf8")
    });

  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Could not read file" });
  }
});

app.get("/api/announcement", (req, res) => {
  res.json(announcement);
});

// ================= TELEGRAM BOT =================

let bot = null;
const sessions = new Map();
const pendingDeletes = new Map();

function isAdmin(msg) {
  return ADMIN_ID &&
    String(msg.from.id) === ADMIN_ID;
}

function send(chatId, text, options = {}) {
  return bot.sendMessage(chatId, text, {
    ...options
  });
}

function adminOnly(msg) {
  if (!isAdmin(msg)) {
    send(msg.chat.id, "هذا الأمر مخصص للإدارة فقط.");
    return false;
  }
  return true;
}

function cancelSession(chatId) {
  sessions.delete(String(chatId));
}

function startAdd(msg, section) {
  const chatId = msg.chat.id;

  sessions.set(String(chatId), {
    type: "add",
    section,
    step: "title",
    data: {}
  });

  send(
    chatId,
    `➕ إضافة إلى قسم ${SECTIONS[section]}\n\nأرسل اسم البرومبت:`
  );
}

function startEdit(msg, section) {
  const chatId = msg.chat.id;

  sessions.set(String(chatId), {
    type: "edit",
    section,
    step: "id",
    data: {}
  });

  send(chatId, "أرسل رقم البرومبت الذي تريد تعديله:");
}

function startDelete(msg, section) {
  const chatId = msg.chat.id;

  const list = sectionPrompts(section);

  if (!list.length) {
    return send(chatId, "لا توجد برومبتات في هذا القسم.");
  }

  const keyboard = list.map(p => [{
    text: `🗑️ ${p.title} (#${p.id})`,
    callback_data: `delete:${p.id}:${section}`
  }]);

  send(chatId, "اختر البرومبت الذي تريد حذفه:", {
    reply_markup: { inline_keyboard: keyboard }
  });
}

function listSection(msg, section) {
  const list = sectionPrompts(section);

  if (!list.length) {
    return send(msg.chat.id, "القسم فارغ حالياً.");
  }

  let text = `📚 ${SECTIONS[section]}\n\n`;

  list.forEach(p => {
    text += `#${p.id} - ${p.title}\n`;
  });

  send(msg.chat.id, text);
}

function saveNewPrompt(chatId, session) {
  const p = {
    id: nextId(prompts),
    title: session.data.title,
    category: session.data.category || session.section,
    desc: session.data.desc || "",
    content: session.data.content,
    section: session.section,
    icon: session.section === "image" ? "📸" :
      session.section === "video" ? "🎬" :
      session.section === "useful" ? "💎" : "✍️"
  };

  prompts.push(p);
  savePrompts();
  cancelSession(chatId);

  send(
    chatId,
    `✅ تمت إضافة البرومبت بنجاح\n\nالاسم: ${p.title}\nالرقم: ${p.id}\nالقسم: ${SECTIONS[p.section]}`
  );
}

function finishEdit(chatId, session) {
  const index = prompts.findIndex(
    p => String(p.id) === String(session.data.id)
  );

  if (index === -1) {
    cancelSession(chatId);
    return send(chatId, "لم يتم العثور على البرومبت.");
  }

  prompts[index] = {
    ...prompts[index],
    title: session.data.title,
    category: session.data.category,
    desc: session.data.desc,
    content: session.data.content,
    section: session.section
  };

  savePrompts();
  cancelSession(chatId);

  send(chatId, "✅ تم تعديل البرومبت بنجاح.");
}

// ================= COMMANDS =================

if (BOT_TOKEN && ADMIN_ID) {
  bot = new TelegramBot(BOT_TOKEN, { polling: true });

  bot.on("polling_error", err => {
    console.error("Telegram polling:", err.message);
  });

  bot.onText(/^\/start$/, msg => {
    if (!adminOnly(msg)) return;

    send(
      msg.chat.id,
      "أهلاً بي عبد الهادي، شرفتنا ونورتنا 🌟\n\nمرحباً بك في لوحة إدارة PROMPT HUB.\n\nاكتب /help لعرض جميع الأوامر."
    );
  });

  bot.onText(/^\/help$/, msg => {
    if (!adminOnly(msg)) return;

    send(msg.chat.id,
`📚 أوامر PROMPT HUB

➕ إضافة البرومبتات:
/add - إضافة برومبت عادي
/addimage - إضافة برومبت تعديل الصور
/addvideo - إضافة برومبت إنشاء الفيديوهات
/adduseful - إضافة برومبت مفيد

📋 عرض الأقسام:
/list
/listimage
/listvideo
/listuseful

✏️ تعديل:
/edit
/editimage
/editvideo
/edituseful

🗑️ حذف:
/delete
/deleteimage
/deletevideo
/deleteuseful

📂 الملفات:
/file
/files
/getfile رقم
/deletefile

📢 الإعلانات:
/message
/deletemessage

🔎 البحث والإحصائيات:
/search كلمة
/stats

❌ إلغاء العملية:
/cancel`);
  });

  bot.onText(/^\/add$/, msg => {
    if (adminOnly(msg)) startAdd(msg, "general");
  });

  bot.onText(/^\/addimage$/, msg => {
    if (adminOnly(msg)) startAdd(msg, "image");
  });

  bot.onText(/^\/addvideo$/, msg => {
    if (adminOnly(msg)) startAdd(msg, "video");
  });

  bot.onText(/^\/adduseful$/, msg => {
    if (adminOnly(msg)) startAdd(msg, "useful");
  });

  bot.onText(/^\/list$/, msg => {
    if (adminOnly(msg)) listSection(msg, "general");
  });

  bot.onText(/^\/listimage$/, msg => {
    if (adminOnly(msg)) listSection(msg, "image");
  });

  bot.onText(/^\/listvideo$/, msg => {
    if (adminOnly(msg)) listSection(msg, "video");
  });

  bot.onText(/^\/listuseful$/, msg => {
    if (adminOnly(msg)) listSection(msg, "useful");
  });

  bot.onText(/^\/edit$/, msg => {
    if (adminOnly(msg)) startEdit(msg, "general");
  });

  bot.onText(/^\/editimage$/, msg => {
    if (adminOnly(msg)) startEdit(msg, "image");
  });

  bot.onText(/^\/editvideo$/, msg => {
    if (adminOnly(msg)) startEdit(msg, "video");
  });

  bot.onText(/^\/edituseful$/, msg => {
    if (adminOnly(msg)) startEdit(msg, "useful");
  });

  bot.onText(/^\/delete$/, msg => {
    if (adminOnly(msg)) startDelete(msg, "general");
  });

  bot.onText(/^\/deleteimage$/, msg => {
    if (adminOnly(msg)) startDelete(msg, "image");
  });

  bot.onText(/^\/deletevideo$/, msg => {
    if (adminOnly(msg)) startDelete(msg, "video");
  });

  bot.onText(/^\/deleteuseful$/, msg => {
    if (adminOnly(msg)) startDelete(msg, "useful");
  });

  // ================= FILE UPLOAD =================

  bot.onText(/^\/file$/, msg => {
    if (!adminOnly(msg)) return;

    sessions.set(String(msg.chat.id), {
      type: "file",
      step: "upload"
    });

    send(
      msg.chat.id,
      "📂 أرسل الملف الآن يا عبد الهادي.\n\nالملفات النصية المدعومة ستظهر في قسم TXT للنسخ."
    );
  });

  bot.onText(/^\/files$/, msg => {
    if (!adminOnly(msg)) return;

    if (!uploads.length) {
      return send(msg.chat.id, "لا توجد ملفات محفوظة.");
    }

    let text = "📂 الملفات المحفوظة:\n\n";

    uploads.forEach(f => {
      text += `#${f.id} - ${f.name}\n`;
    });

    send(msg.chat.id, text);
  });

  bot.onText(/^\/getfile\s+(\d+)$/, async (msg, match) => {
    if (!adminOnly(msg)) return;

    const f = uploads.find(x => String(x.id) === match[1]);

    if (!f) {
      return send(msg.chat.id, "الملف غير موجود.");
    }

    try {
      await bot.sendDocument(msg.chat.id, f.file_id);
    } catch (e) {
      send(msg.chat.id, "تعذر إرسال الملف.");
    }
  });

  bot.onText(/^\/deletefile(?:\s+(\d+))?$/, (msg, match) => {
    if (!adminOnly(msg)) return;

    const id = match[1];

    if (id) {
      const f = uploads.find(x => String(x.id) === id);

      if (!f) return send(msg.chat.id, "الملف غير موجود.");

      pendingDeletes.set(String(msg.chat.id), {
        type: "file",
        id: Number(id)
      });

      return send(msg.chat.id, `هل تريد حذف الملف؟\n\n${f.name} (#${f.id})`, {
        reply_markup: {
          inline_keyboard: [[
            { text: "نعم، احذف", callback_data: "file_yes" },
            { text: "إلغاء", callback_data: "file_no" }
          ]]
        }
      });
    }

    if (!uploads.length) {
      return send(msg.chat.id, "لا توجد ملفات لحذفها.");
    }

    const keyboard = uploads.map(f => [{
      text: `🗑️ ${f.name} (#${f.id})`,
      callback_data: `file_select:${f.id}`
    }]);

    send(msg.chat.id, "اختر الملف الذي تريد حذفه:", {
      reply_markup: { inline_keyboard: keyboard }
    });
  });

  // ================= ANNOUNCEMENTS =================

  bot.onText(/^\/message$/, msg => {
    if (!adminOnly(msg)) return;

    sessions.set(String(msg.chat.id), {
      type: "announcement"
    });

    send(msg.chat.id, "📢 أرسل نص الإعلان الذي تريد عرضه في التطبيق:");
  });

  bot.onText(/^\/deletemessage$/, msg => {
    if (!adminOnly(msg)) return;

    pendingDeletes.set(String(msg.chat.id), {
      type: "announcement"
    });

    send(msg.chat.id, "هل تريد حذف الإعلان الحالي؟", {
      reply_markup: {
        inline_keyboard: [[
          { text: "نعم، احذف", callback_data: "announcement_yes" },
          { text: "إلغاء", callback_data: "announcement_no" }
        ]]
      }
    });
  });

  // ================= SEARCH & STATS =================

  bot.onText(/^\/search(?:\s+(.+))?$/, (msg, match) => {
    if (!adminOnly(msg)) return;

    const q = String(match[1] || "").trim().toLowerCase();

    if (!q) return send(msg.chat.id, "اكتب كلمة البحث بعد الأمر.");

    const found = prompts.filter(p =>
      `${p.title} ${p.desc} ${p.content}`.toLowerCase().includes(q)
    );

    if (!found.length) {
      return send(msg.chat.id, "لم يتم العثور على نتائج.");
    }

    let text = "🔎 نتائج البحث:\n\n";

    found.forEach(p => {
      text += `#${p.id} - ${p.title}\n`;
    });

    send(msg.chat.id, text);
  });

  bot.onText(/^\/stats$/, msg => {
    if (!adminOnly(msg)) return;

    const count = section => sectionPrompts(section).length;
    const text =
`📊 إحصائيات PROMPT HUB

📝 البرومبتات: ${count("general")}
📸 تعديل الصور: ${count("image")}
🎬 إنشاء الفيديوهات: ${count("video")}
💎 مفيد جداً: ${count("useful")}
📂 الملفات: ${uploads.length}

الإجمالي: ${prompts.length} برومبت`;

    send(msg.chat.id, text);
  });

  bot.onText(/^\/cancel$/, msg => {
    if (!adminOnly(msg)) return;

    cancelSession(msg.chat.id);
    pendingDeletes.delete(String(msg.chat.id));

    send(msg.chat.id, "تم إلغاء العملية.");
  });

  // ================= FILE RECEIVING =================

  bot.on("document", async msg => {
    if (!isAdmin(msg)) return;

    const session = sessions.get(String(msg.chat.id));

    if (!session || session.type !== "file") return;

    const doc = msg.document;

    const f = {
      id: nextId(uploads),
      name: doc.file_name || `file_${Date.now()}`,
      file_id: doc.file_id,
      file_size: doc.file_size || 0,
      mime_type: doc.mime_type || ""
    };

    uploads.push(f);
    saveUploads();
    cancelSession(msg.chat.id);

    send(
      msg.chat.id,
      `✅ تم حفظ الملف\n\nالاسم: ${f.name}\nالرقم: ${f.id}\n\n${isTextFile(f.name) ? "سيظهر في قسم TXT للنسخ." : "تم حفظه للإدارة والاسترجاع من البوت."}`
    );
  });

  // ================= MESSAGE HANDLER =================

  bot.on("message", msg => {
    if (!isAdmin(msg)) return;
    if (!msg.text) return;

    const chatId = String(msg.chat.id);
    const text = msg.text.trim();

    if (text.startsWith("/")) return;

    const session = sessions.get(chatId);

    if (!session) return;

    if (session.type === "announcement") {
      announcement = {
        message: text,
        updated_at: new Date().toISOString()
      };

      saveAnnouncement();
      cancelSession(chatId);

      return send(chatId, "✅ تم نشر الإعلان في التطبيق.");
    }

    if (session.type === "file") {
      return send(chatId, "أرسل الملف كمرفق، وليس كنص.");
    }

    if (session.type === "add") {
      if (session.step === "title") {
        session.data.title = text;
        session.step = "category";
        return send(chatId, "أرسل التصنيف:");
      }

      if (session.step === "category") {
        session.data.category = text;
        session.step = "desc";
        return send(chatId, "أرسل الوصف:");
      }

      if (session.step === "desc") {
        session.data.desc = text;
        session.step = "content";
        return send(chatId, "أرسل محتوى البرومبت كاملاً:");
      }

      if (session.step === "content") {
        session.data.content = text;
        return saveNewPrompt(chatId, session);
      }
    }

    if (session.type === "edit") {
      if (session.step === "id") {
        const p = prompts.find(x => String(x.id) === text);

        if (!p) return send(chatId, "رقم البرومبت غير صحيح، أرسل الرقم مرة أخرى.");

        if (inferSection(p) !== session.section) {
          return send(chatId, "هذا البرومبت ليس في القسم المحدد.");
        }

        session.data.id = p.id;
        session.data.title = p.title;
        session.data.category = p.category || "";
        session.data.desc = p.desc || "";
        session.data.content = p.content || "";

        session.step = "title";
        return send(chatId, `الاسم الحالي: ${p.title}\nأرسل الاسم الجديد:`);
      }

      if (session.step === "title") {
        session.data.title = text;
        session.step = "category";
        return send(chatId, "أرسل التصنيف الجديد:");
      }

      if (session.step === "category") {
        session.data.category = text;
        session.step = "desc";
        return send(chatId, "أرسل الوصف الجديد:");
      }

      if (session.step === "desc") {
        session.data.desc = text;
        session.step = "content";
        return send(chatId, "أرسل محتوى البرومبت الجديد كاملاً:");
      }

      if (session.step === "content") {
        session.data.content = text;
        return finishEdit(chatId, session);
      }
    }
  });

  // ================= CONFIRMATION BUTTONS =================

  bot.on("callback_query", async query => {
    const data = query.data || "";
    const chatId = String(query.message.chat.id);

    if (String(query.from.id) !== ADMIN_ID) {
      return bot.answerCallbackQuery(query.id, {
        text: "غير مسموح."
      });
    }

    if (data.startsWith("delete:")) {
      const parts = data.split(":");
      const id = Number(parts[1]);
      const section = parts[2];

      const p = prompts.find(x =>
        Number(x.id) === id && inferSection(x) === section
      );

      if (!p) {
        return bot.answerCallbackQuery(query.id, {
          text: "البرومبت غير موجود."
        });
      }

      pendingDeletes.set(chatId, {
        type: "prompt",
        id,
        section
      });

      await bot.editMessageText(
        `هل تريد حذف هذا البرومبت؟\n\n${p.title}\nرقم: ${p.id}`,
        {
          chat_id: query.message.chat.id,
          message_id: query.message.message_id,
          reply_markup: {
            inline_keyboard: [[
              { text: "نعم، احذف", callback_data: "prompt_yes" },
              { text: "إلغاء", callback_data: "prompt_no" }
            ]]
          }
        }
      );

      return bot.answerCallbackQuery(query.id);
    }

    if (data.startsWith("file_select:")) {
      const id = Number(data.split(":")[1]);
      const f = uploads.find(x => Number(x.id) === id);

      if (!f) return bot.answerCallbackQuery(query.id, {
        text: "الملف غير موجود."
      });

      pendingDeletes.set(chatId, { type: "file", id });

      await bot.sendMessage(
        query.message.chat.id,
        `هل تريد حذف الملف؟\n\n${f.name} (#${f.id})`,
        {
          reply_markup: {
            inline_keyboard: [[
              { text: "نعم، احذف", callback_data: "file_yes" },
              { text: "إلغاء", callback_data: "file_no" }
            ]]
          }
        }
      );

      return bot.answerCallbackQuery(query.id);
    }

    const pending = pendingDeletes.get(chatId);

    if (data === "prompt_yes" && pending?.type === "prompt") {
      prompts = prompts.filter(p =>
        !(Number(p.id) === pending.id &&
          inferSection(p) === pending.section)
      );

      savePrompts();
      pendingDeletes.delete(chatId);

      await bot.answerCallbackQuery(query.id, { text: "تم الحذف" });
      return bot.sendMessage(query.message.chat.id, "✅ تم حذف البرومبت.");
    }

    if (data === "prompt_no") {
      pendingDeletes.delete(chatId);
      await bot.answerCallbackQuery(query.id, { text: "تم الإلغاء" });
      return bot.sendMessage(query.message.chat.id, "تم إلغاء الحذف.");
    }

    if (data === "file_yes" && pending?.type === "file") {
      uploads = uploads.filter(f => Number(f.id) !== pending.id);
      saveUploads();
      pendingDeletes.delete(chatId);

      await bot.answerCallbackQuery(query.id, { text: "تم الحذف" });
      return bot.sendMessage(query.message.chat.id, "✅ تم حذف الملف.");
    }

    if (data === "file_no") {
      pendingDeletes.delete(chatId);
      await bot.answerCallbackQuery(query.id, { text: "تم الإلغاء" });
      return bot.sendMessage(query.message.chat.id, "تم إلغاء الحذف.");
    }

    if (data === "announcement_yes" && pending?.type === "announcement") {
      announcement = { message: "" };
      saveAnnouncement();
      pendingDeletes.delete(chatId);

      await bot.answerCallbackQuery(query.id, { text: "تم الحذف" });
      return bot.sendMessage(query.message.chat.id, "✅ تم حذف الإعلان.");
    }

    if (data === "announcement_no") {
      pendingDeletes.delete(chatId);
      await bot.answerCallbackQuery(query.id, { text: "تم الإلغاء" });
      return bot.sendMessage(query.message.chat.id, "تم إلغاء الحذف.");
    }

    bot.answerCallbackQuery(query.id);
  });

} else {
  console.log("Telegram bot disabled: BOT_TOKEN or ADMIN_ID missing.");
}

// ================= START SERVER =================

app.listen(PORT, () => {
  console.log(`PROMPT HUB running on port ${PORT}`);
});
