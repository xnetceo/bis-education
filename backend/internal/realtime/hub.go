package realtime

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const (
	writeWait      = 10 * time.Second
	pongWait       = 60 * time.Second
	pingPeriod     = 25 * time.Second
	maxMessageSize = 64 * 1024
)

// Event represents a real-time message delivered over WebSocket.
type Event struct {
	Type      string `json:"type"`
	Room      string `json:"room,omitempty"`
	Payload   any    `json:"payload,omitempty"`
	Timestamp string `json:"timestamp"`
}

// PresenceCallback is invoked asynchronously whenever a user's online status or connection count changes.
type PresenceCallback func(userID string, online bool, activeConnections int, appMode string)

type client struct {
	hub     *Hub
	conn    *websocket.Conn
	send    chan []byte
	userID  string
	appMode string
	rooms   map[string]bool
	mu      sync.RWMutex
}

// Hub manages active WebSocket connections, real-time online presence, and platform events.
type Hub struct {
	mu               sync.RWMutex
	clients          map[*client]bool
	userConnections  map[string]int
	upgrader         websocket.Upgrader
	logger           *slog.Logger
	onPresenceChange PresenceCallback
}

func NewHub(logger *slog.Logger) *Hub {
	return &Hub{
		clients:         make(map[*client]bool),
		userConnections: make(map[string]int),
		logger:          logger,
		upgrader: websocket.Upgrader{
			ReadBufferSize:  4096,
			WriteBufferSize: 4096,
			CheckOrigin: func(_ *http.Request) bool {
				return true
			},
		},
	}
}

// SetPresenceCallback registers a persistence hook invoked on connect/disconnect.
func (h *Hub) SetPresenceCallback(cb PresenceCallback) {
	h.mu.Lock()
	h.onPresenceChange = cb
	h.mu.Unlock()
}

// OnlineUserIDs returns a snapshot copy of currently connected userIDs -> active connection count.
func (h *Hub) OnlineUserIDs() map[string]int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	out := make(map[string]int, len(h.userConnections))
	for uid, count := range h.userConnections {
		if count > 0 {
			out[uid] = count
		}
	}
	return out
}

// IsUserOnline returns true if the given userID has at least one active WebSocket connection.
func (h *Hub) IsUserOnline(userID string) bool {
	if userID == "" || userID == "guest" {
		return false
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.userConnections[userID] > 0
}

// Broadcast sends an event to all connected clients (or those subscribed to room if room != "").
func (h *Hub) Broadcast(eventType string, room string, payload any) {
	ev := Event{
		Type:      eventType,
		Room:      room,
		Payload:   payload,
		Timestamp: time.Now().UTC().Format(time.RFC3339),
	}
	raw, err := json.Marshal(ev)
	if err != nil {
		return
	}

	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.clients {
		if room != "" {
			c.mu.RLock()
			subscribed := len(c.rooms) == 0 || c.rooms[room] || c.rooms["*"]
			c.mu.RUnlock()
			if !subscribed {
				continue
			}
		}
		select {
		case c.send <- raw:
		default:
			// Drop slow client message rather than blocking the hub
		}
	}
}

// ConnectedCount returns the number of active WebSocket clients.
func (h *Hub) ConnectedCount() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.clients)
}

func (h *Hub) registerClient(c *client) (int, PresenceCallback) {
	h.mu.Lock()
	h.clients[c] = true
	count := 0
	if c.userID != "" && c.userID != "guest" {
		h.userConnections[c.userID]++
		count = h.userConnections[c.userID]
	}
	cb := h.onPresenceChange
	h.mu.Unlock()
	return count, cb
}

func (h *Hub) unregisterClient(c *client) (int, PresenceCallback) {
	h.mu.Lock()
	delete(h.clients, c)
	count := 0
	if c.userID != "" && c.userID != "guest" {
		if cur := h.userConnections[c.userID]; cur > 1 {
			h.userConnections[c.userID] = cur - 1
			count = cur - 1
		} else {
			delete(h.userConnections, c.userID)
			count = 0
		}
	}
	cb := h.onPresenceChange
	h.mu.Unlock()
	return count, cb
}

