import React, { useState, useEffect, useRef } from "react";
import io from "socket.io-client";
import "./App.css";

const API = "https://bacteriologically-otic-britni.ngrok-free.dev";

function App() {
  const [name, setName] = useState("");
  const [tempName, setTempName] = useState("");
  const [showPopup, setShowPopup] = useState(true);

  const [message, setMessage] = useState("");
  const [chat, setChat] = useState([]);
  const [users, setUsers] = useState([]);

  const [menuOpen, setMenuOpen] = useState(false);

  // 🔥 NEW STATES
  const [isAdmin, setIsAdmin] = useState(false);
  const [pendingUsers, setPendingUsers] = useState({});
  const [approved, setApproved] = useState(false);

  const socketRef = useRef(null);
  const chatEndRef = useRef(null);

  // ✅ SOCKET CONNECT
  useEffect(() => {
    socketRef.current = io(API, {
      transports: ["websocket"],
    });

    socketRef.current.on("connect", () => {
      console.log("✅ Connected");
    });

    socketRef.current.on("message", (data) => {
      setChat((prev) => [...prev, data]);
    });

    socketRef.current.on("users", (data) => {
      setUsers(data);
    });

    // 🔥 ADMIN EVENTS
    socketRef.current.on("isAdmin", () => {
      setIsAdmin(true);
      setApproved(true);
      setShowPopup(false);
    });

    socketRef.current.on("pendingUsers", (data) => {
      setPendingUsers(data);
    });

    socketRef.current.on("approved", () => {
      setApproved(true);
      setShowPopup(false);
    });

    return () => socketRef.current.disconnect();
  }, []);

  // AUTO SCROLL
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat]);

  // JOIN
  const handleJoin = () => {
    if (tempName.trim() !== "") {
      setName(tempName);
      socketRef.current.emit("join", tempName);
    }
  };

  // SEND
  const sendMessage = () => {
    if (message.trim() !== "") {
      socketRef.current.emit("sendMessage", {
        name,
        message,
      });
      setMessage("");
    }
  };

  return (
    <div className="main">

      {/* 🔥 POPUP */}
      {showPopup && (
        <div className="popup">
          <div className="popup-box">
            <h3>Enter your name</h3>
            <input
              value={tempName}
              onChange={(e) => setTempName(e.target.value)}
              placeholder="Your name..."
            />

            <button onClick={handleJoin}>Join Chat</button>

            {!approved && !isAdmin && (
              <p>⏳ Waiting for admin approval...</p>
            )}
          </div>
        </div>
      )}

      {/* SIDEBAR */}
      <div className={`sidebar ${menuOpen ? "active" : ""}`}>
        <h3>👥 Users</h3>

        {users.length === 0 ? (
          <p>No users</p>
        ) : (
          users.map((u, i) => (
            <p key={i}>
              {u} {u === name && "(You)"}
            </p>
          ))
        )}

        {/* 🔥 ADMIN PANEL */}
        {isAdmin && (
          <>
            <h4>⏳ Pending</h4>
            {Object.entries(pendingUsers).length === 0 ? (
              <p>No pending</p>
            ) : (
              Object.entries(pendingUsers).map(([id, name]) => (
                <div key={id}>
                  <p>{name}</p>
                  <button
                    onClick={() =>
                      socketRef.current.emit("approveUser", id)
                    }
                  >
                    Approve
                  </button>
                </div>
              ))
            )}
          </>
        )}
      </div>

      {/* CHAT AREA */}
      <div className="chat-area">

        <div className="chat-header">
          <button
            className="menu-btn"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            ☰
          </button>
          <h3>Global Chat</h3>
        </div>

        <div className="chat-box">
          {chat.map((msg, i) => (
            <div
              key={i}
              className={msg.name === name ? "message own" : "message"}
            >
              <p>{msg.message}</p>
              <span>{msg.name}</span>
            </div>
          ))}
          <div ref={chatEndRef}></div>
        </div>

        <div className="input-area">
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Type..."
            onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            disabled={!approved && !isAdmin} // 🔥 lock until approved
          />
          <button
            onClick={sendMessage}
            disabled={!approved && !isAdmin}
          >
            ➤
          </button>
        </div>
      </div>
    </div>
  );
}

export default App;