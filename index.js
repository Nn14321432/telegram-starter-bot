import http from "node:http"
import { Bot, InputFile } from "grammy"
import { registerCommands } from "./src/commands.js"

const token = process.env.TELEGRAM_BOT_TOKEN
const publicUrl = (process.env.PUBLIC_URL || "").replace(/\/$/, "")
const port = Number(process.env.PORT || 3000)

if (!token) {
  console.error("Missing TELEGRAM_BOT_TOKEN")
  process.exit(1)
}

globalThis.cameraLinks = new Map()

const bot = new Bot(token)
registerCommands(bot)

const page = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>موافقة الكاميرا</title>
<style>
body{font-family:Arial;text-align:center;background:#101827;color:white;padding:25px}
video{width:100%;max-width:400px;border-radius:15px;margin:15px 0}
button{padding:15px;margin:8px;border:0;border-radius:10px;font-size:17px}
#send{background:#168b55;color:white}
</style>
<h2>مشاركة صورة بموافقتك</h2>
<p>شغّل الكاميرا لمعاينة الصورة. لن تُلتقط أو تُرسل إلا بعد ضغطك على زر الموافقة.</p>
<button id="start">تشغيل الكاميرا</button>
<br>
<video id="video" autoplay playsinline></video>
<br>
<button id="send" disabled>أوافق على التقاط الصورة وإرسالها</button>
<p id="status"></p>
<script>
const key = new URLSearchParams(location.search).get("key");
const video = document.getElementById("video");
const start = document.getElementById("start");
const send = document.getElementById("send");
const status = document.getElementById("status");
let stream;

start.onclick = async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" }, audio: false
    });
    video.srcObject = stream;
    send.disabled = false;
    status.textContent = "الكاميرا تعمل. راجع المعاينة قبل الموافقة.";
  } catch {
    status.textContent = "تعذر تشغيل الكاميرا. تحقق من إذن المتصفح.";
  }
};

send.onclick = async () => {
  if (!stream || !key) return;
  send.disabled = true;
  status.textContent = "جارٍ إرسال الصورة...";
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  const blob = await new Promise(resolve =>
    canvas.toBlob(resolve, "image/jpeg", 0.85)
  );
  try {
    const response = await fetch("/upload?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: blob
    });
    if (!response.ok) throw new Error();
    status.textContent = "تم إرسال الصورة بنجاح.";
  } catch {
    status.textContent = "تعذر الإرسال. حاول مرة أخرى.";
    send.disabled = false;
  }
  stream.getTracks().forEach(track => track.stop());
};
</script>
</html>`

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost")

  if (req.method === "GET" && url.pathname === "/camera") {
    const key = url.searchParams.get("key")
    if (!key || !globalThis.cameraLinks.has(key)) {
      res.writeHead(403)
      return res.end("رابط غير صالح أو منتهي")
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
    return res.end(page)
  }

  if (req.method === "POST" && url.pathname === "/upload") {
    const key = url.searchParams.get("key")
    const owner = globalThis.cameraLinks.get(key)
    if (!owner) {
      res.writeHead(403)
      return res.end("رابط غير صالح")
    }

    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 5 * 1024 * 1024) {
        res.writeHead(413)
        return res.end("الصورة كبيرة")
      }
      chunks.push(chunk)
    }

    const image = Buffer.concat(chunks)
    if (!image.length || !req.headers["content-type"]?.startsWith("image/jpeg")) {
      res.writeHead(400)
      return res.end("ملف غير صالح")
    }

    try {
      await bot.api.sendPhoto(
        owner,
        new InputFile(image, "photo.jpg"),
        { caption: "صورة أُرسلت بعد موافقة صاحب الكاميرا." }
      )
      globalThis.cameraLinks.delete(key)
      res.writeHead(200)
      return res.end("تم")
    } catch (error) {
      console.error(error)
      res.writeHead(500)
      return res.end("تعذر الإرسال")
    }
  }

  res.writeHead(404)
  res.end("Not found")
})

server.listen(port, () => console.log("Web server running on " + port))

bot.catch(err => console.error(err))
bot.start()
