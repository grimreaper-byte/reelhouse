// Package handoff is the Vega app's end of "Pair with your phone (away from home)", as the Android app's TV does it
// (android/.../data/pairing/TvHandoff.kt and PairTvLink.kt): the TV shows a QR code with its address on the home
// network and a one-time key; a phone already signed in to Reelhouse scans it, makes a pairing for its own account
// and sends the reelhouse://pair link here, sealed with the key (AES-256-GCM), so nothing else on the network can
// read the tunnel key in it. Vega's JavaScript can't listen on the network, so the listening is done here, in the
// app's own process.
package handoff

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"rsc.io/qr"
)

const (
	// KeyBytes is the one-time key's size (AES-256).
	KeyBytes = 32
	// MaxBody is the most a request may send: a pairing link is about 1 KB.
	MaxBody = 16 * 1024
	// Lifetime is how long a code works, as on the Android app's TV.
	Lifetime = 10 * time.Minute
	ivBytes  = 12
	maxFrom  = 60
)

var aad = []byte("reelhouse-pair-tv-v1")

// ErrNoHomeAddress: the TV has no IPv4 address on a home network, so no phone could reach it.
var ErrNoHomeAddress = errors.New("this TV has no address on a home network")

// Message is what the phone sends, inside the seal.
type Message struct {
	Link string `json:"link"`
	From string `json:"from"`
}

// The request body: {v: 1, sealed: base64url(12-byte IV + ciphertext + tag)}.
type body struct {
	V      int    `json:"v"`
	Sealed string `json:"sealed"`
}

// Seal is what the phone does (for tests and the phone's stand-in): IV, then the sealed bytes and their tag.
func Seal(key, plain []byte) ([]byte, error) {
	gcm, err := newGCM(key)
	if err != nil {
		return nil, err
	}
	iv := make([]byte, ivBytes)
	if _, err := rand.Read(iv); err != nil {
		return nil, err
	}
	return gcm.Seal(iv, iv, plain, aad), nil
}

// Open gives the plain bytes, or false when they weren't sealed with this key (or were changed on the way).
func Open(key, sealed []byte) ([]byte, bool) {
	gcm, err := newGCM(key)
	if err != nil || len(sealed) <= ivBytes+gcm.Overhead() {
		return nil, false
	}
	plain, err := gcm.Open(nil, sealed[:ivBytes], sealed[ivBytes:], aad)
	return plain, err == nil
}

func newGCM(key []byte) (cipher.AEAD, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// SealMessage is a request body as the phone sends it.
func SealMessage(key []byte, m Message) (string, error) {
	plain, err := json.Marshal(m)
	if err != nil {
		return "", err
	}
	sealed, err := Seal(key, plain)
	if err != nil {
		return "", err
	}
	out, err := json.Marshal(body{V: 1, Sealed: base64.RawURLEncoding.EncodeToString(sealed)})
	return string(out), err
}

// OpenMessage is the message in a request body, or false when it isn't one sealed with this key.
func OpenMessage(key []byte, raw []byte) (Message, bool) {
	var b body
	if json.Unmarshal(raw, &b) != nil || b.V != 1 {
		return Message{}, false
	}
	sealed, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(b.Sealed, "="))
	if err != nil {
		return Message{}, false
	}
	plain, ok := Open(key, sealed)
	if !ok {
		return Message{}, false
	}
	var m Message
	if json.Unmarshal(plain, &m) != nil {
		return Message{}, false
	}
	return m, true
}

// IsPairingLink: a reelhouse://pair link with its data (d=), not a TV's own reelhouse://pair-tv code. The app reads
// it in full (src/pairing/pairingLink.ts); this only turns away what plainly isn't one, as the Android TV does.
func IsPairingLink(link string) bool {
	l := strings.TrimSpace(link)
	if !strings.HasPrefix(strings.ToLower(l), "reelhouse://pair?") {
		return false
	}
	q, err := url.ParseQuery(l[strings.IndexByte(l, '?')+1:])
	return err == nil && q.Get("d") != ""
}

// HomeAddress is the TV's IPv4 address on a home network (10.x, 172.16–31.x, 192.168.x), the one the phone
// sends to (it sends nowhere else); "" when it has none.
func HomeAddress(addrs []net.Addr) string {
	for _, a := range addrs {
		var ip net.IP
		switch v := a.(type) {
		case *net.IPNet:
			ip = v.IP
		case *net.IPAddr:
			ip = v.IP
		}
		if ip4 := ip.To4(); ip4 != nil && ip4.IsPrivate() {
			return ip4.String()
		}
	}
	return ""
}

