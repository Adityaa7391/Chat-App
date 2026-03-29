const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
app.use(cors());

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

let users = {};
let pendingUsers = {};
let adminId = null;

// 🔥 ADMIN NAME (change kar sakta hai)
const ADMIN_NAME = "aditya";

io.on("connection", (socket) => {
  console.log("✅ User connected:", socket.id);

  socket.on("join", (name) => {

    // ✅ ADMIN
    if (name.toLowerCase() === ADMIN_NAME && !adminId) {
      adminId = socket.id;
      users[socket.id] = name;

      socket.emit("isAdmin", true);
      io.emit("users", Object.values(users));
      return;
    }

    // 🔒 NORMAL USER → pending
    pendingUsers[socket.id] = name;

    if (adminId) {
      io.to(adminId).emit("pendingUsers", pendingUsers);
    }
  });

  // ✅ ADMIN APPROVES USER
  socket.on("approveUser", (id) => {
    if (socket.id !== adminId) return;

    users[id] = pendingUsers[id];
    delete pendingUsers[id];

    io.to(id).emit("approved");
    io.emit("users", Object.values(users));

    io.to(adminId).emit("pendingUsers", pendingUsers);
  });

  socket.on("sendMessage", (msg) => {
    if (users[socket.id]) {
      io.emit("message", msg);
    }
  });

  socket.on("disconnect", () => {
    delete users[socket.id];
    delete pendingUsers[socket.id];

    if (socket.id === adminId) {
      adminId = null;
    }

    io.emit("users", Object.values(users));
    console.log("❌ User disconnected:", socket.id);
  });
});

// React build serve
app.use(express.static(path.join(__dirname, "../client/build")));

app.use((req, res) => {
  res.sendFile(path.join(__dirname, "../client/build/index.html"));
});

const PORT = 5000;
server.listen(PORT, () => {
  console.log(`🔥 Server running on port ${PORT}`);
});