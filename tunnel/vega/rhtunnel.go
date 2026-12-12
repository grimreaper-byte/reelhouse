// Command rhtunnel is the Vega OS app's end of the app tunnel: the Android app's tunnel (package rhtunnel in
// ../mobile, built there with gomobile) behind a small C interface, built with -buildmode=c-archive and linked into
// the Vega app's Turbo Module (vega/kepler/turbo-modules/RhTunnel.cpp). See tunnel/README.md.
//
// One tunnel at a time. Every call that answers gives JSON in memory the caller gives back with RhFree; a failure
// is {"error": "…"}.
package main

/*
#include <stdlib.h>
*/
import "C"

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"
	"time"
	"unsafe"

	rhtunnel "reelhouse/tunnel/mobile"
	"reelhouse/tunnel/vega/discover"
	"reelhouse/tunnel/vega/handoff"
)

var (
	mu      sync.Mutex
	current *rhtunnel.Tunnel
	// A stop asked for later (RhStopAfter): Vega pauses the app's JavaScript in the background, but not this.
	stopTimer *time.Timer
)

func cancelStopTimer() {
	if stopTimer != nil {
		stopTimer.Stop()
		stopTimer = nil
	}
}

// The answers are made in Go (the functions under each exported one, which the tests call) and handed over as C
// strings here.
func answer(v any) string {
	data, _ := json.Marshal(v)
	return string(data)
}

func failed(err error) string {
	return answer(map[string]string{"error": err.Error()})
}

func cs(s string) *C.char {
	return C.CString(s)
}

var errNotRunning = errors.New("the tunnel isn't running")

// RhGenerateKeyPair makes this device's own key pair: {"privateKey", "publicKey"}.
//
//export RhGenerateKeyPair
func RhGenerateKeyPair() *C.char {
	return cs(generateKeyPair())
}

func generateKeyPair() string {
	kp, err := rhtunnel.GenerateKeyPair()
	if err != nil {
		return failed(err)
	}
	return answer(map[string]string{"privateKey": kp.PrivateKey, "publicKey": kp.PublicKey})
}

// RhPublicKeyOf answers {"publicKey"} for a private key.
//
//export RhPublicKeyOf
func RhPublicKeyOf(privateKey *C.char) *C.char {
	return cs(publicKeyOf(C.GoString(privateKey)))
}

func publicKeyOf(privateKey string) string {
	pub, err := rhtunnel.PublicKeyOf(privateKey)
	if err != nil {
		return failed(err)
	}
	return answer(map[string]string{"publicKey": pub})
}

// RhStart brings the tunnel up from its JSON settings (as rhtunnel.Start takes them), stopping any tunnel already
// running, and answers {"proxyUrl"}: Reelhouse's local web address.
//
//export RhStart
func RhStart(configJSON *C.char) *C.char {
	return cs(start(C.GoString(configJSON)))
}

func start(configJSON string) string {
	mu.Lock()
	defer mu.Unlock()
	cancelStopTimer()
	if current != nil {
		current.Stop()
		current = nil
	}
	t, err := rhtunnel.Start(configJSON)
	if err != nil {
		return failed(err)
	}
	current = t
	return answer(map[string]string{"proxyUrl": t.ProxyURL()})
}

// RhSetEndpoint points the running tunnel at a new endpoint (host:port).
//
//export RhSetEndpoint
func RhSetEndpoint(endpoint *C.char) *C.char {
	return cs(setEndpoint(C.GoString(endpoint)))
}

