package discover

import (
	"net"
	"strings"
	"testing"
	"time"
)

func TestLookCollectsEachAnswerOnce(t *testing.T) {
	// A stand-in for Reelhouse's answerer on this machine, asked twice (as a broadcast to two addresses would be).
	srv, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	questions := make(chan string, 4)
	go func() {
		buf := make([]byte, 256)
		for {
			n, from, err := srv.ReadFromUDP(buf)
			if err != nil {
				return
			}
			questions <- string(buf[:n])
			_, _ = srv.WriteToUDP([]byte(`{"reelhouse":1,"id":"abc","port":8484}`), from)
		}
	}()
	lo := net.IPv4(127, 0, 0, 1)
	got, err := Look([]net.IP{lo, lo}, srv.LocalAddr().(*net.UDPAddr).Port, 500*time.Millisecond)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].From != "127.0.0.1" || !strings.Contains(got[0].Text, `"id":"abc"`) {
		t.Fatalf("answers: %+v", got)
	}
	for i := 0; i < 2; i++ {
		if q := <-questions; q != Question {
			t.Fatalf("question %q", q)
		}
	}
}

func TestNoAnswerIsAnEmptyList(t *testing.T) {
	got, err := Look([]net.IP{net.IPv4(127, 0, 0, 1)}, 9, 200*time.Millisecond)
	if err != nil || got == nil || len(got) != 0 {
		t.Fatalf("got %v, %v", got, err)
	}
}

func TestBroadcastOf(t *testing.T) {
	_, n, _ := net.ParseCIDR("192.168.0.3/24")
	n.IP = net.IPv4(192, 168, 0, 3)
	if b := broadcastOf(n); !b.Equal(net.IPv4(192, 168, 0, 255)) {
		t.Fatalf("got %v", b)
	}
	if len(Targets()) < 1 || !Targets()[0].Equal(net.IPv4bcast) {
		t.Fatal("255.255.255.255 first")
	}
}
