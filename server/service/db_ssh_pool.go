package service

import (
	"context"
	"fmt"
	"net"
	"sync"
	"time"

	"next-terminal/server/common/term"
	"next-terminal/server/repository"

	"golang.org/x/crypto/ssh"
)

// 数据库资产经 SSH 网关访问时的连接池：
//   - 每个网关复用一条 SSH 长连接，空闲超过 dbSshIdleTimeout 才断开，避免每次查询都重新握手（跨国链路很慢，也容易暴露流量规律）。
//   - 首次连接记录网关的主机密钥指纹，之后不一致就拒绝，防止公网上有人冒充网关。

const (
	dbSshIdleTimeout = 5 * time.Minute
	dbSshDialTimeout = 15 * time.Second
	dbSshProbeTimout = 5 * time.Second
)

type dbSshEntry struct {
	mutex    sync.Mutex // 保证同一网关同一时间只有一个在建立连接
	client   *ssh.Client
	lastUsed time.Time
}

var (
	dbSshEntries sync.Map // gatewayId -> *dbSshEntry
	dbSshReaper  sync.Once
)

func getDbSshEntry(id string) *dbSshEntry {
	v, _ := dbSshEntries.LoadOrStore(id, &dbSshEntry{})
	return v.(*dbSshEntry)
}

// hostKeyCallback 首次信任（TOFU）：库里没有指纹就记录，有就必须一致
func dbSshHostKeyCallback(gatewayId string) ssh.HostKeyCallback {
	return func(hostname string, remote net.Addr, key ssh.PublicKey) error {
		fingerprint := ssh.FingerprintSHA256(key)
		gateway, err := repository.GatewayRepository.FindById(context.TODO(), gatewayId)
		if err != nil {
			return err
		}
		if gateway.HostKey == "" {
			return repository.GatewayRepository.SetHostKey(context.TODO(), gatewayId, fingerprint)
		}
		if gateway.HostKey != fingerprint {
			return fmt.Errorf("网关的 SSH 主机密钥与首次记录的不一致（记录：%s，当前：%s），可能存在中间人攻击；"+
				"如果网关确实重装过，请在「接入网关」里编辑并保存一次来重新信任", gateway.HostKey, fingerprint)
		}
		return nil
	}
}

func probeDbSsh(client *ssh.Client) bool {
	done := make(chan bool, 1)
	go func() {
		_, _, err := client.SendRequest("keepalive@openssh.com", true, nil)
		done <- err == nil
	}()
	select {
	case ok := <-done:
		return ok
	case <-time.After(dbSshProbeTimout):
		return false
	}
}

// GetDbSshClient 返回网关的 SSH 连接（复用已有的，失效则重建）。调用方不要 Close。
func (r gatewayService) GetDbSshClient(gatewayId string) (*ssh.Client, error) {
	dbSshReaper.Do(func() { go reapDbSsh() })

	e := getDbSshEntry(gatewayId)
	e.mutex.Lock()
	defer e.mutex.Unlock()

	if e.client != nil {
		if probeDbSsh(e.client) {
			e.lastUsed = time.Now()
			return e.client, nil
		}
		_ = e.client.Close()
		e.client = nil
	}

	g, err := r.GetGatewayById(gatewayId)
	if err != nil {
		return nil, fmt.Errorf("接入网关不存在：%w", err)
	}
	client, err := term.NewSshClientWithHostKey(g.IP, g.Port, g.Username, g.Password, g.PrivateKey, g.Passphrase,
		dbSshHostKeyCallback(gatewayId), dbSshDialTimeout)
	if err != nil {
		return nil, fmt.Errorf("接入网关不可用：%w", err)
	}
	e.client = client
	e.lastUsed = time.Now()
	return client, nil
}

// InvalidateDbSshClient 网关被修改或删除时丢弃连接，下次使用时按新配置重连
func InvalidateDbSshClient(gatewayId string) {
	if v, ok := dbSshEntries.Load(gatewayId); ok {
		e := v.(*dbSshEntry)
		e.mutex.Lock()
		if e.client != nil {
			_ = e.client.Close()
			e.client = nil
		}
		e.mutex.Unlock()
	}
}

func reapDbSsh() {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		dbSshEntries.Range(func(_, v interface{}) bool {
			e := v.(*dbSshEntry)
			if e.mutex.TryLock() {
				if e.client != nil && time.Since(e.lastUsed) > dbSshIdleTimeout {
					_ = e.client.Close()
					e.client = nil
				}
				e.mutex.Unlock()
			}
			return true
		})
	}
}
