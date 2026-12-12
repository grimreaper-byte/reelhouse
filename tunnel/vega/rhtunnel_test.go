//go:build cgo

package main

// The Vega app calls status, stopAfter, stop and rebind on its JavaScript thread (the screen freezes while one
// waits); start and setEndpoint run on threads of their own and look a name up, which a slow or silent DNS server
// can make take many seconds. Built only with cgo (the Vega box: scripts/box.sh), as the package is.

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"strings"
	"testing"
	"time"

	rhtunnel "reelhouse/tunnel/mobile"
)

// slowDNS makes every name lookup take delay and then fail.
func slowDNS(t *testing.T, delay time.Duration) {
	t.Helper()
	old := net.DefaultResolver
	net.DefaultResolver = &net.Resolver{PreferGo: true, Dial: func(ctx context.Context, _, _ string) (net.Conn, error) {
		select {
		case <-time.After(delay):
		case <-ctx.Done():
		}
		return nil, errors.New("no DNS here")
	}}
	t.Cleanup(func() { net.DefaultResolver = old })
}

func settings(t *testing.T, endpoint string) string {
	t.Helper()
	device, err := rhtunnel.GenerateKeyPair()
	if err != nil {
		t.Fatal(err)
	}
	server, err := rhtunnel.GenerateKeyPair()
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(map[string]string{
		"privateKey": device.PrivateKey, "publicKey": server.PublicKey, "endpoint": endpoint,
		"address": "10.78.0.9", "url": "http://10.78.0.1",
	})
	return string(data)
}

func startForTest(t *testing.T) {
	t.Helper()
	if s := start(settings(t, "127.0.0.1:51820")); !strings.Contains(s, "proxyUrl") {
		t.Fatalf("start answered %s", s)
	}
	t.Cleanup(stop)
}

// quick fails when call took longer than a moment.
func quick(t *testing.T, what string, call func()) {
	t.Helper()
	began := time.Now()
	call()
	if took := time.Since(began); took > 300*time.Millisecond {
		t.Errorf("%s waited %v for another call's name lookup", what, took.Round(time.Millisecond))
	}
}

func TestTheJavaScriptThreadsCallsDontWaitForSetEndpointsLookup(t *testing.T) {
	startForTest(t)
	slowDNS(t, 600*time.Millisecond)
	done := make(chan string)
	go func() { done <- setEndpoint("reelhouse.example.com:51820") }()
	time.Sleep(100 * time.Millisecond) // setEndpoint is looking the name up

	quick(t, "status", func() { status() })
	quick(t, "stopAfter", func() { stopAfter(-1) })
	quick(t, "rebind", func() { rebind() })

	if s := <-done; !strings.Contains(s, "can't find reelhouse.example.com") {
		t.Errorf("setEndpoint answered %s", s)
	}
	if s := status(); !strings.Contains(s, `"running":true`) {
		t.Errorf("the tunnel should still run on its old endpoint: %s", s)
	}
}

func TestSetEndpointWithAnAddressNeedsNoLookup(t *testing.T) {
	startForTest(t)
	slowDNS(t, 2*time.Second)
	var s string
	quick(t, "setEndpoint", func() { s = setEndpoint("127.0.0.2:51821") })
	if s != `{"ok":true}` {
		t.Errorf("setEndpoint answered %s", s)
	}
	if st := status(); !strings.Contains(st, "127.0.0.2:51821") {
		t.Errorf("status should show the new endpoint: %s", st)
	}
}

func TestSetEndpointWithoutATunnel(t *testing.T) {
	stop()
	if s := setEndpoint("127.0.0.2:51821"); !strings.Contains(s, "isn't running") {
		t.Errorf("setEndpoint answered %s", s)
	}
}
