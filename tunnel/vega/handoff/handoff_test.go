package handoff

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

// A pairing link as the server makes one (server/pairing.js): reelhouse://pair?d=<base64url JSON>.
var pairing = "reelhouse://pair?d=" + base64.RawURLEncoding.EncodeToString([]byte(`{"v":1,"code":"ABCD-EFGH","urls":[]}`))

func addrs(list ...string) []net.Addr {
	out := []net.Addr{}
	for _, s := range list {
		ip, n, _ := net.ParseCIDR(s)
		out = append(out, &net.IPNet{IP: ip, Mask: n.Mask})
	}
	return out
}

func TestHomeAddressIsThePrivateIPv4(t *testing.T) {
	if got := HomeAddress(addrs("127.0.0.1/8", "fd00::1/64", "192.168.0.27/24")); got != "192.168.0.27" {
		t.Fatalf("got %q", got)
	}
	if got := HomeAddress(addrs("127.0.0.1/8", "10.0.2.16/24")); got != "10.0.2.16" {
		t.Fatalf("got %q", got)
	}
	if got := HomeAddress(addrs("127.0.0.1/8", "203.0.113.9/24", "fe80::1/64")); got != "" {
		t.Fatalf("an address on the internet isn't a home one: %q", got)
	}
}

// The QR code's text reads as the phone's PairTvLink.parse does.
func TestLinkCarriesAddressKeyAndName(t *testing.T) {
	key := make([]byte, KeyBytes)
	key[0] = 7
	link := Link("192.168.0.27:40123", key, "Amazon AFTCA002 & co")
	if !strings.HasPrefix(link, "reelhouse://pair-tv?") {
		t.Fatal(link)
	}
	q, err := url.ParseQuery(link[strings.IndexByte(link, '?')+1:])
	if err != nil {
		t.Fatal(err)
	}
	if q.Get("a") != "192.168.0.27:40123" || q.Get("n") != "Amazon AFTCA002 & co" {
		t.Fatalf("a=%q n=%q", q.Get("a"), q.Get("n"))
	}
	k, err := base64.RawURLEncoding.DecodeString(q.Get("k"))
	if err != nil || len(k) != KeyBytes || k[0] != 7 {
		t.Fatalf("key %v %v", k, err)
	}
}

func TestQRIsSquareRowsOfModules(t *testing.T) {
	rows, err := QR("reelhouse://pair-tv?a=192.168.0.27%3A40123&k=" + strings.Repeat("A", 43) + "&n=Amazon+AFTCA002")
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) < 21 || (len(rows)-17)%4 != 0 {
		t.Fatalf("%d rows isn't a QR code's size", len(rows))
	}
	for _, r := range rows {
		if len(r) != len(rows) || strings.Trim(r, "01") != "" {
			t.Fatalf("row %q", r)
		}
	}
	// The finder pattern in the top-left corner: a dark ring 7 modules wide.
	if rows[0][:7] != "1111111" || rows[1][:7] != "1000001" || rows[3][:7] != "1011101" {
		t.Fatalf("no finder pattern: %q %q %q", rows[0][:7], rows[1][:7], rows[3][:7])
	}
}

func TestSealedMessagesOpenOnlyWithTheirKey(t *testing.T) {
	key, other := make([]byte, KeyBytes), make([]byte, KeyBytes)
	other[0] = 1
	b, err := SealMessage(key, Message{Link: pairing, From: "Pixel 10"})
	if err != nil {
		t.Fatal(err)
	}
	if m, ok := OpenMessage(key, []byte(b)); !ok || m.Link != pairing || m.From != "Pixel 10" {
		t.Fatalf("%v %v", m, ok)
	}
	if _, ok := OpenMessage(other, []byte(b)); ok {
		t.Fatal("opened with another key")
	}
	// A changed byte fails the tag.
	var body struct{ Sealed string }
	json.Unmarshal([]byte(b), &body)
	raw, _ := base64.RawURLEncoding.DecodeString(body.Sealed)
	raw[len(raw)-1] ^= 1
	changed, _ := json.Marshal(map[string]any{"v": 1, "sealed": base64.RawURLEncoding.EncodeToString(raw)})
	if _, ok := OpenMessage(key, changed); ok {
		t.Fatal("a changed message opened")
	}
	if _, ok := OpenMessage(key, []byte(strings.Replace(b, `"v":1`, `"v":2`, 1))); ok {
		t.Fatal("a newer format opened")
	}
}

