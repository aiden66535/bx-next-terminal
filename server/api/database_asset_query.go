package api

import (
	"context"
	"database/sql"
	"encoding/base64"
	"fmt"
	"net"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"next-terminal/server/common"
	"next-terminal/server/common/maps"
	"next-terminal/server/config"
	"next-terminal/server/model"
	"next-terminal/server/repository"
	"next-terminal/server/service"
	"next-terminal/server/utils"

	"github.com/go-sql-driver/mysql"
	"github.com/labstack/echo/v4"
	"golang.org/x/crypto/ssh"
)

const (
	dbQueryMaxRows = 1000
	dbQueryTimeout = 30 * time.Second
)

var identRe = regexp.MustCompile("^[0-9A-Za-z_$\\-\\.一-龥]{1,128}$")

// sshDialers 记录通过 SSH 网关连接时的 SSH 客户端，key 是一次性的伪地址
var sshDialers sync.Map

func init() {
	mysql.RegisterDialContext("ntssh", func(ctx context.Context, addr string) (net.Conn, error) {
		v, ok := sshDialers.Load(addr)
		if !ok {
			return nil, fmt.Errorf("网关连接已失效")
		}
		d := v.(*sshDialer)
		return d.client.Dial("tcp", d.target)
	})
}

type sshDialer struct {
	client *ssh.Client
	target string
}

// dialGateway 取得网关的 SSH 连接（连接池复用，调用方不要关闭）
func dialGateway(gatewayId string) (*ssh.Client, error) {
	return service.GatewayService.GetDbSshClient(gatewayId)
}

// openDatabaseAsset 按资产配置建立连接（MySQL，可选经 SSH 网关）。返回的 closer 必须调用。
func openDatabaseAsset(asset *model.DatabaseAsset, dbName string) (*sql.DB, func(), error) {
	if asset.DbType != "mysql" {
		return nil, nil, fmt.Errorf("暂不支持 %s 的在线查询，目前仅支持 MySQL", asset.DbType)
	}
	password := asset.Password
	if password != "" && password != "-" {
		raw, err := base64.StdEncoding.DecodeString(password)
		if err != nil {
			return nil, nil, err
		}
		plain, err := utils.AesDecryptCBC(raw, config.GlobalCfg.EncryptionPassword)
		if err != nil {
			return nil, nil, err
		}
		password = string(plain)
	}
	cfg := mysql.NewConfig()
	cfg.User = asset.Username
	cfg.Passwd = password
	cfg.Net = "tcp"
	cfg.Addr = fmt.Sprintf("%s:%d", asset.Host, asset.Port)
	cleanup := func() {}
	if asset.AccessGatewayId != "" {
		client, err := dialGateway(asset.AccessGatewayId)
		if err != nil {
			return nil, nil, err
		}
		key := "gw-" + utils.UUID()
		sshDialers.Store(key, &sshDialer{client: client, target: cfg.Addr})
		cfg.Net = "ntssh"
		cfg.Addr = key
		cleanup = func() {
			sshDialers.Delete(key)
		}
	}
	cfg.DBName = dbName
	cfg.Timeout = 8 * time.Second
	if asset.AccessGatewayId == "" {
		cfg.ReadTimeout = dbQueryTimeout
		cfg.WriteTimeout = dbQueryTimeout
	}
	// 经网关时不能设驱动级读写超时：SSH 通道的 net.Conn 不支持 SetDeadline，超时只由请求的 context 控制
	cfg.ParseTime = false
	cfg.Params = map[string]string{"charset": "utf8mb4"}
	db, err := sql.Open("mysql", cfg.FormatDSN())
	if err != nil {
		cleanup()
		return nil, nil, err
	}
	db.SetMaxOpenConns(1)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		cleanup()
		return nil, nil, err
	}
	return db, func() {
		_ = db.Close()
		cleanup()
	}, nil
}

func quoteIdent(name string) (string, error) {
	if !identRe.MatchString(name) {
		return "", fmt.Errorf("名称不合法")
	}
	return "`" + strings.ReplaceAll(name, "`", "``") + "`", nil
}

