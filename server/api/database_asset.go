package api

import (
	"context"
	"encoding/base64"
	"net"
	"strconv"
	"strings"
	"time"

	"next-terminal/server/common"
	"next-terminal/server/common/maps"
	"next-terminal/server/config"
	"next-terminal/server/model"
	"next-terminal/server/repository"
	"next-terminal/server/utils"

	"github.com/labstack/echo/v4"
)

type DatabaseAssetApi struct{}

var dbTypes = map[string]int{"mysql": 3306, "postgresql": 5432, "sqlserver": 1433, "oracle": 1521, "mongodb": 27017, "redis": 6379}

func encryptDbPassword(plain string) (string, error) {
	if plain == "" || plain == "-" {
		return plain, nil
	}
	encrypted, err := utils.AesEncryptCBC([]byte(plain), config.GlobalCfg.EncryptionPassword)
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(encrypted), nil
}

func validateDatabaseAsset(item *model.DatabaseAsset) (string, bool) {
	item.Name = strings.TrimSpace(item.Name)
	item.Host = strings.TrimSpace(item.Host)
	if item.Name == "" {
		return "名称不能为空", false
	}
	if _, ok := dbTypes[item.DbType]; !ok {
		return "不支持的数据库类型", false
	}
	if item.Host == "" {
		return "主机不能为空", false
	}
	if item.Port <= 0 || item.Port > 65535 {
		return "端口不合法", false
	}
	return "", true
}

func (api DatabaseAssetApi) DatabaseAssetCreateEndpoint(c echo.Context) error {
	var item model.DatabaseAsset
	if err := c.Bind(&item); err != nil {
		return err
	}
	if msg, ok := validateDatabaseAsset(&item); !ok {
		return Fail(c, -1, msg)
	}
	password, err := encryptDbPassword(item.Password)
	if err != nil {
		return err
	}
	account, _ := GetCurrentAccount(c)
	item.Password = password
	item.Owner = account.ID
	item.ID = utils.UUID()
	item.Created = common.NowJsonTime()

	if err := repository.DatabaseAssetRepository.Create(context.TODO(), &item); err != nil {
		return err
	}
	created := item
	go checkDatabaseAsset(&created)
	item.Password = ""
	return Success(c, item)
}

func (api DatabaseAssetApi) DatabaseAssetPagingEndpoint(c echo.Context) error {
	pageIndex, _ := strconv.Atoi(c.QueryParam("pageIndex"))
	pageSize, _ := strconv.Atoi(c.QueryParam("pageSize"))
	if pageIndex < 1 {
		pageIndex = 1
	}
	if pageSize < 1 {
		pageSize = 10
	}
	items, total, err := repository.DatabaseAssetRepository.Find(context.TODO(), pageIndex, pageSize,
		c.QueryParam("keyword"), c.QueryParam("dbType"), c.QueryParam("order"), c.QueryParam("field"))
	if err != nil {
		return err
	}
	return Success(c, maps.Map{
		"total": total,
		"items": items,
	})
}

func (api DatabaseAssetApi) DatabaseAssetGetEndpoint(c echo.Context) error {
	item, err := repository.DatabaseAssetRepository.FindById(context.TODO(), c.Param("id"))
	if err != nil {
		return err
	}
	// 密码不回传，前端留空表示不修改
	item.Password = ""
	return Success(c, item)
}

func (api DatabaseAssetApi) DatabaseAssetUpdateEndpoint(c echo.Context) error {
	id := c.Param("id")
	var item model.DatabaseAsset
	if err := c.Bind(&item); err != nil {
		return err
	}
	if msg, ok := validateDatabaseAsset(&item); !ok {
		return Fail(c, -1, msg)
	}
	values := map[string]interface{}{
		"name":              item.Name,
		"db_type":           item.DbType,
		"host":              item.Host,
		"port":              item.Port,
		"username":          item.Username,
		"database_name":     item.DatabaseName,
		"access_gateway_id": item.AccessGatewayId,
		"tags":              item.Tags,
		"description":       item.Description,
	}
	if item.Password != "" {
		password, err := encryptDbPassword(item.Password)
		if err != nil {
			return err
		}
		values["password"] = password
	}
	if err := repository.DatabaseAssetRepository.UpdateById(context.TODO(), values, id); err != nil {
		return err
	}
	if updated, err := repository.DatabaseAssetRepository.FindById(context.TODO(), id); err == nil {
		go checkDatabaseAsset(&updated)
	}
	return Success(c, nil)
}

func (api DatabaseAssetApi) DatabaseAssetDeleteEndpoint(c echo.Context) error {
	for _, id := range strings.Split(c.Param("id"), ",") {
		if err := repository.DatabaseAssetRepository.DeleteById(context.TODO(), id); err != nil {
			return err
		}
	}
	return Success(c, nil)
}

// DatabaseAssetTestEndpoint 测试连接：仅做 TCP 连通性检查（直连）
func (api DatabaseAssetApi) DatabaseAssetTestEndpoint(c echo.Context) error {
	var item model.DatabaseAsset
	if err := c.Bind(&item); err != nil {
		return err
	}
	if item.Host == "" || item.Port <= 0 || item.Port > 65535 {
		return Fail(c, -1, "主机或端口不合法")
	}
	target := net.JoinHostPort(item.Host, strconv.Itoa(item.Port))
	if item.AccessGatewayId != "" {
		client, err := dialGateway(item.AccessGatewayId)
		if err != nil {
			return Fail(c, -1, err.Error())
		}
		conn, err := client.Dial("tcp", target)
		if err != nil {
			return Fail(c, -1, "经网关连接失败："+err.Error())
		}
		_ = conn.Close()
		return Success(c, nil)
	}
	conn, err := net.DialTimeout("tcp", target, 5*time.Second)
	if err != nil {
		return Fail(c, -1, "连接失败："+err.Error())
	}
	_ = conn.Close()
	return Success(c, nil)
}
