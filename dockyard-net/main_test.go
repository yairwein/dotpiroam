package main

import (
	"net/netip"
	"strings"
	"testing"
)

func TestDestinations(t *testing.T) {
	for _, s := range strings.Fields("0.0.0.0 127.0.0.1 10.1.2.3 100.64.0.1 100.127.255.255 172.16.2.1 172.31.255.255 192.168.0.1 169.254.169.254 198.19.0.2 224.0.0.1 255.255.255.255 ::1 ::ffff:192.168.1.1 fd00::1 fe80::1") {
		if public(netip.MustParseAddr(s)) {
			t.Fatal(s)
		}
	}
	for _, s := range strings.Fields("1.1.1.1 8.8.8.8 9.9.9.9") {
		if !public(netip.MustParseAddr(s)) {
			t.Fatal(s)
		}
	}
}