// ServeWS upgrades an HTTP connection to WebSocket with default appMode.
func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request, userID string) {
	h.ServeWSWithMeta(w, r, userID, "web_desktop")
}

// ServeWSWithMeta upgrades an HTTP connection to WebSocket, tracks presence, and starts read/write pumps.
func (h *Hub) ServeWSWithMeta(w http.ResponseWriter, r *http.Request, userID, appMode string) {
	conn, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		if h.logger != nil {
			h.logger.Warn("ws_upgrade_failed", slog.String("error", err.Error()))
		}
		return
	}
	if appMode == "" {
		appMode = "web_desktop"
	}

	c := &client{
		hub:     h,
		conn:    conn,
		send:    make(chan []byte, 64),
		userID:  userID,
		appMode: appMode,
		rooms:   map[string]bool{"*": true},
	}

	activeCount, cb := h.registerClient(c)
	nowIso := time.Now().UTC().Format(time.RFC3339)

	welcome, _ := json.Marshal(Event{
		Type: "ws:connected",
		Payload: map[string]any{
			"userId":            userID,
			"connected":         true,
			"activeConnections": activeCount,
			"onlineUsers":       h.OnlineUserIDs(),
		},
		Timestamp: nowIso,
	})
	c.send <- welcome

	if userID != "" && userID != "guest" {
		h.Broadcast("presence:update", "*", map[string]any{
			"userId":            userID,
			"isOnline":          true,
			"online":            true,
			"activeConnections": activeCount,
			"appMode":           appMode,
			"lastSeenAt":        nowIso,
		})
		if cb != nil {
			go cb(userID, true, activeCount, appMode)
		}
	}

	go c.writePump()
	go c.readPump()
}

func (c *client) readPump() {
	defer func() {
		remaining, cb := c.hub.unregisterClient(c)
		_ = c.conn.Close()
		if c.userID != "" && c.userID != "guest" {
			nowIso := time.Now().UTC().Format(time.RFC3339)
			isOnline := remaining > 0
			c.hub.Broadcast("presence:update", "*", map[string]any{
				"userId":            c.userID,
				"isOnline":          isOnline,
				"online":            isOnline,
				"activeConnections": remaining,
				"appMode":           c.appMode,
				"lastSeenAt":        nowIso,
			})
			if cb != nil {
				go cb(c.userID, isOnline, remaining, c.appMode)
			}
		}
	}()

	c.conn.SetReadLimit(maxMessageSize)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
		return nil
	})

	for {
		_, raw, err := c.conn.ReadMessage()
		if err != nil {
			break
		}
		var incoming struct {
			Type    string         `json:"type"`
			Room    string         `json:"room"`
			Payload map[string]any `json:"payload"`
		}
		if err := json.Unmarshal(raw, &incoming); err != nil {
			continue
		}
		switch incoming.Type {
		case "ping":
			pong, _ := json.Marshal(Event{
				Type:      "pong",
				Timestamp: time.Now().UTC().Format(time.RFC3339),
			})
			select {
			case c.send <- pong:
			default:
			}
		case "subscribe":
			if incoming.Room != "" {
				c.mu.Lock()
				c.rooms[incoming.Room] = true
				c.mu.Unlock()
			}
		case "chat:typing":
			if incoming.Room != "" {
				c.hub.Broadcast("chat:typing", incoming.Room, incoming.Payload)
			}
		case "chat:delivered", "chat:read":
			room := incoming.Room
			if room == "" {
				room = "*"
			}
			payload := incoming.Payload
			if payload == nil {
				payload = map[string]any{}
			}
			payload["userId"] = c.userID
			c.hub.Broadcast(incoming.Type, room, payload)
		}
	}
}

func (c *client) writePump() {
	ticker := time.NewTicker(pingPeriod)
	defer func() {
		ticker.Stop()
		_ = c.conn.Close()
	}()

	for {
		select {
		case msg, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if !ok {
				_ = c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
