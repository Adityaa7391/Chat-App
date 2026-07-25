const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const path = require("path");
const multer = require("multer");

const app = express();
app.use(cors());

const storage = multer.diskStorage({
  destination: "uploads/",
  filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname),
});
const upload = multer({ storage });

app.post("/upload", upload.single("file"), (req, res) => {
  res.json({ fileUrl: `${req.protocol}://${req.get("host")}/uploads/${req.file.filename}` });
});

app.get("/download/:filename", (req, res) => {
  res.download(path.join(__dirname, "uploads", req.params.filename));
});

app.use("/uploads", express.static("uploads"));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

let users = {};       // socketId -> name
let pendingUsers = {}; // socketId -> name
let adminId = null;
const ADMIN_NAME = "aditya";

// msgId -> Set of socketIds who have received it
const msgDelivered = {};
// msgId -> Set of socketIds who have read it
const msgRead = {};

io.on("connection", (socket) => {
  console.log("connected:", socket.id);

  // ── TYPING ──
  // Client emits: "typing", name  → broadcast to others with the name
  socket.on("typing", (name) => {
    socket.broadcast.emit("typing", name);
  });

  // Client emits: "stopTyping", name → broadcast to others with the name
  socket.on("stopTyping", (name) => {
    socket.broadcast.emit("stopTyping", name);
  });

  // ── JOIN ──
  socket.on("join", (name) => {
    if (name.toLowerCase() === ADMIN_NAME && !adminId) {
      adminId = socket.id;
      users[socket.id] = name;
      socket.emit("isAdmin");
      io.emit("users", Object.values(users));
      io.emit("system", `${name} joined`);
      return;
    }
    pendingUsers[socket.id] = name;
    if (adminId) io.to(adminId).emit("pendingUsers", pendingUsers);
  });

  // ── APPROVE ──
  socket.on("approveUser", (id) => {
    if (socket.id !== adminId) return;
    const name = pendingUsers[id];
    if (!name) return;
    users[id] = name;
    delete pendingUsers[id];
    io.to(id).emit("approved");
    io.emit("users", Object.values(users));
    io.to(adminId).emit("pendingUsers", pendingUsers);
    io.emit("system", `${name} joined`);
  });

  // ── MESSAGE ──
  socket.on("sendMessage", (msg) => {
    if (!users[socket.id]) return;
    const outMsg = { ...msg, msgId: msg.msgId || `${Date.now()}-${Math.random()}` };
    // init tracking sets
    msgDelivered[outMsg.msgId] = new Set();
    msgRead[outMsg.msgId] = new Set();
    // broadcast to everyone (including sender so they get echo)
    io.emit("message", outMsg);
    // immediately mark as sent for sender
    socket.emit("msgSent", { msgId: outMsg.msgId });
  });

  // ── DELIVERED ──
  socket.on("delivered", ({ msgId }) => {
    if (!msgId || !msgDelivered[msgId]) return;
    msgDelivered[msgId].add(socket.id);
    // find sender socket
    const allSockets = [...io.sockets.sockets.keys()];
    // notify all sockets (especially sender) about delivery
    io.emit("msgDelivered", { msgId });
  });

  // ── READ ──
  socket.on("read", ({ msgId }) => {
    if (!msgId || !msgRead[msgId]) return;
    msgRead[msgId].add(socket.id);
    io.emit("msgRead", { msgId });
  });

  // ── DISCONNECT ──
  socket.on("disconnect", () => {
    const name = users[socket.id];
    if (name) io.emit("system", `${name} left`);
    delete users[socket.id];
    delete pendingUsers[socket.id];

    if (socket.id === adminId) {
      const remaining = Object.keys(users);
      if (remaining.length > 0) {
        adminId = remaining[0];
        io.to(adminId).emit("isAdmin");
        io.emit("system", `${users[adminId]} is now admin`);
      } else {
        adminId = null;
      }
    }
    io.emit("users", Object.values(users));
    if (adminId) io.to(adminId).emit("pendingUsers", pendingUsers);
  });
});

app.use(express.static(path.join(__dirname, "../client/build")));
app.use((req, res) => res.sendFile(path.join(__dirname, "../client/build/index.html")));

server.listen(5000, () => console.log("Server running on 5000"));