package gateway

import (
	"fmt"
	"io"
	"net"
	"sync"
	"time"

	"next-terminal/server/log"

	"golang.org/x/crypto/ssh"
)

type Tunnel struct {
	id         string // 唯一标识
	localHost  string // 本地监听地址
	localPort  int    // 本地端口
	remoteHost string // 远程连接地址
	remotePort int    // 远程端口
	listener   net.Listener

	mutex  sync.Mutex
	conns  map[net.Conn]struct{} // 还没关闭的本地连接和转发通道
	closed bool
}

func (r *Tunnel) Open(sshClient *ssh.Client) {

	for {
		localConn, err := r.listener.Accept()
		if err != nil {
			return
		}
		if !r.track(localConn) {
			return
		}

		remoteAddr := fmt.Sprintf("%s:%d", r.remoteHost, r.remotePort)
		remoteConn, err := dialViaSsh(sshClient, remoteAddr, tunnelDialTimeout)
		if err != nil {
			// 必须关掉已接受的本地连接，否则终端的 SSH 握手会一直等下去，既不报错也不结束
			r.release(localConn)
			log.Error("接入网关隧道转发失败 " + remoteAddr + "：" + err.Error())
			continue
		}
		// 拨号期间隧道可能已经被关闭，这时 track 会直接关掉刚建好的通道
		if !r.track(remoteConn) {
			return
		}

		// 任一方向结束就把两端都关掉，否则网关上的转发通道会一直占着句柄
		go r.pipe(localConn, remoteConn, localConn, remoteConn)
		go r.pipe(remoteConn, localConn, localConn, remoteConn)
	}
}

// track 登记连接；隧道已关闭时直接关掉它并返回 false
func (r *Tunnel) track(conn net.Conn) bool {
	r.mutex.Lock()
	defer r.mutex.Unlock()
	if r.closed {
		_ = conn.Close()
		return false
	}
	if r.conns == nil {
		r.conns = make(map[net.Conn]struct{})
	}
	r.conns[conn] = struct{}{}
	return true
}

// release 关闭并移除连接
func (r *Tunnel) release(conns ...net.Conn) {
	r.mutex.Lock()
	defer r.mutex.Unlock()
	for _, conn := range conns {
		if _, ok := r.conns[conn]; ok {
			delete(r.conns, conn)
			_ = conn.Close()
		}
	}
}

func (r *Tunnel) pipe(writer, reader, localConn, remoteConn net.Conn) {
	_, _ = io.Copy(writer, reader)
	r.release(localConn, remoteConn)
}

// tunnelDialTimeout 从网关去连目标的最长等待时间
const tunnelDialTimeout = 10 * time.Second

// dialViaSsh 通过 SSH 连接去拨 addr，带超时（sshClient.Dial 自身没有超时，目标不可达时会等到 TCP 超时才返回）
func dialViaSsh(sshClient *ssh.Client, addr string, timeout time.Duration) (net.Conn, error) {
	type result struct {
		conn net.Conn
		err  error
	}
	ch := make(chan result, 1)
	go func() {
		conn, err := sshClient.Dial("tcp", addr)
		ch <- result{conn, err}
	}()
	select {
	case res := <-ch:
		return res.conn, res.err
	case <-time.After(timeout):
		// 超时后若连接稍后才建立，要把它关掉，避免泄漏
		go func() {
			if res := <-ch; res.conn != nil {
				_ = res.conn.Close()
			}
		}()
		return nil, fmt.Errorf("从网关连接 %s 超时（%s）", addr, timeout)
	}
}

func (r *Tunnel) Close() {
	r.mutex.Lock()
	defer r.mutex.Unlock()
	r.closed = true
	for conn := range r.conns {
		_ = conn.Close()
	}
	r.conns = nil
	_ = r.listener.Close()
}