func setEndpoint(endpoint string) string {
	// The name is looked up first, without mu: a slow or silent DNS server would otherwise hold up the calls the app
	// makes on its JavaScript thread (status every 2 s in Settings, stopAfter on leaving), freezing its screen.
	address, err := lookUp(endpoint)
	if err != nil {
		return failed(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if current == nil {
		return failed(errNotRunning)
	}
	if err := current.SetEndpoint(address); err != nil {
		return failed(err)
	}
	return answer(map[string]bool{"ok": true})
}

// lookUp is endpoint (host:port) with its name looked up, as the tunnel itself does it (rhtunnel's resolveEndpoint);
// one it can't split is left for the tunnel to refuse.
func lookUp(endpoint string) (string, error) {
	host, port, err := net.SplitHostPort(strings.TrimSpace(endpoint))
	if err != nil {
		return endpoint, nil
	}
	ep, err := net.ResolveUDPAddr("udp", net.JoinHostPort(host, port))
	if err != nil {
		return "", fmt.Errorf("can't find %s: %w", host, err)
	}
	return ep.String(), nil
}

// RhRebind opens a fresh UDP socket, for after the network changed.
//
//export RhRebind
func RhRebind() *C.char {
	return cs(rebind())
}

func rebind() string {
	mu.Lock()
	defer mu.Unlock()
	if current == nil {
		return failed(errNotRunning)
	}
	if err := current.Rebind(); err != nil {
		return failed(err)
	}
	return answer(map[string]bool{"ok": true})
}

// RhStatus answers the running tunnel's status (rhtunnel's Status plus "running": true), or {"running": false}.
//
//export RhStatus
func RhStatus() *C.char {
	return cs(status())
}

func status() string {
	mu.Lock()
	defer mu.Unlock()
	if current == nil {
		return answer(map[string]bool{"running": false})
	}
	var status map[string]any
	if err := json.Unmarshal([]byte(current.Status()), &status); err != nil {
		return failed(err)
	}
	status["running"] = true
	return answer(status)
}

// RhStop closes the tunnel and its local web address, if one is running.
//
//export RhStop
func RhStop() {
	stop()
}

func stop() {
	mu.Lock()
	defer mu.Unlock()
	cancelStopTimer()
	if current != nil {
		current.Stop()
		current = nil
	}
}

// RhStopAfter stops the running tunnel after ms milliseconds (the app left the screen), unless asked again first;
// a negative ms only calls off a stop asked for before (the app came back). Only the tunnel running now is stopped:
// one started meanwhile isn't.
//
//export RhStopAfter
func RhStopAfter(ms C.longlong) {
	stopAfter(int64(ms))
}

func stopAfter(ms int64) {
	mu.Lock()
	defer mu.Unlock()
	cancelStopTimer()
	if ms < 0 || current == nil {
		return
	}
	t := current
	var timer *time.Timer
	timer = time.AfterFunc(time.Duration(ms)*time.Millisecond, func() {
		mu.Lock()
		defer mu.Unlock()
		if stopTimer != timer || current != t {
			return
		}
		stopTimer = nil
		current.Stop()
		current = nil
	})
	stopTimer = timer
}

// RhDiscover looks for Reelhouse on the home network for waitMs milliseconds (discover.Look): [{"from", "text"}],
// the answers as they came. Vega's JavaScript has no UDP of its own.
//
//export RhDiscover
func RhDiscover(waitMs C.longlong) *C.char {
	return cs(lookAround(int64(waitMs)))
}

func lookAround(waitMs int64) string {
	found, err := discover.Look(discover.Targets(), discover.Port, time.Duration(waitMs)*time.Millisecond)
	if err != nil {
		return failed(err)
	}
	return answer(found)
}

var (
	handoffMu sync.Mutex
	// The QR code's listener while "Pair with your phone (away from home)" shows (handoff), one at a time.
	handoffNow *handoff.Handoff
)

// RhHandoffStart listens on the home network for a phone's pairing (stopping one already listening) and answers what
// the TV shows: {"address" (where the phone sends), "qr" (the code's rows, '1' dark), "expiresInMs"}. Its key stays
// here, in the QR code only. {"error"} when the TV has no address on a home network.
//
//export RhHandoffStart
func RhHandoffStart(name *C.char) *C.char {
	return cs(handoffStart(C.GoString(name)))
}

func handoffStart(name string) string {
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return failed(err)
	}
	handoffMu.Lock()
	defer handoffMu.Unlock()
	if handoffNow != nil {
		handoffNow.Close()
		handoffNow = nil
	}
	h, err := handoff.Start(name, addrs, handoff.Lifetime)
	if err != nil {
		return failed(err)
	}
	rows, err := handoff.QR(h.Link)
	if err != nil {
		h.Close()
		return failed(err)
	}
	handoffNow = h
	return answer(map[string]any{"address": h.Address, "qr": rows, "expiresInMs": handoff.Lifetime.Milliseconds()})
}

// RhHandoffTake is where the handoff is: {"state": "waiting"}, {"state": "arrived", "link", "from"} (once; the
// listener has stopped), or {"state": "closed"} (it ran out, or there's none).
//
//export RhHandoffTake
func RhHandoffTake() *C.char {
	return cs(handoffTake())
}

func handoffTake() string {
	handoffMu.Lock()
	defer handoffMu.Unlock()
	if handoffNow == nil {
		return answer(map[string]string{"state": "closed"})
	}
	m, state := handoffNow.Take()
	switch state {
	case handoff.Arrived:
		handoffNow.Close()
		handoffNow = nil
		return answer(map[string]string{"state": "arrived", "link": m.Link, "from": m.From})
	case handoff.Closed:
		handoffNow = nil
		return answer(map[string]string{"state": "closed"})
	}
	return answer(map[string]string{"state": "waiting"})
}

// RhHandoffStop stops listening (leaving the screen, or a new code).
//
//export RhHandoffStop
func RhHandoffStop() {
	handoffStop()
}

func handoffStop() {
	handoffMu.Lock()
	defer handoffMu.Unlock()
	if handoffNow != nil {
		handoffNow.Close()
		handoffNow = nil
	}
}

// RhFree gives back an answer's memory.
//
//export RhFree
func RhFree(p *C.char) {
	C.free(unsafe.Pointer(p))
}

func main() {}