func TestIsPairingLink(t *testing.T) {
	for link, want := range map[string]bool{
		pairing:               true,
		"  " + pairing + "\n": true,
		"reelhouse://pair-tv?a=1.2.3.4:5&k=x&n=y": false,
		"reelhouse://pair?x=1":                    false,
		"https://example.com/?d=abc":              false,
	} {
		if IsPairingLink(link) != want {
			t.Errorf("%q: want %v", link, want)
		}
	}
}

// keyOf reads the key back from a handoff's QR text, as the phone does.
func keyOf(t *testing.T, h *Handoff) []byte {
	q, _ := url.ParseQuery(h.Link[strings.IndexByte(h.Link, '?')+1:])
	k, err := base64.RawURLEncoding.DecodeString(q.Get("k"))
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func post(t *testing.T, port, path, body string) int {
	t.Helper()
	r, err := http.Post("http://127.0.0.1:"+port+path, "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	io.Copy(io.Discard, r.Body)
	r.Body.Close()
	return r.StatusCode
}

// The whole exchange on the loopback address: the QR's address is the home one, the listener is on all of them.
func TestHandoffTakesOnePairingSealedWithItsKey(t *testing.T) {
	h, err := Start("Test TV", addrs("127.0.0.1/8", "192.168.0.27/24"), time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()
	host, port, _ := net.SplitHostPort(h.Address)
	if host != "192.168.0.27" {
		t.Fatalf("address %q", h.Address)
	}
	if _, state := h.Take(); state != Waiting {
		t.Fatalf("state %v", state)
	}
	key := keyOf(t, h)
	wrong := make([]byte, KeyBytes)
	bad, _ := SealMessage(wrong, Message{Link: pairing})
	if got := post(t, port, "/pair-tv", bad); got != http.StatusForbidden {
		t.Fatalf("wrong key: %d", got)
	}
	notPairing, _ := SealMessage(key, Message{Link: "reelhouse://pair-tv?a=x"})
	if got := post(t, port, "/pair-tv", notPairing); got != http.StatusUnprocessableEntity {
		t.Fatalf("not a pairing: %d", got)
	}
	if got := post(t, port, "/elsewhere", bad); got != http.StatusNotFound {
		t.Fatalf("another path: %d", got)
	}
	if got := post(t, port, "/pair-tv", strings.Repeat("x", MaxBody+10)); got != http.StatusBadRequest {
		t.Fatalf("too big: %d", got)
	}
	if _, state := h.Take(); state != Waiting {
		t.Fatal("still waiting after the refusals")
	}
	good, _ := SealMessage(key, Message{Link: pairing, From: " " + strings.Repeat("é", 80) + " "})
	if got := post(t, port, "/pair-tv", good); got != http.StatusOK {
		t.Fatalf("the right key: %d", got)
	}
	m, state := h.Take()
	if state != Arrived || m.Link != pairing || len([]rune(m.From)) != maxFrom {
		t.Fatalf("%v %q %d", state, m.Link, len([]rune(m.From)))
	}
	if _, state := h.Take(); state != Closed {
		t.Fatal("taken twice")
	}
	time.Sleep(400 * time.Millisecond)
	if _, err := net.DialTimeout("tcp", "127.0.0.1:"+port, time.Second); err == nil {
		t.Fatal("still listening after the pairing came")
	}
}

func TestHandoffRunsOut(t *testing.T) {
	h, err := Start("Test TV", addrs("10.0.2.16/24"), 100*time.Millisecond)
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(300 * time.Millisecond)
	if _, state := h.Take(); state != Closed {
		t.Fatalf("state %v", state)
	}
	_, port, _ := net.SplitHostPort(h.Address)
	if _, err := net.DialTimeout("tcp", "127.0.0.1:"+port, time.Second); err == nil {
		t.Fatal("still listening after running out")
	}
}

func TestNoHomeAddressNoHandoff(t *testing.T) {
	if _, err := Start("Test TV", addrs("127.0.0.1/8", "203.0.113.9/24"), time.Minute); err != ErrNoHomeAddress {
		t.Fatalf("err %v", err)
	}
}