func loadDatabaseAsset(c echo.Context) (*model.DatabaseAsset, error) {
	item, err := repository.DatabaseAssetRepository.FindById(context.TODO(), c.Param("id"))
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func scanRows(rows *sql.Rows) (columns []string, data []map[string]interface{}, truncated bool, err error) {
	columns, err = rows.Columns()
	if err != nil {
		return
	}
	data = make([]map[string]interface{}, 0)
	for rows.Next() {
		if len(data) >= dbQueryMaxRows {
			truncated = true
			break
		}
		values := make([]interface{}, len(columns))
		ptrs := make([]interface{}, len(columns))
		for i := range values {
			ptrs[i] = &values[i]
		}
		if err = rows.Scan(ptrs...); err != nil {
			return
		}
		row := make(map[string]interface{}, len(columns))
		for i, col := range columns {
			switch v := values[i].(type) {
			case nil:
				row[col] = nil
			case []byte:
				row[col] = string(v)
			default:
				row[col] = v
			}
		}
		data = append(data, row)
	}
	err = rows.Err()
	return
}

// DatabaseAssetSchemaEndpoint 列出库 / 表 / 字段：?type=databases|tables|columns
func (api DatabaseAssetApi) DatabaseAssetSchemaEndpoint(c echo.Context) error {
	asset, err := loadDatabaseAsset(c)
	if err != nil {
		return err
	}
	dbName := c.QueryParam("db")
	table := c.QueryParam("table")
	db, closeDb, err := openDatabaseAsset(asset, "")
	if err != nil {
		return Fail(c, -1, "连接失败："+err.Error())
	}
	defer closeDb()
	ctx, cancel := context.WithTimeout(context.Background(), dbQueryTimeout)
	defer cancel()

	var query string
	var args []interface{}
	switch c.QueryParam("type") {
	case "databases":
		query = "SELECT SCHEMA_NAME AS name FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME"
	case "tables":
		query = "SELECT TABLE_NAME AS name, TABLE_TYPE AS type, TABLE_ROWS AS `rows`, TABLE_COMMENT AS comment FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME"
		args = []interface{}{dbName}
	case "columns":
		query = "SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable, COLUMN_KEY AS `key`, COLUMN_DEFAULT AS `default`, EXTRA AS extra, COLUMN_COMMENT AS comment FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION"
		args = []interface{}{dbName, table}
	default:
		return Fail(c, -1, "type 不合法")
	}
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return Fail(c, -1, err.Error())
	}
	defer rows.Close()
	_, data, _, err := scanRows(rows)
	if err != nil {
		return Fail(c, -1, err.Error())
	}
	return Success(c, data)
}

type databaseQueryRequest struct {
	Db  string `json:"db"`
	Sql string `json:"sql"`
}

// DatabaseAssetQueryEndpoint 执行 SQL（单条语句），并写入审计日志
func (api DatabaseAssetApi) DatabaseAssetQueryEndpoint(c echo.Context) error {
	asset, err := loadDatabaseAsset(c)
	if err != nil {
		return err
	}
	var req databaseQueryRequest
	if err := c.Bind(&req); err != nil {
		return err
	}
	statement := strings.TrimSpace(req.Sql)
	if statement == "" {
		return Fail(c, -1, "SQL 不能为空")
	}
	if req.Db != "" {
		if _, err := quoteIdent(req.Db); err != nil {
			return Fail(c, -1, "库名不合法")
		}
	}

	account, _ := GetCurrentAccount(c)
	logItem := model.DatabaseQueryLog{
		ID:        utils.UUID(),
		AssetId:   asset.ID,
		AssetName: asset.Name,
		UserId:    account.ID,
		Username:  account.Username,
		DbName:    req.Db,
		Sql:       statement,
		ClientIP:  c.RealIP(),
		Created:   common.NowJsonTime(),
	}
	start := time.Now()
	result, execErr := runDatabaseStatement(asset, req.Db, statement)
	logItem.CostMs = time.Since(start).Milliseconds()
	if execErr != nil {
		logItem.Error = execErr.Error()
	} else {
		logItem.Success = true
		logItem.RowCount = result["rowCount"].(int64)
	}
	_ = repository.DatabaseAssetRepository.CreateQueryLog(context.TODO(), &logItem)

	if execErr != nil {
		return Fail(c, -1, execErr.Error())
	}
	result["costMs"] = logItem.CostMs
	return Success(c, result)
}

func runDatabaseStatement(asset *model.DatabaseAsset, dbName, statement string) (maps.Map, error) {
	db, closeDb, err := openDatabaseAsset(asset, dbName)
	if err != nil {
		return nil, fmt.Errorf("连接失败：%w", err)
	}
	defer closeDb()
	ctx, cancel := context.WithTimeout(context.Background(), dbQueryTimeout)
	defer cancel()

	keyword := strings.ToLower(strings.Fields(statement)[0])
	switch keyword {
	case "select", "show", "desc", "describe", "explain", "with":
		rows, err := db.QueryContext(ctx, statement)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		columns, data, truncated, err := scanRows(rows)
		if err != nil {
			return nil, err
		}
		return maps.Map{"type": "query", "columns": columns, "rows": data, "rowCount": int64(len(data)), "truncated": truncated}, nil
	default:
		res, err := db.ExecContext(ctx, statement)
		if err != nil {
			return nil, err
		}
		affected, _ := res.RowsAffected()
		return maps.Map{"type": "exec", "rowCount": affected, "affected": affected}, nil
	}
}

