package model

import "next-terminal/server/common"

// DatabaseQueryLog 数据库资产的 SQL 执行审计
type DatabaseQueryLog struct {
	ID        string          `gorm:"primary_key,type:varchar(36)" json:"id"`
	AssetId   string          `gorm:"index,type:varchar(36)" json:"assetId"`
	AssetName string          `gorm:"type:varchar(500)" json:"assetName"`
	UserId    string          `gorm:"index,type:varchar(36)" json:"userId"`
	Username  string          `gorm:"type:varchar(200)" json:"username"`
	DbName    string          `gorm:"type:varchar(200)" json:"dbName"`
	Sql       string          `gorm:"type:text" json:"sql"`
	RowCount  int64           `json:"rowCount"`
	CostMs    int64           `json:"costMs"`
	Success   bool            `json:"success"`
	Error     string          `gorm:"type:text" json:"error"`
	ClientIP  string          `gorm:"type:varchar(100)" json:"clientIp"`
	Created   common.JsonTime `json:"created"`
}

func (r *DatabaseQueryLog) TableName() string {
	return "database_query_logs"
}
