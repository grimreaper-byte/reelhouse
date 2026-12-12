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
	"sync"
	"time"
	"unsafe"

	rhtunnel "reelhouse/tunnel/mobile"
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

func answer(v any) *C.char {
	data, _ := json.Marshal(v)
	return C.CString(string(data))
}

func failed(err error) *C.char {
	return answer(map[string]string{"error": err.Error()})
}

var errNotRunning = errors.New("the tunnel isn't running")

// RhGenerateKeyPair makes this device's own key pair: {"privateKey", "publicKey"}.
//
//export RhGenerateKeyPair
func RhGenerateKeyPair() *C.char {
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
	pub, err := rhtunnel.PublicKeyOf(C.GoString(privateKey))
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
	mu.Lock()
	defer mu.Unlock()
	cancelStopTimer()
	if current != nil {
		current.Stop()
		current = nil
	}
	t, err := rhtunnel.Start(C.GoString(configJSON))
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
	mu.Lock()
	defer mu.Unlock()
	if current == nil {
		return failed(errNotRunning)
	}
	if err := current.SetEndpoint(C.GoString(endpoint)); err != nil {
		return failed(err)
	}
	return answer(map[string]bool{"ok": true})
}

// RhRebind opens a fresh UDP socket, for after the network changed.
//
//export RhRebind
func RhRebind() *C.char {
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

// RhFree gives back an answer's memory.
//
//export RhFree
func RhFree(p *C.char) {
	C.free(unsafe.Pointer(p))
}

func main() {}
