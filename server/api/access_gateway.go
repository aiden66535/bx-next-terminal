package api

import (
	"context"
	"fmt"
	"next-terminal/server/common"
	"next-terminal/server/common/maps"
	"strconv"
	"strings"

	"next-terminal/server/global/gateway"
	"next-terminal/server/model"
	"next-terminal/server/repository"
	"next-terminal/server/service"
	"next-terminal/server/utils"

	"github.com/labstack/echo/v4"
)

type AccessGatewayApi struct{}

// accessGatewayRequest 在网关字段之外多接收一个 fromAssetId：
// 指定后由服务端直接从该资产复制主机、端口和凭据，凭据不经过浏览器。
type accessGatewayRequest struct {
	model.AccessGateway
	FromAssetId string `json:"fromAssetId"`
}

// applyAssetToGateway 把资产（或资产引用的授权凭证）的连接信息复制进网关。
// 请求里已经填写的 ip / 端口 / 用户名 / 名称优先，没填的才用资产的；凭据一律取自资产。
func applyAssetToGateway(item *model.AccessGateway, assetId string) error {
	asset, err := service.AssetService.FindByIdAndDecrypt(context.TODO(), assetId)
	if err != nil {
		return err
	}
	if asset.Protocol != "ssh" {
		return fmt.Errorf("只能选择 SSH 协议的资产作为网关")
	}
	username, password, privateKey, passphrase := asset.Username, asset.Password, asset.PrivateKey, asset.Passphrase
	accountType := "password"
	if asset.AccountType == "credential" {
		credential, err := service.CredentialService.FindByIdAndDecrypt(context.TODO(), asset.CredentialId)
		if err != nil {
			return fmt.Errorf("资产引用的授权凭证不存在：%w", err)
		}
		username, password, privateKey, passphrase = credential.Username, credential.Password, credential.PrivateKey, credential.Passphrase
		if credential.Type == "private-key" {
			accountType = "private-key"
		}
	} else if privateKey != "" && privateKey != "-" {
		accountType = "private-key"
	}
	if accountType == "password" {
		privateKey, passphrase = "", ""
	}
	if item.Name == "" {
		item.Name = asset.Name
	}
	if item.IP == "" {
		item.IP = asset.IP
	}
	if item.Port == 0 {
		item.Port = asset.Port
	}
	if item.Username == "" {
		item.Username = username
	}
	item.AccountType = accountType
	item.Password, item.PrivateKey, item.Passphrase = password, privateKey, passphrase
	return nil
}

func (api AccessGatewayApi) AccessGatewayCreateEndpoint(c echo.Context) error {
	var req accessGatewayRequest
	if err := c.Bind(&req); err != nil {
		return err
	}
	item := req.AccessGateway
	if req.FromAssetId != "" {
		if err := applyAssetToGateway(&item, req.FromAssetId); err != nil {
			return Fail(c, -1, err.Error())
		}
	}

	item.ID = utils.UUID()
	item.Created = common.NowJsonTime()

	if err := repository.GatewayRepository.Create(context.TODO(), &item); err != nil {
		return err
	}
	// 连接网关
	service.GatewayService.ReLoad(&item)
	return Success(c, "")
}

func (api AccessGatewayApi) AccessGatewayAllEndpoint(c echo.Context) error {
	gateways, err := repository.GatewayRepository.FindAll(context.TODO())
	if err != nil {
		return err
	}
	items := make([]maps.Map, len(gateways))
	for i, e := range gateways {
		items[i] = maps.Map{
			"id":   e.ID,
			"name": e.Name,
		}
	}
	return Success(c, items)
}

func (api AccessGatewayApi) AccessGatewayPagingEndpoint(c echo.Context) error {
	pageIndex, _ := strconv.Atoi(c.QueryParam("pageIndex"))
	pageSize, _ := strconv.Atoi(c.QueryParam("pageSize"))
	ip := c.QueryParam("ip")
	name := c.QueryParam("name")

	order := c.QueryParam("order")
	field := c.QueryParam("field")

	items, total, err := repository.GatewayRepository.Find(context.TODO(), pageIndex, pageSize, ip, name, order, field)
	if err != nil {
		return err
	}
	for i := 0; i < len(items); i++ {
		g := gateway.GlobalGatewayManager.GetById(items[i].ID)
		if g != nil {
			items[i].Connected = g.Connected
			items[i].Message = g.Message
		}
	}

	return Success(c, maps.Map{
		"total": total,
		"items": items,
	})
}

func (api AccessGatewayApi) AccessGatewayUpdateEndpoint(c echo.Context) error {
	id := c.Param("id")

	var req accessGatewayRequest
	if err := c.Bind(&req); err != nil {
		return err
	}
	item := req.AccessGateway
	if req.FromAssetId != "" {
		if err := applyAssetToGateway(&item, req.FromAssetId); err != nil {
			return Fail(c, -1, err.Error())
		}
	}

	if err := repository.GatewayRepository.UpdateById(context.TODO(), &item, id); err != nil {
		return err
	}
	// 网关被编辑过（可能换了机器或重装），清掉记录的主机密钥，下次连接重新信任
	_ = repository.GatewayRepository.SetHostKey(context.TODO(), id, "")
	service.GatewayService.ReLoad(&item)
	return Success(c, nil)
}

func (api AccessGatewayApi) AccessGatewayDeleteEndpoint(c echo.Context) error {
	ids := c.Param("id")
	split := strings.Split(ids, ",")
	for i := range split {
		id := split[i]
		if err := repository.GatewayRepository.DeleteById(context.TODO(), id); err != nil {
			return err
		}
		service.GatewayService.DisconnectById(id)
	}
	return Success(c, nil)
}

func (api AccessGatewayApi) AccessGatewayGetEndpoint(c echo.Context) error {
	id := c.Param("id")

	item, err := repository.GatewayRepository.FindById(context.TODO(), id)
	if err != nil {
		return err
	}

	return Success(c, item)
}
