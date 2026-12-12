// Package discover finds Reelhouse on the home network for the Vega app, whose JavaScript has no UDP: it sends the
// question server/remote/discovery.js answers as a broadcast and collects the answers as they are. The app reads
// them (vega/src/pairing/discovery.ts).
package discover

import (
	"errors"
	"net"
	"time"
)

const (
	Port     = 8484
	Question = "reelhouse-discover v1"
)

// Answer is one answer: the address it came from and what it said.
type Answer struct {
	From string `json:"from"`
	Text string `json:"text"`
}

// Targets are where to ask: everyone on the network, and each network's own broadcast address.
func Targets() []net.IP {
	out := []net.IP{net.IPv4bcast}
	ifaces, err := net.Interfaces()
	if err != nil {
		return out
	}
	for _, ifc := range ifaces {
		if ifc.Flags&net.FlagUp == 0 || ifc.Flags&net.FlagLoopback != 0 || ifc.Flags&net.FlagBroadcast == 0 {
			continue
		}
		addrs, err := ifc.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			if b := broadcastOf(a); b != nil && !contains(out, b) {
				out = append(out, b)
			}
		}
	}
	return out
}

func broadcastOf(a net.Addr) net.IP {
	n, ok := a.(*net.IPNet)
	if !ok {
		return nil
	}
	ip := n.IP.To4()
	mask := n.Mask
	if ip == nil {
		return nil
	}
	if len(mask) == net.IPv6len {
		mask = mask[12:]
	}
	if len(mask) != net.IPv4len {
		return nil
	}
	b := make(net.IP, net.IPv4len)
	for i := range b {
		b[i] = ip[i] | ^mask[i]
	}
	return b
}

func contains(list []net.IP, ip net.IP) bool {
	for _, x := range list {
		if x.Equal(ip) {
			return true
		}
	}
	return false
}

// Look asks at each target and collects the answers for wait, each (address, text) once, in the order they came.
func Look(targets []net.IP, port int, wait time.Duration) ([]Answer, error) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{})
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	for _, t := range targets {
		// One that can't be sent to (no route) doesn't stop the others.
		_, _ = conn.WriteToUDP([]byte(Question), &net.UDPAddr{IP: t, Port: port})
	}
	deadline := time.Now().Add(wait)
	if err := conn.SetReadDeadline(deadline); err != nil {
		return nil, err
	}
	out := []Answer{}
	seen := map[Answer]bool{}
	buf := make([]byte, 1024)
	for {
		n, from, err := conn.ReadFromUDP(buf)
		if err != nil {
			var ne net.Error
			if errors.As(err, &ne) && ne.Timeout() {
				break // the wait is over
			}
			// Some systems report a target that refused (an ICMP answer) here: keep listening for the others.
			if time.Now().After(deadline) {
				break
			}
			continue
		}
		a := Answer{From: from.IP.String(), Text: string(buf[:n])}
		if !seen[a] {
			seen[a] = true
			out = append(out, a)
		}
	}
	return out, nil
}
