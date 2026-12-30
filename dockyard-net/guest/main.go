package main

import (
	"encoding/binary"
	"github.com/vishvananda/netlink"
	"golang.org/x/sys/unix"
	"io"
	"log"
	"net"
	"os"
)

func check(e error) {
	if e != nil {
		log.Fatal(e)
	}
}
func main() {
	check(os.WriteFile("/etc/resolv.conf", []byte("nameserver 1.1.1.1\nnameserver 1.0.0.1\noptions timeout:2 attempts:2\n"), 0644))
	f, e := os.OpenFile("/dev/net/tun", os.O_RDWR, 0)
	check(e)
	defer f.Close()
	req, e := unix.NewIfreq("docknet")
	check(e)
	req.SetUint16(unix.IFF_TUN | unix.IFF_NO_PI)
	check(unix.IoctlIfreq(int(f.Fd()), unix.TUNSETIFF, req))
	l, e := netlink.LinkByName("docknet")
	check(e)
	check(netlink.LinkSetMTU(l, 1400))
	addr, e := netlink.ParseAddr("192.0.2.2/32")
	check(e)
	check(netlink.AddrAdd(l, addr))
	check(netlink.LinkSetUp(l))
	_, all, _ := net.ParseCIDR("0.0.0.0/0")
	check(netlink.RouteAdd(&netlink.Route{LinkIndex: l.Attrs().Index, Dst: all, Scope: netlink.SCOPE_LINK}))
	go func() {
		buf := make([]byte, 65538)
		for {
			n, e := f.Read(buf[2:])
			check(e)
			binary.BigEndian.PutUint16(buf, uint16(n))
			_, e = os.Stdout.Write(buf[:n+2])
			check(e)
		}
	}()
	var n uint16
	buf := make([]byte, 65536)
	for {
		if binary.Read(os.Stdin, binary.BigEndian, &n) != nil {
			return
		}
		_, e := io.ReadFull(os.Stdin, buf[:n])
		check(e)
		_, e = f.Write(buf[:n])
		check(e)
	}
}
