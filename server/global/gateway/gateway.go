package gateway

import (
	"errors"
	"fmt"
	"net"
	"next-terminal/server/common/term"
	"os"
	"strconv"
	"sync"
	"time"

	"next-terminal/server/utils"

	"golang.org/x/crypto/ssh"
)

// Gateway 接入网关
type Gateway struct {
	ID         string // 接入网关ID
	IP         string
	Port       int
	Username   string
	Password   string
	PrivateKey string
	Passphrase string
	Connected  bool   // 是否已连接
	Message    string // 失败原因
	SshClient  *ssh.Client

	mutex   sync.Mutex
	tunnels map[string]*Tunnel
}

func (g *Gateway) OpenSshTunnel(id, ip string, port int) (exposedIP string, exposedPort int, err error) {
	g.mutex.Lock()
	defer g.mutex.Unlock()
	// 已有的网关连接可能早就断了（网关重启、被踢、空闲超时），Connected 仍是 true，
	// 之前就是复用这条死连接才一直卡住；用之前先探活，死了就丢掉重连。
	if g.Connected && g.SshClient != nil && !probeSsh(g.SshClient) {
		_ = g.SshClient.Close()
		g.SshClient = nil
		g.Connected = false
		g.Message = "网关连接已失效，重新连接"
	}
	if !g.Connected {
		sshClient, err := term.NewSshClient(g.IP, g.Port, g.Username, g.Password, g.PrivateKey, g.Passphrase)
		if err != nil {
			g.Connected = false
			g.Message = "接入网关不可用（" + net.JoinHostPort(g.IP, strconv.Itoa(g.Port)) + "）：" + err.Error()
			return "", 0, errors.New(g.Message)
		} else {
			g.Connected = true
			g.SshClient = sshClient
			g.Message = "使用中"
		}
	}

	// 先从网关试连一次目标：到不了就在这里返回明确的错误，而不是让终端干等
	probeConn, err := dialViaSsh(g.SshClient, net.JoinHostPort(ip, strconv.Itoa(port)), tunnelDialTimeout)
	if err != nil {
		return "", 0, fmt.Errorf("网关 %s:%d 已连接，但无法到达目标 %s:%d：%w", g.IP, g.Port, ip, port, err)
	}
	_ = probeConn.Close()

	localPort, err := utils.GetAvailablePort()
	if err != nil {
		return "", 0, err
	}

	hostname, err := os.Hostname()
	if err != nil {
		return "", 0, err
	}

	// debug
	//hostname = "0.0.0.0"

	localAddr := fmt.Sprintf("%s:%d", hostname, localPort)
	listener, err := net.Listen("tcp", localAddr)
	if err != nil {
		return "", 0, err
	}

	tunnel := &Tunnel{
		id:        id,
		localHost: hostname,
		//localHost:  "docker.for.mac.host.internal",
		localPort:  localPort,
		remoteHost: ip,
		remotePort: port,
		listener:   listener,
	}
	go tunnel.Open(g.SshClient)
	g.tunnels[tunnel.id] = tunnel

	return tunnel.localHost, tunnel.localPort, nil
}

// probeSsh 向网关发一个保活请求确认连接还活着，5 秒内没有回应就算失效
func probeSsh(client *ssh.Client) bool {
	done := make(chan bool, 1)
	go func() {
		_, _, err := client.SendRequest("keepalive@openssh.com", true, nil)
		done <- err == nil
	}()
	select {
	case ok := <-done:
		return ok
	case <-time.After(5 * time.Second):
		return false
	}
}

func (g *Gateway) CloseSshTunnel(id string) {
	g.mutex.Lock()
	defer g.mutex.Unlock()
	t := g.tunnels[id]
	if t != nil {
		t.Close()
		delete(g.tunnels, id)
	}

	if len(g.tunnels) == 0 {
		if g.SshClient != nil {
			_ = g.SshClient.Close()
		}
		g.Connected = false
		g.Message = "暂未使用"
	}
}

func (g *Gateway) Close() {
	for id := range g.tunnels {
		g.CloseSshTunnel(id)
	}
}