// Link is the QR code's text: reelhouse://pair-tv?a=<address:port>&k=<key, base64url>&n=<the TV's name>.
func Link(address string, key []byte, name string) string {
	return "reelhouse://pair-tv?a=" + url.QueryEscape(address) + "&k=" + base64.RawURLEncoding.EncodeToString(key) +
		"&n=" + url.QueryEscape(name)
}

// QR is a code's modules, a row a string ('1' dark, '0' light), without the quiet zone around it.
func QR(text string) ([]string, error) {
	c, err := qr.Encode(text, qr.M)
	if err != nil {
		return nil, err
	}
	rows := make([]string, c.Size)
	for y := range c.Size {
		var b strings.Builder
		for x := range c.Size {
			if c.Black(x, y) {
				b.WriteByte('1')
			} else {
				b.WriteByte('0')
			}
		}
		rows[y] = b.String()
	}
	return rows, nil
}

// State is where a handoff is.
type State int

const (
	Waiting State = iota
	Arrived
	Closed
)

// Handoff listens on the home network until one request brings a pairing link sealed with its key, or until it's
// closed (its Lifetime ran out, or Close). Anything else gets an error and it carries on.
type Handoff struct {
	// Address is where the phone sends (the TV's home address and the port), Link the QR code's text.
	Address string
	Link    string

	key   []byte
	srv   *http.Server
	timer *time.Timer

	mu     sync.Mutex
	msg    *Message
	taken  bool
	closed bool
}

// Start listens on a free port on all of the TV's addresses; addrs are its addresses (net.InterfaceAddrs), from which
// the one for the QR code comes.
func Start(name string, addrs []net.Addr, lifetime time.Duration) (*Handoff, error) {
	home := HomeAddress(addrs)
	if home == "" {
		return nil, ErrNoHomeAddress
	}
	key := make([]byte, KeyBytes)
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}
	ln, err := net.Listen("tcp", ":0")
	if err != nil {
		return nil, err
	}
	port := ln.Addr().(*net.TCPAddr).Port
	h := &Handoff{key: key}
	h.Address = net.JoinHostPort(home, strconv.Itoa(port))
	h.Link = Link(h.Address, key, name)
	h.srv = &http.Server{
		Handler:           h,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		MaxHeaderBytes:    8192,
	}
	go h.srv.Serve(ln)
	h.timer = time.AfterFunc(lifetime, h.Close)
	return h, nil
}

func (h *Handoff) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost || r.URL.Path != "/pair-tv" {
		reply(w, http.StatusNotFound, "Not Found")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, MaxBody))
	if err != nil {
		reply(w, http.StatusBadRequest, "Bad Request")
		return
	}
	m, ok := OpenMessage(h.key, raw)
	if !ok {
		reply(w, http.StatusForbidden, "Not this TV's code")
		return
	}
	if !IsPairingLink(m.Link) {
		reply(w, http.StatusUnprocessableEntity, "Not a pairing")
		return
	}
	h.mu.Lock()
	if h.msg != nil || h.closed {
		h.mu.Unlock()
		reply(w, http.StatusConflict, "This TV already has a pairing")
		return
	}
	m.Link = strings.TrimSpace(m.Link)
	if f := []rune(strings.TrimSpace(m.From)); len(f) > maxFrom {
		m.From = string(f[:maxFrom])
	} else {
		m.From = string(f)
	}
	h.msg = &m
	h.mu.Unlock()
	reply(w, http.StatusOK, "")
	// One pairing is all it takes: nobody else gets to try once the answer has gone.
	go func() {
		time.Sleep(200 * time.Millisecond)
		h.stopListening()
	}()
}

func reply(w http.ResponseWriter, status int, reason string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Connection", "close")
	w.WriteHeader(status)
	if status == http.StatusOK {
		io.WriteString(w, `{"ok":true}`)
		return
	}
	out, _ := json.Marshal(map[string]string{"error": reason})
	w.Write(out)
}

// Take is the message once it has come (then Closed), or Waiting, or Closed (ran out or closed without one).
func (h *Handoff) Take() (Message, State) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.msg != nil && !h.taken {
		h.taken = true
		return *h.msg, Arrived
	}
	if h.closed || h.taken {
		return Message{}, Closed
	}
	return Message{}, Waiting
}

func (h *Handoff) stopListening() {
	h.timer.Stop()
	h.srv.Close()
}

// Close stops listening; a message that came before is still there for Take.
func (h *Handoff) Close() {
	h.mu.Lock()
	h.closed = true
	h.mu.Unlock()
	h.stopListening()
}