func (api DatabaseAssetApi) DatabaseAssetQueryLogsEndpoint(c echo.Context) error {
	pageIndex, _ := strconv.Atoi(c.QueryParam("pageIndex"))
	pageSize, _ := strconv.Atoi(c.QueryParam("pageSize"))
	if pageIndex < 1 {
		pageIndex = 1
	}
	if pageSize < 1 {
		pageSize = 10
	}
	items, total, err := repository.DatabaseAssetRepository.FindQueryLogs(context.TODO(), c.Param("id"), pageIndex, pageSize)
	if err != nil {
		return err
	}
	return Success(c, maps.Map{"total": total, "items": items})
}

// checkDatabaseAsset 用资产配置的账号真实登录一次，结果写回资产的状态字段
func checkDatabaseAsset(asset *model.DatabaseAsset) (bool, string) {
	_, closeDb, err := openDatabaseAsset(asset, "")
	active, message := err == nil, ""
	if err != nil {
		message = err.Error()
		if len(message) > 400 {
			message = message[:400]
		}
	} else {
		closeDb()
	}
	_ = repository.DatabaseAssetRepository.UpdateById(context.TODO(), map[string]interface{}{
		"active":         active,
		"status_message": message,
	}, asset.ID)
	return active, message
}

// DatabaseAssetCheckEndpoint 检测资产能否连接
func (api DatabaseAssetApi) DatabaseAssetCheckEndpoint(c echo.Context) error {
	asset, err := loadDatabaseAsset(c)
	if err != nil {
		return err
	}
	active, message := checkDatabaseAsset(asset)
	return Success(c, maps.Map{"active": active, "message": message})
}

type dbRisk struct {
	Level string `json:"level"` // high / medium / info
	Text  string `json:"text"`
}

var (
	reUpdateDelete = regexp.MustCompile(`(?is)^\s*(update|delete)\b`)
	reHasWhere     = regexp.MustCompile(`(?is)\bwhere\b`)
	reDrop         = regexp.MustCompile(`(?is)^\s*drop\s+(table|database|schema|view|index)\b`)
	reTruncate     = regexp.MustCompile(`(?is)^\s*truncate\b`)
	reAlter        = regexp.MustCompile(`(?is)^\s*alter\s+table\b`)
	reGrant        = regexp.MustCompile(`(?is)^\s*(grant|revoke|create\s+user|drop\s+user|alter\s+user|set\s+password)\b`)
	reExplainable  = regexp.MustCompile(`(?is)^\s*(select|insert|update|delete|replace|with)\b`)
	reMultiStmt    = regexp.MustCompile(`;\s*\S`)
)

// analyzeStatementRisk 按语句内容做经验性的风险提示，不连库
func analyzeStatementRisk(statement string) []dbRisk {
	var risks []dbRisk
	if reMultiStmt.MatchString(strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(statement), ";"))) {
		risks = append(risks, dbRisk{"medium", "检测到多条语句，执行时一次只能运行一条"})
	}
	switch {
	case reUpdateDelete.MatchString(statement) && !reHasWhere.MatchString(statement):
		risks = append(risks, dbRisk{"high", "UPDATE / DELETE 没有 WHERE 条件，会影响整张表的所有行"})
	case reDrop.MatchString(statement):
		risks = append(risks, dbRisk{"high", "DROP 会永久删除对象，无法回滚"})
	case reTruncate.MatchString(statement):
		risks = append(risks, dbRisk{"high", "TRUNCATE 会清空整张表，无法回滚"})
	case reGrant.MatchString(statement):
		risks = append(risks, dbRisk{"high", "涉及用户或权限变更"})
	case reAlter.MatchString(statement):
		risks = append(risks, dbRisk{"medium", "ALTER TABLE 可能锁表，大表请在低峰期执行"})
	}
	return risks
}

