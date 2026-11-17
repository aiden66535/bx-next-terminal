package gateway

import (
	"fmt"
	"io"
	"net"
	"time"

	"next-terminal/server/log"

	"golang.org/x/crypto/ssh"
)

type Tunnel struct {
	id                string // 唯一标识
	localHost         string // 本地监听地址
	localPort         int    // 本地端口
	remoteHost        string // 远程连接地址
	remotePort        int    // 远程端口
	listener          net.Listener
	localConnections  []net.Conn
	remoteConnections []net.Conn
}

func (r *Tunnel) Open(sshClient *ssh.Client) {

	for {
		localConn, err := r.listener.Accept()
		if err != nil {
			return
		}
		r.localConnections = append(r.localConnections, localConn)

		remoteAddr := fmt.Sprintf("%s:%d", r.remoteHost, r.remotePort)
		remoteConn, err := dialViaSsh(sshClient, remoteAddr, tunnelDialTimeout)
		if err != nil {
			// 必须关掉已接受的本地连接，否则终端的 SSH 握手会一直等下去，既不报错也不结束
			_ = localConn.Close()
			log.Error("接入网关隧道转发失败 " + remoteAddr + "：" + err.Error())
			continue
		}
		r.remoteConnections = append(r.remoteConnections, remoteConn)

		go copyConn(localConn, remoteConn)
		go copyConn(remoteConn, localConn)
	}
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
	for i := range r.localConnections {
		_ = r.localConnections[i].Close()
	}
	r.localConnections = nil
	for i := range r.remoteConnections {
		_ = r.remoteConnections[i].Close()
	}
	r.remoteConnections = nil
	_ = r.listener.Close()
}

func copyConn(writer, reader net.Conn) {
	_, _ = io.Copy(writer, reader)
}
