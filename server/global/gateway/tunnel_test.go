package gateway

import (
	"crypto/ed25519"
	"crypto/rand"
	"net"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"
)

// newForwardServer 起一个只处理 direct-tcpip 的 SSH 服务，返回客户端和当前未关闭的通道数
func newForwardServer(t *testing.T, delay time.Duration) (*ssh.Client, *int32, *int32) {
	_, key, _ := ed25519.GenerateKey(rand.Reader)
	signer, err := ssh.NewSignerFromKey(key)
	if err != nil {
		t.Fatal(err)
	}
	config := &ssh.ServerConfig{NoClientAuth: true}
	config.AddHostKey(signer)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	var open, total int32
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		_, channels, requests, err := ssh.NewServerConn(conn, config)
		if err != nil {
			return
		}
		go ssh.DiscardRequests(requests)
		for newChannel := range channels {
			go func(newChannel ssh.NewChannel) {
				time.Sleep(delay)
				channel, reqs, err := newChannel.Accept()
				if err != nil {
					return
				}
				atomic.AddInt32(&open, 1)
				atomic.AddInt32(&total, 1)
				go func() {
					buf := make([]byte, 64)
					for {
						if _, err := channel.Read(buf); err != nil {
							_ = channel.Close()
							return
						}
					}
				}()
				for range reqs {
				}
				// reqs 只有在对端关闭通道后才会结束
				atomic.AddInt32(&open, -1)
			}(newChannel)
		}
	}()
	client, err := ssh.Dial("tcp", listener.Addr().String(), &ssh.ClientConfig{User: "t", HostKeyCallback: ssh.InsecureIgnoreHostKey()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = client.Close(); _ = listener.Close() })
	return client, &open, &total
}

func openTunnel(t *testing.T, client *ssh.Client) (*Tunnel, net.Conn) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	tunnel := &Tunnel{remoteHost: "target", remotePort: 22, listener: listener}
	go tunnel.Open(client)
	conn, err := net.Dial("tcp", listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	return tunnel, conn
}

func assertReleased(t *testing.T, open, total *int32) {
	deadline := time.Now().Add(3 * time.Second)
	for atomic.LoadInt32(total) == 0 || atomic.LoadInt32(open) != 0 {
		if time.Now().After(deadline) {
			t.Fatalf("通道没有释放：open=%d total=%d", atomic.LoadInt32(open), atomic.LoadInt32(total))
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// 存活检测：本地一连上就关隧道，此时通往目标的通道还没建好
func TestTunnelClosedWhileDialing(t *testing.T) {
	client, open, total := newForwardServer(t, 200*time.Millisecond)
	tunnel, conn := openTunnel(t, client)
	time.Sleep(50 * time.Millisecond)
	_ = conn.Close()
	tunnel.Close()
	assertReleased(t, open, total)
}

// 终端断开但隧道还在：通道也应释放
func TestTunnelLocalDisconnect(t *testing.T) {
	client, open, total := newForwardServer(t, 0)
	tunnel, conn := openTunnel(t, client)
	defer tunnel.Close()
	time.Sleep(100 * time.Millisecond)
	_ = conn.Close()
	assertReleased(t, open, total)
}