// DatabaseAssetPrecheckEndpoint 预执行：只检查，不执行，不会修改任何数据
func (api DatabaseAssetApi) DatabaseAssetPrecheckEndpoint(c echo.Context) error {
	asset, err := loadDatabaseAsset(c)
	if err != nil {
		return err
	}
	var req databaseQueryRequest
	if err := c.Bind(&req); err != nil {
		return err
	}
	statement := strings.TrimSpace(req.Sql)
	if statement == "" {
		return Fail(c, -1, "SQL 不能为空")
	}
	if req.Db != "" {
		if _, err := quoteIdent(req.Db); err != nil {
			return Fail(c, -1, "库名不合法")
		}
	}
	statement = strings.TrimSuffix(statement, ";")

	account, _ := GetCurrentAccount(c)
	logItem := model.DatabaseQueryLog{
		ID: utils.UUID(), AssetId: asset.ID, AssetName: asset.Name,
		UserId: account.ID, Username: account.Username, DbName: req.Db,
		Sql: "[预执行] " + statement, ClientIP: c.RealIP(), Created: common.NowJsonTime(),
	}
	start := time.Now()
	result, checkErr := precheckDatabaseStatement(asset, req.Db, statement)
	logItem.CostMs = time.Since(start).Milliseconds()
	if checkErr != nil {
		logItem.Error = checkErr.Error()
	} else {
		logItem.Success = true
	}
	_ = repository.DatabaseAssetRepository.CreateQueryLog(context.TODO(), &logItem)

	result["costMs"] = logItem.CostMs
	result["risks"] = analyzeStatementRisk(statement)
	if checkErr != nil {
		// 语法或对象错误属于预执行的“检查结果”，不当作接口失败
		result["ok"] = false
		result["error"] = checkErr.Error()
	} else {
		result["ok"] = true
	}
	return Success(c, result)
}

func precheckDatabaseStatement(asset *model.DatabaseAsset, dbName, statement string) (maps.Map, error) {
	result := maps.Map{"type": "precheck"}
	db, closeDb, err := openDatabaseAsset(asset, dbName)
	if err != nil {
		return result, fmt.Errorf("连接失败：%w", err)
	}
	defer closeDb()
	ctx, cancel := context.WithTimeout(context.Background(), dbQueryTimeout)
	defer cancel()

	if reExplainable.MatchString(statement) {
		rows, err := db.QueryContext(ctx, "EXPLAIN "+statement)
		if err != nil {
			return result, err
		}
		defer rows.Close()
		columns, data, _, err := scanRows(rows)
		if err != nil {
			return result, err
		}
		result["method"] = "explain"
		result["columns"] = columns
		result["rows"] = data
		return result, nil
	}

	// 其余语句（建表、改表等）用服务端 PREPARE 做语法检查，不会执行
	conn, err := db.Conn(ctx)
	if err != nil {
		return result, err
	}
	defer conn.Close()
	if _, err := conn.ExecContext(ctx, "SET @nt_precheck_sql = ?", statement); err != nil {
		return result, err
	}
	if _, err := conn.ExecContext(ctx, "PREPARE nt_precheck FROM @nt_precheck_sql"); err != nil {
		return result, err
	}
	_, _ = conn.ExecContext(ctx, "DEALLOCATE PREPARE nt_precheck")
	result["method"] = "prepare"
	return result, nil
}

// DatabaseQueryLogAllEndpoint 全局 SQL 审计列表
func (api DatabaseAssetApi) DatabaseQueryLogAllEndpoint(c echo.Context) error {
	pageIndex, _ := strconv.Atoi(c.QueryParam("pageIndex"))
	pageSize, _ := strconv.Atoi(c.QueryParam("pageSize"))
	if pageIndex < 1 {
		pageIndex = 1
	}
	if pageSize < 1 {
		pageSize = 10
	}
	items, total, err := repository.DatabaseAssetRepository.FindAllQueryLogs(context.TODO(), pageIndex, pageSize,
		c.QueryParam("keyword"), c.QueryParam("username"), c.QueryParam("success"))
	if err != nil {
		return err
	}
	return Success(c, maps.Map{"total": total, "items": items})
}

// DatabaseAuditBackupListEndpoint 列出自动生成的 SQL 审计备份文件
func (api DatabaseAssetApi) DatabaseAuditBackupListEndpoint(c echo.Context) error {
	items, err := service.ListDbAuditBackups()
	if err != nil {
		return err
	}
	return Success(c, maps.Map{"items": items, "retentionDays": service.DbAuditRetentionDays})
}

// DatabaseAuditBackupDownloadEndpoint 下载备份文件（文件名严格校验，防止路径穿越）
func (api DatabaseAssetApi) DatabaseAuditBackupDownloadEndpoint(c echo.Context) error {
	name := c.Param("name")
	if !service.IsValidDbAuditBackupName(name) {
		return Fail(c, -1, "文件名不合法")
	}
	return c.Attachment(filepath.Join(service.DbAuditBackupDir(), name), name)
}

// DatabaseAuditBackupRunEndpoint 立即归档：备份 30 天前的记录并从表里清理
func (api DatabaseAssetApi) DatabaseAuditBackupRunEndpoint(c echo.Context) error {
	name, count, err := service.ArchiveDatabaseQueryLogs(context.TODO())
	if err != nil {
		return Fail(c, -1, err.Error())
	}
	return Success(c, maps.Map{"name": name, "count": count})
}
