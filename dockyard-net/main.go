package main

import (
	"context"
	"encoding/binary"
	"gvisor.dev/gvisor/pkg/buffer"
	"gvisor.dev/gvisor/pkg/tcpip"
	"gvisor.dev/gvisor/pkg/tcpip/adapters/gonet"
	"gvisor.dev/gvisor/pkg/tcpip/header"
	"gvisor.dev/gvisor/pkg/tcpip/link/channel"
	"gvisor.dev/gvisor/pkg/tcpip/network/ipv4"
	"gvisor.dev/gvisor/pkg/tcpip/stack"
	"gvisor.dev/gvisor/pkg/tcpip/transport/tcp"
	"gvisor.dev/gvisor/pkg/tcpip/transport/udp"
	"gvisor.dev/gvisor/pkg/waiter"
	"io"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"runtime/debug"
	"strconv"
	"strings"
	"time"
)

var deny []netip.Prefix

func init() {
	for _, s := range strings.Fields("0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.0.2.0/24 192.31.196.0/24 192.52.193.0/24 192.88.99.0/24 192.168.0.0/16 192.175.48.0/24 198.18.0.0/15 198.51.100.0/24 203.0.113.0/24 224.0.0.0/3") {
		deny = append(deny, netip.MustParsePrefix(s))
	}
}
func public(ip netip.Addr) bool {
	if !ip.Is4() || !ip.IsGlobalUnicast() {
		return false
	}
	for _, p := range deny {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}
func route(ip string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	b, e := exec.CommandContext(ctx, "/sbin/route", "-n", "get", ip).Output()
	if e != nil {
		return ""
	}
	f := strings.Fields(string(b))
	var gw, nic string
	for i := 1; i < len(f); i++ {
		switch f[i-1] {
		case "gateway:":
			gw = f[i]
		case "interface:":
			nic = f[i]
		}
	}
	if net.ParseIP(gw) == nil || !strings.HasPrefix(nic, "en") {
		return ""
	}
	return gw + " " + nic
}

var slots = make(chan struct{}, 160)
var starting = make(chan struct{}, 10)

func dial(id stack.TransportEndpointID, proto string) net.Conn {
	ip := netip.AddrFrom4(id.LocalAddress.As4())
	if !public(ip) || id.LocalPort == 0 {
		return nil
	}
	select {
	case starting <- struct{}{}:
		defer func() { <-starting }()
	default:
		return nil
	}
	addrs, e := net.InterfaceAddrs()
	if e != nil {
		return nil
	}
	{
		for _, a := range addrs {
			if n, ok := a.(*net.IPNet); ok && n.Contains(net.IP(ip.AsSlice())) {
				return nil
			}
		}
		r := route(ip.String())
		if r == "" || r != route("default") {
			return nil
		}
	}
	conn, e := net.DialTimeout(proto, net.JoinHostPort(ip.String(), strconv.Itoa(int(id.LocalPort))), 9*time.Second)
	if e != nil {
		return nil
	}
	return conn
}
func pump(a, b net.Conn, ttl time.Duration) {
	defer a.Close()
	defer b.Close()
	done := make(chan bool, 2)
	copyOne := func(dst, src net.Conn) {
		buf := make([]byte, 65536)
		for {
			src.SetReadDeadline(time.Now().Add(ttl))
			n, e := src.Read(buf)
			if n > 0 {
				dst.SetWriteDeadline(time.Now().Add(ttl))
				if _, err := dst.Write(buf[:n]); err != nil {
					break
				}
			}
			if e != nil {
				break
			}
		}
		if half, ok := dst.(interface{ CloseWrite() error }); ok {
			half.CloseWrite()
		}
		done <- true
	}
	go copyOne(a, b)
	go copyOne(b, a)
	<-done
	select {
	case <-done:
	case <-time.After(4 * time.Second):
	}
}
func main() {
	debug.SetMemoryLimit(192 << 20)
	nic := channel.New(512, 1400, "")
	s := stack.New(stack.Options{NetworkProtocols: []stack.NetworkProtocolFactory{ipv4.NewProtocol}, TransportProtocols: []stack.TransportProtocolFactory{tcp.NewProtocol, udp.NewProtocol}})
	defer s.Close()
	tf := tcp.NewForwarder(s, 0, 128, func(r *tcp.ForwarderRequest) {
		select {
		case slots <- struct{}{}:
		default:
			r.Complete(true)
			return
		}
		id := r.ID()
		out := dial(id, "tcp4")
		if out == nil {
			<-slots
			r.Complete(true)
			return
		}
		var w waiter.Queue
		ep, e := r.CreateEndpoint(&w)
		r.Complete(e != nil)
		if e != nil {
			if out != nil {
				out.Close()
			}
			<-slots
			return
		}
		go func() {
			defer func() { <-slots }()
			in := gonet.NewTCPConn(&w, ep)
			pump(in, out, 30*time.Minute)
		}()
	})
	s.SetTransportProtocolHandler(tcp.ProtocolNumber, tf.HandlePacket)
	uf := udp.NewForwarder(s, func(r *udp.ForwarderRequest) bool {
		select {
		case slots <- struct{}{}:
		default:
			return false
		}
		var w waiter.Queue
		id := r.ID()
		ep, e := r.CreateEndpoint(&w)
		if e != nil {
			<-slots
			return false
		}
		go func() {
			defer func() { <-slots }()
			in := gonet.NewUDPConn(&w, ep)
			out := dial(id, "udp4")
			if out == nil {
				in.Close()
				return
			}
			pump(in, out, 40*time.Second)
		}()
		return true
	})
	s.SetTransportProtocolHandler(udp.ProtocolNumber, uf.HandlePacket)
	if s.CreateNIC(1, nic) != nil || s.SetPromiscuousMode(1, true) != nil || s.SetSpoofing(1, true) != nil {
		os.Exit(1)
	}
	s.SetRouteTable([]tcpip.Route{{Destination: header.IPv4EmptySubnet, NIC: 1}})
	go func() {
		for {
			p := nic.ReadContext(context.Background())
			if p == nil {
				return
			}
			v := p.ToView()
			p.DecRef()
			b := v.AsSlice()
			binary.Write(os.Stdout, binary.BigEndian, uint16(len(b)))
			os.Stdout.Write(b)
			v.Release()
		}
	}()
	var n uint16
	for {
		if binary.Read(os.Stdin, binary.BigEndian, &n) != nil || n > 1400 {
			return
		}
		b := make([]byte, n)
		if _, e := io.ReadFull(os.Stdin, b); e != nil {
			return
		}
		if n < 20 || b[0]>>4 != 4 || !(b[9] == 6 || b[9] == 17) || [4]byte(b[12:16]) != [4]byte{192, 0, 2, 2} {
			continue
		}
		dst := netip.AddrFrom4([4]byte(b[16:20]))
		if !public(dst) {
			continue
		}
		p := stack.NewPacketBuffer(stack.PacketBufferOptions{Payload: buffer.MakeWithData(b)})
		nic.InjectInbound(ipv4.ProtocolNumber, p)
		p.DecRef()
	}
}
