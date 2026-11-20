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

type client struct {
	hub    *Hub
	conn   *websocket.Conn
	send   chan []byte
	userID string
	rooms  map[string]bool
	mu     sync.RWMutex
}

// Hub manages active WebSocket connections and broadcasts real-time platform events.
type Hub struct {
	mu       sync.RWMutex
	clients  map[*client]bool
	upgrader websocket.Upgrader
	logger   *slog.Logger
}

func NewHub(logger *slog.Logger) *Hub {
	return &Hub{
		clients: make(map[*client]bool),
		logger:  logger,
		upgrader: websocket.Upgrader{
			ReadBufferSize:  4096,
			WriteBufferSize: 4096,
			CheckOrigin: func(_ *http.Request) bool {
				return true
			},
		},
	}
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

// ServeWS upgrades an HTTP connection to WebSocket and starts read/write pumps.
func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request, userID string) {
	conn, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		if h.logger != nil {
			h.logger.Warn("ws_upgrade_failed", slog.String("error", err.Error()))
		}
		return
	}

	c := &client{
		hub:    h,
		conn:   conn,
		send:   make(chan []byte, 64),
		userID: userID,
		rooms:  map[string]bool{"*": true},
	}

	h.mu.Lock()
	h.clients[c] = true
	h.mu.Unlock()

	welcome, _ := json.Marshal(Event{
		Type: "ws:connected",
		Payload: map[string]any{
			"userId":    userID,
			"connected": true,
		},
		Timestamp: time.Now().UTC().Format(time.RFC3339),
	})
	c.send <- welcome

	go c.writePump()
	go c.readPump()
}

func (c *client) readPump() {
	defer func() {
		c.hub.mu.Lock()
		delete(c.hub.clients, c)
		c.hub.mu.Unlock()
		_ = c.conn.Close()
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
